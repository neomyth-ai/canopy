import Cocoa
import UniformTypeIdentifiers

struct SidebarLocation {
    let id: String
    let name: String
    let path: String
    let kind: String          // "cloud" | "internal" | "external" | "offline" | "favorite" | "trash"
    let icon: String          // distinct drive/folder icon key
    let isEjectable: Bool
    let isOnline: Bool
    let volumeUUID: String
    let totalBytes: Int64
    let freeBytes: Int64

    func toDict() -> [String: Any] {
        return [
            "id": id,
            "name": name,
            "path": path,
            "kind": kind,
            "icon": icon,
            "isEjectable": isEjectable,
            "isOnline": isOnline,
            "volumeUUID": volumeUUID,
            "totalBytes": totalBytes,
            "freeBytes": freeBytes
        ]
    }
}

struct FileEntryInfo {
    let name: String
    let path: String
    let parentPath: String
    let isDir: Bool
    let isPackage: Bool
    let isSymlink: Bool
    let size: Int64
    let allocatedSize: Int64
    let mtime: Double
    let ctime: Double
    let atime: Double
    let ext: String
    let kind: String
    let kindLabel: String
    let tags: [String]
    let cloudState: String    // "local" | "cloud_downloaded" | "cloud_stub"
    var childCount: Int       // -1 if unknown
    var calcSize: Int64       // -1 if unknown
    var isOffline: Bool

    func toDict() -> [String: Any] {
        return [
            "name": name,
            "path": path,
            "parentPath": parentPath,
            "isDir": isDir,
            "isPackage": isPackage,
            "isSymlink": isSymlink,
            "size": size,
            "allocatedSize": allocatedSize,
            "mtime": mtime,
            "ctime": ctime,
            "atime": atime,
            "ext": ext,
            "kind": kind,
            "kindLabel": kindLabel,
            "tags": tags,
            "cloudState": cloudState,
            "childCount": childCount,
            "calcSize": calcSize,
            "isOffline": isOffline
        ]
    }
}

enum FSInspector {
    /// Minimal 9-key APFS `getattrlistbulk` vnode set for local folders — avoids LaunchServices UTType, DiskArbitration volume queries, and `fileproviderd` IPC on every file!
    static let localResourceKeys: Set<URLResourceKey> = [
        .isDirectoryKey,
        .isPackageKey,
        .isSymbolicLinkKey,
        .isAliasFileKey,
        .fileSizeKey,
        .totalFileAllocatedSizeKey,
        .contentModificationDateKey,
        .creationDateKey,
        .tagNamesKey
    ]

    /// Extended key set used ONLY for cloud-mounted directories (`~/Library/CloudStorage` & `iCloud Drive`).
    static let cloudResourceKeys: Set<URLResourceKey> = localResourceKeys.union([
        .isUbiquitousItemKey,
        .ubiquitousItemIsUploadedKey,
        .ubiquitousItemIsUploadingKey,
        .ubiquitousItemUploadingErrorKey,
        .ubiquitousItemIsDownloadingKey,
        .ubiquitousItemDownloadingStatusKey
    ])

    static func directoryResourceKeys(forPath path: String) -> [URLResourceKey] {
        return Array(isCloudPath(path) ? cloudResourceKeys : localResourceKeys)
    }

    static let crawlResourceKeys: Set<URLResourceKey> = [
        .isDirectoryKey,
        .isPackageKey,
        .isSymbolicLinkKey,
        .fileSizeKey,
        .totalFileAllocatedSizeKey,
        .contentModificationDateKey,
        .creationDateKey,
        .tagNamesKey,
        .isUbiquitousItemKey,
        .ubiquitousItemDownloadingStatusKey
    ]

    static let videoExts: Set<String> = ["mp4", "mov", "m4v", "mkv", "webm", "avi", "mxf", "prores", "prproj", "fcpxml"]
    static let audioExts: Set<String> = ["wav", "mp3", "aac", "m4a", "flac", "ogg", "aif", "aiff"]
    static let imageExts: Set<String> = ["png", "jpg", "jpeg", "webp", "heic", "gif", "tif", "tiff", "psd", "svg", "exr", "dng", "cr2", "arw"]
    static let archiveExts: Set<String> = ["zip", "dmg", "pkg", "tar", "gz", "tgz", "7z", "rar", "iso"]
    static let docExts: Set<String> = ["pdf", "doc", "docx", "rtf", "txt", "md", "pages", "pptx", "ppt", "key"]
    static let sheetExts: Set<String> = ["xlsx", "xls", "csv", "numbers", "tsv"]
    static let codeExts: Set<String> = ["swift", "py", "js", "ts", "tsx", "jsx", "json", "html", "css", "sh", "zsh", "yml", "yaml", "sql", "xml"]

