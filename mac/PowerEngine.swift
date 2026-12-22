import Cocoa
import CryptoKit
import UniformTypeIdentifiers
import AVFoundation
import PDFKit
import ImageIO
import DiskArbitration
import IOKit

// ============================================================================
// MARK: - 1. ARCHIVES AS FOLDERS (VIRTUAL BROWSING & ON-DEMAND EXTRACTION)
// ============================================================================

struct ArchivePlace: Sendable, Equatable {
    let archivePath: String
    let innerPath: String   // "" at archive root, else "subfolder/file.txt" (no leading/trailing slash)
}

enum PowerArchiveEngine {
    static let singleExtArchives: Set<String> = [
        "zip", "tar", "tgz", "tbz", "tbz2", "txz", "7z", "rar", "iso", "cpio", "xar", "cbz", "jar"
    ]

    struct RawArchiveItem {
        let path: String       // normalized inner relative path, no trailing slash
        let isDir: Bool
        let size: Int64
        let mtime: Double
    }

    private struct ManifestCacheEntry {
        let mtime: Double
        let fileSize: Int64
        let items: [RawArchiveItem]
        var lastAccess: CFAbsoluteTime
    }

    private static let cacheLock = NSLock()
    private static var manifestCache: [String: ManifestCacheEntry] = [:]

    static func isBrowsableArchive(_ path: String) -> Bool {
        let lower = (path as NSString).lastPathComponent.lowercased()
        if lower.hasSuffix(".tar.gz") || lower.hasSuffix(".tar.bz2") || lower.hasSuffix(".tar.xz") || lower.hasSuffix(".tar.zst") {
            return true
        }
        let ext = (lower as NSString).pathExtension
        return singleExtArchives.contains(ext)
    }

    /// Walks upward from `rawPath` to check whether `rawPath` is an archive file itself or a virtual path inside one
    /// (e.g. `/Users/demo/Assets.zip` or `/Users/demo/Assets.zip/plates/hero.png`).
    static func locate(_ rawPath: String) -> ArchivePlace? {
        if rawPath.isEmpty || rawPath == "/" || rawPath.hasPrefix("__") { return nil }
        let fm = FileManager.default
        let clean = rawPath.count > 1 && rawPath.hasSuffix("/") ? String(rawPath.dropLast()) : rawPath
        var cur = clean
        var tailParts: [String] = []

        while !cur.isEmpty && cur != "/" {
            var isDir: ObjCBool = false
            if fm.fileExists(atPath: cur, isDirectory: &isDir) {
                if !isDir.boolValue && isBrowsableArchive(cur) {
                    let inner = tailParts.reversed().joined(separator: "/")
                    return ArchivePlace(archivePath: cur, innerPath: inner)
                }
                if isDir.boolValue {
                    return nil
                }
            }
            let last = (cur as NSString).lastPathComponent
            if !last.isEmpty { tailParts.append(last) }
            cur = (cur as NSString).deletingLastPathComponent
        }
        return nil
    }

    static func parseManifest(archivePath: String) throws -> [RawArchiveItem] {
        let fm = FileManager.default
        let attrs = try fm.attributesOfItem(atPath: archivePath)
        let mtime = (attrs[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
        let fsize = (attrs[.size] as? NSNumber)?.int64Value ?? 0

        cacheLock.lock()
        if var hit = manifestCache[archivePath], hit.mtime == mtime && hit.fileSize == fsize {
            hit.lastAccess = CFAbsoluteTimeGetCurrent()
            manifestCache[archivePath] = hit
            cacheLock.unlock()
            return hit.items
        }
        cacheLock.unlock()

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/bsdtar")
        proc.arguments = ["-tvf", archivePath]
        var env = ProcessInfo.processInfo.environment
        env["LC_ALL"] = "C"
        proc.environment = env

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        try proc.run()
        let outData = outPipe.fileHandleForReading.readDataToEndOfFile()
        let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()

        if proc.terminationStatus != 0 && outData.isEmpty {
            let errMsg = String(data: errData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "Could not read archive header."
            throw NSError(domain: "CanopyArchive", code: Int(proc.terminationStatus), userInfo: [NSLocalizedDescriptionKey: errMsg])
        }

        let text = String(data: outData, encoding: .utf8) ?? String(decoding: outData, as: UTF8.self)
        var parsed: [RawArchiveItem] = []
        parsed.reserveCapacity(256)

        for rawLine in text.split(omittingEmptySubsequences: true, whereSeparator: \.isNewline) {
            let line = String(rawLine)
            // Expected LC_ALL=C bsdtar -tvf columns:
            // mode(0) links(1) uid(2) gid(3) size(4) month(5) day(6) timeOrYear(7) path(remainder)
            var idx = line.startIndex
            let end = line.endIndex
            var tokens: [Substring] = []
            tokens.reserveCapacity(8)

            while idx < end && tokens.count < 8 {
                while idx < end && (line[idx] == " " || line[idx] == "\t") {
                    idx = line.index(after: idx)
                }
                let start = idx
                while idx < end && line[idx] != " " && line[idx] != "\t" {
                    idx = line.index(after: idx)
                }
                if start < idx {
                    tokens.append(line[start..<idx])
                }
            }
            guard tokens.count == 8 else { continue }
            if idx < end && (line[idx] == " " || line[idx] == "\t") {
                idx = line.index(after: idx)
            }
            var rel = String(line[idx..<end])
            let mode = tokens[0]
            if mode.first == "l", let arrowRange = rel.range(of: " -> ", options: .backwards) {
                rel = String(rel[..<arrowRange.lowerBound])
            }
            while rel.hasPrefix("./") { rel.removeFirst(2) }
            while rel.hasPrefix("/") { rel.removeFirst() }
            let hadTrailingSlash = rel.hasSuffix("/")
            while rel.hasSuffix("/") { rel.removeLast() }
            if rel.isEmpty || rel == "." { continue }
            if rel == "__MACOSX" || rel.hasPrefix("__MACOSX/") { continue }

            let isDir = mode.first == "d" || hadTrailingSlash
            let size = Int64(tokens[4]) ?? 0
            parsed.append(RawArchiveItem(path: rel, isDir: isDir, size: isDir ? 0 : size, mtime: mtime))
        }

        cacheLock.lock()
        if manifestCache.count >= 12 {
            if let oldestKey = manifestCache.min(by: { $0.value.lastAccess < $1.value.lastAccess })?.key {
                manifestCache.removeValue(forKey: oldestKey)
            }
        }
        manifestCache[archivePath] = ManifestCacheEntry(mtime: mtime, fileSize: fsize, items: parsed, lastAccess: CFAbsoluteTimeGetCurrent())
        cacheLock.unlock()

        return parsed
    }

    static func listArchiveDirectory(place: ArchivePlace, showHidden: Bool) -> [String: Any] {
        let displayName = place.innerPath.isEmpty
            ? (place.archivePath as NSString).lastPathComponent
            : (place.innerPath as NSString).lastPathComponent
        let virtualDirPath = place.innerPath.isEmpty
            ? place.archivePath
            : place.archivePath + "/" + place.innerPath

        do {
            let items = try parseManifest(archivePath: place.archivePath)
            let prefix = place.innerPath.isEmpty ? "" : (place.innerPath + "/")

            struct ChildAgg {
                var name: String
                var relPath: String
                var isDir: Bool
                var size: Int64
                var childCount: Int
                var mtime: Double
            }

            var children: [String: ChildAgg] = [:]
            for item in items {
                let sub: String
                if prefix.isEmpty {
                    sub = item.path
                } else {
                    guard item.path.hasPrefix(prefix) else { continue }
                    sub = String(item.path.dropFirst(prefix.count))
                }
                if sub.isEmpty { continue }

                if let slashIdx = sub.firstIndex(of: "/") {
                    let folderName = String(sub[..<slashIdx])
                    if !showHidden && (folderName.hasPrefix(".") || folderName == "__MACOSX") { continue }
                    let folderRel = prefix + folderName
                    var agg = children[folderName] ?? ChildAgg(name: folderName, relPath: folderRel, isDir: true, size: 0, childCount: 0, mtime: item.mtime)
                    agg.isDir = true
                    agg.size += item.size
                    agg.childCount += 1
                    children[folderName] = agg
                } else {
                    if !showHidden && (sub.hasPrefix(".") || sub == ".DS_Store") { continue }
                    if var existing = children[sub] {
                        if item.isDir { existing.isDir = true }
                        else { existing.size = max(existing.size, item.size) }
                        children[sub] = existing
                    } else {
                        children[sub] = ChildAgg(name: sub, relPath: prefix + sub, isDir: item.isDir, size: item.size, childCount: item.isDir ? 0 : -1, mtime: item.mtime)
                    }
                }
            }

            let sorted = children.values.sorted {
                if $0.isDir != $1.isDir { return $0.isDir && !$1.isDir }
                return $0.name.localizedStandardCompare($1.name) == .orderedAscending
            }

            let archiveLabel = (place.archivePath as NSString).lastPathComponent
            let entries: [[String: Any]] = sorted.map { c in
                let fullVirtualPath = place.archivePath + "/" + c.relPath
                let ext = c.isDir ? "" : (c.name as NSString).pathExtension.lowercased()
                let kind = FSInspector.classifyKind(isDir: c.isDir, isPackage: false, ext: ext)
                return [
                    "name": c.name,
                    "path": fullVirtualPath,
                    "parentPath": virtualDirPath,
                    "isDir": c.isDir,
                    "isPackage": false,
                    "isSymlink": false,
                    "size": c.size,
                    "allocatedSize": c.size,
                    "mtime": c.mtime,
                    "ctime": c.mtime,
                    "atime": c.mtime,
                    "ext": ext,
                    "kind": kind,
                    "kindLabel": c.isDir ? "Archive Folder" : (ext.isEmpty ? "Archived File" : "\(ext.uppercased()) (in Archive)"),
                    "tags": [String](),
                    "cloudState": "local",
                    "childCount": c.childCount,
                    "calcSize": c.isDir ? c.size : -1,
                    "isOffline": false,
                    "isArchiveEntry": true,
                    "archivePath": place.archivePath,
                    "archiveInner": c.relPath
                ]
            }

            return [
                "path": virtualDirPath,
                "name": displayName,
                "isVirtual": false,
                "isOffline": false,
                "isArchiveView": true,
                "archivePath": place.archivePath,
                "archiveInner": place.innerPath,
                "volumeName": archiveLabel,
                "entries": entries
            ]
        } catch {
            return [
                "path": virtualDirPath,
                "name": displayName,
                "isVirtual": false,
                "isOffline": false,
                "isArchiveView": true,
                "archivePath": place.archivePath,
                "archiveInner": place.innerPath,
                "error": error.localizedDescription,
                "entries": []
            ]
        }
    }

    /// Materializes any virtual archive inner paths (e.g. `/path/a.zip/docs/spec.pdf`) into a fast ephemeral local folder
    /// so Quick Look (`Space`), Open, Drag-Out, and Copy out of an archive work seamlessly without extracting the rest of the archive!
    static func materializePathsIfNeeded(_ paths: [String]) -> [String] {
        let fm = FileManager.default
        var resolved: [String] = []
        resolved.reserveCapacity(paths.count)

        for p in paths {
            guard let place = locate(p), !place.innerPath.isEmpty else {
                resolved.append(p)
                continue
            }
            let hashInput = Data(place.archivePath.utf8)
            let digest = SHA256.hash(data: hashInput).prefix(8).map { String(format: "%02x", $0) }.joined()
            let stageRoot = URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
                .appendingPathComponent("canopy-arc-cache", isDirectory: true)
                .appendingPathComponent(digest, isDirectory: true)
            let targetURL = stageRoot.appendingPathComponent(place.innerPath)

            let arcMtime = ((try? fm.attributesOfItem(atPath: place.archivePath)[.modificationDate]) as? Date)?.timeIntervalSince1970 ?? 0
            if fm.fileExists(atPath: targetURL.path),
               let cachedMtime = ((try? fm.attributesOfItem(atPath: targetURL.path)[.modificationDate]) as? Date)?.timeIntervalSince1970,
               cachedMtime >= arcMtime {
                resolved.append(targetURL.path)
                continue
            }

            try? fm.createDirectory(at: stageRoot, withIntermediateDirectories: true)
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/bsdtar")
            proc.arguments = ["-xf", place.archivePath, "-C", stageRoot.path, "--", place.innerPath]
            proc.standardOutput = FileHandle.nullDevice
            proc.standardError = FileHandle.nullDevice
            if (try? proc.run()) != nil {
                proc.waitUntilExit()
            }
            if fm.fileExists(atPath: targetURL.path) {
                try? fm.setAttributes([.modificationDate: Date()], ofItemAtPath: targetURL.path)
                resolved.append(targetURL.path)
            } else {
                // Retry with trailing wildcard for virtual directories inside tar/zip
                let procDir = Process()
                procDir.executableURL = URL(fileURLWithPath: "/usr/bin/bsdtar")
                procDir.arguments = ["-xf", place.archivePath, "-C", stageRoot.path, "--include", "\(place.innerPath)/*"]
                procDir.standardOutput = FileHandle.nullDevice
                procDir.standardError = FileHandle.nullDevice
                if (try? procDir.run()) != nil {
                    procDir.waitUntilExit()
                }
                if fm.fileExists(atPath: targetURL.path) {
                    resolved.append(targetURL.path)
                }
            }
        }
        return resolved
    }
}

// ============================================================================
// MARK: - 2. TRUE MULTI-STEP UNDO / REDO ENGINE + 1-CLICK FLATTEN FOLDER
// ============================================================================

final class PowerUndoManager {
    static let shared = PowerUndoManager()

    enum Step {
        case movePairs([(from: String, to: String)])           // forward ran `from -> to`; undo runs `to -> from`
        case createdPaths([String], trashedHold: [String])     // forward created `paths`; undo trashes them and stores trash paths for redo
        case trashedPairs([(original: String, inTrash: String)]) // forward trashed `original -> inTrash`; undo moves `inTrash -> original`
        case removedEmptyDirs([String])                        // forward removed empty dirs (deepest first); undo recreates them
    }

    struct Transaction {
        let label: String
        var steps: [Step]
        let affectedDirs: Set<String>
    }

    private let lock = NSLock()
    private var undoStack: [Transaction] = []
    private var redoStack: [Transaction] = []
    private let maxDepth = 64

    func statusDict() -> [String: Any] {
        lock.lock()
        defer { lock.unlock() }
        return [
            "canUndo": !undoStack.isEmpty,
            "undoLabel": undoStack.last?.label ?? "",
            "undoCount": undoStack.count,
            "canRedo": !redoStack.isEmpty,
            "redoLabel": redoStack.last?.label ?? "",
            "redoCount": redoStack.count
        ]
    }

    func push(_ tx: Transaction) {
        lock.lock()
        undoStack.append(tx)
        if undoStack.count > maxDepth {
            undoStack.removeFirst(undoStack.count - maxDepth)
        }
        redoStack.removeAll()
        lock.unlock()
    }

    func recordMove(label: String, pairs: [(from: String, to: String)]) {
        let valid = pairs.filter { !$0.from.isEmpty && !$0.to.isEmpty && $0.from != $0.to }
        guard !valid.isEmpty else { return }
        var dirs: Set<String> = []
        for p in valid {
            dirs.insert((p.from as NSString).deletingLastPathComponent)
            dirs.insert((p.to as NSString).deletingLastPathComponent)
        }
        push(Transaction(label: label, steps: [.movePairs(valid)], affectedDirs: dirs))
    }

    func recordCreated(label: String, paths: [String]) {
        let clean = paths.filter { !$0.isEmpty }
        guard !clean.isEmpty else { return }
        let dirs = Set(clean.map { ($0 as NSString).deletingLastPathComponent })
        push(Transaction(label: label, steps: [.createdPaths(clean, trashedHold: [])], affectedDirs: dirs))
    }

    func recordTrashed(label: String, pairs: [(original: String, inTrash: String)]) {
        let valid = pairs.filter { !$0.original.isEmpty && !$0.inTrash.isEmpty }
        guard !valid.isEmpty else { return }
        let dirs = Set(valid.map { ($0.original as NSString).deletingLastPathComponent })
        push(Transaction(label: label, steps: [.trashedPairs(valid)], affectedDirs: dirs))
    }

    func performUndo(indexDB: IndexDB) -> [String: Any] {
        lock.lock()
        guard var tx = undoStack.popLast() else {
            lock.unlock()
            return ["ok": false, "empty": true, "message": "Nothing to undo", "status": ["canUndo": false, "canRedo": !redoStack.isEmpty]]
        }
        lock.unlock()

        let fm = FileManager.default
        var affected = tx.affectedDirs
        var updatedSteps = tx.steps

        // Undo steps in reverse order
        for i in stride(from: updatedSteps.count - 1, through: 0, by: -1) {
            switch updatedSteps[i] {
            case .removedEmptyDirs(let dirs):
                // Recreate directories shallowest-first
                for d in dirs.sorted(by: { $0.count < $1.count }) {
                    try? fm.createDirectory(atPath: d, withIntermediateDirectories: true)
                    affected.insert((d as NSString).deletingLastPathComponent)
                }

            case .movePairs(let pairs):
                for p in pairs.reversed() {
                    guard fm.fileExists(atPath: p.to) else { continue }
                    let parent = (p.from as NSString).deletingLastPathComponent
                    try? fm.createDirectory(atPath: parent, withIntermediateDirectories: true)
                    let dstURL = fm.fileExists(atPath: p.from)
                        ? FileOps.uniqueDestinationURL(in: URL(fileURLWithPath: parent), preferredName: (p.from as NSString).lastPathComponent)
                        : URL(fileURLWithPath: p.from)
                    if (try? fm.moveItem(atPath: p.to, toPath: dstURL.path)) != nil {
                        indexDB.removePaths([p.to])
                        if let info = FSInspector.inspect(dstURL) {
                            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dstURL.path), sync: pairs.count <= 20)
                        }
                        affected.insert(parent)
                        affected.insert((p.to as NSString).deletingLastPathComponent)
                    }
                }

            case .createdPaths(let paths, _):
                var trashedHold: [String] = []
                for p in paths {
                    guard fm.fileExists(atPath: p) else {
                        trashedHold.append("")
                        continue
                    }
                    var outTrash: NSURL?
                    if (try? fm.trashItem(at: URL(fileURLWithPath: p), resultingItemURL: &outTrash)) != nil,
                       let tURL = outTrash as URL? {
                        trashedHold.append(tURL.path)
                        indexDB.removePaths([p])
                    } else if (try? fm.removeItem(atPath: p)) != nil {
                        trashedHold.append("")
                        indexDB.removePaths([p])
                    } else {
                        trashedHold.append("")
                    }
                    affected.insert((p as NSString).deletingLastPathComponent)
                }
                updatedSteps[i] = .createdPaths(paths, trashedHold: trashedHold)

            case .trashedPairs(let pairs):
                for p in pairs.reversed() {
                    guard fm.fileExists(atPath: p.inTrash) else { continue }
                    let parent = (p.original as NSString).deletingLastPathComponent
                    try? fm.createDirectory(atPath: parent, withIntermediateDirectories: true)
                    let dstURL = fm.fileExists(atPath: p.original)
                        ? FileOps.uniqueDestinationURL(in: URL(fileURLWithPath: parent), preferredName: (p.original as NSString).lastPathComponent)
                        : URL(fileURLWithPath: p.original)
                    if (try? fm.moveItem(atPath: p.inTrash, toPath: dstURL.path)) != nil {
                        if let info = FSInspector.inspect(dstURL) {
                            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dstURL.path), sync: pairs.count <= 20)
                        }
                        affected.insert(parent)
                    }
                }
            }
        }

