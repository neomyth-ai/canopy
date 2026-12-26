# Changelog

All notable changes to **Canopy** (`github.com/neomyth-ai/canopy`) are documented in this file.

---

## [v2.9.0] — 2026-12-26

### Added
- **Native Canopy for Windows 10 & Windows 11 (`x64` + `ARM64`):**
  - Engineered a feather-light native **Rust + Win32 + Microsoft Edge WebView2** Windows application (`windows/`, `Canopy.exe` `~10.2 MB` on `x64` / `~8.9 MB` on `ARM64`, plus `~5.0 MB` modern Inno Setup installer `Canopy-Setup-2.9.0-Windows-x64.exe` and zero-install `x64` / `ARM64` Portable bundles).
  - Shares a single `%LOCALAPPDATA%\Canopy\WebView2Data` runtime context across the **Spatial Studio & Canopy Pulse Main Window**, **Windows System Tray Companion HUD**, and **Global `Alt+Space` Omni Launcher** with zero Electron or Node.js dependencies.
  - Added synchronous `CONSOLE`-subsystem companion binary **`canopy-cli.exe`** (`bin\canopy.exe` on `PATH`) for blocking PowerShell, `cmd.exe`, and `--mcp` stdio piping without flashing a console window when launching `Canopy.exe`.
- **Hardware EcoQoS Battery, Low-RAM & `0.0%` Idle CPU Engine on Windows:**
  - Permanently pins background SQLite FTS5 indexing, `ReadDirectoryChangesW` watcher, and storage-telemetry threads to Win32 **EcoQoS Efficiency Mode** (`SetProcessInformation` `ProcessPowerThrottling` `PROCESS_POWER_THROTTLING_EXECUTION_SPEED`), routing background I/O onto efficiency cores.
  - Dynamically engages EcoQoS and trims WebView2 / Win32 working-set pages (`K32EmptyWorkingSet`) whenever Canopy loses focus or minimizes to the system tray, throttles background indexing on DC battery / Windows Energy Saver (`GetSystemPowerStatus`), and blocks `0` ms at idle via `ControlFlow::Wait` (`0.0%` verified quiescent idle CPU, `~32 MB` headless working set).
- **Full Windows Feature Parity (`Studio` · `Pulse` · `Omni` · `AI Agent Hub`):**
  - **Spatial Studio & Power Engine:** Dynamic SVG Orthogonal-Contour Spatial Groups (`Alt+Ctrl+G`), Lock-in-Spot (`Shift+Ctrl+L`), Unified 60-step Spatial + Disk `Ctrl+Z` / `Ctrl+Y` Undo/Redo with native **Windows `$Recycle.Bin` (`$I` / `$R` metadata parsing + `TrashHold` hardlink staging) Put-Back restoration**, 6-lane parallel verified SSD copy engine (`600+ MB/s`) with rotational HDD serial fallback (`STORAGE_SEEK_PENALTY_DESCRIPTOR`), inline `.zip` / `.tar` virtual archive browsing, Windows Restart Manager (`RmStartSession`) file-lock inspector, and `\\?\` extended long-path (`> 260` chars) support.
  - **Zero-Hydration Windows Cloud Files Shield:** Inspects `FILE_ATTRIBUTE_OFFLINE`, `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, and `FILE_ATTRIBUTE_RECALL_ON_OPEN` across OneDrive, Google Drive, iCloud Drive, and Dropbox without hydrating `0 B` cloud-only stubs.
  - **Canopy Pulse, Global `Alt+Space` Omni & AI Agent Hub:** Live CPU/RAM/Volume/Space-Map telemetry, Registry `Uninstall` App Inspector, Start Menu `.lnk` + Windows Settings (`ms-settings:`) launcher, 15-tool `--mcp` / `--cli` / `127.0.0.1:47831` OpenAPI 3.1 bridge, and 1-click silent in-app Windows OTA auto-updates (`/VERYSILENT`).