    static func classifyKind(isDir: Bool, isPackage: Bool, ext: String) -> String {
        if isPackage { return ext == "app" ? "app" : "package" }
        if isDir { return "folder" }
        if ext == "pdf" { return "pdf" }
        if videoExts.contains(ext) { return "video" }
        if audioExts.contains(ext) { return "audio" }
        if imageExts.contains(ext) { return "image" }
        if sheetExts.contains(ext) { return "sheet" }
        if docExts.contains(ext) { return "doc" }
        if archiveExts.contains(ext) { return "archive" }
        if codeExts.contains(ext) { return "code" }
        return "file"
    }

    static func isCloudPath(_ path: String) -> Bool {
        return path.contains("/Library/CloudStorage/") || path.contains("/Library/Mobile Documents/")
    }

    static func cloudProviderName(for path: String) -> String {
        if path.contains("/Library/Mobile Documents/") { return "iCloud Drive" }
        if let r = path.range(of: "/Library/CloudStorage/") {
            let sub = String(path[r.upperBound...]).lowercased()
            if sub.hasPrefix("googledrive") { return "Google Drive" }
            if sub.hasPrefix("onedrive") { return "OneDrive" }
            if sub.hasPrefix("dropbox") { return "Dropbox" }
            if sub.hasPrefix("box") { return "Box" }
            return "Cloud Drive"
        }
        return "Cloud"
    }

    static func scanCloudSync(folderPaths: Set<String>) -> (
        hasCloud: Bool,
        provider: String,
        uploading: Int,
        downloading: Int,
        pendingBytes: Int64,
        sampleFile: String,
        syncingFolders: Set<String>
    ) {
        let cloudDirs = folderPaths.filter { !$0.hasPrefix("__") && isCloudPath($0) }
        guard !cloudDirs.isEmpty else {
            return (false, "", 0, 0, 0, "", [])
        }
        let fm = FileManager.default
        let syncKeys: [URLResourceKey] = [
            .isDirectoryKey,
            .isPackageKey,
            .fileSizeKey,
            .contentModificationDateKey,
            .isUbiquitousItemKey,
            .ubiquitousItemIsUploadedKey,
            .ubiquitousItemIsUploadingKey,
            .ubiquitousItemUploadingErrorKey,
            .ubiquitousItemIsDownloadingKey
        ]
        let nowTs = Date().timeIntervalSince1970
        var provider = ""
        var uploading = 0
        var downloading = 0
        var pendingBytes: Int64 = 0
        var sampleFile = ""
        var syncingFolders: Set<String> = []

        for dir in cloudDirs {
            if provider.isEmpty { provider = cloudProviderName(for: dir) }
            let dirURL = URL(fileURLWithPath: dir, isDirectory: true)
            guard let items = try? fm.contentsOfDirectory(at: dirURL, includingPropertiesForKeys: syncKeys, options: [.skipsHiddenFiles]) else {
                continue
            }
            for u in items.prefix(600) {
                guard let rv = try? u.resourceValues(forKeys: Set(syncKeys)) else { continue }
                let isDir = (rv.isDirectory ?? false) && !(rv.isPackage ?? false)
                if isDir { continue }
                let isUbiq = rv.isUbiquitousItem ?? false
                let mtime = rv.contentModificationDate?.timeIntervalSince1970 ?? 0
                let isFreshlyQueuedUpload = isUbiq &&
                    (rv.ubiquitousItemIsUploaded == false) &&
                    (rv.ubiquitousItemUploadingError == nil) &&
                    (mtime > 0 && (nowTs - mtime) < 18.0)
                let isUp = (rv.ubiquitousItemIsUploading == true) || isFreshlyQueuedUpload
                let isDown = (rv.ubiquitousItemIsDownloading == true)
                if isUp || isDown {
                    if isUp { uploading += 1 }
                    if isDown { downloading += 1 }
                    pendingBytes += Int64(rv.fileSize ?? 0)
                    if sampleFile.isEmpty { sampleFile = u.lastPathComponent }
                    syncingFolders.insert(dir)
                }
            }
        }
        return (true, provider.isEmpty ? "Cloud" : provider, uploading, downloading, pendingBytes, sampleFile, syncingFolders)
    }