        tx.steps = updatedSteps
        lock.lock()
        redoStack.append(tx)
        lock.unlock()

        return [
            "ok": true,
            "label": tx.label,
            "affectedDirs": Array(affected),
            "status": statusDict()
        ]
    }

    func performRedo(indexDB: IndexDB) -> [String: Any] {
        lock.lock()
        guard var tx = redoStack.popLast() else {
            lock.unlock()
            return ["ok": false, "empty": true, "message": "Nothing to redo", "status": statusDict()]
        }
        lock.unlock()

        let fm = FileManager.default
        var affected = tx.affectedDirs
        var updatedSteps = tx.steps

        for i in 0..<updatedSteps.count {
            switch updatedSteps[i] {
            case .movePairs(let pairs):
                for p in pairs {
                    guard fm.fileExists(atPath: p.from) else { continue }
                    let parent = (p.to as NSString).deletingLastPathComponent
                    try? fm.createDirectory(atPath: parent, withIntermediateDirectories: true)
                    let dstURL = fm.fileExists(atPath: p.to)
                        ? FileOps.uniqueDestinationURL(in: URL(fileURLWithPath: parent), preferredName: (p.to as NSString).lastPathComponent)
                        : URL(fileURLWithPath: p.to)
                    if (try? fm.moveItem(atPath: p.from, toPath: dstURL.path)) != nil {
                        indexDB.removePaths([p.from])
                        if let info = FSInspector.inspect(dstURL) {
                            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dstURL.path), sync: pairs.count <= 20)
                        }
                        affected.insert(parent)
                        affected.insert((p.from as NSString).deletingLastPathComponent)
                    }
                }

            case .createdPaths(let paths, let trashedHold):
                for (idx, origPath) in paths.enumerated() {
                    let tPath = idx < trashedHold.count ? trashedHold[idx] : ""
                    if !tPath.isEmpty && fm.fileExists(atPath: tPath) {
                        let parent = (origPath as NSString).deletingLastPathComponent
                        try? fm.createDirectory(atPath: parent, withIntermediateDirectories: true)
                        if (try? fm.moveItem(atPath: tPath, toPath: origPath)) != nil {
                            if let info = FSInspector.inspect(URL(fileURLWithPath: origPath)) {
                                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: origPath), sync: paths.count <= 20)
                            }
                            affected.insert(parent)
                        }
                    }
                }

            case .trashedPairs(let pairs):
                var newPairs: [(original: String, inTrash: String)] = []
                for p in pairs {
                    if fm.fileExists(atPath: p.original) {
                        var outTrash: NSURL?
                        if (try? fm.trashItem(at: URL(fileURLWithPath: p.original), resultingItemURL: &outTrash)) != nil,
                           let tURL = outTrash as URL? {
                            newPairs.append((original: p.original, inTrash: tURL.path))
                            indexDB.removePaths([p.original])
                            affected.insert((p.original as NSString).deletingLastPathComponent)
                        }
                    }
                }
                if !newPairs.isEmpty {
                    updatedSteps[i] = .trashedPairs(newPairs)
                }

            case .removedEmptyDirs(let dirs):
                for d in dirs.sorted(by: { $0.count > $1.count }) {
                    let contents = (try? fm.contentsOfDirectory(atPath: d))?.filter { $0 != ".DS_Store" } ?? []
                    if contents.isEmpty {
                        try? fm.removeItem(atPath: d)
                        indexDB.removePaths([d])
                    }
                }
            }
        }

        tx.steps = updatedSteps
        lock.lock()
        undoStack.append(tx)
        lock.unlock()

        return [
            "ok": true,
            "label": tx.label,
            "affectedDirs": Array(affected),
            "status": statusDict()
        ]
    }

    /// Flattens a folder: pulls all files inside nested subdirectories up into `folderPath`, removes empty subdirectories,
    /// and pushes an exact 2-step reversible transaction so `⌘Z` restores the nested subfolder hierarchy 1:1!
    static func flattenFolder(path: String, indexDB: IndexDB) throws -> [String: Any] {
        let fm = FileManager.default
        let rootURL = URL(fileURLWithPath: path, isDirectory: true)
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: rootURL.path, isDirectory: &isDir), isDir.boolValue else {
            throw NSError(domain: "CanopyFlatten", code: 404, userInfo: [NSLocalizedDescriptionKey: "Target folder does not exist."])
        }

        var filesToLift: [URL] = []
        var subdirs: [String] = []

        if let en = fm.enumerator(
            at: rootURL,
            includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey],
            options: [.skipsHiddenFiles, .skipsPackageDescendants]
        ) {
            for case let u as URL in en {
                if u.deletingLastPathComponent().standardizedFileURL == rootURL.standardizedFileURL {
                    let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey])
                    if (rv?.isDirectory ?? false) && !(rv?.isPackage ?? false) {
                        subdirs.append(u.path)
                    }
                    continue
                }
                let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey])
                let itemIsDir = (rv?.isDirectory ?? false) && !(rv?.isPackage ?? false)
                if itemIsDir {
                    subdirs.append(u.path)
                } else {
                    filesToLift.append(u)
                }
            }
        }

        guard !filesToLift.isEmpty else {
            return ["ok": true, "movedCount": 0, "removedDirs": 0, "status": shared.statusDict()]
        }

        var movePairs: [(from: String, to: String)] = []
        let volUUID = FSInspector.volumeUUID(for: rootURL.path)

        for src in filesToLift {
            let dst = FileOps.uniqueDestinationURL(in: rootURL, preferredName: src.lastPathComponent)
            try fm.moveItem(at: src, to: dst)
            movePairs.append((from: src.path, to: dst.path))
            indexDB.removePaths([src.path])
            if let info = FSInspector.inspect(dst) {
                indexDB.upsertEntries([info], volumeUUID: volUUID, sync: filesToLift.count <= 25)
            }
        }

        // Remove empty subdirectories deepest-first
        var removedDirs: [String] = []
        for d in subdirs.sorted(by: { $0.count > $1.count }) {
            let rem = (try? fm.contentsOfDirectory(atPath: d))?.filter { $0 != ".DS_Store" } ?? ["nonempty"]
            if rem.isEmpty {
                try? fm.removeItem(atPath: d + "/.DS_Store")
                if (try? fm.removeItem(atPath: d)) != nil {
                    removedDirs.append(d)
                    indexDB.removePaths([d])
                }
            }
        }

        var affected: Set<String> = [rootURL.path]
        for p in movePairs { affected.insert((p.from as NSString).deletingLastPathComponent) }

        shared.push(Transaction(
            label: "Flatten '\(rootURL.lastPathComponent)' (\(movePairs.count) files)",
            steps: [.movePairs(movePairs), .removedEmptyDirs(removedDirs)],
            affectedDirs: affected
        ))

        return [
            "ok": true,
            "movedCount": movePairs.count,
            "removedDirs": removedDirs.count,
            "status": shared.statusDict()
        ]
    }
}

// ============================================================================
// MARK: - 3. "WHAT'S USING THIS?" FILE & DRIVE UNLOCKER (lsof)
// ============================================================================

enum PowerLockersEngine {
    private static func appIconDataURL(for app: NSRunningApplication?, fallbackPath: String?) -> String {
        let icon: NSImage
        if let appIcon = app?.icon {
            icon = appIcon
        } else if let fp = fallbackPath, FileManager.default.fileExists(atPath: fp) {
            icon = NSWorkspace.shared.icon(forFile: fp)
        } else {
            icon = NSWorkspace.shared.icon(for: .application)
        }
        let targetSize = NSSize(width: 32, height: 32)
        let img = NSImage(size: targetSize)
        img.lockFocus()
        icon.draw(in: NSRect(origin: .zero, size: targetSize), from: .zero, operation: .sourceOver, fraction: 1.0)
        img.unlockFocus()
        guard let tiff = img.tiffRepresentation,
              let bmp = NSBitmapImageRep(data: tiff),
              let png = bmp.representation(using: .png, properties: [:]) else { return "" }
        return "data:image/png;base64," + png.base64EncodedString()
    }

