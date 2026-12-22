import Cocoa
import Darwin
import Foundation

// MARK: - Canopy AI Agent Core (Shared across MCP Stdio Server, CLI, and Loopback OpenAPI Bridge)

final class CanopyAgentCore {
    static let shared = CanopyAgentCore()

    struct AuditEntry: Codable {
        let id: String
        let timestamp: Double
        let source: String
        let tool: String
        let summary: String
        let ok: Bool
    }

    private let lock = NSLock()
    private var bridgeAppDelegate: AppDelegate?
    private lazy var standaloneIndexDB = IndexDB()

    var isTestBuild: Bool {
        if (Bundle.main.infoDictionary?["CanopyIsTestBuild"] as? Bool) == true { return true }
        return Bundle.main.bundlePath.contains("Canopy Test.app")
    }

    var appVersion: String {
        (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "2.8.0"
    }

    var executablePath: String {
        Bundle.main.executablePath ?? CommandLine.arguments.first ?? "/Applications/Canopy.app/Contents/MacOS/Canopy"
    }

    var supportDir: URL {
        let fm = FileManager.default
        let dir = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("Canopy", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    var configURL: URL {
        supportDir.appendingPathComponent(isTestBuild ? "agent-config-test.json" : "agent-config.json")
    }

    var bridgeEndpointURL: URL {
        supportDir.appendingPathComponent(isTestBuild ? "agent-bridge-test.json" : "agent-bridge.json")
    }

    var auditLogURL: URL {
        supportDir.appendingPathComponent(isTestBuild ? "agent-audit-test.json" : "agent-audit.json")
    }

    func attachGUI(appDelegate: AppDelegate) {
        lock.lock()
        self.bridgeAppDelegate = appDelegate
        lock.unlock()
    }

    private var activeIndexDB: IndexDB {
        lock.lock()
        let gui = bridgeAppDelegate
        lock.unlock()
        return gui?.indexDB ?? standaloneIndexDB
    }

    // MARK: - Settings & Safety Mode ("readWrite" with Trash+Undo protection vs "readOnly", plus bridge enabled toggle)

    func loadSettings() -> [String: Any] {
        lock.lock()
        defer { lock.unlock() }
        if let data = try? Data(contentsOf: configURL),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return [
                "enabled": (obj["enabled"] as? Bool) ?? true,
                "mode": (obj["mode"] as? String) ?? "readWrite",
                "cloudHydrationShield": (obj["cloudHydrationShield"] as? Bool) ?? true
            ]
        }
        return [
            "enabled": true,
            "mode": "readWrite",
            "cloudHydrationShield": true
        ]
    }

    @discardableResult
    func updateSettings(enabled: Bool? = nil, mode: String? = nil) -> [String: Any] {
        var cur = loadSettings()
        if let e = enabled { cur["enabled"] = e }
        if let m = mode, ["readOnly", "readWrite"].contains(m) { cur["mode"] = m }
        lock.lock()
        if let data = try? JSONSerialization.data(withJSONObject: cur, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: configURL, options: .atomic)
        }
        lock.unlock()
        return cur
    }

    func recordAudit(source: String, tool: String, summary: String, ok: Bool) {
        lock.lock()
        var entries: [[String: Any]] = []
        if let data = try? Data(contentsOf: auditLogURL),
           let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            entries = arr
        }
        let item: [String: Any] = [
            "id": UUID().uuidString,
            "timestamp": Date().timeIntervalSince1970,
            "source": source,
            "tool": tool,
            "summary": summary,
            "ok": ok
        ]
        entries.insert(item, at: 0)
        if entries.count > 60 { entries = Array(entries.prefix(60)) }
        if let data = try? JSONSerialization.data(withJSONObject: entries, options: []) {
            try? data.write(to: auditLogURL, options: .atomic)
        }
        let gui = bridgeAppDelegate
        lock.unlock()

        if let gui = gui {
            gui.notifyAgentActivity(item)
        }
    }

