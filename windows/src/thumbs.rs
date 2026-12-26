use image::ImageFormat;
use once_cell::sync::Lazy;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::index_db::canopy_support_dir;
use crate::paths::{classify_cloud_state, norm_path, to_os_path_buf};

const FALLBACK_ICON_PNG: &[u8] = include_bytes!("../assets/tray_32.png");

static THUMB_CACHE: Lazy<Mutex<HashMap<String, Vec<u8>>>> = Lazy::new(|| Mutex::new(HashMap::new()));

pub fn wallpaper_file_path(is_test_build: bool) -> PathBuf {
    canopy_support_dir(is_test_build).join("custom_wallpaper.png")
}

pub fn save_wallpaper_from_path(src_raw: &str, is_test_build: bool) -> Result<(String, String), String> {
    let np = norm_path(src_raw);
    let src_pb = to_os_path_buf(&np);
    let img = image::open(&src_pb).map_err(|e| format!("Unsupported image format: {}", e))?;
    let resized = if img.width() > 2560 || img.height() > 2560 {
        img.thumbnail(2560, 2560)
    } else {
        img
    };
    let dst = wallpaper_file_path(is_test_build);
    resized
        .save_with_format(&dst, ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(1);
    let url = format!("http://canopy-thumb.localhost/wallpaper?v={}", ts);
    let name = crate::paths::file_name_of(&np);
    Ok((url, name))
}

pub fn import_windows_desktop_wallpaper(is_test_build: bool) -> Value {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(roaming) = dirs::config_dir() {
        candidates.push(roaming.join(r"Microsoft\Windows\Themes\TranscodedWallpaper"));
        let cached_dir = roaming.join(r"Microsoft\Windows\Themes\CachedFiles");
        if let Ok(rd) = fs::read_dir(&cached_dir) {
            for e in rd.flatten() {
                candidates.push(e.path());
            }
        }
    }
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        if let Ok(dk) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Control Panel\Desktop") {
            if let Ok(wp) = dk.get_value::<String, _>("WallPaper") {
                if !wp.trim().is_empty() {
                    candidates.insert(0, PathBuf::from(wp.trim()));
                }
            }
        }
    }
    candidates.push(PathBuf::from(r"C:\Windows\Web\Wallpaper\Windows\img0.jpg"));

    for cand in candidates {
        if cand.is_file() {
            if let Ok(bytes) = fs::read(&cand) {
                if let Ok(img) = image::load_from_memory(&bytes) {
                    let resized = if img.width() > 2560 || img.height() > 2560 {
                        img.thumbnail(2560, 2560)
                    } else {
                        img
                    };
                    let dst = wallpaper_file_path(is_test_build);
                    if resized.save_with_format(&dst, ImageFormat::Png).is_ok() {
                        let ts = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .map(|d| d.as_secs())
                            .unwrap_or(1);
                        let name = cand
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| "Windows Wallpaper".to_string());
                        return json!({
                            "ok": true,
                            "url": format!("http://canopy-thumb.localhost/wallpaper?v={}", ts),
                            "name": name,
                        });
                    }
                }
            }
        }
    }

    json!({
        "error": "No custom Windows desktop wallpaper image detected on this session.",
    })
}

pub fn serve_thumb_uri(uri_str: &str, is_test_build: bool) -> (u16, &'static str, Vec<u8>) {
    let parsed = url::Url::parse(uri_str).ok();
    let path_seg = parsed
        .as_ref()
        .map(|u| {
            let h = u.host_str().unwrap_or("");
            let p = u.path().trim_matches('/');
            if h == "wallpaper" || p == "wallpaper" {
                "wallpaper".to_string()
            } else {
                p.to_string()
            }
        })
        .unwrap_or_default();

    if path_seg == "wallpaper" {
        let wp = wallpaper_file_path(is_test_build);
        if let Ok(bytes) = fs::read(wp) {
            return (200, "image/png", bytes);
        }
        return (404, "image/png", FALLBACK_ICON_PNG.to_vec());
    }

    let mut target_path = String::new();
    let mut max_side = 160u32;
    if let Some(u) = parsed {
        for (k, v) in u.query_pairs() {
            if k == "path" {
                target_path = v.to_string();
            } else if k == "size" {
                if let Ok(n) = v.parse::<u32>() {
                    max_side = n.clamp(32, 720);
                }
            }
        }
    }
    if target_path.is_empty() {
        return (200, "image/png", FALLBACK_ICON_PNG.to_vec());
    }

    let np = norm_path(&target_path);
    let cache_key = format!("{}|{}", np.to_ascii_lowercase(), max_side);
    if let Ok(g) = THUMB_CACHE.lock() {
        if let Some(hit) = g.get(&cache_key) {
            return (200, "image/png", hit.clone());
        }
    }

    let png_bytes = generate_thumb_or_shell_icon(&np, max_side)
        .unwrap_or_else(|| FALLBACK_ICON_PNG.to_vec());

    if let Ok(mut g) = THUMB_CACHE.lock() {
        if g.len() >= 120 {
            g.clear();
        }
        g.insert(cache_key, png_bytes.clone());
    }
    (200, "image/png", png_bytes)
}

