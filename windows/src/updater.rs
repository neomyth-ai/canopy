use once_cell::sync::Lazy;
use serde_json::{json, Value};
use std::fs::File;
use std::io::{Read, Write};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const GITHUB_REPO: &str = "neomyth-ai/canopy";

#[derive(Clone, Debug, Default)]
pub struct ReleaseState {
    pub available: bool,
    pub latest_version: String,
    pub release_notes: String,
    pub release_url: String,
    pub download_url: String,
    pub asset_name: String,
    pub state: String,
    pub progress: i64,
    pub message: String,
    pub last_check_ts: f64,
}

pub static UPDATER_STATE: Lazy<Mutex<ReleaseState>> = Lazy::new(|| {
    Mutex::new(ReleaseState {
        available: false,
        latest_version: APP_VERSION.to_string(),
        release_notes: String::new(),
        release_url: format!("https://github.com/{}/releases", GITHUB_REPO),
        download_url: String::new(),
        asset_name: String::new(),
        state: "idle".to_string(),
        progress: 0,
        message: String::new(),
        last_check_ts: 0.0,
    })
});

pub fn updater_status_dict() -> Value {
    let g = UPDATER_STATE.lock().map(|s| s.clone()).unwrap_or_default();
    json!({
        "currentVersion": APP_VERSION,
        "repo": GITHUB_REPO,
        "available": g.available,
        "latestVersion": if g.latest_version.is_empty() { APP_VERSION.to_string() } else { g.latest_version },
        "releaseNotes": g.release_notes,
        "releaseURL": g.release_url,
        "state": if g.state.is_empty() { "idle".to_string() } else { g.state },
        "progress": g.progress,
        "message": g.message,
    })
}

fn is_newer_semver(latest: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u32> {
        s.trim_start_matches(['v', 'V'])
            .split(['-', '+'])
            .next()
            .unwrap_or("")
            .split('.')
            .map(|p| p.parse::<u32>().unwrap_or(0))
            .collect()
    };
    let a = parse(latest);
    let b = parse(current);
    for i in 0..a.len().max(b.len()) {
        let av = a.get(i).copied().unwrap_or(0);
        let bv = b.get(i).copied().unwrap_or(0);
        if av != bv {
            return av > bv;
        }
    }
    false
}

pub fn check_for_updates_async(silent: bool, emit: Arc<dyn Fn(Value) + Send + Sync>) {
    std::thread::spawn(move || {
        crate::power::pin_current_thread_to_ecoqos();
        let api_url = format!("https://api.github.com/repos/{}/releases/latest", GITHUB_REPO);
        let resp = ureq::get(&api_url)
            .set("User-Agent", &format!("Canopy-Windows/{}", APP_VERSION))
            .set("Accept", "application/vnd.github+json")
            .call();

        let Ok(ok_resp) = resp else {
            if !silent {
                emit(json!({
                    "state": "error",
                    "currentVersion": APP_VERSION,
                    "message": "Could not reach GitHub Releases right now.",
                }));
            }
            return;
        };

        let Ok(body) = ok_resp.into_json::<Value>() else {
            return;
        };

        let raw_tag = body
            .get("tag_name")
            .and_then(|x| x.as_str())
            .unwrap_or(APP_VERSION);
        let clean_latest = raw_tag.trim_start_matches(['v', 'V']).to_string();
        let notes = body
            .get("body")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let html_url = body
            .get("html_url")
            .and_then(|x| x.as_str())
            .unwrap_or("https://github.com/neomyth-ai/canopy/releases")
            .to_string();

        let want_arch = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };

        let mut chosen_url = String::new();
        let mut chosen_name = String::new();
        if let Some(assets) = body.get("assets").and_then(|x| x.as_array()) {
            // Prefer Windows Setup .exe matching architecture, then generic Windows .exe/.zip
            for pass in 0..2 {
                for a in assets {
                    let aname = a.get("name").and_then(|x| x.as_str()).unwrap_or("");
                    let low = aname.to_ascii_lowercase();
                    let aurl = a
                        .get("browser_download_url")
                        .and_then(|x| x.as_str())
                        .unwrap_or("");
                    if pass == 0 && low.contains("windows") && low.contains(want_arch) && low.ends_with(".exe") {
                        chosen_url = aurl.to_string();
                        chosen_name = aname.to_string();
                        break;
                    } else if pass == 1 && low.contains("windows") && (low.ends_with(".exe") || low.ends_with(".zip")) {
                        chosen_url = aurl.to_string();
                        chosen_name = aname.to_string();
                        break;
                    }
                }
                if !chosen_url.is_empty() {
                    break;
                }
            }
        }

        let avail = is_newer_semver(&clean_latest, APP_VERSION) && !chosen_url.is_empty();
        let now_ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);

        if let Ok(mut g) = UPDATER_STATE.lock() {
            g.available = avail;
            g.latest_version = clean_latest.clone();
            g.release_notes = notes.clone();
            g.release_url = html_url.clone();
            g.download_url = chosen_url;
            g.asset_name = chosen_name;
            g.last_check_ts = now_ts;
            g.state = if avail { "available".into() } else { "upToDate".into() };
            g.message = if avail {
                format!("Canopy v{} is ready to install.", clean_latest)
            } else {
                format!("Canopy v{} is up to date.", APP_VERSION)
            };
        }

        if avail || !silent {
            emit(updater_status_dict());
        }
    });
}

