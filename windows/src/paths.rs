use std::fs;
use std::path::{Path, PathBuf};

#[cfg(windows)]
use std::os::windows::fs::MetadataExt;

pub const FILE_ATTR_HIDDEN: u32 = 0x0000_0002;
pub const FILE_ATTR_SYSTEM: u32 = 0x0000_0004;
pub const FILE_ATTR_REPARSE_POINT: u32 = 0x0000_0400;
pub const FILE_ATTR_OFFLINE: u32 = 0x0000_1000;
pub const FILE_ATTR_RECALL_ON_OPEN: u32 = 0x0004_0000;
pub const FILE_ATTR_PINNED: u32 = 0x0008_0000;
pub const FILE_ATTR_UNPINNED: u32 = 0x0010_0000;
pub const FILE_ATTR_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;

/// Expands `~`, `%USERPROFILE%`, `%TEMP%`, `%LOCALAPPDATA%`, `%APPDATA%`, `%OneDrive%` and normalizes slashes.
pub fn expand_and_norm(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("__") {
        return trimmed.to_string();
    }

    let mut s = trimmed.to_string();
    if s == "~" {
        if let Some(h) = dirs::home_dir() {
            return norm_path_buf(&h);
        }
    } else if let Some(rest) = s.strip_prefix("~/").or_else(|| s.strip_prefix("~\\")) {
        if let Some(h) = dirs::home_dir() {
            return norm_path_buf(&h.join(rest));
        }
    }

    // Expand %VAR% tokens
    while let Some(start) = s.find('%') {
        if let Some(end_rel) = s[start + 1..].find('%') {
            let end = start + 1 + end_rel;
            let var_name = &s[start + 1..end];
            if !var_name.is_empty() {
                if let Ok(val) = std::env::var(var_name) {
                    s = format!("{}{}{}", &s[..start], val, &s[end + 1..]);
                    continue;
                }
            }
        }
        break;
    }

    norm_path(&s)
}

/// Converts any Windows or forward-slash path into Canopy's canonical forward-slash representation:
/// - `C:\Users\Alex\` -> `C:/Users/Alex`
/// - `C:` or `c:\` -> `C:/`
/// - `\\?\C:\Foo\Bar` -> `C:/Foo/Bar`
/// - `\\Server\Share\Dir` -> `//Server/Share/Dir`
pub fn norm_path(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("__") {
        return trimmed.to_string();
    }

    let mut s = trimmed.replace('\\', "/");
    if let Some(rest) = s.strip_prefix("//?/UNC/") {
        s = format!("//{}", rest);
    } else if let Some(rest) = s.strip_prefix("//?/") {
        s = rest.to_string();
    }

    let is_unc = s.starts_with("//");
    let body = if is_unc { &s[2..] } else { &s[..] };
    let mut collapsed = String::with_capacity(s.len());
    if is_unc {
        collapsed.push_str("//");
    }
    let mut prev_slash = false;
    for ch in body.chars() {
        if ch == '/' {
            if !prev_slash {
                collapsed.push('/');
            }
            prev_slash = true;
        } else {
            collapsed.push(ch);
            prev_slash = false;
        }
    }
    s = collapsed;

    // Uppercase Windows drive letter (`c:/...` -> `C:/...`, `c:` -> `C:/`)
    let bytes = s.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let upper = (bytes[0] as char).to_ascii_uppercase();
        if s.len() == 2 {
            return format!("{}:/", upper);
        }
        s.replace_range(0..1, &upper.to_string());
    }

    // Strip trailing slash except for `/`, `C:/`, and UNC root `//Server/Share`
    while s.len() > 1 && s.ends_with('/') {
        if s.len() == 3 && s.as_bytes()[1] == b':' {
            break;
        }
        if is_unc {
            let parts: Vec<&str> = s.trim_start_matches('/').split('/').filter(|p| !p.is_empty()).collect();
            if parts.len() <= 2 {
                s.pop();
                break;
            }
        }
        s.pop();
    }

    s
}

pub fn norm_path_buf(p: &Path) -> String {
    norm_path(&p.to_string_lossy())
}

/// Converts a canonical path (`C:/Users/Alex`) to standard Win32 backslash format (`C:\Users\Alex`)
/// for Explorer `/select`, clipboard text, and Win32 APIs.
pub fn to_win_backslash(raw: &str) -> String {
    let n = norm_path(raw);
    n.replace('/', "\\")
}

