import Cocoa
import WebKit
import QuickLookUI
import QuickLookThumbnailing

/// Native macOS Spacebar Quick Look controller (`QLPreviewPanel`)
final class QuickLookController: NSObject, QLPreviewPanelDataSource, QLPreviewPanelDelegate {
    static let shared = QuickLookController()
    private var urls: [URL] = []

    func updateSelection(paths: [String], refreshIfVisible: Bool = true) {
        let fm = FileManager.default
        urls = paths.compactMap { p -> URL? in
            if p.hasPrefix("__") || !fm.fileExists(atPath: p) { return nil }
            return URL(fileURLWithPath: p)
        }
        if refreshIfVisible, QLPreviewPanel.sharedPreviewPanelExists(), let panel = QLPreviewPanel.shared(), panel.isVisible {
            panel.reloadData()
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
        }
    }

    func numberOfPreviewItems(in panel: QLPreviewPanel!) -> Int {
        return urls.count
    }

    func previewPanel(_ panel: QLPreviewPanel!, previewItemAt index: Int) -> (any QLPreviewItem)! {
        guard index >= 0 && index < urls.count else { return nil }
        return urls[index] as NSURL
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

/// WKWebView subclass supporting native macOS window dragging, Drag-OUT to Premiere Pro / Finder, and Drag-IN from Finder
final class CanopyWebView: WKWebView, NSDraggingSource {
    var lastMouseDownEvent: NSEvent?
    var onExternalFilesDropped: (([String]) -> Void)?

    override func mouseDown(with event: NSEvent) {
        lastMouseDownEvent = event
        super.mouseDown(with: event)
    }

    func draggingSession(_ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext) -> NSDragOperation {
        return context == .outsideApplication ? [.copy, .link] : [.copy, .move]
    }

    func startNativeFileDrag(paths: [String]) {
        guard let ev = lastMouseDownEvent else { return }
        let fm = FileManager.default
        var items: [NSDraggingItem] = []
        for p in paths where fm.fileExists(atPath: p) {
            let url = NSURL(fileURLWithPath: p)
            let dragItem = NSDraggingItem(pasteboardWriter: url)
            let icon = NSWorkspace.shared.icon(forFile: p)
            icon.size = NSSize(width: 32, height: 32)
            let pt = convert(ev.locationInWindow, from: nil)
            dragItem.setDraggingFrame(NSRect(x: pt.x - 16, y: pt.y - 16, width: 32, height: 32), contents: icon)
            items.append(dragItem)
        }
        if !items.isEmpty {
            beginDraggingSession(with: items, event: ev, source: self)
        }
    }

    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        if sender.draggingSource is CanopyWebView { return [] }
        if sender.draggingPasteboard.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) {
            return .copy
        }
        return super.draggingEntered(sender)
    }

    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        if sender.draggingSource is CanopyWebView { return false }
        if let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
           !urls.isEmpty {
            onExternalFilesDropped?(urls.map { $0.path })
            return true
        }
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