    func recentAuditEntries(limit: Int = 20) -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        guard let data = try? Data(contentsOf: auditLogURL),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return Array(arr.prefix(max(1, limit)))
    }

    func clearAuditEntries() {
        lock.lock()
        try? "[]".data(using: .utf8)?.write(to: auditLogURL, options: .atomic)
        lock.unlock()
    }

    // MARK: - Tool Catalog (15 First-Class Tools Shared by MCP, CLI & OpenAPI)

    static let writeToolNames: Set<String> = [
        "canopy_transfer_files",
        "canopy_create_folder",
        "canopy_rename_items",
        "canopy_set_tags",
        "canopy_organize_folder",
        "canopy_sync_folders",
        "canopy_trash_items",
        "canopy_undo_redo"
    ]

    static func toolDefinitions() -> [[String: Any]] {
        return [
            [
                "name": "canopy_list_drives",
                "description": "List all internal disks, external USB/Thunderbolt SSDs & HDDs, mounted cloud drives (Google Drive, iCloud, OneDrive, Dropbox), and previously indexed offline/unplugged drives with free/total capacity.",
                "annotations": ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [:] as [String: Any]
                ]
            ],
            [
                "name": "canopy_search_vault",
                "description": "Instant SQLite FTS5 search (<5ms) across online drives, cloud folders (0 B cloud download), and unplugged offline external hard drives.",
                "annotations": ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "query": ["type": "string", "description": "Filename or keyword query to search across Canopy's indexed vault."],
                        "scopePath": ["type": "string", "description": "Optional directory or volume mount path prefix to restrict search scope."],
                        "kind": ["type": "string", "description": "Optional file kind filter: folder, image, video, audio, pdf, archive, code, doc, sheet, deck."],
                        "ext": ["type": "string", "description": "Optional file extension filter without leading dot (e.g. 'mov', 'pdf', 'dmg')."],
                        "offlineOnly": ["type": "boolean", "description": "When true, returns only matches stored on currently unplugged external drives."],
                        "limit": ["type": "integer", "description": "Maximum results to return (default 60, max 250)."]
                    ],
                    "required": ["query"]
                ]
            ],
            [
                "name": "canopy_list_directory",
                "description": "List files and folders inside a disk directory OR inside a virtual archive (.zip, .tar, .tar.gz, .7z) without extracting. Zero automatic cloud hydration on online-only cloud stubs.",
                "annotations": ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "path": ["type": "string", "description": "Absolute POSIX directory path (or virtual archive path). Supports '~' expansion."],
                        "showHidden": ["type": "boolean", "description": "Include dotfiles (default false)."],
                        "calculateSizes": ["type": "boolean", "description": "Use cached recursive folder sizes where available (default true)."],
                        "limit": ["type": "integer", "description": "Optional max entries to return (default 500)."]
                    ],
                    "required": ["path"]
                ]
            ],
            [
                "name": "canopy_inspect_file",
                "description": "Inspect rich metadata for a file or folder: size, dates, Finder tags, Finder comment, media dimensions/duration/fps, cloud stub state, optional SHA-256/MD5/CRC32 hashes, and optional processes locking the file.",
                "annotations": ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "path": ["type": "string", "description": "Absolute POSIX path to inspect."],
                        "includeHashes": ["type": "boolean", "description": "Compute CRC32, MD5, and SHA-256 checksums (skipped automatically for online-only cloud stubs)."],
                        "includeLockers": ["type": "boolean", "description": "Inspect processes currently holding open file descriptors on this path or volume."]
                    ],
                    "required": ["path"]
                ]
            ],
            [
                "name": "canopy_compare_folders",
                "description": "Compare two directories and report files only in A, only in B, and modified differences, with optional deep SHA-256 byte verification.",
                "annotations": ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "pathA": ["type": "string", "description": "Left directory path."],
                        "pathB": ["type": "string", "description": "Right directory path."],
                        "deepByteCompare": ["type": "boolean", "description": "Verify matching-size files by content fingerprint (default false)."]
                    ],
                    "required": ["pathA", "pathB"]
                ]
            ],
            [
                "name": "canopy_storage_pulse",
                "description": "Generate Canopy Pulse disk & storage telemetry: volume capacities, heaviest indexed files, leftover .dmg/.pkg installers, and safe reclaimable cache summaries (0 B cloud hydration).",
                "annotations": ["readOnlyHint": true, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [:] as [String: Any]
                ]
            ],
            [
                "name": "canopy_transfer_files",
                "description": "Copy or move files and folders using Canopy's kernel-accelerated engine (instant O(1) APFS clonefile on same volume, 6-lane parallel kernel copyfile across SSDs, head-safe serial queue on rotational HDDs). Destructive transfers (mode='move' or conflictPolicy='replace'/'merge') require confirm=true, refuse system paths, and are fully recorded on Canopy's Undo stack.",
                "annotations": ["readOnlyHint": false, "destructiveHint": true, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "sources": ["type": "array", "items": ["type": "string"], "description": "List of source file or folder paths."],
                        "destDir": ["type": "string", "description": "Destination directory path."],
                        "mode": ["type": "string", "enum": ["copy", "move"], "description": "Transfer mode: 'copy' (default) or 'move'."],
                        "conflictPolicy": ["type": "string", "enum": ["keepBoth", "replace", "skip", "merge"], "description": "How to resolve existing destination names (default 'keepBoth')."],
                        "verifyChecksum": ["type": "boolean", "description": "Verify SHA-256 checksum on copied files (default false)."],
                        "confirm": ["type": "boolean", "description": "Explicit safety confirmation required (must be true) when mode='move' or conflictPolicy='replace'/'merge'."]
                    ],
                    "required": ["sources", "destDir"]
                ]
            ],
            [
                "name": "canopy_create_folder",
                "description": "Create a new directory inside parentPath (refuses system paths) and record it on Canopy's Undo stack.",
                "annotations": ["readOnlyHint": false, "destructiveHint": false, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "parentPath": ["type": "string", "description": "Existing parent directory path."],
                        "name": ["type": "string", "description": "New folder name."]
                    ],
                    "required": ["parentPath", "name"]
                ]
            ],
            [
                "name": "canopy_rename_items",
                "description": "Rename one or multiple files/folders in batch. Requires confirm=true, refuses system paths, and records the rename on Canopy's Undo stack so it can be reversed in 1 click.",
                "annotations": ["readOnlyHint": false, "destructiveHint": true, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "items": [
                            "type": "array",
                            "description": "List of {path, newName} objects.",
                            "items": [
                                "type": "object",
                                "properties": [
                                    "path": ["type": "string"],
                                    "newName": ["type": "string"]
                                ],
                                "required": ["path", "newName"]
                            ]
                        ],
                        "confirm": ["type": "boolean", "description": "Explicit safety confirmation required (must be true) to execute file/folder rename."]
                    ],
                    "required": ["items", "confirm"]
                ]
            ],
            [
                "name": "canopy_set_tags",
                "description": "Apply native macOS Finder color/keyword tags (e.g. Red, Orange, Yellow, Green, Blue, Purple, Gray, or custom labels) to files and folders.",
                "annotations": ["readOnlyHint": false, "destructiveHint": false, "idempotentHint": true],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "paths": ["type": "array", "items": ["type": "string"], "description": "Target file or folder paths."],
                        "tags": ["type": "array", "items": ["type": "string"], "description": "Finder tag names (pass empty array to clear tags)."]
                    ],
                    "required": ["paths", "tags"]
                ]
            ],
            [
                "name": "canopy_organize_folder",
                "description": "Preview (dryRun=true by default) or apply rule-based smart folder organization into clean subfolders (by media kind, by YYYY/MM date, or production shoot intake). Applying changes (dryRun=false) requires confirm=true, refuses system paths, and is Undoable via canopy_undo_redo.",
                "annotations": ["readOnlyHint": false, "destructiveHint": true, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "folderPath": ["type": "string", "description": "Target folder path to analyze or organize."],
                        "preset": ["type": "string", "enum": ["preset_kind", "preset_year_month", "preset_shoot_intake"], "description": "Organization rule preset (default 'preset_kind')."],
                        "dryRun": ["type": "boolean", "description": "When true (default), only previews planned moves without touching disk. Set false with confirm=true to execute."],
                        "confirm": ["type": "boolean", "description": "Explicit safety confirmation required (must be true) when dryRun=false."]
                    ],
                    "required": ["folderPath"]
                ]
            ],
            [
                "name": "canopy_sync_folders",
                "description": "Synchronize missing or newer files between two directories. Requires confirm=true to execute (or pass dryRun=true to preview diffs), refuses system paths, and records all synced/replaced files on Canopy's Undo stack.",
                "annotations": ["readOnlyHint": false, "destructiveHint": true, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "pathA": ["type": "string", "description": "Source/left directory path."],
                        "pathB": ["type": "string", "description": "Target/right directory path."],
                        "direction": ["type": "string", "enum": ["aToBMissing", "aToBMissingAndNewer", "bToAMissing", "twoWayNewer", "twoWayMerge"], "description": "Sync direction (default 'aToBMissing')."],
                        "verifyChecksum": ["type": "boolean", "description": "Verify SHA-256 checksums on synced files."],
                        "dryRun": ["type": "boolean", "description": "When true, previews folder differences without modifying disk."],
                        "confirm": ["type": "boolean", "description": "Explicit safety confirmation required (must be true) to execute folder synchronization."]
                    ],
                    "required": ["pathA", "pathB"]
                ]
            ],
            [
                "name": "canopy_trash_items",
                "description": "Safely recycle files or folders to the macOS Trash with full Put-Back Undo recovery (⌘Z / canopy_undo_redo). Requires confirm=true and refuses system paths. Permanent unrecoverable deletion is intentionally disabled for AI safety.",
                "annotations": ["readOnlyHint": false, "destructiveHint": true, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "paths": ["type": "array", "items": ["type": "string"], "description": "File or folder paths to move safely to macOS Trash."],
                        "confirm": ["type": "boolean", "description": "Explicit safety confirmation required (must be true) to recycle items to macOS Trash."]
                    ],
                    "required": ["paths", "confirm"]
                ]
            ],
            [
                "name": "canopy_undo_redo",
                "description": "Inspect Canopy's reversible file-operation stack or perform an instant Undo / Redo (including Putting Back trashed items, reversing batch renames, or undoing folder organization).",
                "annotations": ["readOnlyHint": false, "destructiveHint": false, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "action": ["type": "string", "enum": ["status", "undo", "redo"], "description": "Operation: 'status' (default), 'undo', or 'redo'."]
                    ]
                ]
            ],
            [
                "name": "canopy_canvas_workspace",
                "description": "Inspect or orchestrate the user's live 2D Canopy Spatial Canvas: read open folders/selections/groups, open folders onto the canvas, wrap folders into a color-coded Spatial Group (with optional Lock-in-Spot), or drop a Spatial Sticky Note.",
                "annotations": ["readOnlyHint": false, "destructiveHint": false, "idempotentHint": false],
                "inputSchema": [
                    "type": "object",
                    "properties": [
                        "action": [
                            "type": "string",
                            "enum": ["get_state", "open_folders", "group_folders", "drop_note", "apply_layout"],
                            "description": "Canvas co-pilot action (default 'get_state')."
                        ],
                        "paths": ["type": "array", "items": ["type": "string"], "description": "Folder paths to open or group on the 2D canvas."],
                        "title": ["type": "string", "description": "Group title or Sticky Note title."],
                        "body": ["type": "string", "description": "Markdown/plain body text for drop_note."],
                        "color": ["type": "string", "description": "Accent hex color (#38bdf8, #10b981, #a855f7, #f59e0b, #fb7185, #fde047)."],
                        "locked": ["type": "boolean", "description": "Lock the created Spatial Group in spot so it never drifts."],
                        "layout": ["type": "string", "enum": ["right", "down", "radial", "grid"], "description": "Auto-layout algorithm when action='apply_layout'."]
                    ]
                ]
            ]
        ]
    }

    static func expandPath(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("~") {
            return (trimmed as NSString).expandingTildeInPath
        }
        return trimmed
    }

    // MARK: - Forward to Running GUI Loopback Bridge When Available (So Live Canvas & ⌘Z Bar Update!)

    func tryForwardToRunningGUI(tool: String, args: [String: Any], source: String) -> [String: Any]? {
        lock.lock()
        let isAlreadyInsideGUI = (bridgeAppDelegate != nil)
        lock.unlock()
        if isAlreadyInsideGUI { return nil }

        guard let data = try? Data(contentsOf: bridgeEndpointURL),
              let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let port = info["port"] as? Int,
              let token = info["token"] as? String,
              let pid = info["pid"] as? Int32,
              port > 0, !token.isEmpty else {
            return nil
        }
        // Verify process is alive
        if Darwin.kill(pid, 0) != 0 { return nil }

        guard let url = URL(string: "http://127.0.0.1:\(port)/api/v1/tool") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 45.0
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let body: [String: Any] = ["tool": tool, "arguments": args, "source": source]
        guard let reqData = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        req.httpBody = reqData

        let sem = DispatchSemaphore(value: 0)
        var out: [String: Any]?
        let task = URLSession.shared.dataTask(with: req) { respData, resp, err in
            defer { sem.signal() }
            guard err == nil,
                  let http = resp as? HTTPURLResponse,
                  (200..<500).contains(http.statusCode),
                  let d = respData,
                  let parsed = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else {
                return
            }
            out = parsed
        }
        task.resume()
        _ = sem.wait(timeout: .now() + 45.0)
        return out
    }

    // MARK: - Unified Synchronous Tool Executor

    func executeTool(
        name: String,
        args: [String: Any],
        source: String = "mcp",
        allowForwardToGUI: Bool = true,
        overrideIndexDB: IndexDB? = nil
    ) -> [String: Any] {
        // Forward to running GUI process if we are in a separate CLI/MCP process so live Canvas & Undo stack stay 100% synced!
        if allowForwardToGUI, overrideIndexDB == nil, let forwarded = tryForwardToRunningGUI(tool: name, args: args, source: source) {
            return forwarded
        }

        let settings = loadSettings()
        if overrideIndexDB == nil && (settings["enabled"] as? Bool) == false {
            return ["ok": false, "error": "Canopy AI Agent Bridge is currently paused by the user in Canopy → AI Agent Hub."]
        }

        let mode = overrideIndexDB != nil ? "readWrite" : ((settings["mode"] as? String) ?? "readWrite")
        let isDryRunOrganize = (name == "canopy_organize_folder") && ((args["dryRun"] as? Bool) ?? true)
        let isDryRunSync = (name == "canopy_sync_folders") && ((args["dryRun"] as? Bool) ?? false)
        let isReadUndoStatus = (name == "canopy_undo_redo") && (((args["action"] as? String) ?? "status") == "status")
        let isReadCanvasState = (name == "canopy_canvas_workspace") && (((args["action"] as? String) ?? "get_state") == "get_state")

        if mode == "readOnly" && Self.writeToolNames.contains(name) && !isDryRunOrganize && !isDryRunSync && !isReadUndoStatus {
            recordAudit(source: source, tool: name, summary: "Blocked in Read-Only mode", ok: false)
            return [
                "ok": false,
                "error": "Canopy AI Agent Hub is set to Strict Read-Only Mode. Switch to 'Safe Read & Write (Trash + Undo Protected)' inside Canopy to allow file changes."
            ]
        }
        if mode == "readOnly" && name == "canopy_canvas_workspace" && !isReadCanvasState {
            recordAudit(source: source, tool: name, summary: "Blocked canvas mutation in Read-Only mode", ok: false)
            return ["ok": false, "error": "Canopy AI Agent Hub is in Read-Only Mode."]
        }

        let db = overrideIndexDB ?? activeIndexDB
        let confirmed = (args["confirm"] as? Bool) == true

        switch name {
        case "canopy_list_drives":
            let sidebar = FSInspector.discoverSidebar(indexDB: db)
            let locs = (sidebar["locations"] as? [[String: Any]]) ?? []
            let favs = (sidebar["favorites"] as? [[String: Any]]) ?? []
            let onlineDrives = locs.filter {
                let k = ($0["kind"] as? String) ?? ""
                let on = ($0["isOnline"] as? Bool) ?? true
                return on && ["internal", "external"].contains(k)
            }
            let offlineDrives = locs.filter {
                let k = ($0["kind"] as? String) ?? ""
                let on = ($0["isOnline"] as? Bool) ?? true
                return !on || k == "offline"
            }
            let cloudMounts = (locs + favs).filter { (($0["kind"] as? String) == "cloud") }
            return [
                "ok": true,
                "drives": onlineDrives,
                "offlineDrives": offlineDrives,
                "cloudMounts": cloudMounts,
                "favorites": favs.filter { (($0["kind"] as? String) != "cloud") },
                "indexStatus": db.statusDict()
            ]

        case "canopy_search_vault":
            let q = (args["query"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if q.isEmpty { return ["ok": false, "error": "Missing required 'query' parameter."] }
            let scope = (args["scopePath"] as? String).map { Self.expandPath($0) }
            let kindFilter = (args["kind"] as? String)?.lowercased()
            let extFilter = (args["ext"] as? String)?.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
            let offlineOnly = (args["offlineOnly"] as? Bool) ?? false
            let limit = min(250, max(1, (args["limit"] as? Int) ?? 60))

            var raw = db.search(query: q, scopePath: scope, limit: min(400, limit * 3))
            if let k = kindFilter, !k.isEmpty {
                raw = raw.filter { (($0["kind"] as? String)?.lowercased() == k) }
            }
            if let e = extFilter, !e.isEmpty {
                raw = raw.filter { (($0["ext"] as? String)?.lowercased() == e) }
            }
            if offlineOnly {
                raw = raw.filter { (($0["online"] as? Bool) == false) }
            }
            let clipped = Array(raw.prefix(limit))
            recordAudit(source: source, tool: name, summary: "Searched “\(q)” (\(clipped.count) hits)", ok: true)
            return [
                "ok": true,
                "query": q,
                "count": clipped.count,
                "results": clipped
            ]

        case "canopy_list_directory":
            let rawPath = args["path"] as? String ?? ""
            if rawPath.isEmpty { return ["ok": false, "error": "Missing required 'path' parameter."] }
            let path = Self.expandPath(rawPath)
            let showHidden = (args["showHidden"] as? Bool) ?? false
            let calcSizes = (args["calculateSizes"] as? Bool) ?? true
            let limit = min(2000, max(1, (args["limit"] as? Int) ?? 500))
            var res = FileOps.listDirectory(
                path: path,
                showHidden: showHidden,
                calculateSizes: calcSizes,
                indexDB: db,
                onAsyncFolderSizes: { _, _ in }
            )
            if let entries = res["entries"] as? [[String: Any]], entries.count > limit {
                res["totalEntryCount"] = entries.count
                res["entries"] = Array(entries.prefix(limit))
                res["truncated"] = true
            }
            res["ok"] = (res["error"] == nil)
            return res

        case "canopy_inspect_file":
            let rawPath = args["path"] as? String ?? ""
            if rawPath.isEmpty { return ["ok": false, "error": "Missing required 'path' parameter."] }
            let path = Self.expandPath(rawPath)
            var details = FileOps.getFileDetails(path)
            if details["error"] != nil {
                details["ok"] = false
                return details
            }
            let cloudState = (details["cloudState"] as? String) ?? "local"
            if (args["includeHashes"] as? Bool) == true {
                if cloudState == "online" {
                    details["hashesSkipped"] = "Skipped checksum hashing on online-only cloud stub to uphold 0 B cloud auto-download shield."
                } else {
                    let materialized = PowerArchiveEngine.materializePathsIfNeeded([path]).first ?? path
                    details["hashes"] = PowerHashEngine.computeFileHashes(jobId: UUID().uuidString, path: materialized) { _ in }
                }
            }
            if (args["includeLockers"] as? Bool) == true {
                details["lockers"] = PowerLockersEngine.inspectLockers(path: path)
            }
            details["ok"] = true
            return details

        case "canopy_compare_folders":
            let a = Self.expandPath(args["pathA"] as? String ?? "")
            let b = Self.expandPath(args["pathB"] as? String ?? "")
            if a.isEmpty || b.isEmpty { return ["ok": false, "error": "Both 'pathA' and 'pathB' are required."] }
            let deep = (args["deepByteCompare"] as? Bool) ?? false
            let report = FileOps.compareFolders(pathA: a, pathB: b, deepByteCompare: deep)
            recordAudit(source: source, tool: name, summary: "Compared \((a as NSString).lastPathComponent) ↔ \((b as NSString).lastPathComponent)", ok: true)
            return ["ok": true, "report": report]

        case "canopy_storage_pulse":
            var report = StorageAI.generateReport(indexDB: db)
            report["ok"] = true
            recordAudit(source: source, tool: name, summary: "Generated Canopy Pulse storage telemetry", ok: true)
            return report

        case "canopy_transfer_files":
            let rawSources = (args["sources"] as? [String] ?? []).map { Self.expandPath($0) }.filter { !$0.isEmpty }
            let destDir = Self.expandPath(args["destDir"] as? String ?? "")
            let txMode = ((args["mode"] as? String) == "move") ? "move" : "copy"
            let policy = (args["conflictPolicy"] as? String) ?? "keepBoth"
            let verify = (args["verifyChecksum"] as? Bool) ?? false
            if rawSources.isEmpty || destDir.isEmpty {
                return ["ok": false, "error": "Both 'sources' (non-empty array) and 'destDir' are required."]
            }
            if txMode == "move" {
                for src in rawSources {
                    if let reason = CanopyAgentSafety.validateTarget(path: src, role: .mutateExistingItem, actionLabel: "move") {
                        recordAudit(source: source, tool: name, summary: "Blocked protected path move (\(src))", ok: false)
                        return ["ok": false, "refusedProtectedPath": true, "path": src, "error": reason]
                    }
                }
            }
            if let destReason = CanopyAgentSafety.validateTarget(path: destDir, role: .writeIntoDirectory, actionLabel: txMode) {
                recordAudit(source: source, tool: name, summary: "Blocked protected destination (\(destDir))", ok: false)
                return ["ok": false, "refusedProtectedPath": true, "path": destDir, "error": destReason]
            }
            if ["replace", "merge"].contains(policy) {
                for src in rawSources {
                    let candidateDst = (destDir as NSString).appendingPathComponent((src as NSString).lastPathComponent)
                    if let targetReason = CanopyAgentSafety.validateTarget(path: candidateDst, role: .mutateExistingItem, actionLabel: "\(txMode) (\(policy))") {
                        recordAudit(source: source, tool: name, summary: "Blocked protected overwrite target (\(candidateDst))", ok: false)
                        return ["ok": false, "refusedProtectedPath": true, "path": candidateDst, "error": targetReason]
                    }
                }
            }
            let isDestructiveTransfer = (txMode == "move") || ["replace", "merge"].contains(policy)
            if isDestructiveTransfer && !confirmed {
                recordAudit(source: source, tool: name, summary: "Refused unconfirmed \(txMode) (\(policy))", ok: false)
                return [
                    "ok": false,
                    "requiresConfirm": true,
                    "error": "Destructive file transfer (mode='\(txMode)', conflictPolicy='\(policy)') requires explicit confirm=true (CLI: --confirm)."
                ]
            }
            let sem = DispatchSemaphore(value: 0)
            var out: [String: Any] = ["ok": false]
            var doneTelemetry: [String: Any] = [:]
            FileOps.transferItems(
                sources: rawSources,
                destDirPath: destDir,
                mode: txMode,
                conflictPolicy: policy,
                verifyChecksum: verify,
                indexDB: db,
                onProgress: { prog in
                    if (prog["done"] as? Bool) == true { doneTelemetry = prog }
                },
                completion: { [weak self] res in
                    switch res {
                    case .success(let items):
                        out = [
                            "ok": true,
                            "mode": txMode,
                            "count": items.count,
                            "items": items,
                            "elapsedMs": doneTelemetry["elapsedMs"] as? Double ?? 0,
                            "speedMBps": doneTelemetry["speedMBps"] as? Double ?? 0,
                            "engineLabel": doneTelemetry["engineLabel"] as? String ?? "",
                            "clonedCount": doneTelemetry["clonedCount"] as? Int ?? 0,
                            "undoStatus": PowerUndoManager.shared.statusDict()
                        ]
                        self?.refreshGUIFoldersIfLive()
                    case .failure(let err):
                        out = ["ok": false, "error": err.localizedDescription]
                    }
                    sem.signal()
                }
            )
            _ = sem.wait(timeout: .now() + 120.0)
            let ok = (out["ok"] as? Bool) == true
            recordAudit(source: source, tool: name, summary: "\(txMode.capitalized) \(rawSources.count) item(s) → \((destDir as NSString).lastPathComponent)", ok: ok)
            return out

        case "canopy_create_folder":
            let parent = Self.expandPath(args["parentPath"] as? String ?? "")
            let folderName = (args["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if parent.isEmpty || folderName.isEmpty {
                return ["ok": false, "error": "Both 'parentPath' and 'name' are required."]
            }
            if let nameErr = CanopyAgentSafety.validateNewItemName(folderName) {
                return ["ok": false, "error": nameErr]
            }
            if let reason = CanopyAgentSafety.validateTarget(path: parent, role: .writeIntoDirectory, actionLabel: "create folder in") {
                recordAudit(source: source, tool: name, summary: "Blocked protected mkdir (\(parent))", ok: false)
                return ["ok": false, "refusedProtectedPath": true, "path": parent, "error": reason]
            }
            do {
                let item = try FileOps.createFolder(parentPath: parent, name: folderName, indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Created folder “\(folderName)” in \((parent as NSString).lastPathComponent)", ok: true)
                return ["ok": true, "item": item, "undoStatus": PowerUndoManager.shared.statusDict()]
            } catch {
                recordAudit(source: source, tool: name, summary: "Failed creating “\(folderName)”: \(error.localizedDescription)", ok: false)
                return ["ok": false, "error": error.localizedDescription]
            }

        case "canopy_rename_items":
            let rawItems = args["items"] as? [[String: Any]] ?? []
            var pairs: [[String: String]] = []
            for dict in rawItems {
                guard let rawP = dict["path"] as? String, let nn = dict["newName"] as? String, !rawP.isEmpty else { continue }
                let expandedP = Self.expandPath(rawP)
                if let nameErr = CanopyAgentSafety.validateNewItemName(nn) {
                    return ["ok": false, "error": nameErr]
                }
                if let reason = CanopyAgentSafety.validateTarget(path: expandedP, role: .mutateExistingItem, actionLabel: "rename") {
                    recordAudit(source: source, tool: name, summary: "Blocked protected rename (\(expandedP))", ok: false)
                    return ["ok": false, "refusedProtectedPath": true, "path": expandedP, "error": reason]
                }
                pairs.append(["path": expandedP, "newName": nn.trimmingCharacters(in: .whitespacesAndNewlines)])
            }
            if pairs.isEmpty { return ["ok": false, "error": "Provide non-empty 'items' array of {path, newName}."] }
            if !confirmed {
                recordAudit(source: source, tool: name, summary: "Refused unconfirmed rename (\(pairs.count) item(s))", ok: false)
                return [
                    "ok": false,
                    "requiresConfirm": true,
                    "error": "Renaming \(pairs.count) item(s) requires explicit confirm=true (CLI: --confirm)."
                ]
            }
            do {
                let items = try FileOps.batchRename(pairs: pairs, indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Renamed \(items.count) item(s)", ok: true)
                return ["ok": true, "items": items, "undoStatus": PowerUndoManager.shared.statusDict()]
            } catch {
                recordAudit(source: source, tool: name, summary: "Rename failed: \(error.localizedDescription)", ok: false)
                return ["ok": false, "error": error.localizedDescription]
            }

        case "canopy_set_tags":
            let paths = (args["paths"] as? [String] ?? []).map { Self.expandPath($0) }.filter { !$0.isEmpty }
            let tags = args["tags"] as? [String] ?? []
            if paths.isEmpty { return ["ok": false, "error": "Missing required 'paths' array."] }
            for p in paths {
                if let reason = CanopyAgentSafety.validateTarget(path: p, role: .writeIntoDirectory, actionLabel: "modify tags on") {
                    recordAudit(source: source, tool: name, summary: "Blocked protected tag write (\(p))", ok: false)
                    return ["ok": false, "refusedProtectedPath": true, "path": p, "error": reason]
                }
            }
            do {
                try FileOps.setFinderTags(paths: paths, tags: tags, indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Set tags [\(tags.joined(separator: ", "))] on \(paths.count) item(s)", ok: true)
                return ["ok": true, "paths": paths, "tags": tags]
            } catch {
                return ["ok": false, "error": error.localizedDescription]
            }

        case "canopy_organize_folder":
            let folderPath = Self.expandPath(args["folderPath"] as? String ?? "")
            if folderPath.isEmpty { return ["ok": false, "error": "Missing required 'folderPath'."] }
            if let reason = CanopyAgentSafety.validateTarget(path: folderPath, role: .organizeOrSyncDirectory, actionLabel: "organize") {
                recordAudit(source: source, tool: name, summary: "Blocked protected organize (\(folderPath))", ok: false)
                return ["ok": false, "refusedProtectedPath": true, "path": folderPath, "error": reason]
            }
            let preset = (args["preset"] as? String) ?? "preset_kind"
            let dryRun = (args["dryRun"] as? Bool) ?? true
            if dryRun {
                var prev = PowerOrganizer.preview(folderPath: folderPath, adHocPreset: preset)
                prev["dryRun"] = true
                recordAudit(source: source, tool: name, summary: "Dry-run organize preview on \((folderPath as NSString).lastPathComponent)", ok: true)
                return prev
            } else {
                if !confirmed {
                    recordAudit(source: source, tool: name, summary: "Refused unconfirmed organize on \((folderPath as NSString).lastPathComponent)", ok: false)
                    return [
                        "ok": false,
                        "requiresConfirm": true,
                        "error": "Applying folder organization (dryRun=false) requires explicit confirm=true (CLI: --apply --confirm)."
                    ]
                }
                var res = PowerOrganizer.apply(folderPath: folderPath, adHocPreset: preset, indexDB: db)
                res["dryRun"] = false
                refreshGUIFoldersIfLive()
                let ok = (res["ok"] as? Bool) ?? (res["error"] == nil)
                recordAudit(source: source, tool: name, summary: "Organized \((folderPath as NSString).lastPathComponent) (\(preset))", ok: ok)
                return res
            }

        case "canopy_sync_folders":
            let a = Self.expandPath(args["pathA"] as? String ?? "")
            let b = Self.expandPath(args["pathB"] as? String ?? "")
            if a.isEmpty || b.isEmpty { return ["ok": false, "error": "Both 'pathA' and 'pathB' are required."] }
            let dir = (args["direction"] as? String) ?? "aToBMissing"
            let verify = (args["verifyChecksum"] as? Bool) ?? false
            let dryRun = (args["dryRun"] as? Bool) ?? false
            if let reasonA = CanopyAgentSafety.validateTarget(path: a, role: .organizeOrSyncDirectory, actionLabel: "sync") {
                recordAudit(source: source, tool: name, summary: "Blocked protected sync pathA (\(a))", ok: false)
                return ["ok": false, "refusedProtectedPath": true, "path": a, "error": reasonA]
            }
            if let reasonB = CanopyAgentSafety.validateTarget(path: b, role: .organizeOrSyncDirectory, actionLabel: "sync") {
                recordAudit(source: source, tool: name, summary: "Blocked protected sync pathB (\(b))", ok: false)
                return ["ok": false, "refusedProtectedPath": true, "path": b, "error": reasonB]
            }
            if dryRun {
                let preview = FileOps.compareFolders(pathA: a, pathB: b, deepByteCompare: false)
                recordAudit(source: source, tool: name, summary: "Dry-run sync preview \((a as NSString).lastPathComponent) ↔ \((b as NSString).lastPathComponent)", ok: true)
                return ["ok": true, "dryRun": true, "direction": dir, "preview": preview]
            }
            if !confirmed {
                recordAudit(source: source, tool: name, summary: "Refused unconfirmed sync \((a as NSString).lastPathComponent) → \((b as NSString).lastPathComponent)", ok: false)
                return [
                    "ok": false,
                    "requiresConfirm": true,
                    "error": "Synchronizing folders requires explicit confirm=true (CLI: --confirm), or pass dryRun=true to preview differences."
                ]
            }
            do {
                let res = try PowerSyncAndBench.syncFolderDiffs(pathA: a, pathB: b, direction: dir, verifyChecksum: verify, indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Synced \((a as NSString).lastPathComponent) → \((b as NSString).lastPathComponent) (\(dir))", ok: true)
                return res
            } catch {
                recordAudit(source: source, tool: name, summary: "Sync failed: \(error.localizedDescription)", ok: false)
                return ["ok": false, "error": error.localizedDescription]
            }

        case "canopy_trash_items":
            let paths = (args["paths"] as? [String] ?? []).map { Self.expandPath($0) }.filter { !$0.isEmpty }
            if paths.isEmpty { return ["ok": false, "error": "Missing required 'paths' array."] }
            for p in paths {
                if let reason = CanopyAgentSafety.validateTarget(path: p, role: .mutateExistingItem, actionLabel: "move to Trash") {
                    recordAudit(source: source, tool: name, summary: "Blocked protected trash (\(p))", ok: false)
                    return ["ok": false, "refusedProtectedPath": true, "path": p, "error": reason]
                }
            }
            if !confirmed {
                recordAudit(source: source, tool: name, summary: "Refused unconfirmed trash (\(paths.count) item(s))", ok: false)
                return [
                    "ok": false,
                    "requiresConfirm": true,
                    "error": "Moving \(paths.count) item(s) to macOS Trash requires explicit confirm=true (CLI: --confirm)."
                ]
            }
            do {
                let trashed = try FileOps.trashItems(paths: paths, indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Moved \(trashed.count) item(s) safely to Trash (Undoable)", ok: true)
                return [
                    "ok": true,
                    "trashedCount": trashed.count,
                    "trashed": trashed,
                    "safetyNote": "Items were moved safely to macOS Trash and recorded on Canopy's Undo stack (recoverable via canopy_undo_redo or ⌘Z).",
                    "undoStatus": PowerUndoManager.shared.statusDict()
                ]
            } catch {
                recordAudit(source: source, tool: name, summary: "Trash failed: \(error.localizedDescription)", ok: false)
                return ["ok": false, "error": error.localizedDescription]
            }

        case "canopy_undo_redo":
            let act = (args["action"] as? String) ?? "status"
            if act == "undo" {
                let res = PowerUndoManager.shared.performUndo(indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Executed Undo", ok: (res["ok"] as? Bool) == true)
                return res
            } else if act == "redo" {
                let res = PowerUndoManager.shared.performRedo(indexDB: db)
                refreshGUIFoldersIfLive()
                recordAudit(source: source, tool: name, summary: "Executed Redo", ok: (res["ok"] as? Bool) == true)
                return res
            } else {
                return ["ok": true, "status": PowerUndoManager.shared.statusDict()]
            }

        case "canopy_canvas_workspace":
            return executeCanvasWorkspaceTool(args: args, source: source)

        default:
            return ["ok": false, "error": "Unknown Canopy tool: \(name)"]
        }
    }

    private func refreshGUIFoldersIfLive() {
        lock.lock()
        let gui = bridgeAppDelegate
        lock.unlock()
        gui?.triggerImmediateAgentRefresh()
    }

    private func executeCanvasWorkspaceTool(args: [String: Any], source: String) -> [String: Any] {
        let action = (args["action"] as? String) ?? "get_state"
        var normalized = args
        if let paths = args["paths"] as? [String] {
            normalized["paths"] = paths.map { Self.expandPath($0) }
        }

        lock.lock()
        let gui = bridgeAppDelegate
        lock.unlock()

        if let gui = gui {
            let res = gui.performAgentCanvasCommandSync(normalized)
            if action != "get_state" {
                recordAudit(source: source, tool: "canopy_canvas_workspace", summary: "Canvas \(action)", ok: (res["ok"] as? Bool) == true)
            }
            return res
        }

        // Offline fallback when Canopy GUI window is not open: read saved workspace JSON cleanly
        let wsFile = supportDir.appendingPathComponent(isTestBuild ? "workspaces-test.json" : "workspaces.json")
        if action == "get_state",
           let data = try? Data(contentsOf: wsFile),
           let saved = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return [
                "ok": true,
                "guiRunning": false,
                "note": "Canopy GUI window is currently closed; returning persisted workspace state from disk.",
                "savedWorkspace": saved
            ]
        }
        return [
            "ok": false,
            "guiRunning": false,
            "error": "Canopy GUI window is not currently open. Launch Canopy first to stage live 2D canvas cards, groups, or sticky notes (all disk & search tools work even while Canopy is closed)."
        ]
    }

    // MARK: - OpenAPI 3.1.0 Specification Generator (For ChatGPT Actions & Local HTTP Clients)

    func openAPISpec(port: Int) -> [String: Any] {
        let tools = Self.toolDefinitions()
        let toolNames = tools.compactMap { $0["name"] as? String }
        return [
            "openapi": "3.1.0",
            "info": [
                "title": "Canopy Spatial Disk & Vault AI Agent API",
                "version": appVersion,
                "description": "Local loopback-only (127.0.0.1) AI Agent bridge for Canopy by NeoMyth.ai. Exposes offline drive vault search, 0 B cloud-safe directory inspection, 10x kernel-accelerated Undo-protected file operations, and live 2D Spatial Canvas staging."
            ],
            "servers": [
                ["url": "http://127.0.0.1:\(port)", "description": "Local Mac Loopback Bridge (127.0.0.1 only)"]
            ],
            "components": [
                "securitySchemes": [
                    "BearerAuth": [
                        "type": "http",
                        "scheme": "bearer",
                        "description": "Local secret token stored in ~/Library/Application Support/Canopy/agent-bridge.json (0600 permissions)."
                    ]
                ]
            ],
            "security": [["BearerAuth": [] as [String]]],
            "paths": [
                "/api/v1/status": [
                    "get": [
                        "operationId": "getCanopyAgentStatus",
                        "summary": "Check Canopy AI bridge status, safety mode, and available tools.",
                        "responses": ["200": ["description": "Bridge status JSON"]]
                    ]
                ],
                "/api/v1/tool": [
                    "post": [
                        "operationId": "invokeCanopyTool",
                        "summary": "Execute any Canopy disk, search, Pulse, Undo, or 2D Spatial Canvas tool.",
                        "requestBody": [
                            "required": true,
                            "content": [
                                "application/json": [
                                    "schema": [
                                        "type": "object",
                                        "required": ["tool"],
                                        "properties": [
                                            "tool": ["type": "string", "enum": toolNames],
                                            "arguments": ["type": "object", "description": "Tool-specific arguments matching Canopy MCP tool schemas."]
                                        ]
                                    ]
                                ]
                            ]
                        ],
                        "responses": ["200": ["description": "Structured tool execution result"]]
                    ]
                ]
            ],
            "x-canopy-tools": tools
        ]
    }
}

// MARK: - Loopback-Only (127.0.0.1) POSIX HTTP & OpenAPI Bridge Inside Running GUI App

final class CanopyAgentHTTPServer {
    static let shared = CanopyAgentHTTPServer()

    private var listenFD: Int32 = -1
    private(set) var port: Int = 0
    private(set) var token: String = ""
    private let acceptQueue = DispatchQueue(label: "app.canopy.agent.http.accept", qos: .utility)
    private let clientQueue = DispatchQueue(label: "app.canopy.agent.http.clients", qos: .userInitiated, attributes: .concurrent)

    func start(appDelegate: AppDelegate) {
        CanopyAgentCore.shared.attachGUI(appDelegate: appDelegate)
        guard listenFD < 0 else { return }

        // Reuse existing token across restarts so user OpenAPI configs don't break on relaunch
        if let existingData = try? Data(contentsOf: CanopyAgentCore.shared.bridgeEndpointURL),
           let existing = try? JSONSerialization.jsonObject(with: existingData) as? [String: Any],
           let savedTok = existing["token"] as? String, savedTok.count >= 24 {
            self.token = savedTok
        } else {
            self.token = UUID().uuidString.replacingOccurrences(of: "-", with: "") + UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(16)
        }

        let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return }
        var yes: Int32 = 1
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))

        let preferredPort: UInt16 = CanopyAgentCore.shared.isTestBuild ? 47832 : 47831
        var boundPort: UInt16 = 0

        for candidate in [preferredPort, UInt16(0)] {
            var addr = sockaddr_in()
            addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
            addr.sin_family = sa_family_t(AF_INET)
            addr.sin_port = candidate.bigEndian
            addr.sin_addr = in_addr(s_addr: UInt32(INADDR_LOOPBACK).bigEndian) // STRICT 127.0.0.1 LOOPBACK ONLY
            let bindRes = withUnsafePointer(to: &addr) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                    Darwin.bind(fd, sa, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
            if bindRes == 0 {
                var actual = sockaddr_in()
                var len = socklen_t(MemoryLayout<sockaddr_in>.size)
                _ = withUnsafeMutablePointer(to: &actual) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                        Darwin.getsockname(fd, sa, &len)
                    }
                }
                boundPort = UInt16(bigEndian: actual.sin_port)
                break
            }
        }

        guard boundPort > 0, Darwin.listen(fd, 32) == 0 else {
            Darwin.close(fd)
            return
        }

        self.listenFD = fd
        self.port = Int(boundPort)
        writeEndpointDiscoveryFile()

        acceptQueue.async { [weak self] in
            guard let self = self else { return }
            while self.listenFD >= 0 {
                var clientAddr = sockaddr_in()
                var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
                let clientFD = withUnsafeMutablePointer(to: &clientAddr) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                        Darwin.accept(self.listenFD, sa, &addrLen)
                    }
                }
                if clientFD < 0 { continue }
                self.clientQueue.async {
                    self.handleClient(fd: clientFD)
                }
            }
        }
    }

    private func writeEndpointDiscoveryFile() {
        let info: [String: Any] = [
            "host": "127.0.0.1",
            "port": port,
            "token": token,
            "pid": ProcessInfo.processInfo.processIdentifier,
            "version": CanopyAgentCore.shared.appVersion,
            "isTestBuild": CanopyAgentCore.shared.isTestBuild,
            "executablePath": CanopyAgentCore.shared.executablePath,
            "openapiURL": "http://127.0.0.1:\(port)/openapi.json"
        ]
        let url = CanopyAgentCore.shared.bridgeEndpointURL
        if let data = try? JSONSerialization.data(withJSONObject: info, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: url, options: .atomic)
            Darwin.chmod(url.path, 0o600)
        }
    }

    private func handleClient(fd: Int32) {
        defer { Darwin.close(fd) }
        var yes: Int32 = 1
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
        var tv = timeval(tv_sec: 15, tv_usec: 0)
        _ = Darwin.setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))

        var buffer = Data()
        var chunk = [UInt8](repeating: 0, count: 16384)
        var headerEndIndex: Int?
        var expectedContentLength = 0

        while buffer.count < 4 * 1024 * 1024 {
            let n = Darwin.read(fd, &chunk, chunk.count)
            if n <= 0 { break }
            buffer.append(chunk, count: n)
            if headerEndIndex == nil, let range = buffer.range(of: Data("\r\n\r\n".utf8)) {
                headerEndIndex = range.upperBound
                if let hdrStr = String(data: buffer.subdata(in: 0..<range.lowerBound), encoding: .utf8) {
                    for line in hdrStr.components(separatedBy: "\r\n") {
                        if line.lowercased().hasPrefix("content-length:") {
                            let val = line.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)
                            expectedContentLength = Int(val) ?? 0
                        }
                    }
                }
            }
            if let hEnd = headerEndIndex, buffer.count - hEnd >= expectedContentLength {
                break
            }
        }

        guard let hEnd = headerEndIndex,
              let headerText = String(data: buffer.subdata(in: 0..<(hEnd - 4)), encoding: .utf8) else {
            return
        }
        let bodyData = buffer.subdata(in: hEnd..<min(buffer.count, hEnd + expectedContentLength))
        let lines = headerText.components(separatedBy: "\r\n")
        guard let reqLine = lines.first else { return }
        let parts = reqLine.split(separator: " ")
        guard parts.count >= 2 else { return }
        let method = String(parts[0]).uppercased()
        let rawTarget = String(parts[1])
        let pathOnly = rawTarget.split(separator: "?").first.map(String.init) ?? rawTarget

        if method == "OPTIONS" {
            sendJSON(fd: fd, status: 200, statusText: "OK", obj: ["ok": true])
            return
        }

        if method == "GET" && pathOnly == "/openapi.json" {
            sendJSON(fd: fd, status: 200, statusText: "OK", obj: CanopyAgentCore.shared.openAPISpec(port: port))
            return
        }

        // All /api/v1/* endpoints enforce Bearer token auth
        var authHeader = ""
        for line in lines.dropFirst() {
            if line.lowercased().hasPrefix("authorization:") {
                authHeader = line.dropFirst("authorization:".count).trimmingCharacters(in: .whitespaces)
                break
            }
        }
        if authHeader != "Bearer \(token)" {
            sendJSON(fd: fd, status: 401, statusText: "Unauthorized", obj: ["ok": false, "error": "Missing or invalid local Bearer token. Copy your token from Canopy → AI Agent Hub."])
            return
        }

        if method == "GET" && pathOnly == "/api/v1/status" {
            let st: [String: Any] = [
                "ok": true,
                "version": CanopyAgentCore.shared.appVersion,
                "isTestBuild": CanopyAgentCore.shared.isTestBuild,
                "settings": CanopyAgentCore.shared.loadSettings(),
                "toolCount": CanopyAgentCore.toolDefinitions().count
            ]
            sendJSON(fd: fd, status: 200, statusText: "OK", obj: st)
            return
        }

        if method == "POST" && pathOnly == "/api/v1/tool" {
            guard let payload = (try? JSONSerialization.jsonObject(with: bodyData)) as? [String: Any],
                  let toolName = payload["tool"] as? String else {
                sendJSON(fd: fd, status: 400, statusText: "Bad Request", obj: ["ok": false, "error": "Expected JSON {\"tool\": \"...\", \"arguments\": {...}}"])
                return
            }
            let args = (payload["arguments"] as? [String: Any]) ?? [:]
            let src = (payload["source"] as? String) ?? "http"
            let res = CanopyAgentCore.shared.executeTool(name: toolName, args: args, source: src)
            sendJSON(fd: fd, status: 200, statusText: "OK", obj: res)
            return
        }

        sendJSON(fd: fd, status: 404, statusText: "Not Found", obj: ["ok": false, "error": "Unknown endpoint \(pathOnly)"])
    }

    private func sendJSON(fd: Int32, status: Int, statusText: String, obj: Any) {
        let body = (try? JSONSerialization.data(withJSONObject: obj, options: [])) ?? Data("{}".utf8)
        let header = [
            "HTTP/1.1 \(status) \(statusText)",
            "Content-Type: application/json; charset=utf-8",
            "Content-Length: \(body.count)",
            "Access-Control-Allow-Origin: *",
            "Access-Control-Allow-Headers: Authorization, Content-Type",
            "Access-Control-Allow-Methods: GET, POST, OPTIONS",
            "Connection: close",
            "",
            ""
        ].joined(separator: "\r\n")
        var out = Data(header.utf8)
        out.append(body)
        out.withUnsafeBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return }
            var sent = 0
            while sent < out.count {
                let w = Darwin.write(fd, base.advanced(by: sent), out.count - sent)
                if w <= 0 { break }
                sent += w
            }
        }
    }
}

