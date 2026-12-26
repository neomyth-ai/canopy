use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::paths::{
    classify_cloud_state, is_hidden_entry, norm_path, norm_path_buf, parent_norm_path,
    to_os_path_buf,
};

#[derive(Clone, Debug)]
pub struct FileEntryInfo {
    pub name: String,
    pub path: String,
    pub parent_path: String,
    pub is_dir: bool,
    pub is_package: bool,
    pub is_symlink: bool,
    pub size: i64,
    pub allocated_size: i64,
    pub mtime: f64,
    pub ctime: f64,
    pub atime: f64,
    pub ext: String,
    pub kind: String,
    pub kind_label: String,
    pub tags: Vec<String>,
    pub cloud_state: String,
    pub child_count: i64,
    pub calc_size: i64,
    pub is_offline: bool,
}

impl FileEntryInfo {
    pub fn to_json(&self) -> Value {
        json!({
            "name": self.name,
            "path": self.path,
            "parentPath": self.parent_path,
            "isDir": self.is_dir,
            "isPackage": self.is_package,
            "isSymlink": self.is_symlink,
            "size": self.size,
            "allocatedSize": self.allocated_size,
            "mtime": self.mtime,
            "ctime": self.ctime,
            "atime": self.atime,
            "ext": self.ext,
            "kind": self.kind,
            "kindLabel": self.kind_label,
            "tags": self.tags,
            "cloudState": self.cloud_state,
            "childCount": self.child_count,
            "calcSize": self.calc_size,
            "isOffline": self.is_offline,
        })
    }
}

pub fn classify_kind(is_dir: bool, ext: &str) -> &'static str {
    if is_dir {
        return "folder";
    }
    match ext {
        "pdf" => "pdf",
        "mp4" | "mov" | "m4v" | "mkv" | "webm" | "avi" | "mxf" | "wmv" | "prproj" | "fcpxml" => "video",
        "wav" | "mp3" | "aac" | "m4a" | "flac" | "ogg" | "aif" | "aiff" | "wma" => "audio",
        "png" | "jpg" | "jpeg" | "webp" | "heic" | "gif" | "tif" | "tiff" | "psd" | "svg" | "bmp" | "ico" | "exr" | "dng" | "cr2" | "arw" => "image",
        "xlsx" | "xls" | "csv" | "tsv" | "ods" => "sheet",
        "doc" | "docx" | "rtf" | "txt" | "md" | "pptx" | "ppt" | "odt" => "doc",
        "zip" | "tar" | "gz" | "tgz" | "7z" | "rar" | "iso" | "cab" | "msi" | "msix" | "dmg" | "pkg" => "archive",
        "exe" | "lnk" | "appx" => "app",
        "rs" | "swift" | "py" | "js" | "ts" | "tsx" | "jsx" | "json" | "html" | "css" | "sh" | "ps1" | "bat" | "cmd" | "yml" | "yaml" | "toml" | "sql" | "xml" | "c" | "cpp" | "h" | "cs" | "go" | "java" => "code",
        _ => "file",
    }
}

pub fn kind_label_for(is_dir: bool, ext: &str) -> String {
    if is_dir {
        "Folder".to_string()
    } else if ext == "exe" {
        "Application".to_string()
    } else if ext == "lnk" {
        "Shortcut".to_string()
    } else if ext.is_empty() {
        "Document".to_string()
    } else {
        format!("{} File", ext.to_ascii_uppercase())
    }
}

