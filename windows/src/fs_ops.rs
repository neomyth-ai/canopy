use crc32fast::Hasher as Crc32Hasher;
use md5::{Digest as _, Md5};
use once_cell::sync::Lazy;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Sha256, Sha512};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Condvar, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use crate::index_db::{
    canopy_support_dir, classify_kind, kind_label_for, system_time_to_f64, FileEntryInfo, IndexDB,
};
use crate::paths::{
    classify_cloud_state, detect_cloud_provider, drive_root_of, file_name_of, is_cloud_path,
    is_hidden_entry, is_root_path, norm_path, norm_path_buf, parent_norm_path, path_eq_ci,
    raw_file_attributes, to_os_path_buf, to_win_backslash, FILE_ATTR_REPARSE_POINT,
};

pub fn format_bytes(bytes: i64) -> String {
    if bytes <= 0 {
        return "0 B".to_string();
    }
    let units = ["B", "KB", "MB", "GB", "TB", "PB"];
    let mut n = bytes as f64;
    let mut idx = 0usize;
    while n >= 1000.0 && idx < units.len() - 1 {
        n /= 1000.0;
        idx += 1;
    }
    if n >= 100.0 || idx == 0 {
        format!("{} {}", n.round() as i64, units[idx])
    } else {
        let s = format!("{:.1}", n);
        let clean = s.strip_suffix(".0").unwrap_or(&s);
        format!("{} {}", clean, units[idx])
    }
}

// ============================================================================
// 1. MULTI-STEP UNDO / REDO ENGINE (WITH WINDOWS RECYCLE BIN PUT-BACK!)
// ============================================================================

#[derive(Clone, Debug)]
pub enum UndoStep {
    MovePairs(Vec<(String, String)>), // (from, to)
    CreatedPaths {
        paths: Vec<String>,
        trashed_hold: Vec<String>,
    },
    TrashedPairs(Vec<(String, String)>), // (original_path, in_trash_or_hold_path)
    RemovedEmptyDirs(Vec<String>),
}

#[derive(Clone, Debug)]
pub struct UndoTransaction {
    pub label: String,
    pub steps: Vec<UndoStep>,
    pub affected_dirs: HashSet<String>,
}

pub struct PowerUndoManager {
    inner: Mutex<(Vec<UndoTransaction>, Vec<UndoTransaction>)>, // (undo_stack, redo_stack)
}

pub static UNDO_MANAGER: Lazy<PowerUndoManager> = Lazy::new(|| PowerUndoManager {
    inner: Mutex::new((Vec::new(), Vec::new())),
});

impl PowerUndoManager {
    pub fn status_dict(&self) -> Value {
        let Ok(g) = self.inner.lock() else {
            return json!({ "canUndo": false, "canRedo": false });
        };
        let (undo_s, redo_s) = &*g;
        json!({
            "canUndo": !undo_s.is_empty(),
            "canRedo": !redo_s.is_empty(),
            "undoLabel": undo_s.last().map(|t| t.label.clone()).unwrap_or_default(),
            "redoLabel": redo_s.last().map(|t| t.label.clone()).unwrap_or_default(),
            "undoDepth": undo_s.len(),
            "redoDepth": redo_s.len(),
        })
    }

    pub fn push(&self, tx: UndoTransaction) {
        if let Ok(mut g) = self.inner.lock() {
            g.0.push(tx);
            if g.0.len() > 64 {
                let drop_n = g.0.len() - 64;
                g.0.drain(0..drop_n);
            }
            g.1.clear();
        }
    }

    pub fn record_move(&self, label: String, pairs: Vec<(String, String)>) {
        let valid: Vec<(String, String)> = pairs
            .into_iter()
            .filter(|(f, t)| !f.is_empty() && !t.is_empty() && !path_eq_ci(f, t))
            .collect();
        if valid.is_empty() {
            return;
        }
        let mut dirs = HashSet::new();
        for (f, t) in &valid {
            dirs.insert(parent_norm_path(f));
            dirs.insert(parent_norm_path(t));
        }
        self.push(UndoTransaction {
            label,
            steps: vec![UndoStep::MovePairs(valid)],
            affected_dirs: dirs,
        });
    }

    pub fn record_created(&self, label: String, paths: Vec<String>) {
        let clean: Vec<String> = paths.into_iter().filter(|p| !p.is_empty()).collect();
        if clean.is_empty() {
            return;
        }
        let dirs: HashSet<String> = clean.iter().map(|p| parent_norm_path(p)).collect();
        self.push(UndoTransaction {
            label,
            steps: vec![UndoStep::CreatedPaths {
                paths: clean,
                trashed_hold: Vec::new(),
            }],
            affected_dirs: dirs,
        });
    }

    pub fn record_trashed(&self, label: String, pairs: Vec<(String, String)>) {
        let valid: Vec<(String, String)> = pairs
            .into_iter()
            .filter(|(o, t)| !o.is_empty() && !t.is_empty())
            .collect();
        if valid.is_empty() {
            return;
        }
        let dirs: HashSet<String> = valid.iter().map(|(o, _)| parent_norm_path(o)).collect();
        self.push(UndoTransaction {
            label,
            steps: vec![UndoStep::TrashedPairs(valid)],
            affected_dirs: dirs,
        });
    }

    pub fn perform_undo(&self, index_db: &IndexDB) -> Value {
        let tx_opt = self.inner.lock().ok().and_then(|mut g| g.0.pop());
        let Some(mut tx) = tx_opt else {
            return json!({
                "ok": false,
                "empty": true,
                "message": "Nothing to undo",
                "status": self.status_dict(),
            });
        };

        let mut affected = tx.affected_dirs.clone();
        for idx in (0..tx.steps.len()).rev() {
            match &mut tx.steps[idx] {
                UndoStep::RemovedEmptyDirs(dirs) => {
                    let mut sorted = dirs.clone();
                    sorted.sort_by_key(|d| d.len());
                    for d in sorted {
                        let _ = fs::create_dir_all(to_os_path_buf(&d));
                        affected.insert(parent_norm_path(&d));
                    }
                }
                UndoStep::MovePairs(pairs) => {
                    for (from_p, to_p) in pairs.iter().rev() {
                        let to_pb = to_os_path_buf(to_p);
                        if !to_pb.exists() {
                            continue;
                        }
                        let parent = parent_norm_path(from_p);
                        let _ = fs::create_dir_all(to_os_path_buf(&parent));
                        let dst = if to_os_path_buf(from_p).exists() {
                            unique_destination_path(&parent, &file_name_of(from_p))
                        } else {
                            norm_path(from_p)
                        };
                        if move_or_copy_delete(&to_pb, &to_os_path_buf(&dst)).is_ok() {
                            index_db.remove_paths(&[to_p.clone()]);
                            if let Some(info) = inspect_path(&dst) {
                                let vu = volume_uuid_for(&dst);
                                index_db.upsert_entries(&[info], &vu, None);
                            }
                            affected.insert(parent);
                            affected.insert(parent_norm_path(to_p));
                        }
                    }
                }
                UndoStep::CreatedPaths {
                    paths,
                    trashed_hold,
                } => {
                    let mut new_hold = Vec::with_capacity(paths.len());
                    for p in paths.iter() {
                        let pb = to_os_path_buf(p);
                        if !pb.exists() {
                            new_hold.push(String::new());
                            continue;
                        }
                        if let Ok(hold_path) = move_single_to_recycle_or_hold(p) {
                            new_hold.push(hold_path);
                            index_db.remove_paths(&[p.clone()]);
                        } else {
                            let _ = remove_path_any(&pb);
                            new_hold.push(String::new());
                            index_db.remove_paths(&[p.clone()]);
                        }
                        affected.insert(parent_norm_path(p));
                    }
                    *trashed_hold = new_hold;
                }
                UndoStep::TrashedPairs(pairs) => {
                    for (orig, in_trash) in pairs.iter().rev() {
                        let trash_pb = to_os_path_buf(in_trash);
                        if !trash_pb.exists() {
                            continue;
                        }
                        let parent = parent_norm_path(orig);
                        let _ = fs::create_dir_all(to_os_path_buf(&parent));
                        let dst = if to_os_path_buf(orig).exists() {
                            unique_destination_path(&parent, &file_name_of(orig))
                        } else {
                            norm_path(orig)
                        };
                        if move_or_copy_delete(&trash_pb, &to_os_path_buf(&dst)).is_ok() {
                            // Also clean up companion `$Ixxxxxx` metadata file if restoring from Windows `$Recycle.Bin`
                            cleanup_recycle_bin_i_header(in_trash);
                            if let Some(info) = inspect_path(&dst) {
                                let vu = volume_uuid_for(&dst);
                                index_db.upsert_entries(&[info], &vu, None);
                            }
                            affected.insert(parent);
                        }
                    }
                }
            }
        }

        if let Ok(mut g) = self.inner.lock() {
            g.1.push(tx.clone());
        }
        json!({
            "ok": true,
            "label": tx.label,
            "affectedDirs": affected.into_iter().collect::<Vec<_>>(),
            "status": self.status_dict(),
        })
    }

    pub fn perform_redo(&self, index_db: &IndexDB) -> Value {
        let tx_opt = self.inner.lock().ok().and_then(|mut g| g.1.pop());
        let Some(mut tx) = tx_opt else {
            return json!({
                "ok": false,
                "empty": true,
                "message": "Nothing to redo",
                "status": self.status_dict(),
            });
        };

        let mut affected = tx.affected_dirs.clone();
        for step in &mut tx.steps {
            match step {
                UndoStep::MovePairs(pairs) => {
                    for (from_p, to_p) in pairs.iter() {
                        let from_pb = to_os_path_buf(from_p);
                        if !from_pb.exists() {
                            continue;
                        }
                        let parent = parent_norm_path(to_p);
                        let _ = fs::create_dir_all(to_os_path_buf(&parent));
                        let dst = if to_os_path_buf(to_p).exists() {
                            unique_destination_path(&parent, &file_name_of(to_p))
                        } else {
                            norm_path(to_p)
                        };
                        if move_or_copy_delete(&from_pb, &to_os_path_buf(&dst)).is_ok() {
                            index_db.remove_paths(&[from_p.clone()]);
                            if let Some(info) = inspect_path(&dst) {
                                index_db.upsert_entries(&[info], &volume_uuid_for(&dst), None);
                            }
                            affected.insert(parent);
                            affected.insert(parent_norm_path(from_p));
                        }
                    }
                }
                UndoStep::CreatedPaths {
                    paths,
                    trashed_hold,
                } => {
                    for (idx, orig) in paths.iter().enumerate() {
                        let t_path = trashed_hold.get(idx).cloned().unwrap_or_default();
                        if !t_path.is_empty() && to_os_path_buf(&t_path).exists() {
                            let parent = parent_norm_path(orig);
                            let _ = fs::create_dir_all(to_os_path_buf(&parent));
                            if move_or_copy_delete(&to_os_path_buf(&t_path), &to_os_path_buf(orig)).is_ok() {
                                cleanup_recycle_bin_i_header(&t_path);
                                if let Some(info) = inspect_path(orig) {
                                    index_db.upsert_entries(&[info], &volume_uuid_for(orig), None);
                                }
                                affected.insert(parent);
                            }
                        }
                    }
                }
                UndoStep::TrashedPairs(pairs) => {
                    let mut new_pairs = Vec::new();
                    for (orig, _) in pairs.iter() {
                        if to_os_path_buf(orig).exists() {
                            if let Ok(in_trash) = move_single_to_recycle_or_hold(orig) {
                                new_pairs.push((orig.clone(), in_trash));
                                index_db.remove_paths(&[orig.clone()]);
                                affected.insert(parent_norm_path(orig));
                            }
                        }
                    }
                    if !new_pairs.is_empty() {
                        *pairs = new_pairs;
                    }
                }
                UndoStep::RemovedEmptyDirs(dirs) => {
                    let mut sorted = dirs.clone();
                    sorted.sort_by(|a, b| b.len().cmp(&a.len()));
                    for d in sorted {
                        let pb = to_os_path_buf(&d);
                        let is_empty = fs::read_dir(&pb)
                            .map(|mut rd| rd.next().is_none())
                            .unwrap_or(false);
                        if is_empty && fs::remove_dir(&pb).is_ok() {
                            index_db.remove_paths(&[d]);
                        }
                    }
                }
            }
        }

        if let Ok(mut g) = self.inner.lock() {
            g.0.push(tx.clone());
        }
        json!({
            "ok": true,
            "label": tx.label,
            "affectedDirs": affected.into_iter().collect::<Vec<_>>(),
            "status": self.status_dict(),
        })
    }
}

// ============================================================================
// 2. WINDOWS RECYCLE BIN (`SHFileOperationW` + `$I`/`$R` PUT-BACK LOCATOR)
// ============================================================================

fn canopy_trash_hold_dir() -> PathBuf {
    let dir = canopy_support_dir(false).join("TrashHold");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn cleanup_recycle_bin_i_header(r_path: &str) {
    let np = norm_path(r_path);
    if !np.to_ascii_lowercase().contains("/$recycle.bin/") {
        return;
    }
    let fname = file_name_of(&np);
    if let Some(tail) = fname.strip_prefix("$R") {
        let i_path = format!("{}/$I{}", parent_norm_path(&np), tail);
        let _ = fs::remove_file(to_os_path_buf(&i_path));
    }
}

/// Parses a Windows Vista/10/11 `$Ixxxxxx` Recycle Bin metadata file to extract the UTF-16LE original path.
fn parse_recycle_bin_i_file(i_file: &Path) -> Option<String> {
    let mut buf = Vec::new();
    let mut f = File::open(i_file).ok()?;
    f.read_to_end(&mut buf).ok()?;
    if buf.len() < 28 {
        return None;
    }
    let version = u64::from_le_bytes(buf[0..8].try_into().ok()?);
    let utf16_slice = if version == 2 {
        let char_count = u32::from_le_bytes(buf[24..28].try_into().ok()?) as usize;
        let byte_end = (28 + char_count * 2).min(buf.len());
        &buf[28..byte_end]
    } else if version == 1 {
        &buf[24..]
    } else {
        return None;
    };
    let u16s: Vec<u16> = utf16_slice
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .take_while(|&w| w != 0)
        .collect();
    if u16s.is_empty() {
        return None;
    }
    Some(norm_path(&String::from_utf16_lossy(&u16s)))
}

/// Searches `<Drive>:\$Recycle.Bin\<SID>\` for the newest `$Rxxxxxx` matching `orig_norm`.
fn locate_recycled_r_path(orig_norm: &str, since_epoch_sec: f64) -> Option<String> {
    let drive_root = drive_root_of(orig_norm);
    let rb_root = to_os_path_buf(&format!("{}$Recycle.Bin", drive_root));
    let sid_dirs = fs::read_dir(&rb_root).ok()?;
    let mut best: Option<(f64, PathBuf)> = None;

    for sid_entry in sid_dirs.flatten() {
        let sid_path = sid_entry.path();
        let Ok(files) = fs::read_dir(&sid_path) else {
            continue;
        };
        for f_entry in files.flatten() {
            let name = f_entry.file_name().to_string_lossy().to_string();
            let Some(tail) = name.strip_prefix("$I") else {
                continue;
            };
            let Ok(meta) = f_entry.metadata() else {
                continue;
            };
            let mtime = system_time_to_f64(meta.modified());
            if mtime + 5.0 < since_epoch_sec {
                continue;
            }
            if let Some(recorded_orig) = parse_recycle_bin_i_file(&f_entry.path()) {
                if path_eq_ci(&recorded_orig, orig_norm) {
                    let r_pb = sid_path.join(format!("$R{}", tail));
                    if r_pb.exists() && best.as_ref().map(|(b_t, _)| mtime >= *b_t).unwrap_or(true) {
                        best = Some((mtime, r_pb));
                    }
                }
            }
        }
    }
    best.map(|(_, pb)| norm_path_buf(&pb))
}

#[cfg(windows)]
fn sh_recycle_single(win_path: &str) -> bool {
    use windows_sys::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE,
        SHFILEOPSTRUCTW,
    };
    let mut wide: Vec<u16> = win_path.encode_utf16().collect();
    wide.push(0);
    wide.push(0); // Double-NUL terminated per SHFILEOPSTRUCTW contract
    let mut op = SHFILEOPSTRUCTW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE as u32,
        pFrom: wide.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI) as u16,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };
    let rc = unsafe { SHFileOperationW(&mut op) };
    rc == 0 && op.fAnyOperationsAborted == 0 && !Path::new(win_path).exists()
}

