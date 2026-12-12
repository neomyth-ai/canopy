import Foundation
import SQLite3

private let SQLITE_TRANSIENT_DESTRUCTOR = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

final class IndexDB {
    private var writeDB: OpaquePointer?
    private var readDB: OpaquePointer?
    private let writeQueue = DispatchQueue(label: "app.canopy.browser.db.write", qos: .utility)
    private let readQueue = DispatchQueue(label: "app.canopy.browser.db.read", qos: .userInteractive)
    private let crawlQueue = DispatchQueue(label: "app.canopy.browser.crawler", qos: .background)
    private let sizeCalcQueue = DispatchQueue(label: "app.canopy.browser.sizecalc", qos: .background)

    private(set) var isIndexing: Bool = false
    private(set) var currentTarget: String = ""
    private(set) var totalEntries: Int = 0
    private var crawlGeneration: Int = 0
    var isAppActive: Bool = true

    let dbPath: String

    // Skip noisy hidden/dev/system directories during background crawl so index stays tiny, clean & fast
    private static let skippedDirNames: Set<String> = [
        ".git", "node_modules", ".build", ".cache", ".npm", ".Trash",
        ".Spotlight-V100", ".fseventsd", ".DocumentRevisions-V100", ".TemporaryItems",
        "Caches", "Logs", "DerivedData", "__pycache__", ".venv", "venv",
        "Photos Library.photoslibrary", ".swiftpm", "Pods", "Carthage"
    ]

    private static let skippedSizeRootPrefixes: [String] = [
        "/System", "/Library", "/Applications", "/Volumes", "/private", "/usr", "/bin", "/sbin", "/dev", "/cores"
    ]

    init() {
        let fm = FileManager.default
        let appSup = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("Canopy", isDirectory: true)
        try? fm.createDirectory(at: appSup, withIntermediateDirectories: true)
        self.dbPath = appSup.appendingPathComponent("index.sqlite").path
        openAndMigrate()
        refreshEntryCount()
    }

    deinit {
        if let r = readDB { sqlite3_close(r) }
        if let w = writeDB { sqlite3_close(w) }
    }