pub fn system_time_to_f64(st: Result<SystemTime, std::io::Error>) -> f64 {
    st.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

pub fn canopy_support_dir(is_test_build: bool) -> PathBuf {
    if std::env::var("CANOPY_SELFTEST").unwrap_or_default() == "1" {
        let p = std::env::temp_dir().join("CanopySelftestData");
        let _ = fs::create_dir_all(&p);
        return p;
    }
    let base = dirs::data_local_dir()
        .or_else(dirs::config_dir)
        .unwrap_or_else(std::env::temp_dir);
    let folder = if is_test_build { "CanopyTest" } else { "Canopy" };
    let dir = base.join(folder);
    let _ = fs::create_dir_all(&dir);
    dir
}

pub struct IndexDB {
    pub db_path: PathBuf,
    write_lock: Mutex<Connection>,
    pub is_indexing: AtomicBool,
    pub is_app_active: AtomicBool,
    current_target: Mutex<String>,
    cached_total: AtomicUsize,
}

impl IndexDB {
    pub fn open_default(is_test_build: bool) -> Arc<Self> {
        let dir = canopy_support_dir(is_test_build);
        Self::open_at(dir.join("index_v2.sqlite"))
    }

    pub fn open_in_temp() -> Arc<Self> {
        let p = std::env::temp_dir().join(format!(
            "canopy_safety_idx_{}.sqlite",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        Self::open_at(p)
    }

    pub fn open_at(db_path: PathBuf) -> Arc<Self> {
        if let Some(parent) = db_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let conn = Connection::open(&db_path)
            .or_else(|_| Connection::open_in_memory())
            .expect("SQLite open");
        let _ = conn.busy_timeout(Duration::from_millis(2000));
        let _ = conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA temp_store = MEMORY;
             PRAGMA cache_size = -4000;
             PRAGMA mmap_size = 0;

             CREATE TABLE IF NOT EXISTS volumes (
                 uuid TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 mount_path TEXT NOT NULL,
                 kind TEXT NOT NULL,
                 total_bytes INTEGER NOT NULL DEFAULT 0,
                 free_bytes INTEGER NOT NULL DEFAULT 0,
                 last_seen REAL NOT NULL DEFAULT 0
             );

             CREATE TABLE IF NOT EXISTS entries (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 path TEXT NOT NULL UNIQUE COLLATE NOCASE,
                 parent_path TEXT NOT NULL COLLATE NOCASE,
                 volume_uuid TEXT NOT NULL,
                 name TEXT NOT NULL,
                 ext TEXT NOT NULL DEFAULT '',
                 kind TEXT NOT NULL DEFAULT 'file',
                 is_dir INTEGER NOT NULL DEFAULT 0,
                 size INTEGER NOT NULL DEFAULT 0,
                 mtime REAL NOT NULL DEFAULT 0,
                 ctime REAL NOT NULL DEFAULT 0,
                 tags TEXT NOT NULL DEFAULT '',
                 cloud_state TEXT NOT NULL DEFAULT 'local',
                 calc_size INTEGER NOT NULL DEFAULT -1,
                 child_count INTEGER NOT NULL DEFAULT -1
             );

             CREATE INDEX IF NOT EXISTS idx_entries_parent ON entries(parent_path);
             CREATE INDEX IF NOT EXISTS idx_entries_vol ON entries(volume_uuid);
             CREATE INDEX IF NOT EXISTS idx_entries_mtime ON entries(mtime DESC);
             CREATE INDEX IF NOT EXISTS idx_entries_size ON entries(is_dir, size DESC);

             CREATE TABLE IF NOT EXISTS file_tags (
                 path TEXT PRIMARY KEY COLLATE NOCASE,
                 tags TEXT NOT NULL
             );

             CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
                 name,
                 path,
                 ext,
                 kind,
                 tags,
                 content='entries',
                 content_rowid='id',
                 tokenize='unicode61 remove_diacritics 2'
             );

             CREATE TRIGGER IF NOT EXISTS entries_ai AFTER INSERT ON entries BEGIN
                 INSERT INTO entries_fts(rowid, name, path, ext, kind, tags)
                 VALUES (new.id, new.name, new.path, new.ext, new.kind, new.tags);
             END;
             CREATE TRIGGER IF NOT EXISTS entries_ad AFTER DELETE ON entries BEGIN
                 INSERT INTO entries_fts(entries_fts, rowid, name, path, ext, kind, tags)
                 VALUES ('delete', old.id, old.name, old.path, old.ext, old.kind, old.tags);
             END;
             CREATE TRIGGER IF NOT EXISTS entries_au AFTER UPDATE ON entries BEGIN
                 INSERT INTO entries_fts(entries_fts, rowid, name, path, ext, kind, tags)
                 VALUES ('delete', old.id, old.name, old.path, old.ext, old.kind, old.tags);
                 INSERT INTO entries_fts(rowid, name, path, ext, kind, tags)
                 VALUES (new.id, new.name, new.path, new.ext, new.kind, new.tags);
             END;",
        );

        let initial_count: usize = conn
            .query_row("SELECT COUNT(*) FROM entries;", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize;

        Arc::new(Self {
            db_path,
            write_lock: Mutex::new(conn),
            is_indexing: AtomicBool::new(false),
            is_app_active: AtomicBool::new(true),
            current_target: Mutex::new(String::new()),
            cached_total: AtomicUsize::new(initial_count),
        })
    }

    pub fn open_read_conn(&self) -> Option<Connection> {
        let c = Connection::open(&self.db_path).ok()?;
        let _ = c.busy_timeout(Duration::from_millis(1200));
        let _ = c.execute_batch("PRAGMA query_only = ON; PRAGMA cache_size = -2000; PRAGMA mmap_size = 0;");
        Some(c)
    }

    pub fn status_dict(&self) -> Value {
        let cur = self
            .current_target
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        json!({
            "isIndexing": self.is_indexing.load(Ordering::Relaxed),
            "currentTarget": cur,
            "totalEntries": self.cached_total.load(Ordering::Relaxed),
        })
    }

    pub fn upsert_volume(
        &self,
        uuid: &str,
        name: &str,
        mount_path: &str,
        kind: &str,
        total_bytes: i64,
        free_bytes: i64,
    ) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);
        if let Ok(conn) = self.write_lock.lock() {
            let _ = conn.execute(
                "INSERT INTO volumes(uuid, name, mount_path, kind, total_bytes, free_bytes, last_seen)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(uuid) DO UPDATE SET
                    name = excluded.name,
                    mount_path = excluded.mount_path,
                    kind = excluded.kind,
                    total_bytes = excluded.total_bytes,
                    free_bytes = excluded.free_bytes,
                    last_seen = excluded.last_seen;",
                params![uuid, name, norm_path(mount_path), kind, total_bytes, free_bytes, now],
            );
        }
    }

    pub fn list_volumes(&self) -> Vec<Value> {
        let Some(conn) = self.open_read_conn() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let sql = "SELECT v.uuid, v.name, v.mount_path, v.kind, v.total_bytes, v.free_bytes, v.last_seen,
                          (SELECT COUNT(*) FROM entries e WHERE e.volume_uuid = v.uuid) AS cnt
                   FROM volumes v ORDER BY v.last_seen DESC;";
        if let Ok(mut st) = conn.prepare(sql) {
            if let Ok(rows) = st.query_map([], |r| {
                Ok(json!({
                    "uuid": r.get::<_, String>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "mountPath": r.get::<_, String>(2)?,
                    "kind": r.get::<_, String>(3)?,
                    "totalBytes": r.get::<_, i64>(4)?,
                    "freeBytes": r.get::<_, i64>(5)?,
                    "lastSeen": r.get::<_, f64>(6)?,
                    "entryCount": r.get::<_, i64>(7)?,
                }))
            }) {
                for v in rows.flatten() {
                    out.push(v);
                }
            }
        }
        out
    }

    pub fn get_tags_for_path(&self, path: &str) -> Vec<String> {
        let Some(conn) = self.open_read_conn() else {
            return Vec::new();
        };
        let np = norm_path(path);
        let raw: Option<String> = conn
            .query_row(
                "SELECT tags FROM file_tags WHERE path = ?1;",
                params![np],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        raw.map(|s| {
            s.split(',')
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .collect()
        })
        .unwrap_or_default()
    }

    pub fn get_tags_map_for_parent(&self, parent: &str) -> HashMap<String, Vec<String>> {
        let mut map = HashMap::new();
        let Some(conn) = self.open_read_conn() else {
            return map;
        };
        let prefix = {
            let p = norm_path(parent);
            if p.ends_with('/') {
                format!("{}%", p)
            } else {
                format!("{}/%", p)
            }
        };
        if let Ok(mut st) = conn.prepare("SELECT path, tags FROM file_tags WHERE path LIKE ?1;") {
            if let Ok(rows) = st.query_map(params![prefix], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            }) {
                for (p, t) in rows.flatten() {
                    let list: Vec<String> = t
                        .split(',')
                        .map(|x| x.trim().to_string())
                        .filter(|x| !x.is_empty())
                        .collect();
                    if !list.is_empty() {
                        map.insert(p.to_ascii_lowercase(), list);
                    }
                }
            }
        }
        map
    }

    pub fn set_tags_for_paths(&self, paths: &[String], tags: &[String]) {
        let joined = tags
            .iter()
            .map(|t| t.trim())
            .filter(|t| !t.is_empty())
            .collect::<Vec<_>>()
            .join(",");
        if let Ok(mut conn) = self.write_lock.lock() {
            if let Ok(tx) = conn.transaction() {
                for p in paths {
                    let np = norm_path(p);
                    if joined.is_empty() {
                        let _ = tx.execute("DELETE FROM file_tags WHERE path = ?1;", params![np]);
                    } else {
                        let _ = tx.execute(
                            "INSERT INTO file_tags(path, tags) VALUES (?1, ?2)
                             ON CONFLICT(path) DO UPDATE SET tags = excluded.tags;",
                            params![np, joined],
                        );
                    }
                    let _ = tx.execute(
                        "UPDATE entries SET tags = ?2 WHERE path = ?1;",
                        params![np, joined],
                    );
                }
                let _ = tx.commit();
            }
        }
    }

    pub fn upsert_entries(&self, entries: &[FileEntryInfo], volume_uuid: &str, replace_parent: Option<&str>) {
        if entries.is_empty() && replace_parent.is_none() {
            return;
        }
        let Ok(mut conn) = self.write_lock.lock() else {
            return;
        };
        if let Ok(tx) = conn.transaction() {
            if let Some(parent) = replace_parent {
                let np = norm_path(parent);
                let keep_set: std::collections::HashSet<String> =
                    entries.iter().map(|e| e.path.to_ascii_lowercase()).collect();
                let mut stale: Vec<String> = Vec::new();
                if let Ok(mut st) = tx.prepare("SELECT path FROM entries WHERE parent_path = ?1;") {
                    if let Ok(rows) = st.query_map(params![np], |r| r.get::<_, String>(0)) {
                        for existing in rows.flatten() {
                            if !keep_set.contains(&existing.to_ascii_lowercase()) {
                                stale.push(existing);
                            }
                        }
                    }
                }
                for sp in stale {
                    let _ = tx.execute("DELETE FROM entries WHERE path = ?1;", params![sp]);
                }
            }

            if let Ok(mut st) = tx.prepare(
                "INSERT INTO entries(path, parent_path, volume_uuid, name, ext, kind, is_dir, size, mtime, ctime, tags, cloud_state, calc_size, child_count)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                 ON CONFLICT(path) DO UPDATE SET
                    parent_path = excluded.parent_path,
                    volume_uuid = excluded.volume_uuid,
                    name = excluded.name,
                    ext = excluded.ext,
                    kind = excluded.kind,
                    is_dir = excluded.is_dir,
                    size = CASE WHEN excluded.is_dir = 1 AND entries.calc_size >= 0 THEN entries.calc_size ELSE excluded.size END,
                    mtime = excluded.mtime,
                    ctime = excluded.ctime,
                    tags = CASE WHEN excluded.tags != '' THEN excluded.tags ELSE entries.tags END,
                    cloud_state = excluded.cloud_state;",
            ) {
                for e in entries {
                    let tags_str = e.tags.join(",");
                    let _ = st.execute(params![
                        e.path,
                        e.parent_path,
                        volume_uuid,
                        e.name,
                        e.ext,
                        e.kind,
                        if e.is_dir { 1 } else { 0 },
                        e.size,
                        e.mtime,
                        e.ctime,
                        tags_str,
                        e.cloud_state,
                        e.calc_size,
                        e.child_count,
                    ]);
                }
            }
            let _ = tx.commit();
        }
        if let Ok(cnt) = conn.query_row("SELECT COUNT(*) FROM entries;", [], |r| r.get::<_, i64>(0)) {
            self.cached_total.store(cnt.max(0) as usize, Ordering::Relaxed);
        }
    }

    pub fn update_folder_metrics(&self, path: &str, calc_size: i64, child_count: i64) {
        let np = norm_path(path);
        if let Ok(conn) = self.write_lock.lock() {
            let _ = conn.execute(
                "UPDATE entries SET calc_size = ?2, child_count = ?3, size = CASE WHEN ?2 >= 0 THEN ?2 ELSE size END WHERE path = ?1;",
                params![np, calc_size, child_count],
            );
        }
    }

    pub fn remove_paths(&self, paths: &[String]) {
        if paths.is_empty() {
            return;
        }
        let Ok(mut conn) = self.write_lock.lock() else {
            return;
        };
        if let Ok(tx) = conn.transaction() {
            for raw in paths {
                let np = norm_path(raw);
                let prefix = if np.ends_with('/') {
                    format!("{}%", np)
                } else {
                    format!("{}/%", np)
                };
                let _ = tx.execute(
                    "DELETE FROM entries WHERE path = ?1 OR path LIKE ?2;",
                    params![np, prefix],
                );
            }
            let _ = tx.commit();
        }
        if let Ok(cnt) = conn.query_row("SELECT COUNT(*) FROM entries;", [], |r| r.get::<_, i64>(0)) {
            self.cached_total.store(cnt.max(0) as usize, Ordering::Relaxed);
        }
    }

    fn row_to_entry(r: &rusqlite::Row<'_>, force_offline: bool) -> rusqlite::Result<FileEntryInfo> {
        let path: String = r.get(0)?;
        let parent_path: String = r.get(1)?;
        let name: String = r.get(2)?;
        let ext: String = r.get(3)?;
        let kind: String = r.get(4)?;
        let is_dir = r.get::<_, i64>(5)? != 0;
        let size: i64 = r.get(6)?;
        let mtime: f64 = r.get(7)?;
        let ctime: f64 = r.get(8)?;
        let tags_raw: String = r.get(9)?;
        let cloud_state: String = r.get(10)?;
        let calc_size: i64 = r.get(11)?;
        let child_count: i64 = r.get(12)?;
        let tags: Vec<String> = tags_raw
            .split(',')
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
        Ok(FileEntryInfo {
            kind_label: kind_label_for(is_dir, &ext),
            name,
            path,
            parent_path,
            is_dir,
            is_package: false,
            is_symlink: false,
            size,
            allocated_size: if cloud_state == "cloud_stub" { 0 } else { size },
            mtime,
            ctime,
            atime: mtime,
            ext,
            kind,
            tags,
            cloud_state,
            child_count,
            calc_size,
            is_offline: force_offline,
        })
    }

    pub fn query_recent_files(&self, limit: usize) -> Vec<FileEntryInfo> {
        let Some(conn) = self.open_read_conn() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let sql = "SELECT path, parent_path, name, ext, kind, is_dir, size, mtime, ctime, tags, cloud_state, calc_size, child_count
                   FROM entries WHERE is_dir = 0 ORDER BY mtime DESC LIMIT ?1;";
        if let Ok(mut st) = conn.prepare(sql) {
            if let Ok(rows) = st.query_map(params![limit as i64], |r| Self::row_to_entry(r, false)) {
                for item in rows.flatten() {
                    if to_os_path_buf(&item.path).exists() {
                        out.push(item);
                    }
                }
            }
        }
        out
    }

    pub fn query_by_tag(&self, tag: &str, limit: usize) -> Vec<FileEntryInfo> {
        let Some(conn) = self.open_read_conn() else {
            return Vec::new();
        };
        let pat = format!("%{}%", tag);
        let mut out = Vec::new();
        let sql = "SELECT path, parent_path, name, ext, kind, is_dir, size, mtime, ctime, tags, cloud_state, calc_size, child_count
                   FROM entries WHERE tags LIKE ?1 ORDER BY is_dir DESC, name ASC LIMIT ?2;";
        if let Ok(mut st) = conn.prepare(sql) {
            if let Ok(rows) = st.query_map(params![pat, limit as i64], |r| Self::row_to_entry(r, false)) {
                for item in rows.flatten() {
                    if item.tags.iter().any(|t| t.eq_ignore_ascii_case(tag)) {
                        out.push(item);
                    }
                }
            }
        }
        out
    }

    pub fn query_offline_directory(&self, parent: &str) -> Vec<FileEntryInfo> {
        let Some(conn) = self.open_read_conn() else {
            return Vec::new();
        };
        let np = norm_path(parent);
        let mut out = Vec::new();
        let sql = "SELECT path, parent_path, name, ext, kind, is_dir, size, mtime, ctime, tags, cloud_state, calc_size, child_count
                   FROM entries WHERE parent_path = ?1 ORDER BY is_dir DESC, name COLLATE NOCASE ASC;";
        if let Ok(mut st) = conn.prepare(sql) {
            if let Ok(rows) = st.query_map(params![np], |r| Self::row_to_entry(r, true)) {
                for item in rows.flatten() {
                    out.push(item);
                }
            }
        }
        out
    }

    pub fn search_vault(
        &self,
        query: &str,
        scope_path: Option<&str>,
        kind_filter: Option<&str>,
        ext_filter: Option<&str>,
        offline_only: bool,
        limit: usize,
    ) -> Vec<Value> {
        let Some(conn) = self.open_read_conn() else {
            return Vec::new();
        };
        let q_trim = query.trim();
        let tokens: Vec<String> = q_trim
            .split_whitespace()
            .map(|t| {
                t.chars()
                    .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                    .collect::<String>()
            })
            .filter(|t| !t.is_empty())
            .collect();

        let mut vol_map: HashMap<String, (String, String, bool)> = HashMap::new();
        if let Ok(mut vst) = conn.prepare("SELECT uuid, name, mount_path FROM volumes;") {
            if let Ok(vrows) = vst.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            }) {
                for (u, n, mp) in vrows.flatten() {
                    let online = to_os_path_buf(&mp).exists();
                    vol_map.insert(u, (n, mp, online));
                }
            }
        }

        let scope_norm = scope_path
            .map(norm_path)
            .filter(|s| !s.is_empty());
        let kind_clean = kind_filter.map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
        let ext_clean = ext_filter
            .map(|s| s.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut results = Vec::new();
        let cap = limit.clamp(1, 250);

        let push_row = |out: &mut Vec<Value>, entry: FileEntryInfo, vol_uuid: String| {
            let (vol_name, _mp, vol_online) = vol_map
                .get(&vol_uuid)
                .cloned()
                .unwrap_or_else(|| ("Local Disk".to_string(), "C:/".to_string(), to_os_path_buf(&entry.path).exists()));
            let item_online = vol_online && to_os_path_buf(&entry.path).exists();
            if offline_only && item_online {
                return;
            }
            if let Some(ref sc) = scope_norm {
                if !crate::paths::path_is_inside_ci(&entry.path, sc) {
                    return;
                }
            }
            if let Some(ref kf) = kind_clean {
                if entry.kind.to_ascii_lowercase() != *kf {
                    return;
                }
            }
            if let Some(ref ef) = ext_clean {
                if entry.ext.to_ascii_lowercase() != *ef {
                    return;
                }
            }
            let mut obj = entry.to_json();
            if let Some(m) = obj.as_object_mut() {
                m.insert("online".to_string(), Value::Bool(item_online));
                m.insert("isOnline".to_string(), Value::Bool(item_online));
                m.insert("isOffline".to_string(), Value::Bool(!item_online));
                m.insert("volumeName".to_string(), Value::String(vol_name));
                m.insert("volumeUUID".to_string(), Value::String(vol_uuid));
            }
            out.push(obj);
        };

        if !tokens.is_empty() {
            let fts_expr = tokens
                .iter()
                .map(|t| format!("\"{}\"*", t))
                .collect::<Vec<_>>()
                .join(" AND ");
            let sql = "SELECT e.path, e.parent_path, e.name, e.ext, e.kind, e.is_dir, e.size, e.mtime, e.ctime, e.tags, e.cloud_state, e.calc_size, e.child_count, e.volume_uuid
                       FROM entries_fts f
                       JOIN entries e ON e.id = f.rowid
                       WHERE entries_fts MATCH ?1
                       ORDER BY bm25(entries_fts) ASC, e.mtime DESC
                       LIMIT ?2;";
            if let Ok(mut st) = conn.prepare(sql) {
                if let Ok(rows) = st.query_map(params![fts_expr, (cap * 3) as i64], |r| {
                    Ok((Self::row_to_entry(r, false)?, r.get::<_, String>(13)?))
                }) {
                    for (entry, vu) in rows.flatten() {
                        push_row(&mut results, entry, vu);
                        if results.len() >= cap {
                            break;
                        }
                    }
                }
            }
        } else {
            let sql = "SELECT path, parent_path, name, ext, kind, is_dir, size, mtime, ctime, tags, cloud_state, calc_size, child_count, volume_uuid
                       FROM entries ORDER BY mtime DESC LIMIT ?1;";
            if let Ok(mut st) = conn.prepare(sql) {
                if let Ok(rows) = st.query_map(params![(cap * 3) as i64], |r| {
                    Ok((Self::row_to_entry(r, false)?, r.get::<_, String>(13)?))
                }) {
                    for (entry, vu) in rows.flatten() {
                        push_row(&mut results, entry, vu);
                        if results.len() >= cap {
                            break;
                        }
                    }
                }
            }
        }

        // Substring fallback if FTS token match had few results
        if results.len() < 8 && !q_trim.is_empty() {
            let like_pat = format!("%{}%", q_trim);
            let sql = "SELECT path, parent_path, name, ext, kind, is_dir, size, mtime, ctime, tags, cloud_state, calc_size, child_count, volume_uuid
                       FROM entries WHERE name LIKE ?1 ORDER BY is_dir DESC, mtime DESC LIMIT ?2;";
            if let Ok(mut st) = conn.prepare(sql) {
                if let Ok(rows) = st.query_map(params![like_pat, (cap * 2) as i64], |r| {
                    Ok((Self::row_to_entry(r, false)?, r.get::<_, String>(13)?))
                }) {
                    for (entry, vu) in rows.flatten() {
                        let already = results.iter().any(|x| {
                            x.get("path")
                                .and_then(|v| v.as_str())
                                .map(|s| s.eq_ignore_ascii_case(&entry.path))
                                .unwrap_or(false)
                        });
                        if !already {
                            push_row(&mut results, entry, vu);
                        }
                        if results.len() >= cap {
                            break;
                        }
                    }
                }
            }
        }

        results
    }

    /// Battery-conscious, EcoQoS-pinned background indexer (`0.0%` idle CPU after completion; pauses on Battery Saver!).
    pub fn start_background_crawl(
        self: &Arc<Self>,
        roots: Vec<(String, String)>, // (root_path, volume_uuid)
        force: bool,
        on_progress: Option<Arc<dyn Fn(Value) + Send + Sync>>,
    ) {
        if self.is_indexing.swap(true, Ordering::SeqCst) && !force {
            return;
        }
        let db = Arc::clone(self);
        std::thread::Builder::new()
            .name("canopy-ecoqos-indexer".to_string())
            .spawn(move || {
                crate::power::pin_current_thread_to_ecoqos();
                let mut batch: Vec<FileEntryInfo> = Vec::with_capacity(256);

                for (root_raw, vol_uuid) in roots {
                    let bat = crate::power::read_battery_snapshot();
                    if bat.on_battery_or_saver && !force {
                        // Respect laptop battery life: skip deep background drive crawls while unplugged on Battery Saver
                        continue;
                    }
                    let root_norm = norm_path(&root_raw);
                    if let Ok(mut g) = db.current_target.lock() {
                        *g = root_norm.clone();
                    }
                    if let Some(ref cb) = on_progress {
                        cb(db.status_dict());
                    }

                    let mut queue: Vec<(PathBuf, usize)> = vec![(to_os_path_buf(&root_norm), 0)];
                    let mut visited = 0usize;

                    while let Some((dir_pb, depth)) = queue.pop() {
                        if depth > 5 || visited > 18_000 {
                            break;
                        }
                        if !db.is_app_active.load(Ordering::Relaxed) {
                            std::thread::sleep(Duration::from_millis(25));
                        }
                        let Ok(rd) = fs::read_dir(&dir_pb) else {
                            continue;
                        };
                        for entry_res in rd.flatten() {
                            visited += 1;
                            let name = entry_res.file_name().to_string_lossy().to_string();
                            let low = name.to_ascii_lowercase();
                            if matches!(
                                low.as_str(),
                                "node_modules"
                                    | ".git"
                                    | "target"
                                    | ".venv"
                                    | "appdata"
                                    | "windows"
                                    | "$recycle.bin"
                                    | "system volume information"
                                    | "programdata"
                            ) {
                                continue;
                            }
                            let Ok(meta) = fs::symlink_metadata(entry_res.path()) else {
                                continue;
                            };
                            if is_hidden_entry(&name, Some(&meta)) {
                                continue;
                            }
                            let full_norm = norm_path_buf(&entry_res.path());
                            let is_dir = meta.is_dir();
                            let is_symlink = meta.file_type().is_symlink();
                            if is_dir && !is_symlink && depth < 5 {
                                queue.push((entry_res.path(), depth + 1));
                            }
                            let ext = Path::new(&name)
                                .extension()
                                .map(|e| e.to_string_lossy().to_ascii_lowercase())
                                .unwrap_or_default();
                            let cloud_state = classify_cloud_state(&full_norm, &meta).to_string();
                            let sz = if is_dir { 0 } else { meta.len() as i64 };
                            let mtime = system_time_to_f64(meta.modified());
                            let ctime = system_time_to_f64(meta.created().or_else(|_| meta.modified()));
                            batch.push(FileEntryInfo {
                                name,
                                parent_path: parent_norm_path(&full_norm),
                                path: full_norm,
                                is_dir,
                                is_package: false,
                                is_symlink,
                                size: sz,
                                allocated_size: if cloud_state == "cloud_stub" { 0 } else { sz },
                                mtime,
                                ctime,
                                atime: mtime,
                                kind: classify_kind(is_dir, &ext).to_string(),
                                kind_label: kind_label_for(is_dir, &ext),
                                ext,
                                tags: Vec::new(),
                                cloud_state,
                                child_count: -1,
                                calc_size: -1,
                                is_offline: false,
                            });
                            if batch.len() >= 250 {
                                db.upsert_entries(&batch, &vol_uuid, None);
                                batch.clear();
                                // Cooperative yield so disk I/O & CPU stay whisper-quiet
                                std::thread::sleep(Duration::from_millis(6));
                            }
                        }
                    }
                    if !batch.is_empty() {
                        db.upsert_entries(&batch, &vol_uuid, None);
                        batch.clear();
                    }
                }

                if let Ok(mut g) = db.current_target.lock() {
                    g.clear();
                }
                db.is_indexing.store(false, Ordering::SeqCst);
                if let Some(ref cb) = on_progress {
                    cb(db.status_dict());
                }
            })
            .ok();
    }
}
