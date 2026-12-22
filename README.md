<div align="center">
  <img src="docs/assets/app-icon.png" width="116" alt="Canopy 3D Sail Icon" />
  <h1>Canopy</h1>
  <p><strong>The Native macOS Spatial File Workspace, System Command Center &amp; Offline Drive Vault — created by <a href="https://github.com/neomyth-ai">NeoMyth.ai</a></strong></p>

  <p>
    <a href="https://github.com/neomyth-ai/canopy/releases/download/v2.8.1/Canopy-2.8.1.dmg">
      <img src="https://img.shields.io/badge/Download%20v2.8.1-macOS%20Universal%20DMG-10B981?style=for-the-badge&logo=apple&logoColor=white" alt="Download Canopy v2.8.1 macOS Universal DMG" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/tag/v2.8.1">
      <img src="https://img.shields.io/badge/Release-v2.8.1%20Latest-6366F1?style=for-the-badge&logo=github&logoColor=white" alt="GitHub Release v2.8.1" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Everyday_Ad_60s_1080p.mp4">
      <img src="https://img.shields.io/badge/%E2%96%B6%20Watch%201--Min%20Overview%20Ad-1080p%20HD%20With%20Sound-0284C7?style=for-the-badge" alt="Watch 1-Minute Overview Ad with Sound" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4">
      <img src="https://img.shields.io/badge/%E2%96%B6%2045s%20Feature%20Reel-Studio%20%C2%B7%20Pulse%20%C2%B7%20Search-0EA5E9?style=for-the-badge" alt="Watch 45s 3-Pillar Feature Reel with Sound" />
    </a>
    <img src="https://img.shields.io/badge/macOS-13.0%2B%20(arm64%20%2B%20x86__64)-0F172A?style=for-the-badge" alt="macOS 13+ Universal" />
    <img src="https://img.shields.io/badge/Footprint-0%25%20Idle%20CPU%20%C2%B7%20~85%20MB%20RAM-06B6D4?style=for-the-badge" alt="Feather-Light Native Swift" />
    <img src="https://img.shields.io/badge/Updates-1--Click%20In--App%20OTA-8B5CF6?style=for-the-badge" alt="1-Click In-App OTA Updates" />
    <img src="https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge" alt="MIT License" />
  </p>
</div>

<p align="center">
  <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Everyday_Ad_60s_1080p.mp4" title="Click to watch the full 60-second 1080p Overview Commercial with dynamic score &amp; tactile UI sound design">
    <img src="docs/assets/canopy-everyday-ad-preview.gif" width="100%" alt="Canopy 1-Minute Everyday Commercial Preview — Click for 1080p Video with Sound" />
  </a>
  <br/>
  <sub><strong>🎬 1-Minute Overview Commercial (What Canopy Is, Why It Exists &amp; How It Fits Everyday Mac Life)</strong> — <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Everyday_Ad_60s_1080p.mp4"><strong>Watch Full 60s 1080p HD Ad (With Sound) ↗</strong></a> &nbsp;·&nbsp; <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4"><strong>Watch 45s 3-Pillar Feature Reel ↗</strong></a></sub>
</p>

<p align="center">
  <img src="docs/assets/theme-frosted-glass.png" width="100%" alt="Canopy Studio — Frosted Glass Light Default over Aurora Sky Wallpaper" />
</p>

---

## Three Pillars. Zero Friction. (`10×` Beyond Finder)

Traditional file managers trap you inside a single cramped column window — forcing you to juggle dozens of overlapping Finder tabs across local SSDs, external RAIDs, ZIP archives, Google Drive, OneDrive, and iCloud.

**Canopy `v2.8`** unites four precision native capabilities inside one **`~2.7 MB` universal Swift + AppKit + SQLite FTS5 + WKWebView** macOS application (`0.0%` occluded idle CPU, zero Electron bloat, zero telemetry, zero subscriptions):