    /// Returns false ONLY when the underlying external volume or cloud provider mount root itself is unplugged/unmounted.
    /// If the drive IS online and a specific subfolder path no longer exists, returns true (meaning the subfolder was deleted/moved).
    static func isVolumeMounted(for path: String) -> Bool {
        let fm = FileManager.default
        if path.hasPrefix("/Volumes/") {
            let comps = (path as NSString).pathComponents
            if comps.count >= 3 {
                let volRoot = "/Volumes/" + comps[2]
                if !fm.fileExists(atPath: volRoot) {
                    return false
                }
            }
        }
        if let range = path.range(of: "/Library/CloudStorage/") {
            let after = path[range.upperBound...]
            if let provider = after.split(separator: "/").first {
                let cloudRoot = String(path[..<range.upperBound]) + String(provider)
                if !fm.fileExists(atPath: cloudRoot) {
                    return false
                }
            }
        }
        return true
    }

    /// Inspects metadata ONLY (zero file stream opens, zero cloud hydration, zero per-file LaunchServices UTType lookup).
    static func inspect(_ url: URL, cachedSize: Int64 = -1, cachedChildren: Int = -1) -> FileEntryInfo? {
        let path = url.path
        let cloudPath = isCloudPath(path)
        let keys = cloudPath ? cloudResourceKeys : localResourceKeys
        guard let rv = try? url.resourceValues(forKeys: keys) else { return nil }
        let name = url.lastPathComponent.isEmpty ? path : url.lastPathComponent
        let isPackage = rv.isPackage ?? false
        let isSymlink = (rv.isSymbolicLink ?? false) || (rv.isAliasFile ?? false)
        let rawDir = rv.isDirectory ?? false
        let isDir = rawDir && !isPackage
        let ext = url.pathExtension.lowercased()
        let size = Int64(rv.fileSize ?? 0)
        let alloc = Int64(rv.totalFileAllocatedSize ?? 0)
        let mtime = rv.contentModificationDate?.timeIntervalSince1970 ?? 0
        let ctime = rv.creationDate?.timeIntervalSince1970 ?? mtime
        let kind = classifyKind(isDir: isDir, isPackage: isPackage, ext: ext)
        let kindLabel = isDir ? "Folder" : (isPackage ? (ext == "app" ? "Application" : "Package") : (ext.isEmpty ? "Document" : "\(ext.uppercased()) File"))

        let rawTags = rv.tagNames ?? []
        let cleanTags = rawTags.isEmpty ? [] : rawTags.map { t -> String in
            return t.components(separatedBy: "\n").first ?? t
        }

        var cloudState = "local"
        if cloudPath || (rv.isUbiquitousItem ?? false) {
            let nowTs = Date().timeIntervalSince1970
            let isFreshQueued = (rv.isUbiquitousItem ?? false) &&
                (rv.ubiquitousItemIsUploaded == false) &&
                (rv.ubiquitousItemUploadingError == nil) &&
                !isDir &&
                (mtime > 0 && (nowTs - mtime) < 18.0)
            if rv.ubiquitousItemIsDownloading == true {
                cloudState = "cloud_downloading"
            } else if rv.ubiquitousItemIsUploading == true || isFreshQueued {
                cloudState = "cloud_uploading"
            } else if let dlStatus = rv.ubiquitousItemDownloadingStatus, dlStatus == .notDownloaded {
                cloudState = "cloud_stub"
            } else if !isDir && size > 0 && alloc == 0 {
                cloudState = "cloud_stub"
            } else {
                cloudState = "cloud_downloaded"
            }
        }

        return FileEntryInfo(
            name: name,
            path: path,
            parentPath: url.deletingLastPathComponent().path,
            isDir: isDir,
            isPackage: isPackage,
            isSymlink: isSymlink,
            size: isDir ? (cachedSize >= 0 ? cachedSize : 0) : size,
            allocatedSize: alloc,
            mtime: mtime,
            ctime: ctime,
            atime: mtime,
            ext: ext,
            kind: kind,
            kindLabel: kindLabel,
            tags: cleanTags,
            cloudState: cloudState,
            childCount: cachedChildren,
            calcSize: cachedSize,
            isOffline: false
        )
    }

