import Cocoa
import WebKit
import QuickLookUI
import QuickLookThumbnailing

/// Native macOS Spacebar Quick Look controller (`QLPreviewPanel`)
final class QuickLookController: NSObject, QLPreviewPanelDataSource, QLPreviewPanelDelegate {
    static let shared = QuickLookController()
    private var urls: [URL] = []
    var onKeyCommand: ((String, Bool, Bool) -> Void)?

    func updateSelection(paths: [String], refreshIfVisible: Bool = true) {
        let fm = FileManager.default
        urls = paths.compactMap { p -> URL? in
            if p.hasPrefix("__") || !fm.fileExists(atPath: p) { return nil }
            return URL(fileURLWithPath: p)
        }
        if refreshIfVisible, QLPreviewPanel.sharedPreviewPanelExists(), let panel = QLPreviewPanel.shared(), panel.isVisible {
            panel.dataSource = self
            panel.delegate = self
            panel.reloadData()
            if !urls.isEmpty {
                panel.currentPreviewItemIndex = 0
            }
            panel.refreshCurrentPreviewItem()
        }
    }

    func toggle(paths: [String]) {
        updateSelection(paths: paths, refreshIfVisible: false)
        guard let panel = QLPreviewPanel.shared() else { return }
        if QLPreviewPanel.sharedPreviewPanelExists() && panel.isVisible {
            panel.orderOut(nil)
        } else if !urls.isEmpty {
            panel.dataSource = self
            panel.delegate = self
            panel.makeKeyAndOrderFront(nil)
            panel.reloadData()
            panel.currentPreviewItemIndex = 0
            panel.refreshCurrentPreviewItem()
        }
    }

    func numberOfPreviewItems(in panel: QLPreviewPanel!) -> Int {
        return urls.count
    }

    func previewPanel(_ panel: QLPreviewPanel!, previewItemAt index: Int) -> (any QLPreviewItem)! {
        guard index >= 0 && index < urls.count else { return nil }
        return urls[index] as NSURL
    }

    /// Forward Up/Down/Left/Right arrow navigation & Finder shortcuts while Quick Look panel is key window!
    func previewPanel(_ panel: QLPreviewPanel!, handle event: NSEvent!) -> Bool {
        guard let event = event, event.type == .keyDown else { return false }
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        let cmd = flags.contains(.command)
        let shift = flags.contains(.shift)

        switch event.keyCode {
        case 125: // Down Arrow
            onKeyCommand?("ArrowDown", cmd, shift)
            return true
        case 126: // Up Arrow
            onKeyCommand?("ArrowUp", cmd, shift)
            return true
        case 123: // Left Arrow
            onKeyCommand?("ArrowLeft", cmd, shift)
            return true
        case 124: // Right Arrow
            onKeyCommand?("ArrowRight", cmd, shift)
            return true
        case 51 where cmd: // Cmd + Delete -> Move to Trash while previewing
            onKeyCommand?("Trash", true, shift)
            return true
        case 36 where cmd, 76 where cmd: // Cmd + Return -> Open file
            onKeyCommand?("Open", true, shift)
            return true
        default:
            return false
        }
    }
}

/// NSWindow subclass participating in the Quick Look responder chain
final class CanopyWindow: NSWindow {
    override func acceptsPreviewPanelControl(_ panel: QLPreviewPanel!) -> Bool {
        return true
    }

    override func beginPreviewPanelControl(_ panel: QLPreviewPanel!) {
        panel.dataSource = QuickLookController.shared
        panel.delegate = QuickLookController.shared
    }

    override func endPreviewPanelControl(_ panel: QLPreviewPanel!) {
        panel.dataSource = nil
        panel.delegate = nil
    }
}

