<div align="center">
  <img src="docs/assets/app-icon.png" width="116" alt="Canopy 3D Sail Icon" />
  <h1>Canopy</h1>
  <p><strong>The Native macOS Spatial File Workspace &amp; Offline Drive Vault — created by <a href="https://github.com/neomyth-ai">NeoMyth.ai</a></strong></p>

  <p>
    <a href="https://github.com/neomyth-ai/canopy/releases/download/v2.5.0/Canopy-2.5.0.dmg">
      <img src="https://img.shields.io/badge/Download%20v2.5.0-macOS%20Universal%20DMG-10B981?style=for-the-badge&logo=apple&logoColor=white" alt="Download Canopy v2.5.0 macOS Universal DMG" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/tag/v2.5.0">
      <img src="https://img.shields.io/badge/Release-v2.5.0%20Latest-6366F1?style=for-the-badge&logo=github&logoColor=white" alt="GitHub Release v2.5.0" />
    </a>
    <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4">
      <img src="https://img.shields.io/badge/%E2%96%B6%20Watch%20Launch%20Film-1080p%20HD%20With%20Sound-0284C7?style=for-the-badge" alt="Watch 1080p Launch Film with Sound" />
    </a>
    <img src="https://img.shields.io/badge/macOS-13.0%2B%20(arm64%20%2B%20x86__64)-0F172A?style=for-the-badge" alt="macOS 13+ Universal" />
    <img src="https://img.shields.io/badge/Footprint-0%25%20Idle%20CPU%20%C2%B7%20~75%20MB%20RAM-06B6D4?style=for-the-badge" alt="Feather-Light Native Swift" />
    <img src="https://img.shields.io/badge/Updates-1--Click%20In--App%20OTA-8B5CF6?style=for-the-badge" alt="1-Click In-App OTA Updates" />
    <img src="https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge" alt="MIT License" />
  </p>
</div>

<p align="center">
  <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4" title="Click to watch the full 1080p Launch Film with dynamic score &amp; tactile UI sound design">
    <img src="docs/assets/canopy-launch-preview.gif" width="100%" alt="Canopy Launch Film Motion Preview — Click for 1080p Video with Sound" />
  </a>
  <br/>
  <sub><strong>🎬 Launch Film Preview</strong> — <a href="https://github.com/neomyth-ai/canopy/releases/latest/download/Canopy_Launch_Film_1080p.mp4"><strong>Watch / Download Full 1080p Launch Film (with Score &amp; Tactile UI Sound) ↗</strong></a></sub>
</p>

<p align="center">
  <img src="docs/assets/hero-aurora-dark.png" width="100%" alt="Canopy Spatial File Workspace — Canopy Aurora Dark Theme" />
</p>

---

## Why Canopy?

Traditional file managers trap you inside a single tunnel-vision window — forcing you to juggle dozens of overlapping Finder tabs across local SSDs, external RAID drives, Google Drive, OneDrive, and iCloud.

**Canopy** turns your entire storage ecosystem into a fluid, 100% native Retina **2D Spatial Canvas** built in **Swift + AppKit + SQLite FTS5 + WebKit** (`1.7 MB` universal installer, zero Electron bloat, zero telemetry, zero subscriptions):

- **See Your Whole Project Graph at Once:** Click any folder to unfurl connected child nodes across an infinite canvas. Drag files directly between distant branches, pin **Spatial Sticky Notes & Zone Headers (`⌥⌘N`)** right beside active folders, and save complete multi-drive boards as named **Canvases**.
- **Search & Browse External Hard Drives Even When Unplugged (`Offline Vault`):** Canopy silently indexes external SSDs and RAIDs using an $O(1)$ external-content SQLite FTS5 engine. When you unplug a drive on the road, its folder hierarchy remains browseable and searchable in milliseconds via **`⌘K`**.
- **Zero-Hydration Cloud Storage Protection:** Safely inspects `Google Drive`, `OneDrive`, `Dropbox`, and `iCloud Drive` cloud-only stubs (`0 B` allocated on disk) using filesystem metadata alone — **never** triggering accidental multi-gigabyte cloud video downloads during browsing or indexing.
- **100% macOS Finder Parity + Creative Studio Superpowers:** Native `Spacebar` Quick Look, seamless **plain drag-and-drop** straight into **Finder / Premiere Pro / DaVinci Resolve / Final Cut Pro / Slack / Browsers** (`Move` by default, `⌥+Drag` to `Copy`), **Multi-Drive Drop Basket** (with 1-drag **`⇪ Drag All`**), **2-Folder Diff & SHA-256 Duplicate Finder**, **Batch Rename**, **Dynamic Aspect-Ratio Media Inspector**, and **1-Click In-App OTA Updates**.

---

## 5 Design Languages × Dark & Light Modes + Custom Wallpapers

