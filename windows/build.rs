fn main() {
    println!("cargo:rerun-if-changed=assets/canopy.ico");
    println!("cargo:rerun-if-changed=assets/canopy.manifest");
    println!("cargo:rerun-if-changed=../web/index.html");
    println!("cargo:rerun-if-changed=../web/styles.css");
    println!("cargo:rerun-if-changed=../web/canvas.js");
    println!("cargo:rerun-if-changed=../web/ops.js");
    println!("cargo:rerun-if-changed=../web/omni.js");
    println!("cargo:rerun-if-changed=../web/icons.js");

    // Only invoke rc.exe / windres when compiling on a Windows host (keeps local `cargo check` on macOS clean).
    #[cfg(windows)]
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "windows" {
        let mut res = winres::WindowsResource::new();
        res.set_icon("assets/canopy.ico");
        res.set_manifest_file("assets/canopy.manifest");
        res.set("ProductName", "Canopy");
        res.set("FileDescription", "Canopy — Spatial File Workspace & Offline Drive Vault");
        res.set("CompanyName", "NeoMyth.ai");
        res.set("LegalCopyright", "Created by NeoMyth.ai — MIT License");
        let _ = res.compile();
    }
}