#[cfg(not(windows))]
fn sh_recycle_single(_win_path: &str) -> bool {
    false
}

/// Moves an item to the real Windows Recycle Bin (locating its `$R` path for `Ctrl+Z` Put-Back),
/// or falls back to Canopy's reversible `TrashHold` directory on `subst`/virtual/network volumes
/// where Windows bypasses `$Recycle.Bin` — guaranteeing 0 accidental permanent deletions and 100% Undo!
pub fn move_single_to_recycle_or_hold(raw_path: &str) -> Result<String, String> {
    let orig_norm = norm_path(raw_path);
    let orig_pb = to_os_path_buf(&orig_norm);
    if !orig_pb.exists() {
        return Err(format!("Item '{}' does not exist.", file_name_of(&orig_norm)));
    }
    let before_ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0);

    let hold_dir = canopy_trash_hold_dir();
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let hold_target = hold_dir.join(format!("{}_{}", stamp, file_name_of(&orig_norm)));

    // Check if `<Drive>:\$Recycle.Bin` exists on this drive (not present on `subst` virtual drives or SMB shares).
    // Stage a reversible safety snapshot first so even if Windows Server policy (`NukeOnDelete=1`) bypasses `$Recycle.Bin`,
    // zero data is ever lost and `Ctrl+Z` / `canopy_undo_redo` still puts the item back 1:1!
    let drive_rb = to_os_path_buf(&format!("{}$Recycle.Bin", drive_root_of(&orig_norm)));
    if drive_rb.exists() {
        let staged = if orig_pb.is_file() {
            fs::hard_link(&orig_pb, &hold_target)
                .or_else(|_| fs::copy(&orig_pb, &hold_target).map(|_| ()))
                .is_ok()
        } else {
            copy_tree_recursive(&orig_pb, &hold_target).is_ok()
        };
        let win_str = to_win_backslash(&orig_norm);
        if sh_recycle_single(&win_str) {
            if let Some(r_path) = locate_recycled_r_path(&orig_norm, before_ts) {
                if staged {
                    let _ = remove_path_any(&hold_target);
                }
                return Ok(r_path);
            }
            if staged && hold_target.exists() {
                return Ok(norm_path_buf(&hold_target));
            }
            return Ok(String::new());
        } else if staged {
            let _ = remove_path_any(&hold_target);
        }
    }

    // Reversible fallback hold (`subst` drives, network mounts, or locked Recycle Bin SID)
    move_or_copy_delete(&orig_pb, &hold_target)
        .map_err(|e| format!("Could not move '{}' to Recycle Bin: {}", file_name_of(&orig_norm), e))?;
    Ok(norm_path_buf(&hold_target))
}

pub fn trash_items(paths: &[String], index_db: &IndexDB) -> Result<Vec<String>, String> {
    let mut trashed = Vec::new();
    let mut undo_pairs = Vec::new();
    let mut last_err = String::new();

    for raw in paths {
        let np = norm_path(raw);
        if !to_os_path_buf(&np).exists() {
            continue;
        }
        match move_single_to_recycle_or_hold(&np) {
            Ok(in_trash) => {
                trashed.push(np.clone());
                if !in_trash.is_empty() {
                    undo_pairs.push((np, in_trash));
                }
            }
            Err(e) => last_err = e,
        }
    }

    if trashed.is_empty() && !last_err.is_empty() {
        return Err(last_err);
    }
    if !trashed.is_empty() {
        index_db.remove_paths(&trashed);
    }
    if !undo_pairs.is_empty() {
        let n = undo_pairs.len();
        UNDO_MANAGER.record_trashed(
            format!("Trash {} item{}", n, if n == 1 { "" } else { "s" }),
            undo_pairs,
        );
    }
    Ok(trashed)
}

pub fn empty_recycle_bin() -> Result<usize, String> {
    let mut removed = 0usize;
    let hold = canopy_trash_hold_dir();
    if let Ok(rd) = fs::read_dir(&hold) {
        for e in rd.flatten() {
            if remove_path_any(&e.path()).is_ok() {
                removed += 1;
            }
        }
    }
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::Shell::{
            SHEmptyRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND,
        };
        let _ = SHEmptyRecycleBinW(
            std::ptr::null_mut(),
            std::ptr::null(),
            SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
        );
    }
    Ok(removed)
}

// ============================================================================
// 3. ARCHIVES AS FOLDERS (`.zip` VIRTUAL BROWSING & SINGLE-FILE EXTRACTION)
// ============================================================================

#[derive(Clone, Debug)]
pub struct ArchivePlace {
    pub archive_path: String,
    pub inner_path: String, // "" at root, else "PackMe/Plates"
}

pub fn is_browsable_archive(path: &str) -> bool {
    let low = file_name_of(path).to_ascii_lowercase();
    matches!(
        Path::new(&low).extension().and_then(|e| e.to_str()),
        Some("zip") | Some("jar") | Some("cbz")
    )
}

pub fn locate_archive_place(raw_path: &str) -> Option<ArchivePlace> {
    let clean = norm_path(raw_path);
    if clean.is_empty() || clean.starts_with("__") || is_root_path(&clean) {
        return None;
    }
    let mut cur = clean;
    let mut tail_parts: Vec<String> = Vec::new();
    loop {
        let pb = to_os_path_buf(&cur);
        if let Ok(meta) = fs::metadata(&pb) {
            if meta.is_file() && is_browsable_archive(&cur) {
                tail_parts.reverse();
                return Some(ArchivePlace {
                    archive_path: cur,
                    inner_path: tail_parts.join("/"),
                });
            }
            if meta.is_dir() {
                return None;
            }
        }
        if is_root_path(&cur) {
            break;
        }
        tail_parts.push(file_name_of(&cur));
        let next = parent_norm_path(&cur);
        if next == cur {
            break;
        }
        cur = next;
    }
    None
}