/// Transparent overlay view that catches native AppKit drag-and-drop sessions over WKWebView
/// without intercepting normal mouse clicks, hovers, scrolling, or gestures.
final class CanopyDragOverlayView: NSView {
    weak var webView: CanopyWebView?
    var isInternalDragActive: Bool = false

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        registerForDraggedTypes([.fileURL])
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        registerForDraggedTypes([.fileURL])
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        return isInternalDragActive ? self : nil
    }

    func cssPoint(from sender: any NSDraggingInfo) -> NSPoint {
        guard let web = webView else { return .zero }
        let pt = web.convert(sender.draggingLocation, from: nil)
        let cssY = web.isFlipped ? pt.y : (web.bounds.height - pt.y)
        return NSPoint(x: pt.x, y: cssY)
    }

    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        return handleDragUpdate(sender)
    }

    override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation {
        return handleDragUpdate(sender)
    }

    override func draggingExited(_ sender: (any NSDraggingInfo)?) {
        webView?.onInternalDragClear?()
    }

    func handleDragUpdate(_ sender: any NSDraggingInfo) -> NSDragOperation {
        let isOption = NSEvent.modifierFlags.contains(.option)
        let pt = cssPoint(from: sender)
        if let web = webView, (sender.draggingSource as? AnyObject) === web {
            web.onInternalDragHover?(pt.x, pt.y, isOption)
            return isOption ? .copy : .move
        }
        if sender.draggingPasteboard.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) {
            webView?.onInternalDragHover?(pt.x, pt.y, isOption)
            return isOption ? .copy : .move
        }
        return []
    }

    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        let isOption = NSEvent.modifierFlags.contains(.option)
        let pt = cssPoint(from: sender)
        webView?.onInternalDragClear?()

        if let web = webView, (sender.draggingSource as? AnyObject) === web {
            web.onInternalDragDrop?(web.currentDraggedPaths, pt.x, pt.y, isOption)
            return true
        }
        if let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
           !urls.isEmpty {
            webView?.onExternalFilesDropped?(urls.map { $0.path }, pt.x, pt.y, isOption)
            return true
        }
        return false
    }
}

/// WKWebView subclass supporting native macOS window dragging, plain-drag file export to any app, and Drag-IN from Finder
final class CanopyWebView: WKWebView, NSDraggingSource {
    var lastMouseDownEvent: NSEvent?
    var lastMouseDraggedEvent: NSEvent?
    private var mouseEventMonitor: Any?
    weak var dragOverlay: CanopyDragOverlayView?
    private var activeDraggedPaths: [String] = []
    var currentDraggedPaths: [String] { activeDraggedPaths }