    static func inspectLockers(path: String) -> [String: Any] {
        let fm = FileManager.default
        guard !path.isEmpty, fm.fileExists(atPath: path) else {
            return ["ok": false, "error": "Target path does not exist."]
        }

        var isDir: ObjCBool = false
        _ = fm.fileExists(atPath: path, isDirectory: &isDir)
        let isVolumeRoot = path.hasPrefix("/Volumes/") && (path as NSString).pathComponents.count == 3

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
        if isVolumeRoot {
            proc.arguments = ["-F", "pcn", "-w", "--", path]
        } else if isDir.boolValue {
            proc.arguments = ["-F", "pcn", "-w", "+d", path]
        } else {
            proc.arguments = ["-F", "pcn", "-w", "--", path]
        }

        let outPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = FileHandle.nullDevice

        guard (try? proc.run()) != nil else {
            return ["ok": true, "path": path, "holders": [[String: Any]]()]
        }

        // Watchdog timeout (2.5s) so unresponsive network shares can never hang
        let sema = DispatchSemaphore(value: 0)
        var rawData = Data()
        DispatchQueue.global(qos: .userInitiated).async {
            rawData = outPipe.fileHandleForReading.readDataToEndOfFile()
            proc.waitUntilExit()
            sema.signal()
        }
        if sema.wait(timeout: .now() + 2.5) == .timedOut {
            proc.terminate()
        }

        let myPID = ProcessInfo.processInfo.processIdentifier
        let text = String(data: rawData, encoding: .utf8) ?? ""

        struct HolderBuilder {
            let pid: Int32
            var command: String
            var files: Set<String>
        }

        var byPID: [Int32: HolderBuilder] = [:]
        var curPID: Int32 = -1
        var curCmd = ""

        for rawLine in text.split(whereSeparator: \.isNewline) {
            guard let tag = rawLine.first else { continue }
            let val = String(rawLine.dropFirst())
            switch tag {
            case "p":
                curPID = Int32(val) ?? -1
                if curPID > 0 && curPID != myPID && byPID[curPID] == nil {
                    byPID[curPID] = HolderBuilder(pid: curPID, command: curCmd, files: [])
                }
            case "c":
                curCmd = val
                if curPID > 0 && curPID != myPID {
                    byPID[curPID]?.command = val
                }
            case "n":
                if curPID > 0 && curPID != myPID && val.hasPrefix("/") {
                    if byPID[curPID]?.files.count ?? 0 < 5 {
                        byPID[curPID]?.files.insert(val)
                    }
                }
            default:
                break
            }
        }

        var holders: [[String: Any]] = []
        for h in byPID.values.sorted(by: { $0.command.localizedCaseInsensitiveCompare($1.command) == .orderedAscending }) {
            let runApp = NSRunningApplication(processIdentifier: h.pid)
            let displayName = runApp?.localizedName ?? (h.command.isEmpty ? "Process \(h.pid)" : h.command)
            let isGUI = runApp?.activationPolicy == .regular
            let bundlePath = runApp?.bundleURL?.path ?? ""
            let isSystemProtected = ["kernel_task", "launchd", "WindowServer", "Finder", "mds", "mds_stores"].contains(displayName)
            holders.append([
                "pid": Int(h.pid),
                "name": displayName,
                "command": h.command,
                "bundleId": runApp?.bundleIdentifier ?? "",
                "appPath": bundlePath,
                "isGUI": isGUI,
                "canQuit": !isSystemProtected,
                "icon": appIconDataURL(for: runApp, fallbackPath: bundlePath),
                "openFiles": Array(h.files).sorted()
            ])
        }

        return [
            "ok": true,
            "path": path,
            "name": (path as NSString).lastPathComponent,
            "isVolume": isVolumeRoot,
            "holders": holders
        ]
    }

    static func releaseHolder(pid: Int32, force: Bool) -> [String: Any] {
        guard pid > 1 && pid != ProcessInfo.processInfo.processIdentifier else {
            return ["ok": false, "error": "Protected process cannot be terminated."]
        }
        if let app = NSRunningApplication(processIdentifier: pid) {
            let ok = force ? app.forceTerminate() : app.terminate()
            if ok { return ["ok": true, "pid": Int(pid)] }
        }
        let sig: Int32 = force ? SIGKILL : SIGTERM
        if Darwin.kill(pid, sig) == 0 {
            return ["ok": true, "pid": Int(pid)]
        }
        return ["ok": false, "error": "Could not stop PID \(pid) (Operation not permitted)."]
    }
}

// ============================================================================
// MARK: - 4. STREAMING SINGLE-PASS CHECKSUM ENGINE (CRC32 + MD5 + SHA-256 + SHA-512)
// ============================================================================

enum PowerHashEngine {
    private static let crcTable: [UInt32] = (0..<256).map { i -> UInt32 in
        var c = UInt32(i)
        for _ in 0..<8 {
            c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1)
        }
        return c
    }

    private static let jobLock = NSLock()
    private static var cancelledJobs: Set<String> = []

    static func cancelJob(_ jobId: String) {
        jobLock.lock()
        cancelledJobs.insert(jobId)
        jobLock.unlock()
    }

    private static func isCancelled(_ jobId: String) -> Bool {
        jobLock.lock()
        let c = cancelledJobs.contains(jobId)
        jobLock.unlock()
        return c
    }

    static func computeFileHashes(
        jobId: String,
        path: String,
        onProgress: @escaping ([String: Any]) -> Void
    ) -> [String: Any] {
        jobLock.lock()
        cancelledJobs.remove(jobId)
        jobLock.unlock()
        defer {
            jobLock.lock()
            cancelledJobs.remove(jobId)
            jobLock.unlock()
        }

        let fm = FileManager.default
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: path, isDirectory: &isDir), !isDir.boolValue else {
            return ["ok": false, "jobId": jobId, "error": "Select a local file to compute checksums."]
        }
        let totalBytes = ((try? fm.attributesOfItem(atPath: path)[.size]) as? NSNumber)?.int64Value ?? 0
        guard let fh = try? FileHandle(forReadingFrom: URL(fileURLWithPath: path)) else {
            return ["ok": false, "jobId": jobId, "error": "Cannot open file for reading."]
        }
        defer { try? fh.close() }

        var crc: UInt32 = 0xFFFFFFFF
        var md5 = Insecure.MD5()
        var sha256 = SHA256()
        var sha512 = SHA512()

        let chunkSize = 1024 * 1024
        var readSoFar: Int64 = 0
        var lastEmit = CFAbsoluteTimeGetCurrent()
        let startTs = lastEmit

        while true {
            if isCancelled(jobId) {
                return ["ok": false, "jobId": jobId, "cancelled": true]
            }
            let chunk: Data
            do {
                chunk = try fh.read(upToCount: chunkSize) ?? Data()
            } catch {
                return ["ok": false, "jobId": jobId, "error": error.localizedDescription]
            }
            if chunk.isEmpty { break }

            chunk.withUnsafeBytes { rawBuf in
                if let ptr = rawBuf.bindMemory(to: UInt8.self).baseAddress {
                    var localCRC = crc
                    let cnt = rawBuf.count
                    for idx in 0..<cnt {
                        let tableIdx = Int((localCRC ^ UInt32(ptr[idx])) & 0xFF)
                        localCRC = crcTable[tableIdx] ^ (localCRC >> 8)
                    }
                    crc = localCRC
                }
            }
            md5.update(data: chunk)
            sha256.update(data: chunk)
            sha512.update(data: chunk)

            readSoFar += Int64(chunk.count)
            let now = CFAbsoluteTimeGetCurrent()
            if totalBytes > 16 * 1024 * 1024 && (now - lastEmit) >= 0.08 {
                lastEmit = now
                let pct = Int(min(99, round(Double(readSoFar) / Double(max(1, totalBytes)) * 100.0)))
                onProgress(["jobId": jobId, "path": path, "percent": pct, "processedBytes": readSoFar, "totalBytes": totalBytes])
            }
        }

        let finalCRC = String(format: "%08x", crc ^ 0xFFFFFFFF)
        let finalMD5 = md5.finalize().map { String(format: "%02x", $0) }.joined()
        let finalSHA256 = sha256.finalize().map { String(format: "%02x", $0) }.joined()
        let finalSHA512 = sha512.finalize().map { String(format: "%02x", $0) }.joined()
        let elapsedMs = Int(round((CFAbsoluteTimeGetCurrent() - startTs) * 1000.0))

        return [
            "ok": true,
            "jobId": jobId,
            "path": path,
            "size": totalBytes,
            "elapsedMs": elapsedMs,
            "crc32": finalCRC,
            "md5": finalMD5,
            "sha256": finalSHA256,
            "sha512": finalSHA512
        ]
    }

    static func quickSHA256(_ path: String) -> String? {
        guard let fh = try? FileHandle(forReadingFrom: URL(fileURLWithPath: path)) else { return nil }
        defer { try? fh.close() }
        var hasher = SHA256()
        while let chunk = try? fh.read(upToCount: 1024 * 1024), !chunk.isEmpty {
            hasher.update(data: chunk)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }
}

// ============================================================================
// MARK: - 5. OFF-THREAD GIT REPO STATUS BAR & PATH-BAR QUICK COMMANDS
// ============================================================================

enum PowerGitEngine {
    private static let cacheLock = NSLock()
    private static let gitQueue = DispatchQueue(label: "app.canopy.browser.git", qos: .utility)
    private static var inFlightRoots: Set<String> = []
    private static var repoCache: [String: (ts: CFAbsoluteTime, branch: String, ahead: Int, behind: Int, modified: Int, staged: Int, untracked: Int, statusByPath: [String: String])] = [:]

    /// Fast `stat`-only upward walk: returns `nil` in <0.02ms for non-Git folders without spawning any subprocess!
    static func findGitRoot(for dirPath: String) -> String? {
        if dirPath.isEmpty || dirPath.hasPrefix("__") || FSInspector.isCloudPath(dirPath) { return nil }
        let fm = FileManager.default
        var cur = (dirPath as NSString).standardizingPath
        while !cur.isEmpty && cur != "/" {
            if fm.fileExists(atPath: cur + "/.git") {
                return cur
            }
            cur = (cur as NSString).deletingLastPathComponent
        }
        return nil
    }

    static func gitStatus(forDirectory dirPath: String, force: Bool = false) -> [String: Any] {
        guard let repoRoot = findGitRoot(for: dirPath) else {
            return ["ok": true, "isRepo": false]
        }

        let now = CFAbsoluteTimeGetCurrent()
        cacheLock.lock()
        let cached = repoCache[repoRoot]
        cacheLock.unlock()

        let snap: (branch: String, ahead: Int, behind: Int, modified: Int, staged: Int, untracked: Int, statusByPath: [String: String])
        if !force, let c = cached, (now - c.ts) < 8.0 {
            snap = (c.branch, c.ahead, c.behind, c.modified, c.staged, c.untracked, c.statusByPath)
        } else {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/git")
            proc.arguments = ["-C", repoRoot, "--no-optional-locks", "status", "--porcelain=v1", "-b", "-unormal"]
            let pipe = Pipe()
            proc.standardOutput = pipe
            proc.standardError = FileHandle.nullDevice
            guard (try? proc.run()) != nil else {
                return ["ok": true, "isRepo": false]
            }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            proc.waitUntilExit()
            guard proc.terminationStatus == 0 else {
                return ["ok": true, "isRepo": false]
            }

            let text = String(data: data, encoding: .utf8) ?? ""
            var branch = "HEAD"
            var ahead = 0
            var behind = 0
            var modified = 0
            var staged = 0
            var untracked = 0
            var statusMap: [String: String] = [:]

            for rawLine in text.split(whereSeparator: \.isNewline) {
                let line = String(rawLine)
                if line.hasPrefix("## ") {
                    let hdr = String(line.dropFirst(3))
                    if hdr.hasPrefix("No commits yet on ") {
                        branch = String(hdr.dropFirst("No commits yet on ".count)).components(separatedBy: " ").first ?? "main"
                    } else if hdr.hasPrefix("Initial commit on ") {
                        branch = String(hdr.dropFirst("Initial commit on ".count)).components(separatedBy: " ").first ?? "main"
                    } else if hdr.hasPrefix("HEAD (no branch)") {
                        branch = "HEAD"
                    } else {
                        let branchPart = hdr.components(separatedBy: "...").first ?? hdr
                        branch = branchPart.components(separatedBy: " ").first ?? branchPart
                    }
                    if let brkStart = hdr.firstIndex(of: "["), let brkEnd = hdr.firstIndex(of: "]") {
                        let meta = hdr[hdr.index(after: brkStart)..<brkEnd]
                        for part in meta.split(separator: ",") {
                            let t = part.trimmingCharacters(in: .whitespaces)
                            if t.hasPrefix("ahead "), let n = Int(t.dropFirst(6)) { ahead = n }
                            if t.hasPrefix("behind "), let n = Int(t.dropFirst(7)) { behind = n }
                        }
                    }
                    continue
                }
                guard line.count >= 4 else { continue }
                let x = line[line.startIndex]
                let y = line[line.index(after: line.startIndex)]
                var rel = String(line.dropFirst(3)).trimmingCharacters(in: CharacterSet(charactersIn: "\""))
                if let arrow = rel.range(of: " -> ") {
                    rel = String(rel[arrow.upperBound...]).trimmingCharacters(in: CharacterSet(charactersIn: "\""))
                }
                while rel.hasSuffix("/") { rel.removeLast() }
                let badge: String
                if x == "?" && y == "?" {
                    untracked += 1
                    badge = "U"
                } else {
                    if x != " " && x != "?" { staged += 1 }
                    if y != " " && y != "?" { modified += 1 }
                    if x == "A" { badge = "A" }
                    else if x == "D" || y == "D" { badge = "D" }
                    else if x == "R" { badge = "R" }
                    else { badge = "M" }
                }

                let fullPath = repoRoot + "/" + rel
                statusMap[fullPath] = badge
                // Propagate dirty indicator upward to parent folders inside repoRoot
                var parent = (fullPath as NSString).deletingLastPathComponent
                while parent.count > repoRoot.count && parent.hasPrefix(repoRoot) {
                    if statusMap[parent] == nil || statusMap[parent] == "U" {
                        statusMap[parent] = badge == "U" ? (statusMap[parent] ?? "U") : "M"
                    }
                    parent = (parent as NSString).deletingLastPathComponent
                }
            }

            snap = (branch, ahead, behind, modified, staged, untracked, statusMap)
            cacheLock.lock()
            repoCache[repoRoot] = (now, branch, ahead, behind, modified, staged, untracked, statusMap)
            cacheLock.unlock()
        }

        // Filter badges only to direct children of `dirPath` so payload stays tiny (< 2 KB)
        let normDir = (dirPath as NSString).standardizingPath
        let prefix = normDir == "/" ? "/" : (normDir + "/")
        var directBadges: [String: String] = [:]
        for (p, b) in snap.statusByPath where p.hasPrefix(prefix) {
            let rem = String(p.dropFirst(prefix.count))
            if !rem.isEmpty && !rem.contains("/") {
                directBadges[p] = b
            }
        }

        return [
            "ok": true,
            "isRepo": true,
            "repoRoot": repoRoot,
            "branch": snap.branch,
            "ahead": snap.ahead,
            "behind": snap.behind,
            "modifiedCount": snap.modified,
            "stagedCount": snap.staged,
            "untrackedCount": snap.untracked,
            "badges": directBadges
        ]
    }