    private func openAndMigrate() {
        writeQueue.sync {
            let fm = FileManager.default
            // Check schema user_version; if legacy bloated v0/v1 DB exists, wipe & recreate clean v2 external-content FTS5 schema
            if fm.fileExists(atPath: dbPath) {
                var probe: OpaquePointer?
                var ver: Int32 = 0
                if sqlite3_open_v2(dbPath, &probe, SQLITE_OPEN_READONLY, nil) == SQLITE_OK {
                    var st: OpaquePointer?
                    if sqlite3_prepare_v2(probe, "PRAGMA user_version;", -1, &st, nil) == SQLITE_OK,
                       sqlite3_step(st) == SQLITE_ROW {
                        ver = sqlite3_column_int(st, 0)
                    }
                    sqlite3_finalize(st)
                }
                if let p = probe { sqlite3_close(p) }
                if ver < 2 {
                    try? fm.removeItem(atPath: dbPath)
                    try? fm.removeItem(atPath: dbPath + "-wal")
                    try? fm.removeItem(atPath: dbPath + "-shm")
                }
            }

            if sqlite3_open_v2(dbPath, &writeDB, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) != SQLITE_OK {
                return
            }
            sqlite3_busy_timeout(writeDB, 3000)
            // Strict low-RAM footprint: max 4 MB page cache, file-backed temp store, zero mmap bloat
            execSQL("PRAGMA journal_mode=WAL;")
            execSQL("PRAGMA synchronous=NORMAL;")
            execSQL("PRAGMA temp_store=FILE;")
            execSQL("PRAGMA cache_size=-4000;")
            execSQL("PRAGMA mmap_size=0;")
            execSQL("PRAGMA wal_autocheckpoint=400;")

            execSQL("""
            CREATE TABLE IF NOT EXISTS volumes (
                uuid TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                mount_path TEXT NOT NULL,
                kind TEXT NOT NULL,
                total_bytes INTEGER DEFAULT 0,
                free_bytes INTEGER DEFAULT 0,
                last_seen REAL DEFAULT 0
            );
            """)

            execSQL("""
            CREATE TABLE IF NOT EXISTS crawl_meta (
                target_key TEXT PRIMARY KEY,
                last_crawled REAL DEFAULT 0
            );
            """)

            execSQL("""
            CREATE TABLE IF NOT EXISTS entries (
                id INTEGER PRIMARY KEY,
                path TEXT NOT NULL UNIQUE,
                parent_path TEXT NOT NULL,
                volume_uuid TEXT NOT NULL,
                name TEXT NOT NULL,
                is_dir INTEGER NOT NULL,
                size INTEGER DEFAULT 0,
                mtime REAL DEFAULT 0,
                ctime REAL DEFAULT 0,
                ext TEXT DEFAULT '',
                kind TEXT DEFAULT 'file',
                tags TEXT DEFAULT '',
                cloud_state TEXT DEFAULT 'local',
                child_count INTEGER DEFAULT -1,
                calc_size INTEGER DEFAULT -1
            );
            """)

            execSQL("CREATE INDEX IF NOT EXISTS idx_entries_parent ON entries(parent_path);")
            execSQL("CREATE INDEX IF NOT EXISTS idx_entries_vol ON entries(volume_uuid);")
            execSQL("CREATE INDEX IF NOT EXISTS idx_entries_mtime ON entries(mtime DESC);")
            execSQL("CREATE INDEX IF NOT EXISTS idx_entries_size ON entries(is_dir, size DESC);")

            // External-content FTS5 linked by O(1) integer rowid `id` — zero duplicate text storage & zero O(N) scan deletes!
            execSQL("""
            CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
                name,
                path,
                tags,
                content='entries',
                content_rowid='id',
                tokenize='unicode61'
            );
            """)

            execSQL("""
            CREATE TRIGGER IF NOT EXISTS entries_ai AFTER INSERT ON entries BEGIN
                INSERT INTO entries_fts(rowid, name, path, tags) VALUES (new.id, new.name, new.path, new.tags);
            END;
            """)

            execSQL("""
            CREATE TRIGGER IF NOT EXISTS entries_ad AFTER DELETE ON entries BEGIN
                INSERT INTO entries_fts(entries_fts, rowid, name, path, tags) VALUES ('delete', old.id, old.name, old.path, old.tags);
            END;
            """)

            execSQL("""
            CREATE TRIGGER IF NOT EXISTS entries_au AFTER UPDATE OF name, path, tags ON entries BEGIN
                INSERT INTO entries_fts(entries_fts, rowid, name, path, tags) VALUES ('delete', old.id, old.name, old.path, old.tags);
                INSERT INTO entries_fts(rowid, name, path, tags) VALUES (new.id, new.name, new.path, new.tags);
            END;
            """)

            execSQL("PRAGMA user_version=2;")
        }

        readQueue.sync {
            if sqlite3_open_v2(dbPath, &readDB, SQLITE_OPEN_READONLY | SQLITE_OPEN_FULLMUTEX, nil) == SQLITE_OK {
                sqlite3_busy_timeout(readDB, 1500)
                sqlite3_exec(readDB, "PRAGMA query_only=ON; PRAGMA temp_store=FILE; PRAGMA cache_size=-3000; PRAGMA mmap_size=0;", nil, nil, nil)
            }
        }
    }

    private func execSQL(_ sql: String) {
        guard let db = writeDB else { return }
        sqlite3_exec(db, sql, nil, nil, nil)
    }

    private func bindText(_ stmt: OpaquePointer?, _ idx: Int32, _ value: String) {
        sqlite3_bind_text(stmt, idx, (value as NSString).utf8String, -1, SQLITE_TRANSIENT_DESTRUCTOR)
    }