    /// Ultra-lightweight metadata inspector for background crawler (skips heavy UTType localization & extra volume syscalls).
    static func inspectForCrawl(_ url: URL) -> FileEntryInfo? {
        guard let rv = try? url.resourceValues(forKeys: crawlResourceKeys) else { return nil }
        let path = url.path
        let name = url.lastPathComponent
        if name.isEmpty { return nil }
        let isPackage = rv.isPackage ?? false
        let isSymlink = rv.isSymbolicLink ?? false
        let rawDir = rv.isDirectory ?? false
        let isDir = rawDir && !isPackage
        let ext = url.pathExtension.lowercased()
        let size = Int64(rv.fileSize ?? 0)
        let alloc = Int64(rv.totalFileAllocatedSize ?? 0)
        let mtime = rv.contentModificationDate?.timeIntervalSince1970 ?? 0
        let ctime = rv.creationDate?.timeIntervalSince1970 ?? mtime
        let kind = classifyKind(isDir: isDir, isPackage: isPackage, ext: ext)

        let rawTags = rv.tagNames ?? []
        let cleanTags = rawTags.isEmpty ? [] : rawTags.map { $0.components(separatedBy: "\n").first ?? $0 }

        var cloudState = "local"
        if isCloudPath(path) || (rv.isUbiquitousItem ?? false) {
            if rv.ubiquitousItemIsDownloading == true {
                cloudState = "cloud_downloading"
            } else if rv.ubiquitousItemIsUploading == true || ((rv.isUbiquitousItem ?? false) && rv.ubiquitousItemIsUploaded == false && !isDir) {
                cloudState = "cloud_uploading"
            } else if let dlStatus = rv.ubiquitousItemDownloadingStatus, dlStatus == .notDownloaded {
                cloudState = "cloud_stub"
            } else if !isDir && size > 0 && alloc == 0 {
                cloudState = "cloud_stub"
            } else {
                cloudState = "cloud_downloaded"
            }
        }

        return FileEntryInfo(
            name: name,
            path: path,
            parentPath: url.deletingLastPathComponent().path,
            isDir: isDir,
            isPackage: isPackage,
            isSymlink: isSymlink,
            size: isDir ? 0 : size,
            allocatedSize: alloc,
            mtime: mtime,
            ctime: ctime,
            atime: mtime,
            ext: ext,
            kind: kind,
            kindLabel: isDir ? "Folder" : (ext.isEmpty ? "File" : "\(ext.uppercased()) File"),
            tags: cleanTags,
            cloudState: cloudState,
            childCount: -1,
            calcSize: -1,
            isOffline: false
        )
    }

    private static let volUUIDLock = NSLock()
    private static var volUUIDCache: [String: (ts: CFAbsoluteTime, uuid: String)] = [:]

    static func volumeUUID(for path: String) -> String {
        if path.contains("/Library/CloudStorage/") {
            let parts = path.components(separatedBy: "/Library/CloudStorage/")
            if parts.count > 1 {
                let mountName = parts[1].components(separatedBy: "/").first ?? "cloud"
                return "cloud:\(mountName)"
            }
        }
        if path.contains("/Library/Mobile Documents/") {
            return "cloud:icloud"
        }
        let comps = (path as NSString).pathComponents
        let mountKey: String
        if path.hasPrefix("/Volumes/"), comps.count >= 3 {
            mountKey = "/Volumes/" + comps[2]
        } else {
            mountKey = "/"
        }
        let now = CFAbsoluteTimeGetCurrent()
        volUUIDLock.lock()
        if let hit = volUUIDCache[mountKey], (now - hit.ts) < 30.0 {
            volUUIDLock.unlock()
            return hit.uuid
        }
        volUUIDLock.unlock()

        let u = URL(fileURLWithPath: path)
        let resolved: String
        if let uuid = (try? u.resourceValues(forKeys: [.volumeUUIDStringKey]))?.volumeUUIDString, !uuid.isEmpty {
            resolved = uuid
        } else {
            resolved = "vol:\(u.pathComponents.prefix(3).joined(separator: "/"))"
        }
        volUUIDLock.lock()
        volUUIDCache[mountKey] = (now, resolved)
        volUUIDLock.unlock()
        return resolved
    }