    /// Time-budgeted Git lookup for `FileOps.listDirectory`:
    /// - Non-Git folders return in <0.02 ms.
    /// - Warm cached repos return in <0.02 ms.
    /// - Cold small/normal repos finish within `maxInlineWaitMs` (35 ms) and return inline.
    /// - Huge monorepos never stall directory listing: `listDirectory` returns immediately at 35 ms and pushes `onDeferred` once `/usr/bin/git` completes!
    static func fastOrDeferredGitStatus(
        forDirectory dirPath: String,
        maxInlineWaitMs: Int = 35,
        onDeferred: ((String, [String: Any]) -> Void)?
    ) -> [String: Any] {
        guard let repoRoot = findGitRoot(for: dirPath) else {
            return ["ok": true, "isRepo": false]
        }
        let now = CFAbsoluteTimeGetCurrent()
        cacheLock.lock()
        let warm = repoCache[repoRoot]
        cacheLock.unlock()
        if let w = warm, (now - w.ts) < 8.0 {
            return gitStatus(forDirectory: dirPath, force: false)
        }

        final class GitWaitBox: @unchecked Sendable {
            let lock = NSLock()
            var inlineResult: [String: Any]? = nil
            var timedOut = false
        }
        let sem = DispatchSemaphore(value: 0)
        let box = GitWaitBox()

        gitQueue.async {
            let computed = gitStatus(forDirectory: dirPath, force: false)
            var fireDeferred = false
            box.lock.lock()
            if box.timedOut {
                fireDeferred = true
            } else {
                box.inlineResult = computed
            }
            box.lock.unlock()
            sem.signal()
            if fireDeferred {
                onDeferred?(dirPath, computed)
            }
        }

        if sem.wait(timeout: .now() + .milliseconds(maxInlineWaitMs)) == .success {
            box.lock.lock()
            let r = box.inlineResult ?? ["ok": true, "isRepo": false]
            box.lock.unlock()
            return r
        } else {
            box.lock.lock()
            if let r = box.inlineResult {
                box.lock.unlock()
                return r
            }
            box.timedOut = true
            box.lock.unlock()
            return ["ok": true, "isRepo": false, "pending": true]
        }
    }

    static func invalidateCache() {
        cacheLock.lock()
        repoCache.removeAll()
        cacheLock.unlock()
    }

    /// Executes an address-bar / card-header quick command or navigates to a relative/tilde path!
    static func runQuickFolderCommand(cwd: String, rawInput: String) -> [String: Any] {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return ["ok": false, "error": "Enter a path or shell command."]
        }

        let fm = FileManager.default
        var isCwdDir: ObjCBool = false
        let baseDir = (fm.fileExists(atPath: cwd, isDirectory: &isCwdDir) && isCwdDir.boolValue)
            ? cwd
            : fm.homeDirectoryForCurrentUser.path

        // 1. First check if input resolves to a folder or browsable archive on disk
        let expanded: String
        if trimmed.hasPrefix("~") {
            expanded = (trimmed as NSString).expandingTildeInPath
        } else if trimmed.hasPrefix("/") {
            expanded = (trimmed as NSString).standardizingPath
        } else {
            expanded = ((baseDir as NSString).appendingPathComponent(trimmed) as NSString).standardizingPath
        }

        var targetIsDir: ObjCBool = false
        if fm.fileExists(atPath: expanded, isDirectory: &targetIsDir) {
            if targetIsDir.boolValue || PowerArchiveEngine.isBrowsableArchive(expanded) {
                return ["ok": true, "kind": "navigate", "targetPath": expanded]
            }
        }

        // 2. Editor launch shorthands (`code .`, `cursor .`, `zed .`, `subl .`, `Finder`)
        let lower = trimmed.lowercased()
        let editorMap: [(prefix: String, appNames: [String])] = [
            ("code", ["Visual Studio Code", "Code"]),
            ("cursor", ["Cursor"]),
            ("zed", ["Zed"]),
            ("subl", ["Sublime Text"]),
            ("antigravity", ["Antigravity"])
        ]
        let parts = trimmed.split(separator: " ", maxSplits: 1).map(String.init)
        let firstWord = parts.first?.lowercased() ?? ""
        for ed in editorMap where firstWord == ed.prefix {
            let argRel = parts.count > 1 ? parts[1].trimmingCharacters(in: CharacterSet(charactersIn: "\"' ")) : "."
            let target = argRel == "." ? baseDir : ((baseDir as NSString).appendingPathComponent(argRel) as NSString).standardizingPath
            for appName in ed.appNames {
                let appPath = "/Applications/\(appName).app"
                if fm.fileExists(atPath: appPath) {
                    NSWorkspace.shared.open([URL(fileURLWithPath: target)], withApplicationAt: URL(fileURLWithPath: appPath), configuration: NSWorkspace.OpenConfiguration())
                    return ["ok": true, "kind": "launched", "output": "Opened \(target) in \(appName)."]
                }
            }
        }
        if lower == "term" || lower == "terminal" || lower == "iterm" {
            FileOps.openInTerminal(baseDir)
            return ["ok": true, "kind": "launched", "output": "Opened Terminal at \(baseDir)."]
        }

        // 3. Execute non-interactive command inside `baseDir` via `/bin/zsh -c`
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
        proc.arguments = ["-c", trimmed]
        proc.currentDirectoryURL = URL(fileURLWithPath: baseDir, isDirectory: true)
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        proc.environment = env

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        do {
            try proc.run()
        } catch {
            return ["ok": false, "error": error.localizedDescription]
        }

        let sema = DispatchSemaphore(value: 0)
        var outData = Data()
        var errData = Data()
        DispatchQueue.global(qos: .userInitiated).async {
            outData = outPipe.fileHandleForReading.readDataToEndOfFile()
            errData = errPipe.fileHandleForReading.readDataToEndOfFile()
            proc.waitUntilExit()
            sema.signal()
        }
        if sema.wait(timeout: .now() + 12.0) == .timedOut {
            proc.terminate()
            return ["ok": false, "error": "Command timed out after 12 seconds."]
        }

        PowerGitEngine.invalidateCache()
        if findGitRoot(for: baseDir) != nil {
            _ = PowerGitEngine.gitStatus(forDirectory: baseDir, force: true)
        }
        let stdoutStr = String(data: outData, encoding: .utf8) ?? ""
        let stderrStr = String(data: errData, encoding: .utf8) ?? ""
        let combined = [stdoutStr, stderrStr]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: "\n")

        return [
            "ok": proc.terminationStatus == 0,
            "kind": "command",
            "cwd": baseDir,
            "exitCode": Int(proc.terminationStatus),
            "output": combined.isEmpty ? "(Completed with exit code \(proc.terminationStatus))" : String(combined.prefix(12_000))
        ]
    }
}

// ============================================================================
// MARK: - 6. SMART ⌘V PASTE CLIPBOARD TEXT OR SCREENSHOT AS FILE
// ============================================================================

enum PowerSmartPaste {
    static func inspectClipboardNonFilePayload() -> [String: Any] {
        let pb = NSPasteboard.general
        let fileURLs = (pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
        let validFiles = fileURLs.filter { FileManager.default.fileExists(atPath: $0.path) }
        if !validFiles.isEmpty {
            return ["hasFiles": true, "hasImage": false, "hasText": false]
        }
        if pb.data(forType: .png) != nil || pb.data(forType: .tiff) != nil {
            return ["hasFiles": false, "hasImage": true, "hasText": false, "suggestedExt": "png"]
        }
        if let str = pb.string(forType: .string), !str.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let ext = inferTextExtension(str)
            return ["hasFiles": false, "hasImage": false, "hasText": true, "suggestedExt": ext, "charCount": str.count]
        }
        return ["hasFiles": false, "hasImage": false, "hasText": false]
    }

    private static func inferTextExtension(_ s: String) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        if (t.hasPrefix("{") && t.hasSuffix("}")) || (t.hasPrefix("[") && t.hasSuffix("]")) {
            if let d = t.data(using: .utf8), (try? JSONSerialization.jsonObject(with: d)) != nil {
                return "json"
            }
        }
        if t.hasPrefix("#!/") { return "sh" }
        if t.lowercased().hasPrefix("<!doctype html") || t.lowercased().hasPrefix("<html") { return "html" }
        if t.hasPrefix("# ") || t.contains("\n## ") || t.contains("```") { return "md" }
        return "txt"
    }

    static func pasteClipboardAsNewFile(
        destDirPath: String,
        explicitText: String? = nil,
        preferredName: String? = nil,
        indexDB: IndexDB
    ) throws -> [String: Any] {
        let fm = FileManager.default
        let destDir = URL(fileURLWithPath: destDirPath, isDirectory: true)
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: destDir.path, isDirectory: &isDir), isDir.boolValue else {
            throw NSError(domain: "CanopyPaste", code: 404, userInfo: [NSLocalizedDescriptionKey: "Destination folder does not exist."])
        }

        let df = DateFormatter()
        df.dateFormat = "yyyy-MM-dd_HHmmss"
        let stamp = df.string(from: Date())

        // Explicit text override (also makes deterministic selftests clean without hijacking user clipboard if desired)
        if let txt = explicitText {
            let ext = inferTextExtension(txt)
            let baseName = preferredName ?? "Clipboard_\(stamp).\(ext)"
            let outURL = FileOps.uniqueDestinationURL(in: destDir, preferredName: baseName)
            try txt.write(to: outURL, atomically: true, encoding: .utf8)
            PowerUndoManager.shared.recordCreated(label: "Paste File '\(outURL.lastPathComponent)'", paths: [outURL.path])
            if let info = FSInspector.inspect(outURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outURL.path), sync: true)
                return ["ok": true, "kind": "text", "item": info.toDict(), "undoStatus": PowerUndoManager.shared.statusDict()]
            }
            return ["ok": true, "kind": "text", "item": ["path": outURL.path, "name": outURL.lastPathComponent]]
        }

        let pb = NSPasteboard.general
        if let pngData = pb.data(forType: .png) {
            let baseName = preferredName ?? "Clipboard_Image_\(stamp).png"
            let outURL = FileOps.uniqueDestinationURL(in: destDir, preferredName: baseName)
            try pngData.write(to: outURL, options: .atomic)
            PowerUndoManager.shared.recordCreated(label: "Paste Image '\(outURL.lastPathComponent)'", paths: [outURL.path])
            if let info = FSInspector.inspect(outURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outURL.path), sync: true)
                return ["ok": true, "kind": "image", "item": info.toDict(), "undoStatus": PowerUndoManager.shared.statusDict()]
            }
            return ["ok": true, "kind": "image", "item": ["path": outURL.path, "name": outURL.lastPathComponent]]
        }

        if let tiffData = pb.data(forType: .tiff),
           let bmp = NSBitmapImageRep(data: tiffData),
           let pngData = bmp.representation(using: .png, properties: [:]) {
            let baseName = preferredName ?? "Clipboard_Image_\(stamp).png"
            let outURL = FileOps.uniqueDestinationURL(in: destDir, preferredName: baseName)
            try pngData.write(to: outURL, options: .atomic)
            PowerUndoManager.shared.recordCreated(label: "Paste Image '\(outURL.lastPathComponent)'", paths: [outURL.path])
            if let info = FSInspector.inspect(outURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outURL.path), sync: true)
                return ["ok": true, "kind": "image", "item": info.toDict(), "undoStatus": PowerUndoManager.shared.statusDict()]
            }
            return ["ok": true, "kind": "image", "item": ["path": outURL.path, "name": outURL.lastPathComponent]]
        }

        if let str = pb.string(forType: .string), !str.isEmpty {
            let ext = inferTextExtension(str)
            let baseName = preferredName ?? "Clipboard_\(stamp).\(ext)"
            let outURL = FileOps.uniqueDestinationURL(in: destDir, preferredName: baseName)
            try str.write(to: outURL, atomically: true, encoding: .utf8)
            PowerUndoManager.shared.recordCreated(label: "Paste File '\(outURL.lastPathComponent)'", paths: [outURL.path])
            if let info = FSInspector.inspect(outURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outURL.path), sync: true)
                return ["ok": true, "kind": "text", "item": info.toDict(), "undoStatus": PowerUndoManager.shared.statusDict()]
            }
            return ["ok": true, "kind": "text", "item": ["path": outURL.path, "name": outURL.lastPathComponent]]
        }

        throw NSError(domain: "CanopyPaste", code: 400, userInfo: [NSLocalizedDescriptionKey: "Clipboard does not contain files, images, or text."])
    }
}

