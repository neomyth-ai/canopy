import Cocoa
import CoreServices
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    var window: CanopyWindow!
    var web: CanopyWebView!
    var dragOverlay: CanopyDragOverlayView!
    let indexDB = IndexDB()
    let updater = AutoUpdater()
    let thumbHandler = CanopyThumbSchemeHandler()
    var menuBarController: PulseMenuBarController?
    var spotlightController: CanopySpotlightController?
    let isTestBuild: Bool = (Bundle.main.infoDictionary?["CanopyIsTestBuild"] as? Bool) == true
    static var isSelftestMode: Bool {
        ProcessInfo.processInfo.environment["CANOPY_SELFTEST"] == "1" ||
        CommandLine.arguments.contains("--selftest")
    }
    lazy var webDir: URL = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
    lazy var stateFileURL: URL = {
        let fm = FileManager.default
        let dir = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("Canopy", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        if isTestBuild {
            let testFile = dir.appendingPathComponent("workspaces-test.json")
            let prodFile = dir.appendingPathComponent("workspaces.json")
            if !fm.fileExists(atPath: testFile.path), fm.fileExists(atPath: prodFile.path) {
                try? fm.copyItem(at: prodFile, to: testFile)
            }
            return testFile
        }
        return dir.appendingPathComponent("workspaces.json")
    }()

    // Triple-Engine Zero-Lag Filesystem Watcher (FSEvents + VNode DispatchSource + Self-Healing POSIX Signature Reconciler)
    private let watchQueue = DispatchQueue(label: "app.canopy.browser.watcher", qos: .utility)
    private var watchedFolderSet: Set<String> = []
    private var realPathToCardPaths: [String: Set<String>] = [:]
    private var lastDeliveredSignatures: [String: Int] = [:]
    private var lastNotifiedAt: [String: TimeInterval] = [:]
    private var vnodeSources: [String: DispatchSourceFileSystemObject] = [:]
    private var fsEventStream: FSEventStreamRef?
    private var fsEventStreamPaths: [String] = []
    private var pendingImmediatePaths: Set<String> = []
    private var pendingTrailingPaths: Set<String> = []
    private var throttledRetryPaths: Set<String> = []
    private var isImmediateCheckScheduled: Bool = false
    private var trailingFollowUpWork: DispatchWorkItem?
    private var throttledRetryWork: DispatchWorkItem?
    private var watchTimer: Timer?
    private var isWindowVisibleOnScreen: Bool = true
    private var cloudSyncPeakItems: Int = 0
    private var cloudSyncPeakBytes: Int64 = 0
    private var lastCloudSyncPayloadKey: String = ""
    private var lastCloudProgressSignature: String = ""
    private var cloudSyncStagnantSince: TimeInterval = 0
    private var activeCloudSyncFolders: Set<String> = []
    private var cloudFollowUpWork: DispatchWorkItem?

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(thumbHandler, forURLScheme: "canopy-thumb")
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "canopy")
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        web = CanopyWebView(frame: .zero, configuration: cfg)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.registerForDraggedTypes([.fileURL])

        dragOverlay = CanopyDragOverlayView(frame: .zero)
        dragOverlay.webView = web
        web.dragOverlay = dragOverlay

        web.onInternalDragHover = { [weak self] x, y, isOption in
            self?.web.evaluateJavaScript("window.__nativeDragHover && window.__nativeDragHover(\(x), \(y), \(isOption));", completionHandler: nil)
        }
        web.onInternalDragClear = { [weak self] in
            self?.web.evaluateJavaScript("window.__nativeDragClear && window.__nativeDragClear();", completionHandler: nil)
        }
        web.onInternalDragDrop = { [weak self] paths, x, y, isOption in
            guard let self = self else { return }
            let jsPaths = self.jsonString(paths)
            self.web.evaluateJavaScript("window.__nativeDragDropInternal && window.__nativeDragDropInternal(\(x), \(y), \(isOption), \(jsPaths));", completionHandler: nil)
        }
        web.onExternalFilesDropped = { [weak self] paths, x, y, isOption in
            self?.emitToJS("externalDrop", payload: ["paths": paths, "x": x, "y": y, "copy": isOption])
        }
        web.onNativeDragSessionEnded = { [weak self] paths, opRaw in
            self?.emitToJS("nativeDragEnded", payload: ["paths": paths, "operation": opRaw])
        }
        if #available(macOS 13.3, *) { web.isInspectable = true }

        window = CanopyWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1520, height: 940),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.appearance = NSAppearance(named: .aqua)
        window.backgroundColor = NSColor(red: 0.94, green: 0.95, blue: 0.97, alpha: 1.0)
        window.minSize = NSSize(width: 780, height: 520)
        window.title = isTestBuild ? "Canopy Test (Studio & Pulse Lab)" : "Canopy"
        window.isReleasedWhenClosed = false
        window.delegate = self

        let rootView = NSView(frame: NSRect(x: 0, y: 0, width: 1520, height: 940))
        rootView.autoresizingMask = [.width, .height]
        web.frame = rootView.bounds
        web.autoresizingMask = [.width, .height]
        dragOverlay.frame = rootView.bounds
        dragOverlay.autoresizingMask = [.width, .height]
        rootView.addSubview(web)
        rootView.addSubview(dragOverlay)
        window.contentView = rootView
        if ProcessInfo.processInfo.environment["CANOPY_SHOWCASE_DIR"] == nil {
            window.setFrameAutosaveName("CanopyMainWindow")
        } else {
            window.setContentSize(NSSize(width: 1480, height: 910))
        }
        window.center()
        window.makeKeyAndOrderFront(nil)

        let startURL = webDir.appendingPathComponent("index.html")
        web.loadFileURL(startURL, allowingReadAccessTo: webDir)

        // Start Loopback-Only (127.0.0.1) AI Agent HTTP & OpenAPI Bridge for live MCP/CLI/ChatGPT integration
        CanopyAgentHTTPServer.shared.start(appDelegate: self)

        // Watch external volume mount/unmount events in real time
        let wsNC = NSWorkspace.shared.notificationCenter
        wsNC.addObserver(self, selector: #selector(volumesChanged), name: NSWorkspace.didMountNotification, object: nil)
        wsNC.addObserver(self, selector: #selector(volumesChanged), name: NSWorkspace.didUnmountNotification, object: nil)

        // App Nap & live visibility: keep watching whenever Canopy is active OR visible side-by-side behind Finder/Chrome!
        let appNC = NotificationCenter.default
        appNC.addObserver(self, selector: #selector(appDidBecomeActive), name: NSApplication.didBecomeActiveNotification, object: nil)
        appNC.addObserver(self, selector: #selector(appDidResignActive), name: NSApplication.didResignActiveNotification, object: nil)
        appNC.addObserver(self, selector: #selector(windowOcclusionChanged), name: NSWindow.didChangeOcclusionStateNotification, object: window)

        refreshWatchTimerSchedule()
        QuickLookController.shared.onKeyCommand = { [weak self] key, cmd, shift in
            self?.emitToJS("quickLookKey", payload: ["key": key, "cmd": cmd, "shift": shift])
        }
        updater.onEvent = { [weak self] ev in
            self?.emitToJS("updateProgress", payload: ev)
        }

        // Install Native macOS Menu Bar Widget (Canopy Pulse Popover) + Global ⌥Space Spotlight/Raycast Launcher + Clipboard Vault
        if ProcessInfo.processInfo.environment["CANOPY_SHOWCASE_DIR"] == nil {
            OmniClipboardVault.shared.startMonitoring()

            let sp = CanopySpotlightController(
                indexDB: indexDB,
                webDir: webDir,
                thumbHandler: thumbHandler,
                mainWindow: window,
                isTestBuild: isTestBuild
            )
            sp.onDispatchToMainApp = { [weak self] targetAction, payload in
                guard let self = self else { return }
                if !Self.isSelftestMode {
            NSApp.activate(ignoringOtherApps: true)
        } else {
            window.orderBack(nil)
        }
                self.window.makeKeyAndOrderFront(nil)
                var msg = payload
                msg["targetAction"] = targetAction
                self.emitToJS("spotlightDispatch", payload: msg)
            }
            if !Self.isSelftestMode {
                sp.installGlobalHotKey()
            }
            self.spotlightController = sp

            let mb = PulseMenuBarController(indexDB: indexDB, webDir: webDir, isTestBuild: isTestBuild)
            mb.onOpenMainApp = { [weak self] page, subTab, drivePath in
                guard let self = self else { return }
                if page == "spotlight" {
                    self.spotlightController?.showPanel(initialQuery: subTab)
                    return
                }
                if page == "setFont", let f = subTab {
                    self.emitToJS("spotlightDispatch", payload: [
                        "targetAction": "setFont",
                        "font": f
                    ])
                    return
                }
                if page == "setTheme", let t = subTab {
                    let parts = t.split(separator: ":")
                    if parts.count >= 2 {
                        var p: [String: Any] = [
                            "targetAction": "setTheme",
                            "theme": String(parts[0]),
                            "mode": String(parts[1])
                        ]
                        if parts.count >= 3 {
                            p["font"] = String(parts[2])
                        }
                        self.emitToJS("spotlightDispatch", payload: p)
                    }
                    return
                }
                if !Self.isSelftestMode {
            NSApp.activate(ignoringOtherApps: true)
        } else {
            window.orderBack(nil)
        }
                self.window.makeKeyAndOrderFront(nil)
                var payload: [String: Any] = ["page": page]
                if let t = subTab { payload["tab"] = t }
                if let dp = drivePath { payload["drivePath"] = dp }
                self.emitToJS("menuBarNavigate", payload: payload)
            }
            mb.install()
            self.menuBarController = mb
        }

        if !Self.isSelftestMode && !isTestBuild {
            DispatchQueue.main.asyncAfter(deadline: .now() + 4.5) { [weak self] in
                self?.updater.checkForUpdates(silent: true)
            }
        }
        if !Self.isSelftestMode {
            NSApp.activate(ignoringOtherApps: true)
        } else {
            window.orderBack(nil)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window?.makeKeyAndOrderFront(nil)
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Keep Canopy Pulse Menu Bar Widget alive when main window is closed (except during automated CLI selftests)
        if Self.isSelftestMode || ProcessInfo.processInfo.environment["CANOPY_SHOWCASE_DIR"] != nil {
            return true
        }
        return false
    }

    private var lastCloudSyncEvalAt: TimeInterval = 0

    private func refreshWatchTimerSchedule() {
        watchTimer?.invalidate()
        watchTimer = nil
        isWindowVisibleOnScreen = window?.occlusionState.contains(.visible) ?? true
        let isActive = NSApp.isActive
        // Zero background timer wakeups ONLY when Canopy is minimized, hidden (Cmd+H), or 100% occluded!
        // Keep watching whenever Canopy is visible on screen (including side-by-side or on a second monitor
        // while working in Finder, Chrome, Premiere, DaVinci, or Terminal) so CloudStorage & external drives update live!
        guard isWindowVisibleOnScreen else { return }
        let interval: TimeInterval = isActive ? 1.5 : 2.4
        let t = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
            self?.checkWatchedFolders(isImmediate: false)
        }
        t.tolerance = isActive ? 0.35 : 0.55
        RunLoop.main.add(t, forMode: .common)
        watchTimer = t
    }

    @objc private func windowOcclusionChanged(_ notification: Notification) {
        let wasVisible = isWindowVisibleOnScreen
        isWindowVisibleOnScreen = window?.occlusionState.contains(.visible) ?? false
        refreshWatchTimerSchedule()
        if !wasVisible && isWindowVisibleOnScreen {
            checkWatchedFolders(isImmediate: true)
            DispatchQueue.global(qos: .utility).async { [weak self] in
                guard let self = self else { return }
                let sidebar = FSInspector.discoverSidebar(indexDB: self.indexDB)
                self.emitToJS("volumesChangedSilent", payload: sidebar)
            }
        }
    }

    @objc private func appDidBecomeActive() {
        indexDB.isAppActive = true
        OmniClipboardVault.shared.startMonitoring()
        emitToJS("appActivityChanged", payload: ["active": true])
        let hkActive = (spotlightController?.hotKeyEnabled ?? true)
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let permSnap = PulseSystemCare.inspectPermissionsStatus(globalHotKeyActive: hkActive)
            self.emitToJS("permissionsUpdated", payload: permSnap)
            let sidebar = FSInspector.discoverSidebar(indexDB: self.indexDB)
            self.emitToJS("volumesChangedSilent", payload: sidebar)
        }
        checkWatchedFolders(isImmediate: true)
        refreshWatchTimerSchedule()
        // Automatically check GitHub Releases if > 4 hours since last check (0 background timers!)
        if !Self.isSelftestMode && !isTestBuild,
           Date().timeIntervalSince1970 - updater.lastCheckTimestamp > 4 * 3600 {
            updater.checkForUpdates(silent: true)
        }
    }

    @objc private func appDidResignActive() {
        indexDB.isAppActive = false
        OmniClipboardVault.shared.pauseMonitoring()
        refreshWatchTimerSchedule()
        emitToJS("appActivityChanged", payload: ["active": false])
    }

    @objc private func volumesChanged() {
        let sidebar = FSInspector.discoverSidebar(indexDB: indexDB)
        emitToJS("volumesChanged", payload: sidebar)
        checkWatchedFolders(isImmediate: true)
        startCrawl(force: false)
    }

    private func startCrawl(force: Bool = false) {
        indexDB.startBackgroundCrawl(force: force) { [weak self] status in
            self?.emitToJS("indexProgress", payload: status)
        }
    }

    /// Ultra-fast POSIX directory content signature (<0.5–1.5 ms even on CloudStorage & 350+ item folders).
    /// Captures directory inode/mtime, child entry count, sorted child names, and child file sizes & mtimes
    /// so virtual FileProvider / Google Drive CloudStorage syncs and in-place file hydration are never missed!
    private static func computeDirectorySignature(atPath path: String) -> Int {
        var dirStat = stat()
        guard stat(path, &dirStat) == 0 else { return -404 }
        guard let dp = opendir(path) else { return -403 }
        defer { closedir(dp) }

        var hasher = Hasher()
        hasher.combine(dirStat.st_ino)
        hasher.combine(dirStat.st_mtimespec.tv_sec)
        hasher.combine(dirStat.st_mtimespec.tv_nsec)
        hasher.combine(dirStat.st_ctimespec.tv_sec)
        hasher.combine(dirStat.st_ctimespec.tv_nsec)

        var names: [String] = []
        while let ep = readdir(dp) {
            let nameLen = Int(ep.pointee.d_namlen)
            let name = withUnsafePointer(to: ep.pointee.d_name) {
                $0.withMemoryRebound(to: CChar.self, capacity: nameLen + 1) {
                    String(cString: $0)
                }
            }
            if name == "." || name == ".." || name == ".DS_Store" { continue }
            names.append(name)
        }
        names.sort()
        hasher.combine(names.count)
        for n in names {
            hasher.combine(n)
        }
        // Inspect individual child inodes, sizes, mtimes & ctimes up to 4,000 items so hydrating CloudStorage files,
        // atomic saves (temp -> target), Finder tag edits, and in-place renders/downloads ALWAYS trigger live refresh!
        if names.count <= 4000 {
            let prefix = path == "/" ? "/" : (path + "/")
            for n in names {
                var cst = stat()
                if lstat(prefix + n, &cst) == 0 {
                    hasher.combine(cst.st_ino)
                    hasher.combine(cst.st_mode)
                    hasher.combine(cst.st_size)
                    hasher.combine(cst.st_mtimespec.tv_sec)
                    hasher.combine(cst.st_mtimespec.tv_nsec)
                    hasher.combine(cst.st_ctimespec.tv_sec)
                    hasher.combine(cst.st_ctimespec.tv_nsec)
                }
            }
        }
        return hasher.finalize()
    }

    private static func canonicalPathVariants(for rawPath: String) -> Set<String> {
        let trimmed = (rawPath.count > 1 && rawPath.hasSuffix("/")) ? String(rawPath.dropLast()) : rawPath
        var variants: Set<String> = []
        let addForms = { (p: String) in
            guard !p.isEmpty else { return }
            let clean = (p.count > 1 && p.hasSuffix("/")) ? String(p.dropLast()) : p
            variants.insert(clean)
            variants.insert(clean.precomposedStringWithCanonicalMapping)
            variants.insert(clean.decomposedStringWithCanonicalMapping)
            let dataPrefix = "/System/Volumes/Data/"
            if clean.hasPrefix(dataPrefix) {
                let stripped = "/" + String(clean.dropFirst(dataPrefix.count))
                variants.insert(stripped)
                variants.insert(stripped.precomposedStringWithCanonicalMapping)
                variants.insert(stripped.decomposedStringWithCanonicalMapping)
            } else if clean != "/" {
                let prefixed = "/System/Volumes/Data" + clean
                variants.insert(prefixed)
                variants.insert(prefixed.precomposedStringWithCanonicalMapping)
            }
        }
        addForms(trimmed)
        addForms((trimmed as NSString).resolvingSymlinksInPath)
        var realBuf = [CChar](repeating: 0, count: Int(PATH_MAX))
        if Darwin.realpath(trimmed, &realBuf) != nil {
            addForms(String(cString: realBuf))
        }
        return variants
    }

    private func recordDeliveredSignature(for path: String, precomputedSig: Int? = nil, postCheckSig: Int? = nil) {
        if path.hasPrefix("__") { return }
        let sig = precomputedSig ?? Self.computeDirectorySignature(atPath: path)
        watchQueue.async { [weak self] in
            guard let self = self else { return }
            self.lastDeliveredSignatures[path] = sig
            if let post = postCheckSig, post != sig {
                // Disk mutated while listDirectory was mid-flight — schedule an immediate follow-up refresh!
                self.scheduleImmediateCheckLocked(for: [path])
            }
        }
    }

    private func updateWatchedFolders(_ paths: [String], forceReset: Bool = false) {
        let mappedPaths = paths.compactMap { raw -> String? in
            if raw.isEmpty || raw.hasPrefix("__") { return nil }
            if let arc = PowerArchiveEngine.locate(raw) {
                return (arc.archivePath as NSString).deletingLastPathComponent
            }
            return raw
        }
        let cleanSet = Set(mappedPaths)
        watchQueue.async { [weak self] in
            guard let self = self else { return }
            if forceReset {
                for (_, src) in self.vnodeSources {
                    src.cancel()
                }
                self.vnodeSources.removeAll()
                self.lastDeliveredSignatures.removeAll()
                self.lastNotifiedAt.removeAll()
                self.throttledRetryPaths.removeAll()
                self.watchedFolderSet.removeAll()
                self.stopFSEventStreamLocked()
            }

            let removed = self.watchedFolderSet.subtracting(cleanSet)
            for p in removed {
                if let src = self.vnodeSources.removeValue(forKey: p) {
                    src.cancel()
                }
                self.lastDeliveredSignatures.removeValue(forKey: p)
                self.lastNotifiedAt.removeValue(forKey: p)
                self.throttledRetryPaths.remove(p)
            }

            let added = cleanSet.subtracting(self.watchedFolderSet)
            self.watchedFolderSet = cleanSet

            var realMap: [String: Set<String>] = [:]
            var streamRoots: Set<String> = []
            for p in cleanSet {
                let trimmed = p.count > 1 && p.hasSuffix("/") ? String(p.dropLast()) : p
                streamRoots.insert(trimmed)
                let resolved = (trimmed as NSString).resolvingSymlinksInPath
                streamRoots.insert(resolved)
                for variant in Self.canonicalPathVariants(for: trimmed) {
                    realMap[variant, default: []].insert(p)
                }
            }
            self.realPathToCardPaths = realMap

            for p in added {
                self.armVNodeWatcherLocked(for: p)
            }

            let sortedWatchRoots = Array(streamRoots).sorted()
            if sortedWatchRoots != self.fsEventStreamPaths {
                self.rebuildFSEventStreamLocked(paths: sortedWatchRoots)
            }

            if !forceReset {
                self.evaluateWatchedFoldersLocked(candidates: nil, isImmediateEvent: true)
            } else {
                self.evaluateCloudSyncLocked()
            }
        }
    }

    private func armVNodeWatcherLocked(for path: String) {
        if let existing = vnodeSources.removeValue(forKey: path) {
            existing.cancel()
        }
        let fd = open(path, O_EVTONLY)
        guard fd >= 0 else { return }

        let mask: DispatchSource.FileSystemEvent = [.write, .extend, .attrib, .link, .rename, .delete, .revoke]
        let src = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: mask, queue: watchQueue)
        src.setEventHandler { [weak self, weak src] in
            guard let self = self else { return }
            let flags = src?.data ?? []
            self.scheduleImmediateCheckLocked(for: [path])
            if flags.contains(.delete) || flags.contains(.rename) || flags.contains(.revoke) {
                if let removedSrc = self.vnodeSources.removeValue(forKey: path) {
                    removedSrc.cancel()
                }
                self.watchQueue.asyncAfter(deadline: .now() + 0.22) { [weak self] in
                    guard let self = self, self.watchedFolderSet.contains(path) else { return }
                    self.armVNodeWatcherLocked(for: path)
                    self.scheduleImmediateCheckLocked(for: [path])
                }
            }
        }
        src.setCancelHandler {
            close(fd)
        }
        vnodeSources[path] = src
        src.resume()
    }

    private func stopFSEventStreamLocked() {
        if let s = fsEventStream {
            FSEventStreamStop(s)
            FSEventStreamInvalidate(s)
            FSEventStreamRelease(s)
            fsEventStream = nil
        }
        fsEventStreamPaths = []
    }

    private func rebuildFSEventStreamLocked(paths: [String]) {
        stopFSEventStreamLocked()
        let existingPaths = paths.filter { FileManager.default.fileExists(atPath: $0) }
        guard !existingPaths.isEmpty else { return }

        var ctx = FSEventStreamContext(
            version: 0,
            info: Unmanaged.passUnretained(self).toOpaque(),
            retain: nil,
            release: nil,
            copyDescription: nil
        )
        let cb: FSEventStreamCallback = { (_, clientInfo, _, eventPathsPtr, _, _) in
            guard let clientInfo = clientInfo,
                  let rawPaths = unsafeBitCast(eventPathsPtr, to: NSArray.self) as? [String] else { return }
            let delegate = Unmanaged<AppDelegate>.fromOpaque(clientInfo).takeUnretainedValue()
            delegate.handleFSEventsLocked(rawPaths)
        }
        let flags = FSEventStreamCreateFlags(
            kFSEventStreamCreateFlagUseCFTypes |
            kFSEventStreamCreateFlagFileEvents |
            kFSEventStreamCreateFlagNoDefer
        )
        if let stream = FSEventStreamCreate(
            nil,
            cb,
            &ctx,
            existingPaths as CFArray,
            FSEventStreamEventId(kFSEventStreamEventIdSinceNow),
            0.04,
            flags
        ) {
            FSEventStreamSetDispatchQueue(stream, watchQueue)
            FSEventStreamStart(stream)
            fsEventStream = stream
            fsEventStreamPaths = paths
        }
    }

    private func handleFSEventsLocked(_ eventPaths: [String]) {
        guard !watchedFolderSet.isEmpty else { return }
        var matched: Set<String> = []
        for raw in eventPaths {
            let clean = raw.count > 1 && raw.hasSuffix("/") ? String(raw.dropLast()) : raw
            for key in [clean, clean.precomposedStringWithCanonicalMapping, clean.decomposedStringWithCanonicalMapping] {
                if let hits = realPathToCardPaths[key] {
                    matched.formUnion(hits)
                }
            }
            let parent = (clean as NSString).deletingLastPathComponent
            for key in [parent, parent.precomposedStringWithCanonicalMapping, parent.decomposedStringWithCanonicalMapping] {
                if let parentHits = realPathToCardPaths[key] {
                    matched.formUnion(parentHits)
                }
            }
        }
        if !matched.isEmpty {
            scheduleImmediateCheckLocked(for: matched)
        }
    }

    private func scheduleImmediateCheckLocked(for paths: Set<String>) {
        pendingImmediatePaths.formUnion(paths)
        if !isImmediateCheckScheduled {
            isImmediateCheckScheduled = true
            watchQueue.asyncAfter(deadline: .now() + 0.045) { [weak self] in
                guard let self = self else { return }
                let batch = self.pendingImmediatePaths
                self.pendingImmediatePaths.removeAll()
                self.isImmediateCheckScheduled = false
                self.evaluateWatchedFoldersLocked(candidates: batch, isImmediateEvent: true)
            }
        }
        // Accumulate trailing follow-up paths (never canceling another folder's pending 320ms follow-up!)
        pendingTrailingPaths.formUnion(paths)
        trailingFollowUpWork?.cancel()
        let follow = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            let batch = self.pendingTrailingPaths
            self.pendingTrailingPaths.removeAll()
            if !batch.isEmpty {
                self.evaluateWatchedFoldersLocked(candidates: batch, isImmediateEvent: true)
            }
        }
        trailingFollowUpWork = follow
        watchQueue.asyncAfter(deadline: .now() + 0.32, execute: follow)
    }

    private func scheduleThrottledRetryLocked(after delay: TimeInterval) {
        throttledRetryWork?.cancel()
        let retryDelay = max(0.055, min(1.0, delay))
        let work = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            let batch = self.throttledRetryPaths
            self.throttledRetryPaths.removeAll()
            self.throttledRetryWork = nil
            if !batch.isEmpty {
                self.evaluateWatchedFoldersLocked(candidates: batch, isImmediateEvent: true)
            }
        }
        throttledRetryWork = work
        watchQueue.asyncAfter(deadline: .now() + retryDelay, execute: work)
    }

    private func checkWatchedFolders(isImmediate: Bool = false) {
        watchQueue.async { [weak self] in
            self?.evaluateWatchedFoldersLocked(candidates: nil, isImmediateEvent: isImmediate)
        }
    }

    private func evaluateWatchedFoldersLocked(candidates: Set<String>?, isImmediateEvent: Bool) {
        guard !watchedFolderSet.isEmpty else { return }
        let targets = candidates != nil ? watchedFolderSet.intersection(candidates!) : watchedFolderSet
        guard !targets.isEmpty else { return }

        let now = Date().timeIntervalSince1970
        let minNotifyGap: TimeInterval = isImmediateEvent ? 0.05 : 0.45
        var changed: [String] = []
        var earliestRetryDelay: TimeInterval?

        var sawActiveTransferTarget = false
        for path in targets {
            if path.hasPrefix("__") { continue }
            // Coalesce watcher storm during active multi-file transfers while guaranteeing a trailing refresh when the gap elapses
            if FileOps.isActivelyTransferring(in: path) {
                sawActiveTransferTarget = true
                let elapsed = now - (lastNotifiedAt[path] ?? 0)
                if elapsed < 0.85 {
                    throttledRetryPaths.insert(path)
                    let rem = (0.85 - elapsed) + 0.03
                    earliestRetryDelay = earliestRetryDelay.map { min($0, rem) } ?? rem
                    continue
                }
            }
            let curSig = Self.computeDirectorySignature(atPath: path)
            // Re-arm VNode watcher if a previously missing folder just appeared on disk
            if curSig >= 0 && vnodeSources[path] == nil {
                armVNodeWatcherLocked(for: path)
            }
            if let deliveredSig = lastDeliveredSignatures[path] {
                if curSig != deliveredSig {
                    let effectiveGap: TimeInterval = FileOps.isActivelyTransferring(in: path) ? 0.85 : minNotifyGap
                    let elapsed = now - (lastNotifiedAt[path] ?? 0)
                    if elapsed >= effectiveGap {
                        lastNotifiedAt[path] = now
                        throttledRetryPaths.remove(path)
                        changed.append(path)
                    } else {
                        // NEVER drop a rapid burst change inside effectiveGap — guarantee trailing re-check!
                        throttledRetryPaths.insert(path)
                        let rem = (effectiveGap - elapsed) + 0.02
                        earliestRetryDelay = earliestRetryDelay.map { min($0, rem) } ?? rem
                    }
                }
            } else {
                lastDeliveredSignatures[path] = curSig
            }
        }

        if let delay = earliestRetryDelay {
            scheduleThrottledRetryLocked(after: delay)
        }

        if !changed.isEmpty {
            if !sawActiveTransferTarget {
                PowerGitEngine.invalidateCache()
                _ = PowerOrganizer.runAutoWatchIfConfigured(forChangedFolders: changed, indexDB: self.indexDB)
            }
            emitToJS("foldersMutated", payload: ["paths": changed])
        }
        // Throttle fileproviderd cloud attribute polling so idle CPU & battery stay near 0.0%
        if (!sawActiveTransferTarget && isImmediateEvent) || !changed.isEmpty || (now - lastCloudSyncEvalAt >= 6.0) {
            lastCloudSyncEvalAt = now
            evaluateCloudSyncLocked()
        }
    }

    private func evaluateCloudSyncLocked() {
        let snap = FSInspector.scanCloudSync(folderPaths: watchedFolderSet)
        let activeCount = snap.uploading + snap.downloading

        if !snap.hasCloud {
            cloudSyncPeakItems = 0
            cloudSyncPeakBytes = 0
            activeCloudSyncFolders.removeAll()
            let key = "none"
            if lastCloudSyncPayloadKey != key {
                lastCloudSyncPayloadKey = key
                emitToJS("cloudSyncStatus", payload: ["state": "none"])
            }
            return
        }

        if activeCount > 0 {
            let now = Date().timeIntervalSince1970
            let progSig = "\(snap.provider):\(activeCount):\(snap.pendingBytes):\(snap.sampleFile)"
            if progSig != lastCloudProgressSignature {
                lastCloudProgressSignature = progSig
                cloudSyncStagnantSince = now
            } else if cloudSyncStagnantSince > 0 && (now - cloudSyncStagnantSince) >= 12.0 {
                // Watchdog: FileProvider stuck reporting identical activeCount/pendingBytes with 0 progress for >=12s -> stop fast poll & clear stuck banner!
                cloudSyncPeakItems = 0
                cloudSyncPeakBytes = 0
                activeCloudSyncFolders.removeAll()
                cloudFollowUpWork?.cancel()
                cloudFollowUpWork = nil
                let key = "stalled-cleared:\(progSig)"
                if lastCloudSyncPayloadKey != key {
                    lastCloudSyncPayloadKey = key
                    emitToJS("cloudSyncStatus", payload: [
                        "state": "synced",
                        "provider": snap.provider,
                        "justFinished": false,
                        "percent": 100
                    ])
                }
                return
            }

            cloudSyncPeakItems = max(cloudSyncPeakItems, activeCount)
            cloudSyncPeakBytes = max(cloudSyncPeakBytes, snap.pendingBytes)
            activeCloudSyncFolders.formUnion(snap.syncingFolders)

            let completedItems = max(0, cloudSyncPeakItems - activeCount)
            let itemPct = cloudSyncPeakItems > 0
                ? Int(round((Double(completedItems) / Double(cloudSyncPeakItems)) * 100.0))
                : 15
            let bytePct = cloudSyncPeakBytes > 0
                ? Int(round((Double(max(0, cloudSyncPeakBytes - snap.pendingBytes)) / Double(cloudSyncPeakBytes)) * 100.0))
                : itemPct
            let pct = min(96, max(12, max(itemPct, bytePct)))

            let payload: [String: Any] = [
                "state": "syncing",
                "provider": snap.provider,
                "uploading": snap.uploading,
                "downloading": snap.downloading,
                "activeCount": activeCount,
                "peakCount": cloudSyncPeakItems,
                "pendingBytes": snap.pendingBytes,
                "sampleFile": snap.sampleFile,
                "percent": pct
            ]
            let key = "syncing:\(snap.provider):\(snap.uploading):\(snap.downloading):\(pct):\(snap.sampleFile)"
            if lastCloudSyncPayloadKey != key {
                lastCloudSyncPayloadKey = key
                emitToJS("cloudSyncStatus", payload: payload)
            }

            // Keep polling smoothly every 650ms while files are actively uploading/downloading to cloud
            cloudFollowUpWork?.cancel()
            let nextWork = DispatchWorkItem { [weak self] in
                self?.evaluateCloudSyncLocked()
            }
            cloudFollowUpWork = nextWork
            watchQueue.asyncAfter(deadline: .now() + 0.65, execute: nextWork)
        } else {
            let finishedFolders = Array(activeCloudSyncFolders)
            let justFinishedWave = cloudSyncPeakItems > 0
            cloudSyncPeakItems = 0
            cloudSyncPeakBytes = 0
            lastCloudProgressSignature = ""
            cloudSyncStagnantSince = 0
            activeCloudSyncFolders.removeAll()
            cloudFollowUpWork?.cancel()
            cloudFollowUpWork = nil

            if !finishedFolders.isEmpty {
                emitToJS("foldersMutated", payload: ["paths": finishedFolders])
            }
            let key = "synced:\(snap.provider):\(justFinishedWave ? 1 : 0)"
            if lastCloudSyncPayloadKey != key {
                lastCloudSyncPayloadKey = key
                emitToJS("cloudSyncStatus", payload: [
                    "state": "synced",
                    "provider": snap.provider,
                    "justFinished": justFinishedWave,
                    "percent": 100
                ])
            }
        }
    }

    private func jsonString(_ obj: Any) -> String {
        guard JSONSerialization.isValidJSONObject(obj),
              let data = try? JSONSerialization.data(withJSONObject: obj),
              let str = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return str
    }

    private func emitToJS(_ event: String, payload: Any) {
        let jsPayload = jsonString(payload)
        DispatchQueue.main.async { [weak self] in
            self?.web?.evaluateJavaScript("window.__canopyEvent && window.__canopyEvent('\(event)', \(jsPayload));", completionHandler: nil)
        }
    }

    // MARK: - WKScriptMessageHandlerWithReply
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any],
              let cmd = body["cmd"] as? String else {
            replyHandler(jsonString(["error": "Invalid message"]), nil)
            return
        }
        let args = body["args"] as? [String: Any] ?? [:]
        let reply: (Any) -> Void = { payload in
            let encoded = self.jsonString(payload)
            DispatchQueue.main.async {
                replyHandler(encoded, nil)
            }
        }

        switch cmd {
        case "bootstrap":
            let isAutomatedRun = Self.isSelftestMode ||
                ProcessInfo.processInfo.environment["CANOPY_SHOWCASE_DIR"] != nil
            let sidebar = FSInspector.discoverSidebar(indexDB: indexDB)
            var savedState: Any = NSNull()
            if !isAutomatedRun,
               let data = try? Data(contentsOf: stateFileURL),
               let obj = try? JSONSerialization.jsonObject(with: data) {
                savedState = obj
            }
            if !isAutomatedRun {
                // Delay background crawl by 2s so initial workspace folder cards load with 100% I/O priority!
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
                    self?.startCrawl()
                }
            }
            reply([
                "ok": true,
                "isTestBuild": isTestBuild,
                "selftest": Self.isSelftestMode,
                "showcaseDir": ProcessInfo.processInfo.environment["CANOPY_SHOWCASE_DIR"] ?? "",
                "sidebar": sidebar,
                "savedState": savedState,
                "indexStatus": indexDB.statusDict(),
                "updateStatus": updater.statusDict(),
                "undoStatus": PowerUndoManager.shared.statusDict()
            ])

        case "saveState":
            if Self.isSelftestMode {
                reply(["ok": true])
                return
            }
            if let state = args["state"], JSONSerialization.isValidJSONObject(state) {
                let dstURL = stateFileURL
                DispatchQueue.global(qos: .utility).async {
                    if let data = try? JSONSerialization.data(withJSONObject: state, options: []) {
                        try? data.write(to: dstURL, options: .atomic)
                    }
                }
            }
            reply(["ok": true])

        case "watchFolders":
            let paths = args["paths"] as? [String] ?? []
            let forceReset = args["forceReset"] as? Bool ?? false
            updateWatchedFolders(paths, forceReset: forceReset)
            reply(["ok": true])

        case "forceRefreshAll":
            let paths = args["paths"] as? [String] ?? []
            PowerGitEngine.invalidateCache()
            updateWatchedFolders(paths, forceReset: true)
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                let sidebar = FSInspector.discoverSidebar(indexDB: self.indexDB)
                reply([
                    "ok": true,
                    "sidebar": sidebar,
                    "indexStatus": self.indexDB.statusDict(),
                    "undoStatus": PowerUndoManager.shared.statusDict()
                ])
            }

        case "listDir", "list":
            let path = args["path"] as? String ?? "/"
            let showHidden = args["showHidden"] as? Bool ?? false
            let calcSizes = args["calculateSizes"] as? Bool ?? false
            let force = args["force"] as? Bool ?? false
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                if force {
                    PowerGitEngine.invalidateCache()
                }
                let preSig = path.hasPrefix("__") ? 0 : Self.computeDirectorySignature(atPath: path)
                let res = FileOps.listDirectory(
                    path: path,
                    showHidden: showHidden,
                    calculateSizes: calcSizes,
                    indexDB: self.indexDB,
                    onAsyncGitStatus: { [weak self] dirPath, gs in
                        self?.emitToJS("gitStatusUpdated", payload: ["path": dirPath, "gitStatus": gs])
                    },
                    onAsyncFolderSizes: { [weak self] parentPath, updates in
                        self?.emitToJS("folderSizesUpdated", payload: ["parentPath": parentPath, "updates": updates])
                    }
                )
                let postSig = path.hasPrefix("__") ? 0 : Self.computeDirectorySignature(atPath: path)
                self.recordDeliveredSignature(for: path, precomputedSig: preSig, postCheckSig: postSig)
                reply(res)
            }

        case "search", "omniSearch":
            let q = args["query"] as? String ?? ""
            let scope = args["scopePath"] as? String
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                let items = OmniLauncherEngine.hybridSearch(query: q, scopePath: scope, indexDB: self.indexDB)
                reply(["query": q, "results": items, "indexStatus": self.indexDB.statusDict()])
            }

        case "omniBootstrap", "omniApps":
            let force = args["force"] as? Bool ?? false
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                let apps = OmniLauncherEngine.catalogApplications(forceRefresh: force)
                reply([
                    "ok": true,
                    "apps": apps,
                    "panes": OmniLauncherEngine.systemSettingsPanes,
                    "clipboard": OmniClipboardVault.shared.listDicts(),
                    "globalHotKeyEnabled": self.spotlightController?.hotKeyEnabled ?? true
                ])
            }

        case "omniLaunchApp":
            let path = args["path"] as? String ?? ""
            OmniLauncherEngine.launchApplication(path: path) { res in
                reply(res)
            }

        case "omniQuitApp":
            let path = args["path"] as? String ?? ""
            let force = args["force"] as? Bool ?? false
            reply(OmniLauncherEngine.quitApplication(path: path, force: force))

        case "omniOpenPane":
            let uri = args["uri"] as? String ?? ""
            if let u = URL(string: uri) {
                NSWorkspace.shared.open(u)
            }
            reply(["ok": true])

        case "omniSystemCommand":
            let cmdId = args["commandId"] as? String ?? ""
            let arg = args["argument"] as? String
            OmniLauncherEngine.executeSystemCommand(
                commandId: cmdId,
                argument: arg,
                mainWindow: self.window,
                indexDB: self.indexDB
            ) { res in
                reply(res)
            }

        case "omniClipboardList":
            reply(["ok": true, "entries": OmniClipboardVault.shared.listDicts()])

        case "omniClipboardActivate":
            let id = args["id"] as? String ?? ""
            reply(OmniClipboardVault.shared.activateEntry(id: id))

        case "omniClipboardPin":
            let id = args["id"] as? String ?? ""
            reply(OmniClipboardVault.shared.togglePin(id: id))

        case "omniClipboardClear":
            let all = args["all"] as? Bool ?? false
            reply(OmniClipboardVault.shared.clearUnpinned(clearAll: all))

        case "omniToggleSpotlight":
            let q = args["query"] as? String
            if let q = q, !q.isEmpty {
                spotlightController?.showPanel(initialQuery: q)
            } else {
                spotlightController?.togglePanel()
            }
            reply(["ok": true])

        case "reindex":
            startCrawl(force: true)
            reply(["ok": true, "indexStatus": indexDB.statusDict()])

        case "createFolder":
            let parent = args["parentPath"] as? String ?? ""
            let name = args["name"] as? String ?? "New Folder"
            do {
                let item = try FileOps.createFolder(parentPath: parent, name: name, indexDB: indexDB)
                reply(["ok": true, "item": item])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "rename":
            let path = args["path"] as? String ?? ""
            let newName = args["newName"] as? String ?? ""
            do {
                let item = try FileOps.renameItem(path: path, newName: newName, indexDB: indexDB)
                reply(["ok": true, "item": item])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "duplicate":
            let paths = args["paths"] as? [String] ?? []
            do {
                let items = try FileOps.duplicateItems(paths: paths, indexDB: indexDB)
                reply(["ok": true, "items": items])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "trash":
            let paths = args["paths"] as? [String] ?? []
            do {
                let trashed = try FileOps.trashItems(paths: paths, indexDB: indexDB)
                reply(["ok": true, "trashed": trashed])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "transfer":
            let sources = args["sources"] as? [String] ?? []
            let destDir = args["destDir"] as? String ?? ""
            let mode = args["mode"] as? String ?? "copy"
            let policy = args["conflictPolicy"] as? String ?? "keepBoth"
            let verifyChecksum = args["verifyChecksum"] as? Bool ?? false
            var doneTelemetry: [String: Any] = [:]
            FileOps.transferItems(
                sources: sources,
                destDirPath: destDir,
                mode: mode,
                conflictPolicy: policy,
                verifyChecksum: verifyChecksum,
                indexDB: indexDB,
                onProgress: { [weak self] prog in
                    if (prog["done"] as? Bool) == true {
                        doneTelemetry = prog
                    }
                    self?.emitToJS("transferProgress", payload: prog)
                },
                completion: { [weak self] result in
                    self?.checkWatchedFolders(isImmediate: true)
                    switch result {
                    case .success(let items):
                        reply([
                            "ok": true,
                            "items": items,
                            "elapsedMs": doneTelemetry["elapsedMs"] as? Double ?? 0,
                            "speedMBps": doneTelemetry["speedMBps"] as? Double ?? 0,
                            "engineLabel": doneTelemetry["engineLabel"] as? String ?? "",
                            "clonedCount": doneTelemetry["clonedCount"] as? Int ?? 0,
                            "undoStatus": PowerUndoManager.shared.statusDict()
                        ])
                    case .failure(let err):
                        reply(["error": err.localizedDescription])
                    }
                }
            )

        case "checkTransferConflicts":
            let sources = args["sources"] as? [String] ?? []
            let destDir = args["destDir"] as? String ?? ""
            DispatchQueue.global(qos: .userInteractive).async {
                let conflicts = PowerTransferController.preflightConflicts(sources: sources, destDirPath: destDir)
                let serial = PowerTransferController.prefersSerialDriveMode(for: destDir)
                reply(["ok": true, "conflicts": conflicts, "serialMode": serial])
            }

        case "transferControl":
            let action = args["action"] as? String ?? ""
            if action == "pause" { PowerTransferController.shared.setPaused(true) }
            else if action == "resume" { PowerTransferController.shared.setPaused(false) }
            else if action == "cancel" { PowerTransferController.shared.cancel() }
            reply(["ok": true, "paused": PowerTransferController.shared.isPaused])

        case "setTags":
            let paths = args["paths"] as? [String] ?? []
            let tags = args["tags"] as? [String] ?? []
            do {
                try FileOps.setFinderTags(paths: paths, tags: tags, indexDB: indexDB)
                reply(["ok": true])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "compareFolders":
            let pathA = args["pathA"] as? String ?? ""
            let pathB = args["pathB"] as? String ?? ""
            let deep = args["deepByteCompare"] as? Bool ?? false
            DispatchQueue.global(qos: .userInitiated).async {
                let res = FileOps.compareFolders(pathA: pathA, pathB: pathB, deepByteCompare: deep)
                reply(["ok": true, "report": res])
            }

        case "syncFolderDiffs":
            let pathA = args["pathA"] as? String ?? ""
            let pathB = args["pathB"] as? String ?? ""
            let direction = args["direction"] as? String ?? "aToBMissing"
            let verify = args["verifyChecksum"] as? Bool ?? false
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let res = try PowerSyncAndBench.syncFolderDiffs(pathA: pathA, pathB: pathB, direction: direction, verifyChecksum: verify, indexDB: self.indexDB)
                    reply(res)
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "fileDetails":
            let path = args["path"] as? String ?? ""
            reply(["ok": true, "details": FileOps.getFileDetails(path)])

        case "open":
            let rawPaths = args["paths"] as? [String] ?? []
            DispatchQueue.global(qos: .userInteractive).async {
                let paths = PowerArchiveEngine.materializePathsIfNeeded(rawPaths)
                DispatchQueue.main.async {
                    for p in paths {
                        NSWorkspace.shared.open(URL(fileURLWithPath: p))
                    }
                    reply(["ok": true])
                }
            }

        case "openWith":
            let path = args["path"] as? String ?? ""
            let appPath = args["appPath"] as? String ?? ""
            let fileURL = URL(fileURLWithPath: path)
            if appPath.isEmpty {
                let panel = NSOpenPanel()
                panel.directoryURL = URL(fileURLWithPath: "/Applications")
                panel.canChooseFiles = true
                panel.canChooseDirectories = false
                panel.allowedContentTypes = [.application]
                panel.message = "Choose an application to open '\(fileURL.lastPathComponent)'"
                panel.beginSheetModal(for: window) { r in
                    if r == .OK, let chosenApp = panel.url {
                        NSWorkspace.shared.open([fileURL], withApplicationAt: chosenApp, configuration: NSWorkspace.OpenConfiguration())
                    }
                    reply(["ok": true])
                }
            } else {
                NSWorkspace.shared.open([fileURL], withApplicationAt: URL(fileURLWithPath: appPath), configuration: NSWorkspace.OpenConfiguration())
                reply(["ok": true])
            }

        case "reveal":
            let paths = args["paths"] as? [String] ?? []
            let urls = paths.map { URL(fileURLWithPath: $0) }
            if !urls.isEmpty {
                NSWorkspace.shared.activateFileViewerSelecting(urls)
            }
            reply(["ok": true])

        case "quickLook":
            let rawPaths = args["paths"] as? [String] ?? []
            let toggle = args["toggle"] as? Bool ?? true
            DispatchQueue.global(qos: .userInteractive).async {
                let paths = PowerArchiveEngine.materializePathsIfNeeded(rawPaths)
                DispatchQueue.main.async {
                    if toggle {
                        QuickLookController.shared.toggle(paths: paths)
                    } else {
                        QuickLookController.shared.updateSelection(paths: paths, refreshIfVisible: true)
                    }
                    reply(["ok": true])
                }
            }

        case "share":
            let paths = args["paths"] as? [String] ?? []
            let urls = paths.map { URL(fileURLWithPath: $0) }
            if !urls.isEmpty {
                let picker = NSSharingServicePicker(items: urls)
                let x = CGFloat(args["x"] as? Double ?? 760)
                let y = CGFloat(args["y"] as? Double ?? 48)
                let viewH = web.bounds.height
                let rect = NSRect(x: x, y: max(0, viewH - y - 24), width: 24, height: 24)
                picker.show(relativeTo: rect, of: web, preferredEdge: .minY)
            }
            reply(["ok": true])

        case "eject":
            let path = args["path"] as? String ?? ""
            do {
                try FileOps.ejectVolume(path)
                reply(["ok": true])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "chooseFolder":
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.allowsMultipleSelection = (args["multiple"] as? Bool) ?? true
            panel.prompt = (args["prompt"] as? String) ?? "Choose Folder"
            panel.message = (args["message"] as? String) ?? "Select one or more folders or drives"
            panel.beginSheetModal(for: window) { r in
                if r == .OK {
                    reply(["ok": true, "paths": panel.urls.map { $0.path }])
                } else {
                    reply(["ok": false, "paths": []])
                }
            }

        case "newFolderWithSelection":
            let parent = args["parentPath"] as? String ?? ""
            let name = args["name"] as? String ?? "New Folder With Items"
            let paths = args["paths"] as? [String] ?? []
            do {
                let res = try FileOps.newFolderWithSelection(parentPath: parent, name: name, selectedPaths: paths, indexDB: indexDB)
                reply(["ok": true, "item": res])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "createNewFile":
            let parent = args["parentPath"] as? String ?? ""
            let name = args["name"] as? String ?? "Untitled.txt"
            let content = args["content"] as? String ?? ""
            do {
                let res = try FileOps.createNewFile(parentPath: parent, name: name, content: content, indexDB: indexDB)
                reply(["ok": true, "item": res])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "compress":
            let paths = args["paths"] as? [String] ?? []
            let archiveName = args["archiveName"] as? String
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let item = try FileOps.compressItems(paths: paths, archiveName: archiveName, indexDB: self.indexDB)
                    reply(["ok": true, "item": item])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "extract":
            let path = args["path"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let item = try FileOps.extractArchive(path: path, indexDB: self.indexDB)
                    reply(["ok": true, "item": item])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "makeAlias":
            let paths = args["paths"] as? [String] ?? []
            let dest = args["destDir"] as? String
            do {
                let items = try FileOps.makeAlias(paths: paths, destDirPath: dest, indexDB: indexDB)
                reply(["ok": true, "items": items])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "batchRename":
            let pairs = args["pairs"] as? [[String: String]] ?? []
            do {
                let items = try FileOps.batchRename(pairs: pairs, indexDB: indexDB)
                reply(["ok": true, "items": items])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "openTerminal":
            let path = args["path"] as? String ?? ""
            FileOps.openInTerminal(path)
            reply(["ok": true])

        case "emptyTrash":
            do {
                let removed = try FileOps.emptyTrash(indexDB: indexDB)
                reply(["ok": true, "removed": removed])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "copyToClipboard":
            let text = args["text"] as? String ?? ""
            let paths = args["paths"] as? [String] ?? []
            let pb = NSPasteboard.general
            pb.clearContents()
            if !paths.isEmpty {
                let urls = paths.map { NSURL(fileURLWithPath: $0) }
                pb.writeObjects(urls)
            } else {
                pb.setString(text, forType: .string)
                OmniClipboardVault.shared.recordExplicitText(text, sourceApp: "Canopy")
            }
            reply(["ok": true])

        case "readClipboardFiles":
            let pb = NSPasteboard.general
            let urls = (pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
            let validPaths = urls.map { $0.path }.filter { FileManager.default.fileExists(atPath: $0) }
            reply(["ok": true, "paths": validPaths])

        case "listOpenWithApps":
            let path = args["path"] as? String ?? ""
            reply(["ok": true, "apps": FileOps.listOpenWithApps(path: path)])

        case "deleteImmediately":
            let paths = args["paths"] as? [String] ?? []
            do {
                let deleted = try FileOps.deleteImmediately(paths: paths, indexDB: indexDB)
                reply(["ok": true, "deleted": deleted])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "resolveOriginal":
            let path = args["path"] as? String ?? ""
            reply(FileOps.resolveOriginal(path: path))

        case "setLocked":
            let paths = args["paths"] as? [String] ?? []
            let locked = args["locked"] as? Bool ?? false
            do {
                try FileOps.setLocked(paths: paths, locked: locked, indexDB: indexDB)
                reply(["ok": true])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "setFinderComment":
            let path = args["path"] as? String ?? ""
            let comment = args["comment"] as? String ?? ""
            do {
                try FileOps.setFinderComment(path: path, comment: comment)
                reply(["ok": true])
            } catch {
                reply(["error": error.localizedDescription])
            }

        case "rotateImages":
            let paths = args["paths"] as? [String] ?? []
            let clockwise = args["clockwise"] as? Bool ?? true
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let items = try FileOps.rotateImages(paths: paths, clockwise: clockwise, indexDB: self.indexDB)
                    reply(["ok": true, "items": items])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "convertImages":
            let paths = args["paths"] as? [String] ?? []
            let format = args["format"] as? String ?? "png"
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let items = try FileOps.convertImages(paths: paths, format: format, indexDB: self.indexDB)
                    reply(["ok": true, "items": items])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "createPDF":
            let paths = args["paths"] as? [String] ?? []
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let item = try FileOps.createPDFFromImages(paths: paths, indexDB: self.indexDB)
                    reply(["ok": true, "item": item])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "storageDashboard":
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                reply(StorageAI.generateReport(indexDB: self.indexDB))
            }

        case "storageCleanup":
            let actionMode = args["actionMode"] as? String ?? "trash"
            let paths = args["paths"] as? [String] ?? []
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                reply(StorageAI.executeCleanup(actionMode: actionMode, paths: paths, indexDB: self.indexDB))
            }

        case "pulseFreeRAM":
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.optimizeMemory())
            }

        case "pulseAppsSuite":
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.scanAppsSuite())
            }

        case "pulseUninstallApp":
            let appPath = args["appPath"] as? String ?? ""
            let assoc = args["associatedPaths"] as? [String] ?? []
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.uninstallApplication(appPath: appPath, associatedPaths: assoc))
            }

        case "pulseResetApp":
            let appPath = args["appPath"] as? String ?? ""
            let resetPaths = args["resetPaths"] as? [String] ?? []
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.resetApplication(appPath: appPath, resetPaths: resetPaths))
            }

        case "pulseSpeedSuite":
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.scanSpeedSuite())
            }

        case "pulseRunSpeedTask":
            let taskId = args["taskId"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.runSpeedTask(taskId: taskId))
            }

        case "pulseQuitProcess":
            let pid = Int32(args["pid"] as? Int ?? 0)
            let force = args["force"] as? Bool ?? false
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.quitUserProcess(pid: pid, force: force))
            }

        case "pulseProtectionSuite":
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.scanProtectionSuite())
            }

        case "pulseCleanPrivacy":
            let catId = args["categoryId"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.cleanPrivacyTrace(categoryId: catId))
            }

        case "pulseAtelierExtras":
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                reply(PulseSystemCare.scanAtelierExtras(indexDB: self.indexDB))
            }

        case "pulseOpenPermissionPane":
            let pane = args["pane"] as? String ?? "files"
            reply(PulseSystemCare.openPermissionPane(pane: pane))

        case "permissionsStatus":
            let hkActive = (spotlightController?.hotKeyEnabled ?? true)
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.inspectPermissionsStatus(globalHotKeyActive: hkActive))
            }

        case "requestPermission":
            let permId = args["id"] as? String ?? "full_disk_access"
            let hkActive = (spotlightController?.hotKeyEnabled ?? true)
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PulseSystemCare.requestOrOpenPermission(permissionId: permId, globalHotKeyActive: hkActive))
            }

        case "openPrivacySettings":
            if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles") {
                NSWorkspace.shared.open(u)
            }
            reply(["ok": true])

        case "openExternalURL":
            if let raw = args["url"] as? String, let u = URL(string: raw),
               let scheme = u.scheme?.lowercased(), ["https", "http"].contains(scheme) {
                NSWorkspace.shared.open(u)
            }
            reply(["ok": true])

        case "checkForUpdates":
            let silent = args["silent"] as? Bool ?? false
            updater.checkForUpdates(silent: silent)
            reply(["ok": true, "status": updater.statusDict()])

        case "installUpdate":
            updater.downloadAndInstallLatest()
            reply(["ok": true])

        case "setAppearance", "syncMenuBarTheme":
            let mode = (args["mode"] as? String ?? "light").lowercased()
            let theme = (args["theme"] as? String ?? "glassmorphism").lowercased()
            let font = (args["font"] as? String)?.lowercased()
            let wpMode = args["wallpaperMode"] as? String
            let wpUrl = args["wallpaperUrl"] as? String
            window.appearance = NSAppearance(named: mode == "light" ? .aqua : .darkAqua)
            if mode == "light" {
                window.backgroundColor = NSColor(red: 0.94, green: 0.95, blue: 0.97, alpha: 1.0)
            } else {
                window.backgroundColor = NSColor(red: 0.06, green: 0.08, blue: 0.11, alpha: 1.0)
            }
            menuBarController?.setTheme(theme: theme, mode: mode, font: font, wallpaperMode: wpMode, wallpaperUrl: wpUrl)
            spotlightController?.setTheme(theme: theme, mode: mode, font: font)
            reply(["ok": true])

        case "chooseWallpaper":
            let panel = NSOpenPanel()
            panel.canChooseFiles = true
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = false
            panel.allowedContentTypes = [.image]
            panel.prompt = "Set Wallpaper"
            panel.message = "Choose an image to use as your Canopy backdrop wallpaper"
            panel.beginSheetModal(for: window) { r in
                if r == .OK, let u = panel.url {
                    DispatchQueue.global(qos: .userInitiated).async {
                        do {
                            try WallpaperHelper.saveWallpaper(from: u)
                            let ts = Int(Date().timeIntervalSince1970)
                            reply(["ok": true, "url": "canopy-thumb://wallpaper?v=\(ts)", "name": u.lastPathComponent])
                        } catch {
                            reply(["error": error.localizedDescription])
                        }
                    }
                } else {
                    reply(["ok": false])
                }
            }

        case "useDesktopWallpaper":
            let scr = window.screen ?? NSScreen.main ?? NSScreen.screens.first
            guard let scr = scr, let desktopURL = NSWorkspace.shared.desktopImageURL(for: scr) else {
                reply(["error": "Could not detect current macOS desktop wallpaper."])
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    var isDir: ObjCBool = false
                    var targetURL = desktopURL
                    if FileManager.default.fileExists(atPath: desktopURL.path, isDirectory: &isDir), isDir.boolValue {
                        if let firstImg = (try? FileManager.default.contentsOfDirectory(at: desktopURL, includingPropertiesForKeys: nil))?.first(where: { ["heic", "jpg", "jpeg", "png"].contains($0.pathExtension.lowercased()) }) {
                            targetURL = firstImg
                        }
                    }
                    try WallpaperHelper.saveWallpaper(from: targetURL)
                    let ts = Int(Date().timeIntervalSince1970)
                    reply(["ok": true, "url": "canopy-thumb://wallpaper?v=\(ts)", "name": targetURL.lastPathComponent])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "windowDrag":
            if let ev = web.lastMouseDownEvent {
                window.performDrag(with: ev)
            }
            reply(["ok": true])

        case "windowZoom":
            window.performZoom(nil)
            reply(["ok": true])

        case "nativeDragOut":
            let rawPaths = args["paths"] as? [String] ?? []
            let paths = PowerArchiveEngine.materializePathsIfNeeded(rawPaths)
            web.startNativeFileDrag(paths: paths)
            reply(["ok": true])

        // MARK: - Canopy v2.7 Power Engine RPCs (Undo/Redo, Flatten, Lockers, Checksums, Smart Paste, Converter, Organizer, Git & Speed Bench)
        case "undoOperation":
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                reply(PowerUndoManager.shared.performUndo(indexDB: self.indexDB))
            }

        case "redoOperation":
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                reply(PowerUndoManager.shared.performRedo(indexDB: self.indexDB))
            }

        case "undoRedoStatus":
            reply(["ok": true, "status": PowerUndoManager.shared.statusDict()])

        case "flattenFolder":
            let path = args["path"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let res = try PowerUndoManager.flattenFolder(path: path, indexDB: self.indexDB)
                    reply(res)
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "inspectLockers":
            let path = args["path"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PowerLockersEngine.inspectLockers(path: path))
            }

        case "releaseLocker":
            let pid = Int32(args["pid"] as? Int ?? 0)
            let force = args["force"] as? Bool ?? false
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PowerLockersEngine.releaseHolder(pid: pid, force: force))
            }

        case "computeFileHashes":
            let path = args["path"] as? String ?? ""
            let jobId = args["jobId"] as? String ?? UUID().uuidString
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let materialized = PowerArchiveEngine.materializePathsIfNeeded([path]).first ?? path
                let res = PowerHashEngine.computeFileHashes(jobId: jobId, path: materialized) { prog in
                    self?.emitToJS("hashProgress", payload: prog)
                }
                reply(res)
            }

        case "cancelFileHashes":
            let jobId = args["jobId"] as? String ?? ""
            PowerHashEngine.cancelJob(jobId)
            reply(["ok": true])

        case "inspectClipboardPayload":
            reply(PowerSmartPaste.inspectClipboardNonFilePayload())

        case "pasteClipboardAsFile":
            let destDir = args["destDir"] as? String ?? ""
            let explicitText = args["explicitText"] as? String
            let preferredName = args["preferredName"] as? String
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                guard let self = self else { return }
                do {
                    let res = try PowerSmartPaste.pasteClipboardAsNewFile(
                        destDirPath: destDir,
                        explicitText: explicitText,
                        preferredName: preferredName,
                        indexDB: self.indexDB
                    )
                    reply(res)
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "availableConvertTargets":
            let paths = args["paths"] as? [String] ?? []
            reply(["ok": true, "targets": PowerConverter.availableTargets(forPaths: paths)])

        case "convertMedia":
            let paths = args["paths"] as? [String] ?? []
            let format = args["format"] as? String ?? "png"
            let quality = args["quality"] as? Double ?? 0.92
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                do {
                    let items = try PowerConverter.convertFiles(paths: paths, targetFormat: format, quality: quality, indexDB: self.indexDB)
                    reply(["ok": true, "items": items, "undoStatus": PowerUndoManager.shared.statusDict()])
                } catch {
                    reply(["error": error.localizedDescription])
                }
            }

        case "organizerPreview":
            let folderPath = args["folderPath"] as? String ?? ""
            let preset = args["preset"] as? String
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PowerOrganizer.preview(folderPath: folderPath, adHocPreset: preset))
            }

        case "organizerApply":
            let folderPath = args["folderPath"] as? String ?? ""
            let preset = args["preset"] as? String
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                guard let self = self else { return }
                reply(PowerOrganizer.apply(folderPath: folderPath, adHocPreset: preset, indexDB: self.indexDB))
            }

        case "organizerSaveRule":
            let ruleDict = args["rule"] as? [String: Any] ?? [:]
            reply(PowerOrganizer.upsertRule(from: ruleDict))

        case "organizerDeleteRule":
            let id = args["id"] as? String ?? ""
            let folderPath = args["folderPath"] as? String ?? ""
            reply(PowerOrganizer.deleteRule(id: id, folderPath: folderPath))

        case "runFolderQuickCommand":
            let cwd = args["cwd"] as? String ?? ""
            let input = args["command"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PowerGitEngine.runQuickFolderCommand(cwd: cwd, rawInput: input))
            }

        case "runDriveBenchmark":
            let path = args["path"] as? String ?? NSTemporaryDirectory()
            let mb = args["megabytes"] as? Int ?? 48
            DispatchQueue.global(qos: .userInitiated).async {
                reply(PowerSyncAndBench.runDriveSpeedBenchmark(targetPath: path, megabytes: mb))
            }

        // MARK: - Canopy AI Agent Hub RPCs (Claude, ChatGPT, Gemini, MCP & CLI)
        case "agentHubStatus":
            reply(CanopyAgentInstaller.hubStatusPayload())

        case "agentUpdateSettings":
            let enabled = args["enabled"] as? Bool
            let mode = args["mode"] as? String
            _ = CanopyAgentCore.shared.updateSettings(enabled: enabled, mode: mode)
            reply(CanopyAgentInstaller.hubStatusPayload())

        case "agentInstallCLI":
            reply(CanopyAgentInstaller.installCLIWrapper())

        case "agentConnectClaude":
            reply(CanopyAgentInstaller.connectClaudeDesktop())

        case "agentConnectGemini":
            reply(CanopyAgentInstaller.connectGeminiCLI())

        case "agentClearAudit":
            CanopyAgentCore.shared.clearAuditEntries()
            reply(CanopyAgentInstaller.hubStatusPayload())

        case "agentExecuteTool":
            let toolName = args["tool"] as? String ?? ""
            let toolArgs = args["arguments"] as? [String: Any] ?? [:]
            DispatchQueue.global(qos: .userInitiated).async {
                reply(CanopyAgentCore.shared.executeTool(name: toolName, args: toolArgs, source: "in-app"))
            }

        case "setTestWindowSize":
            guard Self.isSelftestMode else {
                reply(["ok": false])
                return
            }
            let w = CGFloat((args["width"] as? Double) ?? 1440)
            let h = CGFloat((args["height"] as? Double) ?? 900)
            let scr = NSScreen.screens.max(by: { $0.frame.width < $1.frame.width }) ?? NSScreen.main
            let vf = scr?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
            let targetW = min(w, vf.width)
            let targetH = min(h, vf.height)
            window.setFrame(NSRect(x: vf.minX + 12, y: vf.maxY - targetH - 12, width: targetW, height: targetH), display: true, animate: false)
            reply(["ok": true, "width": targetW, "height": targetH])

        case "takeSnapshot":
            guard Self.isSelftestMode,
                  let outPath = args["path"] as? String, !outPath.isEmpty else {
                reply(["ok": false])
                return
            }
            let snapCfg = WKSnapshotConfiguration()
            snapCfg.rect = web.bounds
            web.takeSnapshot(with: snapCfg) { img, _ in
                if let img = img,
                   let tiff = img.tiffRepresentation,
                   let bmp = NSBitmapImageRep(data: tiff),
                   let png = bmp.representation(using: .png, properties: [:]) {
                    try? png.write(to: URL(fileURLWithPath: outPath))
                }
                reply(["ok": true, "path": outPath])
            }

        case "takeMenuBarSnapshot":
            let lens = args["lens"] as? String ?? "storage"
            let outPath = args["path"] as? String ?? (NSTemporaryDirectory() + "canopy-menubar.png")
            if let mb = self.menuBarController {
                mb.captureSelftestSnapshot(lens: lens, outPath: outPath) { res in
                    reply(res)
                }
            } else {
                reply(["ok": false, "error": "Menu Bar controller not active"])
            }

        case "takeSpotlightSnapshot":
            let q = args["query"] as? String ?? ""
            let outPath = args["path"] as? String ?? (NSTemporaryDirectory() + "canopy-spotlight.png")
            if let sp = self.spotlightController {
                sp.captureSnapshot(query: q, outPath: outPath) { ok in
                    reply(["ok": ok, "path": outPath])
                }
            } else {
                reply(["ok": false, "error": "Spotlight controller not active"])
            }

        case "selftestDone":
            let logLines = (args["log"] as? [String] ?? []).joined(separator: "\n")
            let logPath = "/tmp/canopy-selftest.log"
            try? logLines.write(toFile: logPath, atomically: true, encoding: .utf8)

            if let snapOut = ProcessInfo.processInfo.environment["CANOPY_SNAPSHOT"], !snapOut.isEmpty {
                let snapCfg = WKSnapshotConfiguration()
                snapCfg.rect = web.bounds
                web.takeSnapshot(with: snapCfg) { img, _ in
                    if let img = img,
                       let tiff = img.tiffRepresentation,
                       let bmp = NSBitmapImageRep(data: tiff),
                       let png = bmp.representation(using: .png, properties: [:]) {
                        try? png.write(to: URL(fileURLWithPath: snapOut))
                    }
                    reply(["ok": true, "logPath": logPath])
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { NSApp.terminate(nil) }
                }
            } else {
                reply(["ok": true, "logPath": logPath])
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { NSApp.terminate(nil) }
            }

        default:
            reply(["error": "Unknown command: \(cmd)"])
        }
    }

    // MARK: - JS Dialogs
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert()
        a.messageText = message
        a.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert()
        a.messageText = message
        a.addButton(withTitle: "OK")
        a.addButton(withTitle: "Cancel")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert()
        a.messageText = prompt
        a.addButton(withTitle: "OK")
        a.addButton(withTitle: "Cancel")
        let tf = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24))
        tf.stringValue = defaultText ?? ""
        a.accessoryView = tf
        a.window.initialFirstResponder = tf
        completionHandler(a.runModal() == .alertFirstButtonReturn ? tf.stringValue : nil)
    }

    // MARK: - Full Native macOS Menu Bar (Canopy | File | Edit | View | Arrange | Go | Tools | Window | Help)
    @objc private func menuDispatch(_ sender: NSMenuItem) {
        guard let cmd = sender.representedObject as? String else { return }
        emitToJS("menuCommand", payload: ["cmd": cmd])
    }

    /// Context-aware Edit menu dispatcher: performs native Cocoa text editing ONLY when an unlocked text input
    /// (Search, Inline Rename, or an explicitly clicked Sticky Note) is actively focused; otherwise routes straight
    /// to Canopy's Finder file clipboard & undo engine so Sticky Notes are NEVER accidentally mutated!
    @objc private func smartEditDispatch(_ sender: NSMenuItem) {
        guard let kind = sender.representedObject as? String else { return }
        let checkJS = "(function(){ return !!(window.__isUnlockedTextInputFocused && window.__isUnlockedTextInputFocused()); })()"
        web.evaluateJavaScript(checkJS) { [weak self] res, _ in
            guard let self = self else { return }
            let inEditableText = (res as? Bool) ?? false
            if inEditableText {
                switch kind {
                case "undo": NSApp.sendAction(Selector(("undo:")), to: nil, from: self)
                case "redo": NSApp.sendAction(Selector(("redo:")), to: nil, from: self)
                case "cut": NSApp.sendAction(#selector(NSText.cut(_:)), to: nil, from: self)
                case "copy": NSApp.sendAction(#selector(NSText.copy(_:)), to: nil, from: self)
                case "paste": NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: self)
                case "selectAll": NSApp.sendAction(#selector(NSText.selectAll(_:)), to: nil, from: self)
                default: break
                }
            } else {
                self.emitToJS("menuCommand", payload: ["cmd": "edit_\(kind)"])
            }
        }
    }

    private func makeSmartEditItem(_ title: String, kind: String, key: String, mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: #selector(smartEditDispatch(_:)), keyEquivalent: key)
        item.keyEquivalentModifierMask = mods
        item.target = self
        item.representedObject = kind
        return item
    }

    private func makeJSItem(_ title: String, cmd: String, key: String = "", mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: #selector(menuDispatch(_:)), keyEquivalent: key)
        item.keyEquivalentModifierMask = mods
        item.target = self
        item.representedObject = cmd
        return item
    }

    @objc private func showAboutCanopy() {
        let credits = NSAttributedString(
            string: "Created by NeoMyth.ai\nSpatial File Workspace & Offline Drive Vault for macOS",
            attributes: [
                .font: NSFont.systemFont(ofSize: 12, weight: .medium),
                .foregroundColor: NSColor.secondaryLabelColor
            ]
        )
        NSApp.orderFrontStandardAboutPanel(options: [
            .applicationName: "Canopy",
            .credits: credits
        ])
    }

    private func buildMenu() {
        let main = NSMenu()

        // 1. Canopy App Menu
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        let aboutItem = NSMenuItem(title: "About Canopy", action: #selector(showAboutCanopy), keyEquivalent: "")
        aboutItem.target = self
        appMenu.addItem(aboutItem)
        appMenu.addItem(makeJSItem("Check for Updates…", cmd: "checkForUpdatesMenu"))
        appMenu.addItem(.separator())
        appMenu.addItem(makeJSItem("Permissions & Disk Access Checklist…", cmd: "openPermissions"))
        appMenu.addItem(makeJSItem("Rebuild Drive Index", cmd: "reindex", key: "R", mods: [.command, .shift]))
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Canopy", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit Canopy", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        // 2. File
        let fileItem = NSMenuItem(); main.addItem(fileItem)
        let fileMenu = NSMenu(title: "File")
        fileMenu.addItem(makeJSItem("New Canvas…", cmd: "newWorkspace", key: "n"))
        fileMenu.addItem(makeJSItem("New Spatial Sticky Note", cmd: "addStickyNote", key: "n", mods: [.command, .option]))
        fileMenu.addItem(makeJSItem("Add Folder to Canvas…", cmd: "addRootFolder", key: "o"))
        fileMenu.addItem(makeJSItem("New Folder in Active Card", cmd: "newFolder", key: "N", mods: [.command, .shift]))
        fileMenu.addItem(makeJSItem("New Folder with Selection", cmd: "newFolderWithSelection", key: "n", mods: [.command, .control]))
        fileMenu.addItem(makeJSItem("New Text File…", cmd: "newFile"))
        fileMenu.addItem(.separator())
        fileMenu.addItem(makeJSItem("Open Selected Item", cmd: "openSelected", key: "\r", mods: [.command]))
        fileMenu.addItem(makeJSItem("Reveal in Finder", cmd: "revealSelected", key: "r", mods: [.command, .option]))
        fileMenu.addItem(makeJSItem("Show Original", cmd: "showOriginal", key: "r", mods: [.command, .control]))
        fileMenu.addItem(makeJSItem("Open in Terminal", cmd: "openTerminal", key: "t", mods: [.command, .option]))
        fileMenu.addItem(makeJSItem("Quick Look", cmd: "quickLook", key: "y", mods: [.command]))
        fileMenu.addItem(makeJSItem("Get Info / Inspector", cmd: "toggleInspector", key: "i"))
        fileMenu.addItem(.separator())
        fileMenu.addItem(makeJSItem("Compress to ZIP", cmd: "compressSelected"))
        fileMenu.addItem(makeJSItem("Duplicate", cmd: "duplicateSelected", key: "d"))
        fileMenu.addItem(makeJSItem("Make Alias", cmd: "makeAliasSelected", key: "a", mods: [.command, .control]))
        fileMenu.addItem(makeJSItem("Rename / Batch Rename…", cmd: "renameSelected"))
        fileMenu.addItem(.separator())
        fileMenu.addItem(makeJSItem("Move to Trash", cmd: "trashSelected", key: "\u{8}", mods: [.command]))
        fileMenu.addItem(makeJSItem("Delete Immediately…", cmd: "deleteImmediately", key: "\u{8}", mods: [.command, .option]))
        fileMenu.addItem(makeJSItem("Empty Trash…", cmd: "emptyTrash", key: "\u{8}", mods: [.command, .shift]))
        fileItem.submenu = fileMenu

        // 3. Edit
        let editItem = NSMenuItem(); main.addItem(editItem)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(makeSmartEditItem("Undo", kind: "undo", key: "z"))
        editMenu.addItem(makeSmartEditItem("Redo", kind: "redo", key: "Z", mods: [.command, .shift]))
        editMenu.addItem(.separator())
        editMenu.addItem(makeSmartEditItem("Cut", kind: "cut", key: "x"))
        editMenu.addItem(makeSmartEditItem("Copy", kind: "copy", key: "c"))
        editMenu.addItem(makeSmartEditItem("Paste", kind: "paste", key: "v"))
        editMenu.addItem(makeJSItem("Move Items Here", cmd: "edit_pasteMove", key: "v", mods: [.command, .option]))
        editMenu.addItem(makeJSItem("Copy POSIX Path", cmd: "copyPosixPath", key: "c", mods: [.command, .option]))
        editMenu.addItem(makeSmartEditItem("Select All", kind: "selectAll", key: "a"))
        editMenu.addItem(.separator())
        editMenu.addItem(makeJSItem("Command & Search Palette…", cmd: "openOmniPalette", key: "k"))
        editMenu.addItem(makeJSItem("Find Folders or Files…", cmd: "focusSearch", key: "f"))
        editItem.submenu = editMenu

        // 4. View
        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(makeJSItem("Lock / Unlock Canvas Movement", cmd: "toggleCanvasLock", key: "l"))
        viewMenu.addItem(.separator())
        viewMenu.addItem(makeJSItem("As List", cmd: "viewList", key: "2", mods: [.command, .option]))
        viewMenu.addItem(makeJSItem("As Thumbnail Grid", cmd: "viewGrid", key: "1", mods: [.command, .option]))
        viewMenu.addItem(makeJSItem("Toggle Sidebar", cmd: "toggleSidebar", key: "s", mods: [.command, .control]))
        viewMenu.addItem(makeJSItem("Toggle Minimap", cmd: "toggleMinimap", key: "m", mods: [.command, .shift]))
        viewMenu.addItem(makeJSItem("Toggle Inspector", cmd: "toggleInspector", key: "i"))
        viewMenu.addItem(makeJSItem("Toggle Hidden Files", cmd: "toggleHidden", key: ".", mods: [.command, .shift]))
        viewMenu.addItem(.separator())
        viewMenu.addItem(makeJSItem("Zoom In", cmd: "zoomIn", key: "="))
        viewMenu.addItem(makeJSItem("Zoom Out", cmd: "zoomOut", key: "-"))
        viewMenu.addItem(makeJSItem("Actual Size (100%)", cmd: "zoomReset", key: "0"))
        viewMenu.addItem(makeJSItem("Fit Canvas to Window", cmd: "zoomFit", key: "9"))
        viewMenu.addItem(.separator())
        viewMenu.addItem(makeJSItem("Refresh Open Folders", cmd: "refreshAll", key: "r"))
        viewItem.submenu = viewMenu

        // 5. Arrange
        let arrangeItem = NSMenuItem(); main.addItem(arrangeItem)
        let arrangeMenu = NSMenu(title: "Arrange")
        arrangeMenu.addItem(makeJSItem("Group Folders on Canvas", cmd: "groupSelected", key: "g", mods: [.command, .option]))
        arrangeMenu.addItem(makeJSItem("Ungroup Active Spatial Group", cmd: "ungroupActive", key: "G", mods: [.command, .option, .shift]))
        arrangeMenu.addItem(makeJSItem("Lock / Unlock Group or Folder in Spot", cmd: "toggleSpotLock", key: "L", mods: [.command, .shift]))
        arrangeMenu.addItem(.separator())
        arrangeMenu.addItem(makeJSItem("Tree Right Layout", cmd: "layoutRight", key: "1"))
        arrangeMenu.addItem(makeJSItem("Tree Down Layout", cmd: "layoutDown", key: "2"))
        arrangeMenu.addItem(makeJSItem("Radial / Star Layout", cmd: "layoutRadial", key: "3"))
        arrangeMenu.addItem(makeJSItem("Tidy Grid Layout", cmd: "layoutGrid", key: "4"))
        arrangeMenu.addItem(.separator())
        arrangeMenu.addItem(makeJSItem("Close Child Branches of Selected", cmd: "collapseChildren"))
        arrangeMenu.addItem(makeJSItem("Clear Canvas", cmd: "clearCanvas"))
        arrangeItem.submenu = arrangeMenu

        // 6. Go
        let goItem = NSMenuItem(); main.addItem(goItem)
        let goMenu = NSMenu(title: "Go")
        goMenu.addItem(makeJSItem("Back", cmd: "goBack", key: "["))
        goMenu.addItem(makeJSItem("Forward", cmd: "goForward", key: "]"))
        goMenu.addItem(makeJSItem("Enclosing Folder", cmd: "goEnclosing", key: "\u{F700}", mods: [.command]))
        goMenu.addItem(.separator())
        goMenu.addItem(makeJSItem("Recents", cmd: "goRecents", key: "F", mods: [.command, .shift]))
        goMenu.addItem(makeJSItem("Home", cmd: "goHome", key: "H", mods: [.command, .shift]))
        goMenu.addItem(makeJSItem("Desktop", cmd: "goDesktop", key: "D", mods: [.command, .shift]))
        goMenu.addItem(makeJSItem("Documents", cmd: "goDocuments", key: "O", mods: [.command, .shift]))
        goMenu.addItem(makeJSItem("Downloads", cmd: "goDownloads", key: "L", mods: [.command, .option]))
        goMenu.addItem(makeJSItem("Applications", cmd: "goApplications", key: "A", mods: [.command, .shift]))
        goMenu.addItem(makeJSItem("Go to Folder…", cmd: "goToPath", key: "G", mods: [.command, .shift]))
        goItem.submenu = goMenu

        // 7. Tools
        let toolsItem = NSMenuItem(); main.addItem(toolsItem)
        let toolsMenu = NSMenu(title: "Tools")
        toolsMenu.addItem(makeJSItem("Omni Launcher — Apps, Math, Clipboard & System…", cmd: "openOmniPalette", key: "k"))
        toolsMenu.addItem(makeJSItem("Floating Global Launcher (⌥Space)…", cmd: "openGlobalSpotlight"))
        toolsMenu.addItem(makeJSItem("Clipboard History…", cmd: "openOmniClipboard", key: "V", mods: [.command, .option, .shift]))
        toolsMenu.addItem(.separator())
        toolsMenu.addItem(makeJSItem("Canopy Pulse — Mac Health, Drives & Cloud", cmd: "openStorageCenter", key: "I", mods: [.command, .shift]))
        toolsMenu.addItem(makeJSItem("AI Agent Hub — Claude, ChatGPT & Gemini (MCP / CLI)…", cmd: "openAgentHub", key: "M", mods: [.command, .shift]))
        toolsMenu.addItem(.separator())
        toolsMenu.addItem(makeJSItem("Toggle Drop Basket", cmd: "toggleShelf", key: "B", mods: [.command, .shift]))
        toolsMenu.addItem(makeJSItem("Add Selected to Drop Basket", cmd: "addSelectedToShelf", key: "b"))
        toolsMenu.addItem(.separator())
        toolsMenu.addItem(makeJSItem("Compare & Sync Two Folders…", cmd: "openCompare", key: "K", mods: [.command, .shift]))
        toolsMenu.addItem(makeJSItem("Smart Organize Active Folder…", cmd: "openOrganizer", key: "O", mods: [.command, .control]))
        toolsMenu.addItem(makeJSItem("Run Command / Go to Path in Folder…", cmd: "openQuickCmd", key: "g"))
        toolsMenu.addItem(makeJSItem("Offline & External Drives Manager…", cmd: "openDrivesModal"))
        toolsItem.submenu = toolsMenu

        // 8. Window
        let winItem = NSMenuItem(); main.addItem(winItem)
        let winMenu = NSMenu(title: "Window")
        winMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        winItem.submenu = winMenu

        // 9. Help
        let helpItem = NSMenuItem(); main.addItem(helpItem)
        let helpMenu = NSMenu(title: "Help")
        helpMenu.addItem(makeJSItem("Interactive Tour — Beyond Finder (10× Guide)…", cmd: "openTour"))
        helpMenu.addItem(makeJSItem("Permissions & Smooth Access Checklist…", cmd: "openPermissions"))
        helpMenu.addItem(makeJSItem("Finder → Canopy Playbook, Pro Tips & Shortcuts…", cmd: "openHelp", key: "/"))
        helpItem.submenu = helpMenu

        NSApp.mainMenu = main
    }

    // MARK: - Live AI Agent GUI Sync & 2D Canvas Co-Pilot Bridge
    func notifyAgentActivity(_ entry: [String: Any]) {
        emitToJS("agentActivity", payload: [
            "entry": entry,
            "undoStatus": PowerUndoManager.shared.statusDict()
        ])
    }

    func triggerImmediateAgentRefresh() {
        checkWatchedFolders(isImmediate: true)
        emitToJS("undoStatusChanged", payload: PowerUndoManager.shared.statusDict())
    }

    func performAgentCanvasCommandSync(_ args: [String: Any]) -> [String: Any] {
        if Thread.isMainThread {
            // Avoid deadlocking main thread if invoked directly from main
            var done = false
            var resultDict: [String: Any] = ["ok": false, "error": "Canvas evaluation timed out"]
            web?.callAsyncJavaScript(
                "if (!window.__handleAgentCanvasCommand) return {ok:false,error:'Canvas still booting'}; return await window.__handleAgentCanvasCommand(payload);",
                arguments: ["payload": args],
                in: nil,
                in: .page
            ) { res in
                if case .success(let val) = res, let dict = val as? [String: Any] {
                    resultDict = dict
                } else if case .failure(let err) = res {
                    resultDict = ["ok": false, "error": err.localizedDescription]
                }
                done = true
            }
            let deadline = Date().addingTimeInterval(8.0)
            while !done && Date() < deadline {
                RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.015))
            }
            return resultDict
        }

        let sem = DispatchSemaphore(value: 0)
        var resultDict: [String: Any] = ["ok": false, "error": "Canvas evaluation timed out"]
        DispatchQueue.main.async { [weak self] in
            guard let web = self?.web else {
                resultDict = ["ok": false, "error": "Canopy web canvas is not ready"]
                sem.signal()
                return
            }
            web.callAsyncJavaScript(
                "if (!window.__handleAgentCanvasCommand) return {ok:false,error:'Canvas still booting'}; return await window.__handleAgentCanvasCommand(payload);",
                arguments: ["payload": args],
                in: nil,
                in: .page
            ) { res in
                if case .success(let val) = res, let dict = val as? [String: Any] {
                    resultDict = dict
                } else if case .failure(let err) = res {
                    resultDict = ["ok": false, "error": err.localizedDescription]
                }
                sem.signal()
            }
        }
        _ = sem.wait(timeout: .now() + 10.0)
        return resultDict
    }
}

// Intercept `--mcp` (Model Context Protocol stdio server) & `--cli` / subcommands BEFORE starting Cocoa GUI!
if CanopyCLI.shouldInterceptProcessArgs(CommandLine.arguments) {
    CanopyCLI.runAndExit(CommandLine.arguments)
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