    private static func cloudProviderIcon(for folderName: String) -> String {
        let lower = folderName.lowercased()
        if lower.contains("googledrive") { return "gdrive" }
        if lower.contains("onedrive") { return "onedrive" }
        if lower.contains("dropbox") { return "dropbox" }
        if lower.contains("box") { return "boxcloud" }
        return "cloud"
    }

    static func discoverSidebar(indexDB: IndexDB?) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let homePath = home.path
        let homeName = home.lastPathComponent

        // 1. Favorites (with distinct animated icons per item)
        var favorites: [[String: Any]] = [
            SidebarLocation(id: "fav:recents", name: "Recents", path: "__SPECIAL__/recents", kind: "favorite", icon: "recents", isEjectable: false, isOnline: true, volumeUUID: "special", totalBytes: 0, freeBytes: 0).toDict()
        ]
        let candidateFavs: [(String, String, String)] = [
            ("Applications", "/Applications", "apps"),
            (homeName, homePath, "home"),
            ("Desktop", home.appendingPathComponent("Desktop").path, "desktop"),
            ("Documents", home.appendingPathComponent("Documents").path, "documents"),
            ("Downloads", home.appendingPathComponent("Downloads").path, "downloads"),
            ("Pictures", home.appendingPathComponent("Pictures").path, "pictures"),
            ("Movies", home.appendingPathComponent("Movies").path, "movies"),
            ("Music", home.appendingPathComponent("Music").path, "music")
        ]
        for (label, p, ic) in candidateFavs where fm.fileExists(atPath: p) {
            favorites.append(SidebarLocation(
                id: "fav:\(p)", name: label, path: p, kind: "favorite", icon: ic,
                isEjectable: false, isOnline: true, volumeUUID: volumeUUID(for: p), totalBytes: 0, freeBytes: 0
            ).toDict())
        }
        let icloudPath = home.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs").path
        if fm.fileExists(atPath: icloudPath) {
            favorites.append(SidebarLocation(
                id: "fav:icloud", name: "iCloud Drive", path: icloudPath, kind: "cloud", icon: "icloud",
                isEjectable: false, isOnline: true, volumeUUID: "cloud:icloud", totalBytes: 0, freeBytes: 0
            ).toDict())
        }

        // 2. Locations (every drive & cloud service gets its own bespoke icon!)
        var locations: [[String: Any]] = []
        var seenUUIDs: Set<String> = []
        var seenPaths: Set<String> = []

        if fm.fileExists(atPath: icloudPath) {
            locations.append(SidebarLocation(
                id: "loc:icloud", name: "iCloud Drive", path: icloudPath, kind: "cloud", icon: "icloud",
                isEjectable: false, isOnline: true, volumeUUID: "cloud:icloud", totalBytes: 0, freeBytes: 0
            ).toDict())
            seenUUIDs.insert("cloud:icloud")
            seenPaths.insert(icloudPath)
        }