// ============================================================================
// MARK: - 7. UNIVERSAL OFFLINE FORMAT CONVERTER (IMAGES, VIDEO, AUDIO, DATA & DOCS)
// ============================================================================

enum PowerConverter {
    static let imageInputs: Set<String> = ["png", "jpg", "jpeg", "heic", "heif", "webp", "tif", "tiff", "bmp", "gif"]
    static let videoInputs: Set<String> = ["mov", "mp4", "m4v", "mkv", "webm", "avi"]
    static let audioInputs: Set<String> = ["wav", "mp3", "m4a", "aac", "aif", "aiff", "flac", "caf", "ogg"]
    static let tableInputs: Set<String> = ["csv", "tsv", "json"]
    static let docInputs: Set<String> = ["md", "markdown", "txt"]

    static func availableTargets(forPaths paths: [String]) -> [[String: String]] {
        let exts = Set(paths.map { ($0 as NSString).pathExtension.lowercased() }).filter { !$0.isEmpty }
        guard !exts.isEmpty else { return [] }

        if exts.isSubset(of: imageInputs) {
            return [
                ["id": "png",  "label": "PNG (Lossless RGBA)", "group": "Image"],
                ["id": "jpg",  "label": "JPEG (92% Studio Quality)", "group": "Image"],
                ["id": "heic", "label": "HEIC (Apple High Efficiency)", "group": "Image"],
                ["id": "tiff", "label": "TIFF (Uncompressed Master)", "group": "Image"],
                ["id": "webp", "label": "WebP (Web Delivery)", "group": "Image"],
                ["id": "pdf",  "label": paths.count > 1 ? "Combined Multi-Page PDF" : "PDF Document", "group": "Document"]
            ]
        }
        if exts.isSubset(of: videoInputs) {
            return [
                ["id": "mp4",       "label": "MP4 (H.264 Universal Delivery)", "group": "Video"],
                ["id": "mov_hevc",  "label": "MOV (HEVC Master)", "group": "Video"],
                ["id": "wav",       "label": "Extract Audio → WAV (48 kHz 16-bit PCM)", "group": "Audio"],
                ["id": "m4a",       "label": "Extract Audio → M4A (AAC)", "group": "Audio"]
            ]
        }
        if exts.isSubset(of: audioInputs) {
            var list: [[String: String]] = [
                ["id": "wav",  "label": "WAV (48 kHz 16-bit Broadcast PCM)", "group": "Audio"],
                ["id": "m4a",  "label": "M4A (256 kbps AAC)", "group": "Audio"],
                ["id": "aiff", "label": "AIFF (Apple Uncompressed)", "group": "Audio"],
                ["id": "caf",  "label": "CoreAudio CAF", "group": "Audio"]
            ]
            if FileManager.default.isExecutableFile(atPath: "/opt/homebrew/bin/ffmpeg") || FileManager.default.isExecutableFile(atPath: "/usr/local/bin/ffmpeg") {
                list.insert(["id": "mp3", "label": "MP3 (320 kbps Stereo)", "group": "Audio"], at: 2)
            }
            return list
        }
        if exts.isSubset(of: tableInputs) {
            return [
                ["id": "json", "label": "JSON (Pretty Array of Objects)", "group": "Data"],
                ["id": "csv",  "label": "CSV (RFC-4180 Comma-Separated)", "group": "Data"],
                ["id": "tsv",  "label": "TSV (Tab-Separated Table)", "group": "Data"]
            ]
        }
        if exts.isSubset(of: docInputs) {
            return [
                ["id": "html", "label": "HTML (Clean Standalone Document)", "group": "Document"],
                ["id": "txt",  "label": "Plain Text (.txt)", "group": "Document"]
            ]
        }
        return []
    }