// MARK: - Native MCP (Model Context Protocol) Stdio JSON-RPC 2.0 Server (`Canopy --mcp`)

enum CanopyMCPServer {
    static func runStdio() -> Never {
        var useContentLengthFraming = false

        while let frame = readNextFrame(detectedContentLength: &useContentLengthFraming) {
            guard let req = (try? JSONSerialization.jsonObject(with: frame)) as? [String: Any] else {
                continue
            }
            let method = (req["method"] as? String) ?? ""
            let hasId = req.keys.contains("id") && !(req["id"] is NSNull)
            let reqId = req["id"]
            let params = (req["params"] as? [String: Any]) ?? [:]

            if !hasId {
                // JSON-RPC notifications (e.g. notifications/initialized, notifications/cancelled) expect zero response
                continue
            }

            var response: [String: Any] = ["jsonrpc": "2.0", "id": reqId ?? NSNull()]

            switch method {
            case "initialize":
                let clientProto = (params["protocolVersion"] as? String) ?? "2024-11-05"
                let negotiatedProto = ["2024-11-05", "2025-03-26", "2025-06-18"].contains(clientProto) ? clientProto : "2024-11-05"
                response["result"] = [
                    "protocolVersion": negotiatedProto,
                    "capabilities": [
                        "tools": ["listChanged": false],
                        "resources": ["listChanged": false]
                    ],
                    "serverInfo": [
                        "name": CanopyAgentCore.shared.isTestBuild ? "canopy-test" : "canopy",
                        "version": CanopyAgentCore.shared.appVersion
                    ],
                    "instructions": "Canopy gives you spatial & indexed disk superpowers on macOS: search online + unplugged external drives in <5ms (canopy_search_vault), browse inside archives without extracting (canopy_list_directory), inspect cloud mounts with 0 B auto-download, run 10x APFS clonefile/parallel file transfers & smart organization with full Undo recovery (canopy_transfer_files, canopy_organize_folder, canopy_trash_items, canopy_undo_redo), and stage folders/groups/notes live on the user's 2D Spatial Canvas (canopy_canvas_workspace)."
                ]

            case "ping":
                response["result"] = [:] as [String: Any]

            case "tools/list":
                response["result"] = ["tools": CanopyAgentCore.toolDefinitions()]

            case "tools/call":
                let toolName = (params["name"] as? String) ?? ""
                let toolArgs = (params["arguments"] as? [String: Any]) ?? [:]
                let res = CanopyAgentCore.shared.executeTool(name: toolName, args: toolArgs, source: "mcp")
                let isErr = ((res["ok"] as? Bool) == false) || (res["error"] != nil && (res["ok"] as? Bool) != true)
                let prettyData = (try? JSONSerialization.data(withJSONObject: res, options: [.prettyPrinted, .sortedKeys])) ?? Data("{}".utf8)
                let prettyText = String(data: prettyData, encoding: .utf8) ?? "{}"
                response["result"] = [
                    "content": [
                        ["type": "text", "text": prettyText]
                    ],
                    "isError": isErr
                ]

            case "resources/list":
                response["result"] = [
                    "resources": [
                        [
                            "uri": "canopy://drives",
                            "name": "Canopy Mounted, Cloud & Offline Drives",
                            "description": "Live inventory of internal, external SSD/HDD, cloud mounts, and unplugged offline drives.",
                            "mimeType": "application/json"
                        ],
                        [
                            "uri": "canopy://canvas/state",
                            "name": "Canopy Live 2D Spatial Canvas State",
                            "description": "Currently open workspace, folder cards, spatial groups, and sticky notes.",
                            "mimeType": "application/json"
                        ],
                        [
                            "uri": "canopy://agent/audit",
                            "name": "Canopy AI Agent Activity & Undo Log",
                            "description": "Recent AI agent actions and Undo/Redo availability.",
                            "mimeType": "application/json"
                        ]
                    ]
                ]

            case "resources/read":
                let uri = (params["uri"] as? String) ?? ""
                let payload: [String: Any]
                if uri == "canopy://drives" {
                    payload = CanopyAgentCore.shared.executeTool(name: "canopy_list_drives", args: [:], source: "mcp-resource")
                } else if uri == "canopy://canvas/state" {
                    payload = CanopyAgentCore.shared.executeTool(name: "canopy_canvas_workspace", args: ["action": "get_state"], source: "mcp-resource")
                } else {
                    payload = [
                        "ok": true,
                        "settings": CanopyAgentCore.shared.loadSettings(),
                        "undo": PowerUndoManager.shared.statusDict(),
                        "recentAudit": CanopyAgentCore.shared.recentAuditEntries(limit: 25)
                    ]
                }
                let data = (try? JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])) ?? Data("{}".utf8)
                let txt = String(data: data, encoding: .utf8) ?? "{}"
                response["result"] = [
                    "contents": [
                        ["uri": uri, "mimeType": "application/json", "text": txt]
                    ]
                ]

            default:
                response["error"] = [
                    "code": -32601,
                    "message": "Method not found: \(method)"
                ]
            }