/// Produces a `PathBuf` safe for Windows long paths (`> 245` chars) using `\\?\` when needed.
pub fn to_os_path_buf(raw: &str) -> PathBuf {
    let win = to_win_backslash(raw);
    #[cfg(windows)]
    {
        if win.len() >= 245 && !win.starts_with(r"\\?\") {
            if let Some(unc_tail) = win.strip_prefix(r"\\") {
                return PathBuf::from(format!(r"\\?\UNC\{}", unc_tail));
            }
            if win.as_bytes().get(1) == Some(&b':') {
                return PathBuf::from(format!(r"\\?\{}", win));
            }
        }
    }
    PathBuf::from(win)
}

pub fn is_root_path(raw: &str) -> bool {
    let n = norm_path(raw);
    if n.is_empty() || n == "/" {
        return true;
    }
    let b = n.as_bytes();
    if b.len() == 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'/' {
        return true;
    }
    if n.starts_with("//") {
        let parts: Vec<&str> = n.trim_start_matches('/').split('/').filter(|x| !x.is_empty()).collect();
        return parts.len() <= 2;
    }
    false
}

pub fn parent_norm_path(raw: &str) -> String {
    let n = norm_path(raw);
    if is_root_path(&n) {
        return n;
    }
    if let Some(idx) = n.rfind('/') {
        if idx == 0 {
            return "/".to_string();
        }
        let head = &n[..idx];
        if head.len() == 2 && head.as_bytes()[1] == b':' {
            return format!("{}/", head);
        }
        return head.to_string();
    }
    n
}

pub fn file_name_of(raw: &str) -> String {
    let n = norm_path(raw);
    if is_root_path(&n) {
        if n.len() == 3 && n.as_bytes()[1] == b':' {
            return format!("Local Disk ({}:)", n.chars().next().unwrap_or('C'));
        }
        return n;
    }
    n.rsplit('/').next().unwrap_or(&n).to_string()
}

pub fn drive_root_of(raw: &str) -> String {
    let n = norm_path(raw);
    let b = n.as_bytes();
    if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
        return format!("{}:/", (b[0] as char).to_ascii_uppercase());
    }
    if n.starts_with("//") {
        let parts: Vec<&str> = n.trim_start_matches('/').split('/').filter(|x| !x.is_empty()).collect();
        if parts.len() >= 2 {
            return format!("//{}/{}", parts[0], parts[1]);
        }
    }
    "/".to_string()
}

pub fn path_eq_ci(a: &str, b: &str) -> bool {
    norm_path(a).eq_ignore_ascii_case(&norm_path(b))
}

pub fn path_is_inside_ci(child: &str, root: &str) -> bool {
    let c = norm_path(child).to_ascii_lowercase();
    let r = norm_path(root).to_ascii_lowercase();
    if c == r {
        return true;
    }
    let prefix = if r.ends_with('/') { r } else { format!("{}/", r) };
    c.starts_with(&prefix)
}

pub fn raw_file_attributes(meta: &fs::Metadata) -> u32 {
    #[cfg(windows)]
    {
        meta.file_attributes()
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        0
    }
}

pub fn is_hidden_entry(name: &str, meta: Option<&fs::Metadata>) -> bool {
    if name.starts_with('.') {
        return true;
    }
    let low = name.to_ascii_lowercase();
    if matches!(
        low.as_str(),
        "desktop.ini" | "thumbs.db" | "$recycle.bin" | "system volume information" | "pagefile.sys" | "hiberfil.sys" | "swapfile.sys"
    ) {
        return true;
    }
    if let Some(m) = meta {
        let attrs = raw_file_attributes(m);
        if (attrs & FILE_ATTR_HIDDEN) != 0 || (attrs & FILE_ATTR_SYSTEM) != 0 {
            return true;
        }
    }
    false
}

/// Detects OneDrive, Google Drive, iCloud Drive, Dropbox, and Box roots on Windows without opening files.
pub fn detect_cloud_provider(path: &str) -> Option<&'static str> {
    let low = norm_path(path).to_ascii_lowercase();
    if low.contains("/onedrive") {
        return Some("OneDrive");
    }
    if low.contains("/google drive") || low.contains("/googledrive") || low.contains("/my drive") {
        return Some("Google Drive");
    }
    if low.contains("/iclouddrive") || low.contains("/icloud drive") {
        return Some("iCloud Drive");
    }
    if low.contains("/dropbox") {
        return Some("Dropbox");
    }
    if low.contains("/box/") || low.ends_with("/box") {
        return Some("Box");
    }
    None
}

pub fn is_cloud_path(path: &str) -> bool {
    detect_cloud_provider(path).is_some()
}