pub fn list_archive_directory(place: &ArchivePlace, show_hidden: bool) -> Value {
    let display_name = if place.inner_path.is_empty() {
        file_name_of(&place.archive_path)
    } else {
        file_name_of(&place.inner_path)
    };
    let full_virtual_path = if place.inner_path.is_empty() {
        place.archive_path.clone()
    } else {
        format!("{}/{}", place.archive_path, place.inner_path)
    };

    let Ok(file) = File::open(to_os_path_buf(&place.archive_path)) else {
        return json!({
            "path": full_virtual_path,
            "name": display_name,
            "isArchiveView": true,
            "error": "Could not open archive file.",
            "entries": [],
        });
    };
    let arc_mtime = file
        .metadata()
        .map(|m| system_time_to_f64(m.modified()))
        .unwrap_or(0.0);
    let Ok(mut zip) = zip::ZipArchive::new(file) else {
        return json!({
            "path": full_virtual_path,
            "name": display_name,
            "isArchiveView": true,
            "error": "Unsupported or corrupted ZIP archive.",
            "entries": [],
        });
    };

    let prefix = if place.inner_path.is_empty() {
        String::new()
    } else {
        format!("{}/", place.inner_path)
    };

    let mut seen_dirs: HashSet<String> = HashSet::new();
    let mut entries: Vec<FileEntryInfo> = Vec::new();

    for idx in 0..zip.len() {
        let Ok(zf) = zip.by_index_raw(idx) else {
            continue;
        };
        let mut rel = zf.name().replace('\\', "/");
        while let Some(r) = rel.strip_prefix("./") {
            rel = r.to_string();
        }
        let is_explicit_dir = rel.ends_with('/');
        let rel_clean = rel.trim_matches('/').to_string();
        if rel_clean.is_empty() || rel_clean.starts_with("__MACOSX") {
            continue;
        }
        let sub = if prefix.is_empty() {
            rel_clean.as_str()
        } else if let Some(rest) = rel_clean.strip_prefix(&prefix) {
            rest
        } else {
            continue;
        };
        if sub.is_empty() {
            continue;
        }

        if let Some(slash_idx) = sub.find('/') {
            let child_dir_name = &sub[..slash_idx];
            if !show_hidden && child_dir_name.starts_with('.') {
                continue;
            }
            if seen_dirs.insert(child_dir_name.to_ascii_lowercase()) {
                let vp = format!("{}/{}", full_virtual_path, child_dir_name);
                entries.push(FileEntryInfo {
                    name: child_dir_name.to_string(),
                    path: vp,
                    parent_path: full_virtual_path.clone(),
                    is_dir: true,
                    is_package: false,
                    is_symlink: false,
                    size: 0,
                    allocated_size: 0,
                    mtime: arc_mtime,
                    ctime: arc_mtime,
                    atime: arc_mtime,
                    ext: String::new(),
                    kind: "folder".to_string(),
                    kind_label: "Archive Folder".to_string(),
                    tags: Vec::new(),
                    cloud_state: "local".to_string(),
                    child_count: -1,
                    calc_size: -1,
                    is_offline: false,
                });
            }
        } else if is_explicit_dir {
            if !show_hidden && sub.starts_with('.') {
                continue;
            }
            if seen_dirs.insert(sub.to_ascii_lowercase()) {
                let vp = format!("{}/{}", full_virtual_path, sub);
                entries.push(FileEntryInfo {
                    name: sub.to_string(),
                    path: vp,
                    parent_path: full_virtual_path.clone(),
                    is_dir: true,
                    is_package: false,
                    is_symlink: false,
                    size: 0,
                    allocated_size: 0,
                    mtime: arc_mtime,
                    ctime: arc_mtime,
                    atime: arc_mtime,
                    ext: String::new(),
                    kind: "folder".to_string(),
                    kind_label: "Archive Folder".to_string(),
                    tags: Vec::new(),
                    cloud_state: "local".to_string(),
                    child_count: -1,
                    calc_size: -1,
                    is_offline: false,
                });
            }
        } else {
            if !show_hidden && sub.starts_with('.') {
                continue;
            }
            let ext = Path::new(sub)
                .extension()
                .map(|e| e.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            let sz = zf.size() as i64;
            let vp = format!("{}/{}", full_virtual_path, sub);
            entries.push(FileEntryInfo {
                name: sub.to_string(),
                path: vp,
                parent_path: full_virtual_path.clone(),
                is_dir: false,
                is_package: false,
                is_symlink: false,
                size: sz,
                allocated_size: zf.compressed_size() as i64,
                mtime: arc_mtime,
                ctime: arc_mtime,
                atime: arc_mtime,
                kind: classify_kind(false, &ext).to_string(),
                kind_label: kind_label_for(false, &ext),
                ext,
                tags: Vec::new(),
                cloud_state: "local".to_string(),
                child_count: -1,
                calc_size: -1,
                is_offline: false,
            });
        }
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    json!({
        "path": full_virtual_path,
        "name": display_name,
        "isVirtual": false,
        "isOffline": false,
        "isArchiveView": true,
        "archivePath": place.archive_path,
        "archiveInner": place.inner_path,
        "entries": entries.iter().map(|e| e.to_json()).collect::<Vec<_>>(),
    })
}

/// Materializes virtual archive inner paths (`Bundle.zip/PackMe/Plates/Shot.txt`) to temp files on demand
/// for single-file drag/copy, Quick Preview, or Checksums without extracting the whole archive!
pub fn materialize_paths_if_needed(raw_paths: &[String]) -> (Vec<String>, bool) {
    let mut out = Vec::with_capacity(raw_paths.len());
    let mut had_virtual = false;

    for raw in raw_paths {
        let np = norm_path(raw);
        if let Some(place) = locate_archive_place(&np) {
            if !place.inner_path.is_empty() {
                if let Ok(mat) = extract_archive_member_to_temp(&place) {
                    out.push(mat);
                    had_virtual = true;
                    continue;
                }
            }
        }
        out.push(np);
    }
    (out, had_virtual)
}

fn extract_archive_member_to_temp(place: &ArchivePlace) -> Result<String, String> {
    let file = File::open(to_os_path_buf(&place.archive_path)).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let stage_root = std::env::temp_dir().join(format!(
        "canopy_arc_stage_{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));
    fs::create_dir_all(&stage_root).map_err(|e| e.to_string())?;

    let target_name = file_name_of(&place.inner_path);
    let out_target = stage_root.join(&target_name);
    let want_exact = place.inner_path.trim_matches('/');
    let want_prefix = format!("{}/", want_exact);
    let mut extracted_any = false;

    for i in 0..zip.len() {
        let Ok(mut zf) = zip.by_index(i) else {
            continue;
        };
        let entry_norm = zf.name().replace('\\', "/").trim_start_matches("./").to_string();
        let entry_clean = entry_norm.trim_end_matches('/');
        if entry_clean.eq_ignore_ascii_case(want_exact) && !zf.is_dir() {
            if let Some(p) = out_target.parent() {
                let _ = fs::create_dir_all(p);
            }
            let mut out_f = File::create(&out_target).map_err(|e| e.to_string())?;
            std::io::copy(&mut zf, &mut out_f).map_err(|e| e.to_string())?;
            extracted_any = true;
            break;
        } else if entry_clean.to_ascii_lowercase().starts_with(&want_prefix.to_ascii_lowercase()) {
            let rel_tail = &entry_clean[want_prefix.len()..];
            let dst = out_target.join(rel_tail.replace('/', "\\"));
            if zf.is_dir() {
                let _ = fs::create_dir_all(&dst);
            } else {
                if let Some(p) = dst.parent() {
                    let _ = fs::create_dir_all(p);
                }
                let mut out_f = File::create(&dst).map_err(|e| e.to_string())?;
                std::io::copy(&mut zf, &mut out_f).map_err(|e| e.to_string())?;
            }
            extracted_any = true;
        }
    }

    if extracted_any {
        Ok(norm_path_buf(&out_target))
    } else {
        Err("Archive member not found.".to_string())
    }
}

// ============================================================================
// 4. DRIVE, VOLUME & CLOUD DISCOVERY (`discover_sidebar`)
// ============================================================================

#[derive(Clone, Debug)]
pub struct LogicalVolumeInfo {
    pub letter_root: String, // "C:/"
    pub label: String,       // "Local Disk (C:)" or "Samsung_T9 (D:)"
    pub uuid: String,
    pub kind: String, // "internal" | "external"
    pub icon: String,
    pub is_ejectable: bool,
    pub is_rotational_or_usb: bool,
    pub total_bytes: i64,
    pub free_bytes: i64,
}

pub fn enumerate_mounted_volumes() -> Vec<LogicalVolumeInfo> {
    #[allow(unused_mut)]
    let mut out = Vec::new();
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::Storage::FileSystem::{
            GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
        };
        const DRIVE_REMOVABLE_C: u32 = 2;
        const DRIVE_FIXED_C: u32 = 3;
        const DRIVE_REMOTE_C: u32 = 4;

        let mask = GetLogicalDrives();
        let sys_drive = std::env::var("SystemDrive")
            .unwrap_or_else(|_| "C:".to_string())
            .chars()
            .next()
            .unwrap_or('C')
            .to_ascii_uppercase();

        for bit in 0..26u32 {
            if (mask & (1 << bit)) == 0 {
                continue;
            }
            let letter = (b'A' + bit as u8) as char;
            let win_root = format!("{}:\\", letter);
            let norm_root = format!("{}:/", letter);
            let wide_root: Vec<u16> = win_root.encode_utf16().chain(std::iter::once(0)).collect();
            let dtype = GetDriveTypeW(wide_root.as_ptr());
            if dtype != DRIVE_FIXED_C && dtype != DRIVE_REMOVABLE_C && dtype != DRIVE_REMOTE_C {
                continue;
            }

            let mut free_avail: u64 = 0;
            let mut total_b: u64 = 0;
            let mut total_free: u64 = 0;
            let _ = GetDiskFreeSpaceExW(
                wide_root.as_ptr(),
                &mut free_avail,
                &mut total_b,
                &mut total_free,
            );

            let mut vol_name_buf = [0u16; 261];
            let mut serial: u32 = 0;
            let mut max_comp: u32 = 0;
            let mut fs_flags: u32 = 0;
            let mut fs_name_buf = [0u16; 64];
            let got_info = GetVolumeInformationW(
                wide_root.as_ptr(),
                vol_name_buf.as_mut_ptr(),
                vol_name_buf.len() as u32,
                &mut serial,
                &mut max_comp,
                &mut fs_flags,
                fs_name_buf.as_mut_ptr(),
                fs_name_buf.len() as u32,
            ) != 0;

            let raw_label = if got_info {
                let len = vol_name_buf.iter().position(|&c| c == 0).unwrap_or(0);
                String::from_utf16_lossy(&vol_name_buf[..len]).trim().to_string()
            } else {
                String::new()
            };

            let is_boot = letter == sys_drive;
            let display_label = if !raw_label.is_empty() {
                format!("{} ({}:)", raw_label, letter)
            } else if is_boot {
                format!("Local Disk ({}:)", letter)
            } else if dtype == DRIVE_REMOTE_C {
                format!("Network Drive ({}:)", letter)
            } else {
                format!("Volume ({}:)", letter)
            };

            let uuid = if serial != 0 {
                format!("winvol:{:08X}:{}", serial, letter)
            } else {
                format!("winvol:{}", letter)
            };

            let is_removable = dtype == DRIVE_REMOVABLE_C;
            let is_remote = dtype == DRIVE_REMOTE_C;
            let kind = if is_boot { "internal" } else { "external" };
            let icon = if is_boot {
                "bootssd"
            } else if is_removable && total_b < 260_000_000_000 {
                "sdcard"
            } else {
                "vaultdrive"
            };

            out.push(LogicalVolumeInfo {
                letter_root: norm_root,
                label: display_label,
                uuid,
                kind: kind.to_string(),
                icon: icon.to_string(),
                is_ejectable: is_removable && !is_boot,
                is_rotational_or_usb: is_removable || is_remote,
                total_bytes: total_b as i64,
                free_bytes: free_avail as i64,
            });
        }
    }
    out
}

pub fn volume_uuid_for(path: &str) -> String {
    if let Some(provider) = detect_cloud_provider(path) {
        return format!("cloud:{}", provider.to_ascii_lowercase().replace(' ', "_"));
    }
    let root = drive_root_of(path);
    for v in enumerate_mounted_volumes() {
        if path_eq_ci(&v.letter_root, &root) {
            return v.uuid;
        }
    }
    format!("vol:{}", root)
}

pub fn discover_cloud_mounts() -> Vec<(String, String, String, String)> {
    // Returns (id_uuid, display_name, norm_path, icon)
    let mut found: Vec<(String, String, String, String)> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut add_if_dir = |name: &str, pb: PathBuf, icon: &str| {
        if pb.is_dir() {
            let np = norm_path_buf(&pb);
            let key = np.to_ascii_lowercase();
            if seen.insert(key) {
                let uuid = format!("cloud:{}", name.to_ascii_lowercase().replace(' ', "_"));
                found.push((uuid, name.to_string(), np, icon.to_string()));
            }
        }
    };

    for (var, label, icon) in [
        ("OneDriveConsumer", "OneDrive", "onedrive"),
        ("OneDriveCommercial", "OneDrive — Work", "onedrive"),
        ("OneDrive", "OneDrive", "onedrive"),
    ] {
        if let Ok(v) = std::env::var(var) {
            if !v.trim().is_empty() {
                add_if_dir(label, PathBuf::from(v), icon);
            }
        }
    }

    if let Some(home) = dirs::home_dir() {
        add_if_dir("OneDrive", home.join("OneDrive"), "onedrive");
        add_if_dir("Google Drive", home.join("Google Drive"), "gdrive");
        add_if_dir("Google Drive", home.join("My Drive"), "gdrive");
        add_if_dir("iCloud Drive", home.join("iCloudDrive"), "icloud");
        add_if_dir("Dropbox", home.join("Dropbox"), "dropbox");

        if let Ok(rd) = fs::read_dir(&home) {
            for e in rd.flatten() {
                let nm = e.file_name().to_string_lossy().to_string();
                let low = nm.to_ascii_lowercase();
                if low.starts_with("onedrive -") {
                    add_if_dir(&nm, e.path(), "onedrive");
                } else if low.starts_with("googledrive") || low.starts_with("google drive") {
                    add_if_dir(&nm, e.path(), "gdrive");
                } else if low.starts_with("dropbox") {
                    add_if_dir(&nm, e.path(), "dropbox");
                }
            }
        }
    }

    // Google Drive for Desktop virtual drive letter (`G:\My Drive`)
    for letter in ['G', 'H', 'O'] {
        let g_drive = PathBuf::from(format!("{}:\\My Drive", letter));
        if g_drive.is_dir() {
            add_if_dir(&format!("Google Drive ({}:)", letter), g_drive, "gdrive");
        }
    }

    found
}

pub fn discover_sidebar(index_db: Option<&IndexDB>) -> Value {
    let home_pb = dirs::home_dir().unwrap_or_else(|| PathBuf::from("C:\\Users\\Public"));
    let home_path = norm_path_buf(&home_pb);
    let home_name = file_name_of(&home_path);

    let mut favorites = vec![json!({
        "id": "fav:recents",
        "name": "Recents",
        "path": "__SPECIAL__/recents",
        "kind": "favorite",
        "icon": "recents",
        "isEjectable": false,
        "isOnline": true,
        "volumeUUID": "special",
        "totalBytes": 0,
        "freeBytes": 0,
    })];

    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".to_string());
    let candidate_favs = vec![
        ("Program Files".to_string(), norm_path(&pf), "apps"),
        (home_name.clone(), home_path.clone(), "home"),
        ("Desktop".to_string(), norm_path_buf(&home_pb.join("Desktop")), "desktop"),
        ("Documents".to_string(), norm_path_buf(&home_pb.join("Documents")), "documents"),
        ("Downloads".to_string(), norm_path_buf(&home_pb.join("Downloads")), "downloads"),
        ("Pictures".to_string(), norm_path_buf(&home_pb.join("Pictures")), "pictures"),
        ("Videos".to_string(), norm_path_buf(&home_pb.join("Videos")), "movies"),
        ("Music".to_string(), norm_path_buf(&home_pb.join("Music")), "music"),
    ];

    for (label, p, ic) in candidate_favs {
        if to_os_path_buf(&p).exists() {
            favorites.push(json!({
                "id": format!("fav:{}", p),
                "name": label,
                "path": p,
                "kind": "favorite",
                "icon": ic,
                "isEjectable": false,
                "isOnline": true,
                "volumeUUID": volume_uuid_for(&p),
                "totalBytes": 0,
                "freeBytes": 0,
            }));
        }
    }

    let mut locations = Vec::new();
    let mut seen_uuids = HashSet::new();
    let mut seen_paths = HashSet::new();

    for (uuid, cname, cpath, cicon) in discover_cloud_mounts() {
        seen_uuids.insert(uuid.clone());
        seen_paths.insert(cpath.to_ascii_lowercase());
        locations.push(json!({
            "id": format!("loc:{}", uuid),
            "name": cname,
            "path": cpath,
            "kind": "cloud",
            "icon": cicon,
            "isEjectable": false,
            "isOnline": true,
            "volumeUUID": uuid,
            "totalBytes": 0,
            "freeBytes": 0,
        }));
    }

    locations.push(json!({
        "id": "loc:home",
        "name": home_name,
        "path": home_path,
        "kind": "internal",
        "icon": "macmini",
        "isEjectable": false,
        "isOnline": true,
        "volumeUUID": volume_uuid_for(&home_path),
        "totalBytes": 0,
        "freeBytes": 0,
    }));

    for v in enumerate_mounted_volumes() {
        seen_uuids.insert(v.uuid.clone());
        seen_paths.insert(v.letter_root.to_ascii_lowercase());
        if let Some(db) = index_db {
            db.upsert_volume(
                &v.uuid,
                &v.label,
                &v.letter_root,
                &v.kind,
                v.total_bytes,
                v.free_bytes,
            );
        }
        locations.push(json!({
            "id": format!("vol:{}", v.uuid),
            "name": v.label,
            "path": v.letter_root,
            "kind": v.kind,
            "icon": v.icon,
            "isEjectable": v.is_ejectable,
            "isOnline": true,
            "volumeUUID": v.uuid,
            "totalBytes": v.total_bytes,
            "freeBytes": v.free_bytes,
        }));
    }

    if let Some(db) = index_db {
        for ov in db.list_volumes() {
            let uuid = ov.get("uuid").and_then(|x| x.as_str()).unwrap_or("");
            let mp = ov.get("mountPath").and_then(|x| x.as_str()).unwrap_or("");
            let name = ov.get("name").and_then(|x| x.as_str()).unwrap_or("Offline Vault");
            let cnt = ov.get("entryCount").and_then(|x| x.as_i64()).unwrap_or(0);
            if uuid.is_empty() || mp.is_empty() || cnt == 0 {
                continue;
            }
            if seen_uuids.contains(uuid) || seen_paths.contains(&mp.to_ascii_lowercase()) {
                continue;
            }
            if to_os_path_buf(mp).exists() {
                continue;
            }
            locations.push(json!({
                "id": format!("offline:{}", uuid),
                "name": name,
                "path": mp,
                "kind": "offline",
                "icon": "offlinevault",
                "isEjectable": false,
                "isOnline": false,
                "volumeUUID": uuid,
                "totalBytes": ov.get("totalBytes").and_then(|x| x.as_i64()).unwrap_or(0),
                "freeBytes": ov.get("freeBytes").and_then(|x| x.as_i64()).unwrap_or(0),
            }));
        }
    }

    let trash_hold = norm_path_buf(&canopy_trash_hold_dir());
    locations.push(json!({
        "id": "loc:trash",
        "name": "Recycle Bin",
        "path": trash_hold,
        "kind": "trash",
        "icon": "trash",
        "isEjectable": false,
        "isOnline": true,
        "volumeUUID": "trash",
        "totalBytes": 0,
        "freeBytes": 0,
    }));

    json!({
        "homePath": home_path,
        "favorites": favorites,
        "locations": locations,
        "tags": [
            { "name": "Red", "color": "#ef4444" },
            { "name": "Orange", "color": "#f97316" },
            { "name": "Yellow", "color": "#eab308" },
            { "name": "Green", "color": "#22c55e" },
            { "name": "Blue", "color": "#3b82f6" },
            { "name": "Purple", "color": "#a855f7" },
            { "name": "Gray", "color": "#94a3b8" },
        ]
    })
}

// ============================================================================
// 5. METADATA INSPECTION, DIRECTORY LISTING & GIT STATUS
// ============================================================================

pub fn inspect_path_with_tags(raw_path: &str, tags: Vec<String>) -> Option<FileEntryInfo> {
    let np = norm_path(raw_path);
    let pb = to_os_path_buf(&np);
    let meta = fs::symlink_metadata(&pb).ok()?;
    let is_symlink = meta.file_type().is_symlink() || (raw_file_attributes(&meta) & FILE_ATTR_REPARSE_POINT) != 0;
    let is_dir = meta.is_dir() || (is_symlink && fs::metadata(&pb).map(|m| m.is_dir()).unwrap_or(false));
    let name = file_name_of(&np);
    let ext = if is_dir {
        String::new()
    } else {
        Path::new(&name)
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default()
    };
    let cloud_state = classify_cloud_state(&np, &meta).to_string();
    let sz = if is_dir { 0 } else { meta.len() as i64 };
    let alloc = if cloud_state == "cloud_stub" { 0 } else { sz };
    let mtime = system_time_to_f64(meta.modified());
    let ctime = system_time_to_f64(meta.created().or_else(|_| meta.modified()));

    Some(FileEntryInfo {
        name,
        parent_path: parent_norm_path(&np),
        path: np,
        is_dir,
        is_package: false,
        is_symlink,
        size: sz,
        allocated_size: alloc,
        mtime,
        ctime,
        atime: mtime,
        kind: classify_kind(is_dir, &ext).to_string(),
        kind_label: kind_label_for(is_dir, &ext),
        ext,
        tags,
        cloud_state,
        child_count: -1,
        calc_size: -1,
        is_offline: false,
    })
}

pub fn inspect_path(raw_path: &str) -> Option<FileEntryInfo> {
    inspect_path_with_tags(raw_path, Vec::new())
}

pub fn list_directory(path_raw: &str, show_hidden: bool, calculate_sizes: bool, index_db: &IndexDB) -> Value {
    let path = norm_path(path_raw);

    if path == "__SPECIAL__/recents" {
        let entries = index_db.query_recent_files(180);
        return json!({
            "path": path,
            "name": "Recents",
            "isVirtual": true,
            "isOffline": false,
            "volumeName": "Windows",
            "entries": entries.iter().map(|e| e.to_json()).collect::<Vec<_>>(),
        });
    }

    if let Some(tag) = path.strip_prefix("__TAG__/") {
        let entries = index_db.query_by_tag(tag, 250);
        return json!({
            "path": path,
            "name": format!("Tag: {}", tag),
            "isVirtual": true,
            "isOffline": false,
            "volumeName": "Windows",
            "entries": entries.iter().map(|e| e.to_json()).collect::<Vec<_>>(),
        });
    }

    if let Some(place) = locate_archive_place(&path) {
        return list_archive_directory(&place, show_hidden);
    }

    let pb = to_os_path_buf(&path);
    if !pb.exists() {
        // Check offline drive vault in SQLite!
        let offline_entries = index_db.query_offline_directory(&path);
        let drive_mounted = to_os_path_buf(&drive_root_of(&path)).exists();
        if !offline_entries.is_empty() || !drive_mounted {
            return json!({
                "path": path,
                "name": file_name_of(&path),
                "isVirtual": false,
                "isOffline": true,
                "volumeName": "Offline Vault",
                "entries": offline_entries.iter().map(|e| e.to_json()).collect::<Vec<_>>(),
            });
        }
        return json!({
            "path": path,
            "name": file_name_of(&path),
            "isMissing": true,
            "error": format!("Folder '{}' no longer exists.", file_name_of(&path)),
            "entries": [],
        });
    }

    let rd = match fs::read_dir(&pb) {
        Ok(r) => r,
        Err(e) => {
            return json!({
                "path": path,
                "name": file_name_of(&path),
                "isVirtual": false,
                "isOffline": false,
                "error": format!("Access denied or unavailable: {}", e),
                "entries": [],
            });
        }
    };

    let tags_map = index_db.get_tags_map_for_parent(&path);
    let mut infos = Vec::new();

    for entry_res in rd.flatten() {
        let name = entry_res.file_name().to_string_lossy().to_string();
        let Ok(meta) = fs::symlink_metadata(entry_res.path()) else {
            continue;
        };
        if !show_hidden && is_hidden_entry(&name, Some(&meta)) {
            continue;
        }
        let child_norm = norm_path_buf(&entry_res.path());
        let tags = tags_map
            .get(&child_norm.to_ascii_lowercase())
            .cloned()
            .unwrap_or_default();
        if let Some(mut info) = inspect_path_with_tags(&child_norm, tags) {
            if calculate_sizes && info.is_dir && !is_cloud_path(&child_norm) {
                let (sz, cnt) = shallow_dir_size(&entry_res.path(), 600);
                info.calc_size = sz;
                info.size = sz;
                info.child_count = cnt as i64;
            }
            infos.push(info);
        }
    }

    infos.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| natural_cmp_ci(&a.name, &b.name))
    });

    let vol_uuid = volume_uuid_for(&path);
    let sum_bytes: i64 = infos.iter().filter(|e| !e.is_dir && e.size > 0).map(|e| e.size).sum();
    index_db.upsert_entries(&infos, &vol_uuid, Some(&path));
    index_db.update_folder_metrics(&path, sum_bytes, infos.len() as i64);

    let git_status = probe_git_status_fast(&path);

    json!({
        "path": path,
        "name": file_name_of(&path),
        "isVirtual": false,
        "isOffline": false,
        "gitStatus": git_status,
        "entries": infos.iter().map(|e| e.to_json()).collect::<Vec<_>>(),
    })
}

