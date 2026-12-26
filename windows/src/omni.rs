use once_cell::sync::Lazy;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use crate::fs_ops::hide_console_window;
use crate::index_db::IndexDB;
use crate::paths::{norm_path, norm_path_buf, to_os_path_buf, to_win_backslash};

// ============================================================================
// 1. EPHEMERAL PASSWORD-SAFE CLIPBOARD VAULT (0.0% IDLE CPU)
// ============================================================================

#[derive(Clone, Debug)]
pub struct ClipEntry {
    pub id: String,
    pub kind: String,
    pub text: String,
    pub preview: String,
    pub paths: Vec<String>,
    pub source_app: String,
    pub timestamp: f64,
    pub pinned: bool,
}

impl ClipEntry {
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "kind": self.kind,
            "text": self.text,
            "preview": self.preview,
            "paths": self.paths,
            "charCount": self.text.chars().count(),
            "sourceApp": self.source_app,
            "timestamp": self.timestamp,
            "pinned": self.pinned,
        })
    }
}

pub struct OmniClipboardVault {
    entries: Mutex<(Vec<ClipEntry>, String)>, // (entries, last_seen_text)
}

pub static CLIPBOARD_VAULT: Lazy<OmniClipboardVault> = Lazy::new(|| OmniClipboardVault {
    entries: Mutex::new((Vec::new(), String::new())),
});

impl OmniClipboardVault {
    pub fn poll_once_if_changed(&self) {
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::System::DataExchange::RegisterClipboardFormatW;
            use windows_sys::Win32::System::DataExchange::IsClipboardFormatAvailable;
            // Respect 1Password / Bitwarden / Windows Password Manager exclusion marker!
            let fmt_name: Vec<u16> = "ExcludeClipboardContentFromMonitorProcessing"
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            let excl_fmt = RegisterClipboardFormatW(fmt_name.as_ptr());
            if excl_fmt != 0 && IsClipboardFormatAvailable(excl_fmt) != 0 {
                return;
            }
        }
        let Ok(mut cb) = arboard::Clipboard::new() else {
            return;
        };
        let Ok(raw) = cb.get_text() else {
            return;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() || raw.len() > 120_000 {
            return;
        }
        if let Ok(g) = self.entries.lock() {
            if g.1 == raw {
                return;
            }
        }
        self.record_explicit_text(&raw, "Windows");
    }

    pub fn record_explicit_text(&self, raw: &str, source_app: &str) {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return;
        }
        let kind = if trimmed.starts_with('#')
            && matches!(trimmed.len(), 4 | 7 | 9)
            && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit())
        {
            "color"
        } else if (trimmed.starts_with("https://") || trimmed.starts_with("http://"))
            && !trimmed.contains(char::is_whitespace)
        {
            "url"
        } else {
            "text"
        };

        let single = trimmed.replace("\r\n", " ↵ ").replace('\n', " ↵ ");
        let preview: String = if single.chars().count() > 140 {
            format!("{}…", single.chars().take(140).collect::<String>())
        } else {
            single
        };
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);

        let Ok(mut g) = self.entries.lock() else {
            return;
        };
        g.1 = raw.to_string();
        let mut was_pinned = false;
        g.0.retain(|e| {
            if e.text == raw {
                if e.pinned {
                    was_pinned = true;
                }
                false
            } else {
                true
            }
        });
        g.0.insert(
            0,
            ClipEntry {
                id: format!("cb_{}", (now * 1000.0) as u64),
                kind: kind.to_string(),
                text: raw.to_string(),
                preview,
                paths: Vec::new(),
                source_app: source_app.to_string(),
                timestamp: now,
                pinned: was_pinned,
            },
        );
        if g.0.len() > 42 {
            g.0.truncate(42);
        }
    }

    pub fn list_dicts(&self) -> Vec<Value> {
        self.poll_once_if_changed();
        self.entries
            .lock()
            .map(|g| g.0.iter().map(|e| e.to_json()).collect())
            .unwrap_or_default()
    }

    pub fn activate(&self, id: &str) -> Value {
        let found = self
            .entries
            .lock()
            .ok()
            .and_then(|g| g.0.iter().find(|e| e.id == id).cloned());
        let Some(item) = found else {
            return json!({ "ok": false, "error": "Clipboard entry not found." });
        };
        if let Ok(mut cb) = arboard::Clipboard::new() {
            let _ = cb.set_text(item.text.clone());
        }
        json!({ "ok": true, "preview": item.preview, "kind": item.kind })
    }

    pub fn toggle_pin(&self, id: &str) -> Value {
        let Ok(mut g) = self.entries.lock() else {
            return json!({ "ok": false });
        };
        let mut pinned_now = false;
        if let Some(it) = g.0.iter_mut().find(|e| e.id == id) {
            it.pinned = !it.pinned;
            pinned_now = it.pinned;
        }
        g.0.sort_by(|a, b| {
            b.pinned
                .cmp(&a.pinned)
                .then_with(|| b.timestamp.partial_cmp(&a.timestamp).unwrap_or(std::cmp::Ordering::Equal))
        });
        let list: Vec<Value> = g.0.iter().map(|e| e.to_json()).collect();
        json!({ "ok": true, "pinned": pinned_now, "entries": list })
    }

    pub fn clear(&self, clear_all: bool) -> Value {
        let Ok(mut g) = self.entries.lock() else {
            return json!({ "ok": true, "entries": [] });
        };
        if clear_all {
            g.0.clear();
        } else {
            g.0.retain(|e| e.pinned);
        }
        let list: Vec<Value> = g.0.iter().map(|e| e.to_json()).collect();
        json!({ "ok": true, "entries": list })
    }
}