    private static func findFFmpeg() -> String? {
        for p in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"] {
            if FileManager.default.isExecutableFile(atPath: p) { return p }
        }
        return nil
    }

    static func convertFiles(
        paths: [String],
        targetFormat: String,
        quality: Double = 0.92,
        indexDB: IndexDB
    ) throws -> [[String: Any]] {
        let fmt = targetFormat.lowercased()
        let cleanPaths = PowerArchiveEngine.materializePathsIfNeeded(paths)
        guard !cleanPaths.isEmpty else { return [] }

        if fmt == "pdf" && cleanPaths.allSatisfy({ imageInputs.contains(($0 as NSString).pathExtension.lowercased()) }) {
            let item = try FileOps.createPDFFromImages(paths: cleanPaths, indexDB: indexDB)
            if let p = item["path"] as? String {
                PowerUndoManager.shared.recordCreated(label: "Convert to PDF", paths: [p])
            }
            return [item]
        }

        var created: [[String: Any]] = []
        var createdPaths: [String] = []

        for srcPath in cleanPaths {
            let srcURL = URL(fileURLWithPath: srcPath)
            let srcExt = srcURL.pathExtension.lowercased()
            let parentDir = srcURL.deletingLastPathComponent()
            let stem = srcURL.deletingPathExtension().lastPathComponent

            let outURL: URL
            if imageInputs.contains(srcExt) {
                outURL = try convertSingleImage(src: srcURL, parentDir: parentDir, stem: stem, fmt: fmt, quality: quality)
            } else if videoInputs.contains(srcExt) {
                outURL = try convertSingleVideo(src: srcURL, parentDir: parentDir, stem: stem, fmt: fmt)
            } else if audioInputs.contains(srcExt) {
                outURL = try convertSingleAudio(src: srcURL, parentDir: parentDir, stem: stem, fmt: fmt)
            } else if tableInputs.contains(srcExt) {
                outURL = try convertSingleTable(src: srcURL, srcExt: srcExt, parentDir: parentDir, stem: stem, fmt: fmt)
            } else if docInputs.contains(srcExt) {
                outURL = try convertSingleDoc(src: srcURL, parentDir: parentDir, stem: stem, fmt: fmt)
            } else {
                throw NSError(domain: "CanopyConvert", code: 415, userInfo: [NSLocalizedDescriptionKey: "Unsupported conversion from .\(srcExt) to .\(fmt)."])
            }

            createdPaths.append(outURL.path)
            if let info = FSInspector.inspect(outURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outURL.path), sync: cleanPaths.count <= 15)
                created.append(info.toDict())
            } else {
                created.append(["path": outURL.path, "name": outURL.lastPathComponent])
            }
        }

        if !createdPaths.isEmpty {
            PowerUndoManager.shared.recordCreated(label: "Convert \(createdPaths.count) file(s) to \(fmt.uppercased())", paths: createdPaths)
        }
        return created
    }

    private static func convertSingleImage(src: URL, parentDir: URL, stem: String, fmt: String, quality: Double) throws -> URL {
        let outExt = fmt == "jpeg" ? "jpg" : fmt
        let dst = FileOps.uniqueDestinationURL(in: parentDir, preferredName: "\(stem).\(outExt)")

        if outExt == "webp", let ff = findFFmpeg() {
            try runTool(ff, args: ["-y", "-i", src.path, "-q:v", String(Int(round(quality * 100))), dst.path])
            if FileManager.default.fileExists(atPath: dst.path) { return dst }
        }

        let utType: CFString
        switch outExt {
        case "jpg":  utType = UTType.jpeg.identifier as CFString
        case "heic": utType = UTType.heic.identifier as CFString
        case "tiff", "tif": utType = UTType.tiff.identifier as CFString
        case "bmp":  utType = UTType.bmp.identifier as CFString
        case "gif":  utType = UTType.gif.identifier as CFString
        case "webp": utType = UTType.webP.identifier as CFString
        default:     utType = UTType.png.identifier as CFString
        }

        guard let imgSrc = CGImageSourceCreateWithURL(src as CFURL, nil),
              let cgImg = CGImageSourceCreateImageAtIndex(imgSrc, 0, nil) else {
            throw NSError(domain: "CanopyConvert", code: 422, userInfo: [NSLocalizedDescriptionKey: "Could not decode image '\(src.lastPathComponent)'."])
        }

        if let imgDst = CGImageDestinationCreateWithURL(dst as CFURL, utType, 1, nil) {
            let props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
            CGImageDestinationAddImage(imgDst, cgImg, props as CFDictionary)
            if CGImageDestinationFinalize(imgDst) {
                return dst
            }
        }
        // Fallback to macOS `sips`
        let sipsFmt = outExt == "jpg" ? "jpeg" : (outExt == "webp" ? "png" : outExt)
        let fallbackDst = outExt == "webp" ? FileOps.uniqueDestinationURL(in: parentDir, preferredName: "\(stem).png") : dst
        try runTool("/usr/bin/sips", args: ["-s", "format", sipsFmt, src.path, "--out", fallbackDst.path])
        return fallbackDst
    }

    private static func convertSingleVideo(src: URL, parentDir: URL, stem: String, fmt: String) throws -> URL {
        let outExt: String
        switch fmt {
        case "mov_hevc": outExt = "mov"
        case "wav":      outExt = "wav"
        case "m4a":      outExt = "m4a"
        default:         outExt = "mp4"
        }
        let dst = FileOps.uniqueDestinationURL(in: parentDir, preferredName: "\(stem).\(outExt)")

        if let ff = findFFmpeg() {
            let args: [String]
            switch fmt {
            case "wav":
                args = ["-y", "-i", src.path, "-vn", "-acodec", "pcm_s16le", "-ar", "48000", "-ac", "2", dst.path]
            case "m4a":
                args = ["-y", "-i", src.path, "-vn", "-c:a", "aac", "-b:a", "256k", dst.path]
            case "mov_hevc":
                args = ["-y", "-i", src.path, "-c:v", "hevc_videotoolbox", "-q:v", "65", "-tag:v", "hvc1", "-c:a", "aac", dst.path]
            default:
                args = ["-y", "-i", src.path, "-c:v", "h264_videotoolbox", "-q:v", "68", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", dst.path]
            }
            try runTool(ff, args: args)
            if FileManager.default.fileExists(atPath: dst.path) { return dst }
        }

        // Pure macOS native AVAssetExportSession fallback (works on 100% of Macs without Homebrew!)
        let asset = AVURLAsset(url: src)
        let preset: String
        let fileType: AVFileType
        switch fmt {
        case "m4a", "wav":
            preset = AVAssetExportPresetAppleM4A
            fileType = .m4a
        case "mov_hevc":
            preset = AVAssetExportPresetHEVCHighestQuality
            fileType = .mov
        default:
            preset = AVAssetExportPresetHighestQuality
            fileType = .mp4
        }

        let tempM4A = fmt == "wav" ? FileOps.uniqueDestinationURL(in: URL(fileURLWithPath: NSTemporaryDirectory()), preferredName: "\(UUID().uuidString).m4a") : dst
        guard let session = AVAssetExportSession(asset: asset, presetName: preset) else {
            throw NSError(domain: "CanopyConvert", code: 500, userInfo: [NSLocalizedDescriptionKey: "Cannot initialize AVFoundation exporter."])
        }
        session.outputURL = tempM4A
        session.outputFileType = fileType

        let sema = DispatchSemaphore(value: 0)
        session.exportAsynchronously { sema.signal() }
        sema.wait()

        if let err = session.error {
            throw err
        }
        if fmt == "wav" {
            defer { try? FileManager.default.removeItem(at: tempM4A) }
            try runTool("/usr/bin/afconvert", args: ["-f", "WAVE", "-d", "LEI16@48000", tempM4A.path, dst.path])
        }
        return dst
    }

    private static func convertSingleAudio(src: URL, parentDir: URL, stem: String, fmt: String) throws -> URL {
        let dst = FileOps.uniqueDestinationURL(in: parentDir, preferredName: "\(stem).\(fmt)")
        if fmt == "mp3", let ff = findFFmpeg() {
            try runTool(ff, args: ["-y", "-i", src.path, "-codec:a", "libmp3lame", "-b:a", "320k", dst.path])
            return dst
        }
        switch fmt {
        case "wav":
            try runTool("/usr/bin/afconvert", args: ["-f", "WAVE", "-d", "LEI16@48000", src.path, dst.path])
        case "m4a":
            try runTool("/usr/bin/afconvert", args: ["-f", "m4af", "-d", "aac", "-b", "256000", src.path, dst.path])
        case "aiff":
            try runTool("/usr/bin/afconvert", args: ["-f", "AIFF", "-d", "BEI16", src.path, dst.path])
        case "caf":
            try runTool("/usr/bin/afconvert", args: ["-f", "caff", "-d", "LEI16@48000", src.path, dst.path])
        default:
            if let ff = findFFmpeg() {
                try runTool(ff, args: ["-y", "-i", src.path, dst.path])
            } else {
                throw NSError(domain: "CanopyConvert", code: 415, userInfo: [NSLocalizedDescriptionKey: "Audio format .\(fmt) is not supported."])
            }
        }
        return dst
    }

    // RFC-4180 CSV / TSV <-> JSON Table Converter (100% pure Swift!)
    private static func parseDelimited(_ text: String, sep: Character) -> [[String]] {
        var rows: [[String]] = []
        var row: [String] = []
        var field = ""
        var inQuotes = false
        let chars = Array(text)
        var i = 0
        while i < chars.count {
            let c = chars[i]
            if inQuotes {
                if c == "\"" {
                    if i + 1 < chars.count && chars[i + 1] == "\"" {
                        field.append("\"")
                        i += 2
                        continue
                    } else {
                        inQuotes = false
                    }
                } else {
                    field.append(c)
                }
            } else {
                if c == "\"" {
                    inQuotes = true
                } else if c == sep {
                    row.append(field)
                    field = ""
                } else if c == "\r" || c == "\n" {
                    if c == "\r" && i + 1 < chars.count && chars[i + 1] == "\n" { i += 1 }
                    row.append(field)
                    field = ""
                    if !(row.count == 1 && row[0].isEmpty && rows.isEmpty) {
                        rows.append(row)
                    }
                    row = []
                } else {
                    field.append(c)
                }
            }
            i += 1
        }
        if !field.isEmpty || !row.isEmpty {
            row.append(field)
            rows.append(row)
        }
        // Drop trailing completely blank line if present
        if let last = rows.last, last.count == 1 && last[0].isEmpty {
            rows.removeLast()
        }
        return rows
    }

    private static func escapeDelimited(_ val: String, sep: Character) -> String {
        if val.contains(sep) || val.contains("\"") || val.contains("\n") || val.contains("\r") {
            return "\"" + val.replacingOccurrences(of: "\"", with: "\"\"") + "\""
        }
        return val
    }

    private static func convertSingleTable(src: URL, srcExt: String, parentDir: URL, stem: String, fmt: String) throws -> URL {
        let dst = FileOps.uniqueDestinationURL(in: parentDir, preferredName: "\(stem).\(fmt)")
        let raw = try String(contentsOf: src, encoding: .utf8)

        // Normalize into `(headers: [String], records: [[String: Any]])`
        var headers: [String] = []
        var records: [[String: Any]] = []

        if srcExt == "json" {
            guard let data = raw.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: data) else {
                throw NSError(domain: "CanopyConvert", code: 422, userInfo: [NSLocalizedDescriptionKey: "Invalid JSON table in '\(src.lastPathComponent)'."])
            }
            if let arr = obj as? [[String: Any]] {
                records = arr
                var seen: Set<String> = []
                for dict in arr {
                    for k in dict.keys.sorted() where !seen.contains(k) {
                        seen.insert(k)
                        headers.append(k)
                    }
                }
            } else if let dict = obj as? [String: Any] {
                records = [dict]
                headers = dict.keys.sorted()
            } else {
                throw NSError(domain: "CanopyConvert", code: 422, userInfo: [NSLocalizedDescriptionKey: "JSON must be an object or array of objects to convert to CSV/TSV."])
            }
        } else {
            let sep: Character = srcExt == "tsv" ? "\t" : ","
            let rows = parseDelimited(raw, sep: sep)
            guard let first = rows.first else {
                try "".write(to: dst, atomically: true, encoding: .utf8)
                return dst
            }
            headers = first.enumerated().map { idx, h in h.isEmpty ? "col_\(idx + 1)" : h }
            for r in rows.dropFirst() {
                var dict: [String: Any] = [:]
                for (i, h) in headers.enumerated() {
                    let v = i < r.count ? r[i] : ""
                    if let intV = Int64(v), String(intV) == v { dict[h] = intV }
                    else if let dblV = Double(v), v.contains("."), !v.hasPrefix("0.") || dblV != 0 { dict[h] = dblV }
                    else { dict[h] = v }
                }
                records.append(dict)
            }
        }

        if fmt == "json" {
            let jsonData = try JSONSerialization.data(withJSONObject: records, options: [.prettyPrinted, .sortedKeys])
            try jsonData.write(to: dst, options: .atomic)
        } else {
            let outSep: Character = fmt == "tsv" ? "\t" : ","
            let sepStr = String(outSep)
            var lines: [String] = [headers.map { escapeDelimited($0, sep: outSep) }.joined(separator: sepStr)]
            for rec in records {
                let rowStr = headers.map { h -> String in
                    guard let val = rec[h], !(val is NSNull) else { return "" }
                    return escapeDelimited(String(describing: val), sep: outSep)
                }.joined(separator: sepStr)
                lines.append(rowStr)
            }
            try (lines.joined(separator: "\n") + "\n").write(to: dst, atomically: true, encoding: .utf8)
        }
        return dst
    }

    private static func convertSingleDoc(src: URL, parentDir: URL, stem: String, fmt: String) throws -> URL {
        let dst = FileOps.uniqueDestinationURL(in: parentDir, preferredName: "\(stem).\(fmt)")
        let raw = try String(contentsOf: src, encoding: .utf8)
        if fmt == "txt" {
            let plain = raw
                .replacingOccurrences(of: #"(?m)^#{1,6}\s*"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: #"\*\*([^*]+)\*\*"#, with: "$1", options: .regularExpression)
                .replacingOccurrences(of: #"`([^`]+)`"#, with: "$1", options: .regularExpression)
            try plain.write(to: dst, atomically: true, encoding: .utf8)
            return dst
        }

        // Clean Markdown -> Standalone Styled HTML
        func escHTML(_ s: String) -> String {
            s.replacingOccurrences(of: "&", with: "&amp;")
             .replacingOccurrences(of: "<", with: "&lt;")
             .replacingOccurrences(of: ">", with: "&gt;")
        }
        var bodyLines: [String] = []
        var inCode = false
        for line in raw.components(separatedBy: .newlines) {
            if line.trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                bodyLines.append(inCode ? "</code></pre>" : "<pre><code>")
                inCode.toggle()
                continue
            }
            if inCode {
                bodyLines.append(escHTML(line))
                continue
            }
            var l = escHTML(line)
            l = l.replacingOccurrences(of: #"\*\*([^*]+)\*\*"#, with: "<strong>$1</strong>", options: .regularExpression)
            l = l.replacingOccurrences(of: #"`([^`]+)`"#, with: "<code>$1</code>", options: .regularExpression)
            if l.hasPrefix("### ") { bodyLines.append("<h3>\(l.dropFirst(4))</h3>") }
            else if l.hasPrefix("## ") { bodyLines.append("<h2>\(l.dropFirst(3))</h2>") }
            else if l.hasPrefix("# ") { bodyLines.append("<h1>\(l.dropFirst(2))</h1>") }
            else if l.hasPrefix("- ") || l.hasPrefix("* ") { bodyLines.append("<li>\(l.dropFirst(2))</li>") }
            else if l.trimmingCharacters(in: .whitespaces).isEmpty { bodyLines.append("<br/>") }
            else { bodyLines.append("<p>\(l)</p>") }
        }
        if inCode { bodyLines.append("</code></pre>") }

        let html = """
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <title>\(escHTML(stem))</title>
          <style>
            body { max-width: 780px; margin: 40px auto; padding: 0 20px; font-family: -apple-system, BlinkMacSystemFont, "Avenir Next", sans-serif; line-height: 1.6; color: #111827; }
            pre { background: #f3f4f6; padding: 14px; border-radius: 10px; overflow-x: auto; }
            code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; }
          </style>
        </head>
        <body>
        \(bodyLines.joined(separator: "\n"))
        </body>
        </html>
        """
        try html.write(to: dst, atomically: true, encoding: .utf8)
        return dst
    }

    private static func runTool(_ exe: String, args: [String]) throws {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: exe)
        p.arguments = args
        let errPipe = Pipe()
        p.standardOutput = FileHandle.nullDevice
        p.standardError = errPipe
        try p.run()
        let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        if p.terminationStatus != 0 {
            let msg = String(data: errData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "Converter exited with code \(p.terminationStatus)"
            throw NSError(domain: "CanopyConvert", code: Int(p.terminationStatus), userInfo: [NSLocalizedDescriptionKey: String(msg.suffix(240))])
        }
    }
}

// ============================================================================
// MARK: - 8. SMART FOLDER ORGANIZER RULES (DRY-RUN PREVIEW, AUTO-WATCH & 1-CLICK UNDO)
// ============================================================================

enum PowerOrganizer {
    struct Rule: Codable, Equatable {
        var id: String
        var name: String
        var folderPath: String
        var enabled: Bool
        var autoWatch: Bool
        var conditionKind: String   // "all_files" | "kind" | "extension" | "name_contains" | "size_gt_mb" | "age_gt_days"
        var conditionValue: String  // e.g. "image,video", "dmg,pkg", "Shot_", "100", "30"
        var actionKind: String      // "template" | "subfolder" | "trash"
        var actionTarget: String    // e.g. "{Kind}", "{YYYY}-{MM}", "{YYYY}-{MM}/{Kind}", "Installers"
    }

    private static let lock = NSLock()

    private static var storeURL: URL {
        if ProcessInfo.processInfo.environment["CANOPY_SELFTEST"] == "1" {
            return URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("canopy_selftest_organizer.json")
        }
        let dir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Canopy", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("organizer_rules.json")
    }

    static func loadAllRules() -> [Rule] {
        lock.lock()
        defer { lock.unlock() }
        guard let data = try? Data(contentsOf: storeURL),
              let rules = try? JSONDecoder().decode([Rule].self, from: data) else {
            return []
        }
        return rules
    }

    private static func saveAllRules(_ rules: [Rule]) {
        lock.lock()
        defer { lock.unlock() }
        if let data = try? JSONEncoder().encode(rules) {
            try? data.write(to: storeURL, options: .atomic)
        }
    }

    static func rulesForFolder(_ folderPath: String) -> [[String: Any]] {
        let norm = (folderPath as NSString).standardizingPath
        return loadAllRules()
            .filter { ($0.folderPath as NSString).standardizingPath == norm }
            .map { ruleToDict($0) }
    }

    static func upsertRule(from dict: [String: Any]) -> [String: Any] {
        let id = (dict["id"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "rule_\(Int(Date().timeIntervalSince1970 * 1000))"
        let folderPath = ((dict["folderPath"] as? String) ?? "")
        let rule = Rule(
            id: id,
            name: (dict["name"] as? String) ?? "Tidy Folder",
            folderPath: (folderPath as NSString).standardizingPath,
            enabled: (dict["enabled"] as? Bool) ?? true,
            autoWatch: (dict["autoWatch"] as? Bool) ?? false,
            conditionKind: (dict["conditionKind"] as? String) ?? "all_files",
            conditionValue: (dict["conditionValue"] as? String) ?? "",
            actionKind: (dict["actionKind"] as? String) ?? "template",
            actionTarget: (dict["actionTarget"] as? String) ?? "{Kind}"
        )
        var all = loadAllRules()
        if let idx = all.firstIndex(where: { $0.id == id }) {
            all[idx] = rule
        } else {
            all.append(rule)
        }
        saveAllRules(all)
        return ["ok": true, "rule": ruleToDict(rule), "rules": rulesForFolder(rule.folderPath)]
    }

    static func deleteRule(id: String, folderPath: String) -> [String: Any] {
        let all = loadAllRules().filter { $0.id != id }
        saveAllRules(all)
        return ["ok": true, "rules": rulesForFolder(folderPath)]
    }

    private static func ruleToDict(_ r: Rule) -> [String: Any] {
        return [
            "id": r.id,
            "name": r.name,
            "folderPath": r.folderPath,
            "enabled": r.enabled,
            "autoWatch": r.autoWatch,
            "conditionKind": r.conditionKind,
            "conditionValue": r.conditionValue,
            "actionKind": r.actionKind,
            "actionTarget": r.actionTarget
        ]
    }

    private static func friendlyKindFolder(for info: FileEntryInfo) -> String {
        switch info.kind {
        case "image":   return "Images"
        case "video":   return "Videos"
        case "audio":   return "Audio"
        case "pdf", "doc", "sheet": return "Documents"
        case "archive": return ["dmg", "pkg"].contains(info.ext) ? "Installers" : "Archives"
        case "code":    return "Code"
        default:        return "Other"
        }
    }

    private static func matches(_ info: FileEntryInfo, rule: Rule, nowTs: Double) -> Bool {
        let val = rule.conditionValue.trimmingCharacters(in: .whitespacesAndNewlines)
        switch rule.conditionKind {
        case "all_files":
            return true
        case "kind":
            let allowed = Set(val.lowercased().split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) })
            return allowed.contains(info.kind.lowercased()) || (allowed.contains("doc") && ["pdf", "doc", "sheet"].contains(info.kind))
        case "extension":
            let allowed = Set(val.lowercased().replacingOccurrences(of: ".", with: "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) })
            return allowed.contains(info.ext.lowercased())
        case "name_contains":
            return !val.isEmpty && info.name.localizedCaseInsensitiveContains(val)
        case "size_gt_mb":
            let mb = Double(val) ?? 50.0
            return Double(info.size) >= mb * 1024.0 * 1024.0
        case "age_gt_days":
            let days = Double(val) ?? 30.0
            return info.mtime > 0 && (nowTs - info.mtime) >= days * 86400.0
        default:
            return false
        }
    }

    private static func expandTemplate(_ tpl: String, info: FileEntryInfo) -> String {
        let dt = Date(timeIntervalSince1970: info.mtime > 0 ? info.mtime : Date().timeIntervalSince1970)
        let cal = Calendar.current
        let y = String(format: "%04d", cal.component(.year, from: dt))
        let m = String(format: "%02d", cal.component(.month, from: dt))
        let d = String(format: "%02d", cal.component(.day, from: dt))
        let extLabel = info.ext.isEmpty ? "MISC" : info.ext.uppercased()
        let kindFolder = friendlyKindFolder(for: info)

        let raw = tpl
            .replacingOccurrences(of: "{Kind}", with: kindFolder)
            .replacingOccurrences(of: "{kind}", with: kindFolder)
            .replacingOccurrences(of: "{EXT}", with: extLabel)
            .replacingOccurrences(of: "{ext}", with: info.ext.isEmpty ? "misc" : info.ext.lowercased())
            .replacingOccurrences(of: "{YYYY}", with: y)
            .replacingOccurrences(of: "{Year}", with: y)
            .replacingOccurrences(of: "{MM}", with: m)
            .replacingOccurrences(of: "{Month}", with: m)
            .replacingOccurrences(of: "{DD}", with: d)

        let safeSegs = raw.split(separator: "/").map { seg in
            String(seg).trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "..", with: "")
        }.filter { !$0.isEmpty }
        return safeSegs.joined(separator: "/")
    }

    struct PlannedStep {
        let srcPath: String
        let fileName: String
        let size: Int64
        let ruleName: String
        let actionKind: String   // "move" | "trash"
        let destRelDir: String   // e.g. "Images" or "2026-12/Videos"
        let destDirPath: String
    }

    static func buildPlan(folderPath: String, adHocPreset: String? = nil) -> [PlannedStep] {
        let fm = FileManager.default
        let normFolder = (folderPath as NSString).standardizingPath
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: normFolder, isDirectory: &isDir), isDir.boolValue else { return [] }

        let activeRules: [Rule]
        if let preset = adHocPreset, !preset.isEmpty {
            switch preset {
            case "preset_kind":
                activeRules = [Rule(id: "p1", name: "Tidy by File Kind", folderPath: normFolder, enabled: true, autoWatch: false, conditionKind: "all_files", conditionValue: "", actionKind: "template", actionTarget: "{Kind}")]
            case "preset_year_month":
                activeRules = [Rule(id: "p2", name: "Archive by Year-Month", folderPath: normFolder, enabled: true, autoWatch: false, conditionKind: "all_files", conditionValue: "", actionKind: "template", actionTarget: "{YYYY}-{MM}")]
            case "preset_shoot_intake":
                activeRules = [Rule(id: "p3", name: "Studio Intake ({YYYY}-{MM}-{DD}/{EXT})", folderPath: normFolder, enabled: true, autoWatch: false, conditionKind: "all_files", conditionValue: "", actionKind: "template", actionTarget: "{YYYY}-{MM}-{DD}/{EXT}")]
            case "preset_old_installers":
                activeRules = [Rule(id: "p4", name: "Sweep Setup .dmg & .pkg to Trash", folderPath: normFolder, enabled: true, autoWatch: false, conditionKind: "extension", conditionValue: "dmg,pkg", actionKind: "trash", actionTarget: "Trash")]
            default:
                activeRules = loadAllRules().filter { ($0.folderPath as NSString).standardizingPath == normFolder && $0.enabled }
            }
        } else {
            activeRules = loadAllRules().filter { ($0.folderPath as NSString).standardizingPath == normFolder && $0.enabled }
        }

        guard !activeRules.isEmpty else { return [] }
        guard let urls = try? fm.contentsOfDirectory(at: URL(fileURLWithPath: normFolder, isDirectory: true), includingPropertiesForKeys: FSInspector.directoryResourceKeys(forPath: normFolder), options: [.skipsHiddenFiles]) else {
            return []
        }

        let nowTs = Date().timeIntervalSince1970
        var steps: [PlannedStep] = []

        for u in urls {
            guard let info = FSInspector.inspect(u), !info.isDir else { continue }
            // Never hydrate cloud-only stubs during auto-organization unless moving within the same local parent folder
            for rule in activeRules {
                if matches(info, rule: rule, nowTs: nowTs) {
                    if rule.actionKind == "trash" {
                        steps.append(PlannedStep(
                            srcPath: info.path,
                            fileName: info.name,
                            size: info.size,
                            ruleName: rule.name,
                            actionKind: "trash",
                            destRelDir: "macOS Trash",
                            destDirPath: ""
                        ))
                    } else {
                        let relSub = expandTemplate(rule.actionTarget.isEmpty ? "{Kind}" : rule.actionTarget, info: info)
                        if !relSub.isEmpty {
                            let dstDir = (normFolder as NSString).appendingPathComponent(relSub)
                            steps.append(PlannedStep(
                                srcPath: info.path,
                                fileName: info.name,
                                size: info.size,
                                ruleName: rule.name,
                                actionKind: "move",
                                destRelDir: relSub,
                                destDirPath: dstDir
                            ))
                        }
                    }
                    break
                }
            }
        }
        return steps.sorted { $0.fileName.localizedStandardCompare($1.fileName) == .orderedAscending }
    }

    static func preview(folderPath: String, adHocPreset: String? = nil) -> [String: Any] {
        let plan = buildPlan(folderPath: folderPath, adHocPreset: adHocPreset)
        let totalBytes = plan.reduce(Int64(0)) { $0 + max(0, $1.size) }
        var buckets: [String: Int] = [:]
        for s in plan { buckets[s.destRelDir, default: 0] += 1 }

        return [
            "ok": true,
            "folderPath": folderPath,
            "totalItems": plan.count,
            "totalBytes": totalBytes,
            "buckets": buckets,
            "rules": rulesForFolder(folderPath),
            "steps": plan.prefix(300).map { s in
                [
                    "srcPath": s.srcPath,
                    "fileName": s.fileName,
                    "size": s.size,
                    "ruleName": s.ruleName,
                    "actionKind": s.actionKind,
                    "destRelDir": s.destRelDir
                ]
            }
        ]
    }

    static func apply(folderPath: String, adHocPreset: String? = nil, indexDB: IndexDB) -> [String: Any] {
        let plan = buildPlan(folderPath: folderPath, adHocPreset: adHocPreset)
        guard !plan.isEmpty else {
            return ["ok": true, "movedCount": 0, "trashedCount": 0, "undoStatus": PowerUndoManager.shared.statusDict()]
        }

        let fm = FileManager.default
        let volUUID = FSInspector.volumeUUID(for: folderPath)
        var movePairs: [(from: String, to: String)] = []
        var trashPairs: [(original: String, inTrash: String)] = []
        var affected: Set<String> = [(folderPath as NSString).standardizingPath]

        for step in plan {
            guard fm.fileExists(atPath: step.srcPath) else { continue }
            if step.actionKind == "trash" {
                var outTrash: NSURL?
                let srcURL = URL(fileURLWithPath: step.srcPath)
                if (try? fm.trashItem(at: srcURL, resultingItemURL: &outTrash)) != nil,
                   let tURL = outTrash as URL? {
                    trashPairs.append((original: step.srcPath, inTrash: tURL.path))
                    indexDB.removePaths([step.srcPath])
                } else {
                    let rec = PulseSystemCare.recycleURLsToTrash([srcURL])
                    if !rec.recycled.isEmpty {
                        trashPairs.append(contentsOf: rec.undoPairs)
                        indexDB.removePaths(rec.recycled)
                    }
                }
            } else {
                let dstDirURL = URL(fileURLWithPath: step.destDirPath, isDirectory: true)
                try? fm.createDirectory(at: dstDirURL, withIntermediateDirectories: true)
                let dstURL = FileOps.uniqueDestinationURL(in: dstDirURL, preferredName: step.fileName)
                if (try? fm.moveItem(atPath: step.srcPath, toPath: dstURL.path)) != nil {
                    movePairs.append((from: step.srcPath, to: dstURL.path))
                    indexDB.removePaths([step.srcPath])
                    if let info = FSInspector.inspect(dstURL) {
                        indexDB.upsertEntries([info], volumeUUID: volUUID, sync: plan.count <= 25)
                    }
                    affected.insert(dstDirURL.path)
                }
            }
        }

        var txSteps: [PowerUndoManager.Step] = []
        if !movePairs.isEmpty { txSteps.append(.movePairs(movePairs)) }
        if !trashPairs.isEmpty { txSteps.append(.trashedPairs(trashPairs)) }
        if !txSteps.isEmpty {
            PowerUndoManager.shared.push(PowerUndoManager.Transaction(
                label: "Organize '\((folderPath as NSString).lastPathComponent)' (\(movePairs.count + trashPairs.count) items)",
                steps: txSteps,
                affectedDirs: affected
            ))
        }

        return [
            "ok": true,
            "movedCount": movePairs.count,
            "trashedCount": trashPairs.count,
            "affectedDirs": Array(affected),
            "undoStatus": PowerUndoManager.shared.statusDict()
        ]
    }

    /// Event-driven auto-watch hook: runs ONLY when FSEvents/vnode fires on a folder whose rule has `autoWatch == true`.
    /// Zero background timers (`0.0%` idle CPU)!
    static func runAutoWatchIfConfigured(forChangedFolders paths: [String], indexDB: IndexDB) -> [String] {
        guard !paths.isEmpty else { return [] }
        let autoFolders = Set(loadAllRules().filter { $0.enabled && $0.autoWatch }.map { ($0.folderPath as NSString).standardizingPath })
        guard !autoFolders.isEmpty else { return [] }

        var touched: [String] = []
        for p in paths {
            let norm = (p as NSString).standardizingPath
            if autoFolders.contains(norm) {
                let res = apply(folderPath: norm, adHocPreset: nil, indexDB: indexDB)
                if ((res["movedCount"] as? Int) ?? 0) + ((res["trashedCount"] as? Int) ?? 0) > 0 {
                    touched.append(norm)
                }
            }
        }
        return touched
    }
}

// ============================================================================
// MARK: - 9. PRO TRANSFER PAUSE/RESUME/CONFLICT, 2-WAY SYNC & DRIVE BENCHMARK
// ============================================================================

final class PowerTransferController {
    static let shared = PowerTransferController()

    private let cond = NSCondition()
    private var paused = false
    private var cancelled = false

    func resetForNewJob() {
        cond.lock()
        paused = false
        cancelled = false
        cond.unlock()
    }

    func setPaused(_ p: Bool) {
        cond.lock()
        paused = p
        if !p { cond.broadcast() }
        cond.unlock()
    }

    func cancel() {
        cond.lock()
        cancelled = true
        paused = false
        cond.broadcast()
        cond.unlock()
    }

    var isPaused: Bool {
        cond.lock()
        defer { cond.unlock() }
        return paused
    }

    var isCancelled: Bool {
        cond.lock()
        defer { cond.unlock() }
        return cancelled
    }

    /// Non-throwing C-callback friendly pause/cancel gate: blocks while paused, returns `true` if cancelled.
    func waitIfPausedOrReturnCancelled() -> Bool {
        cond.lock()
        defer { cond.unlock() }
        while paused && !cancelled {
            cond.wait()
        }
        return cancelled
    }

    /// Blocks cleanly inside background transfer worker while paused; throws NSError code 499 if cancelled.
    func waitIfPausedOrThrowIfCancelled() throws {
        cond.lock()
        defer { cond.unlock() }
        while paused && !cancelled {
            cond.wait()
        }
        if cancelled {
            throw NSError(domain: "CanopyTransfer", code: 499, userInfo: [NSLocalizedDescriptionKey: "Transfer cancelled by user."])
        }
    }

    private static let serialDriveCacheLock = NSLock()
    private static var serialDriveCache: [String: Bool] = [:]

    /// Queries IOKit & DiskArbitration to distinguish Solid-State NVMe/USB4 SSDs (6-lane parallel kernel I/O)
    /// from Rotational spinning HDDs, SMB network shares, and Cloud fileprovider mounts (1-lane head-safe serial mode).
    static func prefersSerialDriveMode(for path: String) -> Bool {
        if FSInspector.isCloudPath(path) { return true }
        let u = URL(fileURLWithPath: path)
        let rv = try? u.resourceValues(forKeys: [.volumeURLKey, .volumeIsInternalKey, .volumeIsLocalKey])
        if rv?.volumeIsLocal == false { return true }

        let volURL = rv?.volume ?? u
        let volKey = volURL.path
        serialDriveCacheLock.lock()
        if let cached = serialDriveCache[volKey] {
            serialDriveCacheLock.unlock()
            return cached
        }
        serialDriveCacheLock.unlock()

        var isSerial = false
        if let session = DASessionCreate(kCFAllocatorDefault),
           let disk = DADiskCreateFromVolumePath(kCFAllocatorDefault, session, volURL as CFURL) {
            let ioMedia = DADiskCopyIOMedia(disk)
            var foundMediumType = false
            if ioMedia != 0 {
                defer { IOObjectRelease(ioMedia) }
                if let chars = IORegistryEntrySearchCFProperty(
                    ioMedia,
                    kIOServicePlane,
                    "Device Characteristics" as CFString,
                    kCFAllocatorDefault,
                    IOOptionBits(kIORegistryIterateRecursively | kIORegistryIterateParents)
                ) as? [String: Any],
                   let medium = (chars["Medium Type"] as? String)?.lowercased() {
                    foundMediumType = true
                    if medium.contains("rotational") {
                        isSerial = true
                    } else if medium.contains("solid state") {
                        isSerial = false
                    }
                }
            }
            if !foundMediumType && rv?.volumeIsInternal == false {
                if let desc = DADiskCopyDescription(disk) as? [String: Any] {
                    let bus = (desc[kDADiskDescriptionBusNameKey as String] as? String ?? "").lowercased()
                    let proto = (desc[kDADiskDescriptionDeviceProtocolKey as String] as? String ?? "").lowercased()
                    if bus.contains("usb") || proto.contains("usb") {
                        isSerial = true
                    }
                }
            }
        }

        serialDriveCacheLock.lock()
        serialDriveCache[volKey] = isSerial
        serialDriveCacheLock.unlock()
        return isSerial
    }

    static func preflightConflicts(sources: [String], destDirPath: String) -> [[String: Any]] {
        let fm = FileManager.default
        let destDir = URL(fileURLWithPath: destDirPath, isDirectory: true)
        var conflicts: [[String: Any]] = []

        for srcPath in sources {
            let src = URL(fileURLWithPath: srcPath)
            guard fm.fileExists(atPath: src.path) else { continue }
            let dst = destDir.appendingPathComponent(src.lastPathComponent)
            var srcDir: ObjCBool = false
            var dstDir: ObjCBool = false
            guard fm.fileExists(atPath: dst.path, isDirectory: &dstDir) else { continue }
            _ = fm.fileExists(atPath: src.path, isDirectory: &srcDir)
            if src.standardizedFileURL == dst.standardizedFileURL { continue }

            let srcRV = try? src.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
            let dstRV = try? dst.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
            let srcMtime = srcRV?.contentModificationDate?.timeIntervalSince1970 ?? 0
            let dstMtime = dstRV?.contentModificationDate?.timeIntervalSince1970 ?? 0

            conflicts.append([
                "name": src.lastPathComponent,
                "srcPath": src.path,
                "dstPath": dst.path,
                "srcIsDir": srcDir.boolValue,
                "dstIsDir": dstDir.boolValue,
                "srcSize": Int64(srcRV?.fileSize ?? 0),
                "dstSize": Int64(dstRV?.fileSize ?? 0),
                "srcMtime": srcMtime,
                "dstMtime": dstMtime,
                "relation": abs(srcMtime - dstMtime) <= 2.0 ? "same_time" : (srcMtime > dstMtime ? "src_newer" : "dst_newer")
            ])
        }
        return conflicts
    }
}

enum PowerSyncAndBench {
    /// Deep recursive 2-way folder sync preserving nested subfolder relative paths, optional SHA-256 verification, and 1-click Undo!
    static func syncFolderDiffs(
        pathA: String,
        pathB: String,
        direction: String, // "aToBMissing" | "aToBMissingAndNewer" | "bToAMissing" | "twoWayMerge"
        verifyChecksum: Bool,
        indexDB: IndexDB
    ) throws -> [String: Any] {
        let effectiveDirection = (direction == "twoWayNewer") ? "twoWayMerge" : direction
        let report = FileOps.compareFolders(pathA: pathA, pathB: pathB, deepByteCompare: false)
        let onlyInA = (report["onlyInA"] as? [[String: Any]]) ?? []
        let onlyInB = (report["onlyInB"] as? [[String: Any]]) ?? []
        let modified = (report["modified"] as? [[String: Any]]) ?? []

        let fm = FileManager.default
        var createdPaths: [String] = []
        var allWrittenPaths: [String] = []
        var replacedTrashPairs: [(original: String, inTrash: String)] = []
        var replacedCount = 0
        var verifiedCount = 0
        var affectedDirs: Set<String> = [pathA, pathB]

        func copyRelItem(rel: String, fromRoot: String, toRoot: String, allowReplace: Bool) throws {
            let srcURL = URL(fileURLWithPath: (fromRoot as NSString).appendingPathComponent(rel))
            let dstURL = URL(fileURLWithPath: (toRoot as NSString).appendingPathComponent(rel))
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: srcURL.path, isDirectory: &isDir) else { return }
            if isDir.boolValue {
                try fm.createDirectory(at: dstURL, withIntermediateDirectories: true)
                return
            }
            let dstParent = dstURL.deletingLastPathComponent()
            try fm.createDirectory(at: dstParent, withIntermediateDirectories: true)
            affectedDirs.insert(dstParent.path)

            var didReplace = false
            if fm.fileExists(atPath: dstURL.path) {
                guard allowReplace else { return }
                var outTrash: NSURL?
                if (try? fm.trashItem(at: dstURL, resultingItemURL: &outTrash)) != nil {
                    if let tURL = outTrash as URL? {
                        replacedTrashPairs.append((original: dstURL.path, inTrash: tURL.path))
                    }
                } else {
                    let rec = PulseSystemCare.recycleURLsToTrash([dstURL])
                    if rec.recycled.isEmpty {
                        throw NSError(domain: "CanopySync", code: 513, userInfo: [NSLocalizedDescriptionKey: rec.errors.first ?? "Could not recycle '\(dstURL.lastPathComponent)' before sync replace."])
                    }
                    replacedTrashPairs.append(contentsOf: rec.undoPairs)
                }
                didReplace = true
            }
            try FileOps.fastKernelCopyItem(from: srcURL, to: dstURL)
            if verifyChecksum {
                if PowerHashEngine.quickSHA256(srcURL.path) != PowerHashEngine.quickSHA256(dstURL.path) {
                    try? fm.removeItem(at: dstURL)
                    throw NSError(domain: "CanopySync", code: 500, userInfo: [NSLocalizedDescriptionKey: "Checksum verification failed for '\(rel)'."])
                }
                verifiedCount += 1
            }
            allWrittenPaths.append(dstURL.path)
            if didReplace { replacedCount += 1 }
            else { createdPaths.append(dstURL.path) }

            if let info = FSInspector.inspect(dstURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dstURL.path), sync: false)
            }
        }

        if ["aToBMissing", "aToBMissingAndNewer", "twoWayMerge"].contains(effectiveDirection) {
            for item in onlyInA {
                if let rel = item["rel"] as? String {
                    try copyRelItem(rel: rel, fromRoot: pathA, toRoot: pathB, allowReplace: false)
                }
            }
        }
        if ["bToAMissing", "twoWayMerge"].contains(effectiveDirection) {
            for item in onlyInB {
                if let rel = item["rel"] as? String {
                    try copyRelItem(rel: rel, fromRoot: pathB, toRoot: pathA, allowReplace: false)
                }
            }
        }
        if ["aToBMissingAndNewer", "twoWayMerge"].contains(effectiveDirection) {
            for item in modified {
                guard let rel = item["rel"] as? String else { continue }
                let newerSide = (item["newer"] as? String) ?? ""
                if newerSide == "A" {
                    try copyRelItem(rel: rel, fromRoot: pathA, toRoot: pathB, allowReplace: true)
                } else if newerSide == "B" && effectiveDirection == "twoWayMerge" {
                    try copyRelItem(rel: rel, fromRoot: pathB, toRoot: pathA, allowReplace: true)
                }
            }
        }

        if !allWrittenPaths.isEmpty || !replacedTrashPairs.isEmpty {
            var txSteps: [PowerUndoManager.Step] = []
            if !replacedTrashPairs.isEmpty {
                txSteps.append(.trashedPairs(replacedTrashPairs))
            }
            if !allWrittenPaths.isEmpty {
                txSteps.append(.createdPaths(allWrittenPaths, trashedHold: []))
            }
            PowerUndoManager.shared.push(PowerUndoManager.Transaction(
                label: "Sync Folders (\(allWrittenPaths.count) items)",
                steps: txSteps,
                affectedDirs: affectedDirs
            ))
        }

        return [
            "ok": true,
            "copiedCount": createdPaths.count,
            "replacedCount": replacedCount,
            "verifiedCount": verifiedCount,
            "affectedDirs": Array(affectedDirs),
            "undoStatus": PowerUndoManager.shared.statusDict()
        ]
    }

    /// Non-destructive 3-second Drive & Folder I/O Speed Benchmark (`F_NOCACHE` uncached sequential R/W + small-file ops + dir list latency)
    static func runDriveSpeedBenchmark(targetPath: String, megabytes: Int = 48) -> [String: Any] {
        let fm = FileManager.default
        var isDir: ObjCBool = false
        let baseDir: String
        if fm.fileExists(atPath: targetPath, isDirectory: &isDir) && isDir.boolValue && fm.isWritableFile(atPath: targetPath) && !FSInspector.isCloudPath(targetPath) {
            baseDir = targetPath
        } else {
            baseDir = NSTemporaryDirectory()
        }

        let benchDir = (baseDir as NSString).appendingPathComponent(".canopy_speedbench_\(UUID().uuidString.prefix(8))")
        do {
            try fm.createDirectory(atPath: benchDir, withIntermediateDirectories: true)
        } catch {
            return ["ok": false, "error": "Volume '\((targetPath as NSString).lastPathComponent)' is read-only or requires permission."]
        }
        defer { try? fm.removeItem(atPath: benchDir) }

        let clampedMB = max(16, min(128, megabytes))
        let blockSize = 1024 * 1024
        var block = Data(count: blockSize)
        block.withUnsafeMutableBytes { buf in
            if let p = buf.bindMemory(to: UInt64.self).baseAddress {
                for i in 0..<(blockSize / 8) {
                    p[i] = UInt64(i) &* 0x9E3779B97F4A7C15
                }
            }
        }

        let seqFile = (benchDir as NSString).appendingPathComponent("seq_test.bin")

        // 1. Sequential Uncached Write
        let writeStart = CFAbsoluteTimeGetCurrent()
        let wfd = Darwin.open(seqFile, O_CREAT | O_WRONLY | O_TRUNC, 0o600)
        guard wfd >= 0 else {
            return ["ok": false, "error": "Could not create benchmark scratch file."]
        }
        _ = fcntl(wfd, F_NOCACHE, 1)
        var writtenBytes: Int64 = 0
        block.withUnsafeBytes { raw in
            if let base = raw.baseAddress {
                for _ in 0..<clampedMB {
                    let w = Darwin.write(wfd, base, blockSize)
                    if w > 0 { writtenBytes += Int64(w) }
                }
            }
        }
        _ = fsync(wfd)
        Darwin.close(wfd)
        let writeElapsed = max(0.002, CFAbsoluteTimeGetCurrent() - writeStart)
        let writeMBps = (Double(writtenBytes) / (1024.0 * 1024.0)) / writeElapsed

        // 2. Sequential Uncached Read
        let readStart = CFAbsoluteTimeGetCurrent()
        let rfd = Darwin.open(seqFile, O_RDONLY)
        var readBytes: Int64 = 0
        if rfd >= 0 {
            _ = fcntl(rfd, F_NOCACHE, 1)
            var rbuf = [UInt8](repeating: 0, count: blockSize)
            rbuf.withUnsafeMutableBytes { raw in
                if let base = raw.baseAddress {
                    while true {
                        let r = Darwin.read(rfd, base, blockSize)
                        if r <= 0 { break }
                        readBytes += Int64(r)
                    }
                }
            }
            Darwin.close(rfd)
        }
        let readElapsed = max(0.002, CFAbsoluteTimeGetCurrent() - readStart)
        let readMBps = (Double(readBytes) / (1024.0 * 1024.0)) / readElapsed
        try? fm.removeItem(atPath: seqFile)

        // 3. Small-File Metadata Burst (240 files create + write + stat)
        let smallDir = (benchDir as NSString).appendingPathComponent("small")
        try? fm.createDirectory(atPath: smallDir, withIntermediateDirectories: true)
        let smallCount = 240
        var tinyPayload = [UInt8](repeating: 0x42, count: 512)
        let smallStart = CFAbsoluteTimeGetCurrent()
        for idx in 0..<smallCount {
            let sp = "\(smallDir)/f_\(idx).dat"
            let fd = Darwin.open(sp, O_CREAT | O_WRONLY | O_TRUNC, 0o600)
            if fd >= 0 {
                _ = Darwin.write(fd, &tinyPayload, 512)
                Darwin.close(fd)
            }
        }
        let smallCreateElapsed = max(0.001, CFAbsoluteTimeGetCurrent() - smallStart)
        let smallFilesPerSec = Int(round(Double(smallCount) / smallCreateElapsed))

        // 4. Directory Listing Latency (extrapolated & actual)
        let listStart = CFAbsoluteTimeGetCurrent()
        let listed = (try? fm.contentsOfDirectory(atPath: smallDir))?.count ?? 0
        let listMs = (CFAbsoluteTimeGetCurrent() - listStart) * 1000.0
        let est10kMs = round(max(0.4, (listMs / Double(max(1, listed))) * 10_000.0) * 10.0) / 10.0

        let isSerialRecommended = PowerTransferController.prefersSerialDriveMode(for: baseDir) || writeMBps < 180
        let tierLabel: String
        if readMBps >= 2200 {
            tierLabel = "Ultra NVMe Fabric · Ready for 8K RAW & Multi-Stream ProRes 4444"
        } else if readMBps >= 700 {
            tierLabel = "High-Speed External SSD · Ready for 4K ProRes 422 HQ Editing"
        } else if readMBps >= 200 {
            tierLabel = "Standard SATA / USB 3 SSD · Parallel Copy Enabled"
        } else {
            tierLabel = "Rotational HDD / USB Bus · Canopy Serial Head-Safe Copy Active"
        }

        return [
            "ok": true,
            "testedPath": baseDir,
            "volumeName": baseDir == "/" ? "Macintosh HD" : (URL(fileURLWithPath: baseDir).lastPathComponent),
            "writeMBps": round(writeMBps * 10.0) / 10.0,
            "readMBps": round(readMBps * 10.0) / 10.0,
            "smallFilesPerSec": smallFilesPerSec,
            "list240Ms": round(listMs * 100.0) / 100.0,
            "est10kListMs": est10kMs,
            "serialModeRecommended": isSerialRecommended,
            "tierLabel": tierLabel
        ]
    }
}