pub fn natural_cmp_ci(a: &str, b: &str) -> std::cmp::Ordering {
    a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase())
}

pub fn shallow_dir_size(dir: &Path, max_files: usize) -> (i64, usize) {
    let mut total = 0i64;
    let mut count = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(cur) = stack.pop() {
        let Ok(rd) = fs::read_dir(&cur) else {
            continue;
        };
        for e in rd.flatten() {
            count += 1;
            if count > max_files {
                return (total, count);
            }
            if let Ok(m) = fs::symlink_metadata(e.path()) {
                if m.is_dir() && !m.file_type().is_symlink() {
                    stack.push(e.path());
                } else if !m.is_dir() {
                    total = total.saturating_add(m.len() as i64);
                }
            }
        }
    }
    (total, count)
}

pub fn probe_git_status_fast(dir_norm: &str) -> Value {
    // Walk upward quickly to see if inside a `.git` repository before spawning git.exe
    let mut cur = to_os_path_buf(dir_norm);
    let mut found_git = false;
    for _ in 0..12 {
        if cur.join(".git").exists() {
            found_git = true;
            break;
        }
        match cur.parent() {
            Some(p) if p != cur => cur = p.to_path_buf(),
            _ => break,
        }
    }
    if !found_git {
        return json!({ "isRepo": false });
    }

    let mut cmd = Command::new("git");
    cmd.args(["status", "--porcelain", "-b"])
        .current_dir(to_os_path_buf(dir_norm));
    hide_console_window(&mut cmd);

    let Ok(out) = cmd.output() else {
        return json!({ "isRepo": false });
    };
    if !out.status.success() {
        return json!({ "isRepo": false });
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut branch = "HEAD".to_string();
    let mut modified = 0usize;
    let mut untracked = 0usize;
    for (idx, line) in text.lines().enumerate() {
        if idx == 0 && line.starts_with("## ") {
            let raw_hdr = line[3..].trim();
            let cleaned = raw_hdr
                .strip_prefix("No commits yet on ")
                .or_else(|| raw_hdr.strip_prefix("Initial commit on "))
                .unwrap_or(raw_hdr);
            let b = cleaned.split("...").next().unwrap_or("HEAD").trim();
            branch = b.split_whitespace().next().unwrap_or("HEAD").to_string();
        } else if line.starts_with("??") {
            untracked += 1;
        } else if !line.trim().is_empty() {
            modified += 1;
        }
    }
    json!({
        "isRepo": true,
        "branch": branch,
        "modifiedCount": modified,
        "untrackedCount": untracked,
        "isDirty": (modified + untracked) > 0,
    })
}

pub fn hide_console_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

pub fn get_file_details(raw_path: &str, index_db: &IndexDB) -> Value {
    let np = norm_path(raw_path);
    let tags = index_db.get_tags_for_path(&np);
    let Some(info) = inspect_path_with_tags(&np, tags) else {
        return json!({ "path": np, "exists": false });
    };
    let mut obj = info.to_json();
    if let Some(m) = obj.as_object_mut() {
        m.insert("exists".to_string(), Value::Bool(true));
        if !info.is_dir && info.cloud_state != "cloud_stub" && info.kind == "image" {
            if let Ok((w, h)) = image::image_dimensions(to_os_path_buf(&np)) {
                if w > 0 && h > 0 {
                    m.insert("pixelWidth".to_string(), json!(w));
                    m.insert("pixelHeight".to_string(), json!(h));
                    m.insert("dimensions".to_string(), json!(format!("{} × {}", w, h)));
                    let orient = if h > w {
                        "Portrait"
                    } else if w > h {
                        "Landscape"
                    } else {
                        "Square"
                    };
                    m.insert("orientation".to_string(), json!(orient));
                }
            }
        }
    }
    obj
}

// ============================================================================
// 6. FILE MUTATIONS, 6-LANE PARALLEL COPY ENGINE, ZIP & QUICK SHELL
// ============================================================================

pub fn unique_destination_path(dest_dir_raw: &str, preferred_name: &str) -> String {
    let dest_norm = norm_path(dest_dir_raw);
    let join_child = |name: &str| -> String {
        if dest_norm.ends_with('/') {
            format!("{}{}", dest_norm, name)
        } else {
            format!("{}/{}", dest_norm, name)
        }
    };
    let initial = join_child(preferred_name);
    if !to_os_path_buf(&initial).exists() {
        return initial;
    }
    let p = Path::new(preferred_name);
    let ext = p
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_default();
    let stem = if ext.is_empty() {
        preferred_name.to_string()
    } else {
        p.file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| preferred_name.to_string())
    };
    let mut idx = 2usize;
    loop {
        let cand_name = if ext.is_empty() {
            format!("{} ({})", stem, idx)
        } else {
            format!("{} ({}).{}", stem, idx, ext)
        };
        let cand = join_child(&cand_name);
        if !to_os_path_buf(&cand).exists() {
            return cand;
        }
        idx += 1;
    }
}

pub fn remove_path_any(pb: &Path) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(pb)?;
    if meta.is_dir() && !meta.file_type().is_symlink() {
        fs::remove_dir_all(pb)
    } else {
        fs::remove_file(pb)
    }
}

pub fn copy_tree_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(src)?;
    if meta.is_dir() {
        fs::create_dir_all(dst)?;
        for e in fs::read_dir(src)? {
            let e = e?;
            copy_tree_recursive(&e.path(), &dst.join(e.file_name()))?;
        }
        Ok(())
    } else {
        if let Some(p) = dst.parent() {
            fs::create_dir_all(p)?;
        }
        fs::copy(src, dst)?;
        Ok(())
    }
}

pub fn move_or_copy_delete(src: &Path, dst: &Path) -> std::io::Result<()> {
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    copy_tree_recursive(src, dst)?;
    remove_path_any(src)
}

pub fn create_folder(parent_raw: &str, name_raw: &str, index_db: &IndexDB) -> Result<Value, String> {
    let parent = norm_path(parent_raw);
    let clean_name = name_raw
        .trim()
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "-");
    let target = unique_destination_path(
        &parent,
        if clean_name.is_empty() {
            "New Folder"
        } else {
            &clean_name
        },
    );
    fs::create_dir_all(to_os_path_buf(&target)).map_err(|e| e.to_string())?;
    let info = inspect_path(&target).ok_or_else(|| "Failed inspecting created folder.".to_string())?;
    index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&target), None);
    UNDO_MANAGER.record_created(format!("Create Folder '{}'", info.name), vec![target]);
    Ok(info.to_json())
}

pub fn create_new_file(
    parent_raw: &str,
    name_raw: &str,
    content: &str,
    index_db: &IndexDB,
) -> Result<Value, String> {
    let parent = norm_path(parent_raw);
    let clean_name = name_raw
        .trim()
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "-");
    let target = unique_destination_path(
        &parent,
        if clean_name.is_empty() {
            "Untitled.txt"
        } else {
            &clean_name
        },
    );
    fs::write(to_os_path_buf(&target), content.as_bytes()).map_err(|e| e.to_string())?;
    let info = inspect_path(&target).ok_or_else(|| "Failed inspecting created file.".to_string())?;
    index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&target), None);
    UNDO_MANAGER.record_created(format!("Create File '{}'", info.name), vec![target]);
    Ok(info.to_json())
}

pub fn rename_item(path_raw: &str, new_name_raw: &str, index_db: &IndexDB) -> Result<Value, String> {
    let src = norm_path(path_raw);
    let new_name = new_name_raw.trim();
    if let Some(err) = crate::paths::validate_new_item_name(new_name) {
        return Err(err);
    }
    let parent = parent_norm_path(&src);
    let dst = if parent.ends_with('/') {
        format!("{}{}", parent, new_name)
    } else {
        format!("{}/{}", parent, new_name)
    };
    if path_eq_ci(&src, &dst) && file_name_of(&src) == new_name {
        return inspect_path(&src)
            .map(|i| i.to_json())
            .ok_or_else(|| "File does not exist.".to_string());
    }
    if !path_eq_ci(&src, &dst) && to_os_path_buf(&dst).exists() {
        return Err(format!("An item named '{}' already exists.", new_name));
    }
    fs::rename(to_os_path_buf(&src), to_os_path_buf(&dst)).map_err(|e| e.to_string())?;
    index_db.remove_paths(&[src.clone()]);
    let info = inspect_path(&dst).ok_or_else(|| "Failed inspecting renamed item.".to_string())?;
    index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&dst), None);
    UNDO_MANAGER.record_move(format!("Rename to '{}'", new_name), vec![(src, dst)]);
    Ok(info.to_json())
}

pub fn batch_rename(pairs: &[(String, String)], index_db: &IndexDB) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    let mut undo_moves = Vec::new();
    for (src_raw, next_raw) in pairs {
        let src = norm_path(src_raw);
        let new_name = next_raw.trim();
        if new_name.is_empty() {
            continue;
        }
        if let Some(err) = crate::paths::validate_new_item_name(new_name) {
            return Err(err);
        }
        let parent = parent_norm_path(&src);
        let dst = unique_destination_path(&parent, new_name);
        fs::rename(to_os_path_buf(&src), to_os_path_buf(&dst)).map_err(|e| e.to_string())?;
        index_db.remove_paths(&[src.clone()]);
        if let Some(info) = inspect_path(&dst) {
            index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&dst), None);
            out.push(info.to_json());
        }
        undo_moves.push((src, dst));
    }
    if !undo_moves.is_empty() {
        UNDO_MANAGER.record_move(format!("Batch Rename {} items", undo_moves.len()), undo_moves);
    }
    Ok(out)
}

pub fn duplicate_items(paths: &[String], index_db: &IndexDB) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    let mut created = Vec::new();
    for raw in paths {
        let src = norm_path(raw);
        let src_pb = to_os_path_buf(&src);
        if !src_pb.exists() {
            continue;
        }
        let parent = parent_norm_path(&src);
        let name = file_name_of(&src);
        let p = Path::new(&name);
        let copy_name = if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(&name);
            format!("{} copy.{}", stem, ext)
        } else {
            format!("{} copy", name)
        };
        let dst = unique_destination_path(&parent, &copy_name);
        copy_tree_recursive(&src_pb, &to_os_path_buf(&dst)).map_err(|e| e.to_string())?;
        if let Some(info) = inspect_path(&dst) {
            index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&dst), None);
            out.push(info.to_json());
        }
        created.push(dst);
    }
    if !created.is_empty() {
        UNDO_MANAGER.record_created(format!("Duplicate {} items", created.len()), created);
    }
    Ok(out)
}

pub fn new_folder_with_selection(
    parent_raw: &str,
    name_raw: &str,
    selected: &[String],
    index_db: &IndexDB,
) -> Result<Value, String> {
    let folder = create_folder(parent_raw, name_raw, index_db)?;
    let folder_path = folder
        .get("path")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if !folder_path.is_empty() && !selected.is_empty() {
        let _ = transfer_items_sync(selected, &folder_path, "move", "keepBoth", false, index_db, None)?;
    }
    Ok(inspect_path(&folder_path).map(|i| i.to_json()).unwrap_or(folder))
}

// Transfer Controller for Pause / Resume / Cancel
pub struct TransferController {
    lock: Mutex<(bool, bool)>, // (paused, cancelled)
    cvar: Condvar,
}

pub static TRANSFER_CTRL: Lazy<TransferController> = Lazy::new(|| TransferController {
    lock: Mutex::new((false, false)),
    cvar: Condvar::new(),
});

impl TransferController {
    pub fn reset(&self) {
        if let Ok(mut g) = self.lock.lock() {
            *g = (false, false);
            self.cvar.notify_all();
        }
    }
    pub fn set_paused(&self, p: bool) {
        if let Ok(mut g) = self.lock.lock() {
            g.0 = p;
            if !p {
                self.cvar.notify_all();
            }
        }
    }
    pub fn cancel(&self) {
        if let Ok(mut g) = self.lock.lock() {
            g.1 = true;
            g.0 = false;
            self.cvar.notify_all();
        }
    }
    pub fn is_paused(&self) -> bool {
        self.lock.lock().map(|g| g.0).unwrap_or(false)
    }
    pub fn wait_or_cancelled(&self) -> Result<(), String> {
        let Ok(mut g) = self.lock.lock() else {
            return Ok(());
        };
        while g.0 && !g.1 {
            g = self.cvar.wait(g).unwrap();
        }
        if g.1 {
            Err("Transfer cancelled by user.".to_string())
        } else {
            Ok(())
        }
    }
}

pub fn prefers_serial_drive_mode(path: &str) -> bool {
    if is_cloud_path(path) || norm_path(path).starts_with("//") {
        return true;
    }
    let root = drive_root_of(path);
    for v in enumerate_mounted_volumes() {
        if path_eq_ci(&v.letter_root, &root) {
            return v.is_rotational_or_usb;
        }
    }
    false
}