    var onInternalDragHover: ((CGFloat, CGFloat, Bool) -> Void)?
    var onInternalDragClear: (() -> Void)?
    var onInternalDragDrop: (([String], CGFloat, CGFloat, Bool) -> Void)?
    var onExternalFilesDropped: (([String], CGFloat, CGFloat, Bool) -> Void)?
    var onNativeDragSessionEnded: (([String], UInt) -> Void)?

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        installMouseEventMonitor()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        installMouseEventMonitor()
    }

    deinit {
        if let mon = mouseEventMonitor {
            NSEvent.removeMonitor(mon)
        }
    }

    private func installMouseEventMonitor() {
        mouseEventMonitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp]) { [weak self] ev in
            guard let self = self, ev.window === self.window else { return ev }
            switch ev.type {
            case .leftMouseDown:
                self.lastMouseDownEvent = ev
                self.lastMouseDraggedEvent = nil
            case .leftMouseDragged:
                self.lastMouseDraggedEvent = ev
            case .leftMouseUp:
                self.lastMouseDraggedEvent = nil
            default:
                break
            }
            return ev
        }
    }

    override func mouseDown(with event: NSEvent) {
        lastMouseDownEvent = event
        lastMouseDraggedEvent = nil
        super.mouseDown(with: event)
    }

    override func mouseDragged(with event: NSEvent) {
        lastMouseDraggedEvent = event
        super.mouseDragged(with: event)
    }

    func ignoreModifierKeys(for session: NSDraggingSession) -> Bool {
        return false
    }

    func draggingSession(_ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext) -> NSDragOperation {
        return context == .outsideApplication ? [.copy, .move, .link, .generic, .delete] : [.copy, .move]
    }

    func draggingSession(_ session: NSDraggingSession, endedAt screenPoint: NSPoint, operation: NSDragOperation) {
        let finishedPaths = activeDraggedPaths
        activeDraggedPaths = []
        dragOverlay?.isInternalDragActive = false
        onInternalDragClear?()

        // Balance WKWebView's internal mouse state since AppKit's modal drag loop consumes leftMouseUp
        if let win = self.window {
            let winPt = win.convertPoint(fromScreen: screenPoint)
            if let upEv = NSEvent.mouseEvent(
                with: .leftMouseUp,
                location: winPt,
                modifierFlags: NSEvent.modifierFlags,
                timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: win.windowNumber,
                context: nil,
                eventNumber: 0,
                clickCount: 1,
                pressure: 0.0
            ) {
                super.mouseUp(with: upEv)
            }
        }
        onNativeDragSessionEnded?(finishedPaths, operation.rawValue)
    }

    private func makePrimaryDragPillImage(forPath path: String, totalCount: Int) -> NSImage {
        let fileName = (path as NSString).lastPathComponent
        let font = NSFont.systemFont(ofSize: 12.5, weight: .semibold)
        let textAttrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: NSColor.white
        ]
        var displayTitle = fileName
        if displayTitle.count > 30 {
            let pre = displayTitle.prefix(16)
            let suf = displayTitle.suffix(11)
            displayTitle = "\(pre)…\(suf)"
        }
        let textSize = (displayTitle as NSString).size(withAttributes: textAttrs)

        let badgeText = totalCount > 1 ? "\(totalCount)" : ""
        let badgeFont = NSFont.monospacedDigitSystemFont(ofSize: 11.0, weight: .bold)
        let badgeAttrs: [NSAttributedString.Key: Any] = [
            .font: badgeFont,
            .foregroundColor: NSColor(calibratedRed: 0.02, green: 0.18, blue: 0.13, alpha: 1.0)
        ]
        let badgeW: CGFloat = totalCount > 1 ? max(22.0, (badgeText as NSString).size(withAttributes: badgeAttrs).width + 12.0) : 0.0

        let pillH: CGFloat = 34.0
        let pillW: CGFloat = min(280.0, 12.0 + 22.0 + 8.0 + ceil(textSize.width) + (badgeW > 0 ? 8.0 + badgeW : 0.0) + 14.0)
        let size = NSSize(width: pillW, height: pillH)

        let img = NSImage(size: size)
        img.lockFocus()

        let rect = NSRect(origin: .zero, size: size).insetBy(dx: 1.0, dy: 1.0)
        let pathBez = NSBezierPath(roundedRect: rect, xRadius: 10.0, yRadius: 10.0)
        NSColor(calibratedRed: 0.07, green: 0.10, blue: 0.16, alpha: 0.94).setFill()
        pathBez.fill()
        NSColor(calibratedWhite: 1.0, alpha: 0.22).setStroke()
        pathBez.lineWidth = 1.0
        pathBez.stroke()

        let icon = NSWorkspace.shared.icon(forFile: path)
        icon.draw(in: NSRect(x: 10.0, y: (pillH - 22.0) / 2.0, width: 22.0, height: 22.0))

        let textRect = NSRect(
            x: 38.0,
            y: (pillH - textSize.height) / 2.0,
            width: pillW - 50.0 - (badgeW > 0 ? badgeW + 8.0 : 0.0),
            height: textSize.height
        )
        (displayTitle as NSString).draw(in: textRect, withAttributes: textAttrs)

        if badgeW > 0 {
            let bRect = NSRect(x: pillW - badgeW - 10.0, y: (pillH - 20.0) / 2.0, width: badgeW, height: 20.0)
            let bBez = NSBezierPath(roundedRect: bRect, xRadius: 10.0, yRadius: 10.0)
            NSColor(calibratedRed: 0.20, green: 0.83, blue: 0.60, alpha: 1.0).setFill()
            bBez.fill()
            let bTxtSize = (badgeText as NSString).size(withAttributes: badgeAttrs)
            (badgeText as NSString).draw(
                at: NSPoint(x: bRect.midX - bTxtSize.width / 2.0, y: bRect.midY - bTxtSize.height / 2.0),
                withAttributes: badgeAttrs
            )
        }

        img.unlockFocus()
        return img
    }

    func startNativeFileDrag(paths: [String]) {
        // Only begin a drag session while the left mouse/trackpad button is physically held down
        guard (NSEvent.pressedMouseButtons & 1) != 0 else { return }
        guard let ev = lastMouseDraggedEvent ?? lastMouseDownEvent else { return }

        let fm = FileManager.default
        let validPaths = paths.filter { p in
            !p.isEmpty && !p.hasPrefix("__") && (fm.fileExists(atPath: p) || (try? fm.attributesOfItem(atPath: p)) != nil)
        }
        guard !validPaths.isEmpty else { return }

        let pt = convert(ev.locationInWindow, from: nil)
        let clearPixel = NSImage(size: NSSize(width: 1, height: 1))
        var items: [NSDraggingItem] = []
        items.reserveCapacity(validPaths.count)

        for (idx, p) in validPaths.enumerated() {
            let url = NSURL(fileURLWithPath: p)
            let dragItem = NSDraggingItem(pasteboardWriter: url)
            if idx == 0 {
                let pillImg = makePrimaryDragPillImage(forPath: p, totalCount: validPaths.count)
                let sz = pillImg.size
                dragItem.setDraggingFrame(
                    NSRect(x: pt.x - 20.0, y: pt.y - sz.height / 2.0, width: sz.width, height: sz.height),
                    contents: pillImg
                )
            } else if idx < 4 {
                let icon = NSWorkspace.shared.icon(forFile: p)
                icon.size = NSSize(width: 28, height: 28)
                let off = CGFloat(idx) * 4.0
                dragItem.setDraggingFrame(
                    NSRect(x: pt.x - 14.0 + off, y: pt.y - 14.0 - off, width: 28, height: 28),
                    contents: icon
                )
            } else {
                dragItem.setDraggingFrame(NSRect(x: pt.x, y: pt.y, width: 1, height: 1), contents: clearPixel)
            }
            items.append(dragItem)
        }

        activeDraggedPaths = validPaths
        dragOverlay?.isInternalDragActive = true
        let session = beginDraggingSession(with: items, event: ev, source: self)
        session.animatesToStartingPositionsOnCancelOrFail = true
        session.draggingFormation = .none
    }

    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        if let ov = dragOverlay { return ov.handleDragUpdate(sender) }
        return super.draggingEntered(sender)
    }

    override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation {
        if let ov = dragOverlay { return ov.handleDragUpdate(sender) }
        return super.draggingUpdated(sender)
    }

    override func draggingExited(_ sender: (any NSDraggingInfo)?) {
        onInternalDragClear?()
        super.draggingExited(sender)
    }

    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        if let ov = dragOverlay { return ov.performDragOperation(sender) }
        return super.performDragOperation(sender)
    }
}