### 1. `Canopy Studio` — The Infinite 2D Spatial Canvas
- **Dynamic Custom-Contour Spatial Folder Groups (`⌥⌘G`) & Lock-in-Spot (`⇧⌘L`):** Select any folders (`⌘+Click` headers or `Shift+Drag` marquee lasso) to wrap them into a live `120fps` **SVG Orthogonal Union Contour** (including rounded L-shapes and custom-resized folder silhouettes) that moves together, collapses into a compact summary pill, or **Locks in Spot** while files inside remain 100% live.
- **Unified Multi-Step `⌘Z` / `⇧⌘Z` Spatial Canvas + Disk Undo & Redo:** One chronological 60-step history stack reverses and re-applies **both** spatial canvas changes (`Align to Grid`, `Tree` / `Radial` layouts, Group creation/ungrouping, Lock-in-Spot, folder move/resize, card open/close, Sticky Notes) **and** disk file operations (moves, copies, batch renames, folder flattening, smart organization, and **Put Back** directly from macOS Trash) — accessible via `⌘Z` / `⇧⌘Z` or the floating Spatial Dock **`↶` / `↷`** buttons.
- **`10×` Kernel-Accelerated File Copy Engine:** Instant `O(1)` same-volume **APFS `clonefile` copy-on-write** (`256 MB` in `< 0.3 ms`), **6-lane parallel `<copyfile.h>` streaming** across NVMe/USB-C SSDs (`900+ MB/s` with live pause/cancel & `.canopy-part` resume), and automatic IOKit rotational HDD head-safe serial queuing.
- **Unfurl Folders, Archives & Cloud Drives Side-by-Side:** Click any folder—or `.zip` / `.tar` / `.tar.gz` archive—to unfurl connected child cards across an infinite 2D board wired with **90° Metro Circuit Traces** or **Organic Bezier Branches**, with an adaptive **Zero-Overlap HUD Rail** down to `840×580` split-screen.
- **Git Branch & Dirty Status Pills + Per-Card Quick Shell (`>_`):** Off-thread Git repository detection (`⎇ main`, dirty/untracked badges) and an inline quick command bar inside any folder card.
- **Power File Operations:** **Smart Folder Organizer** (dry-run preview + 1-click undo), **Deep 2-Way Verified Folder Sync** (`SHA-256`), **Transfer Conflict Preflight**, **Single-Pass Checksums** (`CRC32` / `MD5` / `SHA-256` / `SHA-512`), **Offline Format Converter** (`CSV ↔ JSON`, `Markdown → HTML`, image formats), **Kernel `lsof` Lock Unlocker**, **Flatten Folder**, **Spatial Sticky Notes (`⌥⌘N`)**, **Multi-Drive Drop Basket (`⇧⌘B`)**, and **Canvas Movement Lock (`⌘L`)**.
- **Zero-Hydration Cloud Stub Shield:** Safely browses and indexes `Google Drive`, `iCloud Drive`, `OneDrive`, and `Dropbox` cloud-only stubs (`0 B` on disk) via filesystem metadata (`getattrlistbulk`) without triggering accidental multi-gigabyte downloads.

### 2. `Canopy Pulse` — Storage, Silicon & Live Menu Bar Command Center

<p align="center">
  <img src="docs/assets/feature-pulse-overview.png" width="100%" alt="Canopy Pulse — 4-Instrument Storage, Silicon & Volume Command Center" />
</p>

- **4-Instrument Live Kernel Deck (`⇧⌘I`):** Real-time Apple Silicon / Intel CPU, Unified Memory & thermal vitals, unified physical & cloud volume matrix, verified disk reclamation ledger, and interactive **Space Map** treemap.
- **Verified Disk Reclamation (`Sweep` & `Clutter`):** Reclaims leftover `.dmg` / `.pkg` installers (detecting apps already installed in `/Applications`), app scratch caches, opt-in developer caches (`~/.cache`), dormant large files, and exact `SHA-256` duplicates cleanly and reversibly via macOS Trash.
- **Complete App Uninstaller (`Apps`):** Inspects installed applications alongside their associated `~/Library` caches, preferences, saved states, and orphaned leftovers for 1-click app reset or complete Trash removal.
- **Live Dual-Pane macOS Menu Bar HUD:** Always-ready menu bar widget with live `Macintosh HD` Sweep, `Unified RAM` Purify, CPU thermal telemetry, real-time Wi-Fi throughput, and 1-click external drive eject.
- **16-Utility Precision Toolbox:** Includes **Drive Read/Write Speed Benchmark** (`MB/s` sequential + `files/s` metadata), DNS flush, Spotlight re-index, APFS local snapshot inspector, LaunchAgents audit, and network speed test.