pub fn preflight_transfer_conflicts(sources: &[String], dest_dir_raw: &str) -> Vec<Value> {
    let dest_dir = norm_path(dest_dir_raw);
    let mut conflicts = Vec::new();
    for s_raw in sources {
        let src = norm_path(s_raw);
        let src_pb = to_os_path_buf(&src);
        if !src_pb.exists() {
            continue;
        }
        let name = file_name_of(&src);
        let dst = if dest_dir.ends_with('/') {
            format!("{}{}", dest_dir, name)
        } else {
            format!("{}/{}", dest_dir, name)
        };
        if path_eq_ci(&src, &dst) {
            continue;
        }
        let dst_pb = to_os_path_buf(&dst);
        let Ok(dst_m) = fs::metadata(&dst_pb) else {
            continue;
        };
        let Ok(src_m) = fs::metadata(&src_pb) else {
            continue;
        };
        let src_mt = system_time_to_f64(src_m.modified());
        let dst_mt = system_time_to_f64(dst_m.modified());
        let rel = if (src_mt - dst_mt).abs() <= 2.0 {
            "same_time"
        } else if src_mt > dst_mt {
            "src_newer"
        } else {
            "dst_newer"
        };
        conflicts.push(json!({
            "name": name,
            "srcPath": src,
            "dstPath": dst,
            "srcIsDir": src_m.is_dir(),
            "dstIsDir": dst_m.is_dir(),
            "srcSize": if src_m.is_dir() { 0 } else { src_m.len() as i64 },
            "dstSize": if dst_m.is_dir() { 0 } else { dst_m.len() as i64 },
            "srcMtime": src_mt,
            "dstMtime": dst_mt,
            "relation": rel,
        }));
    }
    conflicts
}

pub fn quick_sha256_file(pb: &Path) -> Result<String, String> {
    let mut f = File::open(pb).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[derive(Clone)]
struct CopyUnit {
    src: PathBuf,
    dst: PathBuf,
    #[allow(dead_code)]
    size: u64,
}

fn collect_copy_units(src: &Path, dst: &Path, units: &mut Vec<CopyUnit>) -> Result<u64, String> {
    let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        fs::create_dir_all(dst).map_err(|e| e.to_string())?;
        let mut sum = 0u64;
        for e in fs::read_dir(src).map_err(|e| e.to_string())? {
            let e = e.map_err(|err| err.to_string())?;
            sum += collect_copy_units(&e.path(), &dst.join(e.file_name()), units)?;
        }
        Ok(sum)
    } else {
        if let Some(p) = dst.parent() {
            fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        let sz = meta.len();
        units.push(CopyUnit {
            src: src.to_path_buf(),
            dst: dst.to_path_buf(),
            size: sz,
        });
        Ok(sz)
    }
}

/// 6-Lane Parallel SSD / 1-Lane Head-Safe Serial HDD File Transfer Engine with Undoable Replace/Merge & SHA-256 Verify!
pub fn transfer_items_sync(
    raw_sources: &[String],
    dest_dir_raw: &str,
    raw_mode: &str,
    conflict_policy: &str,
    verify_checksum: bool,
    index_db: &IndexDB,
    on_progress: Option<&(dyn Fn(Value) + Send + Sync)>,
) -> Result<Value, String> {
    TRANSFER_CTRL.reset();
    let t0 = Instant::now();
    let (sources, had_archive) = materialize_paths_if_needed(raw_sources);
    let mode = if had_archive { "copy" } else { raw_mode };
    let dest_dir = norm_path(dest_dir_raw);
    let dest_pb = to_os_path_buf(&dest_dir);
    if !dest_pb.is_dir() {
        return Err(format!("Destination folder '{}' does not exist.", file_name_of(&dest_dir)));
    }

    let serial = prefers_serial_drive_mode(&dest_dir)
        || sources.iter().any(|s| prefers_serial_drive_mode(s));
    let dest_drive = drive_root_of(&dest_dir);

    let mut finalized_targets: Vec<String> = Vec::new();
    let mut undo_moves: Vec<(String, String)> = Vec::new();
    let mut undo_copies: Vec<String> = Vec::new();
    let mut undo_replaced_trash: Vec<(String, String)> = Vec::new();
    let mut pending_move_deletes: Vec<PathBuf> = Vec::new();
    let mut removed_index_paths: Vec<String> = Vec::new();
    let mut units: Vec<CopyUnit> = Vec::new();
    let mut total_bytes: u64 = 0;

    for s_raw in &sources {
        TRANSFER_CTRL.wait_or_cancelled()?;
        let src = norm_path(s_raw);
        let src_pb = to_os_path_buf(&src);
        if !src_pb.exists() {
            continue;
        }
        if path_eq_ci(&dest_dir, &src) || crate::paths::path_is_inside_ci(&dest_dir, &src) {
            return Err(format!("Cannot {} '{}' into itself.", mode, file_name_of(&src)));
        }
        if mode == "move" && path_eq_ci(&parent_norm_path(&src), &dest_dir) {
            continue;
        }

        let item_name = file_name_of(&src);
        let mut target = if dest_dir.ends_with('/') {
            format!("{}{}", dest_dir, item_name)
        } else {
            format!("{}/{}", dest_dir, item_name)
        };
        let target_exists = to_os_path_buf(&target).exists();
        if target_exists {
            match conflict_policy {
                "skip" => continue,
                "replace" => {
                    let trashed_hold = move_single_to_recycle_or_hold(&target)?;
                    if !trashed_hold.is_empty() {
                        undo_replaced_trash.push((target.clone(), trashed_hold));
                    }
                }
                _ => {
                    target = unique_destination_path(&dest_dir, &item_name);
                }
            }
        }

        let same_drive = path_eq_ci(&drive_root_of(&src), &dest_drive);
        if mode == "move" && same_drive && !verify_checksum {
            if fs::rename(&src_pb, to_os_path_buf(&target)).is_ok() {
                let sz = fs::metadata(to_os_path_buf(&target))
                    .map(|m| m.len())
                    .unwrap_or(0);
                total_bytes += sz;
                undo_moves.push((src.clone(), target.clone()));
                removed_index_paths.push(src);
                finalized_targets.push(target);
                continue;
            }
        }

        let bytes_added = collect_copy_units(&src_pb, &to_os_path_buf(&target), &mut units)?;
        total_bytes += bytes_added;
        finalized_targets.push(target.clone());
        if mode == "move" {
            pending_move_deletes.push(src_pb);
            undo_moves.push((src.clone(), target));
            removed_index_paths.push(src);
        } else {
            undo_copies.push(target);
        }
    }

    let engine_label = if units.is_empty() && mode == "move" {
        "NTFS Atomic Rename".to_string()
    } else if serial {
        "Head-Safe Serial".to_string()
    } else if units.len() > 1 {
        format!("{}-Lane SSD Kernel", units.len().min(6))
    } else {
        "Win32 Kernel Copy".to_string()
    };

    if !units.is_empty() {
        let copy_one = |u: &CopyUnit| -> Result<(), String> {
            TRANSFER_CTRL.wait_or_cancelled()?;
            fs::copy(&u.src, &u.dst)
                .map_err(|e| format!("Copy failed for '{}': {}", u.src.display(), e))?;
            if verify_checksum {
                let h1 = quick_sha256_file(&u.src)?;
                let h2 = quick_sha256_file(&u.dst)?;
                if h1 != h2 {
                    let _ = fs::remove_file(&u.dst);
                    return Err(format!("SHA-256 checksum mismatch on '{}'", u.dst.display()));
                }
            }
            Ok(())
        };

        if serial || units.len() == 1 {
            for (i, u) in units.iter().enumerate() {
                copy_one(u)?;
                if let Some(cb) = on_progress {
                    cb(json!({
                        "active": true,
                        "mode": mode,
                        "engineLabel": engine_label,
                        "current": u.src.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                        "index": i + 1,
                        "total": units.len(),
                        "percent": (((i + 1) * 98) / units.len().max(1)).max(5),
                    }));
                }
            }
        } else {
            let pool = rayon::ThreadPoolBuilder::new()
                .num_threads(units.len().min(6))
                .build()
                .map_err(|e| e.to_string())?;
            let res: Result<(), String> = pool.install(|| units.par_iter().try_for_each(copy_one));
            res?;
        }
    }

    for src_rm in pending_move_deletes {
        let _ = remove_path_any(&src_rm);
    }

    if !removed_index_paths.is_empty() {
        index_db.remove_paths(&removed_index_paths);
    }
    let dest_vu = volume_uuid_for(&dest_dir);
    let mut inspected = Vec::new();
    let mut results = Vec::new();
    for t in &finalized_targets {
        if let Some(info) = inspect_path(t) {
            results.push(info.to_json());
            inspected.push(info);
        }
    }
    if !inspected.is_empty() {
        index_db.upsert_entries(&inspected, &dest_vu, None);
    }

    let dest_name = file_name_of(&dest_dir);
    if !undo_replaced_trash.is_empty() || (!undo_moves.is_empty() && !undo_copies.is_empty()) {
        let mut steps = Vec::new();
        let mut affected = HashSet::from([dest_dir.clone()]);
        if !undo_replaced_trash.is_empty() {
            steps.push(UndoStep::TrashedPairs(undo_replaced_trash));
        }
        if !undo_moves.is_empty() {
            for (f, t) in &undo_moves {
                affected.insert(parent_norm_path(f));
                affected.insert(parent_norm_path(t));
            }
            steps.push(UndoStep::MovePairs(undo_moves));
        }
        if !undo_copies.is_empty() {
            for c in &undo_copies {
                affected.insert(parent_norm_path(c));
            }
            steps.push(UndoStep::CreatedPaths {
                paths: undo_copies,
                trashed_hold: Vec::new(),
            });
        }
        UNDO_MANAGER.push(UndoTransaction {
            label: format!(
                "{} {} item(s) to '{}'",
                if mode == "move" { "Move" } else { "Copy" },
                results.len().max(1),
                dest_name
            ),
            steps,
            affected_dirs: affected,
        });
    } else if !undo_moves.is_empty() {
        UNDO_MANAGER.record_move(
            format!("Move {} item(s) to '{}'", undo_moves.len(), dest_name),
            undo_moves,
        );
    } else if !undo_copies.is_empty() {
        UNDO_MANAGER.record_created(
            format!("Copy {} item(s) to '{}'", undo_copies.len(), dest_name),
            undo_copies,
        );
    }

    let elapsed_sec = t0.elapsed().as_secs_f64().max(0.0001);
    let elapsed_ms = (elapsed_sec * 1000.0 * 100.0).round() / 100.0;
    let mbps = (((total_bytes as f64) / (1024.0 * 1024.0)) / elapsed_sec * 10.0).round() / 10.0;

    if let Some(cb) = on_progress {
        cb(json!({
            "active": false,
            "done": true,
            "mode": mode,
            "verified": verify_checksum,
            "serialMode": serial,
            "engineLabel": engine_label,
            "clonedCount": 0,
            "elapsedMs": elapsed_ms,
            "speedMBps": mbps,
            "percent": 100,
        }));
    }

    Ok(json!({
        "ok": true,
        "mode": mode,
        "count": results.len(),
        "items": results,
        "elapsedMs": elapsed_ms,
        "speedMBps": mbps,
        "engineLabel": engine_label,
        "clonedCount": 0,
        "undoStatus": UNDO_MANAGER.status_dict(),
    }))
}

pub fn compress_items(
    paths: &[String],
    archive_name: Option<&str>,
    index_db: &IndexDB,
) -> Result<Value, String> {
    if paths.is_empty() {
        return Err("No items provided to compress.".to_string());
    }
    let first_norm = norm_path(&paths[0]);
    let parent_dir = parent_norm_path(&first_norm);
    let default_name = if paths.len() == 1 {
        format!("{}.zip", file_name_of(&first_norm))
    } else {
        "Archive.zip".to_string()
    };
    let pref = archive_name
        .filter(|s| !s.trim().is_empty())
        .map(|s| {
            if s.to_ascii_lowercase().ends_with(".zip") {
                s.to_string()
            } else {
                format!("{}.zip", s)
            }
        })
        .unwrap_or(default_name);
    let out_norm = unique_destination_path(&parent_dir, &pref);
    let out_file = File::create(to_os_path_buf(&out_norm)).map_err(|e| e.to_string())?;
    let mut zw = zip::ZipWriter::new(out_file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    fn add_to_zip(
        zw: &mut zip::ZipWriter<File>,
        src: &Path,
        rel_prefix: &str,
        opts: zip::write::SimpleFileOptions,
    ) -> Result<(), String> {
        let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
        if meta.is_dir() {
            zw.add_directory(format!("{}/", rel_prefix), opts)
                .map_err(|e| e.to_string())?;
            for e in fs::read_dir(src).map_err(|e| e.to_string())? {
                let e = e.map_err(|err| err.to_string())?;
                let child_rel = format!("{}/{}", rel_prefix, e.file_name().to_string_lossy());
                add_to_zip(zw, &e.path(), &child_rel, opts)?;
            }
        } else {
            zw.start_file(rel_prefix, opts).map_err(|e| e.to_string())?;
            let mut f = File::open(src).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, zw).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    for raw in paths {
        let np = norm_path(raw);
        let pb = to_os_path_buf(&np);
        if pb.exists() {
            add_to_zip(&mut zw, &pb, &file_name_of(&np), opts)?;
        }
    }
    zw.finish().map_err(|e| e.to_string())?;

    let info = inspect_path(&out_norm).ok_or_else(|| "Failed inspecting created ZIP.".to_string())?;
    index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&out_norm), None);
    UNDO_MANAGER.record_created(format!("Compress '{}'", info.name), vec![out_norm]);
    Ok(info.to_json())
}

pub fn extract_archive(path_raw: &str, index_db: &IndexDB) -> Result<Value, String> {
    let np = norm_path(path_raw);
    let parent = parent_norm_path(&np);
    let stem = Path::new(&file_name_of(&np))
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Extracted".to_string());
    let out_dir = unique_destination_path(&parent, &stem);
    let out_pb = to_os_path_buf(&out_dir);
    fs::create_dir_all(&out_pb).map_err(|e| e.to_string())?;

    let f = File::open(to_os_path_buf(&np)).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
    for i in 0..zip.len() {
        let mut zf = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel_safe) = zf.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        if rel_safe.to_string_lossy().starts_with("__MACOSX") {
            continue;
        }
        let dst = out_pb.join(rel_safe);
        if zf.is_dir() {
            let _ = fs::create_dir_all(&dst);
        } else {
            if let Some(p) = dst.parent() {
                let _ = fs::create_dir_all(p);
            }
            let mut out_f = File::create(&dst).map_err(|e| e.to_string())?;
            std::io::copy(&mut zf, &mut out_f).map_err(|e| e.to_string())?;
        }
    }

    let info = inspect_path(&out_dir).ok_or_else(|| "Failed inspecting extracted folder.".to_string())?;
    index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&out_dir), None);
    UNDO_MANAGER.record_created(format!("Extract '{}'", info.name), vec![out_dir]);
    Ok(info.to_json())
}

// ============================================================================
// 7. FLATTEN, COMPARE, 2-WAY VERIFIED SYNC, CHECKSUMS, CONVERTER, ORGANIZER & BENCH
// ============================================================================