enum WallpaperHelper {
    static var wallpaperFileURL: URL {
        let fm = FileManager.default
        let dir = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("Canopy", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("custom_wallpaper.png")
    }

    static func saveWallpaper(from sourceURL: URL) throws {
        guard let img = NSImage(contentsOf: sourceURL) else {
            throw NSError(domain: "CanopyWallpaper", code: 415, userInfo: [NSLocalizedDescriptionKey: "Could not read selected image."])
        }
        let maxEdge: CGFloat = 2560.0
        let srcW = max(1.0, img.size.width)
        let srcH = max(1.0, img.size.height)
        let scale = min(1.0, maxEdge / max(srcW, srcH))
        let pxW = max(64, Int((srcW * scale).rounded()))
        let pxH = max(64, Int((srcH * scale).rounded()))

        guard let bmp = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: pxW,
            pixelsHigh: pxH,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ) else {
            throw NSError(domain: "CanopyWallpaper", code: 500, userInfo: [NSLocalizedDescriptionKey: "Could not encode wallpaper bitmap."])
        }
        bmp.size = NSSize(width: pxW, height: pxH)

        NSGraphicsContext.saveGraphicsState()
        if let ctx = NSGraphicsContext(bitmapImageRep: bmp) {
            ctx.imageInterpolation = .high
            NSGraphicsContext.current = ctx
            img.draw(in: NSRect(x: 0, y: 0, width: CGFloat(pxW), height: CGFloat(pxH)), from: .zero, operation: .copy, fraction: 1.0)
        }
        NSGraphicsContext.restoreGraphicsState()

        guard let png = bmp.representation(using: .png, properties: [:]) else {
            throw NSError(domain: "CanopyWallpaper", code: 500, userInfo: [NSLocalizedDescriptionKey: "Failed to encode wallpaper PNG."])
        }
        try png.write(to: wallpaperFileURL, options: .atomic)
    }
}