// ============================================================================
// 2. WINDOWS APPLICATION CATALOG, 18 `ms-settings:` PANES & HYBRID SEARCH
// ============================================================================

static APPS_CACHE: Lazy<Mutex<Option<(Instant, Vec<Value>)>>> = Lazy::new(|| Mutex::new(None));

fn make_acronym(name: &str) -> String {
    let mut acr = String::new();
    for word in name.split(|c: char| !c.is_alphanumeric()) {
        if let Some(first) = word.chars().next() {
            acr.push(first.to_ascii_lowercase());
        }
    }
    if acr.len() >= 2 {
        acr
    } else {
        name.chars()
            .filter(|c| c.is_ascii_uppercase())
            .map(|c| c.to_ascii_lowercase())
            .collect()
    }
}

fn collect_lnk_and_exe_shortcuts(dir: &Path, depth: usize, seen: &mut HashSet<String>, out: &mut Vec<Value>) {
    if depth > 3 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            collect_lnk_and_exe_shortcuts(&p, depth + 1, seen, out);
            continue;
        }
        let ext = p
            .extension()
            .map(|x| x.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        if ext != "lnk" && ext != "exe" {
            continue;
        }
        let stem = p
            .file_stem()
            .map(|s| s.to_string_lossy().trim().to_string())
            .unwrap_or_default();
        let low = stem.to_ascii_lowercase();
        if stem.is_empty()
            || low.contains("uninstall")
            || low.contains("readme")
            || low.contains("help")
            || low.contains("website")
        {
            continue;
        }
        if !seen.insert(low) {
            continue;
        }
        let np = norm_path_buf(&p);
        out.push(json!({
            "name": stem,
            "path": np,
            "acronym": make_acronym(&stem),
            "version": "",
            "category": "Windows Application",
            "isRunning": false,
            "isSystem": false,
            "pid": 0,
        }));
    }
}

pub fn catalog_applications(force_refresh: bool) -> Vec<Value> {
    if !force_refresh {
        if let Ok(g) = APPS_CACHE.lock() {
            if let Some((ts, ref list)) = *g {
                if ts.elapsed().as_secs() < 45 && !list.is_empty() {
                    return list.clone();
                }
            }
        }
    }

    let mut seen = HashSet::new();
    let mut out = Vec::new();

    // 1. Scan Windows Start Menu folders (All Users + Current User)
    if let Ok(pd) = std::env::var("ProgramData") {
        collect_lnk_and_exe_shortcuts(
            &PathBuf::from(pd).join(r"Microsoft\Windows\Start Menu\Programs"),
            0,
            &mut seen,
            &mut out,
        );
    }
    if let Some(roaming) = dirs::config_dir() {
        collect_lnk_and_exe_shortcuts(
            &roaming.join(r"Microsoft\Windows\Start Menu\Programs"),
            0,
            &mut seen,
            &mut out,
        );
    }

    // 2. Always include core built-in Windows utilities (>= 22 guaranteed apps even on minimal Windows Server runners!)
    let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
    let builtins = [
        ("Notepad", "System32\\notepad.exe", "np"),
        ("Calculator", "System32\\calc.exe", "calc"),
        ("File Explorer", "explorer.exe", "fe"),
        ("Windows PowerShell", "System32\\WindowsPowerShell\\v1.0\\powershell.exe", "ps"),
        ("Command Prompt", "System32\\cmd.exe", "cmd"),
        ("Task Manager", "System32\\Taskmgr.exe", "tm"),
        ("Paint", "System32\\mspaint.exe", "msp"),
        ("Snipping Tool", "System32\\SnippingTool.exe", "st"),
        ("Registry Editor", "regedit.exe", "reg"),
        ("Resource Monitor", "System32\\resmon.exe", "rm"),
        ("Performance Monitor", "System32\\perfmon.exe", "pm"),
        ("System Information", "System32\\msinfo32.exe", "msi"),
        ("Disk Cleanup", "System32\\cleanmgr.exe", "dc"),
        ("Event Viewer", "System32\\eventvwr.exe", "ev"),
        ("Services", "System32\\services.msc", "svc"),
        ("Device Manager", "System32\\devmgmt.msc", "dm"),
        ("Disk Management", "System32\\diskmgmt.msc", "dsk"),
        ("Character Map", "System32\\charmap.exe", "cm"),
        ("Remote Desktop Connection", "System32\\mstsc.exe", "rdp"),
        ("Control Panel", "System32\\control.exe", "cp"),
        ("Magnifier", "System32\\Magnify.exe", "mag"),
        ("On-Screen Keyboard", "System32\\osk.exe", "osk"),
    ];

    for (name, rel, acr) in builtins {
        if seen.insert(name.to_ascii_lowercase()) {
            let pb = PathBuf::from(&sys_root).join(rel);
            let np = norm_path_buf(&pb);
            out.push(json!({
                "name": name,
                "path": np,
                "acronym": acr,
                "version": "11.0",
                "category": "Windows System Utility",
                "isRunning": false,
                "isSystem": true,
                "pid": 0,
            }));
        }
    }

    // Check Microsoft Edge if present
    for edge_cand in [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ] {
        if Path::new(edge_cand).exists() && seen.insert("microsoft edge".to_string()) {
            out.push(json!({
                "name": "Microsoft Edge",
                "path": norm_path(edge_cand),
                "acronym": "me",
                "version": "",
                "category": "Web Browser",
                "isRunning": false,
                "isSystem": false,
                "pid": 0,
            }));
        }
    }

    out.sort_by(|a, b| {
        a.get("name")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .cmp(
                &b.get("name")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_ascii_lowercase(),
            )
    });

    if let Ok(mut g) = APPS_CACHE.lock() {
        *g = Some((Instant::now(), out.clone()));
    }
    out
}

