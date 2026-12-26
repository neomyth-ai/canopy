import AppKit
import Foundation

// MARK: - Native GitHub Releases In-App OTA Auto-Updater (neomyth-ai/canopy)

final class AutoUpdater: NSObject, URLSessionDownloadDelegate {
    static let githubOwner = "neomyth-ai"
    static let githubRepo = "canopy"

    struct ReleaseInfo {
        let available: Bool
        let currentVersion: String
        let latestVersion: String
        let releaseNotes: String
        let releaseURL: String
        let downloadURL: String?
        let assetName: String?
        let error: String?
    }

    private var downloadSession: URLSession?
    private var downloadTask: URLSessionDownloadTask?
    private var activeDownloadVersion: String = ""
    private var activeAssetName: String = ""
    private(set) var latestInfo: ReleaseInfo?
    private(set) var lastCheckTimestamp: TimeInterval = 0

    var onEvent: (([String: Any]) -> Void)?

    var currentVersion: String {
        (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "2.9.0"
    }

    func statusDict() -> [String: Any] {
        var d: [String: Any] = [
            "currentVersion": currentVersion,
            "repo": "\(Self.githubOwner)/\(Self.githubRepo)",
            "available": latestInfo?.available ?? false,
            "latestVersion": latestInfo?.latestVersion ?? currentVersion,
            "releaseNotes": latestInfo?.releaseNotes ?? "",
            "releaseURL": latestInfo?.releaseURL ?? "https://github.com/\(Self.githubOwner)/\(Self.githubRepo)/releases"
        ]
        if let err = latestInfo?.error { d["error"] = err }
        return d
    }

    // MARK: - Check GitHub Releases API

    var isTestBuild: Bool {
        (Bundle.main.infoDictionary?["CanopyIsTestBuild"] as? Bool) == true
    }

    func checkForUpdates(silent: Bool) {
        lastCheckTimestamp = Date().timeIntervalSince1970
        let cur = currentVersion
        if isTestBuild {
            if !silent {
                emit(
                    state: "up_to_date",
                    progress: 1,
                    message: "Running Local Canopy Test (\(cur)) — GitHub OTA paused in test build."
                )
            }
            return
        }
        if !silent {
            emit(
                state: "checking",
                progress: 0,
                message: "Checking github.com/\(Self.githubOwner)/\(Self.githubRepo) for updates…"
            )
        }

        let apiStr = "https://api.github.com/repos/\(Self.githubOwner)/\(Self.githubRepo)/releases/latest"
        guard let url = URL(string: apiStr) else { return }

        var req = URLRequest(url: url)
        req.timeoutInterval = 14
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("Canopy/\(cur) (macOS; NeoMyth.ai)", forHTTPHeaderField: "User-Agent")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")

        let fallbackURL = "https://github.com/\(Self.githubOwner)/\(Self.githubRepo)/releases"

        URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
            guard let self = self else { return }

            if let err = err {
                let info = ReleaseInfo(available: false, currentVersion: cur, latestVersion: cur, releaseNotes: "", releaseURL: fallbackURL, downloadURL: nil, assetName: nil, error: "Update check failed: \(err.localizedDescription)")
                DispatchQueue.main.async {
                    self.latestInfo = info
                    if !silent {
                        self.emit(state: "error", progress: 0, message: info.error ?? "Network error")
                    }
                }
                return
            }

            guard let http = resp as? HTTPURLResponse else { return }
            if http.statusCode == 404 {
                // Repo not published yet or no releases tagged yet — treat cleanly as up to date
                let info = ReleaseInfo(available: false, currentVersion: cur, latestVersion: cur, releaseNotes: "", releaseURL: fallbackURL, downloadURL: nil, assetName: nil, error: nil)
                DispatchQueue.main.async {
                    self.latestInfo = info
                    if !silent {
                        self.emit(state: "up_to_date", progress: 1, message: "You’re running the latest version (Canopy v\(cur)).")
                    }
                }
                return
            }

            guard http.statusCode == 200,
                  let data = data,
                  let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
                DispatchQueue.main.async {
                    if !silent {
                        self.emit(state: "error", progress: 0, message: "GitHub Releases returned HTTP \(http.statusCode).")
                    }
                }
                return
            }

            let tagName = (json["tag_name"] as? String) ?? cur
            let cleanLatest = tagName.trimmingCharacters(in: CharacterSet(charactersIn: "vV "))
            let htmlURL = (json["html_url"] as? String) ?? fallbackURL
            let body = ((json["body"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let assets = (json["assets"] as? [[String: Any]]) ?? []

            // Prefer Canopy.app.zip for fastest atomic macOS bundle swap (strictly excluding Windows portable .zip assets); also support direct .dmg auto-extraction!
            let zipAsset = assets.first {
                let n = (($0["name"] as? String) ?? "").lowercased()
                return n.hasSuffix(".app.zip") || (n.hasSuffix(".zip") && !n.contains("windows") && !n.contains("win-"))
            }
            let dmgAsset = assets.first { (($0["name"] as? String) ?? "").lowercased().hasSuffix(".dmg") }
            let chosen = zipAsset ?? dmgAsset
            let dlURL = chosen?["browser_download_url"] as? String
            let assetName = chosen?["name"] as? String

            let newer = Self.isVersionNewer(latest: cleanLatest, current: cur) && dlURL != nil
            let info = ReleaseInfo(
                available: newer,
                currentVersion: cur,
                latestVersion: cleanLatest,
                releaseNotes: String(body.prefix(900)),
                releaseURL: htmlURL,
                downloadURL: dlURL,
                assetName: assetName,
                error: nil
            )

            DispatchQueue.main.async {
                self.latestInfo = info
                if info.available {
                    self.emit(
                        state: "available",
                        progress: 0,
                        message: "Canopy v\(info.latestVersion) is ready to install (you have v\(cur))."
                    )
                } else if !silent {
                    self.emit(
                        state: "up_to_date",
                        progress: 1,
                        message: "You’re up to date on Canopy v\(cur)."
                    )
                }
            }
        }.resume()
    }

    static func isVersionNewer(latest: String, current: String) -> Bool {
        let lp = latest.split(separator: ".").map { Int($0.filter(\.isNumber)) ?? 0 }
        let cp = current.split(separator: ".").map { Int($0.filter(\.isNumber)) ?? 0 }
        let n = max(lp.count, cp.count)
        for i in 0..<n {
            let l = i < lp.count ? lp[i] : 0
            let c = i < cp.count ? cp[i] : 0
            if l != c { return l > c }
        }
        return false
    }

    // MARK: - Download, Extract (.zip or .dmg), Atomically Replace & Auto-Restart Canopy

    func downloadAndInstallLatest() {
        guard let info = latestInfo, info.available,
              let dlStr = info.downloadURL, let url = URL(string: dlStr) else {
            checkForUpdates(silent: false)
            return
        }

        downloadTask?.cancel()
        activeDownloadVersion = info.latestVersion
        activeAssetName = info.assetName ?? "Canopy.app.zip"

        emit(
            state: "downloading",
            progress: 0.03,
            message: "Downloading Canopy v\(info.latestVersion)…"
        )

        let cfg = URLSessionConfiguration.default
        cfg.httpAdditionalHeaders = ["User-Agent": "Canopy/\(currentVersion) (macOS; NeoMyth.ai)"]
        let sess = URLSession(configuration: cfg, delegate: self, delegateQueue: .main)
        downloadSession = sess
        let task = sess.downloadTask(with: url)
        downloadTask = task
        task.resume()
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        let pct: Double
        if totalBytesExpectedToWrite > 0 {
            pct = min(0.97, max(0.03, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)))
        } else {
            pct = 0.4
        }
        let mbDone = Double(totalBytesWritten) / 1_048_576.0
        let mbTot = totalBytesExpectedToWrite > 0 ? Double(totalBytesExpectedToWrite) / 1_048_576.0 : 0
        let msg = mbTot > 0
            ? String(format: "Downloading Canopy v%@… %.1f / %.1f MB (%d%%)", activeDownloadVersion, mbDone, mbTot, Int(pct * 100))
            : String(format: "Downloading Canopy v%@… %.1f MB", activeDownloadVersion, mbDone)
        emit(state: "downloading", progress: pct, message: msg)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        let stageDir = URL(fileURLWithPath: "/tmp/canopy_ota_update_\(Int(Date().timeIntervalSince1970))", isDirectory: true)
        let isDMG = activeAssetName.lowercased().hasSuffix(".dmg")
        let pkgDest = stageDir.appendingPathComponent(isDMG ? "update.dmg" : "update.zip")
        do {
            try FileManager.default.createDirectory(at: stageDir, withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: location, to: pkgDest)
        } catch {
            emit(state: "error", progress: 0, message: "Could not stage update package: \(error.localizedDescription)")
            return
        }

        emit(state: "installing", progress: 0.99, message: "Installing Canopy v\(activeDownloadVersion) & restarting…")

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let unpackDir = stageDir.appendingPathComponent("unpacked", isDirectory: true)
            try? FileManager.default.createDirectory(at: unpackDir, withIntermediateDirectories: true)

            var extractedAppURL: URL? = nil

            if isDMG {
                let mntDir = stageDir.appendingPathComponent("mnt", isDirectory: true)
                try? FileManager.default.createDirectory(at: mntDir, withIntermediateDirectories: true)
                let attach = Process()
                attach.executableURL = URL(fileURLWithPath: "/usr/bin/hdiutil")
                attach.arguments = ["attach", pkgDest.path, "-mountpoint", mntDir.path, "-nobrowse", "-readonly", "-quiet"]
                try? attach.run()
                attach.waitUntilExit()
                if attach.terminationStatus == 0 {
                    let candidate = mntDir.appendingPathComponent("Canopy.app")
                    let destApp = unpackDir.appendingPathComponent("Canopy.app")
                    if FileManager.default.fileExists(atPath: candidate.appendingPathComponent("Contents/Info.plist").path) {
                        try? FileManager.default.copyItem(at: candidate, to: destApp)
                        extractedAppURL = destApp
                    }
                    let detach = Process()
                    detach.executableURL = URL(fileURLWithPath: "/usr/bin/hdiutil")
                    detach.arguments = ["detach", mntDir.path, "-force", "-quiet"]
                    try? detach.run()
                    detach.waitUntilExit()
                }
            } else {
                let ditto = Process()
                ditto.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
                ditto.arguments = ["-xk", pkgDest.path, unpackDir.path]
                try? ditto.run()
                ditto.waitUntilExit()
                if ditto.terminationStatus == 0 {
                    let direct = unpackDir.appendingPathComponent("Canopy.app")
                    if FileManager.default.fileExists(atPath: direct.appendingPathComponent("Contents/Info.plist").path) {
                        extractedAppURL = direct
                    } else if let items = try? FileManager.default.contentsOfDirectory(at: unpackDir, includingPropertiesForKeys: nil) {
                        extractedAppURL = items.first {
                            $0.pathExtension == "app" &&
                            FileManager.default.fileExists(atPath: $0.appendingPathComponent("Contents/Info.plist").path)
                        }
                    }
                }
            }

            DispatchQueue.main.async {
                guard let newAppURL = extractedAppURL else {
                    self.emit(state: "error", progress: 0, message: "Downloaded update did not contain a valid Canopy.app bundle.")
                    return
                }
                self.launchAtomicSwapAndRestart(newAppURL: newAppURL, stageDir: stageDir)
            }
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error = error else { return }
        if (error as NSError).code == NSURLErrorCancelled { return }
        emit(state: "error", progress: 0, message: "Download failed: \(error.localizedDescription)")
    }

    private func launchAtomicSwapAndRestart(newAppURL: URL, stageDir: URL) {
        let currentAppPath = Bundle.main.bundleURL.path
        let pid = ProcessInfo.processInfo.processIdentifier
        let scriptURL = stageDir.appendingPathComponent("apply_canopy_update.sh")
        let escNew = shellEscape(newAppURL.path)
        let escCur = shellEscape(currentAppPath)
        let escStage = shellEscape(stageDir.path)

        let script = """
        #!/bin/bash
        set -e
        PID=\(pid)
        while kill -0 "$PID" 2>/dev/null; do
          sleep 0.2
        done
        sleep 0.3
        rm -rf \(escCur)
        mv \(escNew) \(escCur)
        xattr -dr com.apple.quarantine \(escCur) 2>/dev/null || true
        open -n \(escCur)
        rm -rf \(escStage)
        """

        do {
            try script.write(to: scriptURL, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: scriptURL.path)
            let launcher = Process()
            launcher.executableURL = URL(fileURLWithPath: "/bin/bash")
            launcher.arguments = ["-c", "nohup \(shellEscape(scriptURL.path)) >/dev/null 2>&1 &"]
            try launcher.run()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                NSApp.terminate(nil)
            }
        } catch {
            emit(state: "error", progress: 0, message: "Failed to launch installer helper: \(error.localizedDescription)")
        }
    }

    private func shellEscape(_ s: String) -> String {
        return "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    private func emit(state: String, progress: Double, message: String) {
        var payload: [String: Any] = [
            "state": state,
            "progress": progress,
            "message": message,
            "currentVersion": currentVersion
        ]
        if let info = latestInfo {
            payload["latestVersion"] = info.latestVersion
            payload["releaseNotes"] = info.releaseNotes
            payload["releaseURL"] = info.releaseURL
            payload["available"] = info.available
        } else if !activeDownloadVersion.isEmpty {
            payload["latestVersion"] = activeDownloadVersion
        }
        onEvent?(payload)
    }
}
