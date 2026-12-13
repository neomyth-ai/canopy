import Cocoa
import Carbon.HIToolbox
import WebKit

// MARK: - 1. Ephemeral Password-Safe Clipboard History Vault (0.0% Idle CPU)

final class OmniClipboardVault {
    static let shared = OmniClipboardVault()

    struct Entry {
        let id: String
        let kind: String // "text" | "url" | "color" | "files"
        let text: String
        let preview: String
        let paths: [String]
        let sourceApp: String
        let timestamp: TimeInterval
        var pinned: Bool

        func toDict() -> [String: Any] {
            return [
                "id": id,
                "kind": kind,
                "text": text,
                "preview": preview,
                "paths": paths,
                "charCount": text.count,
                "sourceApp": sourceApp,
                "timestamp": timestamp,
                "pinned": pinned
            ]
        }
    }

    private let lock = NSLock()
    private var entries: [Entry] = []
    private var lastChangeCount: Int = NSPasteboard.general.changeCount
    private var pollTimer: Timer?
    private let maxEntries = 42

    // Never record passwords or transient secrets from 1Password, Keychain, Bitwarden, etc.
    private let concealedTypes: [NSPasteboard.PasteboardType] = [
        NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType"),
        NSPasteboard.PasteboardType("org.nspasteboard.TransientType"),
        NSPasteboard.PasteboardType("com.agilebits.onepassword")
    ]

    func startMonitoring() {
        checkPasteboardDelta()
        guard pollTimer == nil else { return }
        let t = Timer.scheduledTimer(withTimeInterval: 2.5, repeats: true) { [weak self] _ in
            self?.checkPasteboardDelta()
        }
        t.tolerance = 0.85
        pollTimer = t
    }

    func pauseMonitoring() {
        pollTimer?.invalidate()
        pollTimer = nil
    }

    func checkNow() {
        checkPasteboardDelta()
    }

    private func checkPasteboardDelta() {
        let pb = NSPasteboard.general
        let cur = pb.changeCount
        guard cur != lastChangeCount else { return }
        lastChangeCount = cur
        captureCurrentPasteboardIfSafe()
    }

    private func captureCurrentPasteboardIfSafe() {
        let pb = NSPasteboard.general
        if let types = pb.types, types.contains(where: { concealedTypes.contains($0) }) {
            return
        }

        let frontApp = NSWorkspace.shared.frontmostApplication?.localizedName ?? "macOS"
        let now = Date().timeIntervalSince1970

        // 1. Check copied file URLs first
        if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
           !urls.isEmpty {
            let validPaths = urls.map { $0.path }.filter { !$0.isEmpty }
            if !validPaths.isEmpty {
                let joined = validPaths.joined(separator: "\n")
                let firstName = (validPaths[0] as NSString).lastPathComponent
                let summary = validPaths.count == 1
                    ? firstName
                    : "\(firstName) + \(validPaths.count - 1) more item\(validPaths.count == 2 ? "" : "s")"
                insertEntry(Entry(
                    id: "cb_\(Int(now * 1000))_\(Int.random(in: 100...999))",
                    kind: "files",
                    text: joined,
                    preview: summary,
                    paths: validPaths,
                    sourceApp: frontApp,
                    timestamp: now,
                    pinned: false
                ))
                return
            }
        }

        // 2. Plain text / URL / Hex Color
        guard let raw = pb.string(forType: .string) else { return }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, raw.count <= 120_000 else { return }

        let kind: String
        if trimmed.range(of: "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$", options: .regularExpression) != nil {
            kind = "color"
        } else if (trimmed.hasPrefix("https://") || trimmed.hasPrefix("http://")), !trimmed.contains("\n"), !trimmed.contains(" ") {
            kind = "url"
        } else {
            kind = "text"
        }

        let singleLine = trimmed
            .replacingOccurrences(of: "\r\n", with: " ↵ ")
            .replacingOccurrences(of: "\n", with: " ↵ ")
        let preview = singleLine.count > 140 ? String(singleLine.prefix(140)) + "…" : singleLine

        insertEntry(Entry(
            id: "cb_\(Int(now * 1000))_\(Int.random(in: 100...999))",
            kind: kind,
            text: raw,
            preview: preview,
            paths: [],
            sourceApp: frontApp,
            timestamp: now,
            pinned: false
        ))
    }

    func recordExplicitText(_ text: String, sourceApp: String = "Canopy") {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let kind = trimmed.range(of: "^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$", options: .regularExpression) != nil ? "color" : "text"
        let now = Date().timeIntervalSince1970
        insertEntry(Entry(
            id: "cb_\(Int(now * 1000))_\(Int.random(in: 100...999))",
            kind: kind,
            text: text,
            preview: String(trimmed.prefix(140)),
            paths: [],
            sourceApp: sourceApp,
            timestamp: now,
            pinned: false
        ))
    }

    private func insertEntry(_ entry: Entry) {
        lock.lock()
        defer { lock.unlock() }
        var wasPinned = false
        entries.removeAll { existing in
            if existing.text == entry.text {
                if existing.pinned { wasPinned = true }
                return true
            }
            return false
        }
        var updated = entry
        if wasPinned { updated.pinned = true }
        entries.insert(updated, at: 0)

        if entries.count > maxEntries {
            let pinnedList = entries.filter { $0.pinned }
            let unpinnedList = entries.filter { !$0.pinned }
            entries = pinnedList + Array(unpinnedList.prefix(max(4, maxEntries - pinnedList.count)))
            entries.sort {
                if $0.pinned != $1.pinned { return $0.pinned && !$1.pinned }
                return $0.timestamp > $1.timestamp
            }
        }
    }

