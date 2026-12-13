import Cocoa
import WebKit

/// Borderless, non-activating floating Control-Center-style transparent panel for Canopy's Dual-Pane Menu Bar Sanctuary.
final class CanopyMenuBarPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// Native macOS Menu Bar Sanctuary (`NSStatusItem` + Dual-Pane Floating Frosted-Glass Companion `NSPanel`) for Canopy Pulse.
/// Uses 0.0% idle background CPU — live 2.0s telemetry polling runs ONLY while the Menu Bar deck is open on screen.
final class PulseMenuBarController: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private let singleWidth: CGFloat = 434
    private let dualWidth: CGFloat = 864
    private let panelHeight: CGFloat = 612

    private var statusItem: NSStatusItem?
    private var panel: CanopyMenuBarPanel?
    private var webView: WKWebView?
    private var isWebLoaded = false
    private var pendingLoadCallbacks: [() -> Void] = []
    private var isExpanded = false
    private var activeTheme: String = "aurora"
    private var activeMode: String = "dark"
    private var activeFont: String = "avenir"
    private var activeWallpaperMode: String = "none"
    private var activeWallpaperUrl: String = ""
    private var anchorMaxX: CGFloat = 1200
    private var anchorTopY: CGFloat = 860

    private var liveTimer: Timer?
    private var globalMouseMonitor: Any?
    private var localEventMonitor: Any?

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
                ? "Canopy Pulse (Local Test Build) — Live Mac Health, Hardware Inspectors, Drives & Cloud"
                : "Canopy Pulse — Live Mac Health, Hardware Inspectors, Drives & Cloud"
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

    private func ensurePanelLoaded(onReady: (() -> Void)? = nil) {
        if panel != nil {
            if isWebLoaded {
                onReady?()
            } else if let cb = onReady {
                pendingLoadCallbacks.append(cb)
            }
            return
        }
        if let cb = onReady {
            pendingLoadCallbacks.append(cb)
        }

        let cfg = WKWebViewConfiguration()
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "pulseMenu")
        cfg.setURLSchemeHandler(CanopyThumbSchemeHandler(), forURLScheme: "canopy-thumb")
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        let initW = isExpanded ? dualWidth : singleWidth
        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: initW, height: panelHeight), configuration: cfg)
        wv.navigationDelegate = self
        wv.setValue(false, forKey: "drawsBackground")
        wv.autoresizingMask = [.width, .height]

        let pnl = CanopyMenuBarPanel(
            contentRect: NSRect(x: 0, y: 0, width: initW, height: panelHeight),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        pnl.isOpaque = false
        pnl.backgroundColor = .clear
        pnl.hasShadow = false
        pnl.level = .popUpMenu
        pnl.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        pnl.isReleasedWhenClosed = false
        pnl.appearance = NSAppearance(named: .darkAqua)

        let container = NSView(frame: NSRect(x: 0, y: 0, width: initW, height: panelHeight))
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor
        container.addSubview(wv)
        pnl.contentView = container

        let htmlURL = webDir.appendingPathComponent("menubar.html")
        wv.loadFileURL(htmlURL, allowingReadAccessTo: webDir)

        self.webView = wv
        self.panel = pnl
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        isWebLoaded = true
        let cbs = pendingLoadCallbacks
        pendingLoadCallbacks.removeAll()
        for cb in cbs { cb() }
    }

    private func computeAnchorFromStatusButton() {
        guard let btn = statusItem?.button, let btnWin = btn.window else {
            if let scr = NSScreen.main {
                anchorMaxX = scr.visibleFrame.maxX - 12
                anchorTopY = scr.visibleFrame.maxY - 4
            }
            return
        }
        let btnRect = btnWin.convertToScreen(btn.convert(btn.bounds, to: nil))
        let scr = NSScreen.screens.first(where: { $0.frame.intersects(btnRect) }) ?? NSScreen.main
        let vis = scr?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)

        // Align the Right Control Deck centered/flush beneath the status bar icon while guaranteeing room on the left for the Dual-Pane Flyout
        var desiredMaxX = btnRect.midX + (singleWidth * 0.5)
        desiredMaxX = min(desiredMaxX, vis.maxX - 6)
        desiredMaxX = max(desiredMaxX, vis.minX + dualWidth + 6)
        if desiredMaxX > vis.maxX - 6 {
            desiredMaxX = vis.maxX - 6
        }
        anchorMaxX = round(desiredMaxX)
        anchorTopY = round(btnRect.minY - 2)
    }

    private func updatePanelFrameForExpansion() {
        guard let pnl = panel else { return }
        let targetW = isExpanded ? dualWidth : singleWidth
        let frame = NSRect(
            x: anchorMaxX - targetW,
            y: anchorTopY - panelHeight,
            width: targetW,
            height: panelHeight
        )
        pnl.setFrame(frame, display: true, animate: false)
    }

    @objc func togglePopover(_ sender: AnyObject?) {
        if let pnl = panel, pnl.isVisible {
            closePopover()
            return
        }
        ensurePanelLoaded { [weak self] in
            guard let self = self, let pnl = self.panel else { return }
            self.computeAnchorFromStatusButton()
            self.updatePanelFrameForExpansion()
            pnl.makeKeyAndOrderFront(nil)
            self.webView?.evaluateJavaScript("window.__onPopoverShown && window.__onPopoverShown();", completionHandler: nil)
            self.installDismissMonitors()
            self.pushLiveSnapshot()
            self.startLivePolling()
        }
    }

    func setTheme(theme: String, mode: String, font: String? = nil, wallpaperMode: String? = nil, wallpaperUrl: String? = nil) {
        activeTheme = theme
        activeMode = mode
        if let f = font, !f.isEmpty { activeFont = f }
        if let wm = wallpaperMode { activeWallpaperMode = wm }
        if let wu = wallpaperUrl { activeWallpaperUrl = wu }
        panel?.appearance = NSAppearance(named: mode == "light" ? .aqua : .darkAqua)
        if isWebLoaded {
            let safeT = theme.replacingOccurrences(of: "'", with: "")
            let safeM = mode.replacingOccurrences(of: "'", with: "")
            let safeW = activeWallpaperMode.replacingOccurrences(of: "'", with: "")
            let safeU = activeWallpaperUrl.replacingOccurrences(of: "'", with: "")
            let safeF = activeFont.replacingOccurrences(of: "'", with: "")
            webView?.evaluateJavaScript("window.__setMenuBarTheme && window.__setMenuBarTheme('\(safeT)', '\(safeM)', '\(safeW)', '\(safeU)', '\(safeF)');", completionHandler: nil)
        }
    }

    func closePopover() {
        stopLivePolling()
        removeDismissMonitors()
        panel?.orderOut(nil)
    }

    private func installDismissMonitors() {
        removeDismissMonitors()
        globalMouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { [weak self] _ in
            guard let self = self, let pnl = self.panel, pnl.isVisible else { return }
            let mouseLoc = NSEvent.mouseLocation
            if let btn = self.statusItem?.button, let btnWin = btn.window {
                let btnRect = btnWin.convertToScreen(btn.convert(btn.bounds, to: nil))
                if btnRect.contains(mouseLoc) { return }
            }
            if !pnl.frame.contains(mouseLoc) {
                self.closePopover()
            }
        }
        localEventMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown, .rightMouseDown]) { [weak self] ev in
            guard let self = self, let pnl = self.panel, pnl.isVisible else { return ev }
            if ev.type == .keyDown && ev.keyCode == 53 {
                self.closePopover()
                return nil
            }
            if ev.type == .leftMouseDown || ev.type == .rightMouseDown {
                let mouseLoc = NSEvent.mouseLocation
                if let btn = self.statusItem?.button, let btnWin = btn.window {
                    let btnRect = btnWin.convertToScreen(btn.convert(btn.bounds, to: nil))
                    if btnRect.contains(mouseLoc) { return ev }
                }
                if !pnl.frame.contains(mouseLoc) {
                    self.closePopover()
                }
            }
            return ev
        }
    }

    private func removeDismissMonitors() {
        if let gm = globalMouseMonitor {
            NSEvent.removeMonitor(gm)
            globalMouseMonitor = nil
        }
        if let lm = localEventMonitor {
            NSEvent.removeMonitor(lm)
            localEventMonitor = nil
        }
    }

    private func startLivePolling() {
        stopLivePolling()
        let t = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            guard let self = self, self.panel?.isVisible == true else {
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
        let companion = PulseSystemCare.menuBarCompanionTelemetry()
        let sb = FSInspector.discoverSidebar(indexDB: indexDB)
        let rawLocs = (sb["locations"] as? [[String: Any]]) ?? []

        var allDrives: [[String: Any]] = []
        var externalDrives: [[String: Any]] = []
        var cloudVaults: [[String: Any]] = []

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
            var sub = isCloud ? "Cloud Vault" : (isEjectable ? "External Drive" : "Internal SSD")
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
            let pct = (!isCloud && tot > 0) ? Int(min(100, max(4, round((Double(used) / Double(tot)) * 100.0)))) : 0

            let item: [String: Any] = [
                "name": displayName,
                "sub": sub,
                "path": path,
                "isCloud": isCloud,
                "isEjectable": isEjectable,
                "usedPercent": pct,
                "totalBytes": tot,
                "freeBytes": free,
                "usedBytes": used,
                "freeFormatted": isCloud ? "0 B Auto-Pull" : "\(StorageAI.formatByteCount(free)) free",
                "totalFormatted": isCloud ? "Cloud Sync" : StorageAI.formatByteCount(tot),
                "usedFormatted": isCloud ? "" : StorageAI.formatByteCount(used)
            ]
            allDrives.append(item)
            if isCloud {
                cloudVaults.append(item)
            } else if isEjectable || path.hasPrefix("/Volumes/") {
                externalDrives.append(item)
            }
        }

        return [
            "isTestBuild": isTestBuild,
            "theme": activeTheme,
            "mode": activeMode,
            "font": activeFont,
            "wallpaperMode": activeWallpaperMode,
            "wallpaperUrl": activeWallpaperUrl,
            "vitals": vitals,
            "companion": companion,
            "drives": Array(allDrives.prefix(10)),
            "externalDrives": externalDrives,
            "cloudVaults": cloudVaults
        ]
    }

    private func pushLiveSnapshot(completion: (() -> Void)? = nil) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let snap = self.buildSnapshotPayload()
            guard JSONSerialization.isValidJSONObject(snap),
                  let data = try? JSONSerialization.data(withJSONObject: snap),
                  let json = String(data: data, encoding: .utf8) else {
                DispatchQueue.main.async { completion?() }
                return
            }
            let cpuPct = (snap["vitals"] as? [String: Any])?["cpuPercent"] as? Int ?? 6
            DispatchQueue.main.async {
                if let btn = self.statusItem?.button {
                    btn.title = self.isTestBuild ? " \(cpuPct)%·T" : " \(cpuPct)%"
                }
                self.webView?.evaluateJavaScript("window.__onMenuBarSnapshot && window.__onMenuBarSnapshot(\(json));") { _, _ in
                    completion?()
                }
            }
        }
    }

    /// Automated Visual QA Snapshotter for Dual-Pane Menu Bar Flyouts (`CANOPY_SELFTEST=1`)
    func captureSelftestSnapshot(lens: String, outPath: String, completion: @escaping ([String: Any]) -> Void) {
        ensurePanelLoaded { [weak self] in
            guard let self = self, let wv = self.webView, let pnl = self.panel else {
                completion(["ok": false, "error": "Menu Bar WebView unavailable"])
                return
            }
            self.computeAnchorFromStatusButton()
            let wantExpanded = (lens != "none" && !lens.isEmpty)
            self.isExpanded = wantExpanded
            self.updatePanelFrameForExpansion()
            pnl.orderFront(nil)

            self.pushLiveSnapshot {
                let safeLens = lens.replacingOccurrences(of: "'", with: "")
                wv.evaluateJavaScript("window.__setMenuBarLens && window.__setMenuBarLens('\(safeLens)');") { _, _ in
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.34) {
                        let cfg = WKSnapshotConfiguration()
                        cfg.rect = wv.bounds
                        wv.takeSnapshot(with: cfg) { img, _ in
                            var wrote = false
                            if let img = img,
                               let tiff = img.tiffRepresentation,
                               let bmp = NSBitmapImageRep(data: tiff),
                               let png = bmp.representation(using: .png, properties: [:]) {
                                try? png.write(to: URL(fileURLWithPath: outPath))
                                wrote = true
                            }
                            self.closePopover()
                            completion(["ok": wrote, "path": outPath])
                        }
                    }
                }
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

        case "setExpanded":
            let exp = (args["expanded"] as? Bool) ?? false
            if isExpanded != exp {
                isExpanded = exp
                updatePanelFrameForExpansion()
            }
            replyHandler("{\"ok\":true}", nil)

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

        case "emptyTrash":
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let res = PulseSystemCare.emptyUserTrash()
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

        case "quitProcess":
            let pid = Int32((args["pid"] as? Int) ?? 0)
            let force = (args["force"] as? Bool) ?? false
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let res = PulseSystemCare.quitUserProcess(pid: pid, force: force)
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

        case "ejectAll":
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let res = PulseSystemCare.ejectAllExternalVolumes()
                let encoded = self.encodeJSON(res)
                DispatchQueue.main.async {
                    replyHandler(encoded, nil)
                    self.pushLiveSnapshot()
                }
            }

        case "speedTest":
            PulseSystemCare.runNetworkSpeedTest { [weak self] res in
                guard let self = self else { return }
                let encoded = self.encodeJSON(res)
                DispatchQueue.main.async { replyHandler(encoded, nil) }
            }

        case "syncThemeBack":
            let t = (args["theme"] as? String ?? activeTheme).lowercased()
            let m = (args["mode"] as? String ?? activeMode).lowercased()
            let f = (args["font"] as? String ?? "").lowercased()
            let fontOnly = (args["fontOnly"] as? Bool) ?? false
            activeTheme = t
            activeMode = m
            if !f.isEmpty { activeFont = f }
            if fontOnly && !f.isEmpty {
                onOpenMainApp?("setFont", f, nil)
            } else if !f.isEmpty {
                onOpenMainApp?("setTheme", "\(t):\(m):\(f)", nil)
            } else {
                onOpenMainApp?("setTheme", "\(t):\(m)", nil)
            }
            replyHandler("{\"ok\":true}", nil)

        case "openApp":
            let page = args["page"] as? String ?? "pulse"
            let tab = args["tab"] as? String
            let drivePath = args["drivePath"] as? String
            closePopover()
            onOpenMainApp?(page, tab, drivePath)
            replyHandler("{\"ok\":true}", nil)

        case "closeMenu":
            closePopover()
            replyHandler("{\"ok\":true}", nil)

        case "quit":
            replyHandler("{\"ok\":true}", nil)
            NSApp.terminate(nil)

        default:
            replyHandler("{\"ok\":false}", nil)
        }
    }
}
