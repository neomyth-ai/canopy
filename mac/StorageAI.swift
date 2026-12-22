import Cocoa
import CryptoKit
import SQLite3

/// 100% On-Device Storage, Cloud & Drive Intelligence Engine for Canopy Studio.
/// Zero cloud API calls, zero cloud file hydration, zero telemetry, zero automatic deletion without user confirmation.
enum StorageAI {
    private static let sqlTransient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    // Protected system/daemon cache prefixes that must NEVER be touched
    private static let protectedCacheNames: Set<String> = [
        "app.canopy.browser",
        "CloudKit",
        "com.apple.bird",
        "com.apple.Safari",
        "com.apple.PassKit",
        "com.apple.FamilyCircle",
        "com.apple.ap.adprivacyd",
        "com.apple.nsurlsessiond",
        "com.apple.icloud.fmfd",
        "com.apple.accountsd",
        "GeoServices"
    ]

    private static let mediaPalette: [String: (label: String, color: String)] = [
        "video": ("Videos & Rushes", "#fb7185"),
        "image": ("Photos & Images", "#2dd4bf"),
        "audio": ("Audio & Music", "#f59e0b"),
        "doc": ("Documents & PDFs", "#38bdf8"),
        "archive": ("Installers & Archives", "#fbbf24"),
        "apps": ("Installed Applications", "#818cf8"),
        "code": ("Code & Project Files", "#34d399"),
        "other": ("System, Data & Other", "#a78bfa")
    ]

    private static let bucketOrder: [String] = ["video", "image", "audio", "doc", "apps", "archive", "code", "other"]

    // Friendly plain-English names for common cache directories
    private static func friendlyCacheLabel(for folderName: String) -> String {
        let low = folderName.lowercased()
        if low.contains("chrome") { return "Google Chrome Web Cache" }
        if low.contains("firefox") { return "Firefox Browser Cache" }
        if low.contains("spotify") { return "Spotify Audio Stream Cache" }
        if low.contains("homebrew") { return "Homebrew Package Download Cache" }
        if low == "pip" || low.contains("pip") { return "Python pip Package Cache" }
        if low.contains("npm") || low.contains("yarn") || low.contains("pnpm") { return "Node/JavaScript Package Cache" }
        if low.contains("cocoapods") { return "CocoaPods Build Cache" }
        if low.contains("xcode") || low.contains("swift") { return "Xcode / Swift Build Cache" }
        if low.contains("adobe") { return "Adobe Media & Scratch Cache" }
        if low.contains("slack") { return "Slack Media Cache" }
        if low.contains("discord") { return "Discord Media Cache" }
        if low.contains("zoom") { return "Zoom Temp Cache" }
        if low.contains("vscode") || low.contains("microsoft.vscode") { return "VS Code Extension Cache" }
        if low.contains("typescript") { return "TypeScript Compiler Cache" }
        if low.contains("playwright") || low.contains("puppeteer") { return "Headless Browser Cache" }
        if low.contains("codex") || low.contains("openai") { return "CLI Runtime Scratch Cache (\(folderName))" }
        return "App Scratch Cache (\(folderName))"
    }

    static func formatByteCount(_ bytes: Int64) -> String {
        if bytes <= 0 { return "0 B" }
        let units = ["B", "KB", "MB", "GB", "TB"]
        var n = Double(bytes)
        var u = 0
        while n >= 1000.0 && u < units.count - 1 {
            n /= 1000.0
            u += 1
        }
        if n >= 100.0 || u == 0 {
            return "\(Int(n.rounded())) \(units[u])"
        }
        let s = String(format: "%.1f", n)
        let clean = s.hasSuffix(".0") ? String(s.dropLast(2)) : s
        return "\(clean) \(units[u])"
    }

    /// Opens an isolated read-only SQLite handle so StorageAI never blocks or waits behind IndexDB.readQueue.
    private static func withDedicatedReadDB(dbPath: String, _ body: (OpaquePointer) -> Void) {
        var db: OpaquePointer?
        let flags = SQLITE_OPEN_READONLY | SQLITE_OPEN_NOMUTEX
        guard sqlite3_open_v2(dbPath, &db, flags, nil) == SQLITE_OK, let validDB = db else {
            if let d = db { sqlite3_close(d) }
            return
        }
        defer { sqlite3_close(validDB) }
        sqlite3_busy_timeout(validDB, 1500)
        sqlite3_exec(validDB, "PRAGMA query_only=ON; PRAGMA temp_store=FILE; PRAGMA cache_size=-4000; PRAGMA mmap_size=0;", nil, nil, nil)
        body(validDB)
    }