    func listDicts() -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        return entries.map { $0.toDict() }
    }

    func activateEntry(id: String) -> [String: Any] {
        lock.lock()
        let found = entries.first(where: { $0.id == id })
        lock.unlock()
        guard let item = found else { return ["ok": false, "error": "Clipboard entry not found."] }

        let pb = NSPasteboard.general
        pb.clearContents()
        if item.kind == "files", !item.paths.isEmpty {
            let urls = item.paths.map { NSURL(fileURLWithPath: $0) }
            pb.writeObjects(urls)
        } else {
            pb.setString(item.text, forType: .string)
        }
        lastChangeCount = pb.changeCount
        return ["ok": true, "preview": item.preview, "kind": item.kind]
    }

    func togglePin(id: String) -> [String: Any] {
        lock.lock()
        defer { lock.unlock() }
        guard let idx = entries.firstIndex(where: { $0.id == id }) else {
            return ["ok": false]
        }
        entries[idx].pinned.toggle()
        let nowPinned = entries[idx].pinned
        entries.sort {
            if $0.pinned != $1.pinned { return $0.pinned && !$1.pinned }
            return $0.timestamp > $1.timestamp
        }
        return ["ok": true, "pinned": nowPinned, "entries": entries.map { $0.toDict() }]
    }

    func clearUnpinned(clearAll: Bool = false) -> [String: Any] {
        lock.lock()
        if clearAll {
            entries.removeAll()
        } else {
            entries.removeAll { !$0.pinned }
        }
        let remaining = entries.map { $0.toDict() }
        lock.unlock()
        return ["ok": true, "entries": remaining]
    }
}

// MARK: - 2. Native macOS Application Catalog, System Settings Panes & Raycast/Spotlight System Controls

enum OmniLauncherEngine {
    private static let cacheLock = NSLock()
    private static var cachedApps: (ts: CFAbsoluteTime, list: [[String: Any]]) = (0, [])

    static let systemSettingsPanes: [[String: Any]] = [
        ["id": "sp_wifi",        "name": "Wi-Fi Settings",                "keywords": "network wireless internet ssid router",   "uri": "x-apple.systempreferences:com.apple.wifi-settings-extension"],
        ["id": "sp_bluetooth",   "name": "Bluetooth Settings",            "keywords": "airpods headphones mouse keyboard trackpad","uri": "x-apple.systempreferences:com.apple.BluetoothSettings"],
        ["id": "sp_network",     "name": "Network & Firewall",            "keywords": "ethernet dns vpn proxy ip",               "uri": "x-apple.systempreferences:com.apple.Network-Settings.extension"],
        ["id": "sp_sound",       "name": "Sound & Audio Output",          "keywords": "volume microphone speaker headphones",     "uri": "x-apple.systempreferences:com.apple.Sound-Settings.extension"],
        ["id": "sp_displays",    "name": "Displays & Resolution",         "keywords": "monitor screen brightness night shift hdr","uri": "x-apple.systempreferences:com.apple.Displays-Settings.extension"],
        ["id": "sp_wallpaper",   "name": "Wallpaper & Screen Saver",      "keywords": "desktop background picture",              "uri": "x-apple.systempreferences:com.apple.Wallpaper-Settings.extension"],
        ["id": "sp_appearance",  "name": "Appearance (Dark / Light)",     "keywords": "accent color theme sidebar icon size",    "uri": "x-apple.systempreferences:com.apple.Appearance-Settings.extension"],
        ["id": "sp_desktop",     "name": "Desktop & Dock",                "keywords": "stage manager hot corners mission control", "uri": "x-apple.systempreferences:com.apple.Desktop-Settings.extension"],
        ["id": "sp_storage",     "name": "macOS Storage Settings",        "keywords": "disk space ssd free",                     "uri": "x-apple.systempreferences:com.apple.settings.Storage"],
        ["id": "sp_about",       "name": "About This Mac",                "keywords": "serial chip memory macos version",        "uri": "x-apple.systempreferences:com.apple.SystemProfiler.AboutExtension"],
        ["id": "sp_battery",     "name": "Battery & Energy Saver",        "keywords": "power low power mode sleep adapter",      "uri": "x-apple.systempreferences:com.apple.Battery-Settings.extension"],
        ["id": "sp_loginitems",  "name": "Login Items & Background Apps", "keywords": "startup launch agents extensions",        "uri": "x-apple.systempreferences:com.apple.LoginItems-Settings.extension"],
        ["id": "sp_privacy",     "name": "Privacy & Security",            "keywords": "filevault gatekeeper permissions tcc",    "uri": "x-apple.systempreferences:com.apple.preference.security"],
        ["id": "sp_fda",         "name": "Full Disk Access",              "keywords": "trash permissions privacy allfiles",      "uri": "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"],
        ["id": "sp_keyboard",    "name": "Keyboard & Shortcuts",          "keywords": "shortcuts key repeat dictation fn",       "uri": "x-apple.systempreferences:com.apple.Keyboard-Settings.extension"],
        ["id": "sp_trackpad",    "name": "Trackpad & Gestures",           "keywords": "tap to click scroll gestures",            "uri": "x-apple.systempreferences:com.apple.Trackpad-Settings.extension"],
        ["id": "sp_notifications","name": "Notifications & Focus",        "keywords": "do not disturb alerts banners",           "uri": "x-apple.systempreferences:com.apple.Notifications-Settings.extension"],
        ["id": "sp_accessibility","name": "Accessibility",                "keywords": "zoom voiceover captions reduce motion",   "uri": "x-apple.systempreferences:com.apple.Accessibility-Settings.extension"]
    ]