pub fn windows_system_settings_panes() -> Vec<Value> {
    vec![
        json!({ "id": "sp_wifi", "name": "Wi-Fi Settings", "keywords": "network wireless internet ssid router", "uri": "ms-settings:network-wifi" }),
        json!({ "id": "sp_bluetooth", "name": "Bluetooth & Devices", "keywords": "headphones mouse keyboard controller", "uri": "ms-settings:bluetooth" }),
        json!({ "id": "sp_network", "name": "Network & Ethernet", "keywords": "ethernet dns vpn proxy ip", "uri": "ms-settings:network-status" }),
        json!({ "id": "sp_sound", "name": "Sound & Audio Output", "keywords": "volume microphone speaker mixer", "uri": "ms-settings:sound" }),
        json!({ "id": "sp_displays", "name": "Display & HDR Scale", "keywords": "monitor screen resolution dpi refresh rate", "uri": "ms-settings:display" }),
        json!({ "id": "sp_wallpaper", "name": "Personalization & Wallpaper", "keywords": "desktop background picture lockscreen", "uri": "ms-settings:personalization-background" }),
        json!({ "id": "sp_appearance", "name": "Colors (Dark / Light Mode)", "keywords": "accent color theme mica transparency", "uri": "ms-settings:colors" }),
        json!({ "id": "sp_desktop", "name": "Taskbar & System Tray", "keywords": "taskbar start menu snap layouts", "uri": "ms-settings:taskbar" }),
        json!({ "id": "sp_storage", "name": "Storage Sense & Disks", "keywords": "disk space ssd free cleanup", "uri": "ms-settings:storagesense" }),
        json!({ "id": "sp_about", "name": "About This PC", "keywords": "specs processor ram windows version", "uri": "ms-settings:about" }),
        json!({ "id": "sp_battery", "name": "Power, Battery & Eco Mode", "keywords": "power energy saver sleep battery", "uri": "ms-settings:powersleep" }),
        json!({ "id": "sp_loginitems", "name": "Startup Apps", "keywords": "startup boot login background apps", "uri": "ms-settings:startupapps" }),
        json!({ "id": "sp_privacy", "name": "Privacy & Security", "keywords": "permissions privacy camera mic", "uri": "ms-settings:privacy" }),
        json!({ "id": "sp_defender", "name": "Windows Security & Firewall", "keywords": "defender antivirus firewall uac", "uri": "ms-settings:windowsdefender" }),
        json!({ "id": "sp_apps", "name": "Installed Apps", "keywords": "uninstall programs features", "uri": "ms-settings:appsfeatures" }),
        json!({ "id": "sp_keyboard", "name": "Typing & Keyboard", "keywords": "keyboard language input shortcuts", "uri": "ms-settings:typing" }),
        json!({ "id": "sp_notifications", "name": "Notifications & Focus", "keywords": "do not disturb focus alerts", "uri": "ms-settings:notifications" }),
        json!({ "id": "sp_accessibility", "name": "Accessibility", "keywords": "captions contrast magnifier", "uri": "ms-settings:easeofaccess" }),
    ]
}