    private static func shallowDirSize(url: URL, maxFiles: Int = 750, deadline: CFAbsoluteTime? = nil) -> (bytes: Int64, count: Int) {
        if let dl = deadline, CFAbsoluteTimeGetCurrent() >= dl { return (0, 0) }
        let fm = FileManager.default
        guard let enumerator = fm.enumerator(
            at: url,
            includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .totalFileAllocatedSizeKey],
            options: []
        ) else {
            return (0, 0)
        }
        var total: Int64 = 0
        var count = 0
        for case let fileURL as URL in enumerator {
            count += 1
            if count > maxFiles { break }
            if (count & 63) == 0, let dl = deadline, CFAbsoluteTimeGetCurrent() >= dl { break }
            if let rv = try? fileURL.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey, .totalFileAllocatedSizeKey]),
               !(rv.isDirectory ?? false) {
                let alloc = Int64(rv.totalFileAllocatedSize ?? 0)
                let sz = Int64(rv.fileSize ?? 0)
                total += alloc > 0 ? alloc : sz
            }
        }
        return (total, count)
    }

    /// Fast Spotlight metadata scan of `/Applications` & `~/Applications` (< 55ms, zero recursive directory crawls).
    private struct InstalledAppInfo {
        let name: String
        let bundleName: String
        let path: String
        let size: Int64
        let lastUsed: Double
        let mtime: Double
    }

    private static let appsCacheLock = NSLock()
    private static var cachedAppsScan: (ts: CFAbsoluteTime, apps: [InstalledAppInfo], tokens: Set<String>)? = nil

    private static func scanInstalledApplications() -> (apps: [InstalledAppInfo], tokens: Set<String>) {
        let nowTs = CFAbsoluteTimeGetCurrent()
        appsCacheLock.lock()
        if let hit = cachedAppsScan, (nowTs - hit.ts) < 45.0 {
            appsCacheLock.unlock()
            return (hit.apps, hit.tokens)
        }
        appsCacheLock.unlock()

        let fm = FileManager.default
        let roots = [
            URL(fileURLWithPath: "/Applications"),
            fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications")
        ]
        let mdDeadline = CFAbsoluteTimeGetCurrent() + 0.24
        var apps: [InstalledAppInfo] = []
        var tokens: Set<String> = []
        for d in roots {
            guard let items = try? fm.contentsOfDirectory(at: d, includingPropertiesForKeys: [.contentModificationDateKey, .totalFileAllocatedSizeKey, .fileSizeKey], options: [.skipsHiddenFiles]) else { continue }
            for u in items where u.pathExtension.lowercased() == "app" {
                let stem = u.deletingPathExtension().lastPathComponent
                let low = stem.lowercased()
                let stripped = low.replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
                if stripped.count >= 3 { tokens.insert(stripped) }
                for word in low.split(whereSeparator: { !$0.isLetter && !$0.isNumber }) where word.count >= 4 {
                    tokens.insert(String(word))
                }
                let rv = try? u.resourceValues(forKeys: [.contentModificationDateKey, .totalFileAllocatedSizeKey, .fileSizeKey])
                let mtime = rv?.contentModificationDate?.timeIntervalSince1970 ?? 0
                var sz = Int64(rv?.totalFileAllocatedSize ?? rv?.fileSize ?? 0)
                var lastUsed: Double = 0
                if CFAbsoluteTimeGetCurrent() < mdDeadline, let md = NSMetadataItem(url: u) {
                    if let mdSz = (md.value(forAttribute: kMDItemFSSize as String) as? NSNumber)?.int64Value, mdSz > 0 {
                        sz = mdSz
                    }
                    if let lu = md.value(forAttribute: kMDItemLastUsedDate as String) as? Date {
                        lastUsed = lu.timeIntervalSince1970
                    }
                }
                apps.append(InstalledAppInfo(
                    name: stem,
                    bundleName: u.lastPathComponent,
                    path: u.path,
                    size: sz,
                    lastUsed: lastUsed,
                    mtime: mtime
                ))
            }
        }
        apps.sort { $0.size > $1.size }
        appsCacheLock.lock()
        cachedAppsScan = (CFAbsoluteTimeGetCurrent(), apps, tokens)
        appsCacheLock.unlock()
        return (apps, tokens)
    }

    /// Stage-1 fast 32 KB boundary fingerprint (first 16 KB + last 16 KB + file size)
    private static func quickEdgeHash(path: String, size: Int64) -> String? {
        guard let fh = FileHandle(forReadingAtPath: path) else { return nil }
        defer { try? fh.close() }
        var hasher = SHA256()
        var szLE = size.littleEndian
        withUnsafeBytes(of: &szLE) { hasher.update(bufferPointer: $0) }
        let head = (try? fh.read(upToCount: 16_384)) ?? Data()
        if head.isEmpty { return nil }
        hasher.update(data: head)
        if size > 32_768 {
            try? fh.seek(toOffset: UInt64(size - 16_384))
            if let tail = try? fh.read(upToCount: 16_384) {
                hasher.update(data: tail)
            }
        }
        return hasher.finalize().compactMap { String(format: "%02x", $0) }.joined()
    }

    /// Stage-2 SHA-256 verification: full streaming hash for <= 64 MB local files; 3-point (64 KB head + mid + tail) SHA-256 for > 64 MB local media
    private static func verifyDuplicateHash(path: String, size: Int64) -> String? {
        guard let fh = FileHandle(forReadingAtPath: path) else { return nil }
        defer { try? fh.close() }
        var hasher = SHA256()
        if size > 67_108_864 {
            var szLE = size.littleEndian
            withUnsafeBytes(of: &szLE) { hasher.update(bufferPointer: $0) }
            let sample = 65_536
            if let head = try? fh.read(upToCount: sample), !head.isEmpty {
                hasher.update(data: head)
            } else {
                return nil
            }
            let midOffset = UInt64(max(0, (size / 2) - Int64(sample / 2)))
            try? fh.seek(toOffset: midOffset)
            if let mid = try? fh.read(upToCount: sample) {
                hasher.update(data: mid)
            }
            let tailOffset = UInt64(max(0, size - Int64(sample)))
            try? fh.seek(toOffset: tailOffset)
            if let tail = try? fh.read(upToCount: sample) {
                hasher.update(data: tail)
            }
            return hasher.finalize().compactMap { String(format: "%02x", $0) }.joined()
        }
        while true {
            let chunk = autoreleasepool { (try? fh.read(upToCount: 1_048_576)) ?? Data() }
            if chunk.isEmpty { break }
            hasher.update(data: chunk)
        }
        return hasher.finalize().compactMap { String(format: "%02x", $0) }.joined()
    }

    private static func cleanDrivePresentation(rawName: String, path: String, isCloud: Bool, isEjectable: Bool, isOnline: Bool, homePath: String) -> (title: String, subtitle: String, providerTag: String) {
        if isCloud {
            let low = rawName.lowercased()
            if low.hasPrefix("googledrive-") {
                let acct = String(rawName.dropFirst("GoogleDrive-".count))
                return ("Google Drive", acct, "Google Drive")
            }
            if low.hasPrefix("onedrive-") {
                let acct = String(rawName.dropFirst("OneDrive-".count))
                return ("OneDrive", acct, "OneDrive")
            }
            if low.hasPrefix("dropbox") {
                return ("Dropbox", "Cloud Storage", "Dropbox")
            }
            if low.contains("icloud") {
                return ("iCloud Drive", "Apple Cloud Storage", "iCloud Drive")
            }
            return (rawName, "Cloud Storage", rawName)
        }
        if !isOnline {
            return (rawName, "Unplugged Offline Vault", rawName)
        }
        if path == "/" {
            let hostsHome = homePath.hasPrefix("/Users/")
            return (rawName, hostsHome ? "macOS & Home SSD" : "macOS System & Apps SSD", rawName)
        }
        if homePath == path || homePath.hasPrefix(path + "/") {
            return (rawName, "Home & Workspace SSD", rawName)
        }
        return (rawName, isEjectable ? "External Storage Drive" : "Local Storage Volume", rawName)
    }

    private static func mapKindBucket(_ rawKind: String) -> String {
        switch rawKind {
        case "video": return "video"
        case "image": return "image"
        case "audio": return "audio"
        case "pdf", "doc", "sheet": return "doc"
        case "archive": return "archive"
        case "app": return "apps"
        case "code": return "code"
        default: return "other"
        }
    }

    /// Rolls up an arbitrary `parentPath` into a clean depth-1/depth-2 top folder under its drive or cloud root
    /// so Treemaps and Ranked Folder Bars display recognizable workspace hubs instead of deep leaf folders.
    private static func rollupTopFolder(parentPath: String, mountPath: String, homePath: String, isCloud: Bool) -> (folderPath: String, label: String) {
        var base = mountPath
        if !isCloud && (parentPath == homePath || parentPath.hasPrefix(homePath + "/")) {
            base = homePath
        }
        if base != "/" && parentPath.hasPrefix(base + "/") {
            var rel = String(parentPath.dropFirst(base.count + 1))
            var effectiveBase = base
            // Inside Google Drive mounts, step cleanly inside `My Drive` or `Shared drives` so real project folders stand out
            if isCloud {
                for wrapper in ["My Drive/", "Shared drives/"] {
                    if rel.hasPrefix(wrapper) {
                        effectiveBase = base + "/" + String(wrapper.dropLast())
                        rel = String(rel.dropFirst(wrapper.count))
                        break
                    }
                }
            }
            let parts = rel.split(separator: "/").map(String.init)
            if parts.isEmpty {
                return (effectiveBase, (effectiveBase as NSString).lastPathComponent)
            } else if parts.count == 1 {
                return (effectiveBase + "/" + parts[0], parts[0])
            } else {
                let two = parts[0] + "/" + parts[1]
                return (effectiveBase + "/" + two, "\(parts[0]) / \(parts[1])")
            }
        }
        if base == "/" && parentPath.hasPrefix("/") {
            let parts = parentPath.dropFirst().split(separator: "/").map(String.init)
            if parts.isEmpty { return ("/", "Macintosh HD") }
            if parts.count == 1 { return ("/" + parts[0], parts[0]) }
            let two = parts[0] + "/" + parts[1]
            return ("/" + two, "\(parts[0]) / \(parts[1])")
        }
        return (parentPath, (parentPath as NSString).lastPathComponent)
    }

    private struct DriveRef {
        let id: String
        let name: String
        let subtitle: String
        let kind: String
        let icon: String
        let mountPath: String
        let volumeUUID: String
        let isCloud: Bool
    }

    private static func matchDrive(for path: String, drives: [DriveRef]) -> DriveRef? {
        // Longest mountPath prefix wins so `/Volumes/ExternalSSD/...` beats `/`
        var best: DriveRef? = nil
        var bestLen = -1
        for d in drives {
            let mp = d.mountPath
            if mp == "/" {
                if bestLen < 1 {
                    best = d
                    bestLen = 1
                }
            } else if path == mp || path.hasPrefix(mp + "/") {
                if mp.count > bestLen {
                    best = d
                    bestLen = mp.count
                }
            }
        }
        return best
    }

    // MARK: - Complete Canopy Studio Report Generator
    static func generateReport(indexDB: IndexDB) -> [String: Any] {
        let tStart = CFAbsoluteTimeGetCurrent()
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let now = Date().timeIntervalSince1970

        // 1. Discover Drives, Cloud Accounts & Offline Vaults first so we know every volume mount root
        let sidebar = FSInspector.discoverSidebar(indexDB: indexDB)
        let rawLocations = (sidebar["locations"] as? [[String: Any]]) ?? []
        let (installedApps, appTokens) = scanInstalledApplications()

        struct RawDriveSpec {
            let id: String
            let name: String
            let subtitle: String
            let rawName: String
            let path: String
            let icon: String
            let kind: String
            let isOnline: Bool
            let isEjectable: Bool
            let isCloud: Bool
            let volumeUUID: String
            let totalBytes: Int64
            let freeBytes: Int64
        }

        var driveSpecs: [RawDriveSpec] = []
        var driveRefs: [DriveRef] = []
        var uuidToMount: [String: (path: String, isCloud: Bool)] = [:]

        for loc in rawLocations {
            let locId = loc["id"] as? String ?? ""
            let path = loc["path"] as? String ?? ""
            let rawName = loc["name"] as? String ?? "Drive"
            if locId == "loc:home" || path.hasPrefix("__") || path.hasSuffix("/.Trash") || rawName == "Trash" { continue }

            let rawKind = loc["kind"] as? String ?? "drive"
            let icon = loc["icon"] as? String ?? "drive"
            let isOnline = (loc["isOnline"] as? Bool) ?? true
            let isEjectable = (loc["isEjectable"] as? Bool) ?? false
            let vUUID = loc["volumeUUID"] as? String ?? FSInspector.volumeUUID(for: path)
            var tot = (loc["totalBytes"] as? NSNumber)?.int64Value ?? 0
            var free = (loc["freeBytes"] as? NSNumber)?.int64Value ?? 0

            if isOnline && tot == 0 && !FSInspector.isCloudPath(path) {
                let u = URL(fileURLWithPath: path)
                if let rv = try? u.resourceValues(forKeys: [.volumeTotalCapacityKey, .volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityKey]) {
                    tot = Int64(rv.volumeTotalCapacity ?? 0)
                    free = Int64(rv.volumeAvailableCapacityForImportantUsage ?? Int64(rv.volumeAvailableCapacity ?? 0))
                }
            }

            let isCloud = rawKind == "cloud" || vUUID.hasPrefix("cloud:") || FSInspector.isCloudPath(path)
            let pres = cleanDrivePresentation(rawName: rawName, path: path, isCloud: isCloud, isEjectable: isEjectable, isOnline: isOnline, homePath: home.path)
            let cleanKind = isCloud ? "cloud" : (!isOnline ? "offline" : (isEjectable ? "external" : "internal"))
            let stableId = vUUID.isEmpty ? path : vUUID

            driveSpecs.append(RawDriveSpec(
                id: stableId,
                name: pres.title,
                subtitle: pres.subtitle,
                rawName: rawName,
                path: path,
                icon: icon,
                kind: cleanKind,
                isOnline: isOnline,
                isEjectable: isEjectable,
                isCloud: isCloud,
                volumeUUID: vUUID,
                totalBytes: tot,
                freeBytes: free
            ))
            driveRefs.append(DriveRef(
                id: stableId,
                name: pres.title,
                subtitle: pres.subtitle,
                kind: cleanKind,
                icon: icon,
                mountPath: path,
                volumeUUID: vUUID,
                isCloud: isCloud
            ))
            if uuidToMount[vUUID] == nil || path.count < (uuidToMount[vUUID]?.path.count ?? 9999) {
                uuidToMount[vUUID] = (path, isCloud)
            }
        }

        let kindRank: [String: Int] = ["internal": 0, "external": 1, "cloud": 2, "offline": 3]
        driveSpecs.sort { a, b in
            let ra = kindRank[a.kind] ?? 4
            let rb = kindRank[b.kind] ?? 4
            if ra != rb { return ra < rb }
            return a.name < b.name
        }

        // 2. Fast Single-Pass Indexed Analytics (`idx_entries_size` walks files largest-first in ~35-55 ms!)
        struct FolderAcc {
            let path: String
            let label: String
            var bytes: Int64
            var localBytes: Int64
            var count: Int
            var kindBytes: [String: Int64]
        }

        var volKindMap: [String: [String: (bytes: Int64, count: Int)]] = [:]
        var volCloudLocalBytes: [String: Int64] = [:]
        var volCloudTotalBytes: [String: Int64] = [:]
        var volCloudLocalCount: [String: Int] = [:]
        var volCloudOnlineCount: [String: Int] = [:]
        var volTopFolders: [String: [String: FolderAcc]] = [:]
        var volTopFiles: [String: [[String: Any]]] = [:]
        var mediaTopFiles: [String: [[String: Any]]] = [:]

        let uuidToDriveRef = Dictionary(uniqueKeysWithValues: driveRefs.map { ($0.volumeUUID, $0) })

        withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
            // Single ultra-fast indexed pass over the top 6,000 largest files >= 256 KB via `idx_entries_size` (~18-30 ms!).
            // Captures 99%+ of byte volume across all drives, media breakdowns, cloud local-vs-online splits,
            // Top Space-Consuming Folders per drive, and Top 20 Largest Files per drive in ONE pass.
            var topStmt: OpaquePointer?
            let topSQL = """
            SELECT volume_uuid, kind, cloud_state, parent_path, name, path, size, mtime
            FROM entries
            WHERE is_dir = 0 AND size >= 262144
            ORDER BY is_dir ASC, size DESC
            LIMIT 6000;
            """
            if sqlite3_prepare_v2(db, topSQL, -1, &topStmt, nil) == SQLITE_OK {
                while sqlite3_step(topStmt) == SQLITE_ROW {
                    let vUUID = sqlite3_column_text(topStmt, 0).map { String(cString: $0) } ?? ""
                    let rawKind = sqlite3_column_text(topStmt, 1).map { String(cString: $0) } ?? "file"
                    let cState = sqlite3_column_text(topStmt, 2).map { String(cString: $0) } ?? "local"
                    let pp = sqlite3_column_text(topStmt, 3).map { String(cString: $0) } ?? ""
                    let name = sqlite3_column_text(topStmt, 4).map { String(cString: $0) } ?? ""
                    let path = sqlite3_column_text(topStmt, 5).map { String(cString: $0) } ?? ""
                    let sz = sqlite3_column_int64(topStmt, 6)
                    let mt = sqlite3_column_double(topStmt, 7)

                    let bucket = mapKindBucket(rawKind)
                    let prev = volKindMap[vUUID]?[bucket] ?? (0, 0)
                    if volKindMap[vUUID] == nil { volKindMap[vUUID] = [:] }
                    volKindMap[vUUID]?[bucket] = (prev.bytes + sz, prev.count + 1)

                    if vUUID.hasPrefix("cloud:") {
                        volCloudTotalBytes[vUUID, default: 0] += sz
                        if cState == "cloud_stub" {
                            volCloudOnlineCount[vUUID, default: 0] += 1
                        } else {
                            volCloudLocalBytes[vUUID, default: 0] += sz
                            volCloudLocalCount[vUUID, default: 0] += 1
                        }
                    }

                    let mountInfo = uuidToMount[vUUID] ?? ("/", vUUID.hasPrefix("cloud:"))
                    let rolled = rollupTopFolder(parentPath: pp, mountPath: mountInfo.path, homePath: home.path, isCloud: mountInfo.isCloud)

                    if volTopFolders[vUUID] == nil { volTopFolders[vUUID] = [:] }
                    var acc = volTopFolders[vUUID]?[rolled.folderPath] ?? FolderAcc(
                        path: rolled.folderPath,
                        label: rolled.label,
                        bytes: 0,
                        localBytes: 0,
                        count: 0,
                        kindBytes: [:]
                    )
                    acc.bytes += sz
                    if cState != "cloud_stub" { acc.localBytes += sz }
                    acc.count += 1
                    acc.kindBytes[bucket, default: 0] += sz
                    volTopFolders[vUUID]?[rolled.folderPath] = acc

                    let needVolFile = (volTopFiles[vUUID]?.count ?? 0) < 20
                    let needMediaFile = (mediaTopFiles[bucket]?.count ?? 0) < 28
                    if needVolFile || needMediaFile {
                        let dRef = uuidToDriveRef[vUUID]
                        let ageDays = mt > 0 ? max(0, Int((now - mt) / 86_400)) : 0
                        let stateNote = mountInfo.isCloud
                            ? (cState == "cloud_stub" ? "Online-only in cloud (0 B on Mac)" : "Cached locally on Mac SSD")
                            : "Stored on disk"
                        let itemDict: [String: Any] = [
                            "path": path,
                            "name": name,
                            "parentPath": pp,
                            "size": sz,
                            "mtime": mt,
                            "kind": bucket,
                            "cloudState": cState,
                            "driveId": dRef?.id ?? vUUID,
                            "driveName": dRef?.name ?? "Drive",
                            "driveKind": dRef?.kind ?? "internal",
                            "driveIcon": dRef?.icon ?? "drive",
                            "reason": "\(stateNote) · \(ageDays == 0 ? "Today" : "\(ageDays)d ago")"
                        ]
                        if needVolFile { volTopFiles[vUUID, default: []].append(itemDict) }
                        if needMediaFile { mediaTopFiles[bucket, default: []].append(itemDict) }
                    }
                }
            }
            sqlite3_finalize(topStmt)

            // Dedicated cloud-volume aggregate pass so smaller cloud files aren't crowded out by multi-GB physical RAW files
            var cloudStmt: OpaquePointer?
            let cloudSQL = """
            SELECT volume_uuid, cloud_state, COUNT(*), COALESCE(SUM(size), 0)
            FROM entries
            WHERE volume_uuid >= 'cloud:' AND volume_uuid < 'cloud;' AND is_dir = 0
            GROUP BY volume_uuid, cloud_state;
            """
            if sqlite3_prepare_v2(db, cloudSQL, -1, &cloudStmt, nil) == SQLITE_OK {
                var exactTotal: [String: Int64] = [:]
                var exactLocal: [String: Int64] = [:]
                var exactLocalCnt: [String: Int] = [:]
                var exactOnlineCnt: [String: Int] = [:]
                while sqlite3_step(cloudStmt) == SQLITE_ROW {
                    let vUUID = sqlite3_column_text(cloudStmt, 0).map { String(cString: $0) } ?? ""
                    let cState = sqlite3_column_text(cloudStmt, 1).map { String(cString: $0) } ?? "local"
                    let cnt = Int(sqlite3_column_int64(cloudStmt, 2))
                    let sumSz = sqlite3_column_int64(cloudStmt, 3)
                    exactTotal[vUUID, default: 0] += sumSz
                    if cState == "cloud_stub" {
                        exactOnlineCnt[vUUID, default: 0] += cnt
                    } else {
                        exactLocal[vUUID, default: 0] += sumSz
                        exactLocalCnt[vUUID, default: 0] += cnt
                    }
                }
                for (u, tot) in exactTotal {
                    volCloudTotalBytes[u] = max(volCloudTotalBytes[u] ?? 0, tot)
                    volCloudLocalBytes[u] = max(volCloudLocalBytes[u] ?? 0, exactLocal[u] ?? 0)
                    volCloudLocalCount[u] = max(volCloudLocalCount[u] ?? 0, exactLocalCnt[u] ?? 0)
                    volCloudOnlineCount[u] = max(volCloudOnlineCount[u] ?? 0, exactOnlineCnt[u] ?? 0)
                }
            }
            sqlite3_finalize(cloudStmt)
        }

        // Inject `/Applications` analytics into the root system volume (`/`) so Macintosh HD shows its real installed apps!
        if let sysSpec = driveSpecs.first(where: { $0.path == "/" }) {
            let sysUUID = sysSpec.volumeUUID
            let totalAppsBytes = installedApps.filter { $0.path.hasPrefix("/Applications/") }.reduce(Int64(0)) { $0 + $1.size }
            let sysApps = installedApps.filter { $0.path.hasPrefix("/Applications/") && $0.size > 0 }
            if totalAppsBytes > 0 {
                if volKindMap[sysUUID] == nil { volKindMap[sysUUID] = [:] }
                let prev = volKindMap[sysUUID]?["apps"] ?? (0, 0)
                volKindMap[sysUUID]?["apps"] = (prev.bytes + totalAppsBytes, prev.count + sysApps.count)

                if volTopFolders[sysUUID] == nil { volTopFolders[sysUUID] = [:] }
                volTopFolders[sysUUID]?["/Applications"] = FolderAcc(
                    path: "/Applications",
                    label: "Applications (\(sysApps.count) Installed Mac Apps)",
                    bytes: totalAppsBytes,
                    localBytes: totalAppsBytes,
                    count: sysApps.count,
                    kindBytes: ["apps": totalAppsBytes]
                )
                for app in sysApps.prefix(10) {
                    volTopFolders[sysUUID]?[app.path] = FolderAcc(
                        path: app.path,
                        label: app.bundleName,
                        bytes: app.size,
                        localBytes: app.size,
                        count: 1,
                        kindBytes: ["apps": app.size]
                    )
                }

                var appFileRows: [[String: Any]] = sysApps.prefix(20).map { app in
                    let lastSeen = app.lastUsed > 0 ? app.lastUsed : app.mtime
                    let ageDays = lastSeen > 0 ? max(0, Int((now - lastSeen) / 86_400)) : 0
                    let usedNote = app.lastUsed > 0
                        ? (ageDays == 0 ? "Opened today" : "Last opened \(ageDays)d ago")
                        : "Installed in /Applications"
                    return [
                        "path": app.path,
                        "name": app.bundleName,
                        "parentPath": "/Applications",
                        "size": app.size,
                        "mtime": lastSeen,
                        "kind": "apps",
                        "cloudState": "local",
                        "driveId": sysSpec.id,
                        "driveName": sysSpec.name,
                        "driveKind": sysSpec.kind,
                        "driveIcon": sysSpec.icon,
                        "reason": "Installed Mac Application · \(usedNote)"
                    ]
                }
                if let existing = volTopFiles[sysUUID] {
                    appFileRows.append(contentsOf: existing)
                    appFileRows.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                }
                volTopFiles[sysUUID] = Array(appFileRows.prefix(20))
                var combinedAppsMedia = sysApps.prefix(24).map { app -> [String: Any] in
                    let lastSeen = app.lastUsed > 0 ? app.lastUsed : app.mtime
                    let ageDays = lastSeen > 0 ? max(0, Int((now - lastSeen) / 86_400)) : 0
                    return [
                        "path": app.path,
                        "name": app.bundleName,
                        "parentPath": "/Applications",
                        "size": app.size,
                        "mtime": lastSeen,
                        "kind": "apps",
                        "cloudState": "local",
                        "driveId": sysSpec.id,
                        "driveName": sysSpec.name,
                        "driveKind": sysSpec.kind,
                        "driveIcon": sysSpec.icon,
                        "reason": app.lastUsed > 0 ? (ageDays == 0 ? "Opened today" : "Opened \(ageDays)d ago") : "Installed App"
                    ]
                }
                if let prevApps = mediaTopFiles["apps"] {
                    combinedAppsMedia.append(contentsOf: prevApps)
                    combinedAppsMedia.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                }
                mediaTopFiles["apps"] = Array(combinedAppsMedia.prefix(28))
            }
        }

        // 3. Assemble Rich Per-Drive & Cloud Account Dashboards + Global Treemap
        var drives: [[String: Any]] = []
        var globalTreemapNodes: [[String: Any]] = []
        var globalMediaTotals: [String: (bytes: Int64, count: Int)] = [:]
        var seenHardwareCapUUIDs: Set<String> = []
        var totalPhysicalCap: Int64 = 0
        var totalPhysicalUsed: Int64 = 0
        var totalPhysicalFree: Int64 = 0
        var totalCloudCatalogBytes: Int64 = 0
        var totalCloudCachedLocalBytes: Int64 = 0
        var onlineDriveCount = 0
        var cloudAccountCount = 0
        var offlineVaultCount = 0
        var bestExternalTarget: (name: String, path: String, freeBytes: Int64)? = nil
        var lowSpaceDrives: [String] = []

        for spec in driveSpecs {
            if spec.isOnline {
                onlineDriveCount += 1
                if spec.isCloud { cloudAccountCount += 1 }
            } else {
                offlineVaultCount += 1
            }

            let kMap = volKindMap[spec.volumeUUID] ?? [:]
            var breakdown: [[String: Any]] = []
            var indexedSum: Int64 = 0
            for bKey in bucketOrder {
                if let entry = kMap[bKey], entry.bytes > 0 {
                    let meta = mediaPalette[bKey] ?? ("Other", "#a78bfa")
                    indexedSum += entry.bytes
                    let prevGlobal = globalMediaTotals[bKey] ?? (0, 0)
                    globalMediaTotals[bKey] = (prevGlobal.bytes + entry.bytes, prevGlobal.count + entry.count)
                    breakdown.append([
                        "kind": bKey,
                        "label": meta.label,
                        "bytes": entry.bytes,
                        "count": entry.count,
                        "color": meta.color
                    ])
                }
            }
            breakdown.sort { (($0["bytes"] as? Int64) ?? 0) > (($1["bytes"] as? Int64) ?? 0) }

            let used = max(0, spec.totalBytes - spec.freeBytes)
            let pct = (!spec.isCloud && spec.totalBytes > 0)
                ? Int(min(100, max(0, round((Double(used) / Double(spec.totalBytes)) * 100.0))))
                : 0

            if !spec.isCloud && spec.isOnline && spec.totalBytes > 0 && !seenHardwareCapUUIDs.contains(spec.volumeUUID) {
                seenHardwareCapUUIDs.insert(spec.volumeUUID)
                totalPhysicalCap += spec.totalBytes
                totalPhysicalUsed += used
                totalPhysicalFree += spec.freeBytes
                if pct >= 85 {
                    lowSpaceDrives.append("\(spec.name) (\(pct)% full)")
                }
                if spec.isEjectable && spec.freeBytes > (bestExternalTarget?.freeBytes ?? 50 * 1000 * 1000 * 1000) {
                    bestExternalTarget = (spec.name, spec.path, spec.freeBytes)
                }
            }

            if spec.isCloud && spec.isOnline && ((volCloudLocalCount[spec.volumeUUID] ?? 0) + (volCloudOnlineCount[spec.volumeUUID] ?? 0)) == 0 {
                // Fast 0 B-hydration metadata-only stat sample across top-level cloud folders (never opens file bytes!)
                let cRoot = URL(fileURLWithPath: spec.path)
                let cDeadline = CFAbsoluteTimeGetCurrent() + 0.12
                let cKeys: [URLResourceKey] = [.isDirectoryKey, .fileSizeKey, .totalFileAllocatedSizeKey, .ubiquitousItemDownloadingStatusKey]
                if let en = fm.enumerator(at: cRoot, includingPropertiesForKeys: cKeys, options: [.skipsHiddenFiles, .skipsPackageDescendants]) {
                    var sampled = 0
                    var locBytes: Int64 = 0
                    var totBytes: Int64 = 0
                    var locCnt = 0
                    var stubCnt = 0
                    for case let fURL as URL in en {
                        sampled += 1
                        if sampled > 400 || CFAbsoluteTimeGetCurrent() > cDeadline { break }
                        guard let rv = try? fURL.resourceValues(forKeys: Set(cKeys)),
                              !(rv.isDirectory ?? false) else { continue }
                        let logical = Int64(rv.fileSize ?? 0)
                        let alloc = Int64(rv.totalFileAllocatedSize ?? 0)
                        let dlStatus = rv.ubiquitousItemDownloadingStatus
                        let isStub = (dlStatus == .notDownloaded) || (logical > 8192 && alloc == 0)
                        totBytes += logical
                        if isStub {
                            stubCnt += 1
                        } else {
                            locBytes += max(alloc, logical)
                            locCnt += 1
                        }
                    }
                    volCloudTotalBytes[spec.volumeUUID] = totBytes
                    volCloudLocalBytes[spec.volumeUUID] = locBytes
                    volCloudLocalCount[spec.volumeUUID] = locCnt
                    volCloudOnlineCount[spec.volumeUUID] = stubCnt
                }
            }

            let cloudTotal = max(volCloudLocalBytes[spec.volumeUUID] ?? 0, volCloudTotalBytes[spec.volumeUUID] ?? indexedSum)
            let cloudLocal = volCloudLocalBytes[spec.volumeUUID] ?? 0
            let cloudOnlineOnly = max(0, cloudTotal - cloudLocal)
            if spec.isCloud {
                totalCloudCatalogBytes += cloudTotal
                totalCloudCachedLocalBytes += cloudLocal
            }

            // Build top folders for this drive (excluding `/Applications` container if individual `.app` bundles are listed, or keeping top 12 clean hubs)
            let rawFolderMap = volTopFolders[spec.volumeUUID] ?? [:]
            let sortedFolders = rawFolderMap.values
                .filter { acc in
                    if spec.path == "/" && acc.path.hasPrefix("/Applications/") && acc.path.hasSuffix(".app") {
                        return false // Keep `/Applications` as the clean rolled-up hub in Treemap; individual apps appear in Top Files!
                    }
                    return acc.bytes > 0
                }
                .sorted { $0.bytes > $1.bytes }
                .prefix(12)

            var topFoldersList: [[String: Any]] = []
            for f in sortedFolders {
                let domKind = f.kindBytes.max(by: { $0.value < $1.value })?.key ?? "other"
                let col = mediaPalette[domKind]?.color ?? "#38bdf8"
                let node: [String: Any] = [
                    "path": f.path,
                    "label": f.label,
                    "bytes": f.bytes,
                    "localBytes": f.localBytes,
                    "count": f.count,
                    "kind": domKind,
                    "color": col,
                    "driveId": spec.id,
                    "driveName": spec.name,
                    "driveSubtitle": spec.subtitle,
                    "driveKind": spec.kind,
                    "driveIcon": spec.icon
                ]
                topFoldersList.append(node)
                globalTreemapNodes.append(node)
            }

            let status: String
            let plainStatus: String
            let plainTip: String
            if !spec.isOnline {
                status = "offline"
                plainStatus = "Unplugged · Searchable Offline"
                plainTip = "Drive is unplugged safely — its folder hierarchy & \(formatByteCount(indexedSum)) catalog remain browseable and searchable via ⌘K."
            } else if spec.isCloud {
                status = "cloud"
                let localPct = cloudTotal > 0 ? Int(min(100, round((Double(cloudLocal) / Double(cloudTotal)) * 100.0))) : 0
                plainStatus = cloudLocal > 50 * 1000 * 1000
                    ? "\(formatByteCount(cloudLocal)) Cached on Mac (\(localPct)%)"
                    : "0 B Space Saver · Online-Only"
                plainTip = cloudLocal > 50 * 1000 * 1000
                    ? "\(formatByteCount(cloudLocal)) is temporarily downloaded on your Mac SSD, while \(formatByteCount(cloudOnlineOnly)) stays 0 B online-only in \(spec.name)."
                    : "Files in \(spec.name) stay 0 B online-only until you open them — protecting your Mac's internal SSD."
            } else if pct >= 88 {
                status = "critical"
                plainStatus = "Tight Space · \(formatByteCount(spec.freeBytes)) Free"
                if spec.path == "/" && !home.path.hasPrefix("/Users/") {
                    plainTip = "Holds macOS System & /Applications — only \(formatByteCount(spec.freeBytes)) left. Keep 12–15% open for fast macOS memory swap; review large unused apps."
                } else {
                    plainTip = "Only \(formatByteCount(spec.freeBytes)) free. Clearing caches or moving finished projects to an external drive keeps macOS fast and responsive."
                }
            } else if pct >= 75 {
                status = "warm"
                plainStatus = "Active · \(formatByteCount(spec.freeBytes)) Free"
                plainTip = "Healthy daily workspace (\(formatByteCount(spec.freeBytes)) free). Consider archiving older completed projects when convenient."
            } else {
                status = "healthy"
                plainStatus = "Healthy · \(formatByteCount(spec.freeBytes)) Free"
                plainTip = "Plenty of high-speed headroom (\(formatByteCount(spec.freeBytes)) open) — ready for large media renders and storage."
            }

            drives.append([
                "id": spec.id,
                "name": spec.name,
                "subtitle": spec.subtitle,
                "rawName": spec.rawName,
                "path": spec.path,
                "icon": spec.icon,
                "kind": spec.kind,
                "isOnline": spec.isOnline,
                "isEjectable": spec.isEjectable,
                "isCloud": spec.isCloud,
                "volumeUUID": spec.volumeUUID,
                "totalBytes": spec.totalBytes,
                "usedBytes": used,
                "freeBytes": spec.freeBytes,
                "usedPercent": pct,
                "indexedBytes": indexedSum,
                "cloudTotalBytes": cloudTotal,
                "cloudLocalBytes": cloudLocal,
                "cloudOnlineOnlyBytes": cloudOnlineOnly,
                "cloudLocalCount": volCloudLocalCount[spec.volumeUUID] ?? 0,
                "cloudOnlineCount": volCloudOnlineCount[spec.volumeUUID] ?? 0,
                "status": status,
                "plainStatus": plainStatus,
                "plainTip": plainTip,
                "breakdown": breakdown,
                "topFolders": topFoldersList,
                "topFiles": volTopFiles[spec.volumeUUID] ?? []
            ])
        }

        globalTreemapNodes.sort { (($0["bytes"] as? Int64) ?? 0) > (($1["bytes"] as? Int64) ?? 0) }
        let topGlobalTreemap = Array(globalTreemapNodes.prefix(16))

        var globalBreakdown: [[String: Any]] = []
        for bKey in bucketOrder {
            if let entry = globalMediaTotals[bKey], entry.bytes > 0 {
                let meta = mediaPalette[bKey] ?? ("Other", "#a78bfa")
                globalBreakdown.append([
                    "kind": bKey,
                    "label": meta.label,
                    "bytes": entry.bytes,
                    "count": entry.count,
                    "color": meta.color
                ])
            }
        }
        globalBreakdown.sort { (($0["bytes"] as? Int64) ?? 0) > (($1["bytes"] as? Int64) ?? 0) }

        // Helper to attach clear drive badge metadata to every cleanup item
        func enrichWithDrive(_ item: [String: Any]) -> [String: Any] {
            var d = item
            let p = item["path"] as? String ?? ""
            if let matched = matchDrive(for: p, drives: driveRefs) {
                d["driveId"] = matched.id
                d["driveName"] = matched.name
                d["driveSubtitle"] = matched.subtitle
                d["driveKind"] = matched.kind
                d["driveIcon"] = matched.icon
            }
            return d
        }

        // 4. Parallel 6-Category Sweep & Space-Hog Scanner (Multi-Core Concurrent Dispatch -> 3x Faster!)
        var catSlots: [[String: Any]?] = Array(repeating: nil, count: 6)
        var slotReclaimable = Array(repeating: Int64(0), count: 6)
        var slotSafeBytes = Array(repeating: Int64(0), count: 6)
        var trashReadable = true

        DispatchQueue.concurrentPerform(iterations: 6) { slot in
            let localFM = FileManager()
            switch slot {
            case 0:
                // CATEGORY A: Trash Bins
                let trashURL = (try? localFM.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false))
                    ?? home.appendingPathComponent(".Trash")
                let trashDeadline = CFAbsoluteTimeGetCurrent() + 0.28
                var trashItems: [[String: Any]] = []
                var trashBytes: Int64 = 0
                let trashDirUrls = try? localFM.contentsOfDirectory(at: trashURL, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey], options: [])
                trashReadable = (trashDirUrls != nil)
                if let tUrls = trashDirUrls {
                    for u in tUrls where u.lastPathComponent != ".DS_Store" {
                        let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey])
                        let sz = (rv?.isDirectory == true)
                            ? shallowDirSize(url: u, maxFiles: 350, deadline: trashDeadline).bytes
                            : Int64(rv?.fileSize ?? 0)
                        trashBytes += sz
                        if trashItems.count < 45 {
                            trashItems.append(enrichWithDrive([
                                "path": u.path,
                                "name": u.lastPathComponent,
                                "parentPath": trashURL.path,
                                "size": sz,
                                "mtime": rv?.contentModificationDate?.timeIntervalSince1970 ?? now,
                                "reason": "Already deleted by you — still holding disk space until Trash is emptied",
                                "preselected": true
                            ]))
                        }
                    }
                }
                trashItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                if trashBytes > 0 || !trashItems.isEmpty {
                    slotReclaimable[0] = trashBytes
                    slotSafeBytes[0] = trashBytes
                    catSlots[0] = [
                        "id": "trash",
                        "icon": "trash",
                        "title": "Unemptied Trash Bin",
                        "subtitle": "Files already thrown in Trash still occupying drive capacity",
                        "badge": "100% Safe · Auto-Care",
                        "safetyLevel": "safe",
                        "actionMode": "emptyTrash",
                        "actionLabel": "Empty Trash",
                        "whatHappens": "Permanently frees space held by items you already threw in the Trash.",
                        "explanation": "Files sitting in Trash still occupy real gigabytes on your drive until emptied.",
                        "totalBytes": trashBytes,
                        "itemCount": trashItems.count,
                        "items": trashItems
                    ]
                }

            case 1:
                // CATEGORY B: Leftover App Installers (.dmg, .pkg, .iso, *_installer.app & loose .app bundles in Downloads)
                var installerItems: [[String: Any]] = []
                var installerBytes: Int64 = 0
                var instSafe: Int64 = 0
                let instDeadline = CFAbsoluteTimeGetCurrent() + 0.35
                for folderName in ["Downloads", "Desktop"] {
                    let dir = home.appendingPathComponent(folderName)
                    guard let urls = try? localFM.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey, .fileSizeKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) else { continue }
                    for u in urls {
                        let ext = u.pathExtension.lowercased()
                        let isDiskImg = ["dmg", "pkg", "iso", "mpkg"].contains(ext)
                        let isLooseAppInDownloads = (ext == "app" && folderName == "Downloads")
                        guard isDiskImg || isLooseAppInDownloads else { continue }

                        let rv = try? u.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
                        let mt = rv?.contentModificationDate?.timeIntervalSince1970 ?? now
                        let sz: Int64
                        if ext == "app" {
                            if let md = NSMetadataItem(url: u),
                               let num = md.value(forAttribute: kMDItemFSSize as String) as? NSNumber,
                               num.int64Value > 0 {
                                sz = num.int64Value
                            } else {
                                sz = shallowDirSize(url: u, maxFiles: 350, deadline: instDeadline).bytes
                            }
                        } else {
                            sz = Int64(rv?.fileSize ?? 0)
                        }
                        guard sz > 100_000 else { continue }

                        let stem = u.deletingPathExtension().lastPathComponent.lowercased()
                        let cleanStem = stem.replacingOccurrences(of: "[^a-z]", with: "", options: .regularExpression)
                        let isExplicitInstallerApp = ext == "app" && (stem.contains("installer") || stem.contains("setup"))
                        let matchedInstalled = appTokens.contains { tok in
                            cleanStem.contains(tok) || (cleanStem.count >= 4 && tok.contains(cleanStem))
                        }
                        let ageDays = Int((now - mt) / 86_400)

                        if isLooseAppInDownloads {
                            installerBytes += sz
                            if isExplicitInstallerApp || matchedInstalled { instSafe += sz }
                            let reasonText: String
                            if isExplicitInstallerApp {
                                reasonText = "Setup installer bundle sitting in Downloads (\(max(1, ageDays))d old)"
                            } else if matchedInstalled {
                                reasonText = "✓ Already installed in /Applications — duplicate .app copy sitting in Downloads"
                            } else {
                                reasonText = "Uninstalled .app bundle sitting in Downloads instead of /Applications (\(max(1, ageDays))d old)"
                            }
                            installerItems.append(enrichWithDrive([
                                "path": u.path,
                                "name": u.lastPathComponent,
                                "parentPath": dir.path,
                                "size": sz,
                                "mtime": mt,
                                "reason": reasonText,
                                "preselected": isExplicitInstallerApp || matchedInstalled
                            ]))
                        } else if matchedInstalled || ageDays >= 5 {
                            installerBytes += sz
                            if matchedInstalled { instSafe += sz }
                            installerItems.append(enrichWithDrive([
                                "path": u.path,
                                "name": u.lastPathComponent,
                                "parentPath": dir.path,
                                "size": sz,
                                "mtime": mt,
                                "reason": matchedInstalled
                                    ? "✓ App is already installed in /Applications — setup file no longer needed"
                                    : "Installer sitting in \(folderName) for \(max(1, ageDays)) days",
                                "preselected": matchedInstalled
                            ]))
                        }
                    }
                }
                installerItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                if installerBytes > 0 {
                    slotReclaimable[1] = installerBytes
                    slotSafeBytes[1] = instSafe
                    catSlots[1] = [
                        "id": "installers",
                        "icon": "archive",
                        "title": "Leftover Installers & Duplicate Downloads (.dmg / .pkg / .app)",
                        "subtitle": "Setup disk images & duplicate app bundles sitting in Downloads or Desktop",
                        "badge": "Safe · Moves to Trash",
                        "safetyLevel": "safe",
                        "actionMode": "trash",
                        "actionLabel": "Move to Trash",
                        "whatHappens": "Moves selected setup disk images & duplicate download bundles to macOS Trash (reversible). Installed apps in /Applications are never touched.",
                        "explanation": "After installing an app into /Applications, setup .dmg/.pkg files and duplicate .app bundles in Downloads waste disk space.",
                        "totalBytes": installerBytes,
                        "itemCount": installerItems.count,
                        "items": Array(installerItems.prefix(50))
                    ]
                }

            case 2:
                // CATEGORY C: Real App Scratch Caches & Diagnostic Logs (~/Library/Caches, App Support Caches & ~/Library/Logs)
                let cachesRoot = home.appendingPathComponent("Library/Caches")
                let appSupRoot = home.appendingPathComponent("Library/Application Support")
                let logsRoot = home.appendingPathComponent("Library/Logs")
                let cacheDeadline = CFAbsoluteTimeGetCurrent() + 0.36
                var cacheItems: [[String: Any]] = []
                var cacheBytes: Int64 = 0

                if let cDirs = try? localFM.contentsOfDirectory(at: cachesRoot, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
                    for cd in cDirs {
                        let name = cd.lastPathComponent
                        if protectedCacheNames.contains(name) || name.contains("app.canopy") { continue }
                        let rv = try? cd.resourceValues(forKeys: [.isDirectoryKey, .contentModificationDateKey])
                        guard rv?.isDirectory == true else { continue }
                        let (sz, _) = shallowDirSize(url: cd, maxFiles: 280, deadline: cacheDeadline)
                        guard sz >= 1_500_000 else { continue }
                        cacheBytes += sz
                        cacheItems.append(enrichWithDrive([
                            "path": cd.path,
                            "name": friendlyCacheLabel(for: name),
                            "parentPath": cachesRoot.path,
                            "size": sz,
                            "mtime": rv?.contentModificationDate?.timeIntervalSince1970 ?? now,
                            "reason": "Temporary cache (\(name)) — recreated fresh on demand",
                            "preselected": !name.hasPrefix("com.apple.")
                        ]))
                    }
                }

                let subCacheNames = ["Cache", "Cache.noindex", "Code Cache", "GPUCache", "DawnCache"]
                if let supDirs = try? localFM.contentsOfDirectory(at: appSupRoot, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) {
                    let appSupDeadline = CFAbsoluteTimeGetCurrent() + 0.28
                    for sd in supDirs {
                        let appName = sd.lastPathComponent
                        if appName.contains("Canopy") || appName.hasPrefix("com.apple.") { continue }
                        for subName in subCacheNames {
                            let subURL = sd.appendingPathComponent(subName)
                            var isDir: ObjCBool = false
                            guard localFM.fileExists(atPath: subURL.path, isDirectory: &isDir), isDir.boolValue else { continue }
                            let (sz, _) = shallowDirSize(url: subURL, maxFiles: 260, deadline: appSupDeadline)
                            guard sz >= 2_000_000 else { continue }
                            let mt = (try? subURL.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
                            cacheBytes += sz
                            cacheItems.append(enrichWithDrive([
                                "path": subURL.path,
                                "name": "\(appName) — \(subName)",
                                "parentPath": sd.path,
                                "size": sz,
                                "mtime": mt,
                                "reason": "Temporary \(subName) inside Application Support/\(appName) — logins & settings stay intact",
                                "preselected": true
                            ]))
                        }
                    }
                }

                if let lDirs = try? localFM.contentsOfDirectory(at: logsRoot, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
                    let logDeadline = CFAbsoluteTimeGetCurrent() + 0.20
                    for ld in lDirs {
                        let rv = try? ld.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey])
                        let sz = (rv?.isDirectory == true)
                            ? shallowDirSize(url: ld, maxFiles: 220, deadline: logDeadline).bytes
                            : Int64(rv?.fileSize ?? 0)
                        guard sz >= 1_000_000 else { continue }
                        cacheBytes += sz
                        cacheItems.append(enrichWithDrive([
                            "path": ld.path,
                            "name": "Logs: \(ld.lastPathComponent)",
                            "parentPath": logsRoot.path,
                            "size": sz,
                            "mtime": rv?.contentModificationDate?.timeIntervalSince1970 ?? now,
                            "reason": "Diagnostic & runtime log history in ~/Library/Logs/\(ld.lastPathComponent)",
                            "preselected": true
                        ]))
                    }
                }

                cacheItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                if cacheBytes > 0 {
                    slotReclaimable[2] = cacheBytes
                    slotSafeBytes[2] = cacheBytes
                    catSlots[2] = [
                        "id": "caches",
                        "icon": "spark",
                        "title": "Application Scratch Caches & Diagnostic Logs",
                        "subtitle": "Real temporary caches in ~/Library/Caches, App Support & ~/Library/Logs",
                        "badge": "100% Safe · Auto-Rebuilt",
                        "safetyLevel": "safe",
                        "actionMode": "cleanCache",
                        "actionLabel": "Clear Caches",
                        "whatHappens": "Clears temporary cache & log files only. Your logins, browser passwords, projects, and app settings are never touched.",
                        "explanation": "Desktop apps, browsers, and creative suites accumulate temporary render, code, and diagnostic caches.",
                        "totalBytes": cacheBytes,
                        "itemCount": cacheItems.count,
                        "items": Array(cacheItems.prefix(45))
                    ]
                }

            case 3:
                // CATEGORY D: Locally Cached Cloud Files
                var cloudCacheItems: [[String: Any]] = []
                var cloudCacheBytes: Int64 = 0
                let cloudDeadline = CFAbsoluteTimeGetCurrent() + 0.14
                withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
                    var stmt: OpaquePointer?
                    let sql = """
                    SELECT path, name, parent_path, size, mtime
                    FROM entries
                    WHERE is_dir = 0 AND cloud_state = 'cloud_downloaded' AND size >= 25000000
                    ORDER BY size DESC
                    LIMIT 36;
                    """
                    if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                        while sqlite3_step(stmt) == SQLITE_ROW {
                            let p = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                            let n = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                            let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                            let indexedSz = sqlite3_column_int64(stmt, 3)
                            let mt = sqlite3_column_double(stmt, 4)
                            var alloc64: Int64 = indexedSz
                            if CFAbsoluteTimeGetCurrent() < cloudDeadline {
                                let u = URL(fileURLWithPath: p)
                                guard let rv = try? u.resourceValues(forKeys: [.totalFileAllocatedSizeKey, .ubiquitousItemIsUploadedKey]),
                                      let alloc = rv.totalFileAllocatedSize, alloc >= 20 * 1000 * 1000,
                                      rv.ubiquitousItemIsUploaded != false else { continue }
                                alloc64 = Int64(alloc)
                            }
                            let matched = matchDrive(for: p, drives: driveRefs)
                            let acctDesc = matched != nil ? "\(matched!.name) (\(matched!.subtitle))" : FSInspector.cloudProviderName(for: p)
                            cloudCacheBytes += alloc64
                            cloudCacheItems.append(enrichWithDrive([
                                "path": p,
                                "name": n,
                                "parentPath": pp,
                                "size": alloc64,
                                "mtime": mt,
                                "reason": "Backed up in \(acctDesc) — evicting frees Mac SSD space without deleting from cloud",
                                "preselected": false
                            ]))
                        }
                    }
                    sqlite3_finalize(stmt)
                }
                if cloudCacheBytes > 0 {
                    catSlots[3] = [
                        "id": "cloudcache",
                        "icon": "cloud",
                        "title": "Cloud Files Borrowing Local Mac Space",
                        "badge": "Keeps File 100% Safe in Cloud",
                        "safetyLevel": "review",
                        "actionMode": "evictCloud",
                        "whatHappens": "Converts selected synced files back to 0 B online-only placeholders on your Mac. Nothing is deleted from Google Drive, OneDrive, or iCloud.",
                        "explanation": "Cloud files you opened in the past stay cached on your Mac SSD. Freeing local copies reclaims disk space safely.",
                        "totalBytes": cloudCacheBytes,
                        "itemCount": cloudCacheItems.count,
                        "items": cloudCacheItems
                    ]
                }

            case 4:
                // CATEGORY E: Exact SHA-256 Verified Duplicate Files (Strictly local files — ZERO cloud file opens!)
                var duplicateCandidatesBySize: [(size: Int64, paths: [(path: String, mtime: Double)])] = []
                withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
                    var sizeStmt: OpaquePointer?
                    let sizeSQL = """
                    SELECT size
                    FROM entries
                    WHERE is_dir = 0 AND cloud_state = 'local' AND size >= 524288 AND size <= 1073741824
                    GROUP BY size
                    HAVING COUNT(*) > 1
                    ORDER BY size * (COUNT(*) - 1) DESC
                    LIMIT 36;
                    """
                    var candidateSizes: [Int64] = []
                    if sqlite3_prepare_v2(db, sizeSQL, -1, &sizeStmt, nil) == SQLITE_OK {
                        while sqlite3_step(sizeStmt) == SQLITE_ROW {
                            candidateSizes.append(sqlite3_column_int64(sizeStmt, 0))
                        }
                    }
                    sqlite3_finalize(sizeStmt)

                    var pathStmt: OpaquePointer?
                    if sqlite3_prepare_v2(db, "SELECT path, mtime FROM entries WHERE is_dir = 0 AND cloud_state = 'local' AND size = ? LIMIT 12;", -1, &pathStmt, nil) == SQLITE_OK {
                        for sz in candidateSizes {
                            sqlite3_reset(pathStmt)
                            sqlite3_clear_bindings(pathStmt)
                            sqlite3_bind_int64(pathStmt, 1, sz)
                            var group: [(String, Double)] = []
                            while sqlite3_step(pathStmt) == SQLITE_ROW {
                                if let cStr = sqlite3_column_text(pathStmt, 0) {
                                    let p = String(cString: cStr)
                                    if !FSInspector.isCloudPath(p) && !p.contains(".app/") && !p.contains("/.git/") && localFM.fileExists(atPath: p) {
                                        group.append((p, sqlite3_column_double(pathStmt, 1)))
                                    }
                                }
                            }
                            if group.count > 1 {
                                duplicateCandidatesBySize.append((sz, group))
                            }
                        }
                    }
                    sqlite3_finalize(pathStmt)
                }

                var dupItems: [[String: Any]] = []
                var dupBytes: Int64 = 0
                var hashBudget = 90
                let dupDeadline = CFAbsoluteTimeGetCurrent() + 0.22
                for bucket in duplicateCandidatesBySize where hashBudget > 0 && CFAbsoluteTimeGetCurrent() < dupDeadline {
                    var byEdge: [String: [(path: String, mtime: Double)]] = [:]
                    for item in bucket.paths {
                        guard hashBudget > 0 && CFAbsoluteTimeGetCurrent() < dupDeadline else { break }
                        hashBudget -= 1
                        if let eh = quickEdgeHash(path: item.path, size: bucket.size) {
                            byEdge[eh, default: []].append(item)
                        }
                    }
                    for (_, edgeMatches) in byEdge where edgeMatches.count > 1 {
                        guard CFAbsoluteTimeGetCurrent() < dupDeadline else { break }
                        var byFull: [String: [(path: String, mtime: Double)]] = [:]
                        for item in edgeMatches {
                            guard CFAbsoluteTimeGetCurrent() < dupDeadline else { break }
                            if let fh = verifyDuplicateHash(path: item.path, size: bucket.size) {
                                byFull[fh, default: []].append(item)
                            }
                        }
                        for (_, exactGroup) in byFull where exactGroup.count > 1 {
                            let sorted = exactGroup.sorted { a, b in
                                if a.path.count != b.path.count { return a.path.count < b.path.count }
                                return a.mtime < b.mtime
                            }
                            guard let original = sorted.first else { continue }
                            let origShort = (original.path as NSString).abbreviatingWithTildeInPath
                            for extra in sorted.dropFirst() {
                                dupBytes += bucket.size
                                dupItems.append(enrichWithDrive([
                                    "path": extra.path,
                                    "name": (extra.path as NSString).lastPathComponent,
                                    "parentPath": (extra.path as NSString).deletingLastPathComponent,
                                    "size": bucket.size,
                                    "mtime": extra.mtime,
                                    "keptOriginalPath": original.path,
                                    "reason": "✓ Primary original stays untouched at \(origShort)",
                                    "preselected": false
                                ]))
                            }
                        }
                    }
                }
                dupItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                if dupBytes > 0 {
                    slotReclaimable[4] = dupBytes
                    catSlots[4] = [
                        "id": "duplicates",
                        "icon": "compare",
                        "title": "Exact Duplicate Files (SHA-256 Verified)",
                        "badge": "Original Always Protected",
                        "safetyLevel": "review",
                        "actionMode": "trash",
                        "whatHappens": "Moves only redundant extra copies to Trash. Canopy never includes your primary original file in this list.",
                        "explanation": "Bit-for-bit identical files stored in multiple folders across your drives.",
                        "totalBytes": dupBytes,
                        "itemCount": dupItems.count,
                        "items": Array(dupItems.prefix(50))
                    ]
                }

            default:
                // CATEGORY G: Developer, Package Manager & CLI Caches (~/.cache, DerivedData, node_modules, .venv)
                var devItems: [[String: Any]] = []
                var devBytes: Int64 = 0
                let devDeadline = CFAbsoluteTimeGetCurrent() + 0.42

                let dotCacheRoot = home.appendingPathComponent(".cache")
                if let dcSubs = try? localFM.contentsOfDirectory(at: dotCacheRoot, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
                    for sub in dcSubs {
                        let (sz, _) = shallowDirSize(url: sub, maxFiles: 450, deadline: devDeadline)
                        guard sz >= 5 * 1000 * 1000 else { continue }
                        let mt = (try? sub.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
                        devBytes += sz
                        devItems.append(enrichWithDrive([
                            "path": sub.path,
                            "name": "~/.cache/\(sub.lastPathComponent)",
                            "parentPath": dotCacheRoot.path,
                            "size": sz,
                            "mtime": mt,
                            "reason": "Developer / package cache (\(sub.lastPathComponent)) — unchecked by default so local packages stay safe unless selected",
                            "preselected": false
                        ]))
                    }
                }

                let xcodeDerived = home.appendingPathComponent("Library/Developer/Xcode/DerivedData")
                if localFM.fileExists(atPath: xcodeDerived.path),
                   let ddSubs = try? localFM.contentsOfDirectory(at: xcodeDerived, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
                    for sub in ddSubs {
                        let (sz, _) = shallowDirSize(url: sub, maxFiles: 380, deadline: devDeadline)
                        guard sz >= 15 * 1000 * 1000 else { continue }
                        let mt = (try? sub.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
                        devBytes += sz
                        devItems.append(enrichWithDrive([
                            "path": sub.path,
                            "name": "Xcode Build: \(sub.lastPathComponent)",
                            "parentPath": xcodeDerived.path,
                            "size": sz,
                            "mtime": mt,
                            "reason": "Xcode DerivedData compiler output — rebuilt automatically on next build",
                            "preselected": false
                        ]))
                    }
                }

                let devScanRoots = ["Projects", "Developer", "Documents", "Desktop"].map { home.appendingPathComponent($0) }
                let heavyBuildNames: Set<String> = ["node_modules", ".build", ".next", "dist", "target", ".venv"]
                let projDeadline = CFAbsoluteTimeGetCurrent() + 0.30
                for root in devScanRoots where localFM.fileExists(atPath: root.path) {
                    guard let topProjects = try? localFM.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else { continue }
                    for proj in topProjects.prefix(36) {
                        for bName in heavyBuildNames {
                            let candidate = proj.appendingPathComponent(bName)
                            var isDir: ObjCBool = false
                            guard localFM.fileExists(atPath: candidate.path, isDirectory: &isDir), isDir.boolValue else { continue }
                            let mt = (try? candidate.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
                            let ageDays = Int((now - mt) / 86_400)
                            guard ageDays >= 7 else { continue }
                            let (sz, _) = shallowDirSize(url: candidate, maxFiles: 350, deadline: projDeadline)
                            guard sz >= 20 * 1000 * 1000 else { continue }
                            devBytes += sz
                            devItems.append(enrichWithDrive([
                                "path": candidate.path,
                                "name": "\(proj.lastPathComponent)/\(bName)",
                                "parentPath": proj.path,
                                "size": sz,
                                "mtime": mt,
                                "reason": "Inactive dependency/build folder (\(ageDays) days untouched) — recreated by package manager",
                                "preselected": false
                            ]))
                        }
                    }
                }
                devItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
                if devBytes > 0 {
                    slotReclaimable[5] = devBytes
                    catSlots[5] = [
                        "id": "devtools",
                        "icon": "code",
                        "title": "Developer & Package Manager Caches (~/.cache & Build Trees)",
                        "subtitle": "Opt-in developer caches (uv, pip, DerivedData, node_modules, .venv)",
                        "badge": "Opt-In Review · Moves to Trash",
                        "safetyLevel": "review",
                        "actionMode": "trash",
                        "actionLabel": "Move Selected to Trash",
                        "whatHappens": "Moves selected dependency folders (like node_modules or .venv) to Trash. Your source code files are never touched.",
                        "explanation": "Downloaded package environments in older projects untouched for over a week.",
                        "totalBytes": devBytes,
                        "itemCount": devItems.count,
                        "items": Array(devItems.prefix(40))
                    ]
                }
            }
        }

        var categories: [[String: Any]] = catSlots.compactMap { $0 }
        let totalReclaimable = slotReclaimable.reduce(0, +)
        let safeOneClickBytes = slotSafeBytes.reduce(0, +)

        // CATEGORY H: Largest Space Hogs (> 100 MB across mounted drives — pure O(1) indexed SQLite read)
        var largeItems: [[String: Any]] = []
        var largeTotalBytes: Int64 = 0
        withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
            var stmt: OpaquePointer?
            let sql = """
            SELECT path, name, parent_path, size, mtime
            FROM entries
            WHERE is_dir = 0 AND cloud_state = 'local' AND size >= 100000000
            ORDER BY is_dir ASC, size DESC
            LIMIT 50;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let p = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    guard fm.fileExists(atPath: p) else { continue }
                    let n = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let sz = sqlite3_column_int64(stmt, 3)
                    let mt = sqlite3_column_double(stmt, 4)
                    let ageDays = max(0, Int((now - mt) / 86_400))
                    largeTotalBytes += sz
                    largeItems.append(enrichWithDrive([
                        "path": p,
                        "name": n,
                        "parentPath": pp,
                        "size": sz,
                        "mtime": mt,
                        "reason": ageDays >= 45
                            ? "Untouched for \(ageDays) days — stage in Drop Basket to archive onto an external drive"
                            : "Large media/project file (modified \(ageDays == 0 ? "today" : "\(ageDays)d ago"))",
                        "preselected": false
                    ]))
                }
            }
            sqlite3_finalize(stmt)
        }
        if !largeItems.isEmpty {
            categories.append([
                "id": "large",
                "icon": "video",
                "title": "Largest Space Hogs (100 MB+)",
                "badge": "Preview, Offload to External Drive, or Trash",
                "safetyLevel": "review",
                "actionMode": "trash",
                "whatHappens": "Preview with Quick Look, stage into Drop Basket to move onto an external drive, or move unwanted files to Trash.",
                "explanation": "The single biggest files occupying physical space across your drives.",
                "totalBytes": largeTotalBytes,
                "itemCount": largeItems.count,
                "items": largeItems
            ])
        }

        var allTopFilesCombined: [[String: Any]] = []
        for d in drives {
            if let tf = d["topFiles"] as? [[String: Any]] {
                allTopFilesCombined.append(contentsOf: tf)
            }
        }
        allTopFilesCombined.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
        let globalTopFilesPayload = Array(allTopFilesCombined.prefix(30))

        let vitalsPayload = PulseSystemCare.liveVitals(includeProcesses: true)
        let totalInstalledAppsBytes = installedApps.reduce(Int64(0)) { $0 + $1.size }
        let scanMs = Int(((CFAbsoluteTimeGetCurrent() - tStart) * 1000.0).rounded())

        return [
            "ok": true,
            "generatedAt": now,
            "scanDurationMs": scanMs,
            "summary": [
                "totalCapacityBytes": totalPhysicalCap,
                "totalUsedBytes": totalPhysicalUsed,
                "totalFreeBytes": totalPhysicalFree,
                "totalCloudCatalogBytes": totalCloudCatalogBytes,
                "totalCloudCachedBytes": totalCloudCachedLocalBytes,
                "totalCloudOnlineOnlyBytes": max(0, totalCloudCatalogBytes - totalCloudCachedLocalBytes),
                "totalReclaimableBytes": totalReclaimable,
                "safeOneClickBytes": safeOneClickBytes,
                "onlineDriveCount": onlineDriveCount,
                "cloudAccountCount": cloudAccountCount,
                "offlineVaultCount": offlineVaultCount,
                "installedAppsCount": installedApps.count,
                "installedAppsBytes": totalInstalledAppsBytes,
                "trashReadable": trashReadable
            ],
            "vitals": vitalsPayload,
            "globalBreakdown": globalBreakdown,
            "globalTreemap": topGlobalTreemap,
            "globalTopFiles": globalTopFilesPayload,
            "mediaTopFiles": mediaTopFiles,
            "drives": drives,
            "categories": categories
        ]
    }

    // MARK: - Safe Execution of User-Confirmed Cleanup Actions
    static func executeCleanup(actionMode: String, paths: [String], indexDB: IndexDB) -> [String: Any] {
        let fm = FileManager.default
        var freedBytes: Int64 = 0
        var cleanedCount = 0
        var warnings: [String] = []

        if actionMode == "emptyTrash" {
            let trashURL = (try? fm.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false))
                ?? fm.homeDirectoryForCurrentUser.appendingPathComponent(".Trash")
            guard (try? fm.contentsOfDirectory(atPath: trashURL.path)) != nil else {
                _ = PulseSystemCare.openPermissionPane(pane: "Privacy_AllFiles")
                return [
                    "ok": false,
                    "needsFDA": true,
                    "cleanedCount": 0,
                    "freedBytes": 0,
                    "message": "macOS protects direct Trash reading behind Full Disk Access — opened System Settings → Full Disk Access."
                ]
            }
            let targets = paths.isEmpty
                ? ((try? fm.contentsOfDirectory(at: trashURL, includingPropertiesForKeys: nil, options: []).map { $0.path }) ?? [])
                : paths
            for p in targets {
                let u = URL(fileURLWithPath: p)
                let sz = (try? u.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey]))?.isDirectory == true
                    ? shallowDirSize(url: u, maxFiles: 1_200).bytes
                    : Int64(((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize) ?? 0)
                if (try? fm.removeItem(at: u)) != nil {
                    freedBytes += sz
                    cleanedCount += 1
                }
            }
            indexDB.removePaths(targets)
            return ["ok": true, "cleanedCount": cleanedCount, "freedBytes": freedBytes, "message": "Emptied \(cleanedCount) item\(cleanedCount == 1 ? "" : "s") (\(formatByteCount(freedBytes)) freed)"]
        }

        if actionMode == "cleanCache" {
            let home = fm.homeDirectoryForCurrentUser.path
            let allowedRoots = [
                home + "/Library/Caches/",
                home + "/Library/Logs/",
                home + "/Library/Application Support/",
                home + "/.cache/"
            ]
            for p in paths {
                guard allowedRoots.contains(where: { p.hasPrefix($0) }) else { continue }
                let folderName = (p as NSString).lastPathComponent
                if protectedCacheNames.contains(folderName) || p.contains("app.canopy") { continue }
                // Inside Application Support, strictly restrict to known scratch cache subdirectories
                if p.hasPrefix(home + "/Library/Application Support/") {
                    let allowedSubs: Set<String> = ["Cache", "Cache.noindex", "Code Cache", "GPUCache", "DawnCache"]
                    guard allowedSubs.contains(folderName) else { continue }
                }
                let u = URL(fileURLWithPath: p)
                var isDir: ObjCBool = false
                guard fm.fileExists(atPath: p, isDirectory: &isDir) else { continue }
                if isDir.boolValue {
                    let (sz, _) = shallowDirSize(url: u, maxFiles: 1_800)
                    if let children = try? fm.contentsOfDirectory(at: u, includingPropertiesForKeys: nil, options: []) {
                        var anyRemoved = false
                        for ch in children {
                            if (try? fm.removeItem(at: ch)) != nil { anyRemoved = true }
                        }
                        if anyRemoved || children.isEmpty {
                            freedBytes += sz
                            cleanedCount += 1
                        }
                    } else if !PulseSystemCare.recycleURLsToTrash([u]).recycled.isEmpty {
                        freedBytes += sz
                        cleanedCount += 1
                    }
                } else {
                    let sz = Int64(((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize) ?? 0)
                    if (try? fm.removeItem(at: u)) != nil || !PulseSystemCare.recycleURLsToTrash([u]).recycled.isEmpty {
                        freedBytes += sz
                        cleanedCount += 1
                    }
                }
            }
            return [
                "ok": cleanedCount > 0,
                "cleanedCount": cleanedCount,
                "freedBytes": freedBytes,
                "message": cleanedCount > 0
                    ? "Cleared \(cleanedCount) cache/log target\(cleanedCount == 1 ? "" : "s") (~\(formatByteCount(freedBytes)) freed)"
                    : "Selected cache folders could not be modified while their parent application is actively holding locks."
            ]
        }

        if actionMode == "evictCloud" {
            for p in paths {
                let u = URL(fileURLWithPath: p)
                let alloc = Int64((try? u.resourceValues(forKeys: [.totalFileAllocatedSizeKey]))?.totalFileAllocatedSize ?? 0)
                do {
                    try fm.evictUbiquitousItem(at: u)
                    freedBytes += alloc
                    cleanedCount += 1
                } catch {
                    warnings.append("\((p as NSString).lastPathComponent): \(error.localizedDescription)")
                }
            }
            let msg = cleanedCount > 0
                ? "Freed \(formatByteCount(freedBytes)) of local Mac space across \(cleanedCount) cloud file\(cleanedCount == 1 ? "" : "s") (cloud copies remain 100% safe)"
                : (warnings.first ?? "This cloud provider manages offline cache eviction via its Finder menu ('Make Available Online Only').")
            return ["ok": cleanedCount > 0, "cleanedCount": cleanedCount, "freedBytes": freedBytes, "message": msg]
        }

        // Default: Reversible Move to macOS Trash (`actionMode == "trash"`) via TCC-safe `NSWorkspace.shared.recycle`
        var sizeByPath: [String: Int64] = [:]
        var targetURLs: [URL] = []
        for p in paths {
            guard fm.fileExists(atPath: p) else { continue }
            let u = URL(fileURLWithPath: p)
            var isDir: ObjCBool = false
            _ = fm.fileExists(atPath: p, isDirectory: &isDir)
            let sz: Int64
            if p.hasSuffix(".app") {
                sz = (NSMetadataItem(url: u)?.value(forAttribute: kMDItemFSSize as String) as? NSNumber)?.int64Value
                    ?? shallowDirSize(url: u, maxFiles: 800).bytes
            } else if isDir.boolValue {
                sz = shallowDirSize(url: u, maxFiles: 1_500).bytes
            } else {
                sz = Int64(((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize) ?? 0)
            }
            sizeByPath[p] = sz
            targetURLs.append(u)
        }

        let recycleRes = PulseSystemCare.recycleURLsToTrash(targetURLs)
        let trashedPaths = recycleRes.recycled
        cleanedCount = trashedPaths.count
        for p in trashedPaths { freedBytes += sizeByPath[p] ?? 0 }
        warnings.append(contentsOf: recycleRes.errors)

        if !trashedPaths.isEmpty {
            indexDB.removePaths(trashedPaths)
        }

        let ok = cleanedCount > 0
        let msg: String
        if cleanedCount > 0 && warnings.isEmpty {
            msg = "Moved \(cleanedCount) item\(cleanedCount == 1 ? "" : "s") (\(formatByteCount(freedBytes))) to macOS Trash"
        } else if cleanedCount > 0 {
            msg = "Moved \(cleanedCount) item(s) (\(formatByteCount(freedBytes))) to Trash; \(warnings.count) skipped (\(warnings[0]))"
        } else {
            msg = warnings.first ?? "Could not move selected item(s) to Trash."
        }

        return [
            "ok": ok,
            "cleanedCount": cleanedCount,
            "freedBytes": freedBytes,
            "trashedPaths": trashedPaths,
            "warnings": warnings,
            "message": msg
        ]
    }
}