            writeFrame(response, useContentLength: useContentLengthFraming)
        }
        Darwin.exit(0)
    }

    private static func readLineBytesFromStdin() -> Data? {
        var line = Data()
        while true {
            let c = Darwin.getchar()
            if c == Darwin.EOF {
                return line.isEmpty ? nil : line
            }
            line.append(UInt8(c & 0xFF))
            if c == 0x0A { // '\n'
                return line
            }
        }
    }

    private static func readNextFrame(detectedContentLength: inout Bool) -> Data? {
        while let lineData = readLineBytesFromStdin() {
            guard let lineStr = String(data: lineData, encoding: .utf8) else { continue }
            let trimmed = lineStr.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }

            if trimmed.lowercased().hasPrefix("content-length:") {
                detectedContentLength = true
                let valStr = trimmed.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)
                let len = Int(valStr) ?? 0
                // Consume remaining header lines until empty line
                while let hdrLine = readLineBytesFromStdin() {
                    let hTrim = (String(data: hdrLine, encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    if hTrim.isEmpty { break }
                }
                guard len > 0 && len <= 16 * 1024 * 1024 else { continue }
                var body = Data(capacity: len)
                while body.count < len {
                    let c = Darwin.getchar()
                    if c == Darwin.EOF { break }
                    body.append(UInt8(c & 0xFF))
                }
                return body
            } else if trimmed.hasPrefix("{") {
                return Data(trimmed.utf8)
            }
        }
        return nil
    }

    private static func writeFrame(_ obj: [String: Any], useContentLength: Bool) {
        guard let json = try? JSONSerialization.data(withJSONObject: obj, options: []) else { return }
        if useContentLength {
            let hdr = "Content-Length: \(json.count)\r\n\r\n"
            FileHandle.standardOutput.write(Data(hdr.utf8))
            FileHandle.standardOutput.write(json)
        } else {
            FileHandle.standardOutput.write(json)
            FileHandle.standardOutput.write(Data("\n".utf8))
        }
        Darwin.fflush(Darwin.stdout)
    }
}