Canopy isn't locked into a single utilitarian skin. Open **Theme Studio** (or flip **Dark / Light Mode** in 1 click from the top bar) to transform the entire workspace across **5 distinct design systems (`10` total theme variants)**:

| **Frosted Glassmorphism** *(Custom / macOS Desktop Wallpaper Refraction)* | **Neo-Brutalism** *(Bold `2.5px` Ink Borders & Hard Offset Shadows)* |
| :---: | :---: |
| <img src="docs/assets/theme-frosted-glass.png" alt="Frosted Glassmorphism Theme over Scenic Wallpaper" /> | <img src="docs/assets/theme-neobrutalism.png" alt="Neo-Brutalism Light Theme" /> |
| **Editorial Bento** *(Swiss `18px` Cards · Tangerine, Iris & Chartreuse)* | **Theme & Wallpaper Studio + 1-Click OTA Auto-Updater** |
| <img src="docs/assets/theme-editorial-bento.png" alt="Editorial Bento Light Theme" /> | <img src="docs/assets/feature-theme-studio-ota.png" alt="Theme Studio and Floating In-App OTA Update Notification" /> |

### Deep Visual Customization
- **Custom & macOS Desktop Wallpaper Engine:** Import your active **macOS Desktop `.heic` wallpaper** in 1 click, pick any image from your Mac, or choose from 4 built-in vector/mesh backdrops (*Misty Highlands*, *Aurora Sky*, *Sunset Dunes*, *Pastel Prism*) with live **Optical Blur (`0–36px`)** and **Contrast Scrim (`0–85%`)** sliders.
- **3 Switchable Connection Wire Geometries:** Toggle live from the bottom **Spatial Dock** between **90° Metro Circuit Traces** (with rounded corners & directional midpoint ticks), **Organic Bezier Branches**, and **Minimal Direct Threads**.
- **4 Canvas Backdrop Surfaces:** Switch between **Architectural Crosshairs**, **Clean Studio Matte**, **Precision Dot Matrix**, and **Scenic Wallpapers**.
- **3 Branch Color Intelligence Engines:** Automatic **Depth Spectrum**, **Content Semantic** (auto-tinting Video, Image, Audio, and Doc folders), or **Root Thread Inheritance** — plus per-card custom color overrides and **4 Retina Density Scales (`12px–15px`)**.

---

## Signature Workflow Features

<p align="center">
  <img src="docs/assets/feature-omni-palette.png" width="92%" alt="Canopy Cmd+K Omni-Search & Offline RAID Vault Results" />
</p>

1. **Centered `⌘K` Command & Offline Vault Palette:** Run studio actions (*Switch Theme*, *Add Sticky Note*, *Compare Folders*, *Check for Updates*) and search hundreds of thousands of files across mounted drives **and unplugged offline vaults** from one unified keyboard bar.
2. **Floating Bottom-Center Spatial HUD Dock:** Quick-access controls for `Hand Pan`, `Auto-Chain`, `4 Auto-Layouts` (*Tree Right*, *Tree Down*, *Radial Star*, *Tidy Grid*), `Wire & Surface Switchers`, `+ Sticky Note`, `100% Retina Zoom`, `Fit All`, and the interactive **Retina Minimap**.
3. **Living Folder Nodes:** Every folder card displays a `3.5px` **Media Composition Spectrum Bar** (*Video · Images · Audio · Docs · Code · Folders*) right beneath its header, plus 1-click **Quick Filter Pills** (`All · Folders · Media · Audio · Docs`) to isolate takes inside dense directories.
4. **Spatial Sticky Notes & Zone Frames (`⌥⌘N`):** Drop color-coded sticky notes or dashed architectural **Zone Headers** (e.g., `PICTURE LOCK`, `CLIENT DELIVERABLES`) directly onto the canvas alongside live folders.
5. **Drop Basket (Multi-Drive File Staging — `⇧⌘B`):** Collect files from 5 different folders or drives into a floating staging drawer, then batch **Move** or **Copy** everything into your destination card in one atomic operation.
6. **2-Folder Diff & Duplicate Finder (`⇧⌘K`):** Compare any two folders (on canvas or via `Browse…`) to highlight `Only in A`, `Only in B`, `Modified Size/Content`, and exact **SHA-256 content duplicates** — or scan a single folder for internal duplicates.
7. **Dynamic Aspect-Ratio Inspector (`⌘I`):** True native aspect-ratio previews (`9:16` vertical reels, `A4` PDFs, `1:1` plates, `16:9` rushes — never forced into a cropped box), inline video/audio playback, resolution/FPS/duration readout, Finder Color Tags, and 1-click / right-click **Copy POSIX Path**.
8. **Complete macOS Finder Feature Parity:**
   - **Columns & Grouping:** Toggle `Date Modified`, `Date Created`, `File Kind`, `Size`, and opt-in `Calculate All Folder Sizes`; categorize/group any card by `Kind`, `Date Modified`, `Date Created`, `Size`, or `Finder Tag`.
   - **File Operations:** `New Folder with Selection (⌃⌘N)`, `Batch Rename` (*Find/Replace*, *Prefix/Suffix*, *Numbered Sequence `001`*), `Compress to ZIP`, `Extract Archive`, `Make Alias (⌃⌘A)`, `New Text File`, `Show Package Contents`, `Open in Terminal (⌥⌘T)`, `Undo (⌘Z)`, and `Empty Trash (⇧⌘⌫)`.