fn generate_thumb_or_shell_icon(np: &str, max_side: u32) -> Option<Vec<u8>> {
    let pb = to_os_path_buf(np);
    let meta = fs::symlink_metadata(&pb).ok()?;
    // Zero-hydration shield: NEVER open online-only cloud stubs for thumbnailing!
    if classify_cloud_state(np, &meta) != "cloud_stub" && meta.is_file() {
        let ext = pb
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        if matches!(
            ext.as_str(),
            "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif" | "ico" | "tif" | "tiff"
        ) && meta.len() <= 45 * 1024 * 1024
        {
            if let Ok(img) = image::open(&pb) {
                let thumb = img.thumbnail(max_side, max_side);
                let mut out = Cursor::new(Vec::new());
                if thumb.write_to(&mut out, ImageFormat::Png).is_ok() {
                    return Some(out.into_inner());
                }
            }
        }
    }

    extract_win32_shell_icon_png(np)
}

#[cfg(windows)]
fn extract_win32_shell_icon_png(np: &str) -> Option<Vec<u8>> {
    unsafe {
        use windows_sys::Win32::Graphics::Gdi::{
            CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
            BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        };
        use windows_sys::Win32::UI::Shell::{
            SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
        };
        use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};

        let win_p = crate::paths::to_win_backslash(np);
        let wide: Vec<u16> = win_p.encode_utf16().chain(std::iter::once(0)).collect();
        let mut sfi: SHFILEINFOW = std::mem::zeroed();
        let res = SHGetFileInfoW(
            wide.as_ptr(),
            0,
            &mut sfi,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if res == 0 || sfi.hIcon.is_null() {
            return None;
        }
        let hicon = sfi.hIcon;

        let mut ii: ICONINFO = std::mem::zeroed();
        if GetIconInfo(hicon, &mut ii) == 0 {
            let _ = DestroyIcon(hicon);
            return None;
        }

        let hbmp = if !ii.hbmColor.is_null() {
            ii.hbmColor
        } else {
            ii.hbmMask
        };
        let mut bm: BITMAP = std::mem::zeroed();
        let got_obj = GetObjectW(
            hbmp as *mut _,
            std::mem::size_of::<BITMAP>() as i32,
            &mut bm as *mut _ as *mut _,
        );
        if got_obj == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
            if !ii.hbmColor.is_null() {
                let _ = DeleteObject(ii.hbmColor as *mut _);
            }
            if !ii.hbmMask.is_null() {
                let _ = DeleteObject(ii.hbmMask as *mut _);
            }
            let _ = DestroyIcon(hicon);
            return None;
        }

        let w = bm.bmWidth as u32;
        let h = bm.bmHeight.unsigned_abs();
        let mut bi: BITMAPINFO = std::mem::zeroed();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = w as i32;
        bi.bmiHeader.biHeight = -(h as i32); // Top-down DIB
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB;

        let mut pixels = vec![0u8; (w * h * 4) as usize];
        let hdc = CreateCompatibleDC(std::ptr::null_mut());
        let lines = GetDIBits(
            hdc,
            hbmp,
            0,
            h,
            pixels.as_mut_ptr() as *mut _,
            &mut bi,
            DIB_RGB_COLORS,
        );
        let _ = DeleteDC(hdc);
        if !ii.hbmColor.is_null() {
            let _ = DeleteObject(ii.hbmColor as *mut _);
        }
        if !ii.hbmMask.is_null() {
            let _ = DeleteObject(ii.hbmMask as *mut _);
        }
        let _ = DestroyIcon(hicon);

        if lines == 0 {
            return None;
        }

        // Convert BGRA -> RGBA (if alpha channel is all zero on legacy 24-bit icons, force alpha = 255)
        let any_alpha = pixels.chunks_exact(4).any(|px| px[3] != 0);
        for px in pixels.chunks_exact_mut(4) {
            px.swap(0, 2);
            if !any_alpha {
                px[3] = 255;
            }
        }

        let rgba_img = image::RgbaImage::from_raw(w, h, pixels)?;
        let mut out = Cursor::new(Vec::new());
        rgba_img.write_to(&mut out, ImageFormat::Png).ok()?;
        Some(out.into_inner())
    }
}

#[cfg(not(windows))]
fn extract_win32_shell_icon_png(_np: &str) -> Option<Vec<u8>> {
    None
}
