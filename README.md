<div align="center">
  <img src="docs/assets/app-icon.png" width="116" alt="Canopy 3D Sail Icon" />
  <h1>Canopy</h1>
  <p><strong>The Native macOS &amp; Windows Spatial File Workspace, System Command Center &amp; Offline Drive Vault — created by <a href="https://github.com/neomyth-ai">NeoMyth.ai</a></strong></p>

  <p>
    <a href="https://github.com/neomyth-ai/canopy/releases/download/v2.9.0/Canopy-2.9.0.dmg">
      <img src="https://img.shields.io/badge/Download%20v2.9.0-macOS%20Universal%20DMG-10B981?style=for-the-badge&logo=apple&logoColor=white" alt="Download Canopy v2.9.0 macOS Universal DMG" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/download/v2.9.0/Canopy-Setup-2.9.0-Windows-x64.exe">
      <img src="https://img.shields.io/badge/Download%20v2.9.0-Windows%2010%2F11%20Setup%20(.exe)-2563EB?style=for-the-badge&logo=windows11&logoColor=white" alt="Download Canopy v2.9.0 Windows 10/11 Setup" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/tag/v2.9.0">
      <img src="https://img.shields.io/badge/Release-v2.9.0%20Latest-6366F1?style=for-the-badge&logo=github&logoColor=white" alt="GitHub Release v2.9.0" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Everyday_Ad_60s_1080p.mp4">
      <img src="https://img.shields.io/badge/%E2%96%B6%20Watch%201--Min%20Overview%20Ad-1080p%20HD%20With%20Sound-0284C7?style=for-the-badge" alt="Watch 1-Minute Overview Ad with Sound" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4">
      <img src="https://img.shields.io/badge/%E2%96%B6%2045s%20Feature%20Reel-Studio%20%C2%B7%20Pulse%20%C2%B7%20Search-0EA5E9?style=for-the-badge" alt="Watch 45s 3-Pillar Feature Reel with Sound" />
    </a>
    <img src="https://img.shields.io/badge/macOS-13.0%2B%20(arm64%20%2B%20x86__64)-0F172A?style=for-the-badge" alt="macOS 13+ Universal" />
    <img src="https://img.shields.io/badge/Windows-10%20%26%2011%20(x64%20%2B%20ARM64)-1E293B?style=for-the-badge" alt="Windows 10 & 11 x64 + ARM64" />
    <img src="https://img.shields.io/badge/Efficiency-0%25%20Idle%20CPU%20%C2%B7%20EcoQoS%20%26%20App%20Nap-06B6D4?style=for-the-badge" alt="Zero Idle CPU · EcoQoS & App Nap" />
    <img src="https://img.shields.io/badge/Updates-1--Click%20In--App%20OTA-8B5CF6?style=for-the-badge" alt="1-Click In-App OTA Updates" />
    <img src="https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge" alt="MIT License" />
  </p>
</div>

<p align="center">
  <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Everyday_Ad_60s_1080p.mp4" title="Click to watch the full 60-second 1080p Overview Commercial with dynamic score &amp; tactile UI sound design">
    <img src="docs/assets/canopy-everyday-ad-preview.gif" width="100%" alt="Canopy 1-Minute Everyday Commercial Preview — Click for 1080p Video with Sound" />
  </a>
  <br/>
  <sub><strong>🎬 1-Minute Overview Commercial (What Canopy Is, Why It Exists &amp; How It Fits Everyday Life)</strong> — <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Everyday_Ad_60s_1080p.mp4"><strong>Watch Full 60s 1080p HD Ad (With Sound) ↗</strong></a> &nbsp;·&nbsp; <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4"><strong>Watch 45s 3-Pillar Feature Reel ↗</strong></a></sub>
</p>

<p align="center">
  <img src="docs/assets/theme-frosted-glass.png" width="100%" alt="Canopy Studio — Frosted Glass Light Default over Aurora Sky Wallpaper" />
</p>

---