pub fn download_and_install_latest(emit: Arc<dyn Fn(Value) + Send + Sync>) {
    std::thread::spawn(move || {
        let (dl_url, asset_name) = match UPDATER_STATE.lock() {
            Ok(g) => (g.download_url.clone(), g.asset_name.clone()),
            Err(_) => return,
        };
        if dl_url.is_empty() {
            emit(json!({
                "state": "error",
                "message": "No Windows installer asset found on latest release.",
            }));
            return;
        }

        emit(json!({
            "state": "downloading",
            "progress": 8,
            "message": format!("Downloading {}…", asset_name),
        }));

        let Ok(resp) = ureq::get(&dl_url)
            .set("User-Agent", &format!("Canopy-Windows/{}", APP_VERSION))
            .call()
        else {
            emit(json!({ "state": "error", "message": "Download failed." }));
            return;
        };

        let total = resp
            .header("Content-Length")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(8_000_000)
            .max(1);

        let out_path = std::env::temp_dir().join(&asset_name);
        let Ok(mut out_f) = File::create(&out_path) else {
            emit(json!({ "state": "error", "message": "Could not write update package to Temp." }));
            return;
        };

        let mut reader = resp.into_reader();
        let mut buf = vec![0u8; 128 * 1024];
        let mut got = 0u64;
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 {
                break;
            }
            if out_f.write_all(&buf[..n]).is_err() {
                break;
            }
            got += n as u64;
            let pct = ((got * 95) / total).clamp(10, 96);
            emit(json!({
                "state": "downloading",
                "progress": pct,
                "message": format!("Downloading {} ({}%)…", asset_name, pct),
            }));
        }
        let _ = out_f.sync_all();

        if asset_name.to_ascii_lowercase().ends_with(".exe") && cfg!(windows) {
            emit(json!({
                "state": "installing",
                "progress": 99,
                "message": "Installing update & restarting Canopy…",
            }));
            let exe_self = std::env::current_exe().ok();
            let _ = Command::new(&out_path)
                .args(["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS"])
                .spawn();
            if let Some(self_pb) = exe_self {
                let _ = Command::new("cmd")
                    .args([
                        "/C",
                        &format!("ping 127.0.0.1 -n 4 > nul && start \"\" \"{}\"", self_pb.display()),
                    ])
                    .spawn();
            }
            std::thread::sleep(std::time::Duration::from_millis(450));
            std::process::exit(0);
        } else {
            // Open downloaded portable ZIP in Explorer
            crate::fs_ops::reveal_in_explorer(&[crate::paths::norm_path_buf(&out_path)]);
            emit(json!({
                "state": "idle",
                "progress": 100,
                "message": format!("Downloaded {} to Temp and revealed in Explorer.", asset_name),
            }));
        }
    });
}
