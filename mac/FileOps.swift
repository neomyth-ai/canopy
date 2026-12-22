import Cocoa
import CryptoKit
import UniformTypeIdentifiers
import AVFoundation
import PDFKit
import ImageIO

enum FileOps {
    static let transferQueue = DispatchQueue(label: "app.canopy.browser.transfer", qos: .userInitiated)

    private static let activeTransferLock = NSLock()
    private static var activeTransferDirs: [String: Int] = [:]

    static func beginActiveTransfer(in dirPath: String) {
        let norm = (dirPath as NSString).standardizingPath
        guard !norm.isEmpty else { return }
        activeTransferLock.lock()
        activeTransferDirs[norm, default: 0] += 1
        activeTransferLock.unlock()
    }

    static func endActiveTransfer(in dirPath: String) {
        let norm = (dirPath as NSString).standardizingPath
        guard !norm.isEmpty else { return }
        activeTransferLock.lock()
        if let cur = activeTransferDirs[norm] {
            if cur <= 1 { activeTransferDirs.removeValue(forKey: norm) }
            else { activeTransferDirs[norm] = cur - 1 }
        }
        activeTransferLock.unlock()
    }

    static func isActivelyTransferring(in folderPath: String) -> Bool {
        let norm = (folderPath as NSString).standardizingPath
        activeTransferLock.lock()
        defer { activeTransferLock.unlock() }
        if activeTransferDirs.isEmpty { return false }
        if activeTransferDirs[norm] != nil { return true }
        for active in activeTransferDirs.keys {
            if norm.hasPrefix(active + "/") || active.hasPrefix(norm + "/") {
                return true
            }
        }
        return false
    }