### 3. `Omni Search` — `⌘K` In-App & Global `⌥Space` System-Wide Launcher

<p align="center">
  <img src="docs/assets/feature-omni-palette.png" width="94%" alt="Canopy Omni Search — Offline RAID Vault, App Launcher & 24fps Creator Calculator" />
</p>

- **Search Unplugged Hard Drives in `< 1 ms` (`SQLite FTS5 Offline Vault`):** External SSDs and archive RAIDs remain 100% browseable and searchable even when physically disconnected from your Mac.
- **Spotlight & Raycast-Grade App & Settings Launcher (`⌥Space` Anywhere):** Launch any macOS application (with fuzzy & acronym matching, e.g. `sfx`, `drs`) or jump straight to 18 macOS System Settings panes from anywhere on your Mac.
- **Built-In Creator Calculator:** Instant **24fps / 25fps / 30fps / 60fps SMPTE Timecode** math (`360 frames at 24fps → 00:00:15:00`), storage unit conversions (`245 GB to TB`), math expressions, and live `Hex / RGB / HSL` color inspection.
- **Clipboard Vault, Smart Paste & Quick `zsh` Runner:** Search recent clipboard items, smart-paste structured `JSON` / Markdown / text straight onto disk as timestamped files, or execute quick shell commands inline.

### 4. `AI Agent Hub` — Built-In MCP Server, `canopy` CLI & Local OpenAPI (`⇧⌘M`)

- **Native Co-Pilot for Claude, ChatGPT & Gemini (Zero Node/Python Dependencies):** Every `Canopy.app` binary includes a built-in **Model Context Protocol (`--mcp`) stdio server**, a structured **`canopy` CLI** (`--json`), and a **`127.0.0.1` Loopback OpenAPI 3.1 Bridge** (`http://127.0.0.1:47831/openapi.json` with `0600` local Bearer token auth).
- **15 Spatial, Vault & Safe Disk Tools:** Let **Claude Desktop**, **Claude Code**, **Gemini CLI / Antigravity**, **ChatGPT Desktop**, or **Codex** search online + unplugged external drives in `< 5 ms`, inspect virtual archives without extracting, run `10×` kernel-accelerated transfers and dry-run folder organization, and **stage color-coded Spatial Groups & Sticky Notes live on your open 2D Canvas**.
- **Safety-First Guardrails:** Switch instantaneously between **Safe Read & Write (explicit `confirm=true` / `--confirm` required on destructive ops, protected system/user path refusal, Trash + `⌘Z` Undo recovery — permanent delete structurally disabled)** and **Strict Read-Only Mode**, with `0 B` cloud auto-download protection and a live in-app AI Activity & 1-click Undo audit log.

---

## 5 Design Languages × 5 Theme-Paired Fonts + Scenic Wallpapers

Every theme transforms **Studio**, **Pulse**, the **macOS Menu Bar HUD**, and **`⌥Space` Omni Search** simultaneously — paired with 5 curated typefaces (*SF Rounded*, *Avenir Next*, *Helvetica Neue*, *SF Mono*, *New York Serif*) that you can mix and match freely:

| **Frosted Glass** *(Default · SF Rounded · Aurora Sky Refraction)* | **Canopy Aurora** *(Spatial Emerald & Cyan · Avenir Next)* |
| :---: | :---: |
| <img src="docs/assets/theme-frosted-glass.png" alt="Frosted Glass Light Default Theme" /> | <img src="docs/assets/hero-aurora-dark.png" alt="Canopy Aurora Dark Theme" /> |
| **Neo-Brutalism** *(Bold `2.5px` Ink Borders · Hard Shadows · SF Mono)* | **Editorial Bento** *(Swiss Grid · Tangerine & Iris · Helvetica Neue)* |
| <img src="docs/assets/theme-neobrutalism.png" alt="Neo-Brutalism Light Theme" /> | <img src="docs/assets/theme-editorial-bento.png" alt="Editorial Bento Light Theme" /> |

*(Plus **Cinema Console** paired with **New York Serif**, Dark & Light polarity across every design language, 1-click **macOS Desktop Wallpaper import**, custom image backdrops, and live **Optical Blur** & **Contrast Scrim** sliders.)*

---

## Guided First-Run Tour, Live Permissions Checklist & `10×` Mastery Playbook

- **8-Stage Interactive Spotlight Tour & Live TCC Permissions Verifier (`⌘/`):** New users get a guided interactive tour with a live kernel-probed **Permissions & Smooth Access Checklist** confirming exact per-folder and per-volume access (`✓ Desktop` · `✓ Documents` · `✓ Downloads` · mounted SSDs & Cloud mounts · Finder Put-Back Automation · Global `⌥Space` Accessibility) with real-time green visual confirmation the moment a switch is toggled in System Settings.
- **`Finder → Canopy 10×` Mastery Playbook:** Always accessible from the `?` top-bar button (`⌘/`) with side-by-side workflow comparisons, **12 Pro Tips & Hacks**, keyboard cheat sheets, and quick launchers.

---

## Install on macOS (Apple Silicon & Intel)