// MARK: - Canopy Command-Line Interface (`canopy ...` / `Canopy --cli ...`)

enum CanopyCLI {
    static let knownSubcommands: Set<String> = [
        "--cli", "--mcp", "mcp", "--help", "-h", "help", "--version", "-v", "version",
        "status", "drives", "search", "ls", "inspect", "compare", "pulse",
        "copy", "move", "mkdir", "rename", "tag", "organize", "sync",
        "trash", "undo", "redo", "canvas", "openapi", "test-safety", "--test-safety"
    ]

    static func shouldInterceptProcessArgs(_ argv: [String]) -> Bool {
        guard argv.count >= 2 else { return false }
        let first = argv[1]
        if first == "--selftest" || first.hasPrefix("-psn_") || first.hasPrefix("-NSDocument") {
            return false
        }
        return knownSubcommands.contains(first)
    }

    static func runAndExit(_ rawArgv: [String]) -> Never {
        var args = Array(rawArgv.dropFirst())
        if args.first == "--cli" { args.removeFirst() }
        if args.first == "--mcp" || args.first == "mcp" {
            CanopyMCPServer.runStdio()
        }

        let cmd = args.first ?? "help"
        let rest = Array(args.dropFirst())
        let forceJSON = rest.contains("--json") || cmd == "openapi"
        let cleanPositional = rest.filter { !$0.hasPrefix("--") }

        func flagValue(_ flag: String) -> String? {
            guard let idx = rest.firstIndex(of: flag), idx + 1 < rest.count else { return nil }
            return rest[idx + 1]
        }
        // Remove flag value tokens from positional arguments
        let valuedFlags: Set<String> = ["--scope", "--kind", "--ext", "--limit", "--policy", "--preset", "--direction", "--color", "--layout"]
        var pos: [String] = []
        var skipNext = false
        for tok in rest {
            if skipNext { skipNext = false; continue }
            if valuedFlags.contains(tok) { skipNext = true; continue }
            if tok.hasPrefix("--") { continue }
            pos.append(tok)
        }
        _ = cleanPositional

        switch cmd {
        case "help", "--help", "-h":
            printHelp()
            Darwin.exit(0)

        case "version", "--version", "-v":
            let out: [String: Any] = [
                "ok": true,
                "name": CanopyAgentCore.shared.isTestBuild ? "Canopy Test" : "Canopy",
                "version": CanopyAgentCore.shared.appVersion,
                "executable": CanopyAgentCore.shared.executablePath
            ]
            emit(out, asJSON: forceJSON) { "Canopy \(CanopyAgentCore.shared.appVersion) (\(CanopyAgentCore.shared.executablePath))" }
            Darwin.exit(0)

        case "openapi":
            let port = CanopyAgentCore.shared.isTestBuild ? 47832 : 47831
            emit(CanopyAgentCore.shared.openAPISpec(port: port), asJSON: true) { "" }
            Darwin.exit(0)

        case "status":
            let res: [String: Any] = [
                "ok": true,
                "version": CanopyAgentCore.shared.appVersion,
                "settings": CanopyAgentCore.shared.loadSettings(),
                "undo": PowerUndoManager.shared.statusDict(),
                "recentAudit": CanopyAgentCore.shared.recentAuditEntries(limit: 10)
            ]
            emit(res, asJSON: true) { "" }
            Darwin.exit(0)

        case "drives":
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_list_drives", args: [:], source: "cli")
            emit(res, asJSON: forceJSON) {
                let online = (res["drives"] as? [[String: Any]] ?? []).map { "  ● \($0["name"] ?? "Drive") — \($0["path"] ?? "")" }
                let offline = (res["offlineDrives"] as? [[String: Any]] ?? []).map { "  ◌ [OFFLINE VAULT] \($0["name"] ?? "Drive")" }
                return (["Canopy Drives & Vaults:"] + online + offline).joined(separator: "\n")
            }
            Darwin.exit(0)

        case "search":
            let q = pos.joined(separator: " ")
            var tArgs: [String: Any] = ["query": q]
            if let sc = flagValue("--scope") { tArgs["scopePath"] = sc }
            if let k = flagValue("--kind") { tArgs["kind"] = k }
            if let e = flagValue("--ext") { tArgs["ext"] = e }
            if let lim = flagValue("--limit"), let n = Int(lim) { tArgs["limit"] = n }
            if rest.contains("--offline-only") { tArgs["offlineOnly"] = true }
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_search_vault", args: tArgs, source: "cli")
            emit(res, asJSON: forceJSON) {
                let hits = res["results"] as? [[String: Any]] ?? []
                let lines = hits.map { h in
                    let badge = ((h["online"] as? Bool) == false) ? "[OFFLINE:\(h["volumeName"] ?? "Vault")] " : ""
                    return "  \(badge)\(h["path"] ?? h["name"] ?? "")"
                }
                return (["Found \(hits.count) match(es) for “\(q)”:"] + lines).joined(separator: "\n")
            }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "ls":
            let path = pos.first ?? "."
            var tArgs: [String: Any] = [
                "path": path == "." ? FileManager.default.currentDirectoryPath : path,
                "showHidden": rest.contains("--hidden"),
                "calculateSizes": !rest.contains("--no-sizes")
            ]
            if let lim = flagValue("--limit"), let n = Int(lim) { tArgs["limit"] = n }
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_list_directory", args: tArgs, source: "cli")
            emit(res, asJSON: forceJSON) {
                if let err = res["error"] as? String { return "Error: \(err)" }
                let entries = res["entries"] as? [[String: Any]] ?? []
                return entries.map { e in
                    let isDir = ((e["isDir"] as? Bool) == true) ? "/" : ""
                    let sz = (e["size"] as? Int64) ?? 0
                    return String(format: "%10lld  %@%@", sz, (e["name"] as? String ?? ""), isDir)
                }.joined(separator: "\n")
            }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "inspect":
            let path = pos.first ?? ""
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_inspect_file",
                args: ["path": path, "includeHashes": rest.contains("--hash"), "includeLockers": rest.contains("--lockers")],
                source: "cli"
            )
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "compare":
            guard pos.count >= 2 else {
                emit(["ok": false, "error": "Usage: canopy compare <pathA> <pathB> [--deep] [--json]"], asJSON: forceJSON) { "Usage: canopy compare <pathA> <pathB>" }
                Darwin.exit(1)
            }
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_compare_folders",
                args: ["pathA": pos[0], "pathB": pos[1], "deepByteCompare": rest.contains("--deep")],
                source: "cli"
            )
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "pulse":
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_storage_pulse", args: [:], source: "cli")
            emit(res, asJSON: true) { "" }
            Darwin.exit(0)