- **Multi-Environment & Live WebView2 Automated CI Pipeline (`.github/workflows/windows-ci.yml`):**
  - Automated GitHub Actions verification building `x64` + `ARM64` binaries and executing `16/16` destructive safety & Recycle Bin Put-Back checks, `12/12` multi-environment & EcoQoS/RAM/CPU efficiency checks (NTFS, `subst` multi-drive unplug Offline Vault FTS5 search, `0 B` cloud stubs, Unicode/Telugu/emoji filenames, `> 260`-char paths, `.zip` VFS, `C:\Windows\System32` guard), `80/80` live Edge WebView2 GUI `--selftest` assertions (`0` UI overlaps at `1480×920` and `840×580`), and silent installer verification.

### Fixed
- **Cross-Platform OTA Asset Filtering (`mac/AutoUpdater.swift` & `windows/src/updater.rs`):**
  - Isolated macOS OTA `.app.zip` / `.dmg` asset selection from Windows `.exe` / `Windows-*-Portable.zip` release assets so 1-click in-app updates pick the exact platform and architecture binary on both OSes.

---

## [v2.8.1] — 2026-12-22

### Added
- **1-Click Live Refresh Everywhere (`⌘R` / `⇧⌘R`):**
  - Added tactile `↻` Refresh buttons with spin feedback across the **Top Toolbar**, **Spatial Dock**, **Every Folder Card Header**, **Sidebar `Drives & Cloud` Header**, **Folder & Canvas Right-Click Context Menus**, and the **macOS `View` Menu** (`⌘R` refreshes all open folders & drives; `⇧⌘R` runs a deep volume & cloud mount re-scan).
- **Hardened `AgentBridge` Destructive File Safety & Automated Verification (`--cli test-safety`):**
  - Required explicit `confirm: true` (CLI `--confirm`) across all destructive agent operations (`move`, `copy` with `replace`/`merge`, `rename`, `trash`, `organize` with `dryRun: false`, and `sync` with `dryRun: false`).
  - Added `CanopyAgentSafety` protected path validation refusing `/`, `/Volumes`, `/Volumes/<Drive>`, `/System`, `/Library`, `/Applications`, `/usr`, `/bin`, `/sbin`, `/etc`, `/var` (outside user temp sandboxes), `~` root, `~/Library`, `~/.Trash`, `~/.ssh`/`~/.gnupg`/`~/.aws`, direct top-level `~/Desktop`..`~/Music` mutations/overwrites, and `..` path traversal across raw, symlink-resolved, and `/System/Volumes/Data` paths.
  - Extended `PowerUndoManager` multi-step Undo recovery to track external-volume `NSWorkspace.recycle` Trash URLs and restore replaced target files on `replace`/`merge` transfers and 2-way folder syncs (`16/16` automated checks in `Canopy --cli test-safety`).

### Fixed
- **Instant Zero-Lag Live Filesystem Sync (7 Watcher Fixes):**
  - Reduced `FSEvents` coalescing latency (`0.10s`) with recursive subdirectory event propagation, automatic `DispatchSource` `vnode` fallback for external volumes and `CloudStorage` / network FUSE mounts, automatic watcher re-arm on `DELETE`/`RENAME`, symlink-canonical path matching, and automatic catch-up refresh whenever Canopy regains window focus.
- **WebKit HUD Drawer Sync & Cloud Index Query Speed:**
  - Replaced WebKit-flaky `:has(#inspector-drawer:not(.hidden))` invalidation with deterministic `.inspector-open` / `.shelf-open` HUD class sync (`0` HUD/card overlaps from desktop down to `840×580` compact mode) and optimized SQLite cloud-stub queries to an indexed B-tree range scan.

---

## [v2.8.0] — 2026-12-15