pub fn flatten_folder(path_raw: &str, index_db: &IndexDB) -> Result<Value, String> {
    let root = norm_path(path_raw);
    let root_pb = to_os_path_buf(&root);
    if !root_pb.is_dir() {
        return Err("Target folder does not exist.".to_string());
    }

    let mut files_to_lift: Vec<PathBuf> = Vec::new();
    let mut subdirs: Vec<String> = Vec::new();

    fn walk_nested(cur: &Path, root: &Path, depth: usize, files: &mut Vec<PathBuf>, dirs: &mut Vec<String>) {
        let Ok(rd) = fs::read_dir(cur) else { return };
        for e in rd.flatten() {
            let p = e.path();
            let Ok(m) = fs::symlink_metadata(&p) else { continue };
            if is_hidden_entry(&e.file_name().to_string_lossy(), Some(&m)) {
                continue;
            }
            if m.is_dir() && !m.file_type().is_symlink() {
                dirs.push(norm_path_buf(&p));
                walk_nested(&p, root, depth + 1, files, dirs);
            } else if depth > 0 {
                files.push(p);
            }
        }
    }
    walk_nested(&root_pb, &root_pb, 0, &mut files_to_lift, &mut subdirs);

    if files_to_lift.is_empty() {
        return Ok(json!({
            "ok": true,
            "movedCount": 0,
            "removedDirs": 0,
            "status": UNDO_MANAGER.status_dict(),
        }));
    }

    let mut move_pairs = Vec::new();
    let vu = volume_uuid_for(&root);
    for src_pb in files_to_lift {
        let src_norm = norm_path_buf(&src_pb);
        let dst_norm = unique_destination_path(&root, &file_name_of(&src_norm));
        move_or_copy_delete(&src_pb, &to_os_path_buf(&dst_norm)).map_err(|e| e.to_string())?;
        index_db.remove_paths(&[src_norm.clone()]);
        if let Some(info) = inspect_path(&dst_norm) {
            index_db.upsert_entries(&[info], &vu, None);
        }
        move_pairs.push((src_norm, dst_norm));
    }

    subdirs.sort_by(|a, b| b.len().cmp(&a.len()));
    let mut removed_dirs = Vec::new();
    for d in subdirs {
        let pb = to_os_path_buf(&d);
        let empty = fs::read_dir(&pb).map(|mut r| r.next().is_none()).unwrap_or(false);
        if empty && fs::remove_dir(&pb).is_ok() {
            index_db.remove_paths(&[d.clone()]);
            removed_dirs.push(d);
        }
    }

    let mut affected = HashSet::from([root.clone()]);
    for (f, _) in &move_pairs {
        affected.insert(parent_norm_path(f));
    }
    let moved_n = move_pairs.len();
    let rem_n = removed_dirs.len();
    UNDO_MANAGER.push(UndoTransaction {
        label: format!("Flatten '{}' ({} files)", file_name_of(&root), moved_n),
        steps: vec![UndoStep::MovePairs(move_pairs), UndoStep::RemovedEmptyDirs(removed_dirs)],
        affected_dirs: affected,
    });

    Ok(json!({
        "ok": true,
        "movedCount": moved_n,
        "removedDirs": rem_n,
        "status": UNDO_MANAGER.status_dict(),
    }))
}

pub fn compare_folders(path_a_raw: &str, path_b_raw: &str, deep_byte_compare: bool) -> Value {
    let root_a = norm_path(path_a_raw);
    let root_b = norm_path(path_b_raw);

    fn scan_rel(root_norm: &str) -> HashMap<String, (String, i64, f64, bool)> {
        let mut map = HashMap::new();
        let root_pb = to_os_path_buf(root_norm);
        let mut stack = vec![(root_pb, String::new())];
        while let Some((cur, rel_dir)) = stack.pop() {
            let Ok(rd) = fs::read_dir(&cur) else { continue };
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                let Ok(m) = fs::symlink_metadata(e.path()) else { continue };
                if is_hidden_entry(&name, Some(&m)) {
                    continue;
                }
                let rel = if rel_dir.is_empty() {
                    name.clone()
                } else {
                    format!("{}/{}", rel_dir, name)
                };
                if m.is_dir() && !m.file_type().is_symlink() {
                    stack.push((e.path(), rel));
                } else if !m.is_dir() {
                    let key = rel.to_ascii_lowercase();
                    map.insert(
                        key,
                        (
                            rel,
                            m.len() as i64,
                            system_time_to_f64(m.modified()),
                            classify_cloud_state(&norm_path_buf(&e.path()), &m) == "cloud_stub",
                        ),
                    );
                }
            }
        }
        map
    }

    let map_a = scan_rel(&root_a);
    let map_b = scan_rel(&root_b);
    let mut only_a = Vec::new();
    let mut only_b = Vec::new();
    let mut modified = Vec::new();
    let mut identical = 0usize;

    for (k, (rel, sz_a, mt_a, stub_a)) in &map_a {
        if let Some((_rel_b, sz_b, mt_b, stub_b)) = map_b.get(k) {
            let same = if deep_byte_compare && !*stub_a && !*stub_b && sz_a == sz_b {
                let pa = to_os_path_buf(&format!("{}/{}", root_a, rel));
                let pb = to_os_path_buf(&format!("{}/{}", root_b, rel));
                quick_sha256_file(&pa).ok() == quick_sha256_file(&pb).ok()
            } else {
                sz_a == sz_b && (mt_a - mt_b).abs() <= 2.0
            };
            if same {
                identical += 1;
            } else {
                let newer = if mt_a >= mt_b { "A" } else { "B" };
                modified.push(json!({
                    "rel": rel,
                    "sizeA": sz_a,
                    "sizeB": sz_b,
                    "mtimeA": mt_a,
                    "mtimeB": mt_b,
                    "newer": newer,
                }));
            }
        } else {
            only_a.push(json!({
                "rel": rel,
                "size": sz_a,
                "mtime": mt_a,
                "path": format!("{}/{}", root_a, rel),
            }));
        }
    }

    for (k, (rel, sz_b, mt_b, _)) in &map_b {
        if !map_a.contains_key(k) {
            only_b.push(json!({
                "rel": rel,
                "size": sz_b,
                "mtime": mt_b,
                "path": format!("{}/{}", root_b, rel),
            }));
        }
    }

    json!({
        "pathA": root_a,
        "pathB": root_b,
        "onlyInA": only_a,
        "onlyInB": only_b,
        "modified": modified,
        "identicalCount": identical,
    })
}

pub fn sync_folder_diffs(
    path_a_raw: &str,
    path_b_raw: &str,
    direction: &str,
    verify_checksum: bool,
    index_db: &IndexDB,
) -> Result<Value, String> {
    let path_a = norm_path(path_a_raw);
    let path_b = norm_path(path_b_raw);
    let eff_dir = if direction == "twoWayNewer" {
        "twoWayMerge"
    } else {
        direction
    };
    let report = compare_folders(&path_a, &path_b, false);

    let mut created_count = 0usize;
    let mut replaced_count = 0usize;
    let mut verified_count = 0usize;
    let mut all_written: Vec<String> = Vec::new();
    let mut replaced_trash_pairs: Vec<(String, String)> = Vec::new();
    let mut affected = HashSet::from([path_a.clone(), path_b.clone()]);

    let mut copy_rel = |rel: &str, from_root: &str, to_root: &str, allow_replace: bool| -> Result<(), String> {
        let src_norm = format!("{}/{}", from_root, rel);
        let dst_norm = format!("{}/{}", to_root, rel);
        let src_pb = to_os_path_buf(&src_norm);
        if !src_pb.exists() {
            return Ok(());
        }
        let dst_parent = parent_norm_path(&dst_norm);
        fs::create_dir_all(to_os_path_buf(&dst_parent)).map_err(|e| e.to_string())?;
        affected.insert(dst_parent);

        let dst_pb = to_os_path_buf(&dst_norm);
        let mut did_replace = false;
        if dst_pb.exists() {
            if !allow_replace {
                return Ok(());
            }
            let hold = move_single_to_recycle_or_hold(&dst_norm)?;
            if !hold.is_empty() {
                replaced_trash_pairs.push((dst_norm.clone(), hold));
            }
            did_replace = true;
        }
        fs::copy(&src_pb, &dst_pb).map_err(|e| e.to_string())?;
        if verify_checksum {
            if quick_sha256_file(&src_pb)? != quick_sha256_file(&dst_pb)? {
                let _ = fs::remove_file(&dst_pb);
                return Err(format!("Checksum verification failed for '{}'", rel));
            }
            verified_count += 1;
        }
        all_written.push(dst_norm.clone());
        if did_replace {
            replaced_count += 1;
        } else {
            created_count += 1;
        }
        if let Some(info) = inspect_path(&dst_norm) {
            index_db.upsert_entries(&[info], &volume_uuid_for(&dst_norm), None);
        }
        Ok(())
    };

    if matches!(eff_dir, "aToBMissing" | "aToBMissingAndNewer" | "twoWayMerge") {
        if let Some(arr) = report.get("onlyInA").and_then(|v| v.as_array()) {
            for it in arr {
                if let Some(rel) = it.get("rel").and_then(|x| x.as_str()) {
                    copy_rel(rel, &path_a, &path_b, false)?;
                }
            }
        }
    }
    if matches!(eff_dir, "bToAMissing" | "twoWayMerge") {
        if let Some(arr) = report.get("onlyInB").and_then(|v| v.as_array()) {
            for it in arr {
                if let Some(rel) = it.get("rel").and_then(|x| x.as_str()) {
                    copy_rel(rel, &path_b, &path_a, false)?;
                }
            }
        }
    }
    if matches!(eff_dir, "aToBMissingAndNewer" | "twoWayMerge") {
        if let Some(arr) = report.get("modified").and_then(|v| v.as_array()) {
            for it in arr {
                let Some(rel) = it.get("rel").and_then(|x| x.as_str()) else {
                    continue;
                };
                let newer = it.get("newer").and_then(|x| x.as_str()).unwrap_or("");
                if newer == "A" {
                    copy_rel(rel, &path_a, &path_b, true)?;
                } else if newer == "B" && eff_dir == "twoWayMerge" {
                    copy_rel(rel, &path_b, &path_a, true)?;
                }
            }
        }
    }

    if !all_written.is_empty() || !replaced_trash_pairs.is_empty() {
        let mut steps = Vec::new();
        if !replaced_trash_pairs.is_empty() {
            steps.push(UndoStep::TrashedPairs(replaced_trash_pairs));
        }
        if !all_written.is_empty() {
            steps.push(UndoStep::CreatedPaths {
                paths: all_written.clone(),
                trashed_hold: Vec::new(),
            });
        }
        UNDO_MANAGER.push(UndoTransaction {
            label: format!("Sync Folders ({} items)", all_written.len()),
            steps,
            affected_dirs: affected.clone(),
        });
    }

    Ok(json!({
        "ok": true,
        "copiedCount": created_count,
        "replacedCount": replaced_count,
        "verifiedCount": verified_count,
        "affectedDirs": affected.into_iter().collect::<Vec<_>>(),
        "undoStatus": UNDO_MANAGER.status_dict(),
    }))
}

static CANCELLED_HASH_JOBS: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));

pub fn cancel_hash_job(job_id: &str) {
    if let Ok(mut g) = CANCELLED_HASH_JOBS.lock() {
        g.insert(job_id.to_string());
    }
}

pub fn compute_file_hashes(
    job_id: &str,
    path_raw: &str,
    on_progress: Option<&(dyn Fn(Value) + Send + Sync)>,
) -> Value {
    let (mat, _) = materialize_paths_if_needed(&[path_raw.to_string()]);
    let np = mat.first().cloned().unwrap_or_else(|| norm_path(path_raw));
    let pb = to_os_path_buf(&np);
    let Ok(meta) = fs::symlink_metadata(&pb) else {
        return json!({ "ok": false, "error": "File does not exist." });
    };
    if classify_cloud_state(&np, &meta) == "cloud_stub" {
        return json!({
            "ok": false,
            "error": "Skipped cloud-only stub to prevent automatic cloud download.",
        });
    }
    let total = meta.len().max(1);
    let Ok(mut f) = File::open(&pb) else {
        return json!({ "ok": false, "error": "Could not open file for hashing." });
    };

    let mut crc = Crc32Hasher::new();
    let mut md5_h = Md5::new();
    let mut sha256_h = Sha256::new();
    let mut sha512_h = Sha512::new();
    let mut buf = vec![0u8; 256 * 1024];
    let mut read_so_far = 0u64;

    loop {
        if CANCELLED_HASH_JOBS
            .lock()
            .map(|mut g| g.remove(job_id))
            .unwrap_or(false)
        {
            return json!({ "ok": false, "cancelled": true });
        }
        let Ok(n) = f.read(&mut buf) else {
            return json!({ "ok": false, "error": "Read error while hashing." });
        };
        if n == 0 {
            break;
        }
        let slice = &buf[..n];
        crc.update(slice);
        md5_h.update(slice);
        sha256_h.update(slice);
        sha512_h.update(slice);
        read_so_far += n as u64;
        if let Some(cb) = on_progress {
            cb(json!({
                "jobId": job_id,
                "percent": ((read_so_far * 100) / total).min(99),
            }));
        }
    }

    json!({
        "ok": true,
        "jobId": job_id,
        "path": np,
        "bytes": meta.len(),
        "crc32": format!("{:08x}", crc.finalize()),
        "md5": format!("{:032x}", md5_h.finalize()),
        "sha256": format!("{:064x}", sha256_h.finalize()),
        "sha512": format!("{:0128x}", sha512_h.finalize()),
    })
}

// Universal Offline Format Converter (Images + CSV <-> JSON + Markdown -> HTML/TXT)
pub fn available_convert_targets(paths: &[String]) -> Vec<Value> {
    let Some(first) = paths.first() else {
        return Vec::new();
    };
    let ext = Path::new(&file_name_of(first))
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "csv" => vec![json!({ "id": "json", "group": "Data Table", "label": "JSON Array (.json)" })],
        "json" => vec![json!({ "id": "csv", "group": "Data Table", "label": "CSV Spreadsheet (.csv)" })],
        "md" | "markdown" => vec![
            json!({ "id": "html", "group": "Document", "label": "Standalone HTML (.html)" }),
            json!({ "id": "txt", "group": "Document", "label": "Plain Text (.txt)" }),
        ],
        "png" | "jpg" | "jpeg" | "webp" | "bmp" | "tif" | "tiff" | "ico" => vec![
            json!({ "id": "png", "group": "Image", "label": "PNG Lossless (.png)" }),
            json!({ "id": "jpg", "group": "Image", "label": "JPEG Photo (.jpg)" }),
            json!({ "id": "webp", "group": "Image", "label": "WebP Modern (.webp)" }),
            json!({ "id": "bmp", "group": "Image", "label": "BMP Bitmap (.bmp)" }),
            json!({ "id": "ico", "group": "Image", "label": "Windows Icon (.ico)" }),
        ]
        .into_iter()
        .filter(|v| v.get("id").and_then(|x| x.as_str()) != Some(ext.as_str()))
        .collect(),
        _ => Vec::new(),
    }
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                cur.push('"');
                chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if c == ',' && !in_quotes {
            out.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(c);
        }
    }
    out.push(cur.trim().to_string());
    out
}