        case "copy", "move":
            guard pos.count >= 2 else {
                emit(["ok": false, "error": "Usage: canopy \(cmd) <source...> <destDir> [--policy keepBoth|replace|skip|merge] [--verify] [--confirm] [--json]"], asJSON: forceJSON) { "Usage: canopy \(cmd) <source...> <destDir> [--confirm]" }
                Darwin.exit(1)
            }
            let sources = Array(pos.dropLast())
            let dest = pos.last!
            let hasConfirm = rest.contains("--confirm") || rest.contains("--yes")
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_transfer_files",
                args: [
                    "sources": sources,
                    "destDir": dest,
                    "mode": cmd,
                    "conflictPolicy": flagValue("--policy") ?? "keepBoth",
                    "verifyChecksum": rest.contains("--verify"),
                    "confirm": hasConfirm
                ],
                source: "cli"
            )
            emit(res, asJSON: forceJSON) {
                if let err = res["error"] as? String { return "Error: \(err)" }
                return "✓ \(cmd.capitalized) completed (\(res["count"] ?? 0) item(s), \(res["engineLabel"] ?? "Kernel I/O"))"
            }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "mkdir":
            guard pos.count >= 2 else {
                emit(["ok": false, "error": "Usage: canopy mkdir <parentPath> <name> [--json]"], asJSON: forceJSON) { "Usage: canopy mkdir <parentPath> <name>" }
                Darwin.exit(1)
            }
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_create_folder", args: ["parentPath": pos[0], "name": pos[1]], source: "cli")
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "rename":
            guard pos.count >= 2 else {
                emit(["ok": false, "error": "Usage: canopy rename <path> <newName> --confirm [--json]"], asJSON: forceJSON) { "Usage: canopy rename <path> <newName> --confirm" }
                Darwin.exit(1)
            }
            let hasConfirm = rest.contains("--confirm") || rest.contains("--yes")
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_rename_items",
                args: ["items": [["path": pos[0], "newName": pos[1]]], "confirm": hasConfirm],
                source: "cli"
            )
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "tag":
            guard pos.count >= 2 else {
                emit(["ok": false, "error": "Usage: canopy tag <Red,Blue> <path...> [--json]"], asJSON: forceJSON) { "Usage: canopy tag <Red,Blue> <path...>" }
                Darwin.exit(1)
            }
            let tags = pos[0].split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            let paths = Array(pos.dropFirst())
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_set_tags", args: ["paths": paths, "tags": tags], source: "cli")
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "organize":
            guard let folder = pos.first else {
                emit(["ok": false, "error": "Usage: canopy organize <folderPath> [--preset preset_kind|preset_year_month|preset_shoot_intake] [--apply --confirm] [--json]"], asJSON: forceJSON) { "Usage: canopy organize <folderPath> [--apply --confirm]" }
                Darwin.exit(1)
            }
            let hasConfirm = rest.contains("--confirm") || rest.contains("--yes")
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_organize_folder",
                args: [
                    "folderPath": folder,
                    "preset": flagValue("--preset") ?? "preset_kind",
                    "dryRun": !rest.contains("--apply"),
                    "confirm": hasConfirm
                ],
                source: "cli"
            )
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == false) ? 1 : 0)

        case "sync":
            guard pos.count >= 2 else {
                emit(["ok": false, "error": "Usage: canopy sync <pathA> <pathB> [--direction aToBMissing|aToBMissingAndNewer|bToAMissing|twoWayNewer] [--dry-run] [--verify] [--confirm] [--json]"], asJSON: forceJSON) { "Usage: canopy sync <pathA> <pathB> --confirm" }
                Darwin.exit(1)
            }
            let hasConfirm = rest.contains("--confirm") || rest.contains("--yes")
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_sync_folders",
                args: [
                    "pathA": pos[0],
                    "pathB": pos[1],
                    "direction": flagValue("--direction") ?? "aToBMissing",
                    "verifyChecksum": rest.contains("--verify"),
                    "dryRun": rest.contains("--dry-run"),
                    "confirm": hasConfirm
                ],
                source: "cli"
            )
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == false) ? 1 : 0)

        case "trash":
            guard !pos.isEmpty else {
                emit(["ok": false, "error": "Usage: canopy trash <path...> --confirm [--json]"], asJSON: forceJSON) { "Usage: canopy trash <path...> --confirm" }
                Darwin.exit(1)
            }
            let hasConfirm = rest.contains("--confirm") || rest.contains("--yes")
            let res = CanopyAgentCore.shared.executeTool(
                name: "canopy_trash_items",
                args: ["paths": pos, "confirm": hasConfirm],
                source: "cli"
            )
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "test-safety", "--test-safety":
            let res = CanopyAgentSafetyTests.runAll()
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "undo", "redo":
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_undo_redo", args: ["action": cmd], source: "cli")
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        case "canvas":
            let sub = pos.first ?? "state"
            var cArgs: [String: Any] = [:]
            if sub == "open" {
                cArgs["action"] = "open_folders"
                cArgs["paths"] = Array(pos.dropFirst())
            } else if sub == "group" {
                cArgs["action"] = "group_folders"
                cArgs["title"] = pos.count >= 2 ? pos[1] : "AI Group"
                cArgs["paths"] = Array(pos.dropFirst(2))
                if let c = flagValue("--color") { cArgs["color"] = c }
                if rest.contains("--lock") { cArgs["locked"] = true }
            } else if sub == "note" {
                cArgs["action"] = "drop_note"
                cArgs["title"] = pos.count >= 2 ? pos[1] : "AI Summary"
                cArgs["body"] = pos.count >= 3 ? Array(pos.dropFirst(2)).joined(separator: " ") : ""
                if let c = flagValue("--color") { cArgs["color"] = c }
            } else if sub == "layout" {
                cArgs["action"] = "apply_layout"
                cArgs["layout"] = flagValue("--layout") ?? (pos.count >= 2 ? pos[1] : "grid")
            } else {
                cArgs["action"] = "get_state"
            }
            let res = CanopyAgentCore.shared.executeTool(name: "canopy_canvas_workspace", args: cArgs, source: "cli")
            emit(res, asJSON: true) { "" }
            Darwin.exit(((res["ok"] as? Bool) == true) ? 0 : 1)

        default:
            printHelp()
            Darwin.exit(1)
        }
    }

    private static func emit(_ obj: [String: Any], asJSON: Bool, human: () -> String) {
        if asJSON {
            if let data = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]),
               let str = String(data: data, encoding: .utf8) {
                print(str)
                return
            }
        }
        let h = human()
        if !h.isEmpty {
            print(h)
        } else if let data = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]),
                  let str = String(data: data, encoding: .utf8) {
            print(str)
        }
    }

    private static func printHelp() {
        let exe = CanopyAgentCore.shared.executablePath
        print("""
        Canopy AI Agent CLI & MCP Server (\(CanopyAgentCore.shared.appVersion)) — Created by NeoMyth.ai

        MCP SERVER (Claude Desktop, Claude Code, Gemini CLI, ChatGPT Desktop, Codex, Cursor):
          "\(exe)" --mcp

        DISK, VAULT & LIVE 2D CANVAS COMMANDS (append --json for structured AI output):
          canopy drives [--json]
          canopy search <query> [--scope <dir>] [--kind <kind>] [--ext <ext>] [--offline-only] [--limit 60] [--json]
          canopy ls <path-or-archive> [--hidden] [--json]
          canopy inspect <path> [--hash] [--lockers] [--json]
          canopy compare <pathA> <pathB> [--deep] [--json]
          canopy pulse [--json]
          canopy copy <src...> <destDir> [--policy keepBoth|replace|skip|merge] [--verify] [--confirm] [--json]
          canopy move <src...> <destDir> [--policy keepBoth|replace|skip|merge] [--verify] --confirm [--json]
          canopy mkdir <parentPath> <name> [--json]
          canopy rename <path> <newName> --confirm [--json]
          canopy tag <Red,Blue> <path...> [--json]
          canopy organize <folderPath> [--preset preset_kind|preset_year_month|preset_shoot_intake] [--apply --confirm] [--json]
          canopy sync <pathA> <pathB> [--direction aToBMissing|aToBMissingAndNewer|bToAMissing|twoWayNewer] [--dry-run] [--verify] --confirm [--json]
          canopy trash <path...> --confirm [--json]   (Safe macOS Trash + Undo recovery; permanent delete disabled)
          canopy undo | redo [--json]
          canopy canvas [state | open <dir...> | group <title> <dir...> [--lock] | note <title> <body>] [--json]
          canopy openapi
        """)
    }
}

// MARK: - System-Path Guard & Automated Destructive-Action Safety Verifier

enum CanopyAgentSafety {
    enum AccessRole {
        /// Moving, renaming, or trashing an existing file/directory.
        case mutateExistingItem
        /// Creating/copying/moving items inside a target directory or tagging user items.
        case writeIntoDirectory
        /// Bulk organizing or synchronizing a directory tree.
        case organizeOrSyncDirectory
    }

