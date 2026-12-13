import Cocoa
import WebKit

/// Native macOS Menu Bar Widget (`NSStatusItem` + Live Frosted-Glass Sanctuary `NSPopover`) for Canopy Pulse.
/// Uses 0.0% idle background CPU — live 2.0s telemetry polling runs ONLY while the popover is open on screen.
final class PulseMenuBarController: NSObject, NSPopoverDelegate, WKScriptMessageHandlerWithReply {
    private var statusItem: NSStatusItem?
    private var popover: NSPopover?
    private var webView: WKWebView?
    private var liveTimer: Timer?
    private let indexDB: IndexDB
    private let webDir: URL
    private let isTestBuild: Bool

    var onOpenMainApp: ((_ page: String, _ subTab: String?, _ openDrivePath: String?) -> Void)?

    init(indexDB: IndexDB, webDir: URL, isTestBuild: Bool) {
        self.indexDB = indexDB
        self.webDir = webDir
        self.isTestBuild = isTestBuild
        super.init()
    }

    func install() {
        guard statusItem == nil else { return }
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let btn = item.button {
            btn.image = Self.makeMenuBarLeafIcon()
            btn.imagePosition = .imageLeading
            btn.font = NSFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .semibold)
            btn.title = isTestBuild ? " Pulse·T" : " Pulse"
            btn.toolTip = isTestBuild
                ? "Canopy Pulse (Local Test Build) — Live Mac Vitals, Drives, Cloud & Smart Care"
                : "Canopy Pulse — Live Mac Vitals, Drives, Cloud & Smart Care"
            btn.target = self
            btn.action = #selector(togglePopover(_:))
        }
        self.statusItem = item
    }

    /// Crisp vector dual-leaf Canopy mark rendered at Retina resolution for macOS Menu Bar
    private static func makeMenuBarLeafIcon() -> NSImage {
        let sz = NSSize(width: 17, height: 17)
        let img = NSImage(size: sz, flipped: false) { _ in
            let lower = NSBezierPath()
            lower.move(to: NSPoint(x: 2.6, y: 4.3))
            lower.curve(to: NSPoint(x: 14.2, y: 6.2),
                        controlPoint1: NSPoint(x: 5.8, y: 7.4),
                        controlPoint2: NSPoint(x: 10.2, y: 7.8))
            lower.curve(to: NSPoint(x: 13.7, y: 3.1),
                        controlPoint1: NSPoint(x: 14.5, y: 5.1),
                        controlPoint2: NSPoint(x: 14.4, y: 3.9))
            lower.curve(to: NSPoint(x: 2.6, y: 4.3),
                        controlPoint1: NSPoint(x: 10.4, y: 4.9),
                        controlPoint2: NSPoint(x: 6.4, y: 5.2))
            lower.close()
            NSColor(calibratedRed: 0.22, green: 0.74, blue: 0.97, alpha: 1.0).setFill()
            lower.fill()

            let upper = NSBezierPath()
            upper.move(to: NSPoint(x: 2.0, y: 6.5))
            upper.curve(to: NSPoint(x: 14.1, y: 12.6),
                        controlPoint1: NSPoint(x: 5.0, y: 11.2),
                        controlPoint2: NSPoint(x: 9.6, y: 12.8))
            upper.curve(to: NSPoint(x: 14.1, y: 5.9),
                        controlPoint1: NSPoint(x: 15.0, y: 12.4),
                        controlPoint2: NSPoint(x: 15.1, y: 8.9))
            upper.curve(to: NSPoint(x: 2.0, y: 6.5),
                        controlPoint1: NSPoint(x: 10.7, y: 7.9),
                        controlPoint2: NSPoint(x: 6.4, y: 8.3))
            upper.close()
            NSColor(calibratedRed: 0.45, green: 0.96, blue: 0.42, alpha: 1.0).setFill()
            upper.fill()
            return true
        }
        img.isTemplate = false
        return img
    }

    private func ensurePopoverLoaded() {
        guard popover == nil else { return }
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "pulseMenu")
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 388, height: 558), configuration: cfg)
        wv.setValue(false, forKey: "drawsBackground")

        let vc = NSViewController()
        let container = NSView(frame: NSRect(x: 0, y: 0, width: 388, height: 558))
        wv.frame = container.bounds
        wv.autoresizingMask = [.width, .height]
        container.addSubview(wv)
        vc.view = container

        let pop = NSPopover()
        pop.contentSize = NSSize(width: 388, height: 558)
        pop.behavior = .transient
        pop.animates = true
        pop.appearance = NSAppearance(named: .darkAqua)
        pop.contentViewController = vc
        pop.delegate = self

        let htmlURL = webDir.appendingPathComponent("menubar.html")
        wv.loadFileURL(htmlURL, allowingReadAccessTo: webDir)

        self.webView = wv
        self.popover = pop
    }

    @objc func togglePopover(_ sender: AnyObject?) {
        ensurePopoverLoaded()
        guard let pop = popover, let btn = statusItem?.button else { return }
        if pop.isShown {
            pop.performClose(sender)
        } else {
            pop.show(relativeTo: btn.bounds, of: btn, preferredEdge: .minY)
            pop.contentViewController?.view.window?.makeKey()
            pushLiveSnapshot()
            startLivePolling()
        }
    }

    func closePopover() {
        popover?.performClose(nil)
    }

    func popoverDidClose(_ notification: Notification) {
        stopLivePolling()
    }

    private func startLivePolling() {
        stopLivePolling()
        let t = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            guard let self = self, self.popover?.isShown == true else {
                self?.stopLivePolling()
                return
            }
            self.pushLiveSnapshot()
        }
        t.tolerance = 0.25
        RunLoop.main.add(t, forMode: .common)
        liveTimer = t
    }

    private func stopLivePolling() {
        liveTimer?.invalidate()
        liveTimer = nil
    }

    private func buildSnapshotPayload() -> [String: Any] {
        let vitals = PulseSystemCare.liveVitals(includeProcesses: true)
        let sb = FSInspector.discoverSidebar(indexDB: indexDB)
        let rawLocs = (sb["locations"] as? [[String: Any]]) ?? []

        var drives: [[String: Any]] = []
        for loc in rawLocs {
            let id = loc["id"] as? String ?? ""
            let path = loc["path"] as? String ?? ""
            let rawName = loc["name"] as? String ?? "Drive"
            if id == "loc:home" || path.hasPrefix("__") || path.hasSuffix("/.Trash") || rawName == "Trash" { continue }
            let isOnline = (loc["isOnline"] as? Bool) ?? true
            if !isOnline { continue }
            let isEjectable = (loc["isEjectable"] as? Bool) ?? false
            let rawKind = loc["kind"] as? String ?? "drive"
            let vUUID = loc["volumeUUID"] as? String ?? ""
            let isCloud = rawKind == "cloud" || vUUID.hasPrefix("cloud:") || FSInspector.isCloudPath(path)

            var displayName = rawName
            var sub = isCloud ? "Cloud Synced" : (isEjectable ? "External" : "Internal SSD")
            if isCloud && rawName.lowercased().hasPrefix("googledrive-") {
                displayName = "Google Drive"
                sub = String(rawName.dropFirst("GoogleDrive-".count))
            } else if isCloud && rawName.lowercased().hasPrefix("onedrive-") {
                displayName = "OneDrive"
                sub = String(rawName.dropFirst("OneDrive-".count))
            }

            let tot = (loc["totalBytes"] as? NSNumber)?.int64Value ?? 0
            let free = (loc["freeBytes"] as? NSNumber)?.int64Value ?? 0
            let used = max(0, tot - free)
            let pct = (!isCloud && tot > 0) ? Int(min(100, max(3, round((Double(used) / Double(tot)) * 100.0)))) : 0

            drives.append([
                "name": displayName,
                "sub": sub,
                "path": path,
                "isCloud": isCloud,
                "isEjectable": isEjectable,
                "usedPercent": pct,
                "freeFormatted": isCloud ? "☁ Online" : "\(StorageAI.formatByteCount(free)) free",
                "totalFormatted": isCloud ? "" : StorageAI.formatByteCount(tot)
            ])
        }

        return [
            "isTestBuild": isTestBuild,
            "vitals": vitals,
            "drives": Array(drives.prefix(7))
        ]
    }

    private func pushLiveSnapshot() {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let snap = self.buildSnapshotPayload()
            guard JSONSerialization.isValidJSONObject(snap),
                  let data = try? JSONSerialization.data(withJSONObject: snap),
                  let json = String(data: data, encoding: .utf8) else { return }
            let cpuPct = (snap["vitals"] as? [String: Any])?["cpuPercent"] as? Int ?? 6
            DispatchQueue.main.async {
                if let btn = self.statusItem?.button {
                    btn.title = self.isTestBuild ? " \(cpuPct)%·T" : " \(cpuPct)%"
                }
                self.webView?.evaluateJavaScript("window.__onMenuBarSnapshot && window.__onMenuBarSnapshot(\(json));", completionHandler: nil)
            }
        }
    }

    private func encodeJSON(_ obj: Any) -> String {
        guard JSONSerialization.isValidJSONObject(obj),
              let data = try? JSONSerialization.data(withJSONObject: obj),
              let str = String(data: data, encoding: .utf8) else { return "{}" }
        return str
    }

    // MARK: - WKScriptMessageHandlerWithReply
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any],
              let cmd = body["cmd"] as? String else {
            replyHandler("{\"error\":\"invalid\"}", nil)
            return
        }
        let args = body["args"] as? [String: Any] ?? [:]

        switch cmd {
        case "snapshot":
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let snap = self.buildSnapshotPayload()
                let encoded = self.encodeJSON(snap)
                DispatchQueue.main.async { replyHandler(encoded, nil) }
            }

        case "freeRAM":
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let res = PulseSystemCare.optimizeMemory()
                let encoded = self.encodeJSON(res)
                DispatchQueue.main.async {
                    replyHandler(encoded, nil)
                    self.pushLiveSnapshot()
                }
            }

        case "runTask":
            let taskId = args["taskId"] as? String ?? "flush_dns"
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let res = PulseSystemCare.runSpeedTask(taskId: taskId)
                let encoded = self.encodeJSON(res)
                DispatchQueue.main.async {
                    replyHandler(encoded, nil)
                    self.pushLiveSnapshot()
                }
            }

        case "ejectDrive":
            let path = args["path"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    try NSWorkspace.shared.unmountAndEjectDevice(at: URL(fileURLWithPath: path))
                    let encoded = self.encodeJSON(["ok": true, "message": "Safely ejected \((path as NSString).lastPathComponent)"])
                    DispatchQueue.main.async {
                        replyHandler(encoded, nil)
                        self.pushLiveSnapshot()
                    }
                } catch {
                    let encoded = self.encodeJSON(["ok": false, "message": error.localizedDescription])
                    DispatchQueue.main.async { replyHandler(encoded, nil) }
                }
            }

        case "openApp":
            let page = args["page"] as? String ?? "pulse"
            let tab = args["tab"] as? String
            let drivePath = args["drivePath"] as? String
            closePopover()
            onOpenMainApp?(page, tab, drivePath)
            replyHandler("{\"ok\":true}", nil)

        case "quit":
            replyHandler("{\"ok\":true}", nil)
            NSApp.terminate(nil)

        default:
            replyHandler("{\"ok\":false}", nil)
        }
    }
}