### Added
- **Dynamic Spatial Folder Groups & Lock-in-Spot (`⌥⌘G` / `⇧⌘L`):**
  - Wrap any combination of selected folders (via `⌘+Click` or `Shift+Drag` marquee lasso) into a cohesive, movable **Spatial Group** with an organic SVG contour that wraps only the selected members (including L-shaped and custom-resized folder arrangements without pulling in unselected neighbors).
  - **1-Click Tidy Inside Group**, **Collapse/Expand to Summary Pill**, **6 Color Accents**, **Top Group Jump Strip**, and **Lock Group in Spot (`⇧⌘L`)** so anchored groups never drift or move during auto-layout while files inside stay 100% live and interactive.
- **Unified Spatial Canvas + Disk Undo / Redo Engine (`⌘Z` / `⇧⌘Z`):**
  - Spatial canvas operations (creating/ungrouping/moving/resizing/locking/collapsing groups, moving or closing folder cards, aligning to grid/row/tree/radial layouts, adding/deleting sticky notes) and disk file operations (Move, Copy, Batch Rename, Flatten Folder, Smart Organize, Folder Sync, and macOS Trash Put-Back) now share a unified timestamp-interleaved `⌘Z` / `⇧⌘Z` history stack.
- **10× Kernel-Accelerated File Copy & Transfer Engine:**
  - Same-volume APFS instant `O(1)` Copy-on-Write (`clonefile`) for files and full directory trees.
  - 6-lane parallel Darwin `<copyfile.h>` (`COPYFILE_ALL | COPYFILE_CLONE`) streaming across NVMe/Thunderbolt SSDs, automatic IOKit 1-lane head-safe serial mode on rotational HDDs and cloud mounts, pause/resume/cancel controls, `.canopy-part` 8 MB aligned offset-resume, and optional post-copy SHA-256 verification.
- **Native AI Agent Hub — MCP, CLI & Local Loopback OpenAPI (`⇧⌘M`):**
  - Built-in **Model Context Protocol (`--mcp`)** stdio server, **`canopy` CLI (`--cli`)**, and bearer-authenticated **`127.0.0.1` OpenAPI 3.1** bridge so Claude Desktop, Claude Code, Gemini CLI, ChatGPT Desktop, Codex, and local scripts can search online + offline vaults, inspect archives without extracting, preview/run Undo-protected file operations, and stage Spatial Groups & Sticky Notes live on the 2D Canvas.
  - Includes **Strict Read-Only** vs. **Safe Read & Write** toggle, `0 B` cloud auto-download shield, explicit confirmation (`confirm=true` / `--confirm`) and system-path refusal on destructive operations, permanent-delete lockout (Trash + Undo Put-Back only), and a live in-app Agent Activity Audit Log.

### Fixed
- **App-Wide Zero-Overlap HUD & Header Architecture:**
  - Unified `.canvas-top-hud-rail` flex layout and compact group-header mode eliminate overlaps across narrow single-folder group headers, adjacent neighbor cards, Inspector/Drop Basket drawers, transfer/cloud/OTA cards, Minimap, and the floating Spatial Dock from full desktop down to `840×580` split-screen.

---

## [v2.7.0] — 2026-12-14