/// Custom URL scheme `canopy-thumb://icon?path=/...&size=512` and `canopy-thumb://wallpaper`
/// Preserves exact native aspect ratio (9:16 portrait, A4 doc, 1:1 square, 16:9 wide) at true 2x Retina pixel density!
final class CanopyThumbSchemeHandler: NSObject, WKURLSchemeHandler {
    private var cancelledTasks = Set<ObjectIdentifier>()
    private let lock = NSLock()

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        let taskID = ObjectIdentifier(urlSchemeTask as AnyObject)
        guard let reqURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "CanopyThumb", code: 400))
            return
        }

        if reqURL.host == "wallpaper" {
            let wpURL = WallpaperHelper.wallpaperFileURL
            guard let data = try? Data(contentsOf: wpURL) else {
                urlSchemeTask.didFailWithError(NSError(domain: "CanopyWallpaper", code: 404))
                return
            }
            let resp = HTTPURLResponse(
                url: reqURL,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "image/png", "Cache-Control": "no-cache"]
            )!
            urlSchemeTask.didReceive(resp)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
            return
        }

        guard let comps = URLComponents(url: reqURL, resolvingAgainstBaseURL: false),
              let filePath = comps.queryItems?.first(where: { $0.name == "path" })?.value else {
            urlSchemeTask.didFailWithError(NSError(domain: "CanopyThumb", code: 400))
            return
        }
        let maxSide = max(64, min(1024, CGFloat(Double(comps.queryItems?.first(where: { $0.name == "size" })?.value ?? "256") ?? 256)))
        let fileURL = URL(fileURLWithPath: filePath)

        // Check cloud stub status BEFORE touching QLThumbnailGenerator so we never trigger cloud downloads
        let info = FSInspector.inspect(fileURL)
        if info == nil || info?.cloudState == "cloud_stub" || (info?.isDir ?? false) {
            let img = NSWorkspace.shared.icon(forFile: filePath)
            img.size = NSSize(width: maxSide, height: maxSide)
            finish(task: urlSchemeTask, taskID: taskID, image: img, maxSide: maxSide)
            return
        }

        let req = QLThumbnailGenerator.Request(
            fileAt: fileURL,
            size: CGSize(width: maxSide, height: maxSide),
            scale: 2.0,
            representationTypes: .thumbnail
        )
        QLThumbnailGenerator.shared.generateBestRepresentation(for: req) { [weak self] rep, _ in
            guard let self = self else { return }
            if let qlImg = rep?.nsImage {
                self.finish(task: urlSchemeTask, taskID: taskID, image: qlImg, maxSide: maxSide)
            } else {
                let fallback = NSWorkspace.shared.icon(forFile: filePath)
                fallback.size = NSSize(width: maxSide, height: maxSide)
                self.finish(task: urlSchemeTask, taskID: taskID, image: fallback, maxSide: maxSide)
            }
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        let taskID = ObjectIdentifier(urlSchemeTask as AnyObject)
        lock.lock()
        cancelledTasks.insert(taskID)
        lock.unlock()
    }

    private func finish(task: any WKURLSchemeTask, taskID: ObjectIdentifier, image: NSImage, maxSide: CGFloat) {
        lock.lock()
        let isCancelled = cancelledTasks.remove(taskID) != nil
        lock.unlock()
        if isCancelled { return }

        autoreleasepool {
            let srcW = max(1.0, image.size.width)
            let srcH = max(1.0, image.size.height)
            let ratio = min(maxSide / srcW, maxSide / srcH)
            let ptW = max(16.0, round(srcW * ratio))
            let ptH = max(16.0, round(srcH * ratio))
            let pxW = Int(ptW * 2.0)
            let pxH = Int(ptH * 2.0)

            guard let bmp = NSBitmapImageRep(
                bitmapDataPlanes: nil,
                pixelsWide: pxW,
                pixelsHigh: pxH,
                bitsPerSample: 8,
                samplesPerPixel: 4,
                hasAlpha: true,
                isPlanar: false,
                colorSpaceName: .deviceRGB,
                bytesPerRow: 0,
                bitsPerPixel: 0
            ) else {
                task.didFailWithError(NSError(domain: "CanopyThumb", code: 500))
                return
            }
            bmp.size = NSSize(width: ptW, height: ptH)

            NSGraphicsContext.saveGraphicsState()
            if let ctx = NSGraphicsContext(bitmapImageRep: bmp) {
                ctx.imageInterpolation = .high
                NSGraphicsContext.current = ctx
                image.draw(in: NSRect(x: 0, y: 0, width: ptW, height: ptH), from: .zero, operation: .sourceOver, fraction: 1.0)
            }
            NSGraphicsContext.restoreGraphicsState()

            guard let png = bmp.representation(using: .png, properties: [:]) else {
                task.didFailWithError(NSError(domain: "CanopyThumb", code: 500))
                return
            }

            let resp = HTTPURLResponse(
                url: task.request.url ?? URL(string: "canopy-thumb://icon")!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: [
                    "Content-Type": "image/png",
                    "Cache-Control": "public, max-age=3600",
                    "X-Width": "\(pxW)",
                    "X-Height": "\(pxH)"
                ]
            )!
            task.didReceive(resp)
            task.didReceive(png)
            task.didFinish()
        }
    }
}