/// Zero-hydration Windows Cloud Files inspector (`0 B` disk read!):
/// Uses directory entry `dwFileAttributes` (`RECALL_ON_DATA_ACCESS`, `RECALL_ON_OPEN`, `OFFLINE`) to flag
/// online-only cloud stubs so Canopy NEVER triggers unintended multi-GB downloads.
pub fn classify_cloud_state(path: &str, meta: &fs::Metadata) -> &'static str {
    let attrs = raw_file_attributes(meta);
    let is_stub_attr = (attrs & FILE_ATTR_OFFLINE) != 0
        || (attrs & FILE_ATTR_RECALL_ON_OPEN) != 0
        || (attrs & FILE_ATTR_RECALL_ON_DATA_ACCESS) != 0;
    if is_stub_attr && !meta.is_dir() {
        return "cloud_stub";
    }
    if is_cloud_path(path) || (attrs & (FILE_ATTR_PINNED | FILE_ATTR_UNPINNED)) != 0 {
        if (attrs & FILE_ATTR_UNPINNED) != 0 && !meta.is_dir() && is_stub_attr {
            return "cloud_stub";
        }
        return "cloud_downloaded";
    }
    "local"
}

// ============================================================================
// CanopyAgentSafety — Protected Windows System/User Path & Traversal Refusal
// ============================================================================

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum AccessRole {
    /// Moving, renaming, or trashing an existing file/directory.
    MutateExistingItem,
    /// Creating/copying/moving items inside a target directory or tagging user items.
    WriteIntoDirectory,
    /// Bulk organizing or synchronizing a directory tree.
    OrganizeOrSyncDirectory,
}

pub fn validate_new_item_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Some("Invalid item name: name cannot be empty.".to_string());
    }
    if trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
        || trimmed.contains(':')
    {
        return Some(format!(
            "Invalid item name '{}': path separators, drive colons, and '..' segments are not allowed.",
            trimmed
        ));
    }
    let upper = trimmed.split('.').next().unwrap_or("").to_ascii_uppercase();
    if matches!(
        upper.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    ) {
        return Some(format!("Invalid item name '{}': reserved Windows device name.", trimmed));
    }
    None
}

fn resolve_preserving_missing_tail(norm: &str) -> String {
    let mut cur = to_os_path_buf(norm);
    let mut tail: Vec<String> = Vec::new();
    while !cur.exists() {
        if let Some(name) = cur.file_name() {
            tail.push(name.to_string_lossy().to_string());
        }
        match cur.parent() {
            Some(p) if p != cur && !p.as_os_str().is_empty() => cur = p.to_path_buf(),
            _ => break,
        }
    }
    let mut resolved = fs::canonicalize(&cur).unwrap_or(cur);
    for seg in tail.into_iter().rev() {
        resolved.push(seg);
    }
    norm_path_buf(&resolved)
}