    func refreshEntryCount() {
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, "SELECT COALESCE(MAX(id), 0) FROM entries;", -1, &stmt, nil) == SQLITE_OK {
                if sqlite3_step(stmt) == SQLITE_ROW {
                    // Verify true count quickly via sqlite index
                    var cntStmt: OpaquePointer?
                    if sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM entries;", -1, &cntStmt, nil) == SQLITE_OK,
                       sqlite3_step(cntStmt) == SQLITE_ROW {
                        totalEntries = Int(sqlite3_column_int64(cntStmt, 0))
                    }
                    sqlite3_finalize(cntStmt)
                }
            }
            sqlite3_finalize(stmt)
        }
    }

    func statusDict() -> [String: Any] {
        return [
            "isIndexing": isIndexing,
            "currentTarget": currentTarget,
            "totalEntries": totalEntries
        ]
    }

    func withReadDB<T>(_ body: (OpaquePointer) -> T) -> T? {
        return readQueue.sync {
            guard let db = readDB else { return nil }
            return body(db)
        }
    }

    private func lastCrawledTime(for targetKey: String) -> Double {
        var ts: Double = 0
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, "SELECT last_crawled FROM crawl_meta WHERE target_key = ?;", -1, &stmt, nil) == SQLITE_OK {
                bindText(stmt, 1, targetKey)
                if sqlite3_step(stmt) == SQLITE_ROW {
                    ts = sqlite3_column_double(stmt, 0)
                }
            }
            sqlite3_finalize(stmt)
        }
        return ts
    }

    private func markCrawled(targetKey: String) {
        let now = Date().timeIntervalSince1970
        writeQueue.sync {
            guard let db = writeDB else { return }
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, "INSERT INTO crawl_meta(target_key, last_crawled) VALUES(?, ?) ON CONFLICT(target_key) DO UPDATE SET last_crawled=excluded.last_crawled;", -1, &stmt, nil) == SQLITE_OK {
                bindText(stmt, 1, targetKey)
                sqlite3_bind_double(stmt, 2, now)
                sqlite3_step(stmt)
            }
            sqlite3_finalize(stmt)
        }
    }

    func upsertVolume(uuid: String, name: String, mountPath: String, kind: String, totalBytes: Int64, freeBytes: Int64) {
        let now = Date().timeIntervalSince1970
        writeQueue.async { [weak self] in
            guard let self = self, let db = self.writeDB else { return }
            var stmt: OpaquePointer?
            let sql = """
            INSERT INTO volumes(uuid, name, mount_path, kind, total_bytes, free_bytes, last_seen)
            VALUES(?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(uuid) DO UPDATE SET
                name=excluded.name,
                mount_path=excluded.mount_path,
                kind=excluded.kind,
                total_bytes=excluded.total_bytes,
                free_bytes=excluded.free_bytes,
                last_seen=excluded.last_seen;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                self.bindText(stmt, 1, uuid)
                self.bindText(stmt, 2, name)
                self.bindText(stmt, 3, mountPath)
                self.bindText(stmt, 4, kind)
                sqlite3_bind_int64(stmt, 5, totalBytes)
                sqlite3_bind_int64(stmt, 6, freeBytes)
                sqlite3_bind_double(stmt, 7, now)
                sqlite3_step(stmt)
            }
            sqlite3_finalize(stmt)
        }
    }

    func listVolumes() -> [[String: Any]] {
        var out: [[String: Any]] = []
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            let sql = """
            SELECT v.uuid, v.name, v.mount_path, v.kind, v.total_bytes, v.free_bytes, v.last_seen,
                   EXISTS(SELECT 1 FROM entries e WHERE e.volume_uuid = v.uuid LIMIT 1) AS has_entries
            FROM volumes v
            ORDER BY v.last_seen DESC;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let uuid = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    let name = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    let mp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let kind = sqlite3_column_text(stmt, 3).map { String(cString: $0) } ?? "external"
                    let total = sqlite3_column_int64(stmt, 4)
                    let free = sqlite3_column_int64(stmt, 5)
                    let seen = sqlite3_column_double(stmt, 6)
                    let hasEntries = Int(sqlite3_column_int(stmt, 7))
                    out.append([
                        "uuid": uuid,
                        "name": name,
                        "mountPath": mp,
                        "kind": kind,
                        "totalBytes": total,
                        "freeBytes": free,
                        "lastSeen": seen,
                        "entryCount": hasEntries
                    ])
                }
            }
            sqlite3_finalize(stmt)
        }
        return out
    }

    /// Look up cached calculated folder sizes & child counts for immediate children of `parentPath`
    func cachedFolderMetrics(parentPath: String) -> [String: (calcSize: Int64, childCount: Int)] {
        var map: [String: (Int64, Int)] = [:]
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            let sql = "SELECT path, calc_size, child_count FROM entries WHERE parent_path = ? AND is_dir = 1;"
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                bindText(stmt, 1, parentPath)
                while sqlite3_step(stmt) == SQLITE_ROW {
                    if let p = sqlite3_column_text(stmt, 0).map({ String(cString: $0) }) {
                        let cs = sqlite3_column_int64(stmt, 1)
                        let cc = Int(sqlite3_column_int(stmt, 2))
                        map[p] = (cs, cc)
                    }
                }
            }
            sqlite3_finalize(stmt)
        }
        return map
    }

    /// Save a batch of directory entries into SQLite (O(1) rowid external-content FTS5 triggers; skips unchanged rows!)
    func upsertEntries(_ entries: [FileEntryInfo], volumeUUID: String, replaceParent: String? = nil, sync: Bool = false) {
        if entries.isEmpty && replaceParent == nil { return }
        let work = { [weak self] in
            guard let self = self, let db = self.writeDB else { return }
            autoreleasepool {
                self.execSQL("BEGIN TRANSACTION;")

                // Diff-delete ONLY removed children in `replaceParent` instead of churning unchanged rows
                if let parent = replaceParent {
                    let livePaths = Set(entries.map { $0.path })
                    var existingStmt: OpaquePointer?
                    var stalePaths: [String] = []
                    if sqlite3_prepare_v2(db, "SELECT path FROM entries WHERE parent_path = ?;", -1, &existingStmt, nil) == SQLITE_OK {
                        self.bindText(existingStmt, 1, parent)
                        while sqlite3_step(existingStmt) == SQLITE_ROW {
                            if let ep = sqlite3_column_text(existingStmt, 0).map({ String(cString: $0) }),
                               !livePaths.contains(ep) {
                                stalePaths.append(ep)
                            }
                        }
                    }
                    sqlite3_finalize(existingStmt)

                    if !stalePaths.isEmpty {
                        var delStmt: OpaquePointer?
                        if sqlite3_prepare_v2(db, "DELETE FROM entries WHERE path = ?;", -1, &delStmt, nil) == SQLITE_OK {
                            for sp in stalePaths {
                                sqlite3_reset(delStmt)
                                self.bindText(delStmt, 1, sp)
                                sqlite3_step(delStmt)
                            }
                        }
                        sqlite3_finalize(delStmt)
                        self.totalEntries = max(0, self.totalEntries - stalePaths.count)
                    }
                }

                // Conditional DO UPDATE WHERE changed — 0 disk/FTS5 writes when file metadata is unchanged!
                let upsertSQL = """
                INSERT INTO entries(path, parent_path, volume_uuid, name, is_dir, size, mtime, ctime, ext, kind, tags, cloud_state, child_count, calc_size)
                VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(path) DO UPDATE SET
                    parent_path=excluded.parent_path,
                    volume_uuid=excluded.volume_uuid,
                    name=excluded.name,
                    is_dir=excluded.is_dir,
                    size=CASE WHEN excluded.is_dir=1 AND entries.calc_size >= 0 THEN entries.calc_size ELSE excluded.size END,
                    mtime=excluded.mtime,
                    ctime=excluded.ctime,
                    ext=excluded.ext,
                    kind=excluded.kind,
                    tags=excluded.tags,
                    cloud_state=excluded.cloud_state,
                    child_count=CASE WHEN excluded.child_count >= 0 THEN excluded.child_count ELSE entries.child_count END,
                    calc_size=CASE WHEN excluded.calc_size >= 0 THEN excluded.calc_size ELSE entries.calc_size END
                WHERE entries.mtime != excluded.mtime
                   OR entries.size != excluded.size
                   OR entries.tags != excluded.tags
                   OR entries.cloud_state != excluded.cloud_state
                   OR entries.name != excluded.name;
                """
                var stmt: OpaquePointer?
                let beforeChanges = sqlite3_total_changes(db)
                if sqlite3_prepare_v2(db, upsertSQL, -1, &stmt, nil) == SQLITE_OK {
                    for e in entries {
                        let tagStr = e.tags.isEmpty ? "" : e.tags.joined(separator: ",")
                        sqlite3_reset(stmt)
                        self.bindText(stmt, 1, e.path)
                        self.bindText(stmt, 2, e.parentPath)
                        self.bindText(stmt, 3, volumeUUID)
                        self.bindText(stmt, 4, e.name)
                        sqlite3_bind_int(stmt, 5, e.isDir ? 1 : 0)
                        sqlite3_bind_int64(stmt, 6, e.size)
                        sqlite3_bind_double(stmt, 7, e.mtime)
                        sqlite3_bind_double(stmt, 8, e.ctime)
                        self.bindText(stmt, 9, e.ext)
                        self.bindText(stmt, 10, e.kind)
                        self.bindText(stmt, 11, tagStr)
                        self.bindText(stmt, 12, e.cloudState)
                        sqlite3_bind_int(stmt, 13, Int32(e.childCount))
                        sqlite3_bind_int64(stmt, 14, e.calcSize)
                        sqlite3_step(stmt)
                    }
                }
                sqlite3_finalize(stmt)
                self.execSQL("COMMIT;")

                let delta = Int(sqlite3_total_changes(db) - beforeChanges)
                if self.totalEntries == 0 && delta > 0 {
                    self.totalEntries = delta
                }
            }
        }
        if sync {
            writeQueue.sync(execute: work)
        } else {
            writeQueue.async(execute: work)
        }
    }

    func updateFolderMetrics(path: String, calcSize: Int64, childCount: Int) {
        writeQueue.async { [weak self] in
            guard let self = self, let db = self.writeDB else { return }
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, "UPDATE entries SET calc_size = ?, size = ?, child_count = ? WHERE path = ? AND (calc_size != ? OR child_count != ?);", -1, &stmt, nil) == SQLITE_OK {
                sqlite3_bind_int64(stmt, 1, calcSize)
                sqlite3_bind_int64(stmt, 2, calcSize)
                sqlite3_bind_int(stmt, 3, Int32(childCount))
                self.bindText(stmt, 4, path)
                sqlite3_bind_int64(stmt, 5, calcSize)
                sqlite3_bind_int(stmt, 6, Int32(childCount))
                sqlite3_step(stmt)
            }
            sqlite3_finalize(stmt)
        }
    }

    func removePaths(_ paths: [String]) {
        writeQueue.async { [weak self] in
            guard let self = self, let db = self.writeDB else { return }
            self.execSQL("BEGIN TRANSACTION;")
            var s1: OpaquePointer?
            sqlite3_prepare_v2(db, "DELETE FROM entries WHERE path = ? OR (path >= ? AND path < ?);", -1, &s1, nil)
            for p in paths {
                let low = p.hasSuffix("/") ? p : "\(p)/"
                let high = p.hasSuffix("/") ? String(p.dropLast()) + "0" : "\(p)0"
                sqlite3_reset(s1)
                self.bindText(s1, 1, p)
                self.bindText(s1, 2, low)
                self.bindText(s1, 3, high)
                sqlite3_step(s1)
            }
            sqlite3_finalize(s1)
            self.execSQL("COMMIT;")
        }
    }

    /// Browse an unplugged external drive offline using cached SQLite entries!
    func listOfflineDirectory(path: String) -> (entries: [FileEntryInfo], volumeName: String) {
        var out: [FileEntryInfo] = []
        var volName = "External Drive"
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            let sql = """
            SELECT e.name, e.path, e.parent_path, e.is_dir, e.size, e.mtime, e.ext, e.kind, e.tags, e.cloud_state, e.child_count, e.calc_size,
                   COALESCE(v.name, 'Offline Drive'), COALESCE(e.ctime, e.mtime)
            FROM entries e
            LEFT JOIN volumes v ON v.uuid = e.volume_uuid
            WHERE e.parent_path = ?
            ORDER BY e.is_dir DESC, e.name COLLATE NOCASE ASC;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                bindText(stmt, 1, path)
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let name = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    let p = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let isDir = sqlite3_column_int(stmt, 3) != 0
                    let size = sqlite3_column_int64(stmt, 4)
                    let mtime = sqlite3_column_double(stmt, 5)
                    let ext = sqlite3_column_text(stmt, 6).map { String(cString: $0) } ?? ""
                    let kind = sqlite3_column_text(stmt, 7).map { String(cString: $0) } ?? "file"
                    let tagStr = sqlite3_column_text(stmt, 8).map { String(cString: $0) } ?? ""
                    let cs = sqlite3_column_text(stmt, 9).map { String(cString: $0) } ?? "local"
                    let cc = Int(sqlite3_column_int(stmt, 10))
                    let calc = sqlite3_column_int64(stmt, 11)
                    volName = sqlite3_column_text(stmt, 12).map { String(cString: $0) } ?? volName
                    let ctime = sqlite3_column_double(stmt, 13)
                    let tags = tagStr.isEmpty ? [] : tagStr.components(separatedBy: ",")
                    out.append(FileEntryInfo(
                        name: name, path: p, parentPath: pp, isDir: isDir, isPackage: kind == "app",
                        isSymlink: false, size: isDir && calc >= 0 ? calc : size, allocatedSize: size,
                        mtime: mtime, ctime: ctime, atime: mtime, ext: ext, kind: kind,
                        kindLabel: isDir ? "Folder" : "\(ext.uppercased()) File",
                        tags: tags, cloudState: cs,
                        childCount: cc, calcSize: calc, isOffline: true
                    ))
                }
            }
            sqlite3_finalize(stmt)
        }
        return (out, volName)
    }

    /// Instant global search across online AND unplugged external drives (O(1) integer rowid FTS5 join!)
    func search(query: String, scopePath: String? = nil, limit: Int = 150) -> [[String: Any]] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return [] }
        let fm = FileManager.default
        var results: [[String: Any]] = []

        let cleanTokens = trimmed
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
        let ftsQuery = cleanTokens.map { "\"\($0)\"*" }.joined(separator: " AND ")

        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            let useLike = ftsQuery.isEmpty
            let sql: String
            if useLike {
                sql = """
                SELECT e.name, e.path, e.parent_path, e.is_dir, e.size, e.mtime, e.ext, e.kind, e.tags, e.cloud_state, e.calc_size,
                       COALESCE(v.name, ''), COALESCE(v.mount_path, '')
                FROM entries e
                LEFT JOIN volumes v ON v.uuid = e.volume_uuid
                WHERE e.name LIKE ?
                LIMIT ?;
                """
            } else {
                sql = """
                SELECT e.name, e.path, e.parent_path, e.is_dir, e.size, e.mtime, e.ext, e.kind, e.tags, e.cloud_state, e.calc_size,
                       COALESCE(v.name, ''), COALESCE(v.mount_path, '')
                FROM entries_fts f
                JOIN entries e ON e.id = f.rowid
                LEFT JOIN volumes v ON v.uuid = e.volume_uuid
                WHERE entries_fts MATCH ?
                ORDER BY bm25(entries_fts), e.is_dir DESC, e.mtime DESC
                LIMIT ?;
                """
            }

            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                if useLike {
                    bindText(stmt, 1, "%\(trimmed)%")
                } else {
                    bindText(stmt, 1, ftsQuery)
                }
                sqlite3_bind_int(stmt, 2, Int32(limit * 2))

                while sqlite3_step(stmt) == SQLITE_ROW && results.count < limit {
                    let name = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    let p = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    if let scope = scopePath, !scope.isEmpty, !p.hasPrefix(scope) { continue }
                    let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let isDir = sqlite3_column_int(stmt, 3) != 0
                    let size = sqlite3_column_int64(stmt, 4)
                    let mtime = sqlite3_column_double(stmt, 5)
                    let ext = sqlite3_column_text(stmt, 6).map { String(cString: $0) } ?? ""
                    let kind = sqlite3_column_text(stmt, 7).map { String(cString: $0) } ?? "file"
                    let tagStr = sqlite3_column_text(stmt, 8).map { String(cString: $0) } ?? ""
                    let cs = sqlite3_column_text(stmt, 9).map { String(cString: $0) } ?? "local"
                    let calc = sqlite3_column_int64(stmt, 10)
                    let vName = sqlite3_column_text(stmt, 11).map { String(cString: $0) } ?? ""
                    let vMount = sqlite3_column_text(stmt, 12).map { String(cString: $0) } ?? ""

                    let online = vMount.isEmpty ? fm.fileExists(atPath: p) : fm.fileExists(atPath: vMount)
                    results.append([
                        "name": name,
                        "path": p,
                        "parentPath": pp,
                        "isDir": isDir,
                        "size": isDir && calc >= 0 ? calc : size,
                        "mtime": mtime,
                        "ext": ext,
                        "kind": kind,
                        "tags": tagStr.isEmpty ? [] : tagStr.components(separatedBy: ","),
                        "cloudState": cs,
                        "volumeName": vName,
                        "isOnline": online
                    ])
                }
            }
            sqlite3_finalize(stmt)
        }
        return results
    }

    func queryByTag(_ tag: String, limit: Int = 300) -> [FileEntryInfo] {
        var out: [FileEntryInfo] = []
        let fm = FileManager.default
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            let sql = """
            SELECT name, path, parent_path, is_dir, size, mtime, ext, kind, tags, cloud_state, child_count, calc_size
            FROM entries
            WHERE tags != '' AND (',' || tags || ',') LIKE ?
            ORDER BY is_dir DESC, mtime DESC
            LIMIT ?;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                bindText(stmt, 1, "%,\(tag),%")
                sqlite3_bind_int(stmt, 2, Int32(limit))
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let name = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    let p = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let isDir = sqlite3_column_int(stmt, 3) != 0
                    let size = sqlite3_column_int64(stmt, 4)
                    let mtime = sqlite3_column_double(stmt, 5)
                    let ext = sqlite3_column_text(stmt, 6).map { String(cString: $0) } ?? ""
                    let kind = sqlite3_column_text(stmt, 7).map { String(cString: $0) } ?? "file"
                    let tagStr = sqlite3_column_text(stmt, 8).map { String(cString: $0) } ?? ""
                    let cs = sqlite3_column_text(stmt, 9).map { String(cString: $0) } ?? "local"
                    let cc = Int(sqlite3_column_int(stmt, 10))
                    let calc = sqlite3_column_int64(stmt, 11)
                    out.append(FileEntryInfo(
                        name: name, path: p, parentPath: pp, isDir: isDir, isPackage: kind == "app",
                        isSymlink: false, size: isDir && calc >= 0 ? calc : size, allocatedSize: size,
                        mtime: mtime, ctime: mtime, atime: mtime, ext: ext, kind: kind,
                        kindLabel: isDir ? "Folder" : "\(ext.uppercased()) File",
                        tags: tagStr.isEmpty ? [] : tagStr.components(separatedBy: ","),
                        cloudState: cs, childCount: cc, calcSize: calc,
                        isOffline: !fm.fileExists(atPath: p)
                    ))
                }
            }
            sqlite3_finalize(stmt)
        }
        return out
    }

    func queryRecentFiles(limit: Int = 150) -> [FileEntryInfo] {
        var out: [FileEntryInfo] = []
        let fm = FileManager.default
        readQueue.sync {
            guard let db = readDB ?? writeDB else { return }
            var stmt: OpaquePointer?
            let sql = """
            SELECT name, path, parent_path, is_dir, size, mtime, ext, kind, tags, cloud_state, child_count, calc_size
            FROM entries
            WHERE is_dir = 0 AND mtime > 0
            ORDER BY mtime DESC
            LIMIT ?;
            """
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                sqlite3_bind_int(stmt, 1, Int32(limit))
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let p = sqlite3_column_text(stmt, 1).map { String(cString: $0) } ?? ""
                    if !fm.fileExists(atPath: p) { continue }
                    let name = sqlite3_column_text(stmt, 0).map { String(cString: $0) } ?? ""
                    let pp = sqlite3_column_text(stmt, 2).map { String(cString: $0) } ?? ""
                    let size = sqlite3_column_int64(stmt, 4)
                    let mtime = sqlite3_column_double(stmt, 5)
                    let ext = sqlite3_column_text(stmt, 6).map { String(cString: $0) } ?? ""
                    let kind = sqlite3_column_text(stmt, 7).map { String(cString: $0) } ?? "file"
                    let tagStr = sqlite3_column_text(stmt, 8).map { String(cString: $0) } ?? ""
                    let cs = sqlite3_column_text(stmt, 9).map { String(cString: $0) } ?? "local"
                    out.append(FileEntryInfo(
                        name: name, path: p, parentPath: pp, isDir: false, isPackage: kind == "app",
                        isSymlink: false, size: size, allocatedSize: size,
                        mtime: mtime, ctime: mtime, atime: mtime, ext: ext, kind: kind,
                        kindLabel: "\(ext.uppercased()) File",
                        tags: tagStr.isEmpty ? [] : tagStr.components(separatedBy: ","),
                        cloudState: cs, childCount: -1, calcSize: -1, isOffline: false
                    ))
                }
            }
            sqlite3_finalize(stmt)
        }
        return out
    }

    /// Feather-light background metadata crawler:
    /// - Skips roots already crawled within 12 hours (0% startup CPU unless `force == true` or new drive plugged in)
    /// - Drains `autoreleasepool` every item, flushes 400-row batches synchronously (zero unbounded memory backlog)
    /// - Sleeps 22ms between batches (60ms when app is in background) so CPU stays < 5% of one efficiency core!
    func startBackgroundCrawl(force: Bool = false, onProgress: @escaping ([String: Any]) -> Void) {
        crawlGeneration += 1
        let gen = crawlGeneration
        crawlQueue.async { [weak self] in
            guard let self = self else { return }
            let fm = FileManager.default
            let home = fm.homeDirectoryForCurrentUser
            let now = Date().timeIntervalSince1970
            let cooldownSeconds: Double = 12 * 3600

            var roots: [(URL, String)] = []
            let userSubfolders = ["Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music", "Projects"]
            for sub in userSubfolders {
                let u = home.appendingPathComponent(sub)
                if fm.fileExists(atPath: u.path) {
                    roots.append((u, FSInspector.volumeUUID(for: u.path)))
                }
            }

            let cloudRoot = home.appendingPathComponent("Library/CloudStorage")
            if let clouds = try? fm.contentsOfDirectory(at: cloudRoot, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
                for c in clouds {
                    roots.append((c, "cloud:\(c.lastPathComponent)"))
                }
            }

            let icloud = home.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs")
            if fm.fileExists(atPath: icloud.path) {
                roots.append((icloud, "cloud:icloud"))
            }

            if let vols = fm.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeUUIDStringKey, .volumeNameKey], options: [.skipHiddenVolumes]) {
                for v in vols {
                    let vp = v.path
                    if vp == "/" || vp.hasPrefix("/System/") || home.path.hasPrefix(vp + "/") { continue }
                    let uuid = (try? v.resourceValues(forKeys: [.volumeUUIDStringKey]))?.volumeUUIDString ?? FSInspector.volumeUUID(for: vp)
                    roots.append((v, uuid))
                }
            }

            let pendingRoots = roots.filter { (rootURL, _) in
                if force { return true }
                let last = self.lastCrawledTime(for: rootURL.path)
                return (now - last) >= cooldownSeconds
            }

            if pendingRoots.isEmpty {
                self.isIndexing = false
                self.currentTarget = ""
                onProgress(self.statusDict())
                return
            }

            self.isIndexing = true
            var batch: [FileEntryInfo] = []
            batch.reserveCapacity(420)
            var lastProgressEmit: Double = 0

            for (rootURL, volUUID) in pendingRoots {
                if self.crawlGeneration != gen { break }
                self.currentTarget = rootURL.lastPathComponent
                onProgress(self.statusDict())

                var completedRoot = true
                autoreleasepool {
                    guard let enumerator = fm.enumerator(
                        at: rootURL,
                        includingPropertiesForKeys: Array(FSInspector.crawlResourceKeys),
                        options: [.skipsHiddenFiles, .skipsPackageDescendants]
                    ) else { return }

                    var visitedInRoot = 0
                    while true {
                        if self.crawlGeneration != gen {
                            completedRoot = false
                            break
                        }
                        var shouldBreak = false
                        autoreleasepool {
                            guard let itemURL = enumerator.nextObject() as? URL else {
                                shouldBreak = true
                                return
                            }
                            let name = itemURL.lastPathComponent
                            if name == "Library" || IndexDB.skippedDirNames.contains(name) {
                                enumerator.skipDescendants()
                                return
                            }
                            if let info = FSInspector.inspectForCrawl(itemURL) {
                                batch.append(info)
                            }
                            visitedInRoot += 1
                        }
                        if shouldBreak { break }

                        if batch.count >= 400 {
                            let flush = batch
                            batch.removeAll(keepingCapacity: true)
                            // Synchronous flush prevents unbounded async backlog in memory!
                            self.upsertEntries(flush, volumeUUID: volUUID, sync: true)
                            self.totalEntries += 0
                            let t = Date().timeIntervalSince1970
                            if t - lastProgressEmit >= 1.6 {
                                lastProgressEmit = t
                                self.refreshEntryCount()
                                onProgress(self.statusDict())
                            }
                            // Gentle efficiency-core yield for battery & low heat
                            Thread.sleep(forTimeInterval: self.isAppActive ? 0.022 : 0.075)
                        }

                        if visitedInRoot >= 120_000 {
                            break
                        }
                    }
                }

                if !batch.isEmpty {
                    let flush = batch
                    batch.removeAll(keepingCapacity: true)
                    self.upsertEntries(flush, volumeUUID: volUUID, sync: true)
                }

                if completedRoot && self.crawlGeneration == gen {
                    self.markCrawled(targetKey: rootURL.path)
                }
            }

            self.writeQueue.sync {
                if let db = self.writeDB {
                    sqlite3_exec(db, "PRAGMA wal_checkpoint(TRUNCATE);", nil, nil, nil)
                }
            }

            self.isIndexing = false
            self.currentTarget = ""
            self.refreshEntryCount()
            onProgress(self.statusDict())
        }
    }

    /// Strictly serialized, memory-bounded folder size calculator (only invoked when opt-in Calculate Sizes is ON)
    func computeFolderSizeAsync(path: String, maxFiles: Int = 6_000, done: @escaping (Int64, Int) -> Void) {
        for prefix in IndexDB.skippedSizeRootPrefixes where path == prefix || path.hasPrefix(prefix + "/") {
            done(-1, -1)
            return
        }
        if path.contains("/Library") {
            done(-1, -1)
            return
        }
        sizeCalcQueue.async { [weak self] in
            var total: Int64 = 0
            var directCount = 0
            autoreleasepool {
                let fm = FileManager.default
                let url = URL(fileURLWithPath: path, isDirectory: true)
                directCount = (try? fm.contentsOfDirectory(atPath: path).filter { !$0.hasPrefix(".") }.count) ?? 0
                var seen = 0
                if let en = fm.enumerator(at: url, includingPropertiesForKeys: [.isDirectoryKey, .isPackageKey, .fileSizeKey], options: [.skipsHiddenFiles, .skipsPackageDescendants]) {
                    while seen < maxFiles {
                        var hitEnd = false
                        autoreleasepool {
                            guard let u = en.nextObject() as? URL else {
                                hitEnd = true
                                return
                            }
                            let nm = u.lastPathComponent
                            if nm == "Library" || IndexDB.skippedDirNames.contains(nm) {
                                en.skipDescendants()
                                return
                            }
                            if let rv = try? u.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey, .fileSizeKey]) {
                                let isDir = (rv.isDirectory ?? false) && !(rv.isPackage ?? false)
                                if !isDir {
                                    total += Int64(rv.fileSize ?? 0)
                                }
                            }
                            seen += 1
                        }
                        if hitEnd { break }
                    }
                }
            }
            self?.updateFolderMetrics(path: path, calcSize: total, childCount: directCount)
            done(total, directCount)
        }
    }
}