### Added
- **9 Built-In File Power Tools (Zero Bloat, Native Swift):**
  1. **Archives Open Like Folders:** Browse inside `.zip`, `.tar`, `.tar.gz`, `.tgz`, `.7z`, and `.rar` archives directly on the 2D canvas with Quick Look (`Space`) and single-file drag-out extraction.
  2. **True Multi-Step File Undo/Redo + 1-Click Flatten Folder:** Lift nested files into a parent folder and press `⌘Z` to restore the exact nested subfolder tree `1:1`, or `⌘Z` Put Back files recycled to macOS Trash.
  3. **Kernel `lsof` File & Drive Lock Unlocker:** See which process is blocking a file or external drive from ejecting and quit/release it cleanly.
  4. **Smart Folder Organizer (`⌃⌘O`):** Dry-run preview and 1-click Undoable sorting by Media Kind, `YYYY-MM`, or Studio Shoot Intake (`{YYYY}-{MM}-{DD}/{EXT}`), plus event-driven auto-watch rules (`0.0%` idle CPU).
  5. **Offline Universal Media & Data Converter:** Convert images (`PNG`/`JPG`/`WEBP`/`TIFF`/`PDF`), audio (`WAV`/`M4A`/`AIFF`), video (`MP4`/`MOV`), and structured docs (`CSV` ↔ `JSON`, `Markdown` → `HTML`/`TXT`) 100% locally via macOS frameworks.
  6. **Smart `⌘V` Clipboard-to-File Paste:** Paste a screenshot, copied JSON/code snippet, or rich text directly into any folder card as a timestamped file.
  7. **Single-Pass Streaming Checksums:** Compute `CRC32`, `MD5`, `SHA-256`, and `SHA-512` simultaneously in the Inspector with live progress.
  8. **Live Git Branch & Dirty Status Bar + Folder Quick Command (`⌘G`):** Off-thread Git branch/dirty badges on repo cards and instant folder-scoped shell commands.
  9. **2-Way Verified Folder Sync & 3-Second Drive Speed Benchmark:** Compare and sync directories with optional SHA-256 verification, and benchmark uncached sequential Read/Write MB/s (`F_NOCACHE`) + small-file IOPS on any drive.
- **Interactive First-Run Guided Spotlight Tour, Live macOS Permissions Checklist & 10× Playbook (`⌘/`):**
  - 8-step interactive spotlight tour with live kernel verification of macOS permissions (Full Disk Access, Removable Volumes, Desktop/Documents/Downloads, Accessibility/Global `⌥Space` Hotkey) and visual confirmation chips as switches turn green.
- **Signature Factory Default & Optical Polish:**
  - Set **Frosted Glass Light + SF Rounded + Aurora Sky (`5px` blur / `5%` scrim) + Root Thread** as the out-of-the-box default, enlarged the sidebar Canopy brand lockup, and removed the redundant Pinned Lenses section to keep the sidebar ultra-clean.
- **Launch Film & 60-Second Everyday Overview Commercial:**
  - Added beat-choreographed `1080p` HyperFrames product films (`promo/` and `promo_ad/`) showcasing **Spatial Studio**, **Canopy Pulse**, and **Global `⌥Space` Omni Search**.

### Changed & Optimized
- Removed heuristic local storage-advisor bloat in favor of 100% verified on-disk telemetry and deterministic user-controlled cleanup.
- Accelerated directory listing via 9-key APFS `getattrlistbulk` batches and froze ambient background animations when unfocused for `0.0%` idle CPU and `<100 MB` RAM.

---

## [v2.4.0] — 2026-12-12
- Introduced **Canopy Pulse** (full-page visual disk, volume, and cloud storage command center) with `0 B` cloud-hydration indexing across Google Drive, iCloud Drive, OneDrive, and Dropbox, plus offline external-drive vault browsing.

## [v2.3.0] — 2026-12-12
- Added live byte-level Copy/Move transfer progress HUD, real-time Cloud Sync status pill, clean collapsible Finder breadcrumb pill, and responsive layout polish for iPad Sidecar / compact secondary displays.

## [v2.2.0] — 2026-12-11
- Isolated fixed viewport HUD stage for zero-drift Spatial Dock & Minimap, added **Canvas Lock (`⌘L`)** hover-scroll mode, click-locked Spatial Sticky Notes, live `↑`/`↓` Quick Look scrubbing, and full macOS Finder menu/shortcut parity.

## [v2.1.0 – v2.1.2] — 2026-12-10
- Initial public universal macOS (`arm64` + `x86_64`) releases of **Canopy**: infinite 2D Retina spatial canvas, 5 design languages (`Frosted Glass`, `Canopy Aurora`, `Neo-Brutalism`, `Editorial Bento`, `Cinema Console`), native drag-and-drop to external macOS apps, live `FSEvents` + `vnode` filesystem sync, and 1-click in-app GitHub OTA updates.