pub fn validate_agent_target(raw_path: &str, role: AccessRole, action_label: &str) -> Option<String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Some(format!("Refused {}: empty path.", action_label));
    }
    if trimmed.starts_with("__") {
        return Some(format!(
            "Refused {} on virtual path '{}'.",
            action_label, trimmed
        ));
    }
    // Check raw segments for `..` traversal before normalization
    for seg in trimmed.split(|c| c == '/' || c == '\\') {
        if seg == ".." {
            return Some(format!(
                "Refused {}: relative '..' path traversal is prohibited ('{}').",
                action_label, trimmed
            ));
        }
    }

    let expanded = expand_and_norm(trimmed);
    let bytes = expanded.as_bytes();
    let is_abs_win = (bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'/')
        || expanded.starts_with("//")
        || expanded.starts_with('/');
    if !is_abs_win {
        return Some(format!(
            "Refused {}: expected an absolute path ('{}').",
            action_label, trimmed
        ));
    }

    // Reject archive-internal virtual paths (e.g. C:/Temp/Bundle.zip/inner/file.txt)
    if crate::fs_ops::locate_archive_place(&expanded).is_some() {
        return Some(format!(
            "Refused {} on archive-internal virtual path '{}'.",
            action_label, trimmed
        ));
    }

    let resolved = resolve_preserving_missing_tail(&expanded);
    let mut variants = vec![expanded.clone()];
    if !path_eq_ci(&expanded, &resolved) {
        variants.push(resolved);
    }

    // Allowed user temp sandboxes (%TEMP%, C:/Windows/Temp/canopy_*, etc.)
    let mut allowed_temp_roots: Vec<String> = Vec::new();
    let env_tmp = norm_path_buf(&std::env::temp_dir());
    if !env_tmp.is_empty() && !is_root_path(&env_tmp) {
        allowed_temp_roots.push(env_tmp.clone());
        let res_tmp = resolve_preserving_missing_tail(&env_tmp);
        if !path_eq_ci(&env_tmp, &res_tmp) {
            allowed_temp_roots.push(res_tmp);
        }
    }

    let home_variants: Vec<String> = dirs::home_dir()
        .map(|h| {
            let hn = norm_path_buf(&h);
            let hr = resolve_preserving_missing_tail(&hn);
            if path_eq_ci(&hn, &hr) {
                vec![hn]
            } else {
                vec![hn, hr]
            }
        })
        .unwrap_or_default();

    // System roots across both Windows (`C:/Windows`, `C:/Program Files`, ...) and POSIX aliases if passed by LLMs
    let sys_drive = std::env::var("SystemDrive")
        .unwrap_or_else(|_| "C:".to_string())
        .trim_end_matches(['/', '\\'])
        .to_ascii_uppercase();
    let blocked_trees: Vec<String> = vec![
        format!("{}/Windows", sys_drive),
        format!("{}/Program Files", sys_drive),
        format!("{}/Program Files (x86)", sys_drive),
        format!("{}/ProgramData", sys_drive),
        format!("{}/Recovery", sys_drive),
        format!("{}/Boot", sys_drive),
        format!("{}/EFI", sys_drive),
        "/System".to_string(),
        "/Library".to_string(),
        "/Applications".to_string(),
        "/usr".to_string(),
        "/bin".to_string(),
        "/sbin".to_string(),
        "/etc".to_string(),
    ];

    let protected_home_children = [
        "Desktop",
        "Documents",
        "Downloads",
        "Pictures",
        "Videos",
        "Movies",
        "Music",
        "OneDrive",
    ];
    let protected_home_subtrees = ["AppData", ".ssh", ".gnupg", ".aws", "NTUSER.DAT"];

    for p in &variants {
        let p_low = p.to_ascii_lowercase();

        // 1. Root drives (`C:/`, `D:/`, `/`)
        if is_root_path(p) {
            if p == "/" || role == AccessRole::MutateExistingItem || role == AccessRole::OrganizeOrSyncDirectory {
                return Some(format!(
                    "Refused {} directly on protected filesystem/drive root '{}'.",
                    action_label, p
                ));
            }
        }

        // 2. Drive-level `$Recycle.Bin` and `System Volume Information`
        if p_low.contains("/$recycle.bin") || p_low.contains("/system volume information") {
            return Some(format!(
                "Refused {} on protected Windows volume metadata path '{}'.",
                action_label, p
            ));
        }

        // 3. Temp root itself cannot be trashed/renamed/bulk-organized, though subdirectories inside %TEMP% are allowed!
        let is_exact_temp_root = allowed_temp_roots.iter().any(|r| path_eq_ci(p, r));
        if is_exact_temp_root && (role == AccessRole::MutateExistingItem || role == AccessRole::OrganizeOrSyncDirectory) {
            return Some(format!(
                "Refused {} directly on system temporary root '{}'.",
                action_label, p
            ));
        }
        let is_inside_allowed_temp = allowed_temp_roots.iter().any(|r| {
            !path_eq_ci(p, r) && path_is_inside_ci(p, r)
        });

        // 4. Protected OS directories (`C:/Windows`, `C:/Program Files`, etc.)
        for sys in &blocked_trees {
            if path_is_inside_ci(p, sys) && !is_inside_allowed_temp {
                return Some(format!(
                    "Refused {} on protected system path '{}'.",
                    action_label, p
                ));
            }
        }

        // 5. User home root, AppData (outside %TEMP%), credentials, and top-level user folders
        for h in &home_variants {
            if path_eq_ci(p, h) && (role == AccessRole::MutateExistingItem || role == AccessRole::OrganizeOrSyncDirectory) {
                return Some(format!(
                    "Refused {} directly on user profile root '{}'.",
                    action_label, p
                ));
            }
            for sub in &protected_home_subtrees {
                let blocked_sub = format!("{}/{}", h, sub);
                if path_is_inside_ci(p, &blocked_sub) && !is_inside_allowed_temp {
                    return Some(format!(
                        "Refused {} inside protected user directory '{}'.",
                        action_label, blocked_sub
                    ));
                }
            }
            if role == AccessRole::MutateExistingItem {
                for top in &protected_home_children {
                    let top_path = format!("{}/{}", h, top);
                    if path_eq_ci(p, &top_path) {
                        return Some(format!(
                            "Refused {} directly on standard Windows user folder '{}'.",
                            action_label, p
                        ));
                    }
                }
            }
        }
    }

    None
}