## Four Pillars. Zero Friction. (`10×` Beyond Finder &amp; Explorer)

Traditional file managers trap you inside cramped single-folder windows — forcing you to juggle dozens of overlapping Finder or File Explorer tabs across local NVMe SSDs, external RAIDs, ZIP archives, Google Drive, OneDrive, Dropbox, and iCloud.

**Canopy `v2.9`** delivers a unified spatial file workspace and system command center engineered natively for **both macOS and Windows** (`0.0%` quiescent idle CPU, zero Electron bloat, zero telemetry, zero subscriptions):
- **macOS (`13.0+` Apple Silicon &amp; Intel Universal):** `~2.7 MB` pure **Swift + AppKit + SQLite FTS5 + WKWebView** with macOS App Nap &amp; APFS `clonefile` kernel acceleration.
- **Windows (`10` &amp; `11` `x64` + `ARM64`):** `~5.0 MB` installer (`~10 MB` pure **Rust + Win32 + SQLite FTS5 + Microsoft Edge WebView2**) with hardware **Win32 EcoQoS Efficiency Mode**, battery/Energy-Saver throttling, and automatic working-set RAM trimming on minimize.

### 1. `Canopy Studio` — The Infinite 2D Spatial Canvas
- **Dynamic Custom-Contour Spatial Folder Groups (`⌥⌘G` / `Alt+Ctrl+G`) &amp; Lock-in-Spot (`⇧⌘L` / `Shift+Ctrl+L`):** Select any folders (`⌘/Ctrl+Click` headers or `Shift+Drag` marquee lasso) to wrap them into a live `120fps` **SVG Orthogonal Union Contour** (including rounded L-shapes and custom-resized folder silhouettes) that moves together, collapses into a compact summary pill, or **Locks in Spot** while files inside remain 100% live.
- **Unified Multi-Step `⌘Z` / `Ctrl+Z` Spatial Canvas + Disk Undo &amp; Redo:** One chronological 60-step history stack reverses and re-applies **both** spatial canvas changes (`Align to Grid`, `Tree` / `Radial` layouts, Group creation/ungrouping, Lock-in-Spot, folder move/resize, card open/close, Sticky Notes) **and** disk file operations (moves, copies, batch renames, folder flattening, smart organization, and **Put Back** directly from **macOS Trash** or **Windows `$Recycle.Bin`**) — accessible via keyboard or the floating Spatial Dock **`↶` / `↷`** buttons.
- **`10×` Kernel-Accelerated File Copy Engine:** Instant `O(1)` same-volume **APFS `clonefile` copy-on-write** on macOS, **6-lane parallel SSD streaming** across macOS &amp; Windows NVMe/USB-C SSDs (`600–900+ MB/s` with live pause/cancel &amp; `.canopy-part` resume), and automatic rotational HDD head-safe serial queuing (`IOKit` / `STORAGE_SEEK_PENALTY_DESCRIPTOR`).
- **Unfurl Folders, Archives &amp; Cloud Drives Side-by-Side:** Click any folder—or `.zip` / `.tar` / `.tar.gz` archive—to unfurl connected child cards across an infinite 2D board wired with **90° Metro Circuit Traces** or **Organic Bezier Branches**, with an adaptive **Zero-Overlap HUD Rail** down to `840×580` split-screen.
- **Git Branch &amp; Dirty Status Pills + Per-Card Quick Shell (`>_`):** Off-thread Git repository detection (`⎇ main`, dirty/untracked badges) and an inline quick command bar (`zsh` on macOS, `cmd` / PowerShell on Windows) inside any folder card.
- **Power File Operations:** **Smart Folder Organizer** (dry-run preview + 1-click undo), **Deep 2-Way Verified Folder Sync** (`SHA-256`), **Transfer Conflict Preflight**, **Single-Pass Checksums** (`CRC32` / `MD5` / `SHA-256` / `SHA-512`), **Offline Format Converter** (`CSV ↔ JSON`, `Markdown → HTML`, image formats), **File Lock Inspector** (`lsof` on macOS / **Windows Restart Manager** `RmStartSession` on Windows), **Flatten Folder**, **Spatial Sticky Notes**, **Multi-Drive Drop Basket**, and **Canvas Movement Lock (`⌘L` / `Ctrl+L`)**.
- **Zero-Hydration Cloud Stub Shield:** Safely browses and indexes `OneDrive`, `Google Drive`, `iCloud Drive`, and `Dropbox` cloud-only stubs (`0 B` on disk) via native kernel attributes (`getattrlistbulk` on macOS; `FILE_ATTRIBUTE_OFFLINE` / `RECALL_ON_DATA_ACCESS` on Windows) without triggering accidental multi-gigabyte downloads.