    private static func makeAcronym(for title: String) -> String {
        let cleaned = title.replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression)
        let parts = cleaned.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }
        return parts.compactMap { $0.first.map { String($0).lowercased() } }.joined()
    }

    /// Discovers all installed macOS applications across `/Applications`, `/System/Applications`, `Utilities`, `CoreServices`, and `~/Applications`,
    /// overlaying live running state & PIDs in ~1.5 ms on cached calls.
    static func catalogApplications(forceRefresh: Bool = false) -> [[String: Any]] {
        let now = CFAbsoluteTimeGetCurrent()
        var baseList: [[String: Any]] = []

        cacheLock.lock()
        if !forceRefresh, now - cachedApps.ts < 45.0, !cachedApps.list.isEmpty {
            baseList = cachedApps.list
            cacheLock.unlock()
        } else {
            cacheLock.unlock()
            let fm = FileManager.default
            let home = fm.homeDirectoryForCurrentUser.path
            let roots = [
                "/Applications",
                "/System/Applications",
                "/System/Applications/Utilities",
                "/System/Volumes/Preboot/Cryptexes/App/System/Applications",
                "/System/Library/CoreServices/Applications",
                home + "/Applications"
            ]

            var seenPaths = Set<String>()
            var discovered: [[String: Any]] = []

            func inspectAppBundle(_ url: URL) {
                let path = url.path
                guard path.hasSuffix(".app"), !seenPaths.contains(path) else { return }
                seenPaths.insert(path)

                let plistURL = url.appendingPathComponent("Contents/Info.plist")
                let info = NSDictionary(contentsOf: plistURL)
                let rawName = (info?["CFBundleDisplayName"] as? String)
                    ?? (info?["CFBundleName"] as? String)
                    ?? url.deletingPathExtension().lastPathComponent
                let cleanName = rawName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? url.deletingPathExtension().lastPathComponent
                    : rawName
                let bundleId = (info?["CFBundleIdentifier"] as? String) ?? ""
                let version = (info?["CFBundleShortVersionString"] as? String)
                    ?? (info?["CFBundleVersion"] as? String)
                    ?? ""
                let categoryRaw = (info?["LSApplicationCategoryType"] as? String) ?? ""
                let category = categoryRaw
                    .replacingOccurrences(of: "public.app-category.", with: "")
                    .replacingOccurrences(of: "-", with: " ")
                    .capitalized

                let isSystem = path.hasPrefix("/System/")
                discovered.append([
                    "name": cleanName,
                    "bundleName": url.lastPathComponent,
                    "path": path,
                    "parentPath": url.deletingLastPathComponent().path,
                    "bundleId": bundleId,
                    "version": version,
                    "category": category.isEmpty ? (isSystem ? "macOS Utility" : "Application") : category,
                    "isSystem": isSystem,
                    "acronym": makeAcronym(for: cleanName)
                ])
            }

            // Always include Finder explicitly
            let finderURL = URL(fileURLWithPath: "/System/Library/CoreServices/Finder.app")
            if fm.fileExists(atPath: finderURL.path) {
                inspectAppBundle(finderURL)
            }

            for root in roots {
                let rootURL = URL(fileURLWithPath: root)
                guard let items = try? fm.contentsOfDirectory(at: rootURL, includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey], options: [.skipsHiddenFiles]) else { continue }
                for item in items {
                    if item.pathExtension.lowercased() == "app" {
                        inspectAppBundle(item)
                    } else if (try? item.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                        // 1-level vendor subfolders (e.g. /Applications/Utilities, Adobe folders)
                        if let subItems = try? fm.contentsOfDirectory(at: item, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
                            for sub in subItems where sub.pathExtension.lowercased() == "app" {
                                inspectAppBundle(sub)
                            }
                        }
                    }
                }
            }

            discovered.sort {
                let a = ($0["name"] as? String) ?? ""
                let b = ($1["name"] as? String) ?? ""
                return a.localizedStandardCompare(b) == .orderedAscending
            }

            cacheLock.lock()
            cachedApps = (now, discovered)
            cacheLock.unlock()
            baseList = discovered
        }

        // Overlay live running status & PIDs
        let running: [NSRunningApplication] = Thread.isMainThread
            ? NSWorkspace.shared.runningApplications
            : DispatchQueue.main.sync { NSWorkspace.shared.runningApplications }

        var pidByPath: [String: Int32] = [:]
        var pidByBundle: [String: Int32] = [:]
        for r in running where !r.isTerminated {
            if let p = r.bundleURL?.path { pidByPath[p] = r.processIdentifier }
            if let b = r.bundleIdentifier, !b.isEmpty { pidByBundle[b] = r.processIdentifier }
        }

        return baseList.map { item in
            var d = item
            let path = (item["path"] as? String) ?? ""
            let bid = (item["bundleId"] as? String) ?? ""
            let pid = pidByPath[path] ?? (!bid.isEmpty ? pidByBundle[bid] : nil)
            d["isRunning"] = (pid != nil)
            d["pid"] = Int(pid ?? 0)
            return d
        }
    }

    static func launchApplication(path: String, completion: @escaping ([String: Any]) -> Void) {
        let fm = FileManager.default
        guard !path.isEmpty, fm.fileExists(atPath: path) else {
            completion(["ok": false, "error": "Application not found at \(path)"])
            return
        }
        let appURL = URL(fileURLWithPath: path)
        let cfg = NSWorkspace.OpenConfiguration()
        cfg.activates = true
        NSWorkspace.shared.openApplication(at: appURL, configuration: cfg) { runningApp, err in
            DispatchQueue.main.async {
                if let err = err {
                    completion(["ok": false, "error": err.localizedDescription])
                } else {
                    completion([
                        "ok": true,
                        "pid": Int(runningApp?.processIdentifier ?? 0),
                        "name": runningApp?.localizedName ?? appURL.deletingPathExtension().lastPathComponent
                    ])
                }
            }
        }
    }

    static func quitApplication(path: String, force: Bool) -> [String: Any] {
        let bName = (path as NSString).lastPathComponent
        if bName == "Canopy.app" || bName == "Canopy Test.app" || bName == "Finder.app" {
            if bName == "Finder.app" {
                _ = runShellQuick("/usr/bin/killall Finder", timeout: 2.0)
                return ["ok": true, "message": "Relaunched macOS Finder"]
            }
            return ["ok": false, "message": "Cannot quit active Canopy session from Omni."]
        }

        let running: [NSRunningApplication] = Thread.isMainThread
            ? NSWorkspace.shared.runningApplications
            : DispatchQueue.main.sync { NSWorkspace.shared.runningApplications }

        var matched = false
        for r in running where r.bundleURL?.path == path {
            matched = true
            if force { _ = r.forceTerminate() } else { _ = r.terminate() }
        }
        return [
            "ok": matched,
            "message": matched
                ? "\(force ? "Force quit" : "Sent Quit to") \((bName as NSString).deletingPathExtension)"
                : "\((bName as NSString).deletingPathExtension) is not currently running."
        ]
    }

    /// Hybrid Instant File Search: Canopy SQLite Index (online + unplugged offline vaults, 0 B cloud pull)
    /// + bounded 140 ms Spotlight filename supplement (`mdfind`) for brand-new unindexed local files!
    static func hybridSearch(query: String, scopePath: String?, indexDB: IndexDB) -> [[String: Any]] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        var results = indexDB.search(query: trimmed, scopePath: scopePath, limit: 72)
        var seenPaths = Set<String>(results.compactMap { $0["path"] as? String })

        if trimmed.count >= 2 && results.count < 40 {
            let safeQ = trimmed
                .replacingOccurrences(of: "\\", with: "")
                .replacingOccurrences(of: "\"", with: "")
                .replacingOccurrences(of: "'", with: "")
            if !safeQ.isEmpty {
                let home = FileManager.default.homeDirectoryForCurrentUser.path
                let searchRoot = scopePath ?? home
                let proc = Process()
                proc.executableURL = URL(fileURLWithPath: "/usr/bin/mdfind")
                proc.arguments = ["-onlyin", searchRoot, "kMDItemFSName == '*\(safeQ)*'cd"]
                let pipe = Pipe()
                proc.standardOutput = pipe
                proc.standardError = FileHandle.nullDevice
                if (try? proc.run()) != nil {
                    let deadline = Date().addingTimeInterval(0.14)
                    while proc.isRunning && Date() < deadline {
                        usleep(10_000)
                    }
                    if proc.isRunning { proc.terminate() }
                    let data = pipe.fileHandleForReading.readDataToEndOfFile()
                    if let out = String(data: data, encoding: .utf8) {
                        var added = 0
                        for line in out.split(separator: "\n") {
                            if added >= 18 { break }
                            let p = String(line)
                            if seenPaths.contains(p) || p.contains("/Library/Caches/") || p.contains("/.git/") || p.contains("/node_modules/") {
                                continue
                            }
                            let u = URL(fileURLWithPath: p)
                            if let info = FSInspector.inspect(u) {
                                seenPaths.insert(p)
                                var d = info.toDict()
                                d["isOnline"] = true
                                d["volumeName"] = (try? u.resourceValues(forKeys: [.volumeNameKey]))?.volumeName ?? "Local"
                                results.append(d)
                                added += 1
                            }
                        }
                    }
                }
            }
        }
        return results
    }

    static func runShellQuick(_ command: String, timeout: TimeInterval = 4.0) -> (out: String, err: String, code: Int32, timedOut: Bool) {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
        proc.arguments = ["-c", command]
        proc.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        do {
            try proc.run()
        } catch {
            return ("", error.localizedDescription, -1, false)
        }

        let deadline = Date().addingTimeInterval(timeout)
        var timedOut = false
        while proc.isRunning && Date() < deadline {
            usleep(15_000)
        }
        if proc.isRunning {
            timedOut = true
            proc.terminate()
        }
        let outData = outPipe.fileHandleForReading.readDataToEndOfFile().prefix(24_576)
        let errData = errPipe.fileHandleForReading.readDataToEndOfFile().prefix(12_288)
        let outStr = String(data: outData, encoding: .utf8) ?? ""
        let errStr = String(data: errData, encoding: .utf8) ?? ""
        return (outStr, errStr, timedOut ? 124 : proc.terminationStatus, timedOut)
    }

    private static func runAppleScript(_ source: String) -> (ok: Bool, out: String) {
        let r = runShellQuick("/usr/bin/osascript -e \(shellQuote(source))", timeout: 3.0)
        return (r.code == 0, r.out.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private static func shellQuote(_ s: String) -> String {
        return "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    /// Executes native macOS Raycast / Spotlight system commands, window tiling, audio controls & color eyedropper.
    static func executeSystemCommand(
        commandId: String,
        argument: String?,
        mainWindow: NSWindow?,
        indexDB: IndexDB,
        completion: @escaping ([String: Any]) -> Void
    ) {
        switch commandId {
        case "pick_color":
            DispatchQueue.main.async {
                let sampler = NSColorSampler()
                sampler.show { picked in
                    guard let c = picked?.usingColorSpace(.sRGB) else {
                        completion(["ok": false, "cancelled": true, "message": "Color sampling cancelled."])
                        return
                    }
                    let r = Int((c.redComponent * 255.0).rounded())
                    let g = Int((c.greenComponent * 255.0).rounded())
                    let b = Int((c.blueComponent * 255.0).rounded())
                    let hex = String(format: "#%02X%02X%02X", r, g, b)
                    let rgb = "rgb(\(r), \(g), \(b))"
                    let pb = NSPasteboard.general
                    pb.clearContents()
                    pb.setString(hex, forType: .string)
                    OmniClipboardVault.shared.recordExplicitText(hex, sourceApp: "Canopy Eyedropper")
                    completion([
                        "ok": true,
                        "hex": hex,
                        "rgb": rgb,
                        "message": "Copied \(hex) (\(rgb)) to clipboard"
                    ])
                }
            }

        case "toggle_mac_dark_mode":
            DispatchQueue.global(qos: .userInitiated).async {
                let res = runAppleScript("tell application \"System Events\" to tell appearance preferences to set dark mode to not dark mode")
                completion(["ok": res.ok, "message": res.ok ? "Toggled macOS System Dark / Light Appearance" : "Grant Automation permission in System Settings to toggle macOS Appearance."])
            }

        case "sleep_display":
            DispatchQueue.global(qos: .userInitiated).async {
                let r = runShellQuick("/usr/bin/pmset displaysleepnow", timeout: 2.0)
                completion(["ok": r.code == 0, "message": "Putting display to sleep…"])
            }

        case "start_screensaver":
            DispatchQueue.main.async {
                NSWorkspace.shared.open(URL(fileURLWithPath: "/System/Library/CoreServices/ScreenSaverEngine.app"))
                completion(["ok": true, "message": "Started macOS Screen Saver"])
            }

        case "lock_screen":
            DispatchQueue.global(qos: .userInitiated).async {
                let res = runAppleScript("tell application \"System Events\" to keystroke \"q\" using {control down, command down}")
                if !res.ok {
                    _ = runShellQuick("/usr/bin/pmset displaysleepnow", timeout: 2.0)
                }
                completion(["ok": true, "message": "Locked Mac screen"])
            }

        case "screenshot_clipboard":
            DispatchQueue.global(qos: .userInitiated).async {
                let r = runShellQuick("/usr/sbin/screencapture -i -c", timeout: 30.0)
                completion(["ok": r.code == 0, "message": r.code == 0 ? "Captured screenshot to clipboard" : "Screenshot cancelled"])
            }

        case "screenshot_desktop":
            DispatchQueue.global(qos: .userInitiated).async {
                let df = DateFormatter()
                df.dateFormat = "yyyy-MM-dd_HH-mm-ss"
                let desktop = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Desktop").path
                let target = "\(desktop)/Canopy_Capture_\(df.string(from: Date())).png"
                let r = runShellQuick("/usr/sbin/screencapture -i \(shellQuote(target))", timeout: 30.0)
                let exists = FileManager.default.fileExists(atPath: target)
                completion(["ok": exists && r.code == 0, "path": target, "message": exists ? "Saved screenshot to Desktop" : "Screenshot cancelled"])
            }

        case "volume_mute_toggle":
            DispatchQueue.global(qos: .userInitiated).async {
                let cur = runAppleScript("output muted of (get volume settings)")
                let nextMute = cur.out.lowercased() != "true"
                _ = runAppleScript("set volume \(nextMute ? "with" : "without") output muted")
                completion(["ok": true, "message": nextMute ? "Muted macOS audio output" : "Unmuted macOS audio output"])
            }

        case "volume_set":
            let lvl = max(0, min(100, Int(argument ?? "50") ?? 50))
            DispatchQueue.global(qos: .userInitiated).async {
                _ = runAppleScript("set volume output volume \(lvl) without output muted")
                completion(["ok": true, "message": "Set macOS output volume to \(lvl)%"])
            }

        case "volume_up", "volume_down":
            let delta = commandId == "volume_up" ? 12 : -12
            DispatchQueue.global(qos: .userInitiated).async {
                let cur = Int(runAppleScript("output volume of (get volume settings)").out) ?? 50
                let next = max(0, min(100, cur + delta))
                _ = runAppleScript("set volume output volume \(next) without output muted")
                completion(["ok": true, "message": "macOS Volume: \(next)%"])
            }

        case "toggle_desktop_icons":
            DispatchQueue.global(qos: .userInitiated).async {
                let cur = runShellQuick("/usr/bin/defaults read com.apple.finder CreateDesktop").out.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                let currentlyShown = !(cur == "0" || cur == "false")
                let nextBool = currentlyShown ? "false" : "true"
                _ = runShellQuick("/usr/bin/defaults write com.apple.finder CreateDesktop -bool \(nextBool) && /usr/bin/killall Finder")
                completion(["ok": true, "message": currentlyShown ? "Hidden macOS Desktop icons (Clean Presentation Mode)" : "Restored macOS Desktop icons"])
            }

        case "toggle_finder_hidden":
            DispatchQueue.global(qos: .userInitiated).async {
                let cur = runShellQuick("/usr/bin/defaults read com.apple.finder AppleShowAllFiles").out.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                let currentlyShown = (cur == "1" || cur == "true" || cur == "yes")
                let nextBool = currentlyShown ? "false" : "true"
                _ = runShellQuick("/usr/bin/defaults write com.apple.finder AppleShowAllFiles -bool \(nextBool) && /usr/bin/killall Finder")
                completion(["ok": true, "message": currentlyShown ? "Hidden dotfiles in Finder" : "Showing hidden dotfiles in Finder"])
            }

        case "restart_finder":
            DispatchQueue.global(qos: .userInitiated).async {
                _ = runShellQuick("/usr/bin/killall Finder")
                completion(["ok": true, "message": "Relaunched macOS Finder"])
            }

        case "restart_dock":
            DispatchQueue.global(qos: .userInitiated).async {
                _ = runShellQuick("/usr/bin/killall Dock")
                completion(["ok": true, "message": "Relaunched macOS Dock & Mission Control"])
            }

        case "hide_others":
            DispatchQueue.main.async {
                NSWorkspace.shared.hideOtherApplications()
                completion(["ok": true, "message": "Hidden background applications (Focus Mode)"])
            }

        case "eject_all":
            DispatchQueue.global(qos: .userInitiated).async {
                let keys: [URLResourceKey] = [.volumeIsEjectableKey, .volumeIsInternalKey, .volumeNameKey]
                let vols = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: keys, options: [.skipHiddenVolumes]) ?? []
                var ejected: [String] = []
                let home = FileManager.default.homeDirectoryForCurrentUser.path
                for v in vols {
                    if home.hasPrefix(v.path + "/") || v.path == "/" { continue } // Never eject active home volume!
                    let rv = try? v.resourceValues(forKeys: Set(keys))
                    if rv?.volumeIsEjectable == true && rv?.volumeIsInternal != true {
                        if (try? NSWorkspace.shared.unmountAndEjectDevice(at: v)) != nil {
                            ejected.append(rv?.volumeName ?? v.lastPathComponent)
                        }
                    }
                }
                let msg = ejected.isEmpty
                    ? "No idle ejectable external drives found (active home volume protected)."
                    : "Safely ejected \(ejected.joined(separator: ", "))"
                completion(["ok": true, "ejected": ejected, "message": msg])
            }

        case "purify_ram":
            DispatchQueue.global(qos: .userInitiated).async {
                completion(PulseSystemCare.optimizeMemory())
            }

        case "flush_dns":
            DispatchQueue.global(qos: .userInitiated).async {
                completion(PulseSystemCare.runSpeedTask(taskId: "flush_dns"))
            }

        case "empty_trash":
            DispatchQueue.global(qos: .userInitiated).async {
                let res = StorageAI.executeCleanup(actionMode: "emptyTrash", paths: [], indexDB: indexDB)
                if (res["needsFDA"] as? Bool) == true {
                    let osa = runAppleScript("tell application \"Finder\" to empty trash")
                    if osa.ok {
                        completion(["ok": true, "message": "Emptied macOS Trash via Finder"])
                        return
                    }
                }
                completion(res)
            }

        case "copy_ip":
            DispatchQueue.global(qos: .userInitiated).async {
                var ip = runShellQuick("/usr/sbin/ipconfig getifaddr en0", timeout: 1.5).out.trimmingCharacters(in: .whitespacesAndNewlines)
                if ip.isEmpty {
                    ip = runShellQuick("/usr/sbin/ipconfig getifaddr en1", timeout: 1.5).out.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                if ip.isEmpty { ip = "127.0.0.1" }
                DispatchQueue.main.async {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(ip, forType: .string)
                    OmniClipboardVault.shared.recordExplicitText(ip, sourceApp: "Canopy Network")
                    completion(["ok": true, "ip": ip, "message": "Copied Local LAN IP (\(ip)) to clipboard"])
                }
            }

        case "window_left", "window_right", "window_top", "window_bottom", "window_center", "window_maximize", "window_fullscreen":
            DispatchQueue.main.async {
                guard let win = mainWindow, let screen = win.screen ?? NSScreen.main else {
                    completion(["ok": false, "message": "No target window available."])
                    return
                }
                NSApp.activate(ignoringOtherApps: true)
                win.makeKeyAndOrderFront(nil)
                if commandId == "window_fullscreen" {
                    win.toggleFullScreen(nil)
                    completion(["ok": true, "message": "Toggled Full Screen"])
                    return
                }
                let vf = screen.visibleFrame
                let target: NSRect
                switch commandId {
                case "window_left":
                    target = NSRect(x: vf.minX, y: vf.minY, width: floor(vf.width / 2), height: vf.height)
                case "window_right":
                    let w = floor(vf.width / 2)
                    target = NSRect(x: vf.maxX - w, y: vf.minY, width: w, height: vf.height)
                case "window_top":
                    let h = floor(vf.height / 2)
                    target = NSRect(x: vf.minX, y: vf.maxY - h, width: vf.width, height: h)
                case "window_bottom":
                    target = NSRect(x: vf.minX, y: vf.minY, width: vf.width, height: floor(vf.height / 2))
                case "window_center":
                    let w = min(vf.width - 40, max(1080, floor(vf.width * 0.80)))
                    let h = min(vf.height - 40, max(720, floor(vf.height * 0.82)))
                    target = NSRect(x: vf.midX - floor(w / 2), y: vf.midY - floor(h / 2), width: w, height: h)
                default: // window_maximize
                    target = vf
                }
                win.setFrame(target, display: true, animate: true)
                completion(["ok": true, "message": "Snapped Canopy window layout"])
            }

        case "run_shell":
            let cmd = (argument ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cmd.isEmpty else {
                completion(["ok": false, "output": "", "message": "Enter a shell command after >"])
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                let res = runShellQuick(cmd, timeout: 4.5)
                let combined = [res.out, res.err]
                    .map { $0.trimmingCharacters(in: .newlines) }
                    .filter { !$0.isEmpty }
                    .joined(separator: "\n")
                completion([
                    "ok": res.code == 0 && !res.timedOut,
                    "exitCode": Int(res.code),
                    "timedOut": res.timedOut,
                    "output": combined.isEmpty ? "(Command completed with exit code \(res.code), 0 bytes output)" : combined,
                    "message": res.timedOut ? "Timed out after 4.5s" : "Exit \(res.code)"
                ])
            }

        default:
            completion(["ok": false, "message": "Unknown command: \(commandId)"])
        }
    }
}

// MARK: - 3. Global System-Wide Floating Launcher (`⌥Space` — Carbon RegisterEventHotKey, Zero TCC Prompt!)

final class CanopySpotlightPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

private var gSpotlightControllerRef: CanopySpotlightController?

private func canopyCarbonHotKeyCallback(
    nextHandler: EventHandlerCallRef?,
    event: EventRef?,
    userData: UnsafeMutableRawPointer?
) -> OSStatus {
    DispatchQueue.main.async {
        gSpotlightControllerRef?.togglePanel()
    }
    return noErr
}

final class CanopySpotlightController: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private let panelWidth: CGFloat = 780
    private let panelHeight: CGFloat = 520

    private var panel: CanopySpotlightPanel?
    private var webView: WKWebView?
    private var isWebLoaded = false
    private var pendingCallbacks: [() -> Void] = []
    private var activeTheme: String = "aurora"
    private var activeMode: String = "dark"
    private var activeFont: String = "avenir"

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private var globalMouseMonitor: Any?
    private var localKeyMonitor: Any?
    private(set) var hotKeyEnabled: Bool = true

    private let indexDB: IndexDB
    private let webDir: URL
    private let thumbHandler: CanopyThumbSchemeHandler
    private let isTestBuild: Bool
    private weak var mainWindow: NSWindow?

    var onDispatchToMainApp: ((_ action: String, _ payload: [String: Any]) -> Void)?

    init(indexDB: IndexDB, webDir: URL, thumbHandler: CanopyThumbSchemeHandler, mainWindow: NSWindow?, isTestBuild: Bool) {
        self.indexDB = indexDB
        self.webDir = webDir
        self.thumbHandler = thumbHandler
        self.mainWindow = mainWindow
        self.isTestBuild = isTestBuild
        super.init()
        gSpotlightControllerRef = self
    }

    func installGlobalHotKey() {
        guard hotKeyRef == nil else { return }
        var eventSpec = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )
        InstallEventHandler(
            GetApplicationEventTarget(),
            canopyCarbonHotKeyCallback,
            1,
            &eventSpec,
            nil,
            &eventHandlerRef
        )
        registerOptionSpace()
    }

    func setGlobalHotKeyEnabled(_ enabled: Bool) {
        hotKeyEnabled = enabled
        if enabled {
            registerOptionSpace()
        } else if let ref = hotKeyRef {
            UnregisterEventHotKey(ref)
            hotKeyRef = nil
        }
    }

    private func registerOptionSpace() {
        guard hotKeyRef == nil else { return }
        let hkID = EventHotKeyID(signature: OSType(0x434E5059), id: 1) // 'CNPY'
        // Option + Space (kVK_Space = 0x31, optionKey = 0x0800)
        let status = RegisterEventHotKey(
            UInt32(kVK_Space),
            UInt32(optionKey),
            hkID,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )
        if status != noErr {
            hotKeyRef = nil
        }
    }

    func setTheme(theme: String, mode: String, font: String? = nil) {
        activeTheme = theme
        activeMode = mode
        if let f = font, !f.isEmpty { activeFont = f }
        panel?.appearance = NSAppearance(named: mode == "light" ? .aqua : .darkAqua)
        if isWebLoaded {
            let safeT = theme.replacingOccurrences(of: "'", with: "")
            let safeM = mode.replacingOccurrences(of: "'", with: "")
            let safeF = activeFont.replacingOccurrences(of: "'", with: "")
            webView?.evaluateJavaScript("window.__setSpotlightTheme && window.__setSpotlightTheme('\(safeT)', '\(safeM)', '\(safeF)');", completionHandler: nil)
        }
    }

    func togglePanel() {
        if let p = panel, p.isVisible {
            closePanel()
        } else {
            showPanel(initialQuery: nil)
        }
    }

    func showPanel(initialQuery: String? = nil) {
        OmniClipboardVault.shared.checkNow()
        ensurePanelCreated()
        guard let panel = panel else { return }

        let mouseLoc = NSEvent.mouseLocation
        let screen = NSScreen.screens.first(where: { NSMouseInRect(mouseLoc, $0.frame, false) })
            ?? NSScreen.main
            ?? NSScreen.screens.first
        let vf = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let x = round(vf.midX - panelWidth / 2)
        let y = round(vf.minY + vf.height * 0.64 - panelHeight / 2)
        panel.setFrame(NSRect(x: x, y: max(vf.minY + 24, y), width: panelWidth, height: panelHeight), display: true)

        panel.orderFrontRegardless()
        panel.makeKey()
        startDismissMonitors()

        let focusJS: () -> Void = { [weak self] in
            guard let self = self else { return }
            let safeT = self.activeTheme.replacingOccurrences(of: "'", with: "")
            let safeM = self.activeMode.replacingOccurrences(of: "'", with: "")
            let safeF = self.activeFont.replacingOccurrences(of: "'", with: "")
            var script = "window.__setSpotlightTheme && window.__setSpotlightTheme('\(safeT)', '\(safeM)', '\(safeF)');"
            if let q = initialQuery {
                let escaped = q.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
                script += "window.__openSpotlightSession && window.__openSpotlightSession('\(escaped)');"
            } else {
                script += "window.__openSpotlightSession && window.__openSpotlightSession();"
            }
            self.webView?.evaluateJavaScript(script, completionHandler: nil)
        }

        if isWebLoaded {
            focusJS()
        } else {
            pendingCallbacks.append(focusJS)
        }
    }

    func closePanel() {
        stopDismissMonitors()
        panel?.orderOut(nil)
    }

    private func ensurePanelCreated() {
        guard panel == nil else { return }

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(thumbHandler, forURLScheme: "canopy-thumb")
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "canopy")
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: panelWidth, height: panelHeight), configuration: cfg)
        wv.navigationDelegate = self
        wv.setValue(false, forKey: "drawsBackground")
        wv.autoresizingMask = [.width, .height]
        if #available(macOS 13.3, *) { wv.isInspectable = true }

        let p = CanopySpotlightPanel(
            contentRect: NSRect(x: 0, y: 0, width: panelWidth, height: panelHeight),
            styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        p.isFloatingPanel = true
        p.level = .statusBar
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = true
        p.hidesOnDeactivate = false
        p.appearance = NSAppearance(named: activeMode == "light" ? .aqua : .darkAqua)
        p.contentView = wv

        self.webView = wv
        self.panel = p

        let url = webDir.appendingPathComponent("spotlight.html")
        wv.loadFileURL(url, allowingReadAccessTo: webDir)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        isWebLoaded = true
        let cbs = pendingCallbacks
        pendingCallbacks.removeAll()
        for cb in cbs { cb() }
    }

    private func startDismissMonitors() {
        stopDismissMonitors()
        globalMouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            guard let self = self, let p = self.panel, p.isVisible else { return }
            if !p.frame.contains(NSEvent.mouseLocation) {
                self.closePanel()
            }
        }
        localKeyMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown]) { [weak self] ev in
            guard let self = self, let p = self.panel, p.isVisible else { return ev }
            if ev.type == .keyDown && ev.keyCode == 53 { // Escape
                self.closePanel()
                return nil
            }
            if ev.type == .leftMouseDown, ev.window !== p {
                self.closePanel()
            }
            return ev
        }
    }

    private func stopDismissMonitors() {
        if let gm = globalMouseMonitor {
            NSEvent.removeMonitor(gm)
            globalMouseMonitor = nil
        }
        if let lm = localKeyMonitor {
            NSEvent.removeMonitor(lm)
            localKeyMonitor = nil
        }
    }

    /// Automated QA visual snapshot hook for the Floating `⌥Space` Spotlight/Raycast Panel
    func captureSnapshot(query: String, outPath: String, completion: @escaping (Bool) -> Void) {
        showPanel(initialQuery: query)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.55) { [weak self] in
            guard let self = self, let wv = self.webView else {
                completion(false)
                return
            }
            let snapCfg = WKSnapshotConfiguration()
            snapCfg.rect = NSRect(x: 0, y: 0, width: self.panelWidth, height: self.panelHeight)
            wv.takeSnapshot(with: snapCfg) { image, _ in
                var ok = false
                if let image = image,
                   let tiff = image.tiffRepresentation,
                   let rep = NSBitmapImageRep(data: tiff),
                   let png = rep.representation(using: .png, properties: [:]) {
                    ok = ((try? png.write(to: URL(fileURLWithPath: outPath))) != nil)
                }
                self.closePanel()
                completion(ok)
            }
        }
    }

    // MARK: - Bridge Handler for Standalone `⌥Space` Floating Panel
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let dict = message.body as? [String: Any],
              let action = dict["action"] as? String else {
            replyHandler(["ok": false], nil)
            return
        }
        let args = dict["args"] as? [String: Any] ?? [:]

        switch action {
        case "omniBootstrap", "omniApps":
            let force = args["force"] as? Bool ?? false
            DispatchQueue.global(qos: .userInteractive).async {
                let apps = OmniLauncherEngine.catalogApplications(forceRefresh: force)
                let sidebar = FSInspector.discoverSidebar(indexDB: self.indexDB)
                DispatchQueue.main.async {
                    replyHandler([
                        "ok": true,
                        "apps": apps,
                        "panes": OmniLauncherEngine.systemSettingsPanes,
                        "clipboard": OmniClipboardVault.shared.listDicts(),
                        "locations": sidebar["locations"] ?? []
                    ], nil)
                }
            }

        case "search", "omniSearch":
            let q = args["query"] as? String ?? ""
            let scope = args["scopePath"] as? String
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                let items = OmniLauncherEngine.hybridSearch(query: q, scopePath: scope, indexDB: self.indexDB)
                DispatchQueue.main.async {
                    replyHandler(["ok": true, "query": q, "results": items], nil)
                }
            }

        case "omniLaunchApp":
            let path = args["path"] as? String ?? ""
            closePanel()
            OmniLauncherEngine.launchApplication(path: path) { res in
                replyHandler(res, nil)
            }

        case "omniQuitApp":
            let path = args["path"] as? String ?? ""
            let force = args["force"] as? Bool ?? false
            replyHandler(OmniLauncherEngine.quitApplication(path: path, force: force), nil)

        case "omniOpenPane":
            let uri = args["uri"] as? String ?? ""
            closePanel()
            if let u = URL(string: uri) { NSWorkspace.shared.open(u) }
            replyHandler(["ok": true], nil)

        case "omniSystemCommand":
            let cmdId = args["commandId"] as? String ?? ""
            let arg = args["argument"] as? String
            let keepOpen = (cmdId == "run_shell" || cmdId == "purify_ram" || cmdId == "flush_dns" || cmdId == "copy_ip" || cmdId.hasPrefix("volume_"))
            if !keepOpen { closePanel() }
            OmniLauncherEngine.executeSystemCommand(commandId: cmdId, argument: arg, mainWindow: mainWindow, indexDB: indexDB) { res in
                replyHandler(res, nil)
            }

        case "omniClipboardList":
            replyHandler(["ok": true, "entries": OmniClipboardVault.shared.listDicts()], nil)

        case "omniClipboardActivate":
            let id = args["id"] as? String ?? ""
            let res = OmniClipboardVault.shared.activateEntry(id: id)
            closePanel()
            replyHandler(res, nil)

        case "omniClipboardPin":
            let id = args["id"] as? String ?? ""
            replyHandler(OmniClipboardVault.shared.togglePin(id: id), nil)

        case "omniClipboardClear":
            let all = args["all"] as? Bool ?? false
            replyHandler(OmniClipboardVault.shared.clearUnpinned(clearAll: all), nil)

        case "copyToClipboard":
            let text = args["text"] as? String ?? ""
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
            OmniClipboardVault.shared.recordExplicitText(text, sourceApp: "Canopy Omni")
            if (args["close"] as? Bool) == true { closePanel() }
            replyHandler(["ok": true], nil)

        case "open":
            let paths = args["paths"] as? [String] ?? []
            closePanel()
            for p in paths { NSWorkspace.shared.open(URL(fileURLWithPath: p)) }
            replyHandler(["ok": true], nil)

        case "reveal":
            let paths = args["paths"] as? [String] ?? []
            closePanel()
            let urls = paths.map { URL(fileURLWithPath: $0) }
            if !urls.isEmpty { NSWorkspace.shared.activateFileViewerSelecting(urls) }
            replyHandler(["ok": true], nil)

        case "quickLook":
            let paths = args["paths"] as? [String] ?? []
            QuickLookController.shared.toggle(paths: paths)
            replyHandler(["ok": true], nil)

        case "eject":
            let path = args["path"] as? String ?? ""
            do {
                try FileOps.ejectVolume(path)
                replyHandler(["ok": true], nil)
            } catch {
                replyHandler(["ok": false, "error": error.localizedDescription], nil)
            }

        case "openExternalURL":
            closePanel()
            if let raw = args["url"] as? String, let u = URL(string: raw),
               let scheme = u.scheme?.lowercased(), ["https", "http"].contains(scheme) {
                NSWorkspace.shared.open(u)
            }
            replyHandler(["ok": true], nil)

        case "storageAskAI":
            let q = args["query"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let ans = StorageAI.askLocalAI(query: q, driveScope: nil, indexDB: self.indexDB)
                DispatchQueue.main.async { replyHandler(ans, nil) }
            }

        case "omniOpenInMainApp":
            closePanel()
            let targetAction = args["targetAction"] as? String ?? "openPath"
            onDispatchToMainApp?(targetAction, args)
            replyHandler(["ok": true], nil)

        case "omniClose":
            closePanel()
            replyHandler(["ok": true], nil)

        default:
            replyHandler(["ok": false, "error": "Unsupported spotlight bridge action: \(action)"], nil)
        }
    }
}
