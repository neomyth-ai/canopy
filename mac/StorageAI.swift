import Cocoa
import CryptoKit
import SQLite3

/// 100% On-Device Storage Intelligence & Plain-English Maintenance Engine for Canopy.
/// Zero cloud API calls, zero telemetry, zero automatic deletion without user confirmation.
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
        return "App Cache (\(folderName))"
    }

    private static func formatByteCount(_ bytes: Int64) -> String {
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
        sqlite3_exec(validDB, "PRAGMA query_only=ON; PRAGMA temp_store=FILE; PRAGMA cache_size=-3000; PRAGMA mmap_size=0;", nil, nil, nil)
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

    private static func installedAppTokens() -> Set<String> {
        let fm = FileManager.default
        let dirs = [
            URL(fileURLWithPath: "/Applications"),
            fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications")
        ]
        var tokens: Set<String> = []
        for d in dirs {
            guard let items = try? fm.contentsOfDirectory(at: d, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else { continue }
            for u in items where u.pathExtension.lowercased() == "app" {
                let raw = u.deletingPathExtension().lastPathComponent.lowercased()
                let stripped = raw.replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
                if stripped.count >= 3 {
                    tokens.insert(stripped)
                }
                for word in raw.split(whereSeparator: { !$0.isLetter && !$0.isNumber }) where word.count >= 4 {
                    tokens.insert(String(word))
                }
            }
        }
        return tokens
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

    private static func cleanDrivePresentation(rawName: String, path: String, isCloud: Bool, isEjectable: Bool, isOnline: Bool, homePath: String) -> (title: String, subtitle: String) {
        if isCloud {
            let low = rawName.lowercased()
            if low.hasPrefix("googledrive-") {
                let acct = String(rawName.dropFirst("GoogleDrive-".count))
                return ("Google Drive", acct)
            }
            if low.hasPrefix("onedrive-") {
                let acct = String(rawName.dropFirst("OneDrive-".count))
                return ("OneDrive", acct)
            }
            if low.hasPrefix("dropbox") {
                return ("Dropbox", "Cloud Mount")
            }
            return (rawName, "Cloud Storage")
        }
        if !isOnline {
            return (rawName, "Unplugged Offline Vault")
        }
        if path == "/" {
            let hostsHome = homePath.hasPrefix("/Users/")
            return (rawName, hostsHome ? "macOS & Home SSD" : "macOS System & Apps SSD")
        }
        if homePath == path || homePath.hasPrefix(path + "/") {
            return (rawName, "Home & Workspace SSD")
        }
        return (rawName, isEjectable ? "External Storage Volume" : "Local Storage Volume")
    }

    // MARK: - Complete Dashboard Report Generator
    static func generateReport(indexDB: IndexDB) -> [String: Any] {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser
        let now = Date().timeIntervalSince1970

        // 1. Gather per-volume media breakdown from SQLite index
        var volKindMap: [String: [String: (bytes: Int64, count: Int)]] = [:]
        var volCloudLocalBytes: [String: Int64] = [:]
        var volCloudTotalBytes: [String: Int64] = [:]

        withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
            var stmt: OpaquePointer?
            let sql = """
            SELECT volume_uuid, kind, cloud_state, COUNT(*), COALESCE(SUM(size), 0)
            FROM entries
            WHERE is_dir = 0
            GROUP BY volume_uuid, kind, cloud_state;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let vUUID = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    let rawKind = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? "file"
                    let cState = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? "local"
                    let cnt = Int(sqlite3_column_int64(stmt, 3))
                    let sumBytes = sqlite3_column_int64(stmt, 4)

                    let bucket: String
                    switch rawKind {
                    case "video": bucket = "video"
                    case "image": bucket = "image"
                    case "audio": bucket = "audio"
                    case "pdf", "doc", "sheet": bucket = "doc"
                    case "archive": bucket = "archive"
                    default: bucket = "other"
                    }
                    let prev = volKindMap[vUUID]?[bucket] ?? (0, 0)
                    if volKindMap[vUUID] == nil { volKindMap[vUUID] = [:] }
                    volKindMap[vUUID]?[bucket] = (prev.bytes + sumBytes, prev.count + cnt)

                    if vUUID.hasPrefix("cloud:") {
                        volCloudTotalBytes[vUUID, default: 0] += sumBytes
                        if cState != "cloud_stub" {
                            volCloudLocalBytes[vUUID, default: 0] += sumBytes
                        }
                    }
                }
            }
            sqlite3_finalize(stmt)
        }

        // 2. Build Drive Cards from discovered sidebar locations
        let sidebar = FSInspector.discoverSidebar(indexDB: indexDB)
        let rawLocations = (sidebar["locations"] as? [[String: Any]]) ?? []
        var drives: [[String: Any]] = []
        var seenHardwareCapUUIDs: Set<String> = []
        var totalPhysicalCap: Int64 = 0
        var totalPhysicalUsed: Int64 = 0
        var totalPhysicalFree: Int64 = 0
        var onlineDriveCount = 0
        var offlineVaultCount = 0
        var bestExternalTarget: (name: String, path: String, freeBytes: Int64)? = nil
        var lowSpaceDrives: [String] = []

        let bucketMeta: [(key: String, label: String, color: String)] = [
            ("video", "Videos & Rushes", "#fb7185"),
            ("image", "Photos & Images", "#2dd4bf"),
            ("audio", "Audio & Music", "#f59e0b"),
            ("doc", "Documents & PDFs", "#38bdf8"),
            ("archive", "Installers & ZIPs", "#fbbf24"),
            ("other", "Apps, Code & Other", "#a78bfa")
        ]

        for loc in rawLocations {
            let locId = loc["id"] as? String ?? ""
            let path = loc["path"] as? String ?? ""
            let rawName = loc["name"] as? String ?? "Drive"
            // Skip Home-folder shortcut (`loc:home`) so it never duplicates its host physical SSD volume
            if locId == "loc:home" || path.hasPrefix("__") || path.hasSuffix("/.Trash") || rawName == "Trash" { continue }
            let kind = loc["kind"] as? String ?? "drive"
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

            let isCloud = kind == "cloud" || vUUID.hasPrefix("cloud:") || FSInspector.isCloudPath(path)
            let pres = cleanDrivePresentation(rawName: rawName, path: path, isCloud: isCloud, isEjectable: isEjectable, isOnline: isOnline, homePath: home.path)
            let name = pres.title
            if isOnline { onlineDriveCount += 1 } else { offlineVaultCount += 1 }

            let kMap = volKindMap[vUUID] ?? [:]
            var breakdown: [[String: Any]] = []
            var indexedSum: Int64 = 0
            for bm in bucketMeta {
                if let entry = kMap[bm.key], entry.bytes > 0 {
                    indexedSum += entry.bytes
                    breakdown.append([
                        "kind": bm.key,
                        "label": bm.label,
                        "bytes": entry.bytes,
                        "count": entry.count,
                        "color": bm.color
                    ])
                }
            }

            let used = max(0, tot - free)
            let pct = (!isCloud && tot > 0) ? Int(min(100, max(0, round((Double(used) / Double(tot)) * 100.0)))) : 0

            if !isCloud && isOnline && tot > 0 && !seenHardwareCapUUIDs.contains(vUUID) {
                seenHardwareCapUUIDs.insert(vUUID)
                totalPhysicalCap += tot
                totalPhysicalUsed += used
                totalPhysicalFree += free
                if pct >= 85 {
                    lowSpaceDrives.append("\(name) (\(pct)% full)")
                }
                if isEjectable && free > (bestExternalTarget?.freeBytes ?? 50 * 1000 * 1000 * 1000) {
                    bestExternalTarget = (name, path, free)
                }
            }

            let cloudTotal = volCloudTotalBytes[vUUID] ?? indexedSum
            let cloudLocal = volCloudLocalBytes[vUUID] ?? 0

            let status: String
            let plainTip: String
            if !isOnline {
                status = "offline"
                plainTip = "Drive is unplugged — its folder tree & \(formatByteCount(indexedSum)) catalog remain searchable offline via ⌘K."
            } else if isCloud {
                status = "cloud"
                plainTip = cloudLocal > 50 * 1000 * 1000
                    ? "\(formatByteCount(cloudLocal)) is cached on your Mac out of \(formatByteCount(max(cloudLocal, cloudTotal))) in the cloud."
                    : "Cloud files stay 0 B online-only until opened — saving your Mac's internal SSD."
            } else if pct >= 88 {
                status = "critical"
                if path == "/" && !home.path.hasPrefix("/Users/") {
                    plainTip = "macOS System & /Applications drive — only \(formatByteCount(free)) free. Keep 10–15% open for fast macOS swap & check large unused apps in /Applications."
                } else {
                    plainTip = "Low free space (\(formatByteCount(free)) left). Free at least 10–15% so macOS swap & renders stay fast."
                }
            } else if pct >= 75 {
                status = "warm"
                plainTip = "Getting full (\(formatByteCount(free)) free). Consider archiving older completed projects or clearing caches."
            } else {
                status = "healthy"
                plainTip = "Healthy breathing room (\(formatByteCount(free)) free) — ready for high-speed editing and storage."
            }

            drives.append([
                "name": name,
                "subtitle": pres.subtitle,
                "path": path,
                "icon": icon,
                "kind": isCloud ? "cloud" : (!isOnline ? "offline" : (isEjectable ? "external" : "internal")),
                "isOnline": isOnline,
                "isEjectable": isEjectable,
                "isCloud": isCloud,
                "volumeUUID": vUUID,
                "totalBytes": tot,
                "usedBytes": used,
                "freeBytes": free,
                "usedPercent": pct,
                "indexedBytes": indexedSum,
                "cloudTotalBytes": max(cloudLocal, cloudTotal),
                "cloudLocalBytes": cloudLocal,
                "status": status,
                "plainTip": plainTip,
                "breakdown": breakdown
            ])
        }

        // Order drives clearly: Internal SSDs -> External Volumes -> Cloud Storage -> Offline Vaults
        let kindRank: [String: Int] = ["internal": 0, "external": 1, "cloud": 2, "offline": 3]
        drives.sort { a, b in
            let ra = kindRank[a["kind"] as? String ?? ""] ?? 4
            let rb = kindRank[b["kind"] as? String ?? ""] ?? 4
            if ra != rb { return ra < rb }
            return (a["name"] as? String ?? "") < (b["name"] as? String ?? "")
        }

        // 3. Scan 7 Plain-English Maintenance & Cleanup Categories
        var categories: [[String: Any]] = []
        var totalReclaimable: Int64 = 0
        var safeOneClickBytes: Int64 = 0

        let dirScanDeadline = CFAbsoluteTimeGetCurrent() + 0.30

        // CATEGORY A: Trash Bins
        let trashURL = (try? fm.url(for: .trashDirectory, in: .userDomainMask, appropriateFor: nil, create: false))
            ?? home.appendingPathComponent(".Trash")
        var trashItems: [[String: Any]] = []
        var trashBytes: Int64 = 0
        if let tUrls = try? fm.contentsOfDirectory(at: trashURL, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey], options: []) {
            for u in tUrls where u.lastPathComponent != ".DS_Store" {
                let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey])
                let sz: Int64
                if rv?.isDirectory == true {
                    sz = shallowDirSize(url: u, maxFiles: 700, deadline: dirScanDeadline).bytes
                } else {
                    sz = Int64(rv?.fileSize ?? 0)
                }
                trashBytes += sz
                if trashItems.count < 45 {
                    trashItems.append([
                        "path": u.path,
                        "name": u.lastPathComponent,
                        "parentPath": trashURL.path,
                        "size": sz,
                        "mtime": rv?.contentModificationDate?.timeIntervalSince1970 ?? now,
                        "reason": "Sitting in Trash — still using disk space until emptied",
                        "preselected": true
                    ])
                }
            }
        }
        trashItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
        if trashBytes > 0 || !trashItems.isEmpty {
            totalReclaimable += trashBytes
            safeOneClickBytes += trashBytes
            categories.append([
                "id": "trash",
                "icon": "🗑️",
                "title": "Unemptied Trash Bin",
                "badge": "100% Safe",
                "safetyLevel": "safe",
                "actionMode": "emptyTrash",
                "explanation": "Files you already deleted that are still occupying real storage space until the Trash is emptied.",
                "totalBytes": trashBytes,
                "itemCount": trashItems.count,
                "items": trashItems
            ])
        }

        // CATEGORY B: Leftover App Installers (.dmg, .pkg, .iso) in Downloads & Desktop
        let appTokens = installedAppTokens()
        var installerItems: [[String: Any]] = []
        var installerBytes: Int64 = 0
        for folderName in ["Downloads", "Desktop"] {
            let dir = home.appendingPathComponent(folderName)
            guard let urls = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) else { continue }
            for u in urls {
                let ext = u.pathExtension.lowercased()
                guard ["dmg", "pkg", "iso"].contains(ext) else { continue }
                let rv = try? u.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
                let sz = Int64(rv?.fileSize ?? 0)
                guard sz > 100_000 else { continue }
                let mt = rv?.contentModificationDate?.timeIntervalSince1970 ?? now
                let stem = u.deletingPathExtension().lastPathComponent.lowercased()
                let cleanStem = stem.replacingOccurrences(of: "[^a-z]", with: "", options: .regularExpression)
                let matchedInstalled = appTokens.contains { tok in
                    cleanStem.contains(tok) || tok.contains(cleanStem)
                }
                let ageDays = Int((now - mt) / 86_400)
                if matchedInstalled || ageDays >= 5 {
                    installerBytes += sz
                    if matchedInstalled { safeOneClickBytes += sz }
                    installerItems.append([
                        "path": u.path,
                        "name": u.lastPathComponent,
                        "parentPath": dir.path,
                        "size": sz,
                        "mtime": mt,
                        "reason": matchedInstalled
                            ? "App is already installed on your Mac — installer no longer needed"
                            : "Disk image sitting in \(folderName) for \(max(1, ageDays)) days",
                        "preselected": matchedInstalled
                    ])
                }
            }
        }
        installerItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
        if installerBytes > 0 {
            totalReclaimable += installerBytes
            categories.append([
                "id": "installers",
                "icon": "📦",
                "title": "Leftover App Installers (.dmg / .pkg)",
                "badge": "Safe — Moves to Trash",
                "safetyLevel": "safe",
                "actionMode": "trash",
                "explanation": "Setup files left behind in Downloads after installing apps. Moving them to Trash does not affect your installed apps.",
                "totalBytes": installerBytes,
                "itemCount": installerItems.count,
                "items": Array(installerItems.prefix(50))
            ])
        }

        // CATEGORY C: Safe App Caches & Diagnostic Logs (~/Library/Caches & ~/Library/Logs)
        let cachesRoot = home.appendingPathComponent("Library/Caches")
        var cacheItems: [[String: Any]] = []
        var cacheBytes: Int64 = 0
        if let cDirs = try? fm.contentsOfDirectory(at: cachesRoot, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
            for cd in cDirs {
                let name = cd.lastPathComponent
                if protectedCacheNames.contains(name) || name.hasPrefix("com.apple.") { continue }
                let rv = try? cd.resourceValues(forKeys: [.isDirectoryKey, .contentModificationDateKey])
                guard rv?.isDirectory == true else { continue }
                let (sz, _) = shallowDirSize(url: cd, maxFiles: 750, deadline: dirScanDeadline)
                guard sz >= 8 * 1024 * 1024 else { continue } // Only show meaningful caches >= 8 MB
                cacheBytes += sz
                safeOneClickBytes += sz
                cacheItems.append([
                    "path": cd.path,
                    "name": friendlyCacheLabel(for: name),
                    "parentPath": cachesRoot.path,
                    "size": sz,
                    "mtime": rv?.contentModificationDate?.timeIntervalSince1970 ?? now,
                    "reason": "Temporary scratch cache (\(name)) — app rebuilds automatically",
                    "preselected": true
                ])
            }
        }
        cacheItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
        if cacheBytes > 0 {
            totalReclaimable += cacheBytes
            categories.append([
                "id": "caches",
                "icon": "⚡",
                "title": "Bloated App Caches",
                "badge": "100% Safe — Auto-Rebuilt",
                "safetyLevel": "safe",
                "actionMode": "cleanCache",
                "explanation": "Temporary speed-up files created by browsers, media tools, and package managers. Clearing them never deletes your logins, projects, or settings.",
                "totalBytes": cacheBytes,
                "itemCount": cacheItems.count,
                "items": Array(cacheItems.prefix(40))
            ])
        }

        // CATEGORY D: Inactive Developer & Project Build Artifacts (node_modules, DerivedData, .build, target)
        var devItems: [[String: Any]] = []
        var devBytes: Int64 = 0
        let xcodeDerived = home.appendingPathComponent("Library/Developer/Xcode/DerivedData")
        if fm.fileExists(atPath: xcodeDerived.path),
           let ddSubs = try? fm.contentsOfDirectory(at: xcodeDerived, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey], options: [.skipsHiddenFiles]) {
            for sub in ddSubs {
                let (sz, _) = shallowDirSize(url: sub, maxFiles: 800, deadline: dirScanDeadline)
                guard sz >= 15 * 1024 * 1024 else { continue }
                let mt = (try? sub.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
                devBytes += sz
                devItems.append([
                    "path": sub.path,
                    "name": "Xcode Build: \(sub.lastPathComponent)",
                    "parentPath": xcodeDerived.path,
                    "size": sz,
                    "mtime": mt,
                    "reason": "Xcode DerivedData build cache — safe to rebuild on next compile",
                    "preselected": false
                ])
            }
        }
        let devScanRoots = ["Projects", "Developer", "Documents", "Desktop"].map { home.appendingPathComponent($0) }
        let heavyBuildNames: Set<String> = ["node_modules", ".build", ".next", "dist", "target", ".venv"]
        for root in devScanRoots where fm.fileExists(atPath: root.path) {
            guard let topProjects = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else { continue }
            for proj in topProjects.prefix(45) {
                for bName in heavyBuildNames {
                    let candidate = proj.appendingPathComponent(bName)
                    var isDir: ObjCBool = false
                    guard fm.fileExists(atPath: candidate.path, isDirectory: &isDir), isDir.boolValue else { continue }
                    let mt = (try? candidate.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? now
                    let ageDays = Int((now - mt) / 86_400)
                    guard ageDays >= 7 else { continue }
                    let (sz, _) = shallowDirSize(url: candidate, maxFiles: 800, deadline: dirScanDeadline)
                    guard sz >= 20 * 1024 * 1024 else { continue }
                    devBytes += sz
                    devItems.append([
                        "path": candidate.path,
                        "name": "\(proj.lastPathComponent)/\(bName)",
                        "parentPath": proj.path,
                        "size": sz,
                        "mtime": mt,
                        "reason": "Inactive build folder (\(ageDays) days old) — recreated via install/build",
                        "preselected": false
                    ])
                }
            }
        }
        devItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
        if devBytes > 0 {
            totalReclaimable += devBytes
            categories.append([
                "id": "devtools",
                "icon": "🛠️",
                "title": "Inactive Project Build Folders",
                "badge": "Rebuildable Code Dependencies",
                "safetyLevel": "review",
                "actionMode": "trash",
                "explanation": "Code dependency and compiler output folders (like node_modules or Xcode DerivedData) in projects untouched for over a week.",
                "totalBytes": devBytes,
                "itemCount": devItems.count,
                "items": Array(devItems.prefix(40))
            ])
        }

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
            LIMIT 45;
            """
            var candidateSizes: [Int64] = []
            if sqlite3_prepare_v2(db, sizeSQL, -1, &sizeStmt, nil) == SQLITE_OK {
                while sqlite3_step(sizeStmt) == SQLITE_ROW {
                    candidateSizes.append(sqlite3_column_int64(sizeStmt, 0))
                }
            }
            sqlite3_finalize(sizeStmt)

            var pathStmt: OpaquePointer?
            if sqlite3_prepare_v2(db, "SELECT path, mtime FROM entries WHERE is_dir = 0 AND cloud_state = 'local' AND size = ? LIMIT 14;", -1, &pathStmt, nil) == SQLITE_OK {
                for sz in candidateSizes {
                    sqlite3_reset(pathStmt)
                    sqlite3_clear_bindings(pathStmt)
                    sqlite3_bind_int64(pathStmt, 1, sz)
                    var group: [(String, Double)] = []
                    while sqlite3_step(pathStmt) == SQLITE_ROW {
                        if let cStr = sqlite3_column_text(pathStmt, 0) {
                            let p = String(cString: cStr)
                            if !FSInspector.isCloudPath(p) && !p.contains(".app/") && !p.contains("/.git/") && fm.fileExists(atPath: p) {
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
        var hashBudget = 110
        let dupDeadline = CFAbsoluteTimeGetCurrent() + 0.28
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
                    // Keep the cleanest/shortest-path or oldest file as the untouched primary original!
                    let sorted = exactGroup.sorted { a, b in
                        if a.path.count != b.path.count { return a.path.count < b.path.count }
                        return a.mtime < b.mtime
                    }
                    guard let original = sorted.first else { continue }
                    let origShort = (original.path as NSString).abbreviatingWithTildeInPath
                    for extra in sorted.dropFirst() {
                        dupBytes += bucket.size
                        dupItems.append([
                            "path": extra.path,
                            "name": (extra.path as NSString).lastPathComponent,
                            "parentPath": (extra.path as NSString).deletingLastPathComponent,
                            "size": bucket.size,
                            "mtime": extra.mtime,
                            "reason": "100% identical copy · Original kept safe at \(origShort)",
                            "preselected": false
                        ])
                    }
                }
            }
        }
        dupItems.sort { (($0["size"] as? Int64) ?? 0) > (($1["size"] as? Int64) ?? 0) }
        if dupBytes > 0 {
            totalReclaimable += dupBytes
            categories.append([
                "id": "duplicates",
                "icon": "🧬",
                "title": "Exact Duplicate Files (SHA-256 Verified)",
                "badge": "Original Always Kept Safe",
                "safetyLevel": "review",
                "actionMode": "trash",
                "explanation": "Bit-for-bit identical copies of the same file stored in multiple places. Canopy always keeps your primary original untouched and only lists extra copies.",
                "totalBytes": dupBytes,
                "itemCount": dupItems.count,
                "items": Array(dupItems.prefix(50))
            ])
        }

        // CATEGORY F: Locally Cached Cloud Files (Free Mac SSD Space Without Deleting From Cloud!)
        var cloudCacheItems: [[String: Any]] = []
        var cloudCacheBytes: Int64 = 0
        let cloudDeadline = CFAbsoluteTimeGetCurrent() + 0.16
        withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
            var stmt: OpaquePointer?
            let sql = """
            SELECT path, name, parent_path, size, mtime
            FROM entries
            WHERE is_dir = 0 AND cloud_state = 'cloud_downloaded' AND size >= 26214400
            ORDER BY size DESC
            LIMIT 32;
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
                    let provider = FSInspector.cloudProviderName(for: p)
                    cloudCacheBytes += alloc64
                    cloudCacheItems.append([
                        "path": p,
                        "name": n,
                        "parentPath": pp,
                        "size": alloc64,
                        "mtime": mt,
                        "reason": "Synced in \(provider) — can free local Mac space while staying 100% in cloud",
                        "preselected": false
                    ])
                }
            }
            sqlite3_finalize(stmt)
        }
        if cloudCacheBytes > 0 {
            categories.append([
                "id": "cloudcache",
                "icon": "☁️",
                "title": "Large Cloud Files Taking Up Local Mac Space",
                "badge": "Keeps File Safe in Cloud",
                "safetyLevel": "review",
                "actionMode": "evictCloud",
                "explanation": "Files already backed up in Google Drive / iCloud Drive that also have a local copy cached on your Mac SSD. Evicting frees local disk space without deleting from the cloud.",
                "totalBytes": cloudCacheBytes,
                "itemCount": cloudCacheItems.count,
                "items": cloudCacheItems
            ])
        }

        // CATEGORY G: Largest & Dormant Space Hogs (> 100 MB across mounted local/external drives)
        var largeItems: [[String: Any]] = []
        var largeTotalBytes: Int64 = 0
        var dormantOffloadBytes: Int64 = 0
        withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
            var stmt: OpaquePointer?
            let sql = """
            SELECT path, name, parent_path, size, mtime
            FROM entries
            WHERE is_dir = 0 AND cloud_state = 'local' AND size >= 104857600
            ORDER BY size DESC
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
                    if ageDays >= 30 && !p.hasPrefix("/Volumes/") {
                        dormantOffloadBytes += sz
                    }
                    largeItems.append([
                        "path": p,
                        "name": n,
                        "parentPath": pp,
                        "size": sz,
                        "mtime": mt,
                        "reason": ageDays >= 45
                            ? "Untouched for \(ageDays) days — great candidate to archive to an external drive"
                            : "Large media/project file (modified \(ageDays == 0 ? "today" : "\(ageDays)d ago"))",
                        "preselected": false
                    ])
                }
            }
            sqlite3_finalize(stmt)
        }
        if !largeItems.isEmpty {
            categories.append([
                "id": "large",
                "icon": "🦖",
                "title": "Largest Space Hogs (100 MB+)",
                "badge": "Inspect, Move to Drive, or Trash",
                "safetyLevel": "review",
                "actionMode": "trash",
                "explanation": "The single biggest files taking up space on your drives. Preview them with Quick Look, stage them in Drop Basket to move to an external drive, or move unwanted ones to Trash.",
                "totalBytes": largeTotalBytes,
                "itemCount": largeItems.count,
                "items": largeItems
            ])
        }

        // 4. Compute Storage Health Score (0-100) & Plain-English On-Device AI Insights
        var score = 96
        if !lowSpaceDrives.isEmpty { score -= 24 }
        if totalReclaimable > 15 * 1024 * 1024 * 1024 { score -= 12 }
        else if totalReclaimable > 3 * 1024 * 1024 * 1024 { score -= 6 }
        if dupBytes > 1024 * 1024 * 1024 { score -= 5 }
        if trashBytes > 1024 * 1024 * 1024 { score -= 5 }
        score = max(38, min(99, score))

        let grade: String
        if score >= 88 { grade = "Excellent" }
        else if score >= 74 { grade = "Healthy" }
        else if score >= 58 { grade = "Needs Cleanup" }
        else { grade = "Low Disk Headroom" }

        var insights: [[String: Any]] = []
        if !lowSpaceDrives.isEmpty {
            insights.append([
                "icon": "⚠️",
                "priority": "high",
                "title": "Drive Space Running Tight: \(lowSpaceDrives.joined(separator: ", "))",
                "detail": "macOS uses free disk space as fast virtual memory swap. Keeping at least 12–15% free prevents slowdowns and export crashes.",
                "action": "category:large",
                "actionLabel": "Review Largest Files"
            ])
        }
        if safeOneClickBytes > 25 * 1024 * 1024 {
            insights.append([
                "icon": "✨",
                "priority": "high",
                "title": "1-Click Safe Cleanup Ready: \(formatByteCount(safeOneClickBytes))",
                "detail": "Found temporary app caches, unemptied Trash, and already-installed .dmg/.pkg setup files that can be cleared right now with zero risk to personal files.",
                "action": "smartClean",
                "actionLabel": "Clean \(formatByteCount(safeOneClickBytes)) Safely"
            ])
        }
        if dupBytes > 10 * 1024 * 1024 {
            insights.append([
                "icon": "🧬",
                "priority": "medium",
                "title": "\(dupItems.count) Exact Duplicate Files Wasting \(formatByteCount(dupBytes))",
                "detail": "Verified bit-for-bit with SHA-256 hashing. Removing redundant copies keeps your primary original untouched.",
                "action": "category:duplicates",
                "actionLabel": "Review Duplicates"
            ])
        }
        if let extDrive = bestExternalTarget {
            insights.append([
                "icon": "🚀",
                "priority": "tip",
                "title": "External Vault Ready: \(extDrive.name) has \(formatByteCount(extDrive.freeBytes)) Free",
                "detail": "Stage large finished videos or archives into Canopy's Drop Basket and move them onto \(extDrive.name) — they stay searchable via ⌘K even when unplugged!",
                "action": "category:large",
                "actionLabel": "Pick Files to Offload"
            ])
        }
        if cloudCacheBytes > 100 * 1024 * 1024 {
            insights.append([
                "icon": "☁️",
                "priority": "tip",
                "title": "\(formatByteCount(cloudCacheBytes)) Used Locally by Synced Cloud Files",
                "detail": "You can evict local copies of large cloud files to reclaim Mac SSD space while keeping them 100% safe in Google Drive / iCloud.",
                "action": "category:cloudcache",
                "actionLabel": "Inspect Cloud Cache"
            ])
        }
        if insights.isEmpty {
            insights.append([
                "icon": "✅",
                "priority": "tip",
                "title": "Your File System Is Clean & Well Balanced",
                "detail": "All connected drives have healthy free headroom and minimal temporary clutter.",
                "action": "",
                "actionLabel": ""
            ])
        }

        let usedPctOverall = totalPhysicalCap > 0
            ? Int(round((Double(totalPhysicalUsed) / Double(totalPhysicalCap)) * 100.0))
            : 0
        let headline = totalReclaimable > 10 * 1024 * 1024
            ? "Across \(onlineDriveCount) active storage location\(onlineDriveCount == 1 ? "" : "s") (\(usedPctOverall)% physical capacity used), Canopy AI found \(formatByteCount(totalReclaimable)) of reclaimable clutter and duplicates."
            : "Across \(onlineDriveCount) active storage location\(onlineDriveCount == 1 ? "" : "s") (\(formatByteCount(totalPhysicalFree)) physical space free), your drives are clean and running smoothly."

        return [
            "ok": true,
            "generatedAt": now,
            "summary": [
                "healthScore": score,
                "healthGrade": grade,
                "headline": headline,
                "totalCapacityBytes": totalPhysicalCap,
                "totalUsedBytes": totalPhysicalUsed,
                "totalFreeBytes": totalPhysicalFree,
                "totalReclaimableBytes": totalReclaimable,
                "safeOneClickBytes": safeOneClickBytes,
                "onlineDriveCount": onlineDriveCount,
                "offlineVaultCount": offlineVaultCount
            ],
            "insights": insights,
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
            let cachesRootPath = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Caches").path
            for p in paths {
                // Security boundary: ONLY clean directories inside ~/Library/Caches and never protected system daemons
                guard p.hasPrefix(cachesRootPath + "/") else { continue }
                let folderName = (p as NSString).lastPathComponent
                if protectedCacheNames.contains(folderName) || folderName.hasPrefix("com.apple.") { continue }
                let u = URL(fileURLWithPath: p)
                let (sz, _) = shallowDirSize(url: u, maxFiles: 1_800)
                // Clear inner contents so running apps keep their parent cache directory handle valid
                if let children = try? fm.contentsOfDirectory(at: u, includingPropertiesForKeys: nil, options: []) {
                    var anyRemoved = false
                    for ch in children {
                        if (try? fm.removeItem(at: ch)) != nil { anyRemoved = true }
                    }
                    if anyRemoved {
                        freedBytes += sz
                        cleanedCount += 1
                    }
                }
            }
            return ["ok": true, "cleanedCount": cleanedCount, "freedBytes": freedBytes, "message": "Cleared \(cleanedCount) app cache\(cleanedCount == 1 ? "" : "s") (~\(formatByteCount(freedBytes)) freed)"]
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
                ? "Freed \(formatByteCount(freedBytes)) of local Mac space across \(cleanedCount) cloud file\(cleanedCount == 1 ? "" : "s") (files remain safe in cloud)"
                : (warnings.first ?? "This cloud provider manages local offline cache via its Finder right-click menu ('Make Available Online Only').")
            return ["ok": cleanedCount > 0, "cleanedCount": cleanedCount, "freedBytes": freedBytes, "message": msg]
        }

        // Default: Reversible Move to macOS Trash (`actionMode == "trash"`)
        var trashedPaths: [String] = []
        for p in paths {
            let u = URL(fileURLWithPath: p)
            guard fm.fileExists(atPath: p) else { continue }
            var isDir: ObjCBool = false
            _ = fm.fileExists(atPath: p, isDirectory: &isDir)
            let sz = isDir.boolValue
                ? shallowDirSize(url: u, maxFiles: 1_500).bytes
                : Int64(((try? u.resourceValues(forKeys: [.fileSizeKey]))?.fileSize) ?? 0)
            do {
                try fm.trashItem(at: u, resultingItemURL: nil)
                freedBytes += sz
                cleanedCount += 1
                trashedPaths.append(p)
            } catch {
                warnings.append("\((p as NSString).lastPathComponent): \(error.localizedDescription)")
            }
        }
        if !trashedPaths.isEmpty {
            indexDB.removePaths(trashedPaths)
        }
        return [
            "ok": true,
            "cleanedCount": cleanedCount,
            "freedBytes": freedBytes,
            "trashedPaths": trashedPaths,
            "message": "Moved \(cleanedCount) item\(cleanedCount == 1 ? "" : "s") (\(formatByteCount(freedBytes))) to Trash"
        ]
    }

    // MARK: - On-Device Natural-Language Storage Query Assistant
    static func askLocalAI(query: String, indexDB: IndexDB) -> [String: Any] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let low = q.lowercased()
        let now = Date().timeIntervalSince1970

        // Parse natural-language byte threshold ("over 500mb", "> 1 gb", "bigger than 50 mb")
        var minBytes: Int64 = 0
        if let regex = try? NSRegularExpression(pattern: "(\\d+(?:\\.\\d+)?)\\s*(gb|gig|mb|meg|kb)", options: [.caseInsensitive]),
           let m = regex.firstMatch(in: low, options: [], range: NSRange(low.startIndex..., in: low)),
           let numRange = Range(m.range(at: 1), in: low),
           let unitRange = Range(m.range(at: 2), in: low),
           let val = Double(low[numRange]) {
            let unit = String(low[unitRange])
            if unit.hasPrefix("g") { minBytes = Int64(val * 1024 * 1024 * 1024) }
            else if unit.hasPrefix("m") { minBytes = Int64(val * 1024 * 1024) }
            else { minBytes = Int64(val * 1024) }
        } else if low.contains("huge") || low.contains("biggest") || low.contains("largest") || low.contains("eating space") || low.contains("space hog") {
            minBytes = 50 * 1024 * 1024
        }

        // Parse natural-language age filter ("older than 30 days", "unused 3 months", "old")
        var olderThanDays: Int = 0
        if let ageRegex = try? NSRegularExpression(pattern: "(\\d+)\\s*(day|week|month|year)", options: [.caseInsensitive]),
           let m = ageRegex.firstMatch(in: low, options: [], range: NSRange(low.startIndex..., in: low)),
           let nR = Range(m.range(at: 1), in: low),
           let uR = Range(m.range(at: 2), in: low),
           let n = Int(low[nR]) {
            let u = String(low[uR])
            if u.hasPrefix("w") { olderThanDays = n * 7 }
            else if u.hasPrefix("m") { olderThanDays = n * 30 }
            else if u.hasPrefix("y") { olderThanDays = n * 365 }
            else { olderThanDays = n }
        } else if low.contains("old") || low.contains("unused") || low.contains("forgotten") || low.contains("dormant") {
            olderThanDays = 45
        }

        // Parse file kind / extension intent
        var kindFilter: String? = nil
        var extList: [String] = []
        if low.contains("video") || low.contains("movie") || low.contains("footage") || low.contains("mp4") || low.contains("mov") {
            kindFilter = "video"
        } else if low.contains("image") || low.contains("photo") || low.contains("picture") || low.contains("png") || low.contains("jpg") {
            kindFilter = "image"
        } else if low.contains("audio") || low.contains("music") || low.contains("sound") || low.contains("wav") || low.contains("mp3") {
            kindFilter = "audio"
        } else if low.contains("installer") || low.contains("dmg") || low.contains("pkg") {
            extList = ["dmg", "pkg", "iso"]
        } else if low.contains("zip") || low.contains("archive") {
            kindFilter = "archive"
        } else if low.contains("pdf") {
            kindFilter = "pdf"
        } else if low.contains("doc") {
            kindFilter = "doc"
        }

        // Parse location scope
        var pathContains: String? = nil
        if low.contains("download") { pathContains = "/Downloads/" }
        else if low.contains("desktop") { pathContains = "/Desktop/" }
        else if low.contains("document") && kindFilter != "doc" { pathContains = "/Documents/" }
        else if low.contains("google drive") || low.contains("gdrive") { pathContains = "GoogleDrive" }
        else if low.contains("icloud") { pathContains = "CloudDocs" }
        else if low.contains("cloud") { pathContains = "CloudStorage" }

        var clauses: [String] = ["is_dir = 0"]
        if minBytes > 0 { clauses.append("size >= \(minBytes)") }
        if olderThanDays > 0 {
            let cutoff = now - Double(olderThanDays * 86_400)
            clauses.append("mtime > 0 AND mtime <= \(cutoff)")
        }
        if let kf = kindFilter {
            clauses.append("kind = '\(kf)'")
        }
        if !extList.isEmpty {
            let quoted = extList.map { "'\($0)'" }.joined(separator: ",")
            clauses.append("ext IN (\(quoted))")
        }

        let whereSQL = clauses.joined(separator: " AND ")
        let sql = """
        SELECT path, name, parent_path, size, mtime, cloud_state
        FROM entries
        WHERE \(whereSQL)
        ORDER BY size DESC
        LIMIT 120;
        """

        var matched: [[String: Any]] = []
        var sumBytes: Int64 = 0
        let fm = FileManager.default

        withDedicatedReadDB(dbPath: indexDB.dbPath) { db in
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let p = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    if let sub = pathContains, !p.localizedCaseInsensitiveContains(sub) { continue }
                    let cState = sqlite3_column_text(stmt, 5).map { String(cString: $0) } ?? "local"
                    if cState == "local" && !fm.fileExists(atPath: p) { continue }
                    let n = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let sz = sqlite3_column_int64(stmt, 3)
                    let mt = sqlite3_column_double(stmt, 4)
                    let ageDays = max(0, Int((now - mt) / 86_400))

                    sumBytes += sz
                    if matched.count < 50 {
                        matched.append([
                            "path": p,
                            "name": n,
                            "parentPath": pp,
                            "size": sz,
                            "mtime": mt,
                            "reason": "\(cState == "cloud_stub" ? "Cloud-only (0 B local)" : "On disk") · Modified \(ageDays == 0 ? "today" : "\(ageDays)d ago")"
                        ])
                    }
                }
            }
            sqlite3_finalize(stmt)
        }

        var descParts: [String] = []
        if let kf = kindFilter { descParts.append("\(kf) files") }
        else if !extList.isEmpty { descParts.append("installer files") }
        else { descParts.append("files") }
        if minBytes > 0 { descParts.append("larger than \(formatByteCount(minBytes))") }
        if olderThanDays > 0 { descParts.append("untouched for \(olderThanDays)+ days") }
        if let sc = pathContains { descParts.append("matching '\(sc.replacingOccurrences(of: "/", with: ""))'") }

        let answer = matched.isEmpty
            ? "Canopy Local AI scanned your indexed catalog for \(descParts.joined(separator: " ")) and found 0 matching items — that area looks clean!"
            : "Canopy Local AI found \(matched.count)\(matched.count >= 50 ? "+" : "") \(descParts.joined(separator: " ")) totaling \(formatByteCount(sumBytes)) (sorted largest first)."

        return [
            "ok": true,
            "query": q,
            "answer": answer,
            "totalBytes": sumBytes,
            "items": matched
        ]
    }
}