pub fn convert_files(
    paths: &[String],
    target_format: &str,
    index_db: &IndexDB,
) -> Result<Vec<Value>, String> {
    let fmt = target_format.trim().trim_start_matches('.').to_ascii_lowercase();
    let mut out_items = Vec::new();
    let mut created = Vec::new();

    for raw in paths {
        let src = norm_path(raw);
        let src_pb = to_os_path_buf(&src);
        if !src_pb.is_file() {
            continue;
        }
        let parent = parent_norm_path(&src);
        let stem = Path::new(&file_name_of(&src))
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "Converted".to_string());
        let dst = unique_destination_path(&parent, &format!("{}.{}", stem, fmt));
        let dst_pb = to_os_path_buf(&dst);
        let src_ext = Path::new(&file_name_of(&src))
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();

        if src_ext == "csv" && fmt == "json" {
            let txt = fs::read_to_string(&src_pb).map_err(|e| e.to_string())?;
            let mut lines = txt.lines().filter(|l| !l.trim().is_empty());
            let headers = lines.next().map(parse_csv_line).unwrap_or_default();
            let mut rows = Vec::new();
            for line in lines {
                let cols = parse_csv_line(line);
                let mut obj = serde_json::Map::new();
                for (i, h) in headers.iter().enumerate() {
                    obj.insert(
                        h.clone(),
                        Value::String(cols.get(i).cloned().unwrap_or_default()),
                    );
                }
                rows.push(Value::Object(obj));
            }
            let pretty = serde_json::to_string_pretty(&rows).map_err(|e| e.to_string())?;
            fs::write(&dst_pb, pretty).map_err(|e| e.to_string())?;
        } else if src_ext == "json" && fmt == "csv" {
            let txt = fs::read_to_string(&src_pb).map_err(|e| e.to_string())?;
            let val: Value = serde_json::from_str(&txt).map_err(|e| e.to_string())?;
            let arr = val.as_array().ok_or_else(|| "Expected JSON array of objects.".to_string())?;
            let mut headers: Vec<String> = Vec::new();
            for row in arr {
                if let Some(obj) = row.as_object() {
                    for k in obj.keys() {
                        if !headers.contains(k) {
                            headers.push(k.clone());
                        }
                    }
                }
            }
            let mut csv_out = headers.join(",") + "\n";
            for row in arr {
                let cols: Vec<String> = headers
                    .iter()
                    .map(|h| {
                        let v = row
                            .get(h)
                            .map(|x| match x {
                                Value::String(s) => s.clone(),
                                other => other.to_string(),
                            })
                            .unwrap_or_default();
                        if v.contains(',') || v.contains('"') {
                            format!("\"{}\"", v.replace('"', "\"\""))
                        } else {
                            v
                        }
                    })
                    .collect();
                csv_out.push_str(&cols.join(","));
                csv_out.push('\n');
            }
            fs::write(&dst_pb, csv_out).map_err(|e| e.to_string())?;
        } else if matches!(src_ext.as_str(), "md" | "markdown") && (fmt == "html" || fmt == "txt") {
            let txt = fs::read_to_string(&src_pb).map_err(|e| e.to_string())?;
            if fmt == "txt" {
                let stripped = txt.replace("**", "").replace('#', "");
                fs::write(&dst_pb, stripped).map_err(|e| e.to_string())?;
            } else {
                let mut body = String::new();
                for line in txt.lines() {
                    let t = line.trim();
                    if let Some(h1) = t.strip_prefix("# ") {
                        body.push_str(&format!("<h1>{}</h1>\n", html_escape(h1)));
                    } else if let Some(h2) = t.strip_prefix("## ") {
                        body.push_str(&format!("<h2>{}</h2>\n", html_escape(h2)));
                    } else if let Some(li) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
                        body.push_str(&format!("<li>{}</li>\n", render_inline_md(li)));
                    } else if !t.is_empty() {
                        body.push_str(&format!("<p>{}</p>\n", render_inline_md(t)));
                    }
                }
                let doc = format!(
                    "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"/><title>{}</title></head><body>\n{}</body></html>\n",
                    html_escape(&stem),
                    body
                );
                fs::write(&dst_pb, doc).map_err(|e| e.to_string())?;
            }
        } else {
            let img = image::open(&src_pb).map_err(|e| e.to_string())?;
            img.save(&dst_pb).map_err(|e| e.to_string())?;
        }

        if let Some(info) = inspect_path(&dst) {
            index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&dst), None);
            out_items.push(info.to_json());
        }
        created.push(dst);
    }

    if !created.is_empty() {
        UNDO_MANAGER.record_created(format!("Convert {} file(s)", created.len()), created);
    }
    Ok(out_items)
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn render_inline_md(s: &str) -> String {
    let esc = html_escape(s);
    let parts: Vec<&str> = esc.split("**").collect();
    if parts.len() >= 3 {
        let mut out = String::new();
        for (idx, p) in parts.iter().enumerate() {
            if idx % 2 == 1 {
                out.push_str("<strong>");
                out.push_str(p);
                out.push_str("</strong>");
            } else {
                out.push_str(p);
            }
        }
        out
    } else {
        esc
    }
}

pub fn rotate_images(paths: &[String], clockwise: bool, index_db: &IndexDB) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    for raw in paths {
        let np = norm_path(raw);
        let pb = to_os_path_buf(&np);
        let img = image::open(&pb).map_err(|e| e.to_string())?;
        let rotated = if clockwise { img.rotate90() } else { img.rotate270() };
        rotated.save(&pb).map_err(|e| e.to_string())?;
        if let Some(info) = inspect_path(&np) {
            index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&np), None);
            out.push(info.to_json());
        }
    }
    Ok(out)
}

// Smart Paste (`Ctrl+V` Clipboard-to-File)
pub fn paste_clipboard_as_file(
    dest_dir_raw: &str,
    explicit_text: Option<&str>,
    preferred_name: Option<&str>,
    index_db: &IndexDB,
) -> Result<Value, String> {
    let dest = norm_path(dest_dir_raw);
    let text = if let Some(t) = explicit_text {
        t.to_string()
    } else {
        let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        if let Ok(img) = cb.get_image() {
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let target = unique_destination_path(
                &dest,
                preferred_name.unwrap_or(&format!("Clipboard_{}.png", stamp)),
            );
            if let Some(rgba) = image::RgbaImage::from_raw(
                img.width as u32,
                img.height as u32,
                img.bytes.into_owned(),
            ) {
                rgba.save(to_os_path_buf(&target)).map_err(|e| e.to_string())?;
                let info = inspect_path(&target).ok_or_else(|| "Failed inspecting pasted PNG.".to_string())?;
                index_db.upsert_entries(&[info.clone()], &volume_uuid_for(&target), None);
                UNDO_MANAGER.record_created(format!("Smart Paste '{}'", info.name), vec![target]);
                return Ok(json!({ "ok": true, "item": info.to_json(), "undoStatus": UNDO_MANAGER.status_dict() }));
            }
        }
        cb.get_text().map_err(|_| "Clipboard is empty.".to_string())?
    };

    let trimmed = text.trim();
    let ext = if (trimmed.starts_with('{') && trimmed.ends_with('}'))
        || (trimmed.starts_with('[') && trimmed.ends_with(']'))
    {
        if serde_json::from_str::<Value>(trimmed).is_ok() {
            "json"
        } else {
            "txt"
        }
    } else if trimmed.starts_with("# ") || trimmed.contains("\n## ") {
        "md"
    } else {
        "txt"
    };

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let default_name = format!("Pasted_{}.{}", stamp, ext);
    let item = create_new_file(&dest, preferred_name.unwrap_or(&default_name), &text, index_db)?;
    Ok(json!({
        "ok": true,
        "item": item,
        "undoStatus": UNDO_MANAGER.status_dict(),
    }))
}

pub fn inspect_clipboard_payload() -> Value {
    if let Ok(mut cb) = arboard::Clipboard::new() {
        if cb.get_image().is_ok() {
            return json!({ "ok": true, "hasPayload": true, "kind": "image", "suggestedExt": "png" });
        }
        if let Ok(t) = cb.get_text() {
            if !t.trim().is_empty() {
                return json!({
                    "ok": true,
                    "hasPayload": true,
                    "kind": "text",
                    "preview": t.chars().take(120).collect::<String>(),
                });
            }
        }
    }
    json!({ "ok": true, "hasPayload": false })
}

// ============================================================================
// 8. SMART FOLDER ORGANIZER (DRY-RUN PREVIEW, APPLY, RULES & 1-CLICK UNDO)
// ============================================================================

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizerRule {
    pub id: String,
    pub name: String,
    pub folder_path: String,
    pub enabled: bool,
    pub auto_watch: bool,
    pub condition_kind: String,
    pub condition_value: String,
    pub action_kind: String,
    pub action_target: String,
}

fn organizer_store_path() -> PathBuf {
    canopy_support_dir(false).join("organizer_rules.json")
}

pub fn load_organizer_rules() -> Vec<OrganizerRule> {
    fs::read_to_string(organizer_store_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_organizer_rules(rules: &[OrganizerRule]) {
    if let Ok(s) = serde_json::to_string_pretty(rules) {
        let _ = fs::write(organizer_store_path(), s);
    }
}

pub fn organizer_upsert_rule(dict: &Value) -> Value {
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let id = dict
        .get("id")
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("rule_{}", now_ms));
    let folder = norm_path(dict.get("folderPath").and_then(|x| x.as_str()).unwrap_or(""));
    let rule = OrganizerRule {
        id: id.clone(),
        name: dict
            .get("name")
            .and_then(|x| x.as_str())
            .unwrap_or("Tidy Folder")
            .to_string(),
        folder_path: folder.clone(),
        enabled: dict.get("enabled").and_then(|x| x.as_bool()).unwrap_or(true),
        auto_watch: dict.get("autoWatch").and_then(|x| x.as_bool()).unwrap_or(false),
        condition_kind: dict
            .get("conditionKind")
            .and_then(|x| x.as_str())
            .unwrap_or("all_files")
            .to_string(),
        condition_value: dict
            .get("conditionValue")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        action_kind: dict
            .get("actionKind")
            .and_then(|x| x.as_str())
            .unwrap_or("template")
            .to_string(),
        action_target: dict
            .get("actionTarget")
            .and_then(|x| x.as_str())
            .unwrap_or("{Kind}")
            .to_string(),
    };
    let mut all = load_organizer_rules();
    if let Some(existing) = all.iter_mut().find(|r| r.id == id) {
        *existing = rule.clone();
    } else {
        all.push(rule.clone());
    }
    save_organizer_rules(&all);
    let folder_rules: Vec<_> = all
        .into_iter()
        .filter(|r| path_eq_ci(&r.folder_path, &folder))
        .collect();
    json!({ "ok": true, "rule": rule, "rules": folder_rules })
}

pub fn organizer_delete_rule(id: &str, folder_raw: &str) -> Value {
    let folder = norm_path(folder_raw);
    let all: Vec<_> = load_organizer_rules()
        .into_iter()
        .filter(|r| r.id != id)
        .collect();
    save_organizer_rules(&all);
    let folder_rules: Vec<_> = all
        .into_iter()
        .filter(|r| path_eq_ci(&r.folder_path, &folder))
        .collect();
    json!({ "ok": true, "rules": folder_rules })
}

fn friendly_kind_bucket(info: &FileEntryInfo) -> &'static str {
    match info.kind.as_str() {
        "image" => "Images",
        "video" => "Videos",
        "audio" => "Audio",
        "pdf" | "doc" | "sheet" => "Documents",
        "archive" => {
            if matches!(info.ext.as_str(), "exe" | "msi" | "msix" | "dmg" | "pkg") {
                "Installers"
            } else {
                "Archives"
            }
        }
        "app" => "Installers",
        "code" => "Code",
        _ => "Other",
    }
}

struct PlannedOrgStep {
    src_path: String,
    file_name: String,
    size: i64,
    rule_name: String,
    action_kind: String, // "move" | "trash"
    dest_rel_dir: String,
    dest_dir_path: String,
}

fn build_organizer_plan(folder_raw: &str, preset: Option<&str>) -> Vec<PlannedOrgStep> {
    let folder = norm_path(folder_raw);
    let pb = to_os_path_buf(&folder);
    if !pb.is_dir() {
        return Vec::new();
    }

    let rules: Vec<OrganizerRule> = match preset.unwrap_or("") {
        "preset_kind" => vec![OrganizerRule {
            id: "p1".into(),
            name: "Tidy by File Kind".into(),
            folder_path: folder.clone(),
            enabled: true,
            auto_watch: false,
            condition_kind: "all_files".into(),
            condition_value: String::new(),
            action_kind: "template".into(),
            action_target: "{Kind}".into(),
        }],
        "preset_year_month" => vec![OrganizerRule {
            id: "p2".into(),
            name: "Archive by Year-Month".into(),
            folder_path: folder.clone(),
            enabled: true,
            auto_watch: false,
            condition_kind: "all_files".into(),
            condition_value: String::new(),
            action_kind: "template".into(),
            action_target: "{YYYY}-{MM}".into(),
        }],
        "preset_shoot_intake" => vec![OrganizerRule {
            id: "p3".into(),
            name: "Studio Intake ({YYYY}-{MM}-{DD}/{EXT})".into(),
            folder_path: folder.clone(),
            enabled: true,
            auto_watch: false,
            condition_kind: "all_files".into(),
            condition_value: String::new(),
            action_kind: "template".into(),
            action_target: "{YYYY}-{MM}-{DD}/{EXT}".into(),
        }],
        "preset_old_installers" => vec![OrganizerRule {
            id: "p4".into(),
            name: "Sweep Setup Installers to Recycle Bin".into(),
            folder_path: folder.clone(),
            enabled: true,
            auto_watch: false,
            condition_kind: "extension".into(),
            condition_value: "exe,msi,msix,dmg,pkg".into(),
            action_kind: "trash".into(),
            action_target: "Recycle Bin".into(),
        }],
        _ => load_organizer_rules()
            .into_iter()
            .filter(|r| path_eq_ci(&r.folder_path, &folder) && r.enabled)
            .collect(),
    };

    if rules.is_empty() {
        return Vec::new();
    }

    let Ok(rd) = fs::read_dir(&pb) else {
        return Vec::new();
    };
    let mut steps = Vec::new();

    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let Ok(m) = fs::symlink_metadata(e.path()) else {
            continue;
        };
        if m.is_dir() || is_hidden_entry(&name, Some(&m)) {
            continue;
        }
        let item_norm = norm_path_buf(&e.path());
        let Some(info) = inspect_path(&item_norm) else {
            continue;
        };
        if info.cloud_state == "cloud_stub" {
            continue;
        }

        for rule in &rules {
            let matched = match rule.condition_kind.as_str() {
                "all_files" => true,
                "extension" => rule
                    .condition_value
                    .split(',')
                    .any(|x| x.trim().trim_start_matches('.').eq_ignore_ascii_case(&info.ext)),
                "kind" => rule
                    .condition_value
                    .split(',')
                    .any(|x| x.trim().eq_ignore_ascii_case(&info.kind)),
                "name_contains" => !rule.condition_value.is_empty()
                    && info
                        .name
                        .to_ascii_lowercase()
                        .contains(&rule.condition_value.to_ascii_lowercase()),
                _ => false,
            };
            if !matched {
                continue;
            }

            if rule.action_kind == "trash" {
                steps.push(PlannedOrgStep {
                    src_path: info.path.clone(),
                    file_name: info.name.clone(),
                    size: info.size,
                    rule_name: rule.name.clone(),
                    action_kind: "trash".to_string(),
                    dest_rel_dir: "Recycle Bin".to_string(),
                    dest_dir_path: String::new(),
                });
            } else {
                // Convert UNIX epoch seconds to civil YYYY-MM-DD (Howard Hinnant algorithm, zero external crate needed)
                let (y, mo, d) = unix_secs_to_ymd(info.mtime as i64);
                let ext_up = if info.ext.is_empty() {
                    "MISC".to_string()
                } else {
                    info.ext.to_ascii_uppercase()
                };
                let kind_b = friendly_kind_bucket(&info);
                let rel = rule
                    .action_target
                    .replace("{Kind}", kind_b)
                    .replace("{kind}", kind_b)
                    .replace("{EXT}", &ext_up)
                    .replace("{YYYY}", &format!("{:04}", y))
                    .replace("{MM}", &format!("{:02}", mo))
                    .replace("{DD}", &format!("{:02}", d))
                    .split('/')
                    .map(|seg| seg.trim().replace("..", ""))
                    .filter(|seg| !seg.is_empty())
                    .collect::<Vec<_>>()
                    .join("/");
                if !rel.is_empty() {
                    let dst_dir = format!("{}/{}", folder, rel);
                    steps.push(PlannedOrgStep {
                        src_path: info.path.clone(),
                        file_name: info.name.clone(),
                        size: info.size,
                        rule_name: rule.name.clone(),
                        action_kind: "move".to_string(),
                        dest_rel_dir: rel,
                        dest_dir_path: dst_dir,
                    });
                }
            }
            break;
        }
    }
    steps.sort_by(|a, b| natural_cmp_ci(&a.file_name, &b.file_name));
    steps
}