        let cloudRoot = home.appendingPathComponent("Library/CloudStorage")
        if let cloudDirs = try? fm.contentsOfDirectory(at: cloudRoot, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) {
            for cd in cloudDirs.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
                let p = cd.path
                let uuid = "cloud:\(cd.lastPathComponent)"
                seenUUIDs.insert(uuid)
                seenPaths.insert(p)
                locations.append(SidebarLocation(
                    id: "loc:\(uuid)", name: cd.lastPathComponent, path: p, kind: "cloud",
                    icon: cloudProviderIcon(for: cd.lastPathComponent),
                    isEjectable: false, isOnline: true, volumeUUID: uuid, totalBytes: 0, freeBytes: 0
                ).toDict())
            }
        }

        locations.append(SidebarLocation(
            id: "loc:home", name: homeName, path: homePath, kind: "internal", icon: "macmini",
            isEjectable: false, isOnline: true, volumeUUID: volumeUUID(for: homePath), totalBytes: 0, freeBytes: 0
        ).toDict())

        let volKeys: [URLResourceKey] = [
            .volumeNameKey, .volumeUUIDStringKey, .volumeIsRemovableKey,
            .volumeIsEjectableKey, .volumeIsInternalKey, .volumeTotalCapacityKey, .volumeAvailableCapacityKey
        ]
        if let vols = fm.mountedVolumeURLs(includingResourceValuesForKeys: volKeys, options: [.skipHiddenVolumes]) {
            for v in vols {
                let vp = v.path
                if vp.hasPrefix("/System/Volumes/") { continue }
                let rv = try? v.resourceValues(forKeys: Set(volKeys))
                let vname = rv?.volumeName ?? (vp == "/" ? "Macintosh HD" : v.lastPathComponent)
                let uuid = rv?.volumeUUIDString ?? volumeUUID(for: vp)
                let removable = (rv?.volumeIsRemovable ?? false) || (rv?.volumeIsEjectable ?? false) || (vp.hasPrefix("/Volumes/") && vp != "/")
                let isHomeHost = homePath.hasPrefix(vp + "/")
                let total = Int64(rv?.volumeTotalCapacity ?? 0)
                let avail = Int64(rv?.volumeAvailableCapacity ?? 0)
                let kind = (vp == "/") ? "internal" : "external"

                let driveIcon: String
                if vp == "/" {
                    driveIcon = "macssd"
                } else if isHomeHost {
                    driveIcon = "bootssd"
                } else if (rv?.volumeIsRemovable ?? false) && total < 260_000_000_000 {
                    driveIcon = "sdcard"
                } else {
                    driveIcon = "vaultdrive"
                }

                seenUUIDs.insert(uuid)
                seenPaths.insert(vp)
                indexDB?.upsertVolume(uuid: uuid, name: vname, mountPath: vp, kind: kind, totalBytes: total, freeBytes: avail)

                locations.append(SidebarLocation(
                    id: "vol:\(uuid)",
                    name: vname,
                    path: vp,
                    kind: kind,
                    icon: driveIcon,
                    isEjectable: removable && vp != "/" && !isHomeHost,
                    isOnline: true,
                    volumeUUID: uuid,
                    totalBytes: total,
                    freeBytes: avail
                ).toDict())
            }
        }

        if let offlineVols = indexDB?.listVolumes() {
            for ov in offlineVols {
                guard let uuid = ov["uuid"] as? String,
                      let mp = ov["mountPath"] as? String,
                      let name = ov["name"] as? String else { continue }
                if seenUUIDs.contains(uuid) || seenPaths.contains(mp) { continue }
                if mp == "/" || fm.fileExists(atPath: mp) { continue }
                let count = ov["entryCount"] as? Int ?? 0
                if count == 0 { continue }
                locations.append(SidebarLocation(
                    id: "offline:\(uuid)",
                    name: name,
                    path: mp,
                    kind: "offline",
                    icon: "offlinevault",
                    isEjectable: false,
                    isOnline: false,
                    volumeUUID: uuid,
                    totalBytes: ov["totalBytes"] as? Int64 ?? 0,
                    freeBytes: ov["freeBytes"] as? Int64 ?? 0
                ).toDict())
            }
        }

        let trashPath = (try? fm.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false).path)
            ?? home.appendingPathComponent(".Trash").path
        locations.append(SidebarLocation(
            id: "loc:trash", name: "Trash", path: trashPath, kind: "trash", icon: "trash",
            isEjectable: false, isOnline: true, volumeUUID: "trash", totalBytes: 0, freeBytes: 0
        ).toDict())

        return [
            "homePath": homePath,
            "favorites": favorites,
            "locations": locations,
            "tags": [
                ["name": "Red", "color": "#ef4444"],
                ["name": "Orange", "color": "#f97316"],
                ["name": "Yellow", "color": "#eab308"],
                ["name": "Green", "color": "#22c55e"],
                ["name": "Blue", "color": "#3b82f6"],
                ["name": "Purple", "color": "#a855f7"],
                ["name": "Gray", "color": "#94a3b8"]
            ]
        ]
    }
}