### 2. `Canopy Pulse` — Storage, Silicon &amp; Live Menu Bar / System Tray Command Center

<p align="center">
  <img src="docs/assets/feature-pulse-overview.png" width="100%" alt="Canopy Pulse — 4-Instrument Storage, Silicon & Volume Command Center" />
</p>

- **4-Instrument Live System Deck (`⇧⌘I` / `Shift+Ctrl+I`):** Real-time CPU, Memory &amp; power/thermal telemetry, unified physical &amp; cloud volume matrix, verified disk reclamation ledger, and interactive **Space Map** treemap.
- **Verified Disk Reclamation (`Sweep` &amp; `Clutter`):** Reclaims leftover `.dmg` / `.pkg` / `.msi` /Setup `.exe` installers, app scratch caches, opt-in developer caches, dormant large files, and exact `SHA-256` duplicates cleanly and reversibly via macOS Trash / Windows Recycle Bin.
- **Installed App Inspector &amp; Uninstaller (`Apps`):** Audits installed applications alongside associated library/AppData caches, preferences, and leftovers across macOS `/Applications` and Windows Registry uninstall entries.
- **Live macOS Menu Bar &amp; Windows System Tray Companion HUD:** Always-ready status companion synced with all 5 design languages, featuring live disk sweep, memory diagnostics, CPU load, network throughput, and 1-click drive tools.
- **Precision Utility Toolbox:** Includes **Drive Read/Write Speed Benchmark** (`MB/s` sequential + `files/s` metadata), DNS cache flush, search index tools, startup/LaunchAgents audit, and network latency/speed test.

### 3. `Omni Search` — `⌘K` / `Ctrl+K` In-App &amp; Global `⌥Space` / `Alt+Space` System-Wide Launcher

<p align="center">
  <img src="docs/assets/feature-omni-palette.png" width="94%" alt="Canopy Omni Search — Offline RAID Vault, App Launcher & 24fps Creator Calculator" />
</p>