9. **Zero-Lag Live Filesystem Sync & Feather-Light Battery Architecture:**
   - **Triple-Engine Real-Time Directory Watcher (`< 60ms`):** Combines macOS CoreServices `FSEventStream` (`NoDefer` + `FileEvents`), per-folder kernel `VNode` (`DispatchSourceFileSystemObject`) watchers, and a self-healing POSIX content-signature reconciler so file additions, moves, renames, and Google Drive / iCloud `CloudStorage` syncs appear instantaneously — even while Canopy sits side-by-side behind Finder, Chrome, or Premiere Pro.
   - **Occlusion-Aware App Nap:** Automatically suspends background reconciliation timers whenever Canopy's window is minimized, hidden, or occluded — dropping occluded background CPU to **`0.0%`**.
   - **Paced Efficiency-Core Indexer:** `4 MB` capped SQLite WAL cache, per-item `autoreleasepool` draining, 12-hour volume crawl cooldown, and `240`-row progressive DOM virtualization keep steady-state memory around **`~80–95 MB`**.
10. **1-Click In-App OTA Auto-Updater:** Connected directly to `github.com/neomyth-ai/canopy/releases`. Whenever a new release is published, Canopy automatically displays a floating in-app **`NEW UPDATE AVAILABLE`** card — click **`Update & Restart`** (or check manually in **Settings → Software Updates**) for seamless atomic installation and relaunch.

---

## What's New in `v2.5.0` — Canopy Studio Pillar Release

- **Full-Page `Canopy Studio` Workspace (`⇧⌘I` / Sidebar Pillar Switcher):**
  - **Two Flagship Workspace Pillars:** Switch seamlessly between the **2D Spatial Canvas** and **Canopy Studio** — a dedicated full-page visual command center for all your Internal SSDs, External Drives, Offline Vaults, and Cloud Storage Accounts.
  - **Calm, Anxiety-Free Live Transparency Bar:** Real-time plain-English status strip at the top of Canopy Studio translates every background action (*standing guard quietly*, *cataloging metadata only*, *cloud syncing*, *byte-verified transfers*) into simple human language with permanent guarantees (**`0 B Cloud Auto-Download` · `100% On-Device AI` · `Zero Silent Deletions`**).
  - **Drive-Wise & Cloud-Account-Clear Architecture:** Dedicated 3-tier visual cards separate **Cloud Storage Accounts** (showing exact account identity plus dual-track **`Cached on Your Mac SSD`** vs **`0 B Online-Only in Cloud`** meters), **Internal Mac SSDs** (with `/Applications` installed-app analytics), and **External / Offline Vaults** — plus a 1-click **Viewing Scope Bar** to filter the entire Studio to any single drive or cloud account.
  - **Interactive Visual Space Map (Bento Treemap) & Cloud/Drive Explorer:** Proportional treemap blocks, ranked top folders, SVG radial health & media donut charts, **1-Click Safe Care**, 8 guided drive-badged cleanup categories (including unused heavy Mac apps & SHA-256 duplicates), and a drive-aware **`Ask Local AI`** concierge.
- **Byte-Accurate Copy/Move Progress HUD & Real-Time Cloud Sync Telemetry (`v2.3.0`):** Live floating & status-bar progress indicators (`MB/s` throughput) + real-time macOS `FileProvider` **Cloud Sync Status (`Google Drive`, `iCloud Drive`, `OneDrive`, `Dropbox`)**.
- **Clean Finder-Style Path Pill, iPad Sidecar Responsive Polish, Canvas Lock (`⌘L`) & Live Quick Look Nav (`↑`/`↓`).**

---

## Install on macOS (Apple Silicon & Intel)