1. Download [**`Canopy-2.8.1.dmg`**](https://github.com/neomyth-ai/canopy/releases/download/v2.8.1/Canopy-2.8.1.dmg) from [**GitHub Release `v2.8.1`**](https://github.com/neomyth-ai/canopy/releases/tag/v2.8.1).
2. Open the DMG and drag **`Canopy.app`** into **`Applications`**.
3. Launch **Canopy** from `/Applications` or Spotlight (`⌘Space`).
   - *First launch (ad-hoc signed open-source binary):* Right-click **`Canopy.app` → Open** once (or click *Open Anyway* in *System Settings → Privacy & Security*).
   - *Guided setup:* Follow Stage 2 of the built-in **Tour & Permissions Checklist** to confirm Full Disk Access, external volumes, and optional `⌥Space` global launcher trust.
4. **1-Click In-App OTA Updates:** Every future release pushed to GitHub notifies you automatically inside Canopy — click **Update & Restart** for atomic bundle installation and relaunch.

---

## Architecture

```text
canopy/
├── mac/
│   ├── main.swift              # Native AppKit window, App Nap lifecycle, menu bar & WKWebView bridge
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
├── web/
│   ├── index.html              # Studio Canvas, Canopy Pulse deck, Omni palette & Tour/Playbook modals
│   ├── styles.css              # 5 Design Languages × 5 Paired Fonts × Dark/Light modes & 120fps pan fast-path
│   ├── canvas.js               # Infinite Retina canvas, 90° Metro/Bezier wires, Sticky Notes & Living Nodes
│   ├── ops.js                  # Canopy Pulse workbenches, Power Engine UI, Guided Tour & Permissions Checklist
│   ├── omni.js                 # 2-column Omni Search, 24fps SMPTE/Math/Unit evaluator & Spotlight bridge
│   ├── icons.js                # Bespoke multi-tone vector icons for drives, cloud providers & instruments
│   └── assets/                 # Adaptive Dark/Light NeoMyth.ai signature marks
├── promo/                      # 44.5s 1080p30 GSAP HyperFrames Launch Film composition & 48kHz -16 LUFS mixer
├── tools/
│   └── make_icon.py            # Supersampled 2048px -> 1024px 3D Canopy Sail macOS icon generator
├── build.sh                    # Universal (arm64 + x86_64) Swift compiler, codesigner, DMG & OTA ZIP builder
└── release.sh                  # One-command universal release builder & GitHub Releases publisher
```

---

## Build From Source

Requires **macOS 13.0+** and **Xcode Command Line Tools** (`xcode-select --install`) — zero external Swift package or npm build dependencies required:

```bash
git clone https://github.com/neomyth-ai/canopy.git
cd canopy

# Compile universal (arm64 + x86_64) Canopy.app, Canopy-2.8.1.dmg, and OTA Canopy.app.zip
./build.sh

# Launch locally
open build/Canopy.app
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌥Space` | Toggle **Global System-Wide Omni Launcher** (Apps, Offline Vault, 24fps Math, Clipboard) |
| `⌘K` | Open in-app **Omni Search & Command Palette** |
| `⇧⌘I` | Switch between **Studio Canvas** and **Canopy Pulse Command Center** |
| `⇧⌘M` | Open **AI Agent Hub** (1-click MCP, CLI & OpenAPI setup for Claude, ChatGPT & Gemini) |
| `⌥⌘G` / `⌥⇧⌘G` | **Group Selected Folders** into a dynamic contour Spatial Group / **Ungroup** |
| `⇧⌘L` | **Lock / Unlock** active Spatial Group or Folder Card in spot |
| `⌘/` (`?`) | Open **`Finder → Canopy 10×` Mastery Playbook, Guided Tour & Permissions Checklist** |
| `⌘L` | **Lock / Unlock Canvas Movement** (scroll hovered or selected folder without moving canvas) |
| `Space` / `⌘Y` | Toggle native macOS **Quick Look** (`↑` / `↓` / `←` / `→` switches preview live) |
| `⌘R` / `⇧⌘R` | **Refresh All Open Folders & Drives** / **Deep Re-Scan Volumes & Cloud Mounts** |
| `⌘Z` / `⇧⌘Z` | **Multi-Step Undo & Redo** (including **Put Back** from macOS Trash) |
| `⌘[` / `⌘]` / `⌘↑` | Finder **Back** / **Forward** / **Enclosing Parent Folder** |
| `⌥⌘N` | Drop a **Spatial Sticky Note** onto the canvas |
| `⌘O` | Add any Folder, Archive, or Drive to the canvas |
| `⇧⌘N` / `⌃⌘N` | Create **New Folder** / **New Folder with Selection** |
| `⌘I` | Toggle **Dynamic Aspect-Ratio File Inspector** |
| `⇧⌘B` | Toggle **Drop Basket** (multi-drive file staging) |
| `⇧⌘K` | Open **Compare Folders, 2-Way Verified Sync & Duplicate Finder** |
| `⌘1` / `⌘2` / `⌘3` / `⌘4` | Auto-Arrange Canvas: **Tree Right** / **Tree Down** / **Radial Star** / **Tidy Grid** |
| `⌘0` / `⌘9` | Reset to crisp **100% Retina Scale** / **Fit All Cards** |
| `Return` | Inline **Rename** (or **Batch Rename** when multiple items are selected) |
| `⌥⌘C` | Copy full **POSIX Path(s)** to clipboard |
| `Drag` / `⌥ + Drag` | Plain drag **Moves** (or **`⌥+Drag` Copies**) straight into **Finder, Premiere, DaVinci, Final Cut, Slack, or Browsers** |
| `⌘⌫` / `⌥⌘⌫` / `⇧⌘⌫` | Move to Trash / **Delete Immediately** / **Empty Trash** |

---

<div align="center">
  <p>
    <a href="https://github.com/neomyth-ai">
      <img src="docs/assets/neomyth_light.png" height="22" alt="NeoMyth.ai" />
    </a>
  </p>
  <p><sub>Crafted by <a href="https://github.com/neomyth-ai"><strong>NeoMyth.ai</strong></a> · Released under the <a href="LICENSE">MIT License</a></sub></p>
</div>