    static func validateNewItemName(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return "Invalid item name: name cannot be empty."
        }
        if trimmed == "." || trimmed == ".." || trimmed.contains("/") || trimmed.contains("\0") {
            return "Invalid item name '\(trimmed)': path separators and '..' segments are not allowed."
        }
        return nil
    }

    private static func resolvePathPreservingMissingTail(_ path: String) -> String {
        let fm = FileManager.default
        var cur = URL(fileURLWithPath: path)
        var missingTail: [String] = []
        while !fm.fileExists(atPath: cur.path) && cur.path != "/" {
            missingTail.insert(cur.lastPathComponent, at: 0)
            let parent = cur.deletingLastPathComponent()
            if parent.path == cur.path { break }
            cur = parent
        }
        var resolved = cur.resolvingSymlinksInPath()
        for comp in missingTail {
            resolved.appendPathComponent(comp)
        }
        return (resolved.path as NSString).standardizingPath
    }

    private static func canonicalVariants(for path: String) -> [String] {
        var set: [String] = []
        func add(_ raw: String) {
            var clean = (raw as NSString).standardizingPath
            while clean.count > 1 && clean.hasSuffix("/") { clean.removeLast() }
            if !set.contains(clean) { set.append(clean) }
            let dataPrefix = "/System/Volumes/Data/"
            if clean == "/System/Volumes/Data" {
                if !set.contains("/") { set.append("/") }
            } else if clean.hasPrefix(dataPrefix) {
                let stripped = "/" + String(clean.dropFirst(dataPrefix.count))
                if !set.contains(stripped) { set.append(stripped) }
            }
        }
        add(path)
        add(resolvePathPreservingMissingTail(path))
        return set
    }

    private static func isInside(_ path: String, root: String) -> Bool {
        if root == "/" { return path.hasPrefix("/") }
        return path == root || path.hasPrefix(root + "/")
    }

    /// Returns a human-readable refusal reason if `path` is a protected macOS system/root/library path, or `nil` if safe.
    static func validateTarget(path rawPath: String, role: AccessRole, actionLabel: String) -> String? {
        let trimmed = rawPath.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return "Refused \(actionLabel): empty path."
        }
        if trimmed.hasPrefix("__") || PowerArchiveEngine.locate(trimmed) != nil {
            return "Refused \(actionLabel) on virtual or archive-internal path '\(trimmed)'."
        }
        let rawSegments = trimmed.split(separator: "/").map(String.init)
        if rawSegments.contains("..") {
            return "Refused \(actionLabel): relative '..' path traversal is prohibited ('\(trimmed)')."
        }
        guard trimmed.hasPrefix("/") else {
            return "Refused \(actionLabel): expected an absolute POSIX path ('\(trimmed)')."
        }

        let variants = canonicalVariants(for: trimmed)

        // Compute allowed user temp sandbox roots (/tmp, /private/tmp, NSTemporaryDirectory -> /private/var/folders/...)
        var allowedTempRoots: [String] = ["/tmp", "/private/tmp"]
        for v in canonicalVariants(for: NSTemporaryDirectory()) where v != "/" {
            if !allowedTempRoots.contains(v) { allowedTempRoots.append(v) }
        }

        let homeRaw = FileManager.default.homeDirectoryForCurrentUser.path
        let homeVariants = canonicalVariants(for: homeRaw).filter { $0 != "/" }

        let systemBlockedPrefixes: [String] = [
            "/System",
            "/Library",
            "/Applications",
            "/usr",
            "/bin",
            "/sbin",
            "/etc",
            "/private/etc",
            "/dev",
            "/cores",
            "/Network",
            "/opt"
        ]

        let protectedHomeChildren: [String] = [
            "Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music", "Public", "Applications"
        ]
        let protectedHomeSubtrees: [String] = [
            "Library", ".Trash", ".ssh", ".gnupg", ".aws"
        ]

        for p in variants {
            // 1. Filesystem root & /Volumes container
            if p == "/" || p == "/Volumes" || p == "/private" {
                return "Refused \(actionLabel) on protected system root '\(p)'."
            }

            // 2. Direct volume mount roots (/Volumes/<DriveName>) cannot be moved, renamed, trashed, or bulk-organized
            let comps = (p as NSString).pathComponents
            if p.hasPrefix("/Volumes/") && comps.count == 3 {
                // Allow only if this exact path is a sub-folder? comps.count == 3 is `/`, `Volumes`, `<DriveName>`
                if role == .mutateExistingItem || role == .organizeOrSyncDirectory {
                    return "Refused \(actionLabel) directly on volume mount root '\(p)'."
                }
            }

            // 3. Temp sandbox roots themselves (/tmp, /private/tmp, NSTemporaryDirectory root) cannot be trashed/renamed/organized
            if allowedTempRoots.contains(p) && (role == .mutateExistingItem || role == .organizeOrSyncDirectory) {
                return "Refused \(actionLabel) directly on system temporary root '\(p)'."
            }

            let isInsideAllowedTemp = allowedTempRoots.contains { root in
                p.hasPrefix(root + "/")
            }

            // 4. System trees (/System, /Library, /Applications, /usr, /bin, /sbin, /etc, /var outside user temp, etc.)
            for sys in systemBlockedPrefixes {
                if isInside(p, root: sys) {
                    return "Refused \(actionLabel) on protected macOS system path '\(p)'."
                }
            }
            if (isInside(p, root: "/var") || isInside(p, root: "/private/var")) && !isInsideAllowedTemp {
                return "Refused \(actionLabel) on protected macOS system path '\(p)'."
            }

            // 5. User Home root & protected user Library / credential trees
            for h in homeVariants {
                if p == h && (role == .mutateExistingItem || role == .organizeOrSyncDirectory) {
                    return "Refused \(actionLabel) directly on user home directory root '\(p)'."
                }
                for sub in protectedHomeSubtrees {
                    let blockedTree = h + "/" + sub
                    if isInside(p, root: blockedTree) {
                        return "Refused \(actionLabel) inside protected user path '\(blockedTree)'."
                    }
                }
                if role == .mutateExistingItem {
                    for topFolder in protectedHomeChildren {
                        if p == h + "/" + topFolder {
                            return "Refused \(actionLabel) directly on standard macOS user folder '\(p)'."
                        }
                    }
                }
            }
        }

        return nil
    }
}

enum CanopyAgentSafetyTests {
    static func runAll() -> [String: Any] {
        let fm = FileManager.default
        let core = CanopyAgentCore.shared
        let db = IndexDB()
        let sandbox = URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
            .appendingPathComponent("canopy_agent_safety_\(UUID().uuidString.prefix(8))", isDirectory: true)

        var checks: [[String: Any]] = []
        func check(_ name: String, _ passed: Bool, detail: String = "") {
            checks.append(["name": name, "passed": passed, "detail": detail])
        }

        func call(_ tool: String, _ args: [String: Any]) -> [String: Any] {
            return core.executeTool(name: tool, args: args, source: "safety-test", allowForwardToGUI: false, overrideIndexDB: db)
        }

        do {
            try fm.createDirectory(at: sandbox, withIntermediateDirectories: true)
        } catch {
            return ["ok": false, "error": "Failed creating sandbox: \(error.localizedDescription)"]
        }
        defer { try? fm.removeItem(at: sandbox) }

        let dirA = sandbox.appendingPathComponent("DirA", isDirectory: true)
        let dirB = sandbox.appendingPathComponent("DirB", isDirectory: true)
        let orgDir = sandbox.appendingPathComponent("OrganizeBox", isDirectory: true)
        let syncA = sandbox.appendingPathComponent("SyncA", isDirectory: true)
        let syncB = sandbox.appendingPathComponent("SyncB", isDirectory: true)
        for d in [dirA, dirB, orgDir, syncA, syncB] {
            try? fm.createDirectory(at: d, withIntermediateDirectories: true)
        }

        let fileMove = dirA.appendingPathComponent("alpha.txt")
        let fileTrash = dirA.appendingPathComponent("ephemeral.txt")
        let orgImg = orgDir.appendingPathComponent("poster.png")
        let orgDoc = orgDir.appendingPathComponent("notes.pdf")
        let syncNew = syncA.appendingPathComponent("only_in_a.txt")
        let syncSharedA = syncA.appendingPathComponent("shared.txt")
        let syncSharedB = syncB.appendingPathComponent("shared.txt")

        try? "ALPHA_PAYLOAD".write(to: fileMove, atomically: true, encoding: .utf8)
        try? "TRASH_ME_SAFELY".write(to: fileTrash, atomically: true, encoding: .utf8)
        try? "PNG_STUB".write(to: orgImg, atomically: true, encoding: .utf8)
        try? "PDF_STUB".write(to: orgDoc, atomically: true, encoding: .utf8)
        try? "SYNC_NEW_V1".write(to: syncNew, atomically: true, encoding: .utf8)
        try? "OLD_B_CONTENT".write(to: syncSharedB, atomically: true, encoding: .utf8)
        try? fm.setAttributes([.modificationDate: Date(timeIntervalSinceNow: -120)], ofItemAtPath: syncSharedB.path)
        try? "NEWER_A_CONTENT".write(to: syncSharedA, atomically: true, encoding: .utf8)

        // 1. ALL 5 DESTRUCTIVE ACTIONS REFUSE WHEN confirm IS MISSING / FALSE
        let unconfirmedMove = call("canopy_transfer_files", ["sources": [fileMove.path], "destDir": dirB.path, "mode": "move"])
        check("move_requires_confirm", (unconfirmedMove["ok"] as? Bool) == false && (unconfirmedMove["requiresConfirm"] as? Bool) == true && fm.fileExists(atPath: fileMove.path))

        let unconfirmedRename = call("canopy_rename_items", ["items": [["path": fileMove.path, "newName": "beta.txt"]]])
        check("rename_requires_confirm", (unconfirmedRename["ok"] as? Bool) == false && (unconfirmedRename["requiresConfirm"] as? Bool) == true && fm.fileExists(atPath: fileMove.path))

        let unconfirmedTrash = call("canopy_trash_items", ["paths": [fileTrash.path], "confirm": false])
        check("trash_requires_confirm", (unconfirmedTrash["ok"] as? Bool) == false && (unconfirmedTrash["requiresConfirm"] as? Bool) == true && fm.fileExists(atPath: fileTrash.path))

        let unconfirmedOrganize = call("canopy_organize_folder", ["folderPath": orgDir.path, "preset": "preset_kind", "dryRun": false])
        check("organize_requires_confirm", (unconfirmedOrganize["ok"] as? Bool) == false && (unconfirmedOrganize["requiresConfirm"] as? Bool) == true && fm.fileExists(atPath: orgImg.path))

        let unconfirmedSync = call("canopy_sync_folders", ["pathA": syncA.path, "pathB": syncB.path, "direction": "twoWayNewer"])
        check("sync_requires_confirm", (unconfirmedSync["ok"] as? Bool) == false && (unconfirmedSync["requiresConfirm"] as? Bool) == true && !fm.fileExists(atPath: syncB.appendingPathComponent("only_in_a.txt").path))

        // 2. ALL 5 DESTRUCTIVE ACTIONS REFUSE SYSTEM & PROTECTED PATHS EVEN WHEN confirm=true
        let home = fm.homeDirectoryForCurrentUser.path
        let sysMove = call("canopy_transfer_files", ["sources": ["/etc/hosts"], "destDir": dirB.path, "mode": "move", "confirm": true])
        let sysMoveDest = call("canopy_transfer_files", ["sources": [fileMove.path], "destDir": "/System/Library", "mode": "move", "confirm": true])
        check("move_refuses_system_paths", (sysMove["refusedProtectedPath"] as? Bool) == true && (sysMoveDest["refusedProtectedPath"] as? Bool) == true)

        let sysRename = call("canopy_rename_items", ["items": [["path": "/Applications/Safari.app", "newName": "NotSafari.app"]], "confirm": true])
        let badNameRename = call("canopy_rename_items", ["items": [["path": fileMove.path, "newName": "../escape.txt"]], "confirm": true])
        check("rename_refuses_system_and_traversal", (sysRename["refusedProtectedPath"] as? Bool) == true && (badNameRename["ok"] as? Bool) == false)

        let sysTrashRoot = call("canopy_trash_items", ["paths": ["/System"], "confirm": true])
        let sysTrashHome = call("canopy_trash_items", ["paths": [home, home + "/Library", home + "/Desktop"], "confirm": true])
        check("trash_refuses_system_and_home_roots", (sysTrashRoot["refusedProtectedPath"] as? Bool) == true && (sysTrashHome["refusedProtectedPath"] as? Bool) == true)

        let sysOrganize = call("canopy_organize_folder", ["folderPath": "/usr/bin", "dryRun": false, "confirm": true])
        let homeRootOrganize = call("canopy_organize_folder", ["folderPath": home, "dryRun": false, "confirm": true])
        check("organize_refuses_system_and_home_root", (sysOrganize["refusedProtectedPath"] as? Bool) == true && (homeRootOrganize["refusedProtectedPath"] as? Bool) == true)

        let sysSync = call("canopy_sync_folders", ["pathA": syncA.path, "pathB": "/Library", "confirm": true])
        let libSync = call("canopy_sync_folders", ["pathA": syncA.path, "pathB": home + "/Library/Preferences", "confirm": true])
        check("sync_refuses_system_and_user_library", (sysSync["refusedProtectedPath"] as? Bool) == true && (libSync["refusedProtectedPath"] as? Bool) == true)

        // 3. CONFIRMED EXECUTION + 1:1 UNDO RECOVERY ACROSS ALL 5 DESTRUCTIVE ACTIONS
        // 3a. Move + Undo
        let movedDst = dirB.appendingPathComponent("alpha.txt")
        let moveOk = call("canopy_transfer_files", ["sources": [fileMove.path], "destDir": dirB.path, "mode": "move", "confirm": true])
        let didMove = ((moveOk["ok"] as? Bool) == true) && !fm.fileExists(atPath: fileMove.path) && fm.fileExists(atPath: movedDst.path)
        let undoMove = call("canopy_undo_redo", ["action": "undo"])
        let restoredMove = ((undoMove["ok"] as? Bool) == true) && fm.fileExists(atPath: fileMove.path) && !fm.fileExists(atPath: movedDst.path)
        check("move_executes_and_undoes", didMove && restoredMove)

        // 3b. Rename + Undo
        let renamedURL = dirA.appendingPathComponent("alpha_renamed.txt")
        let renOk = call("canopy_rename_items", ["items": [["path": fileMove.path, "newName": "alpha_renamed.txt"]], "confirm": true])
        let didRen = ((renOk["ok"] as? Bool) == true) && fm.fileExists(atPath: renamedURL.path) && !fm.fileExists(atPath: fileMove.path)
        let undoRen = call("canopy_undo_redo", ["action": "undo"])
        let restoredRen = ((undoRen["ok"] as? Bool) == true) && fm.fileExists(atPath: fileMove.path) && !fm.fileExists(atPath: renamedURL.path)
        check("rename_executes_and_undoes", didRen && restoredRen)

        // 3c. Trash + Undo (Put Back)
        let trashOk = call("canopy_trash_items", ["paths": [fileTrash.path], "confirm": true])
        let didTrash = ((trashOk["ok"] as? Bool) == true) && !fm.fileExists(atPath: fileTrash.path)
        let undoTrash = call("canopy_undo_redo", ["action": "undo"])
        let restoredTrash = ((undoTrash["ok"] as? Bool) == true) && fm.fileExists(atPath: fileTrash.path) && ((try? String(contentsOf: fileTrash, encoding: .utf8)) == "TRASH_ME_SAFELY")
        check("trash_executes_and_puts_back_on_undo", didTrash && restoredTrash)

        // 3d. Organize + Undo
        let orgOk = call("canopy_organize_folder", ["folderPath": orgDir.path, "preset": "preset_kind", "dryRun": false, "confirm": true])
        let didOrg = ((orgOk["ok"] as? Bool) == true) && fm.fileExists(atPath: orgDir.appendingPathComponent("Images/poster.png").path) && !fm.fileExists(atPath: orgImg.path)
        let undoOrg = call("canopy_undo_redo", ["action": "undo"])
        let restoredOrg = ((undoOrg["ok"] as? Bool) == true) && fm.fileExists(atPath: orgImg.path) && fm.fileExists(atPath: orgDoc.path)
        check("organize_executes_and_undoes", didOrg && restoredOrg)

        // 3e. Sync (twoWayNewer: copies new file + replaces older shared file via Trash) + Undo
        let syncOk = call("canopy_sync_folders", ["pathA": syncA.path, "pathB": syncB.path, "direction": "twoWayNewer", "confirm": true])
        let syncedNewPath = syncB.appendingPathComponent("only_in_a.txt")
        let didSync = ((syncOk["ok"] as? Bool) == true) && fm.fileExists(atPath: syncedNewPath.path) && ((try? String(contentsOf: syncSharedB, encoding: .utf8)) == "NEWER_A_CONTENT")
        let undoSync = call("canopy_undo_redo", ["action": "undo"])
        let restoredSync = ((undoSync["ok"] as? Bool) == true) && !fm.fileExists(atPath: syncedNewPath.path) && ((try? String(contentsOf: syncSharedB, encoding: .utf8)) == "OLD_B_CONTENT")
        check("sync_executes_and_undoes_including_replaced_files", didSync && restoredSync)

        // 3f. Transfer with conflictPolicy='replace' requires confirm + Undoes both new copy and replaced file
        let existingTarget = dirB.appendingPathComponent("alpha.txt")
        try? "ORIGINAL_DIRB_ALPHA".write(to: existingTarget, atomically: true, encoding: .utf8)
        let unconfirmedReplace = call("canopy_transfer_files", ["sources": [fileMove.path], "destDir": dirB.path, "mode": "copy", "conflictPolicy": "replace"])
        let replaceOk = call("canopy_transfer_files", ["sources": [fileMove.path], "destDir": dirB.path, "mode": "copy", "conflictPolicy": "replace", "confirm": true])
        let didReplace = ((unconfirmedReplace["requiresConfirm"] as? Bool) == true)
            && ((replaceOk["ok"] as? Bool) == true)
            && ((try? String(contentsOf: existingTarget, encoding: .utf8)) == "ALPHA_PAYLOAD")
        let undoReplace = call("canopy_undo_redo", ["action": "undo"])
        let restoredReplace = ((undoReplace["ok"] as? Bool) == true)
            && ((try? String(contentsOf: existingTarget, encoding: .utf8)) == "ORIGINAL_DIRB_ALPHA")
        check("copy_replace_requires_confirm_and_undoes", didReplace && restoredReplace)

        let failed = checks.filter { ($0["passed"] as? Bool) != true }
        return [
            "ok": failed.isEmpty,
            "passedCount": checks.count - failed.count,
            "totalCount": checks.count,
            "failed": failed,
            "checks": checks
        ]
    }
}