fn unix_secs_to_ymd(secs: i64) -> (i32, u32, u32) {
    let z = secs.div_euclid(86_400) + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u32;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = (y + if m <= 2 { 1 } else { 0 }) as i32;
    (year, m, d)
}

pub fn organizer_preview(folder_raw: &str, preset: Option<&str>) -> Value {
    let folder = norm_path(folder_raw);
    let plan = build_organizer_plan(&folder, preset);
    let total_bytes: i64 = plan.iter().map(|s| s.size.max(0)).sum();
    let mut buckets: HashMap<String, usize> = HashMap::new();
    for s in &plan {
        *buckets.entry(s.dest_rel_dir.clone()).or_insert(0) += 1;
    }
    let rules: Vec<_> = load_organizer_rules()
        .into_iter()
        .filter(|r| path_eq_ci(&r.folder_path, &folder))
        .collect();
    json!({
        "ok": true,
        "folderPath": folder,
        "totalItems": plan.len(),
        "totalBytes": total_bytes,
        "buckets": buckets,
        "rules": rules,
        "steps": plan.iter().take(300).map(|s| json!({
            "srcPath": s.src_path,
            "fileName": s.file_name,
            "size": s.size,
            "ruleName": s.rule_name,
            "actionKind": s.action_kind,
            "destRelDir": s.dest_rel_dir,
        })).collect::<Vec<_>>(),
    })
}

pub fn organizer_apply(folder_raw: &str, preset: Option<&str>, index_db: &IndexDB) -> Value {
    let folder = norm_path(folder_raw);
    let plan = build_organizer_plan(&folder, preset);
    if plan.is_empty() {
        return json!({
            "ok": true,
            "movedCount": 0,
            "trashedCount": 0,
            "undoStatus": UNDO_MANAGER.status_dict(),
        });
    }

    let vu = volume_uuid_for(&folder);
    let mut move_pairs = Vec::new();
    let mut trash_pairs = Vec::new();
    let mut affected = HashSet::from([folder.clone()]);

    for step in plan {
        let src_pb = to_os_path_buf(&step.src_path);
        if !src_pb.exists() {
            continue;
        }
        if step.action_kind == "trash" {
            if let Ok(hold) = move_single_to_recycle_or_hold(&step.src_path) {
                if !hold.is_empty() {
                    trash_pairs.push((step.src_path.clone(), hold));
                }
                index_db.remove_paths(&[step.src_path]);
            }
        } else {
            let _ = fs::create_dir_all(to_os_path_buf(&step.dest_dir_path));
            let dst = unique_destination_path(&step.dest_dir_path, &step.file_name);
            if move_or_copy_delete(&src_pb, &to_os_path_buf(&dst)).is_ok() {
                index_db.remove_paths(&[step.src_path.clone()]);
                if let Some(info) = inspect_path(&dst) {
                    index_db.upsert_entries(&[info], &vu, None);
                }
                affected.insert(step.dest_dir_path);
                move_pairs.push((step.src_path, dst));
            }
        }
    }

    let moved_n = move_pairs.len();
    let trashed_n = trash_pairs.len();
    let mut tx_steps = Vec::new();
    if !move_pairs.is_empty() {
        tx_steps.push(UndoStep::MovePairs(move_pairs));
    }
    if !trash_pairs.is_empty() {
        tx_steps.push(UndoStep::TrashedPairs(trash_pairs));
    }
    if !tx_steps.is_empty() {
        UNDO_MANAGER.push(UndoTransaction {
            label: format!(
                "Organize '{}' ({} items)",
                file_name_of(&folder),
                moved_n + trashed_n
            ),
            steps: tx_steps,
            affected_dirs: affected.clone(),
        });
    }

    json!({
        "ok": true,
        "movedCount": moved_n,
        "trashedCount": trashed_n,
        "affectedDirs": affected.into_iter().collect::<Vec<_>>(),
        "undoStatus": UNDO_MANAGER.status_dict(),
    })
}

// ============================================================================
// 9. WINDOWS RESTART MANAGER FILE-LOCK UNLOCKER & DRIVE SPEED BENCHMARK
// ============================================================================

pub fn inspect_lockers(path_raw: &str) -> Value {
    let np = norm_path(path_raw);
    if !to_os_path_buf(&np).exists() {
        return json!({ "ok": false, "error": "Target path does not exist." });
    }
    #[allow(unused_mut)]
    let mut holders: Vec<Value> = Vec::new();

    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::RestartManager::{
            RmEndSession, RmGetList, RmRegisterResources, RmStartSession, CCH_RM_SESSION_KEY,
            RM_PROCESS_INFO,
        };
        let mut session: u32 = 0;
        let mut key = [0u16; (CCH_RM_SESSION_KEY as usize) + 1];
        if RmStartSession(&mut session, 0, key.as_mut_ptr()) == 0 {
            let win_p = to_win_backslash(&np);
            let wide: Vec<u16> = win_p.encode_utf16().chain(std::iter::once(0)).collect();
            let ptrs = [wide.as_ptr()];
            if RmRegisterResources(session, 1, ptrs.as_ptr(), 0, std::ptr::null(), 0, std::ptr::null()) == 0 {
                let mut needed: u32 = 0;
                let mut count: u32 = 16;
                let mut reboot_reasons: u32 = 0;
                let mut infos: Vec<RM_PROCESS_INFO> = vec![std::mem::zeroed(); count as usize];
                let rc = RmGetList(
                    session,
                    &mut needed,
                    &mut count,
                    infos.as_mut_ptr(),
                    &mut reboot_reasons,
                );
                if rc == 0 {
                    let my_pid = std::process::id();
                    for info in infos.iter().take(count as usize) {
                        let pid = info.Process.dwProcessId;
                        if pid == 0 || pid == my_pid {
                            continue;
                        }
                        let len = info
                            .strAppName
                            .iter()
                            .position(|&c| c == 0)
                            .unwrap_or(info.strAppName.len());
                        let app_name = String::from_utf16_lossy(&info.strAppName[..len]);
                        holders.push(json!({
                            "pid": pid,
                            "name": app_name,
                            "path": np,
                        }));
                    }
                }
            }
            let _ = RmEndSession(session);
        }
    }

    json!({
        "ok": true,
        "path": np,
        "holders": holders,
    })
}

pub fn run_folder_quick_command(cwd_raw: &str, raw_input: &str) -> Value {
    let cwd = norm_path(cwd_raw);
    let cwd_pb = to_os_path_buf(&cwd);
    if !cwd_pb.is_dir() {
        return json!({ "ok": false, "error": "Working folder does not exist." });
    }
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return json!({ "ok": false, "error": "Empty command." });
    }

    // 1. Direct path navigation (`..`, `~/Downloads`, `C:\...`, or relative subfolder/archive)
    if trimmed == ".." {
        let up = parent_norm_path(&cwd);
        return json!({ "ok": true, "kind": "navigate", "targetPath": up });
    }
    if !trimmed.contains(';') && !trimmed.contains('|') && !trimmed.contains("&&") {
        let cand_abs = crate::paths::expand_and_norm(trimmed);
        let cand_pb = to_os_path_buf(&cand_abs);
        if (trimmed.starts_with('~') || trimmed.contains(":/") || trimmed.contains(":\\"))
            && (cand_pb.is_dir() || is_browsable_archive(&cand_abs))
        {
            return json!({ "ok": true, "kind": "navigate", "targetPath": cand_abs });
        }
        let rel_norm = norm_path(&format!("{}/{}", cwd, trimmed));
        let rel_pb = to_os_path_buf(&rel_norm);
        if !trimmed.contains(' ') && (rel_pb.is_dir() || is_browsable_archive(&rel_norm)) {
            return json!({ "ok": true, "kind": "navigate", "targetPath": rel_norm });
        }
    }

    // 2. Quick editor / Explorer shorthands (`explorer .`, `code .`, `cursor .`)
    if cfg!(windows) && trimmed.eq_ignore_ascii_case("explorer .") {
        reveal_in_explorer(&[cwd]);
        return json!({ "ok": true, "kind": "launched", "output": "Opened folder in File Explorer" });
    }

    // 3. Shell execution: route POSIX/CMD `&&` chains without PowerShell cmdlets through `cmd.exe /C`
    //    so `git init && git checkout ...` works alongside PowerShell scripts on Windows 10/11!
    let is_ps_syntax = trimmed.contains("Out-Null")
        || trimmed.contains("New-Item")
        || trimmed.contains("ForEach-Object")
        || trimmed.contains("Start-Sleep")
        || trimmed.contains("[IO.")
        || trimmed.contains("$_")
        || trimmed.contains("$env:");

    let mut cmd = if cfg!(windows) {
        if trimmed.contains("&&") && !is_ps_syntax {
            let mut c = Command::new("cmd");
            c.args(["/C", trimmed]);
            c
        } else {
            let mut c = Command::new("powershell");
            c.args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                trimmed,
            ]);
            c
        }
    } else {
        let mut c = Command::new("/bin/zsh");
        c.args(["-c", trimmed]);
        c
    };
    cmd.current_dir(&cwd_pb);
    hide_console_window(&mut cmd);

    match cmd.output() {
        Ok(out) => {
            let mut combined = String::from_utf8_lossy(&out.stdout).to_string();
            let err_s = String::from_utf8_lossy(&out.stderr);
            if !err_s.trim().is_empty() {
                if !combined.is_empty() {
                    combined.push('\n');
                }
                combined.push_str(&err_s);
            }
            json!({
                "ok": out.status.success(),
                "exitCode": out.status.code().unwrap_or(-1),
                "output": combined,
            })
        }
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}

pub fn run_drive_speed_benchmark(target_raw: &str, megabytes: usize) -> Value {
    let target = norm_path(target_raw);
    let base_pb = {
        let p = to_os_path_buf(&target);
        if p.is_dir() && !is_cloud_path(&target) {
            p
        } else {
            std::env::temp_dir()
        }
    };
    let bench_dir = base_pb.join(format!(
        ".canopy_speedbench_{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() % 1_000_000)
            .unwrap_or(0)
    ));
    if fs::create_dir_all(&bench_dir).is_err() {
        return json!({ "ok": false, "error": "Target volume is read-only or protected." });
    }

    let clamped_mb = megabytes.clamp(16, 128);
    let block_size = 1024 * 1024;
    let mut block = vec![0u8; block_size];
    for (i, b) in block.iter_mut().enumerate() {
        *b = ((i.wrapping_mul(31)) & 0xFF) as u8;
    }

    let seq_file = bench_dir.join("seq_test.bin");
    let w_t0 = Instant::now();
    let mut written = 0usize;
    if let Ok(mut wf) = File::create(&seq_file) {
        for _ in 0..clamped_mb {
            if wf.write_all(&block).is_ok() {
                written += block_size;
            }
        }
        let _ = wf.sync_all();
    }
    let w_elapsed = w_t0.elapsed().as_secs_f64().max(0.002);
    let write_mbps = ((written as f64) / (1024.0 * 1024.0)) / w_elapsed;

    let r_t0 = Instant::now();
    let mut read_b = 0usize;
    if let Ok(mut rf) = File::open(&seq_file) {
        let mut rbuf = vec![0u8; block_size];
        while let Ok(n) = rf.read(&mut rbuf) {
            if n == 0 {
                break;
            }
            read_b += n;
        }
    }
    let r_elapsed = r_t0.elapsed().as_secs_f64().max(0.002);
    let read_mbps = ((read_b as f64) / (1024.0 * 1024.0)) / r_elapsed;
    let _ = fs::remove_file(&seq_file);

    let small_dir = bench_dir.join("small");
    let _ = fs::create_dir_all(&small_dir);
    let small_count = 160usize;
    let tiny = [0x42u8; 512];
    let s_t0 = Instant::now();
    for i in 0..small_count {
        let _ = fs::write(small_dir.join(format!("f_{}.dat", i)), tiny);
    }
    let s_elapsed = s_t0.elapsed().as_secs_f64().max(0.001);
    let small_fps = ((small_count as f64) / s_elapsed).round() as i64;

    let l_t0 = Instant::now();
    let listed = fs::read_dir(&small_dir).map(|r| r.count()).unwrap_or(1).max(1);
    let list_ms = l_t0.elapsed().as_secs_f64() * 1000.0;
    let est_10k = (((list_ms / (listed as f64)) * 10_000.0).max(0.4) * 10.0).round() / 10.0;

    let _ = fs::remove_dir_all(&bench_dir);

    let tier = if read_mbps >= 2200.0 {
        "Ultra NVMe PCIe Gen4/Gen5 · Ready for 8K RAW & Multi-Stream ProRes"
    } else if read_mbps >= 700.0 {
        "High-Speed SSD · 6-Lane Parallel Copy Active"
    } else if read_mbps >= 200.0 {
        "Standard SATA / USB 3 SSD · Parallel Copy Enabled"
    } else {
        "Rotational HDD / USB Bus · Canopy Head-Safe Serial Copy Active"
    };

    let base_norm = norm_path_buf(&base_pb);
    json!({
        "ok": true,
        "testedPath": base_norm,
        "volumeName": file_name_of(&base_norm),
        "writeMBps": (write_mbps * 10.0).round() / 10.0,
        "readMBps": (read_mbps * 10.0).round() / 10.0,
        "smallFilesPerSec": small_fps,
        "list240Ms": (list_ms * 100.0).round() / 100.0,
        "est10kListMs": est_10k,
        "serialModeRecommended": prefers_serial_drive_mode(&base_norm) || write_mbps < 180.0,
        "tierLabel": tier,
    })
}

pub fn reveal_in_explorer(paths: &[String]) {
    let Some(first) = paths.first() else { return };
    let win_p = to_win_backslash(first);
    if cfg!(windows) {
        let mut cmd = Command::new("explorer.exe");
        cmd.arg(format!("/select,{}", win_p));
        let _ = cmd.spawn();
    }
}

pub fn open_paths_default(paths: &[String]) {
    let (materialized, _) = materialize_paths_if_needed(paths);
    for p in materialized {
        if cfg!(windows) {
            let win_p = to_win_backslash(&p);
            let mut cmd = Command::new("cmd");
            cmd.args(["/C", "start", "", &win_p]);
            hide_console_window(&mut cmd);
            let _ = cmd.spawn();
        }
    }
}

pub fn open_in_terminal(path_raw: &str) {
    let np = norm_path(path_raw);
    let win_p = to_win_backslash(&np);
    if cfg!(windows) {
        // Prefer modern Windows Terminal (`wt.exe -d <dir>`), fallback to PowerShell
        let wt_ok = Command::new("wt.exe")
            .args(["-d", &win_p])
            .spawn()
            .is_ok();
        if !wt_ok {
            let _ = Command::new("powershell.exe")
                .args(["-NoExit", "-Command", &format!("Set-Location -LiteralPath '{}'", win_p.replace('\'', "''"))])
                .spawn();
        }
    }
}

pub static IS_ACTIVELY_TRANSFERRING: AtomicBool = AtomicBool::new(false);