- **Search Unplugged Hard Drives in `< 1 ms` (`SQLite FTS5 Offline Vault`):** External SSDs, `D:\`–`Z:\` volumes, and archive RAIDs remain 100% browseable and searchable even when physically disconnected.
- **System-Wide App &amp; Settings Launcher (`⌥Space` on macOS · `Alt+Space` on Windows):** Launch any installed macOS `.app` or Windows Start Menu app (with fuzzy &amp; acronym matching) or jump straight to macOS System Settings / Windows `ms-settings:` panes from anywhere.
- **Built-In Creator Calculator:** Instant **24fps / 25fps / 30fps / 60fps SMPTE Timecode** math (`360 frames at 24fps → 00:00:15:00`), storage unit conversions (`245 GB to TB`), math expressions, and live `Hex / RGB / HSL` color inspection.
- **Clipboard Vault, Smart Paste &amp; Quick Shell Runner:** Search recent clipboard items, smart-paste structured `JSON` / Markdown / screenshots straight onto disk as timestamped files, or execute quick shell commands inline.

### 4. `AI Agent Hub` — Built-In MCP Server, `canopy` CLI &amp; Local OpenAPI (`⇧⌘M` / `Shift+Ctrl+M`)

- **Native Co-Pilot for Claude, ChatGPT &amp; Gemini (Zero Node/Python Dependencies):** Both macOS `Canopy` and Windows `canopy-cli.exe` include a built-in **Model Context Protocol (`--mcp`) stdio server**, a structured **`canopy` CLI** (`--json`), and a **`127.0.0.1` Loopback OpenAPI 3.1 Bridge** (`http://127.0.0.1:47831/openapi.json` with local Bearer token auth).
- **15 Spatial, Vault &amp; Safe Disk Tools:** Let **Claude Desktop**, **Claude Code**, **Gemini CLI / Antigravity**, **ChatGPT Desktop**, or **Codex** search online + unplugged external drives in `< 5 ms`, inspect virtual archives without extracting, run `10×` parallel transfers and dry-run folder organization, and **stage color-coded Spatial Groups &amp; Sticky Notes live on your open 2D Canvas**.
- **Safety-First Guardrails:** Switch instantaneously between **Safe Read &amp; Write** (explicit `confirm=true` / `--confirm` required on destructive ops, protected system/user path refusal across `/` &amp; `C:\Windows\System32`, Trash / Recycle Bin + Undo Put-Back recovery — permanent delete structurally disabled) and **Strict Read-Only Mode**, with `0 B` cloud auto-download protection and a live in-app AI Activity Audit Log.

---

## 5 Design Languages × 5 Theme-Paired Fonts + Scenic Wallpapers

Every theme transforms **Studio**, **Pulse**, the **Menu Bar / System Tray Companion**, and **Global Omni Search** simultaneously — paired with 5 curated typography stacks (*Optical Rounded*, *Spatial Geometric*, *Swiss Neo-Grotesque*, *Technical Brutalist Mono*, *Editorial Cinema Serif*) that you can mix and match freely:

| **Frosted Glass** *(Default · Optical Rounded · Aurora Sky Refraction)* | **Canopy Aurora** *(Spatial Emerald &amp; Cyan · Geometric Sans)* |
| :---: | :---: |
| <img src="docs/assets/theme-frosted-glass.png" alt="Frosted Glass Light Default Theme" /> | <img src="docs/assets/hero-aurora-dark.png" alt="Canopy Aurora Dark Theme" /> |
| **Neo-Brutalism** *(Bold `2.5px` Ink Borders · Hard Shadows · Mono)* | **Editorial Bento** *(Swiss Grid · Tangerine &amp; Iris · Neo-Grotesque)* |
| <img src="docs/assets/theme-neobrutalism.png" alt="Neo-Brutalism Light Theme" /> | <img src="docs/assets/theme-editorial-bento.png" alt="Editorial Bento Light Theme" /> |

*(Plus **Cinema Console** paired with **Editorial Serif**, Dark &amp; Light polarity across every design language, 1-click **Desktop Wallpaper import**, custom image backdrops, and live **Optical Blur** &amp; **Contrast Scrim** sliders.)*

---

## Installation