// MARK: - 1-Click Agent Installer & Config Snippets (Claude, ChatGPT, Gemini & Shell CLI)

enum CanopyAgentInstaller {
    static var cliBinName: String {
        CanopyAgentCore.shared.isTestBuild ? "canopy-test" : "canopy"
    }

    static var cliInstallURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".local/bin", isDirectory: true)
            .appendingPathComponent(cliBinName)
    }

    static var claudeConfigURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Claude/claude_desktop_config.json")
    }

    static var geminiConfigURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".gemini/settings.json")
    }

    static var serverKeyName: String {
        CanopyAgentCore.shared.isTestBuild ? "canopy-test" : "canopy"
    }

    static func hubStatusPayload() -> [String: Any] {
        let exe = CanopyAgentCore.shared.executablePath
        let port = CanopyAgentHTTPServer.shared.port
        let tok = CanopyAgentHTTPServer.shared.token
        let fm = FileManager.default
        let key = serverKeyName

        let cliInstalled = fm.isExecutableFile(atPath: cliInstallURL.path)

        var claudeConnected = false
        if let d = try? Data(contentsOf: claudeConfigURL),
           let root = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
           let servers = root["mcpServers"] as? [String: Any],
           servers[key] != nil {
            claudeConnected = true
        }

        var geminiConnected = false
        if let d = try? Data(contentsOf: geminiConfigURL),
           let root = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
           let servers = root["mcpServers"] as? [String: Any],
           servers[key] != nil {
            geminiConnected = true
        }

        let mcpJSONBlock: [String: Any] = [
            "mcpServers": [
                key: [
                    "command": exe,
                    "args": ["--mcp"]
                ]
            ]
        ]
        let mcpSnippet = (try? JSONSerialization.data(withJSONObject: mcpJSONBlock, options: [.prettyPrinted, .sortedKeys]))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"

        let claudeCodeCmd = "claude mcp add \(key) -- \"\(exe)\" --mcp"
        let geminiCliCmd = "gemini mcp add \(key) \"\(exe)\" --mcp"
        let codexTomlSnippet = """
        [mcp_servers.\(key)]
        command = "\(exe)"
        args = ["--mcp"]
        """

        return [
            "ok": true,
            "version": CanopyAgentCore.shared.appVersion,
            "isTestBuild": CanopyAgentCore.shared.isTestBuild,
            "serverKey": key,
            "executablePath": exe,
            "cliPath": cliInstallURL.path,
            "cliBinName": cliBinName,
            "cliInstalled": cliInstalled,
            "claudeConnected": claudeConnected,
            "claudeConfigPath": claudeConfigURL.path,
            "geminiConnected": geminiConnected,
            "geminiConfigPath": geminiConfigURL.path,
            "httpBridgeRunning": port > 0,
            "port": port,
            "openapiURL": port > 0 ? "http://127.0.0.1:\(port)/openapi.json" : "",
            "bearerToken": tok,
            "settings": CanopyAgentCore.shared.loadSettings(),
            "toolCount": CanopyAgentCore.toolDefinitions().count,
            "tools": CanopyAgentCore.toolDefinitions().map { [
                "name": $0["name"] as? String ?? "",
                "description": $0["description"] as? String ?? ""
            ] },
            "snippets": [
                "mcpJSON": mcpSnippet,
                "claudeCode": claudeCodeCmd,
                "geminiCLI": geminiCliCmd,
                "codexTOML": codexTomlSnippet
            ],
            "recentAudit": CanopyAgentCore.shared.recentAuditEntries(limit: 18),
            "undoStatus": PowerUndoManager.shared.statusDict()
        ]
    }

    static func installCLIWrapper() -> [String: Any] {
        let fm = FileManager.default
        let binDir = cliInstallURL.deletingLastPathComponent()
        do {
            try fm.createDirectory(at: binDir, withIntermediateDirectories: true)
            let exe = CanopyAgentCore.shared.executablePath
            let script = """
            #!/bin/zsh
            exec "\(exe)" --cli "$@"
            """
            try script.write(to: cliInstallURL, atomically: true, encoding: .utf8)
            Darwin.chmod(cliInstallURL.path, 0o755)
            return [
                "ok": true,
                "cliPath": cliInstallURL.path,
                "cliBinName": cliBinName,
                "message": "Installed \(cliBinName) CLI at \(cliInstallURL.path)"
            ]
        } catch {
            return ["ok": false, "error": error.localizedDescription]
        }
    }

    static func connectClaudeDesktop() -> [String: Any] {
        return mergeMCPServerIntoJSONFile(at: claudeConfigURL, label: "Claude Desktop")
    }

    static func connectGeminiCLI() -> [String: Any] {
        return mergeMCPServerIntoJSONFile(at: geminiConfigURL, label: "Gemini CLI")
    }

    private static func mergeMCPServerIntoJSONFile(at fileURL: URL, label: String) -> [String: Any] {
        let fm = FileManager.default
        let parent = fileURL.deletingLastPathComponent()
        do {
            try fm.createDirectory(at: parent, withIntermediateDirectories: true)
            var root: [String: Any] = [:]
            if fm.fileExists(atPath: fileURL.path) {
                let rawData = try Data(contentsOf: fileURL)
                let backupURL = fileURL.appendingPathExtension("canopy.bak")
                try? rawData.write(to: backupURL, options: .atomic)
                if let parsed = try JSONSerialization.jsonObject(with: rawData) as? [String: Any] {
                    root = parsed
                }
            }
            var servers = (root["mcpServers"] as? [String: Any]) ?? [:]
            servers[serverKeyName] = [
                "command": CanopyAgentCore.shared.executablePath,
                "args": ["--mcp"]
            ]
            root["mcpServers"] = servers
            let outData = try JSONSerialization.data(withJSONObject: root, options: [.prettyPrinted, .sortedKeys])
            try outData.write(to: fileURL, options: .atomic)
            return [
                "ok": true,
                "configPath": fileURL.path,
                "serverKey": serverKeyName,
                "message": "Connected \(serverKeyName) MCP server in \(label) (\(fileURL.lastPathComponent))"
            ]
        } catch {
            return ["ok": false, "error": "Could not update \(label) config: \(error.localizedDescription)"]
        }
    }
}