1. Download [**`Canopy-2.5.0.dmg`**](https://github.com/neomyth-ai/canopy/releases/download/v2.5.0/Canopy-2.5.0.dmg) from [**GitHub Release `v2.5.0`**](https://github.com/neomyth-ai/canopy/releases/tag/v2.5.0).
2. Open the DMG and drag **`Canopy.app`** into **`Applications`**.
3. Launch **Canopy** from `/Applications` or Spotlight (`⌘ Space`).
   - *First launch (ad-hoc signed open-source binary):* Right-click **`Canopy.app` → Open** once (or click *Open Anyway* in *System Settings → Privacy & Security*).
   - *Optional (zero folder prompts across all external drives):* Grant Canopy **Full Disk Access** in *System Settings → Privacy & Security → Full Disk Access*.
4. **Automatic Future Updates:** Every future release pushed to GitHub notifies you automatically inside Canopy — just click **Update & Restart**.

---

## Architecture

```text
canopy/
├── mac/
│   ├── main.swift              # Native AppKit window, App Nap lifecycle, menu bar & WKWebView bridge
│   ├── Models.swift            # Metadata-only FSInspector (zero cloud hydration) & drive discovery
│   ├── IndexDB.swift           # Dual-handle SQLite WAL + external-content FTS5 offline drive vault
│   ├── FileOps.swift           # Full Finder operations, SHA-256 folder compare, batch rename & archives
│   ├── QuickLookBridge.swift   # Native Spacebar QLPreviewPanel, 2x Retina aspect thumbs, Cmd+Drag & wallpapers
│   └── AutoUpdater.swift       # In-app GitHub Releases OTA downloader, atomic bundle swap & auto-restart
├── web/
│   ├── index.html              # 3-part Omni-Bar header, Floating Spatial HUD Dock & Studio modals
│   ├── styles.css              # 5 Design Languages × Dark/Light modes, glass refraction & 120fps pan fast-path
│   ├── canvas.js               # Infinite Retina canvas, 90° Metro/Bezier wires, Sticky Notes & Living Nodes
│   ├── ops.js                  # Cmd+K Command Palette, Finder context menus, Inspector & Compare UI
│   ├── icons.js                # Bespoke multi-tone vector icons for drives, cloud providers & media
│   └── assets/                 # Adaptive Dark/Light NeoMyth.ai signature marks
├── tools/
│   └── make_icon.py            # Supersampled 2048px -> 1024px 3D Canopy Sail macOS icon generator
├── docs/
│   └── assets/                 # README Retina showcase screenshots & brand artwork
├── build.sh                    # Universal (arm64 + x86_64) Swift compiler, codesigner, DMG & OTA ZIP builder
└── release.sh                  # One-command universal release builder & GitHub Releases publisher
```

---

## Build From Source

Requires **macOS 13.0+** and **Xcode Command Line Tools** (`xcode-select --install`) — zero external Swift package or npm build dependencies required:

```bash
git clone https://github.com/neomyth-ai/canopy.git
cd canopy

# Compile universal (arm64 + x86_64) Canopy.app, Canopy-2.5.0.dmg, and OTA Canopy.app.zip
./build.sh

# Launch locally
open build/Canopy.app
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` | Open **Command & Offline Vault Search Palette** |
| `⇧⌘I` | Open **Storage Command Center & Local AI Maintenance Advisor** |
| `⌘L` | **Lock / Unlock Canvas Movement** (scroll hovered or selected folder without moving canvas) |
| `Space` / `⌘Y` | Toggle native macOS **Quick Look** (`↑` / `↓` / `←` / `→` switches preview live) |
| `⌘[` / `⌘]` / `⌘↑` | Finder **Back** / **Forward** / **Enclosing Parent Folder** |
| `⌥⌘N` | Drop a **Spatial Sticky Note** onto the canvas |
| `⌘O` | Add any Folder or Drive to the canvas |
| `⇧⌘N` | Create **New Folder** in active card |
| `⌃⌘N` | **New Folder with Selection** |
| `⌘I` | Toggle **Dynamic Aspect-Ratio File Inspector** |
| `⇧⌘B` | Toggle **Drop Basket** (multi-drive file staging) |
| `⇧⌘K` | Open **Compare Folders & Duplicate Finder** |
| `⌘1` / `⌘2` / `⌘3` / `⌘4` | Auto-Arrange Canvas: **Tree Right** / **Tree Down** / **Radial Star** / **Tidy Grid** |
| `⌘0` / `⌘9` | Reset to crisp **100% Retina Scale** / **Fit All Cards** |
| `Return` | Inline **Rename** (or **Batch Rename** when multiple items are selected) |
| `⌥⌘C` | Copy full **POSIX Path(s)** to clipboard |
| `Drag` | Plain drag straight into **Finder, Premiere Pro, DaVinci Resolve, Final Cut, Slack, or Browsers** (or between cards) |
| `⌥ + Drag` | **Copy** items between folder cards or external apps (plain Drag moves) |
| `⌘X` / `⌘C` / `⌘V` | **Cut (Move)** / **Copy** / **Paste** files across folders |
| `⌘Z` | **Undo** last move or rename |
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