### Install on macOS (`13.0+` — Apple Silicon &amp; Intel Universal)
1. Download [**`Canopy-2.9.0.dmg`**](https://github.com/neomyth-ai/canopy/releases/download/v2.9.0/Canopy-2.9.0.dmg) from [**GitHub Release `v2.9.0`**](https://github.com/neomyth-ai/canopy/releases/tag/v2.9.0).
2. Open the DMG and drag **`Canopy.app`** into **`Applications`**.
3. Launch **Canopy** from `/Applications` or Spotlight (`⌘Space`).
   - *First launch (ad-hoc signed open-source binary):* Right-click **`Canopy.app` → Open** once (or click *Open Anyway* in *System Settings → Privacy &amp; Security*).
   - *Guided setup:* Follow Stage 2 of the built-in **Tour &amp; Permissions Checklist** (`⌘/`) to confirm Full Disk Access, external volumes, and optional `⌥Space` global launcher trust.
4. **1-Click In-App OTA Updates:** Every future release pushed to GitHub notifies you automatically inside Canopy — click **Update &amp; Restart** for atomic bundle installation and relaunch.

### Install on Windows (`Windows 10` &amp; `Windows 11` — `x64` &amp; `ARM64`)
1. **Standard Installer (`x64`):** Download and run [**`Canopy-Setup-2.9.0-Windows-x64.exe`**](https://github.com/neomyth-ai/canopy/releases/download/v2.9.0/Canopy-Setup-2.9.0-Windows-x64.exe) (installs per-user with zero UAC elevation required, registers Start Menu shortcuts, and optionally adds `canopy` CLI / MCP to your `PATH`).
   - **Zero-Install Portable Bundles:** Prefer a portable zip? Download [**`Windows-Canopy-2.9.0-x64-Portable.zip`**](https://github.com/neomyth-ai/canopy/releases/download/v2.9.0/Windows-Canopy-2.9.0-x64-Portable.zip) or [**`Windows-Canopy-2.9.0-arm64-Portable.zip`**](https://github.com/neomyth-ai/canopy/releases/download/v2.9.0/Windows-Canopy-2.9.0-arm64-Portable.zip) (Surface / Snapdragon X Elite native ARM64) and run `Canopy.exe`.
   - *First launch (unsigned open-source binary):* If Windows SmartScreen appears, click **More info → Run anyway**. Microsoft Edge WebView2 Runtime is built into Windows 11 and current Windows 10 PCs.
2. **Battery &amp; Efficiency Built In:** Canopy automatically runs background workers in **Win32 EcoQoS Efficiency Mode**, trims WebView2 RAM when minimized to the system tray, and uses `0.0%` idle CPU.
3. **1-Click In-App OTA Updates:** Future Windows releases download and install silently (`/VERYSILENT`) directly from inside Canopy.

---

## Architecture

```text
canopy/
├── mac/                        # Native macOS Engine (Swift + AppKit + WKWebView + SQLite FTS5)
│   ├── main.swift              # AppKit window, App Nap lifecycle, menu bar & WKWebView bridge
│   ├── Models.swift            # 9-key APFS getattrlistbulk inspector (zero cloud hydration) & drive discovery
│   ├── IndexDB.swift           # Dual-handle SQLite WAL + external-content FTS5 offline drive vault
│   ├── FileOps.swift           # Finder operations, SHA-256 folder compare, off-thread Git status & batch rename
│   ├── PowerEngine.swift       # Inline Archive VFS, multi-step Undo/Redo, Sync, Checksums, Organizer & Benchmark
│   ├── AgentBridge.swift       # Built-in MCP stdio server, canopy CLI, 127.0.0.1 OpenAPI 3.1 bridge & 1-click AI setup
│   ├── PulseSystemCare.swift   # Multi-core parallel storage sweep, App Uninstaller, kernel vitals & TCC verifier
│   ├── MenuBarWidget.swift     # Dual-pane macOS status bar HUD synced with all 5 themes & fonts
│   ├── OmniEngine.swift        # Global ⌥Space floating launcher, App/Settings catalog & Clipboard Vault
│   ├── QuickLookBridge.swift   # Native Spacebar QLPreviewPanel, 2x Retina aspect thumbs, Cmd+Drag & wallpapers
│   └── AutoUpdater.swift       # In-app GitHub Releases OTA downloader, atomic bundle swap & auto-restart
├── windows/                    # Native Windows 10/11 Engine (Rust + Win32 + Edge WebView2 + SQLite FTS5)
│   ├── src/main.rs             # Shared WebView2 context (Main + Tray HUD + Alt+Space), EcoQoS & ReadDirectoryChangesW
│   ├── src/bin/canopy_cli.rs   # Synchronous CONSOLE-subsystem companion for PowerShell, CMD & MCP stdio
│   ├── src/power.rs            # Win32 EcoQoS Efficiency Mode, AC/Battery Saver & EmptyWorkingSet RAM trimmer
│   ├── src/fs_ops.rs           # 6-lane SSD copy, Cloud-Files 0B shield, $Recycle.Bin Put-Back Undo & Restart Manager
│   ├── src/index_db.rs         # Bundled SQLite WAL + FTS5 offline vault across A:–Z: drives
│   ├── src/pulse.rs            # Live CPU/RAM/Volume/Space-Map telemetry, Sweep reclamation & Registry App Inspector
│   ├── src/omni.rs             # Start Menu .lnk + ms-settings: catalog, SMPTE/unit math & Clipboard Vault
│   ├── src/agent_bridge.rs     # 15-tool MCP stdio server, canopy-cli, 127.0.0.1 OpenAPI 3.1 & multi-env test suites
│   ├── src/thumbs.rs           # Fast image thumbnail transcoder & Windows desktop wallpaper bridge
│   ├── src/updater.rs          # Architecture-aware GitHub Releases OTA downloader & silent Inno Setup updater
│   └── installer/canopy.iss    # Modern per-user / all-users LZMA2 Inno Setup 6 installer definition
├── web/                        # Shared 120fps Spatial UI (Embedded natively on Windows, bundled on macOS)
│   ├── index.html              # Studio Canvas, Canopy Pulse deck, Omni palette & Tour/Playbook modals
│   ├── styles.css              # 5 Design Languages × 5 Paired Fonts × Dark/Light modes & 120fps pan fast-path
│   ├── canvas.js               # Infinite Retina/HiDPI canvas, Orthogonal Group contours, Sticky Notes & Wires
│   ├── ops.js                  # Canopy Pulse workbenches, Power Engine UI, AI Agent Hub & Guided Tour
│   ├── omni.js                 # 2-column Omni Search, 24fps SMPTE/Math/Unit evaluator & Spotlight bridge
│   └── icons.js                # Bespoke multi-tone vector icons for drives, cloud providers & instruments
├── .github/workflows/          # Automated Windows 10/11 (x64 + ARM64) build, multi-env, EcoQoS & WebView2 GUI CI
├── promo/ & promo_ad/          # 1080p30 GSAP HyperFrames Launch Film & 60s Overview Commercial compositions
├── build.sh                    # Universal macOS (arm64 + x86_64) Swift compiler, codesigner, DMG & OTA ZIP builder
└── release.sh                  # Cross-platform macOS + Windows GitHub Releases publisher
```

---

## Build From Source

### macOS (`13.0+` with Xcode Command Line Tools)
```bash
git clone https://github.com/neomyth-ai/canopy.git
cd canopy

# Compile universal (arm64 + x86_64) Canopy.app, Canopy-2.9.0.dmg, and OTA Canopy.app.zip
./build.sh
open build/Canopy.app
```

### Windows (`Windows 10/11` with Rust `1.80+` MSVC Toolchain)
```powershell
git clone https://github.com/neomyth-ai/canopy.git
cd canopy\windows

# Build native release binaries (Canopy.exe + canopy-cli.exe) with embedded web/ assets & bundled SQLite FTS5
cargo build --release --bins

# Run automated 16/16 safety, 12/12 multi-environment/EcoQoS, and 80-assertion live WebView2 GUI verification
.\target\release\canopy-cli.exe test-safety
.\target\release\canopy-cli.exe test-environments
.\target\release\Canopy.exe --selftest
```

---

## Keyboard Shortcuts

| macOS | Windows | Action |
|---|---|---|
| `⌥Space` | `Alt+Space` | Toggle **Global System-Wide Omni Launcher** (Apps, Offline Vault, 24fps Math, Clipboard) |
| `⌘K` | `Ctrl+K` | Open in-app **Omni Search &amp; Command Palette** |
| `⇧⌘I` | `Shift+Ctrl+I` | Switch between **Studio Canvas** and **Canopy Pulse Command Center** |
| `⇧⌘M` | `Shift+Ctrl+M` | Open **AI Agent Hub** (1-click MCP, CLI &amp; OpenAPI setup for Claude, ChatGPT &amp; Gemini) |
| `⌥⌘G` / `⌥⇧⌘G` | `Alt+Ctrl+G` / `Alt+Shift+Ctrl+G` | **Group Selected Folders** into a dynamic contour Spatial Group / **Ungroup** |
| `⇧⌘L` | `Shift+Ctrl+L` | **Lock / Unlock** active Spatial Group or Folder Card in spot |
| `⌘/` (`?`) | `Ctrl+/` (`?`) | Open **`10×` Mastery Playbook, Guided Tour &amp; System Checklist** |
| `⌘L` | `Ctrl+L` | **Lock / Unlock Canvas Movement** (scroll hovered or selected folder without moving canvas) |
| `Space` / `⌘Y` | `Space` | Toggle **Quick Preview** (`↑` / `↓` / `←` / `→` switches preview live) |
| `⌘R` / `⇧⌘R` | `Ctrl+R` (`F5`) / `Shift+Ctrl+R` | **Refresh All Open Folders &amp; Drives** / **Deep Re-Scan Volumes &amp; Cloud Mounts** |
| `⌘Z` / `⇧⌘Z` | `Ctrl+Z` / `Ctrl+Y` (`Shift+Ctrl+Z`) | **Multi-Step Undo &amp; Redo** (including **Put Back** from macOS Trash &amp; Windows Recycle Bin) |
| `⌘[` / `⌘]` / `⌘↑` | `Alt+←` / `Alt+→` / `Alt+↑` | **Back** / **Forward** / **Enclosing Parent Folder** |
| `⌥⌘N` | `Alt+Ctrl+N` | Drop a **Spatial Sticky Note** onto the canvas |
| `⌘O` | `Ctrl+O` | Add any Folder, Archive, or Drive to the canvas |
| `⇧⌘N` / `⌃⌘N` | `Shift+Ctrl+N` | Create **New Folder** / **New Folder with Selection** |
| `⌘I` | `Ctrl+I` (`Alt+Enter`) | Toggle **Dynamic Aspect-Ratio File Inspector** |
| `⇧⌘B` | `Shift+Ctrl+B` | Toggle **Drop Basket** (multi-drive file staging) |
| `⇧⌘K` | `Shift+Ctrl+K` | Open **Compare Folders, 2-Way Verified Sync &amp; Duplicate Finder** |
| `⌘1` / `⌘2` / `⌘3` / `⌘4` | `Ctrl+1` / `Ctrl+2` / `Ctrl+3` / `Ctrl+4` | Auto-Arrange Canvas: **Tree Right** / **Tree Down** / **Radial Star** / **Tidy Grid** |
| `⌘0` / `⌘9` | `Ctrl+0` / `Ctrl+9` | Reset to crisp **100% Native Scale** / **Fit All Cards** |
| `Return` | `F2` / `Enter` | Inline **Rename** (or **Batch Rename** when multiple items are selected) |
| `⌥⌘C` | `Alt+Ctrl+C` | Copy full **File Path(s)** to clipboard |
| `Drag` / `⌥ + Drag` | `Drag` / `Alt + Drag` | Drag **Moves** (or **Copies**) straight into **Finder, Explorer, Premiere, DaVinci, Slack, or Browsers** |
| `⌘⌫` / `⇧⌘⌫` | `Delete` / `Shift+Delete` | Move to Trash or Recycle Bin / **Empty Trash or Recycle Bin** |

---

<div align="center">
  <p>
    <a href="https://github.com/neomyth-ai">
      <img src="docs/assets/neomyth_light.png" height="22" alt="NeoMyth.ai" />
    </a>
  </p>
  <p><sub>Crafted by <a href="https://github.com/neomyth-ai"><strong>NeoMyth.ai</strong></a> · Released under the <a href="LICENSE">MIT License</a></sub></p>
</div>