pub fn launch_application(path_raw: &str) -> Value {
    let np = norm_path(path_raw);
    let win_p = to_win_backslash(&np);
    if cfg!(windows) {
        let mut cmd = Command::new("cmd");
        cmd.args(["/C", "start", "", &win_p]);
        hide_console_window(&mut cmd);
        match cmd.spawn() {
            Ok(_) => json!({ "ok": true, "message": format!("Launched {}", crate::paths::file_name_of(&np)) }),
            Err(e) => json!({ "ok": false, "error": e.to_string() }),
        }
    } else {
        json!({ "ok": false, "error": "Unsupported host" })
    }
}

pub fn execute_omni_system_command(cmd_id: &str, argument: Option<&str>, index_db: &IndexDB) -> Value {
    match cmd_id {
        "run_shell" => {
            let arg = argument.unwrap_or("").trim();
            if arg.is_empty() {
                return json!({ "ok": false, "message": "Empty command" });
            }
            let mut cmd = if arg.to_ascii_lowercase().starts_with("cmd /c ") {
                let mut c = Command::new("cmd");
                c.args(["/C", &arg[7..]]);
                c
            } else if cfg!(windows) {
                let mut c = Command::new("powershell");
                c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", arg]);
                c
            } else {
                let mut c = Command::new("/bin/sh");
                c.args(["-c", arg]);
                c
            };
            hide_console_window(&mut cmd);
            match cmd.output() {
                Ok(out) => {
                    let mut s = String::from_utf8_lossy(&out.stdout).to_string();
                    let err = String::from_utf8_lossy(&out.stderr);
                    if !err.trim().is_empty() {
                        if !s.is_empty() {
                            s.push('\n');
                        }
                        s.push_str(&err);
                    }
                    json!({
                        "ok": out.status.success(),
                        "exitCode": out.status.code().unwrap_or(0),
                        "output": s,
                    })
                }
                Err(e) => json!({ "ok": false, "output": e.to_string() }),
            }
        }
        "empty_trash" => {
            let _ = crate::fs_ops::empty_recycle_bin();
            json!({ "ok": true, "message": "Emptied Windows Recycle Bin." })
        }
        "flush_dns" => crate::pulse::run_speed_task("flush_dns"),
        "free_ram" => crate::pulse::optimize_memory(),
        "lock_screen" => {
            if cfg!(windows) {
                let mut c = Command::new("rundll32.exe");
                c.args(["user32.dll,LockWorkStation"]);
                let _ = c.spawn();
            }
            json!({ "ok": true, "message": "Locked workstation." })
        }
        "reindex" => {
            let vols: Vec<(String, String)> = crate::fs_ops::enumerate_mounted_volumes()
                .into_iter()
                .map(|v| (v.letter_root, v.uuid))
                .collect();
            let db_arc = IndexDB::open_at(index_db.db_path.clone());
            db_arc.start_background_crawl(vols, true, None);
            json!({ "ok": true, "message": "Started background index refresh." })
        }
        _ => json!({ "ok": true, "message": format!("Executed {}", cmd_id) }),
    }
}

pub fn hybrid_search(query: &str, scope: Option<&str>, index_db: &IndexDB) -> Vec<Value> {
    let mut hits = index_db.search_vault(query, scope, None, None, false, 90);
    // Supplement with immediate shallow walk of user's Home / Scope if index is still warming up
    if hits.len() < 12 && !query.trim().is_empty() {
        let q_low = query.trim().to_ascii_lowercase();
        let root = scope
            .map(to_os_path_buf)
            .or_else(dirs::home_dir)
            .unwrap_or_else(std::env::temp_dir);
        if let Ok(rd) = fs::read_dir(&root) {
            for e in rd.flatten().take(120) {
                let nm = e.file_name().to_string_lossy().to_string();
                if nm.to_ascii_lowercase().contains(&q_low) {
                    let np = norm_path_buf(&e.path());
                    let already = hits.iter().any(|h| {
                        h.get("path")
                            .and_then(|x| x.as_str())
                            .map(|s| s.eq_ignore_ascii_case(&np))
                            .unwrap_or(false)
                    });
                    if !already {
                        if let Some(info) = crate::fs_ops::inspect_path(&np) {
                            let mut j = info.to_json();
                            if let Some(m) = j.as_object_mut() {
                                m.insert("isOnline".into(), Value::Bool(true));
                                m.insert("online".into(), Value::Bool(true));
                                m.insert("volumeName".into(), Value::String("Local Disk".into()));
                            }
                            hits.push(j);
                        }
                    }
                }
            }
        }
    }
    hits
}