    /// Ultra-fast single-item kernel clone/copy helper used by 2-Way Folder Sync & utility engines.
    static func fastKernelCopyItem(from src: URL, to dst: URL) throws {
        if Darwin.clonefile(src.path, dst.path, UInt32(CLONE_NOFOLLOW)) == 0 {
            return
        }
        let rv = try? src.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey, .isSymbolicLinkKey])
        let isPlainDir = (rv?.isDirectory ?? false) && !(rv?.isPackage ?? false) && !(rv?.isSymbolicLink ?? false)
        let isPkgOrLink = (rv?.isPackage ?? false) || (rv?.isSymbolicLink ?? false)
        if !isPlainDir && !isPkgOrLink {
            if Darwin.copyfile(src.path, dst.path, nil, copyfile_flags_t(COPYFILE_ALL | COPYFILE_CLONE)) == 0 {
                return
            }
        }
        try FileManager.default.copyItem(at: src, to: dst)
    }

    /// Lists a real directory, a virtual tag view (`__TAG__/Purple`), a virtual recents view (`__SPECIAL__/recents`),
    /// or falls back to offline SQLite cache if an external drive is currently unplugged!
    static func listDirectory(
        path: String,
        showHidden: Bool,
        calculateSizes: Bool = false,
        indexDB: IndexDB,
        onAsyncGitStatus: ((String, [String: Any]) -> Void)? = nil,
        onAsyncFolderSizes: @escaping (String, [[String: Any]]) -> Void
    ) -> [String: Any] {
        let fm = FileManager.default

        // 1. Virtual Recents card
        if path == "__SPECIAL__/recents" {
            let entries = indexDB.queryRecentFiles(limit: 180)
            return [
                "path": path,
                "name": "Recents",
                "isVirtual": true,
                "isOffline": false,
                "volumeName": "Mac",
                "entries": entries.map { $0.toDict() }
            ]
        }

        // 2. Virtual Finder Tag card (__TAG__/Red, __TAG__/Purple, etc.)
        if path.hasPrefix("__TAG__/") {
            let tag = String(path.dropFirst("__TAG__/".count))
            var byPath: [String: FileEntryInfo] = [:]
            for e in indexDB.queryByTag(tag, limit: 250) {
                byPath[e.path] = e
            }
            // Supplement with live Spotlight query for tagged items not yet crawled
            let task = Process()
            task.executableURL = URL(fileURLWithPath: "/usr/bin/mdfind")
            task.arguments = ["kMDItemUserTags == '\(tag)' || kMDItemUserTags == '\(tag)\n*'"]
            let pipe = Pipe()
            task.standardOutput = pipe
            task.standardError = Pipe()
            if (try? task.run()) != nil {
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                task.waitUntilExit()
                if let str = String(data: data, encoding: .utf8) {
                    for line in str.split(separator: "\n").prefix(200) {
                        let p = String(line)
                        if byPath[p] == nil, let info = FSInspector.inspect(URL(fileURLWithPath: p)) {
                            byPath[p] = info
                        }
                    }
                }
            }
            let sorted = byPath.values.sorted {
                if $0.isDir != $1.isDir { return $0.isDir && !$1.isDir }
                return $0.name.localizedStandardCompare($1.name) == .orderedAscending
            }
            return [
                "path": path,
                "name": "Tag: \(tag)",
                "isVirtual": true,
                "isOffline": false,
                "volumeName": "Finder Tag",
                "entries": sorted.map { $0.toDict() }
            ]
        }

        // 2b. Virtual Archive-as-Folder browsing (ZIP, TAR, TGZ, 7z, RAR, ISO, XAR — zero full extraction!)
        if let arcPlace = PowerArchiveEngine.locate(path) {
            return PowerArchiveEngine.listArchiveDirectory(place: arcPlace, showHidden: showHidden)
        }

        // 3. Real directory (online) vs Unplugged External HDD (offline SQLite cache) vs Deleted Folder
        var isDirObj: ObjCBool = false
        let exists = fm.fileExists(atPath: path, isDirectory: &isDirObj)
        if !exists {
            if !FSInspector.isVolumeMounted(for: path) {
                let offline = indexDB.listOfflineDirectory(path: path)
                return [
                    "path": path,
                    "name": (path as NSString).lastPathComponent,
                    "isVirtual": false,
                    "isOffline": true,
                    "volumeName": offline.volumeName,
                    "entries": offline.entries.map { $0.toDict() }
                ]
            } else {
                indexDB.removePaths([path])
                return [
                    "path": path,
                    "name": (path as NSString).lastPathComponent,
                    "isVirtual": false,
                    "isOffline": false,
                    "isMissing": true,
                    "error": "Folder was moved or deleted",
                    "entries": []
                ]
            }
        }

        let dirURL = URL(fileURLWithPath: path, isDirectory: true)
        let opts: FileManager.DirectoryEnumerationOptions = showHidden ? [] : [.skipsHiddenFiles]
        let urls: [URL]
        do {
            urls = try fm.contentsOfDirectory(at: dirURL, includingPropertiesForKeys: FSInspector.directoryResourceKeys(forPath: path), options: opts)
        } catch {
            return [
                "path": path,
                "name": dirURL.lastPathComponent.isEmpty ? path : dirURL.lastPathComponent,
                "error": error.localizedDescription,
                "isOffline": false,
                "entries": []
            ]
        }

        let cachedMetrics = indexDB.cachedFolderMetrics(parentPath: path)
        var infos: [FileEntryInfo] = []
        infos.reserveCapacity(urls.count)
        var uncachedDirs: [String] = []

        autoreleasepool {
            for u in urls {
                if !showHidden && u.lastPathComponent == ".DS_Store" { continue }
                let cm = cachedMetrics[u.path]
                if let info = FSInspector.inspect(u, cachedSize: cm?.calcSize ?? -1, cachedChildren: cm?.childCount ?? -1) {
                    infos.append(info)
                    if calculateSizes && info.isDir && info.calcSize < 0 && !FSInspector.isCloudPath(u.path) {
                        uncachedDirs.append(u.path)
                    }
                }
            }
        }

        infos.sort {
            if $0.isDir != $1.isDir { return $0.isDir && !$1.isDir }
            return $0.name.localizedStandardCompare($1.name) == .orderedAscending
        }

        // Persist directory listing into SQLite index asynchronously (diff-only; zero churn on unchanged files)
        let volUUID = FSInspector.volumeUUID(for: path)
        indexDB.upsertEntries(infos, volumeUUID: volUUID, replaceParent: path)
        indexDB.updateFolderMetrics(
            path: path,
            calcSize: infos.reduce(0) { $0 + (!$1.isDir && $1.size > 0 ? $1.size : 0) },
            childCount: infos.count
        )

        // Only compute recursive subfolder sizes when explicitly opted-in (Finder parity; serialized on 1 background queue!)
        if calculateSizes && !uncachedDirs.isEmpty {
            let dirsToCalc = Array(uncachedDirs.prefix(16))
            var updates: [[String: Any]] = []
            let totalCount = dirsToCalc.count
            var finished = 0
            let lock = NSLock()
            for dp in dirsToCalc {
                indexDB.computeFolderSizeAsync(path: dp) { sz, cc in
                    var readyBatch: [[String: Any]]? = nil
                    lock.lock()
                    if sz >= 0 {
                        updates.append(["path": dp, "calcSize": sz, "childCount": cc])
                    }
                    finished += 1
                    if finished == totalCount && !updates.isEmpty {
                        readyBatch = updates
                    }
                    lock.unlock()
                    if let b = readyBatch {
                        onAsyncFolderSizes(path, b)
                    }
                }
            }
        }

        return [
            "path": path,
            "name": path == "/" ? "Macintosh HD" : dirURL.lastPathComponent,
            "isVirtual": false,
            "isOffline": false,
            "gitStatus": PowerGitEngine.fastOrDeferredGitStatus(forDirectory: path, maxInlineWaitMs: 120, onDeferred: onAsyncGitStatus),
            "entries": infos.map { $0.toDict() }
        ]
    }

    static func uniqueDestinationURL(in destDir: URL, preferredName: String) -> URL {
        let fm = FileManager.default
        let initial = destDir.appendingPathComponent(preferredName)
        if !fm.fileExists(atPath: initial.path) { return initial }

        let ns = preferredName as NSString
        let ext = ns.pathExtension
        let stem = ext.isEmpty ? preferredName : ns.deletingPathExtension
        var idx = 2
        while true {
            let candidateName = ext.isEmpty ? "\(stem) (\(idx))" : "\(stem) (\(idx)).\(ext)"
            let candidate = destDir.appendingPathComponent(candidateName)
            if !fm.fileExists(atPath: candidate.path) { return candidate }
            idx += 1
        }
    }

    static func createFolder(parentPath: String, name: String, indexDB: IndexDB, recordUndo: Bool = true) throws -> [String: Any] {
        let parent = URL(fileURLWithPath: parentPath, isDirectory: true)
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "/", with: "-")
        let target = uniqueDestinationURL(in: parent, preferredName: clean.isEmpty ? "Untitled Folder" : clean)
        try FileManager.default.createDirectory(at: target, withIntermediateDirectories: false)
        if recordUndo {
            PowerUndoManager.shared.recordCreated(label: "New Folder '\(target.lastPathComponent)'", paths: [target.path])
        }
        if let info = FSInspector.inspect(target, cachedSize: 0, cachedChildren: 0) {
            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: target.path), sync: true)
            return info.toDict()
        }
        return ["path": target.path, "name": target.lastPathComponent, "isDir": true]
    }

    static func renameItem(path: String, newName: String, indexDB: IndexDB) throws -> [String: Any] {
        let fm = FileManager.default
        let src = URL(fileURLWithPath: path)
        let clean = newName.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "/", with: "-")
        guard !clean.isEmpty else {
            throw NSError(domain: "Canopy", code: 400, userInfo: [NSLocalizedDescriptionKey: "Name cannot be empty."])
        }
        let dst = src.deletingLastPathComponent().appendingPathComponent(clean)
        if dst.path == src.path {
            return ["path": src.path, "name": src.lastPathComponent]
        }
        if fm.fileExists(atPath: dst.path) {
            throw NSError(domain: "Canopy", code: 409, userInfo: [NSLocalizedDescriptionKey: "An item named '\(clean)' already exists."])
        }
        try fm.moveItem(at: src, to: dst)
        PowerUndoManager.shared.recordMove(label: "Rename '\(src.lastPathComponent)' → '\(dst.lastPathComponent)'", pairs: [(from: src.path, to: dst.path)])
        PowerGitEngine.invalidateCache()
        indexDB.removePaths([src.path])
        if let info = FSInspector.inspect(dst) {
            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dst.path), sync: true)
            return info.toDict()
        }
        return ["path": dst.path, "name": dst.lastPathComponent]
    }

    static func duplicateItems(paths: [String], indexDB: IndexDB) throws -> [[String: Any]] {
        let fm = FileManager.default
        var created: [[String: Any]] = []
        var createdPaths: [String] = []
        for p in paths {
            let src = URL(fileURLWithPath: p)
            guard fm.fileExists(atPath: src.path) else { continue }
            let ext = src.pathExtension
            let stem = ext.isEmpty ? src.lastPathComponent : src.deletingPathExtension().lastPathComponent
            let copyBase = ext.isEmpty ? "\(stem) copy" : "\(stem) copy.\(ext)"
            let dst = uniqueDestinationURL(in: src.deletingLastPathComponent(), preferredName: copyBase)
            try fm.copyItem(at: src, to: dst)
            createdPaths.append(dst.path)
            if let info = FSInspector.inspect(dst) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dst.path))
                created.append(info.toDict())
            }
        }
        if !createdPaths.isEmpty {
            PowerUndoManager.shared.recordCreated(label: "Duplicate (\(createdPaths.count) item\(createdPaths.count == 1 ? "" : "s"))", paths: createdPaths)
            PowerGitEngine.invalidateCache()
        }
        return created
    }

    static func trashItems(paths: [String], indexDB: IndexDB) throws -> [String] {
        let fm = FileManager.default
        let existingURLs = paths.map { URL(fileURLWithPath: $0) }.filter { fm.fileExists(atPath: $0.path) }
        guard !existingURLs.isEmpty else { return [] }

        var trashedOrig: [String] = []
        var undoPairs: [(original: String, inTrash: String)] = []
        var fallbackURLs: [URL] = []

        for u in existingURLs {
            var outTrash: NSURL?
            if (try? fm.trashItem(at: u, resultingItemURL: &outTrash)) != nil {
                trashedOrig.append(u.path)
                if let tURL = outTrash as URL? {
                    undoPairs.append((original: u.path, inTrash: tURL.path))
                }
            } else {
                fallbackURLs.append(u)
            }
        }

        if !fallbackURLs.isEmpty {
            let res = PulseSystemCare.recycleURLsToTrash(fallbackURLs)
            trashedOrig.append(contentsOf: res.recycled)
            undoPairs.append(contentsOf: res.undoPairs)
            if trashedOrig.isEmpty, let firstErr = res.errors.first {
                throw NSError(domain: "CanopyTrash", code: 513, userInfo: [NSLocalizedDescriptionKey: firstErr])
            }
        }

        if !trashedOrig.isEmpty {
            indexDB.removePaths(trashedOrig)
            PowerGitEngine.invalidateCache()
        }
        if !undoPairs.isEmpty {
            PowerUndoManager.shared.recordTrashed(
                label: "Trash \(undoPairs.count) item\(undoPairs.count == 1 ? "" : "s")",
                pairs: undoPairs
            )
        }
        return trashedOrig
    }

    /// Fast pre-scan of byte totals across sources so Copy & Cross-Volume Move display smooth 0% -> 100% progress & MB/s speed.
    private static func estimateTransferBytes(sources: [String]) -> Int64 {
        let fm = FileManager.default
        var total: Int64 = 0
        var budget = 4_000
        for p in sources where budget > 0 {
            let u = URL(fileURLWithPath: p)
            guard let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey, .fileSizeKey]) else { continue }
            if (rv.isDirectory ?? false) && !(rv.isPackage ?? false) {
                if let enumerator = fm.enumerator(at: u, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey], options: [.skipsHiddenFiles]) {
                    for case let child as URL in enumerator {
                        budget -= 1
                        if budget <= 0 { break }
                        if let crv = try? child.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey]), !(crv.isDirectory ?? false) {
                            total += Int64(crv.fileSize ?? 0)
                        }
                    }
                }
            } else {
                total += Int64(rv.fileSize ?? 0)
                budget -= 1
            }
        }
        return total
    }

    private final class KernelCopyProgressBox {
        var lastCopied: off_t = 0
        var wasCancelled = false
        let onDelta: (Int64) -> Void

        init(onDelta: @escaping (Int64) -> Void) {
            self.onDelta = onDelta
        }
    }

    private static let kernelCopyStatusCallback: copyfile_callback_t = { what, stage, state, _, _, ctx in
        guard let ctx = ctx else { return COPYFILE_CONTINUE }
        let box = Unmanaged<KernelCopyProgressBox>.fromOpaque(ctx).takeUnretainedValue()
        if PowerTransferController.shared.waitIfPausedOrReturnCancelled() {
            box.wasCancelled = true
            return COPYFILE_QUIT
        }
        if what == COPYFILE_COPY_DATA && (stage == COPYFILE_PROGRESS || stage == COPYFILE_FINISH), let state = state {
            var copied: off_t = 0
            if copyfile_state_get(state, UInt32(COPYFILE_STATE_COPIED), &copied) == 0 {
                let delta = Int64(copied - box.lastCopied)
                if delta > 0 {
                    box.lastCopied = copied
                    box.onDelta(delta)
                }
            }
        }
        return COPYFILE_CONTINUE
    }

    private struct ParallelFileCopyUnit {
        let src: URL
        let dst: URL
        let size: Int64
        let displayName: String
        let itemIndex: Int
    }

    /// Kernel-accelerated APFS `clonefile()` + 6-Lane Parallel `<copyfile.h>` engine with Pause/Resume, Cancel,
    /// SHA-256 Byte-Verify, Resumable `.canopy-part` fallback, and IOKit HDD Head-Safe Serial Mode!
    /// conflictPolicy: "keepBoth" (default) | "replace" | "skip" | "merge"
    static func transferItems(
        sources rawSources: [String],
        destDirPath: String,
        mode rawMode: String,
        conflictPolicy: String,
        verifyChecksum: Bool = false,
        indexDB: IndexDB,
        onProgress: @escaping ([String: Any]) -> Void,
        completion: @escaping (Result<[[String: Any]], Error>) -> Void
    ) {
        transferQueue.async {
            PowerTransferController.shared.resetForNewJob()
            let hadArchiveVirtual = rawSources.contains { PowerArchiveEngine.locate($0)?.innerPath.isEmpty == false }
            let sources = PowerArchiveEngine.materializePathsIfNeeded(rawSources)
            let mode = hadArchiveVirtual ? "copy" : rawMode

            let fm = FileManager.default
            let destDir = URL(fileURLWithPath: destDirPath, isDirectory: true)
            let destName = destDir.lastPathComponent.isEmpty ? destDir.path : destDir.lastPathComponent

            beginActiveTransfer(in: destDir.path)
            defer { endActiveTransfer(in: destDir.path) }

            let destIsSerial = PowerTransferController.prefersSerialDriveMode(for: destDir.path)
            let srcHasSerial = sources.contains { PowerTransferController.prefersSerialDriveMode(for: $0) }
            let isSerialDrive = destIsSerial || srcHasSerial
            let destIsCloud = FSInspector.isCloudPath(destDir.path)

            var results: [[String: Any]] = []
            var inspectedBatch: [FileEntryInfo] = []
            var finalizedTargets: [URL] = []
            var pendingMoveSourceDeletions: [URL] = []
            var pendingMergeCleanups: [URL] = []
            var undoMoves: [(from: String, to: String)] = []
            var undoCopies: [String] = []
            var undoReplacedTrashPairs: [(original: String, inTrash: String)] = []
            var removedIndexPaths: [String] = []

            let totalCount = sources.count
            let destVolUUID = FSInspector.volumeUUID(for: destDir.path)
            let destSupportsClone = ((try? destDir.resourceValues(forKeys: [.volumeSupportsFileCloningKey]))?.volumeSupportsFileCloning ?? false) && !destIsCloud
            let totalBytes = max(1, estimateTransferBytes(sources: sources))

            let progressLock = NSLock()
            var copiedBytesSoFar: Int64 = 0
            let startTime = CFAbsoluteTimeGetCurrent()
            var lastEmitTime: CFAbsoluteTime = 0
            var usedCloneCount = 0
            var parallelUnits: [ParallelFileCopyUnit] = []
            var engineLabel = isSerialDrive ? "Head-Safe Serial" : "6-Lane SSD Kernel"

            let emitLiveProgress: (String, Int, Bool) -> Void = { currentName, itemIdx, force in
                progressLock.lock()
                let now = CFAbsoluteTimeGetCurrent()
                if !force && (now - lastEmitTime) < 0.050 {
                    progressLock.unlock()
                    return
                }
                lastEmitTime = now
                let curCopied = copiedBytesSoFar
                let curEngine = engineLabel
                progressLock.unlock()

                let elapsed = max(0.005, now - startTime)
                let mbps = (Double(curCopied) / (1024.0 * 1024.0)) / elapsed
                let bytePct = Int(min(99, max(2, round((Double(curCopied) / Double(totalBytes)) * 100.0))))
                let itemPct = Int(min(99, max(2, round((Double(max(0, itemIdx - 1)) / Double(max(1, totalCount))) * 100.0))))
                let pct = totalBytes > 64 * 1024 ? bytePct : itemPct
                onProgress([
                    "active": true,
                    "paused": PowerTransferController.shared.isPaused,
                    "serialMode": isSerialDrive,
                    "engineLabel": curEngine,
                    "verifyChecksum": verifyChecksum,
                    "mode": mode,
                    "current": currentName,
                    "destName": destName,
                    "index": itemIdx,
                    "total": totalCount,
                    "copiedBytes": curCopied,
                    "totalBytes": totalBytes,
                    "percent": pct,
                    "speedMBps": round(mbps * 10.0) / 10.0
                ])
            }

            let addCopiedDelta: (Int64, String, Int, Bool) -> Void = { delta, name, idx, force in
                if delta > 0 {
                    progressLock.lock()
                    copiedBytesSoFar += delta
                    progressLock.unlock()
                }
                emitLiveProgress(name, idx, force)
            }

            do {
                var isDestDir: ObjCBool = false
                guard fm.fileExists(atPath: destDir.path, isDirectory: &isDestDir), isDestDir.boolValue else {
                    throw NSError(domain: "Canopy", code: 404, userInfo: [
                        NSLocalizedDescriptionKey: "Destination folder '\(destName)' no longer exists."
                    ])
                }

                for (idx, srcPath) in sources.enumerated() {
                    try PowerTransferController.shared.waitIfPausedOrThrowIfCancelled()
                    let src = URL(fileURLWithPath: srcPath)
                    guard fm.fileExists(atPath: src.path) else { continue }
                    if destDir.path == src.path || destDir.path.hasPrefix(src.path + "/") {
                        throw NSError(domain: "Canopy", code: 422, userInfo: [
                            NSLocalizedDescriptionKey: "Cannot \(mode) '\(src.lastPathComponent)' into itself."
                        ])
                    }
                    if mode == "move" && src.deletingLastPathComponent().path == destDir.path {
                        continue
                    }

                    let itemIndex = idx + 1
                    let itemName = src.lastPathComponent

                    var target = destDir.appendingPathComponent(itemName)
                    var srcIsDir: ObjCBool = false
                    var dstIsDir: ObjCBool = false
                    _ = fm.fileExists(atPath: src.path, isDirectory: &srcIsDir)
                    let dstExists = fm.fileExists(atPath: target.path, isDirectory: &dstIsDir)
                    let itemSize: Int64
                    if srcIsDir.boolValue {
                        itemSize = max(0, estimateTransferBytes(sources: [src.path]))
                    } else {
                        itemSize = Int64((try? src.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
                    }

                    let srcVolUUID = FSInspector.volumeUUID(for: src.path)
                    let sameVolume = (srcVolUUID == destVolUUID)

                    if dstExists {
                        if conflictPolicy == "skip" {
                            addCopiedDelta(itemSize, itemName, itemIndex, false)
                            continue
                        } else if conflictPolicy == "merge" && srcIsDir.boolValue && dstIsDir.boolValue {
                            emitLiveProgress(itemName, itemIndex, true)
                            try planMergeDirectory(
                                from: src,
                                into: target,
                                move: mode == "move",
                                sameVolume: sameVolume,
                                canClone: sameVolume && destSupportsClone && !FSInspector.isCloudPath(src.path),
                                verifyChecksum: verifyChecksum,
                                itemIndex: itemIndex,
                                units: &parallelUnits,
                                pendingMoveRemovals: &pendingMoveSourceDeletions,
                                pendingMergeDirCleanups: &pendingMergeCleanups,
                                undoMoves: &undoMoves,
                                undoCopies: &undoCopies,
                                onImmediateDelta: { d in addCopiedDelta(d, itemName, itemIndex, false) }
                            )
                            finalizedTargets.append(target)
                            if mode == "move" { removedIndexPaths.append(src.path) }
                            continue
                        } else if conflictPolicy == "replace" {
                            var outTrash: NSURL?
                            if (try? fm.trashItem(at: target, resultingItemURL: &outTrash)) != nil {
                                if let tURL = outTrash as URL? {
                                    undoReplacedTrashPairs.append((original: target.path, inTrash: tURL.path))
                                }
                            } else {
                                let rec = PulseSystemCare.recycleURLsToTrash([target])
                                if rec.recycled.isEmpty {
                                    throw NSError(domain: "CanopyTransfer", code: 513, userInfo: [
                                        NSLocalizedDescriptionKey: rec.errors.first ?? "Could not move existing '\(target.lastPathComponent)' to Trash before replacing."
                                    ])
                                }
                                undoReplacedTrashPairs.append(contentsOf: rec.undoPairs)
                            }
                        } else {
                            target = uniqueDestinationURL(in: destDir, preferredName: itemName)
                        }
                    }

                    // FAST-PATH 1: Same-volume atomic rename for Move
                    if mode == "move" && sameVolume && !verifyChecksum {
                        try fm.moveItem(at: src, to: target)
                        undoMoves.append((from: src.path, to: target.path))
                        removedIndexPaths.append(src.path)
                        finalizedTargets.append(target)
                        addCopiedDelta(itemSize, itemName, itemIndex, false)
                        continue
                    }

                    // FAST-PATH 2: Same-volume APFS Instant O(1) Copy-on-Write (`clonefile`) for files AND entire directory trees!
                    if sameVolume && destSupportsClone && !FSInspector.isCloudPath(src.path) {
                        if Darwin.clonefile(src.path, target.path, UInt32(CLONE_NOFOLLOW)) == 0 {
                            progressLock.lock()
                            usedCloneCount += 1
                            engineLabel = "APFS Instant Clone"
                            progressLock.unlock()

                            if verifyChecksum {
                                try verifyClonedOrCopiedTree(from: src, to: target)
                            }
                            if mode == "move" {
                                try fm.removeItem(at: src)
                                undoMoves.append((from: src.path, to: target.path))
                                removedIndexPaths.append(src.path)
                            } else {
                                undoCopies.append(target.path)
                            }
                            finalizedTargets.append(target)
                            addCopiedDelta(itemSize, itemName, itemIndex, false)
                            continue
                        }
                    }

                    // FAST-PATH 3: Plan files & folders for 6-Lane Parallel SSD Kernel `<copyfile.h>` (or 1-Lane Serial HDD/Cloud)
                    emitLiveProgress(itemName, itemIndex, idx == 0)
                    try planCopyTree(
                        from: src,
                        to: target,
                        itemIndex: itemIndex,
                        verifyChecksum: verifyChecksum,
                        units: &parallelUnits,
                        onImmediateDelta: { d in addCopiedDelta(d, itemName, itemIndex, false) }
                    )
                    finalizedTargets.append(target)
                    if mode == "move" {
                        pendingMoveSourceDeletions.append(src)
                        undoMoves.append((from: src.path, to: target.path))
                        removedIndexPaths.append(src.path)
                    } else {
                        undoCopies.append(target.path)
                    }
                }

                // Execute planned regular-file copies across bounded multi-lane SSD worker pool (or 1 serial lane on HDD/Cloud)
                if !parallelUnits.isEmpty {
                    let laneCount = isSerialDrive ? 1 : min(6, max(1, parallelUnits.count))
                    progressLock.lock()
                    engineLabel = isSerialDrive ? "Head-Safe Serial" : (laneCount > 1 ? "\(laneCount)-Lane SSD Kernel" : "SSD Kernel Stream")
                    progressLock.unlock()

                    let opQueue = OperationQueue()
                    opQueue.name = "app.canopy.browser.transfer.pool"
                    opQueue.qualityOfService = .userInitiated
                    opQueue.maxConcurrentOperationCount = laneCount

                    let errLock = NSLock()
                    var firstError: Error?

                    for unit in parallelUnits {
                        opQueue.addOperation {
                            errLock.lock()
                            let abortNow = (firstError != nil)
                            errLock.unlock()
                            if abortNow || PowerTransferController.shared.isCancelled { return }

                            autoreleasepool {
                                do {
                                    try copySingleFileKernel(
                                        from: unit.src,
                                        to: unit.dst,
                                        expectedSize: unit.size,
                                        verifyChecksum: verifyChecksum
                                    ) { delta in
                                        addCopiedDelta(delta, unit.displayName, unit.itemIndex, false)
                                    }
                                } catch {
                                    errLock.lock()
                                    if firstError == nil { firstError = error }
                                    errLock.unlock()
                                    opQueue.cancelAllOperations()
                                }
                            }
                        }
                    }
                    opQueue.waitUntilAllOperationsAreFinished()
                    if let err = firstError {
                        throw err
                    }
                }

                // Only delete cross-volume move sources AFTER every copied byte & optional SHA-256 verification succeeded!
                for srcToRemove in pendingMoveSourceDeletions {
                    try? fm.removeItem(at: srcToRemove)
                }
                for dirToPrune in pendingMergeCleanups.reversed() {
                    if let rem = try? fm.contentsOfDirectory(atPath: dirToPrune.path), rem.isEmpty {
                        try? fm.removeItem(at: dirToPrune)
                    }
                }

                // Single batched SQLite metadata update at end of transfer (zero per-file SQLite lock contention!)
                if !removedIndexPaths.isEmpty {
                    indexDB.removePaths(removedIndexPaths)
                }
                for target in finalizedTargets {
                    if let info = FSInspector.inspect(target) {
                        inspectedBatch.append(info)
                        results.append(info.toDict())
                    }
                }
                if !inspectedBatch.isEmpty {
                    indexDB.upsertEntries(inspectedBatch, volumeUUID: destVolUUID, sync: results.count <= 20)
                }

                if !undoReplacedTrashPairs.isEmpty || (!undoMoves.isEmpty && !undoCopies.isEmpty) {
                    var txSteps: [PowerUndoManager.Step] = []
                    var affectedDirs: Set<String> = [destDir.path]
                    if !undoReplacedTrashPairs.isEmpty {
                        txSteps.append(.trashedPairs(undoReplacedTrashPairs))
                    }
                    if !undoMoves.isEmpty {
                        txSteps.append(.movePairs(undoMoves))
                        for p in undoMoves {
                            affectedDirs.insert((p.from as NSString).deletingLastPathComponent)
                            affectedDirs.insert((p.to as NSString).deletingLastPathComponent)
                        }
                    }
                    if !undoCopies.isEmpty {
                        txSteps.append(.createdPaths(undoCopies, trashedHold: []))
                        for p in undoCopies {
                            affectedDirs.insert((p as NSString).deletingLastPathComponent)
                        }
                    }
                    let count = max(undoMoves.count + undoCopies.count, undoReplacedTrashPairs.count)
                    let verb = mode == "move" ? "Move" : "Copy"
                    PowerUndoManager.shared.push(PowerUndoManager.Transaction(
                        label: "\(verb) \(count) item\(count == 1 ? "" : "s") to '\(destName)'",
                        steps: txSteps,
                        affectedDirs: affectedDirs
                    ))
                } else if !undoMoves.isEmpty {
                    PowerUndoManager.shared.recordMove(label: "Move \(undoMoves.count) item\(undoMoves.count == 1 ? "" : "s") to '\(destName)'", pairs: undoMoves)
                } else if !undoCopies.isEmpty {
                    PowerUndoManager.shared.recordCreated(label: "Copy \(undoCopies.count) item\(undoCopies.count == 1 ? "" : "s") to '\(destName)'", paths: undoCopies)
                }
                PowerGitEngine.invalidateCache()

                let elapsedSec = max(0.0001, CFAbsoluteTimeGetCurrent() - startTime)
                let elapsedMs = round(elapsedSec * 1000.0 * 100.0) / 100.0
                let effectiveMBps = round(((Double(totalBytes) / (1024.0 * 1024.0)) / elapsedSec) * 10.0) / 10.0
                progressLock.lock()
                let finalEngine = usedCloneCount > 0 && parallelUnits.isEmpty ? "APFS Instant Clone" : engineLabel
                progressLock.unlock()

                onProgress([
                    "active": false,
                    "mode": mode,
                    "done": true,
                    "verified": verifyChecksum,
                    "serialMode": isSerialDrive,
                    "engineLabel": finalEngine,
                    "clonedCount": usedCloneCount,
                    "elapsedMs": elapsedMs,
                    "speedMBps": effectiveMBps,
                    "count": results.count,
                    "destName": destName,
                    "totalBytes": totalBytes,
                    "percent": 100
                ])
                completion(.success(results))
            } catch {
                onProgress(["active": false, "error": error.localizedDescription])
                completion(.failure(error))
            }
        }
    }

    /// Pre-creates destination folders & handles symlinks/bundles, collecting regular files for parallel kernel copy.
    private static func planCopyTree(
        from src: URL,
        to dst: URL,
        itemIndex: Int,
        verifyChecksum: Bool,
        units: inout [ParallelFileCopyUnit],
        onImmediateDelta: (Int64) -> Void
    ) throws {
        try PowerTransferController.shared.waitIfPausedOrThrowIfCancelled()
        let fm = FileManager.default
        let rv = try? src.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey, .isSymbolicLinkKey, .fileSizeKey])
        let isLink = rv?.isSymbolicLink ?? false
        let isPkg = rv?.isPackage ?? false
        let isPlainDir = (rv?.isDirectory ?? false) && !isPkg && !isLink
        let size = Int64(rv?.fileSize ?? 0)

        if isLink {
            let destPath = try fm.destinationOfSymbolicLink(atPath: src.path)
            try fm.createSymbolicLink(atPath: dst.path, withDestinationPath: destPath)
            return
        }

        if isPlainDir || isPkg {
            try fm.createDirectory(at: dst, withIntermediateDirectories: true)
            // Preserve folder modification date & permissions cleanly
            if let attrs = try? fm.attributesOfItem(atPath: src.path) {
                var dirAttrs: [FileAttributeKey: Any] = [:]
                if let posix = attrs[.posixPermissions] { dirAttrs[.posixPermissions] = posix }
                if !dirAttrs.isEmpty { try? fm.setAttributes(dirAttrs, ofItemAtPath: dst.path) }
            }
            let children = try fm.contentsOfDirectory(
                at: src,
                includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey, .isSymbolicLinkKey, .fileSizeKey],
                options: []
            )
            for child in children {
                try planCopyTree(
                    from: child,
                    to: dst.appendingPathComponent(child.lastPathComponent),
                    itemIndex: itemIndex,
                    verifyChecksum: verifyChecksum,
                    units: &units,
                    onImmediateDelta: onImmediateDelta
                )
            }
            return
        }

        units.append(ParallelFileCopyUnit(
            src: src,
            dst: dst,
            size: size,
            displayName: src.lastPathComponent,
            itemIndex: itemIndex
        ))
    }

    /// Copies a single regular file using Darwin `<copyfile.h>` (`COPYFILE_ALL | COPYFILE_CLONE`) with live progress,
    /// pause/cancel gate, zero per-file `fsync()` stall, and automatic 8 MB aligned offset-resume if `.canopy-part` exists.
    private static func copySingleFileKernel(
        from src: URL,
        to dst: URL,
        expectedSize: Int64,
        verifyChecksum: Bool,
        onDelta: @escaping (Int64) -> Void
    ) throws {
        try PowerTransferController.shared.waitIfPausedOrThrowIfCancelled()
        let fm = FileManager.default
        let partURL = dst.deletingLastPathComponent().appendingPathComponent(".\(dst.lastPathComponent).canopy-part")

        // 1. Resumable `.canopy-part` offset path ONLY when resuming an interrupted transfer already on disk
        if fm.fileExists(atPath: partURL.path),
           let partSize = (try? fm.attributesOfItem(atPath: partURL.path)[.size] as? UInt64),
           partSize > 0 && partSize < UInt64(max(0, expectedSize)) {
            try resumePartialFilePOSIX(from: src, partURL: partURL, finalDst: dst, resumeOffset: Int64(partSize), onDelta: onDelta)
        } else {
            if fm.fileExists(atPath: partURL.path) {
                try? fm.removeItem(at: partURL)
            }
            // 2. Primary Fast-Path: Darwin kernel `<copyfile.h>` (`COPYFILE_ALL | COPYFILE_CLONE`)
            guard let state = copyfile_state_alloc() else {
                try fm.copyItem(at: src, to: dst)
                if expectedSize > 0 { onDelta(expectedSize) }
                return
            }
            defer { copyfile_state_free(state) }

            let box = KernelCopyProgressBox(onDelta: onDelta)
            let rc: Int32 = withExtendedLifetime(box) {
                _ = copyfile_state_set(state, UInt32(COPYFILE_STATE_STATUS_CTX), Unmanaged.passUnretained(box).toOpaque())
                _ = copyfile_state_set(state, UInt32(COPYFILE_STATE_STATUS_CB), unsafeBitCast(kernelCopyStatusCallback, to: UnsafeRawPointer.self))
                return Darwin.copyfile(src.path, dst.path, state, copyfile_flags_t(COPYFILE_ALL | COPYFILE_CLONE))
            }

            if box.wasCancelled || PowerTransferController.shared.isCancelled {
                try? fm.removeItem(at: dst)
                throw NSError(domain: "CanopyTransfer", code: 499, userInfo: [NSLocalizedDescriptionKey: "Transfer cancelled by user."])
            }
            if rc != 0 {
                let errCode = errno
                try? fm.removeItem(at: dst)
                // Fallback to Foundation copyItem for virtual/special file providers that reject xattr flags
                do {
                    try fm.copyItem(at: src, to: dst)
                    let rem = max(0, expectedSize - Int64(box.lastCopied))
                    if rem > 0 { onDelta(rem) }
                } catch {
                    let msg = String(cString: strerror(errCode))
                    throw NSError(domain: "CanopyCopy", code: Int(errCode), userInfo: [
                        NSLocalizedDescriptionKey: "Could not copy '\(src.lastPathComponent)': \(msg)"
                    ])
                }
            } else {
                // If `COPYFILE_CLONE` succeeded inside `copyfile`, `COPYFILE_STATE_COPIED` may stay 0 — account remaining delta!
                let rem = max(0, expectedSize - Int64(box.lastCopied))
                if rem > 0 { onDelta(rem) }
            }
        }

        if verifyChecksum {
            if PowerHashEngine.quickSHA256(src.path) != PowerHashEngine.quickSHA256(dst.path) {
                try? fm.removeItem(at: dst)
                throw NSError(domain: "CanopyVerify", code: 500, userInfo: [
                    NSLocalizedDescriptionKey: "Post-copy SHA-256 verification failed for '\(src.lastPathComponent)'."
                ])
            }
        }
    }

    /// Zero-allocation 8 MB page-aligned POSIX `pread` / `write` stream used strictly for resuming `.canopy-part` files.
    private static func resumePartialFilePOSIX(
        from src: URL,
        partURL: URL,
        finalDst: URL,
        resumeOffset: Int64,
        onDelta: @escaping (Int64) -> Void
    ) throws {
        let fm = FileManager.default
        let rfd = Darwin.open(src.path, O_RDONLY)
        guard rfd >= 0 else {
            throw NSError(domain: "CanopyCopy", code: Int(errno), userInfo: [NSLocalizedDescriptionKey: "Cannot open '\(src.lastPathComponent)' for reading."])
        }
        defer { Darwin.close(rfd) }

        let wfd = Darwin.open(partURL.path, O_WRONLY | O_APPEND)
        guard wfd >= 0 else {
            throw NSError(domain: "CanopyCopy", code: Int(errno), userInfo: [NSLocalizedDescriptionKey: "Cannot open partial file for '\(finalDst.lastPathComponent)'."])
        }
        defer { Darwin.close(wfd) }

        if resumeOffset > 0 { onDelta(resumeOffset) }
        let bufSize = 8 * 1024 * 1024
        let rawBuf = UnsafeMutableRawPointer.allocate(byteCount: bufSize, alignment: 16384)
        defer { rawBuf.deallocate() }

        var cursor = off_t(resumeOffset)
        while true {
            if PowerTransferController.shared.waitIfPausedOrReturnCancelled() {
                throw NSError(domain: "CanopyTransfer", code: 499, userInfo: [NSLocalizedDescriptionKey: "Transfer cancelled by user."])
            }
            let r = Darwin.pread(rfd, rawBuf, bufSize, cursor)
            if r < 0 {
                if errno == EINTR { continue }
                throw NSError(domain: "CanopyCopy", code: Int(errno), userInfo: [NSLocalizedDescriptionKey: "Read error on '\(src.lastPathComponent)'."])
            }
            if r == 0 { break }

            var written = 0
            while written < r {
                let w = Darwin.write(wfd, rawBuf.advanced(by: written), r - written)
                if w < 0 {
                    if errno == EINTR { continue }
                    throw NSError(domain: "CanopyCopy", code: Int(errno), userInfo: [NSLocalizedDescriptionKey: "Write error on '\(finalDst.lastPathComponent)'."])
                }
                written += w
            }
            cursor += off_t(r)
            onDelta(Int64(r))
        }

        if fm.fileExists(atPath: finalDst.path) {
            try fm.removeItem(at: finalDst)
        }
        try fm.moveItem(at: partURL, to: finalDst)
        _ = Darwin.copyfile(src.path, finalDst.path, nil, copyfile_flags_t(COPYFILE_METADATA))
    }

    private static func verifyClonedOrCopiedTree(from src: URL, to dst: URL) throws {
        let fm = FileManager.default
        let rv = try? src.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey, .isSymbolicLinkKey])
        if rv?.isSymbolicLink ?? false { return }
        if (rv?.isDirectory ?? false) && !(rv?.isPackage ?? false) {
            let children = try fm.contentsOfDirectory(at: src, includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey, .isSymbolicLinkKey], options: [])
            for child in children {
                try verifyClonedOrCopiedTree(from: child, to: dst.appendingPathComponent(child.lastPathComponent))
            }
            return
        }
        if !(rv?.isPackage ?? false) {
            if PowerHashEngine.quickSHA256(src.path) != PowerHashEngine.quickSHA256(dst.path) {
                try? fm.removeItem(at: dst)
                throw NSError(domain: "CanopyVerify", code: 500, userInfo: [
                    NSLocalizedDescriptionKey: "Post-copy SHA-256 verification failed for '\(src.lastPathComponent)'."
                ])
            }
        }
    }

    private static func planMergeDirectory(
        from src: URL,
        into dst: URL,
        move: Bool,
        sameVolume: Bool,
        canClone: Bool,
        verifyChecksum: Bool,
        itemIndex: Int,
        units: inout [ParallelFileCopyUnit],
        pendingMoveRemovals: inout [URL],
        pendingMergeDirCleanups: inout [URL],
        undoMoves: inout [(from: String, to: String)],
        undoCopies: inout [String],
        onImmediateDelta: (Int64) -> Void
    ) throws {
        let fm = FileManager.default
        let items = try fm.contentsOfDirectory(at: src, includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey, .isSymbolicLinkKey, .fileSizeKey], options: [])
        for item in items {
            let target = dst.appendingPathComponent(item.lastPathComponent)
            var itemDir: ObjCBool = false
            var targetDir: ObjCBool = false
            _ = fm.fileExists(atPath: item.path, isDirectory: &itemDir)
            let exists = fm.fileExists(atPath: target.path, isDirectory: &targetDir)
            if exists && itemDir.boolValue && targetDir.boolValue {
                try planMergeDirectory(
                    from: item,
                    into: target,
                    move: move,
                    sameVolume: sameVolume,
                    canClone: canClone,
                    verifyChecksum: verifyChecksum,
                    itemIndex: itemIndex,
                    units: &units,
                    pendingMoveRemovals: &pendingMoveRemovals,
                    pendingMergeDirCleanups: &pendingMergeDirCleanups,
                    undoMoves: &undoMoves,
                    undoCopies: &undoCopies,
                    onImmediateDelta: onImmediateDelta
                )
            } else {
                let finalTarget = exists ? uniqueDestinationURL(in: dst, preferredName: item.lastPathComponent) : target
                let sz = Int64((try? item.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
                if move && sameVolume && !verifyChecksum {
                    try fm.moveItem(at: item, to: finalTarget)
                    undoMoves.append((from: item.path, to: finalTarget.path))
                    if sz > 0 { onImmediateDelta(sz) }
                } else if canClone && Darwin.clonefile(item.path, finalTarget.path, UInt32(CLONE_NOFOLLOW)) == 0 {
                    if verifyChecksum { try verifyClonedOrCopiedTree(from: item, to: finalTarget) }
                    if move {
                        try fm.removeItem(at: item)
                        undoMoves.append((from: item.path, to: finalTarget.path))
                    } else {
                        undoCopies.append(finalTarget.path)
                    }
                    if sz > 0 { onImmediateDelta(sz) }
                } else {
                    try planCopyTree(
                        from: item,
                        to: finalTarget,
                        itemIndex: itemIndex,
                        verifyChecksum: verifyChecksum,
                        units: &units,
                        onImmediateDelta: onImmediateDelta
                    )
                    if move {
                        pendingMoveRemovals.append(item)
                        undoMoves.append((from: item.path, to: finalTarget.path))
                    } else {
                        undoCopies.append(finalTarget.path)
                    }
                }
            }
        }
        if move {
            pendingMergeDirCleanups.append(src)
        }
    }

    /// Sets or toggles real macOS Finder tags (`NSURLTagNamesKey`)
    static func setFinderTags(paths: [String], tags: [String], indexDB: IndexDB) throws {
        for p in paths {
            let nsurl = NSURL(fileURLWithPath: p)
            try nsurl.setResourceValue(tags, forKey: .tagNamesKey)
            let u = URL(fileURLWithPath: p)
            if let info = FSInspector.inspect(u) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: p), sync: paths.count <= 20)
            }
        }
    }

    /// Compares two folders for Folder Sync, Diff & Duplicate Detection (with 2s FAT/exFAT tolerance & optional deep SHA-256 byte compare)
    static func compareFolders(pathA: String, pathB: String, deepByteCompare: Bool = false, maxEntries: Int = 5000) -> [String: Any] {
        let fm = FileManager.default
        let urlA = URL(fileURLWithPath: pathA, isDirectory: true)
        let urlB = URL(fileURLWithPath: pathB, isDirectory: true)

        func snapshot(_ root: URL) -> [String: (path: String, isDir: Bool, size: Int64, mtime: Double, cloudState: String)] {
            var map: [String: (String, Bool, Int64, Double, String)] = [:]
            let resolvedRoot = root.resolvingSymlinksInPath()
            guard let en = fm.enumerator(
                at: resolvedRoot,
                includingPropertiesForKeys: FSInspector.directoryResourceKeys(forPath: resolvedRoot.path),
                options: [.skipsHiddenFiles, .skipsPackageDescendants]
            ) else { return map }
            let prefix = resolvedRoot.path.hasSuffix("/") ? resolvedRoot.path : resolvedRoot.path + "/"
            var count = 0
            for case let u as URL in en {
                let resolvedU = u.resolvingSymlinksInPath()
                guard let info = FSInspector.inspect(resolvedU) else { continue }
                let rel = resolvedU.path.hasPrefix(prefix) ? String(resolvedU.path.dropFirst(prefix.count)) : resolvedU.lastPathComponent
                map[rel] = (resolvedU.path, info.isDir, info.size, info.mtime, info.cloudState)
                count += 1
                if count >= maxEntries { break }
            }
            return map
        }

        let mapA = snapshot(urlA)
        let mapB = snapshot(urlB)
        let allRels = Set(mapA.keys).union(mapB.keys).sorted()

        var onlyInA: [[String: Any]] = []
        var onlyInB: [[String: Any]] = []
        var modified: [[String: Any]] = []
        var identicalCount = 0

        for rel in allRels {
            switch (mapA[rel], mapB[rel]) {
            case let (a?, nil):
                onlyInA.append(["rel": rel, "path": a.path, "isDir": a.isDir, "size": a.size, "mtime": a.mtime])
            case let (nil, b?):
                onlyInB.append(["rel": rel, "path": b.path, "isDir": b.isDir, "size": b.size, "mtime": b.mtime])
            case let (a?, b?):
                if a.isDir && b.isDir {
                    identicalCount += 1
                } else if a.size != b.size {
                    let newer = abs(a.mtime - b.mtime) <= 2.0 ? "diff_size" : (a.mtime > b.mtime ? "A" : "B")
                    modified.append([
                        "rel": rel, "pathA": a.path, "pathB": b.path,
                        "sizeA": a.size, "sizeB": b.size,
                        "mtimeA": a.mtime, "mtimeB": b.mtime,
                        "newer": newer
                    ])
                } else {
                    // Same byte size: compare full SHA-256 (when deepByteCompare) or fast fingerprint (never hydrate cloud stubs!)
                    if a.cloudState != "cloud_stub" && b.cloudState != "cloud_stub" && a.size > 0 {
                        let isDiff = deepByteCompare
                            ? (PowerHashEngine.quickSHA256(a.path) != PowerHashEngine.quickSHA256(b.path))
                            : (fastFileFingerprint(a.path, size: a.size) != fastFileFingerprint(b.path, size: b.size))
                        if isDiff {
                            let newer = abs(a.mtime - b.mtime) <= 2.0 ? "diff_content" : (a.mtime > b.mtime ? "A" : "B")
                            modified.append([
                                "rel": rel, "pathA": a.path, "pathB": b.path,
                                "sizeA": a.size, "sizeB": b.size,
                                "mtimeA": a.mtime, "mtimeB": b.mtime,
                                "newer": newer
                            ])
                        } else {
                            identicalCount += 1
                        }
                    } else {
                        identicalCount += 1
                    }
                }
            default:
                break
            }
        }

        // Also detect duplicate files inside Folder A + Folder B combined by (size, fastFingerprint)
        var bySize: [Int64: [(side: String, rel: String, path: String, cloud: String)]] = [:]
        for (rel, a) in mapA where !a.isDir && a.size > 0 {
            bySize[a.size, default: []].append(("A", rel, a.path, a.cloudState))
        }
        for (rel, b) in mapB where !b.isDir && b.size > 0 && pathA != pathB {
            bySize[b.size, default: []].append(("B", rel, b.path, b.cloudState))
        }

        var duplicateGroups: [[String: Any]] = []
        for (sz, candidates) in bySize where candidates.count > 1 {
            var byHash: [String: [[String: Any]]] = [:]
            for c in candidates {
                let fp = c.cloud == "cloud_stub"
                    ? "stub:\((c.rel as NSString).lastPathComponent):\(sz)"
                    : fastFileFingerprint(c.path, size: sz)
                byHash[fp, default: []].append(["side": c.side, "rel": c.rel, "path": c.path, "size": sz])
            }
            for (_, grp) in byHash where grp.count > 1 {
                // Skip trivial A/B identical relative path pairs unless searching duplicates inside one folder
                if pathA != pathB && grp.count == 2 && (grp[0]["rel"] as? String) == (grp[1]["rel"] as? String) {
                    continue
                }
                duplicateGroups.append(["size": sz, "items": grp])
            }
        }
        duplicateGroups.sort { ($0["size"] as? Int64 ?? 0) > ($1["size"] as? Int64 ?? 0) }

        return [
            "pathA": pathA,
            "pathB": pathB,
            "nameA": urlA.lastPathComponent,
            "nameB": urlB.lastPathComponent,
            "onlyInA": onlyInA,
            "onlyInB": onlyInB,
            "modified": modified,
            "identicalCount": identicalCount,
            "duplicates": Array(duplicateGroups.prefix(120))
        ]
    }

    private static func fastFileFingerprint(_ path: String, size: Int64) -> String {
        guard let fh = try? FileHandle(forReadingFrom: URL(fileURLWithPath: path)) else { return "err:\(path)" }
        defer { try? fh.close() }
        var hasher = SHA256()
        let sample = 65536
        if let head = try? fh.read(upToCount: sample) {
            hasher.update(data: head)
        }
        if size > Int64(sample * 2) {
            try? fh.seek(toOffset: UInt64(size - Int64(sample)))
            if let tail = try? fh.read(upToCount: sample) {
                hasher.update(data: tail)
            }
        }
        let digest = hasher.finalize()
        return digest.prefix(12).map { String(format: "%02x", $0) }.joined()
    }

    static func getFileDetails(_ path: String) -> [String: Any] {
        let u = URL(fileURLWithPath: path)
        guard let info = FSInspector.inspect(u) else {
            return ["path": path, "exists": false]
        }
        var d = info.toDict()
        d["exists"] = true
        if let localizedKind = (try? u.resourceValues(forKeys: [.contentTypeKey]))?.contentType?.localizedDescription, !localizedKind.isEmpty {
            d["kindLabel"] = localizedKind
        }
        if let attrs = try? FileManager.default.attributesOfItem(atPath: path) {
            if let cdate = attrs[.creationDate] as? Date {
                d["ctime"] = cdate.timeIntervalSince1970
            }
            if let perms = attrs[.posixPermissions] as? Int {
                d["permissions"] = String(format: "%o", perms)
            }
        }

        // Inspect real dimensions, orientation, duration, FPS & pages ONLY for locally available files (zero cloud hydration)
        if !info.isDir && info.cloudState != "cloud_stub" {
            if info.kind == "image", let src = CGImageSourceCreateWithURL(u as CFURL, nil),
               let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] {
                var w = props[kCGImagePropertyPixelWidth] as? Int ?? 0
                var h = props[kCGImagePropertyPixelHeight] as? Int ?? 0
                if let orient = props[kCGImagePropertyOrientation] as? Int, [5, 6, 7, 8].contains(orient) {
                    swap(&w, &h)
                }
                if w > 0 && h > 0 {
                    d["pixelWidth"] = w
                    d["pixelHeight"] = h
                    d["dimensions"] = "\(w) × \(h)"
                    d["orientation"] = h > w ? "Portrait" : (w > h ? "Landscape" : "Square")
                }
            } else if info.kind == "video" && ["mp4", "mov", "m4v"].contains(info.ext) {
                let asset = AVURLAsset(url: u)
                let dur = CMTimeGetSeconds(asset.duration)
                if dur.isFinite && dur > 0 {
                    d["duration"] = dur
                }
                if let track = asset.tracks(withMediaType: .video).first {
                    let transformed = track.naturalSize.applying(track.preferredTransform)
                    let w = Int(abs(transformed.width).rounded())
                    let h = Int(abs(transformed.height).rounded())
                    if w > 0 && h > 0 {
                        d["pixelWidth"] = w
                        d["pixelHeight"] = h
                        d["dimensions"] = "\(w) × \(h)"
                        d["orientation"] = h > w ? "Portrait (9:16)" : (w > h ? "Landscape" : "Square")
                    }
                    if track.nominalFrameRate > 0 {
                        d["fps"] = Double((track.nominalFrameRate * 100).rounded()) / 100.0
                    }
                }
            } else if info.kind == "audio" {
                let asset = AVURLAsset(url: u)
                let dur = CMTimeGetSeconds(asset.duration)
                if dur.isFinite && dur > 0 {
                    d["duration"] = dur
                }
            } else if info.kind == "pdf", let pdf = PDFDocument(url: u) {
                d["pageCount"] = pdf.pageCount
                if let page = pdf.page(at: 0) {
                    let b = page.bounds(for: .mediaBox)
                    if b.width > 0 && b.height > 0 {
                        d["pixelWidth"] = Int(b.width.rounded())
                        d["pixelHeight"] = Int(b.height.rounded())
                        d["orientation"] = b.height > b.width ? "Portrait" : "Landscape"
                    }
                }
            }
        } else if info.isDir {
            let count = (try? FileManager.default.contentsOfDirectory(atPath: path).filter { !$0.hasPrefix(".") }.count) ?? 0
            d["childCount"] = count
        }

        let fm = FileManager.default
        let attrs = (try? fm.attributesOfItem(atPath: path)) ?? [:]
        let isLocked = (attrs[.immutable] as? Bool) ?? false
        d["isLocked"] = isLocked
        if let perm = attrs[.posixPermissions] as? Int {
            let oct = String(perm & 0o777, radix: 8)
            let ownerWrite = (perm & 0o200) != 0
            d["permissions"] = "\(ownerWrite ? "Read & Write" : "Read Only") (\(oct))"
            d["isWritable"] = ownerWrite
        }
        d["finderComment"] = getFinderComment(path: path)
        if info.isSymlink, let resolved = (try? URL(resolvingAliasFileAt: u, options: [.withoutUI, .withoutMounting])) {
            d["aliasTarget"] = resolved.path
        }

        let defaultAppURL = NSWorkspace.shared.urlForApplication(toOpen: u)
        let apps = NSWorkspace.shared.urlsForApplications(toOpen: u).prefix(12).map { appURL -> [String: Any] in
            return [
                "name": appURL.deletingPathExtension().lastPathComponent,
                "path": appURL.path,
                "isDefault": appURL.path == defaultAppURL?.path
            ]
        }
        d["openWithApps"] = apps
        if let defURL = defaultAppURL {
            d["defaultApp"] = defURL.deletingPathExtension().lastPathComponent
        }
        return d
    }

    static func listOpenWithApps(path: String) -> [[String: Any]] {
        let u = URL(fileURLWithPath: path)
        let defURL = NSWorkspace.shared.urlForApplication(toOpen: u)
        var list = NSWorkspace.shared.urlsForApplications(toOpen: u)
        if let d = defURL {
            list.removeAll { $0.path == d.path }
            list.insert(d, at: 0)
        }
        return list.prefix(16).map { appURL in
            [
                "name": appURL.deletingPathExtension().lastPathComponent,
                "path": appURL.path,
                "isDefault": appURL.path == defURL?.path
            ]
        }
    }

    static func getFinderComment(path: String) -> String {
        let attrName = "com.apple.metadata:kMDItemFinderComment"
        let len = getxattr(path, attrName, nil, 0, 0, 0)
        guard len > 0 && len < 65_536 else { return "" }
        var buf = Data(count: len)
        let readLen = buf.withUnsafeMutableBytes { ptr -> Int in
            guard let base = ptr.baseAddress else { return -1 }
            return getxattr(path, attrName, base, len, 0, 0)
        }
        guard readLen > 0 else { return "" }
        if let str = (try? PropertyListSerialization.propertyList(from: buf, options: [], format: nil)) as? String {
            return str
        }
        return String(data: buf, encoding: .utf8) ?? ""
    }

    static func setFinderComment(path: String, comment: String) throws {
        let attrName = "com.apple.metadata:kMDItemFinderComment"
        let trimmed = comment.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            _ = removexattr(path, attrName, 0)
            return
        }
        let plist = try PropertyListSerialization.data(fromPropertyList: trimmed, format: .binary, options: 0)
        let res = plist.withUnsafeBytes { ptr -> Int32 in
            guard let base = ptr.baseAddress else { return -1 }
            return setxattr(path, attrName, base, plist.count, 0, 0)
        }
        if res != 0 {
            throw NSError(domain: "Canopy", code: Int(errno), userInfo: [NSLocalizedDescriptionKey: "Could not save Finder comment."])
        }
    }

    static func setLocked(paths: [String], locked: Bool, indexDB: IndexDB) throws {
        let fm = FileManager.default
        for p in paths where fm.fileExists(atPath: p) {
            try fm.setAttributes([.immutable: locked], ofItemAtPath: p)
            if let info = FSInspector.inspect(URL(fileURLWithPath: p)) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: p), sync: true)
            }
        }
    }

    static func deleteImmediately(paths: [String], indexDB: IndexDB) throws -> [String] {
        let fm = FileManager.default
        var deleted: [String] = []
        for p in paths where fm.fileExists(atPath: p) {
            // Unlock immutable bit if set so permanent delete succeeds when requested
            try? fm.setAttributes([.immutable: false], ofItemAtPath: p)
            try fm.removeItem(atPath: p)
            deleted.append(p)
        }
        if !deleted.isEmpty {
            indexDB.removePaths(deleted)
        }
        return deleted
    }

    static func resolveOriginal(path: String) -> [String: Any] {
        let u = URL(fileURLWithPath: path)
        if let resolved = try? URL(resolvingAliasFileAt: u, options: [.withoutUI, .withoutMounting]),
           resolved.path != path {
            var isDir: ObjCBool = false
            let exists = FileManager.default.fileExists(atPath: resolved.path, isDirectory: &isDir)
            return ["ok": true, "targetPath": resolved.path, "isDir": isDir.boolValue, "exists": exists]
        }
        let sym = u.resolvingSymlinksInPath()
        var isDir: ObjCBool = false
        let exists = FileManager.default.fileExists(atPath: sym.path, isDirectory: &isDir)
        return ["ok": true, "targetPath": sym.path, "isDir": isDir.boolValue, "exists": exists]
    }

    /// Finder Quick Action: Rotate selected image(s) 90° Left or Right in-place
    static func rotateImages(paths: [String], clockwise: Bool, indexDB: IndexDB) throws -> [[String: Any]] {
        var updated: [[String: Any]] = []
        for p in paths {
            let u = URL(fileURLWithPath: p)
            guard let img = NSImage(contentsOf: u) else { continue }
            var rect = NSRect(origin: .zero, size: img.size)
            guard let cg = img.cgImage(forProposedRect: &rect, context: nil, hints: nil) else { continue }
            let srcW = cg.width
            let srcH = cg.height
            guard srcW > 0 && srcH > 0,
                  let colorSpace = cg.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB),
                  let ctx = CGContext(
                      data: nil,
                      width: srcH,
                      height: srcW,
                      bitsPerComponent: 8,
                      bytesPerRow: 0,
                      space: colorSpace,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                  ) else { continue }

            if clockwise {
                ctx.translateBy(x: 0, y: CGFloat(srcW))
                ctx.rotate(by: -.pi / 2)
            } else {
                ctx.translateBy(x: CGFloat(srcH), y: 0)
                ctx.rotate(by: .pi / 2)
            }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: srcW, height: srcH))
            guard let rotatedCG = ctx.makeImage() else { continue }

            let rep = NSBitmapImageRep(cgImage: rotatedCG)
            let ext = u.pathExtension.lowercased()
            let data: Data?
            if ext == "png" {
                data = rep.representation(using: .png, properties: [:])
            } else if ext == "tif" || ext == "tiff" {
                data = rep.representation(using: .tiff, properties: [:])
            } else {
                data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.94])
            }
            if let data = data {
                try data.write(to: u, options: .atomic)
                if let info = FSInspector.inspect(u) {
                    indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: p), sync: true)
                    updated.append(info.toDict())
                }
            }
        }
        return updated
    }

    /// Finder Quick Action: Convert selected image(s) to PNG, JPEG, or TIFF alongside originals
    static func convertImages(paths: [String], format: String, indexDB: IndexDB) throws -> [[String: Any]] {
        let fmt = format.lowercased()
        let outExt = (fmt == "png") ? "png" : ((fmt == "tiff" || fmt == "tif") ? "tiff" : "jpg")
        var created: [[String: Any]] = []
        for p in paths {
            let u = URL(fileURLWithPath: p)
            guard let img = NSImage(contentsOf: u),
                  let tiff = img.tiffRepresentation,
                  let rep = NSBitmapImageRep(data: tiff) else { continue }
            let data: Data?
            if outExt == "png" {
                data = rep.representation(using: .png, properties: [:])
            } else if outExt == "tiff" {
                data = rep.representation(using: .tiff, properties: [:])
            } else {
                data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.93])
            }
            guard let outData = data else { continue }
            let stem = u.deletingPathExtension().lastPathComponent
            let dest = uniqueDestinationURL(in: u.deletingLastPathComponent(), preferredName: "\(stem).\(outExt)")
            try outData.write(to: dest, options: .atomic)
            if let info = FSInspector.inspect(dest) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dest.path), sync: true)
                created.append(info.toDict())
            }
        }
        return created
    }

    /// Finder Quick Action: Create multi-page PDF from selected image(s)
    static func createPDFFromImages(paths: [String], indexDB: IndexDB) throws -> [String: Any] {
        let pdf = PDFDocument()
        var firstURL: URL?
        for p in paths {
            let u = URL(fileURLWithPath: p)
            guard let img = NSImage(contentsOf: u), let page = PDFPage(image: img) else { continue }
            if firstURL == nil { firstURL = u }
            pdf.insert(page, at: pdf.pageCount)
        }
        guard let anchor = firstURL, pdf.pageCount > 0 else {
            throw NSError(domain: "Canopy", code: 400, userInfo: [NSLocalizedDescriptionKey: "Select at least one valid image to create a PDF."])
        }
        let stem = paths.count == 1 ? anchor.deletingPathExtension().lastPathComponent : "\(anchor.deletingPathExtension().lastPathComponent)_Combined"
        let outURL = uniqueDestinationURL(in: anchor.deletingLastPathComponent(), preferredName: "\(stem).pdf")
        guard pdf.write(to: outURL) else {
            throw NSError(domain: "Canopy", code: 500, userInfo: [NSLocalizedDescriptionKey: "Could not write PDF file."])
        }
        if let info = FSInspector.inspect(outURL) {
            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outURL.path), sync: true)
            return info.toDict()
        }
        return ["path": outURL.path, "name": outURL.lastPathComponent]
    }

    static func newFolderWithSelection(parentPath: String, name: String, selectedPaths: [String], indexDB: IndexDB) throws -> [String: Any] {
        let folderDict = try createFolder(parentPath: parentPath, name: name, indexDB: indexDB, recordUndo: false)
        guard let newFolderPath = folderDict["path"] as? String else { return folderDict }
        let fm = FileManager.default
        let destDir = URL(fileURLWithPath: newFolderPath, isDirectory: true)
        var moved = 0
        var movePairs: [(from: String, to: String)] = []
        for p in selectedPaths {
            let src = URL(fileURLWithPath: p)
            if !fm.fileExists(atPath: src.path) || src.path == newFolderPath { continue }
            let dst = uniqueDestinationURL(in: destDir, preferredName: src.lastPathComponent)
            try fm.moveItem(at: src, to: dst)
            movePairs.append((from: src.path, to: dst.path))
            indexDB.removePaths([src.path])
            if let info = FSInspector.inspect(dst) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: dst.path), sync: selectedPaths.count <= 20)
            }
            moved += 1
        }
        PowerUndoManager.shared.push(PowerUndoManager.Transaction(
            label: "New Folder with \(moved) Item\(moved == 1 ? "" : "s")",
            steps: [.createdPaths([newFolderPath], trashedHold: []), .movePairs(movePairs)],
            affectedDirs: [parentPath, newFolderPath]
        ))
        var out = folderDict
        out["movedCount"] = moved
        return out
    }

    static func createNewFile(parentPath: String, name: String, content: String = "", indexDB: IndexDB) throws -> [String: Any] {
        let parent = URL(fileURLWithPath: parentPath, isDirectory: true)
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "/", with: "-")
        let target = uniqueDestinationURL(in: parent, preferredName: clean.isEmpty ? "Untitled.txt" : clean)
        try content.write(to: target, atomically: true, encoding: .utf8)
        PowerUndoManager.shared.recordCreated(label: "New File '\(target.lastPathComponent)'", paths: [target.path])
        PowerGitEngine.invalidateCache()
        if let info = FSInspector.inspect(target) {
            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: target.path), sync: true)
            return info.toDict()
        }
        return ["path": target.path, "name": target.lastPathComponent]
    }

    static func compressItems(paths: [String], archiveName: String?, indexDB: IndexDB) throws -> [String: Any] {
        let fm = FileManager.default
        let valid = paths.filter { fm.fileExists(atPath: $0) }
        guard let first = valid.first else {
            throw NSError(domain: "Canopy", code: 404, userInfo: [NSLocalizedDescriptionKey: "No valid items to compress."])
        }
        let parentDir = URL(fileURLWithPath: first).deletingLastPathComponent()
        let defaultStem = valid.count == 1
            ? URL(fileURLWithPath: first).deletingPathExtension().lastPathComponent
            : "Archive"
        let baseName = (archiveName?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 } ?? "\(defaultStem).zip"
        let zipName = baseName.lowercased().hasSuffix(".zip") ? baseName : "\(baseName).zip"
        let zipURL = uniqueDestinationURL(in: parentDir, preferredName: zipName)

        if valid.count == 1 {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
            p.arguments = ["-c", "-k", "--sequesterRsrc", "--keepParent", first, zipURL.path]
            try p.run()
            p.waitUntilExit()
            if p.terminationStatus != 0 {
                throw NSError(domain: "Canopy", code: 500, userInfo: [NSLocalizedDescriptionKey: "Compression failed."])
            }
        } else {
            let stageDir = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("canopy_zip_\(UUID().uuidString)", isDirectory: true)
            try fm.createDirectory(at: stageDir, withIntermediateDirectories: true)
            defer { try? fm.removeItem(at: stageDir) }
            for itemPath in valid {
                let u = URL(fileURLWithPath: itemPath)
                try fm.copyItem(at: u, to: stageDir.appendingPathComponent(u.lastPathComponent))
            }
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
            p.arguments = ["-c", "-k", "--sequesterRsrc", stageDir.path, zipURL.path]
            try p.run()
            p.waitUntilExit()
            if p.terminationStatus != 0 {
                throw NSError(domain: "Canopy", code: 500, userInfo: [NSLocalizedDescriptionKey: "Archive creation failed."])
            }
        }

        if let info = FSInspector.inspect(zipURL) {
            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: zipURL.path), sync: true)
            return info.toDict()
        }
        return ["path": zipURL.path, "name": zipURL.lastPathComponent]
    }

    static func extractArchive(path: String, indexDB: IndexDB) throws -> [String: Any] {
        let archiveURL = URL(fileURLWithPath: path)
        let parentDir = archiveURL.deletingLastPathComponent()
        let stem = archiveURL.deletingPathExtension().lastPathComponent
        let outDir = uniqueDestinationURL(in: parentDir, preferredName: stem)
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

        let ext = archiveURL.pathExtension.lowercased()
        let proc = Process()
        if ext == "zip" {
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
            proc.arguments = ["-x", "-k", archiveURL.path, outDir.path]
        } else {
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/bsdtar")
            proc.arguments = ["-xf", archiveURL.path, "-C", outDir.path]
        }
        try proc.run()
        proc.waitUntilExit()
        if proc.terminationStatus != 0 {
            throw NSError(domain: "Canopy", code: 500, userInfo: [NSLocalizedDescriptionKey: "Failed to extract archive."])
        }
        PowerUndoManager.shared.recordCreated(label: "Extract '\(archiveURL.lastPathComponent)'", paths: [outDir.path])
        if let info = FSInspector.inspect(outDir) {
            indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: outDir.path), sync: true)
            return info.toDict()
        }
        return ["path": outDir.path, "name": outDir.lastPathComponent]
    }

    static func makeAlias(paths: [String], destDirPath: String?, indexDB: IndexDB) throws -> [[String: Any]] {
        var out: [[String: Any]] = []
        for p in paths {
            let src = URL(fileURLWithPath: p)
            let destDir = destDirPath.map { URL(fileURLWithPath: $0, isDirectory: true) } ?? src.deletingLastPathComponent()
            let aliasURL = uniqueDestinationURL(in: destDir, preferredName: "\(src.lastPathComponent) alias")
            let bookmark = try src.bookmarkData(options: [.suitableForBookmarkFile], includingResourceValuesForKeys: nil, relativeTo: nil)
            try URL.writeBookmarkData(bookmark, to: aliasURL)
            if let info = FSInspector.inspect(aliasURL) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: aliasURL.path), sync: true)
                out.append(info.toDict())
            }
        }
        return out
    }

    /// Two-phase collision-safe Finder Batch Rename
    static func batchRename(pairs: [[String: String]], indexDB: IndexDB) throws -> [[String: Any]] {
        let fm = FileManager.default
        var staged: [(origPath: String, tempURL: URL, finalURL: URL)] = []
        for pair in pairs {
            guard let oldPath = pair["path"], let rawNew = pair["newName"] else { continue }
            let clean = rawNew.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "/", with: "-")
            if clean.isEmpty { continue }
            let src = URL(fileURLWithPath: oldPath)
            if !fm.fileExists(atPath: src.path) { continue }
            let dst = src.deletingLastPathComponent().appendingPathComponent(clean)
            if dst.path == src.path { continue }
            let tmp = src.deletingLastPathComponent().appendingPathComponent(".canopy_ren_\(UUID().uuidString)")
            try fm.moveItem(at: src, to: tmp)
            staged.append((oldPath, tmp, dst))
        }
        var results: [[String: Any]] = []
        var removed: [String] = []
        var undoPairs: [(from: String, to: String)] = []
        for item in staged {
            let safeTarget = fm.fileExists(atPath: item.finalURL.path)
                ? uniqueDestinationURL(in: item.finalURL.deletingLastPathComponent(), preferredName: item.finalURL.lastPathComponent)
                : item.finalURL
            try fm.moveItem(at: item.tempURL, to: safeTarget)
            removed.append(item.origPath)
            undoPairs.append((from: item.origPath, to: safeTarget.path))
            if let info = FSInspector.inspect(safeTarget) {
                indexDB.upsertEntries([info], volumeUUID: FSInspector.volumeUUID(for: safeTarget.path), sync: staged.count <= 25)
                results.append(info.toDict())
            }
        }
        if !removed.isEmpty { indexDB.removePaths(removed) }
        if !undoPairs.isEmpty {
            PowerUndoManager.shared.recordMove(label: "Batch Rename (\(undoPairs.count) items)", pairs: undoPairs)
            PowerGitEngine.invalidateCache()
        }
        return results
    }

    static func openInTerminal(_ path: String) {
        var isDir: ObjCBool = false
        let exists = FileManager.default.fileExists(atPath: path, isDirectory: &isDir)
        let targetDir = (exists && isDir.boolValue) ? URL(fileURLWithPath: path) : URL(fileURLWithPath: path).deletingLastPathComponent()
        let termURL = URL(fileURLWithPath: "/System/Applications/Utilities/Terminal.app")
        NSWorkspace.shared.open([targetDir], withApplicationAt: termURL, configuration: NSWorkspace.OpenConfiguration())
    }

    static func emptyTrash(indexDB: IndexDB) throws -> Int {
        let fm = FileManager.default
        let trashURL = (try? fm.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false))
            ?? fm.homeDirectoryForCurrentUser.appendingPathComponent(".Trash")
        let items = (try? fm.contentsOfDirectory(at: trashURL, includingPropertiesForKeys: nil, options: [])) ?? []
        var count = 0
        var removedPaths: [String] = []
        for item in items {
            if (try? fm.removeItem(at: item)) != nil {
                count += 1
                removedPaths.append(item.path)
            }
        }
        if !removedPaths.isEmpty { indexDB.removePaths(removedPaths) }
        return count
    }

    static func ejectVolume(_ path: String) throws {
        try NSWorkspace.shared.unmountAndEjectDevice(at: URL(fileURLWithPath: path))
    }
}
