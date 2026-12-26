/* ==========================================================================
   CANOPY v2.0 — RETINA SPATIAL CANVAS, HARMONIC COLOR ENGINE, FINDER COLUMNS,
   GROUPING, ANIMATED WIRES & MULTI-THEME WORKSPACE ENGINE
   ========================================================================== */

const DEPTH_SPECTRUM = [
  "#f59e0b", // Depth 0: Warm Gold
  "#10b981", // Depth 1: Spring Emerald
  "#06b6d4", // Depth 2: Electric Cyan
  "#6366f1", // Depth 3: Royal Indigo
  "#a855f7", // Depth 4: Vivid Violet
  "#2dd4bf", // Depth 5: Luminous Teal
  "#38bdf8", // Depth 6: Sky Azure
  "#e879f9"  // Depth 7+: Orchid Magenta
];

const BRUTAL_PALETTE = [
  "#fde047", // Sunny Marigold
  "#ff6b6b", // Pop Coral
  "#a78bfa", // Periwinkle Lilac
  "#2dd4bf", // Mint Turquoise
  "#fb923c", // Peach Tangerine
  "#60a5fa", // Pop Sky
  "#a3e635"  // Acid Lime
];

const GLASS_PASTEL_PALETTE = [
  "#fde047", // Butter Yellow
  "#fb923c", // Warm Tangerine
  "#c084fc", // Soft Lavender
  "#a3e635", // Spring Lime
  "#7dd3fc", // Baby Sky
  "#f472b6"  // Pastel Rose
];

const BENTO_PALETTE = [
  "#f97316", // Swiss Tangerine
  "#8b5cf6", // Electric Iris Violet
  "#84cc16", // Chartreuse Lime
  "#0ea5e9", // Studio Cyan
  "#ec4899", // Editorial Magenta
  "#14b8a6"  // Architectural Teal
];

const TAG_COLORS = {
  Red: "#ef4444",
  Orange: "#f97316",
  Yellow: "#eab308",
  Green: "#22c55e",
  Blue: "#3b82f6",
  Purple: "#a855f7",
  Gray: "#94a3b8"
};

const THEME_LABELS = {
  "aurora": "Canopy Aurora",
  "glassmorphism": "Frosted Glass",
  "neobrutalism": "Neo-Brutalism",
  "bento": "Editorial Bento",
  "cinema": "Cinema Console"
};

const THEME_DEFAULT_FONTS = {
  "aurora": "avenir",
  "glassmorphism": "rounded",
  "bento": "swiss",
  "neobrutalism": "mono",
  "cinema": "editorial"
};

const FONT_PRESETS = {
  "avenir": {
    id: "avenir",
    name: "Avenir Next",
    shortName: "Avenir",
    sub: "Spatial Geometric",
    defaultForTheme: "aurora",
    defaultForLabel: "Aurora Default",
    stack: '"Avenir Next", "Avenir", "Segoe UI Variable Display", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif'
  },
  "rounded": {
    id: "rounded",
    name: "SF Rounded",
    shortName: "Rounded",
    sub: "Apple Optical Rounded",
    defaultForTheme: "glassmorphism",
    defaultForLabel: "Glass Default",
    stack: 'ui-rounded, "SF Pro Rounded", "Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif'
  },
  "swiss": {
    id: "swiss",
    name: "Helvetica Neue",
    shortName: "Swiss",
    sub: "Swiss Neo-Grotesque",
    defaultForTheme: "bento",
    defaultForLabel: "Bento Default",
    stack: '"Helvetica Neue", Helvetica, "Segoe UI", -apple-system, Arial, sans-serif'
  },
  "mono": {
    id: "mono",
    name: "SF Mono",
    shortName: "SF Mono",
    sub: "Technical Brutalist",
    defaultForTheme: "neobrutalism",
    defaultForLabel: "Brutal Default",
    stack: 'ui-monospace, "SF Mono", "Cascadia Code", "Consolas", Menlo, Monaco, monospace'
  },
  "editorial": {
    id: "editorial",
    name: "New York Serif",
    shortName: "New York",
    sub: "Editorial Cinema Serif",
    defaultForTheme: "cinema",
    defaultForLabel: "Cinema Default",
    stack: 'ui-serif, "New York", Charter, "Iowan Old Style", "Constantia", Georgia, serif'
  }
};
window.THEME_LABELS = THEME_LABELS;
window.THEME_DEFAULT_FONTS = THEME_DEFAULT_FONTS;
window.FONT_PRESETS = FONT_PRESETS;

/* Built-in high-craft scenic vector & mesh wallpapers (zero external network fetches) */
const SCENIC_WALLPAPERS = {
  "misty-highlands": `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'><defs><linearGradient id='sky' x1='0' y1='0' x2='0.2' y2='1'><stop offset='0%' stop-color='#8fa0b5'/><stop offset='38%' stop-color='#bcc7d4'/><stop offset='75%' stop-color='#5d6c7e'/><stop offset='100%' stop-color='#1e2633'/></linearGradient><linearGradient id='fog' x1='0' y1='0' x2='0' y2='1'><stop offset='0%' stop-color='#e2e8f0' stop-opacity='0.55'/><stop offset='100%' stop-color='#334155' stop-opacity='0'/></linearGradient><radialGradient id='sun' cx='0.34' cy='0.26' r='0.48'><stop offset='0%' stop-color='#fef3c7' stop-opacity='0.78'/><stop offset='50%' stop-color='#fde68a' stop-opacity='0.22'/><stop offset='100%' stop-color='#94a3b8' stop-opacity='0'/></radialGradient></defs><rect width='1600' height='1000' fill='url(#sky)'/><rect width='1600' height='1000' fill='url(#sun)'/><path d='M0 610 L220 470 L430 550 L690 405 L950 530 L1210 385 L1460 510 L1600 450 L1600 1000 L0 1000 Z' fill='#4b596b' opacity='0.65'/><rect y='480' width='1600' height='260' fill='url(#fog)'/><path d='M0 710 L180 610 L360 660 L530 505 L560 445 L585 505 L780 645 L1030 535 L1290 650 L1490 560 L1600 615 L1600 1000 L0 1000 Z' fill='#2a3442' opacity='0.82'/><path d='M0 815 Q360 735 760 805 T1600 770 L1600 1000 L0 1000 Z' fill='#151c26'/></svg>`)}")`,
  "aurora-sky": `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'><defs><linearGradient id='bg' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='#04101c'/><stop offset='50%' stop-color='#091f2e'/><stop offset='100%' stop-color='#15122b'/></linearGradient><radialGradient id='a1' cx='0.28' cy='0.3' r='0.55'><stop offset='0%' stop-color='#34d399' stop-opacity='0.62'/><stop offset='60%' stop-color='#06b6d4' stop-opacity='0.22'/><stop offset='100%' stop-color='#04101c' stop-opacity='0'/></radialGradient><radialGradient id='a2' cx='0.76' cy='0.36' r='0.5'><stop offset='0%' stop-color='#a855f7' stop-opacity='0.55'/><stop offset='55%' stop-color='#38bdf8' stop-opacity='0.2'/><stop offset='100%' stop-color='#15122b' stop-opacity='0'/></radialGradient></defs><rect width='1600' height='1000' fill='url(#bg)'/><rect width='1600' height='1000' fill='url(#a1)'/><rect width='1600' height='1000' fill='url(#a2)'/><path d='M0 780 L280 640 L540 735 L860 595 L1190 725 L1440 630 L1600 700 L1600 1000 L0 1000 Z' fill='#060b13'/></svg>`)}")`,
  "sunset-dunes": `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0%' stop-color='#3b1d5e'/><stop offset='45%' stop-color='#c2410c'/><stop offset='78%' stop-color='#f59e0b'/><stop offset='100%' stop-color='#451a03'/></linearGradient></defs><rect width='1600' height='1000' fill='url(#s)'/><circle cx='1060' cy='380' r='130' fill='#fef08a' opacity='0.75'/><path d='M0 690 Q420 560 880 675 T1600 630 L1600 1000 L0 1000 Z' fill='#7c2d12' opacity='0.82'/><path d='M0 800 Q520 700 1040 815 T1600 780 L1600 1000 L0 1000 Z' fill='#29130c'/></svg>`)}")`,
  "pastel-prism": `radial-gradient(at 16% 18%, #fde68a 0px, transparent 52%), radial-gradient(at 82% 20%, #ddd6fe 0px, transparent 52%), radial-gradient(at 74% 82%, #bae6fd 0px, transparent 54%), radial-gradient(at 22% 80%, #fbcfe8 0px, transparent 52%), linear-gradient(135deg, #f8fafc, #e2e8f0)`
};

window.IS_WINDOWS = Boolean(
  window.__CANOPY_PLATFORM__ === "windows" ||
  /Win(32|64|dows)/i.test((navigator && (navigator.platform || navigator.userAgent)) || "")
);
if (window.IS_WINDOWS) {
  document.documentElement.setAttribute("data-platform", "windows");
}

window.isFsRootPath = function(p) {
  if (!p) return true;
  const s = String(p).replace(/\\/g, "/");
  return s === "/" || /^[A-Za-z]:\/?$/.test(s) || /^\/\/[^/]+\/[^/]+\/?$/.test(s);
};

window.parentFsPath = function(p) {
  if (!p) return window.IS_WINDOWS ? "C:/" : "/";
  const s = String(p).replace(/\\/g, "/").replace(/\/+$/, "");
  if (s === "" || s === "/") return "/";
  if (/^[A-Za-z]:$/.test(s)) return s + "/";
  if (/^\/\/[^/]+\/[^/]+$/.test(s)) return s;
  const idx = s.lastIndexOf("/");
  if (idx <= 0) return "/";
  const head = s.slice(0, idx);
  return /^[A-Za-z]:$/.test(head) ? head + "/" : head;
};

window.canopyThumbUrl = function(kind, query) {
  return window.IS_WINDOWS
    ? `http://canopy-thumb.localhost/${kind}?${query}`
    : `canopy-thumb://${kind}?${query}`;
};

window.CanopyBridge = {
  async call(cmd, args = {}) {
    if (typeof window.__canopyInvoke === "function") {
      try {
        const raw = await window.__canopyInvoke("canopy", { cmd, args });
        return typeof raw === "string" ? JSON.parse(raw) : (raw || {});
      } catch (e) {
        return { error: String(e) };
      }
    }
    if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.canopy) {
      return { error: "No native bridge" };
    }
    const raw = await window.webkit.messageHandlers.canopy.postMessage({ cmd, args });
    try {
      return typeof raw === "string" ? JSON.parse(raw) : (raw || {});
    } catch (e) {
      return { error: String(e) };
    }
  }
};

window.AppState = {
  sidebar: { homePath: "", favorites: [], locations: [], detectedShows: [], tags: [] },
  customFavorites: [],    // User-pinned Finder Favorites!
  workspaces: [],
  activeWorkspaceId: null,
  shelf: [],
  history: [],
  showHidden: false,
  viewMode: "list",             // "list" | "grid"
  theme: "glassmorphism",       // "aurora" | "glassmorphism" | "neobrutalism" | "bento" | "cinema"
  fontFamily: "rounded",        // "avenir" | "rounded" | "swiss" | "mono" | "editorial"
  colorMode: "light",           // "dark" | "light"
  wallpaper: {
    mode: "aurora-sky",         // "none" | "misty-highlands" | "aurora-sky" | "sunset-dunes" | "pastel-prism" | "custom"
    customUrl: "",
    customName: "",
    blur: 5,
    dim: 5
  },
  cardDesign: "glass",          // "glass" | "classic" | "sunken"
  colorLogic: "root",           // "depth" | "semantic" | "root"
  density: "default",           // "compact" | "default" | "comfortable" | "large"
  visibleColumns: { modified: false, created: false, kind: false, size: true },
  calculateSizes: false,  // Finder-style opt-in recursive subfolder size calculation (OFF by default for low CPU)
  defaultGroupBy: "none", // "none" | "kind" | "mtime" | "ctime" | "size" | "tag"
  layoutMode: "right",    // "right" | "down" | "radial" | "grid"
  wireStyle: "metro",     // "metro" | "bezier" | "straight"
  canvasSurface: "crosshairs", // "crosshairs" | "matte" | "dots"
  autoChain: true,
  canvasLocked: false,
  panToolActive: false,
  spaceHeld: false,
  showMinimap: true,
  showInspector: false,
  showShelf: false,
  activePage: "canvas",   // "canvas" | "studio"
  isTestBuild: false,
  studioDriveScope: "all",
  liveActivity: { kind: "idle", headline: "Canopy is standing guard quietly", detail: "Watching your open folders for live changes · 0% idle CPU · Nothing is downloaded or deleted automatically." },
  hoveredCardId: null,
  navBackStack: [],
  navForwardStack: [],
  _suppressNavPush: false,
  indexStatus: { isIndexing: false, currentTarget: "", totalEntries: 0 },
  updateStatus: { currentVersion: "2.9.0", available: false, latestVersion: "2.9.0", repo: "neomyth-ai/canopy", state: "idle", progress: 0, message: "" },

  cards: [],
  notes: [],
  groups: [],
  scratchCards: [],
  scratchNotes: [],
  scratchGroups: [],
  activeCardId: null,
  activeGroupId: null,
  selectedCardIds: new Set(),
  selectedPaths: new Set(),
  lastClickedPath: null,
  panX: 32,
  panY: 28,
  zoom: 1.0
};

const cardDOMMap = new Map();
const noteDOMMap = new Map();
const groupDOMMap = new Map();
const newlyConnectedChildIds = new Set();
let wireRafPending = false;
let panIdleTimer = null;
let saveTimer = null;
let watchTimerDebounce = null;
let workspaceSwitchGen = 0;
let colorCursor = 0;

/* Snap coordinates to hardware Retina device-pixel grid for 100% razor-sharp text */
window.snapPx = function(v) {
  const dpr = window.devicePixelRatio || 2;
  return Math.round((Number(v) || 0) * dpr) / dpr;
};

window.findEntryElement = function(container, targetPath) {
  if (!container || !targetPath) return null;
  const rows = container.querySelectorAll("[data-entry-path]");
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].dataset.entryPath === targetPath) return rows[i];
  }
  return null;
};

/* Scrolls ONLY the folder card's internal .card-list container — NEVER calls Element.scrollIntoView()
   so ancestor containers (#canvas-viewport / #canvas-stage / body) can NEVER scroll or drift! */
window.scrollEntryIntoCardView = function(cardOrListEl, rowEl, center = false) {
  if (!cardOrListEl || !rowEl) return;
  const listEl = cardOrListEl.classList && cardOrListEl.classList.contains("card-list")
    ? cardOrListEl
    : cardOrListEl.querySelector(".card-list");
  if (!listEl) return;
  const listRect = listEl.getBoundingClientRect();
  const rowRect = rowEl.getBoundingClientRect();
  const zoom = AppState.zoom || 1;
  const relTop = (rowRect.top - listRect.top) / zoom;
  const relBottom = (rowRect.bottom - listRect.top) / zoom;
  const viewH = listEl.clientHeight;
  if (center) {
    listEl.scrollTop = Math.max(0, listEl.scrollTop + relTop - (viewH * 0.5) + (rowEl.offsetHeight * 0.5));
  } else if (relTop < 4) {
    listEl.scrollTop = Math.max(0, listEl.scrollTop + relTop - 6);
  } else if (relBottom > viewH - 4) {
    listEl.scrollTop = listEl.scrollTop + (relBottom - viewH) + 6;
  }
};

window.deactivateAllNotes = function(exceptNoteId = null) {
  for (const [nid, noteEl] of noteDOMMap.entries()) {
    if (exceptNoteId && nid === exceptNoteId) continue;
    noteEl.classList.remove("note-active");
    const badge = noteEl.querySelector(".note-lock-badge");
    if (badge) badge.textContent = "Click to edit";
    noteEl.querySelectorAll(".note-title-input, .note-body-area").forEach(inp => {
      inp.readOnly = true;
      inp.tabIndex = -1;
      if (document.activeElement === inp) inp.blur();
    });
  }
};

window.__isUnlockedTextInputFocused = function() {
  const ae = document.activeElement;
  if (!ae) return false;
  if (ae.isContentEditable) return true;
  const tag = ae.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") {
    if (ae.readOnly || ae.disabled) return false;
    if (ae.closest(".spatial-note-card") && !ae.closest(".spatial-note-card.note-active")) return false;
    return true;
  }
  return false;
};

window.applyCanvasLockUI = function() {
  const locked = !!AppState.canvasLocked;
  const btn = document.getElementById("btn-canvas-lock");
  const iconSlot = document.getElementById("icon-canvas-lock-slot");
  const lbl = document.getElementById("canvas-lock-label");
  const vp = document.getElementById("canvas-viewport");
  if (btn) btn.classList.toggle("locked", locked);
  if (iconSlot && window.CanopyIcons) iconSlot.innerHTML = locked ? CanopyIcons.lockClosed : CanopyIcons.lockOpen;
  if (lbl) lbl.textContent = locked ? "Locked" : "Lock";
  if (vp) vp.classList.toggle("canvas-locked", locked);
};

window.toggleCanvasLock = function(forceVal) {
  AppState.canvasLocked = typeof forceVal === "boolean" ? forceVal : !AppState.canvasLocked;
  if (AppState.canvasLocked && AppState.panToolActive) {
    AppState.panToolActive = false;
    document.getElementById("btn-mode-pan")?.classList.remove("active");
    document.getElementById("canvas-viewport")?.classList.remove("pan-ready");
  }
  window.applyCanvasLockUI();
  window.scheduleSaveState();
  if (typeof window.toast === "function") {
    window.toast(AppState.canvasLocked
      ? "Canvas Locked (⌘L) — trackpad scrolls hovered or selected folder"
      : "Canvas Unlocked (⌘L) — free spatial pan & zoom");
  }
};

window.updateNavButtons = function() {
  const bBack = document.getElementById("btn-nav-back");
  const bFwd = document.getElementById("btn-nav-fwd");
  const bUp = document.getElementById("btn-nav-enclosing");
  if (bBack) bBack.disabled = !AppState.navBackStack || AppState.navBackStack.length === 0;
  if (bFwd) bFwd.disabled = !AppState.navForwardStack || AppState.navForwardStack.length === 0;
  const active = AppState.cards.find(c => c.id === AppState.activeCardId);
  if (bUp) bUp.disabled = !active || active.isVirtual || window.isFsRootPath(active.path);
};

window.navigateBack = async function() {
  if (!AppState.navBackStack.length) return;
  const cur = AppState.cards.find(c => c.id === AppState.activeCardId);
  const targetPath = AppState.navBackStack.pop();
  if (cur && cur.path && cur.path !== targetPath) {
    AppState.navForwardStack.push(cur.path);
  }
  AppState._suppressNavPush = true;
  try {
    await window.openOrFocusRootCard(targetPath);
  } finally {
    AppState._suppressNavPush = false;
    window.updateNavButtons();
  }
};

window.navigateForward = async function() {
  if (!AppState.navForwardStack.length) return;
  const cur = AppState.cards.find(c => c.id === AppState.activeCardId);
  const targetPath = AppState.navForwardStack.pop();
  if (cur && cur.path && cur.path !== targetPath) {
    AppState.navBackStack.push(cur.path);
  }
  AppState._suppressNavPush = true;
  try {
    await window.openOrFocusRootCard(targetPath);
  } finally {
    AppState._suppressNavPush = false;
    window.updateNavButtons();
  }
};

window.navigateEnclosingFolder = async function() {
  const active = AppState.cards.find(c => c.id === AppState.activeCardId);
  if (!active || active.isVirtual || window.isFsRootPath(active.path)) return;
  if (active.parentId) {
    const pCard = AppState.cards.find(c => c.id === active.parentId);
    if (pCard) {
      window.setActiveCard(pCard.id);
      if (!AppState.canvasLocked) window.ensureCardVisible(pCard);
      return;
    }
  }
  const parentPath = window.parentFsPath(active.path);
  let parentCard = AppState.cards.find(c => c.path === parentPath);
  if (!parentCard) {
    parentCard = await window.openOrFocusRootCard(parentPath);
  }
  if (parentCard && parentCard.id !== active.id) {
    active.parentId = parentCard.id;
    window.renderCardDOM(parentCard);
    window.setActiveCard(parentCard.id);
    window.scheduleWiresRedraw();
    window.scheduleSaveState();
  }
};

function nextRootColor(preferred) {
  if (preferred) return preferred;
  const c = DEPTH_SPECTRUM[colorCursor % DEPTH_SPECTRUM.length];
  colorCursor += 1;
  return c;
}

function computeCardDepth(card, byId) {
  let d = 0;
  let cur = card;
  const seen = new Set();
  while (cur && cur.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = byId.get(cur.parentId);
    d++;
  }
  return d;
}

function semanticColorForCard(card) {
  const n = (card.name || "").toLowerCase();
  if (n.includes("download")) return "#a855f7";
  if (n.includes("desktop")) return "#10b981";
  if (n.includes("rush") || n.includes("video") || n.includes("output") || n.includes("ep_") || n.includes("episode")) return "#fb7185";
  if (n.includes("char") || n.includes("image") || n.includes("asset") || n.includes("loc") || n.includes("prop")) return "#2dd4bf";
  if (n.includes("sound") || n.includes("audio") || n.includes("music") || n.includes("sfx")) return "#f59e0b";
  if (n.includes("doc") || n.includes("script") || n.includes("story") || n.includes("bible")) return "#38bdf8";
  if (card.path && card.path.includes("CloudStorage")) return "#10b981";
  const entries = card.entries || [];
  if (entries.length > 0) {
    const counts = {};
    entries.forEach(e => { if (!e.isDir) counts[e.kind] = (counts[e.kind] || 0) + 1; });
    if ((counts.video || 0) >= 3) return "#fb7185";
    if ((counts.image || 0) >= 3) return "#2dd4bf";
    if ((counts.audio || 0) >= 3) return "#f59e0b";
  }
  return card.rootColor || "#06b6d4";
}

function activeThemePalette() {
  if (AppState.theme === "neobrutalism") return BRUTAL_PALETTE;
  if (AppState.theme === "glassmorphism") return GLASS_PASTEL_PALETTE;
  if (AppState.theme === "bento") return BENTO_PALETTE;
  return DEPTH_SPECTRUM;
}

window.resolveCardColor = function(card, byIdMap) {
  if (card.customColor) return card.customColor;
  const pal = activeThemePalette();
  if (AppState.colorLogic === "semantic" && AppState.theme !== "neobrutalism") return semanticColorForCard(card);
  if (AppState.colorLogic === "depth" || AppState.theme === "neobrutalism" || AppState.theme === "bento" || AppState.theme === "glassmorphism") {
    const byId = byIdMap || new Map(AppState.cards.map(c => [c.id, c]));
    if (!card.parentId && card.name === "Downloads") return pal[2] || "#a855f7";
    const depth = computeCardDepth(card, byId);
    return pal[depth % pal.length];
  }
  return card.rootColor || pal[0];
};

function hexToRgba(hex, alpha) {
  const clean = (hex || "#2dd4bf").replace("#", "");
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

window.formatBytes = function(bytes, isDir, calcSize) {
  const val = isDir ? calcSize : bytes;
  if (val === undefined || val === null || val < 0) return "--";
  if (val === 0) return isDir ? "--" : "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = val;
  let u = 0;
  while (n >= 1000 && u < units.length - 1) {
    n /= 1000;
    u++;
  }
  return `${n >= 100 || u === 0 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, "")} ${units[u]}`;
};

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
let __cachedNowDayKey = 0;
let __cachedNowYear = 2026;
let __cachedNowExpires = 0;

window.formatShortDate = function(ts) {
  if (!ts || ts <= 0) return "--";
  const nowMs = Date.now();
  if (nowMs > __cachedNowExpires) {
    const now = new Date(nowMs);
    __cachedNowYear = now.getFullYear();
    __cachedNowDayKey = __cachedNowYear * 10000 + now.getMonth() * 100 + now.getDate();
    __cachedNowExpires = nowMs + 15000;
  }
  const d = new Date(ts * 1000);
  const yr = d.getFullYear();
  const mo = d.getMonth();
  const day = d.getDate();
  if ((yr * 10000 + mo * 100 + day) === __cachedNowDayKey) {
    const h = d.getHours();
    const m = d.getMinutes();
    return `${h < 10 ? "0" : ""}${h}:${m < 10 ? "0" : ""}${m}`;
  }
  const dayStr = day < 10 ? `0${day}` : `${day}`;
  const monStr = SHORT_MONTHS[mo] || "";
  return yr === __cachedNowYear ? `${dayStr} ${monStr}` : `${dayStr} ${monStr} ${String(yr).slice(-2)}`;
};

window.uid = function(prefix = "c") {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
};

window.toast = function(msg, isError = false) {
  const box = document.getElementById("toast-container");
  if (!box) return;
  // Deduplicate identical active toast & cap visible stack to max 2 clean pills so rapid ⌘Z / ⌘R never towers over canvas!
  const existing = [...box.querySelectorAll(".toast:not(.evicting)")];
  const dup = existing.find(t => t.textContent === msg);
  if (dup) {
    dup.remove();
  } else {
    while (box.querySelectorAll(".toast:not(.evicting)").length >= 2) {
      const oldest = box.querySelector(".toast:not(.evicting)");
      if (!oldest) break;
      oldest.classList.add("evicting");
      oldest.remove();
    }
  }
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.classList.add("evicting");
    el.style.opacity = "0";
    el.style.transition = "opacity 200ms ease";
    setTimeout(() => el.remove(), 210);
  }, 2400);
};

/* ==================== PERSISTENCE & WORKSPACES ==================== */
function serializeCardArray() {
  return AppState.cards.map(c => {
    const el = cardDOMMap.get(c.id);
    const listEl = el ? el.querySelector(".card-list") : null;
    return {
      id: c.id,
      path: c.path,
      name: c.name,
      parentId: c.parentId || null,
      groupId: c.groupId || null,
      pinned: !!c.pinned,
      rootColor: c.rootColor,
      customColor: c.customColor || null,
      x: Math.round(c.x),
      y: Math.round(c.y),
      w: Math.round(c.w),
      h: Math.round(c.h),
      sortBy: c.sortBy || "name",
      sortAsc: c.sortAsc !== false,
      groupBy: c.groupBy || "none",
      scrollTop: listEl ? listEl.scrollTop : (c.scrollTop || 0)
    };
  });
}

function serializeNoteArray() {
  return (AppState.notes || []).map(n => ({
    id: n.id,
    title: n.title || "",
    body: n.body || "",
    color: n.color || "#fde047",
    style: n.style === "zone" ? "zone" : "note",
    groupId: n.groupId || null,
    x: Math.round(n.x),
    y: Math.round(n.y),
    w: Math.round(n.w),
    h: Math.round(n.h)
  }));
}

function serializeGroupArray() {
  return (AppState.groups || []).map(g => ({
    id: g.id,
    title: g.title || "Folder Group",
    color: g.color || "#38bdf8",
    x: Math.round(g.x),
    y: Math.round(g.y),
    w: Math.round(g.w || 580),
    h: Math.round(g.h || 390),
    locked: !!g.locked,
    collapsed: !!g.collapsed,
    savedW: Math.round(g.savedW || g.w || 580),
    savedH: Math.round(g.savedH || g.h || 390),
    collapsedOffsets: g.collapsedOffsets || null
  }));
}

function serializeActiveWorkspace() {
  const serializedCards = serializeCardArray();
  const serializedNotes = serializeNoteArray();
  const serializedGroups = serializeGroupArray();
  const ws = AppState.workspaces.find(w => w.id === AppState.activeWorkspaceId);
  if (!ws) {
    AppState.scratchCards = serializedCards;
    AppState.scratchNotes = serializedNotes;
    AppState.scratchGroups = serializedGroups;
    return;
  }
  ws.panX = snapPx(AppState.panX);
  ws.panY = snapPx(AppState.panY);
  ws.zoom = AppState.zoom;
  ws.layoutMode = AppState.layoutMode;
  ws.activeCardId = AppState.activeCardId;
  ws.cards = serializedCards;
  ws.notes = serializedNotes;
  ws.groups = serializedGroups;
}

/* ==================== UNIFIED SPATIAL CANVAS UNDO / REDO HISTORY ENGINE ==================== */
const __canvasHistoryStacks = new Map(); // workspaceKey -> { undo: [{label, before, after}], redo: [] }
const __cardEntriesMemory = new Map();   // path -> { entries, gitStatus }
window.__canvasUndoSuppressDepth = 0;
window.__unifiedUndoTimeline = [];       // chronological tokens: "canvas" | "disk"
window.__unifiedRedoTimeline = [];

function getActiveCanvasHistoryBucket() {
  const key = AppState.activeWorkspaceId || "__scratch__";
  if (!__canvasHistoryStacks.has(key)) {
    __canvasHistoryStacks.set(key, { undo: [], redo: [] });
  }
  return __canvasHistoryStacks.get(key);
}

window.captureCanvasSnapshot = function() {
  for (const c of (AppState.cards || [])) {
    if (c && c.path && Array.isArray(c.entries) && c.entries.length > 0) {
      __cardEntriesMemory.set(c.path, { entries: c.entries, gitStatus: c.gitStatus || null });
    }
  }
  return {
    workspaceKey: AppState.activeWorkspaceId || "__scratch__",
    layoutMode: AppState.layoutMode || "right",
    wireStyle: AppState.wireStyle || "metro",
    canvasSurface: AppState.canvasSurface || "crosshairs",
    viewMode: AppState.viewMode || "list",
    activeCardId: AppState.activeCardId || null,
    activeGroupId: AppState.activeGroupId || null,
    groups: (AppState.groups || []).map(g => ({
      id: g.id,
      title: g.title || "Group",
      color: g.color || "#38bdf8",
      x: snapPx(g.x || 0),
      y: snapPx(g.y || 0),
      w: snapPx(g.w || 560),
      h: snapPx(g.h || 380),
      savedW: snapPx(g.savedW || g.w || 560),
      savedH: snapPx(g.savedH || g.h || 380),
      locked: !!g.locked,
      collapsed: !!g.collapsed,
      collapsedOffsets: g.collapsedOffsets ? JSON.parse(JSON.stringify(g.collapsedOffsets)) : null
    })),
    cards: (AppState.cards || []).map(c => ({
      id: c.id,
      path: c.path,
      name: c.name,
      parentId: c.parentId || null,
      rootColor: c.rootColor || "#10b981",
      x: snapPx(c.x || 0),
      y: snapPx(c.y || 0),
      w: snapPx(c.w || 288),
      h: snapPx(c.h || 336),
      pinned: !!c.pinned,
      groupId: c.groupId || null,
      sortBy: c.sortBy || "name",
      sortAsc: c.sortAsc !== false,
      groupBy: c.groupBy || "none",
      showFilterBar: !!c.showFilterBar,
      quickFilter: c.quickFilter || "all"
    })),
    notes: (AppState.notes || []).map(n => ({
      id: n.id,
      title: n.title || "",
      body: n.body || "",
      color: n.color || "#fde047",
      style: n.style || "note",
      x: snapPx(n.x || 0),
      y: snapPx(n.y || 0),
      w: snapPx(n.w || 252),
      h: snapPx(n.h || 176),
      groupId: n.groupId || null
    }))
  };
};

function canvasSnapshotSignature(snap) {
  if (!snap) return "";
  return JSON.stringify({
    layoutMode: snap.layoutMode,
    wireStyle: snap.wireStyle,
    canvasSurface: snap.canvasSurface,
    viewMode: snap.viewMode,
    groups: snap.groups,
    cards: snap.cards,
    notes: snap.notes
  });
}

window.commitCanvasUndoSnapshot = function(label, beforeSnap) {
  if (!beforeSnap || window.__canvasUndoSuppressDepth > 0) return false;
  const curKey = AppState.activeWorkspaceId || "__scratch__";
  if (beforeSnap.workspaceKey !== curKey) return false;
  const afterSnap = window.captureCanvasSnapshot();
  if (canvasSnapshotSignature(beforeSnap) === canvasSnapshotSignature(afterSnap)) {
    return false;
  }
  const bucket = getActiveCanvasHistoryBucket();
  bucket.undo.push({ label: label || "Canvas Change", before: beforeSnap, after: afterSnap });
  if (bucket.undo.length > 60) bucket.undo.shift();
  bucket.redo.length = 0;

  window.__unifiedUndoTimeline.push("canvas");
  if (window.__unifiedUndoTimeline.length > 120) window.__unifiedUndoTimeline.shift();
  window.__unifiedRedoTimeline = window.__unifiedRedoTimeline.filter(k => k !== "canvas");

  if (typeof window.syncUndoStatusUI === "function") {
    window.syncUndoStatusUI(AppState.undoStatus);
  }
  return true;
};

window.runCanvasUndoBatch = function(label, fn) {
  if (window.__canvasUndoSuppressDepth > 0) {
    return fn();
  }
  const before = window.captureCanvasSnapshot();
  window.__canvasUndoSuppressDepth++;
  let res;
  try {
    res = fn();
  } finally {
    window.__canvasUndoSuppressDepth--;
  }
  if (res && typeof res.then === "function") {
    return res.then((val) => {
      window.commitCanvasUndoSnapshot(label, before);
      return val;
    });
  }
  window.commitCanvasUndoSnapshot(label, before);
  return res;
};

window.getCanvasUndoStatus = function() {
  const bucket = getActiveCanvasHistoryBucket();
  return {
    canUndo: bucket.undo.length > 0,
    undoLabel: bucket.undo.length > 0 ? bucket.undo[bucket.undo.length - 1].label : "",
    undoCount: bucket.undo.length,
    canRedo: bucket.redo.length > 0,
    redoLabel: bucket.redo.length > 0 ? bucket.redo[bucket.redo.length - 1].label : "",
    redoCount: bucket.redo.length
  };
};

window.clearCanvasUndoHistoryForWorkspace = function(wsId) {
  __canvasHistoryStacks.delete(wsId || "__scratch__");
  if (typeof window.syncUndoStatusUI === "function") window.syncUndoStatusUI(AppState.undoStatus);
};

window.restoreCanvasSnapshot = async function(snap) {
  if (!snap) return;
  window.__canvasUndoSuppressDepth++;
  try {
    if (AppState.activePage === "studio" && typeof window.switchToCanvasPage === "function") {
      window.switchToCanvasPage();
    }
    for (const c of (AppState.cards || [])) {
      if (c && c.path && Array.isArray(c.entries) && c.entries.length > 0) {
        __cardEntriesMemory.set(c.path, { entries: c.entries, gitStatus: c.gitStatus || null });
      }
    }

    AppState.layoutMode = snap.layoutMode || "right";
    AppState.wireStyle = snap.wireStyle || "metro";
    AppState.canvasSurface = snap.canvasSurface || "crosshairs";
    AppState.viewMode = snap.viewMode || "list";

    ["right", "down", "radial", "grid"].forEach(m => {
      document.getElementById(`btn-layout-${m}`)?.classList.toggle("active", m === AppState.layoutMode);
    });
    document.getElementById("btn-view-list")?.classList.toggle("active", AppState.viewMode === "list");
    document.getElementById("btn-view-grid")?.classList.toggle("active", AppState.viewMode === "grid");
    const vpEl = document.getElementById("canvas-viewport");
    if (vpEl && AppState.canvasSurface !== "wallpaper") {
      vpEl.dataset.surface = AppState.canvasSurface;
    }
    if (typeof window.syncSurfaceAndWireLabels === "function") {
      window.syncSurfaceAndWireLabels();
    }

    const targetGrpIds = new Set((snap.groups || []).map(g => g.id));
    for (const [gid, dom] of groupDOMMap.entries()) {
      if (!targetGrpIds.has(gid)) {
        dom.remove();
        groupDOMMap.delete(gid);
      }
    }
    AppState.groups = (snap.groups || []).map(g => ({
      ...g,
      collapsedOffsets: g.collapsedOffsets ? JSON.parse(JSON.stringify(g.collapsedOffsets)) : null
    }));

    const targetNoteIds = new Set((snap.notes || []).map(n => n.id));
    for (const [nid, dom] of noteDOMMap.entries()) {
      if (!targetNoteIds.has(nid)) {
        dom.remove();
        noteDOMMap.delete(nid);
      }
    }
    AppState.notes = (snap.notes || []).map(n => ({ ...n }));

    const prevCardsById = new Map((AppState.cards || []).map(c => [c.id, c]));
    const targetCardIds = new Set((snap.cards || []).map(c => c.id));
    for (const [cid, dom] of cardDOMMap.entries()) {
      if (!targetCardIds.has(cid)) {
        dom.remove();
        cardDOMMap.delete(cid);
      }
    }

    const cardsNeedingFetch = [];
    AppState.cards = (snap.cards || []).map(sc => {
      const prev = prevCardsById.get(sc.id);
      const cached = (prev && Array.isArray(prev.entries) && prev.entries.length > 0)
        ? { entries: prev.entries, gitStatus: prev.gitStatus || null }
        : __cardEntriesMemory.get(sc.path);
      const restored = {
        ...sc,
        isLoading: !cached,
        entries: cached ? sortEntries([...cached.entries], sc.sortBy || "name", sc.sortAsc !== false) : [],
        gitStatus: cached ? cached.gitStatus : null
      };
      if (!cached) cardsNeedingFetch.push(restored);
      return restored;
    });

    AppState.activeGroupId = (snap.activeGroupId && targetGrpIds.has(snap.activeGroupId)) ? snap.activeGroupId : null;
    AppState.activeCardId = (snap.activeCardId && targetCardIds.has(snap.activeCardId))
      ? snap.activeCardId
      : (AppState.cards[0] ? AppState.cards[0].id : null);
    AppState.selectedCardIds.clear();

    for (const n of AppState.notes) window.renderNoteDOM(n);
    for (const c of AppState.cards) {
      const existingDom = cardDOMMap.get(c.id);
      if (existingDom) {
        existingDom.style.transition = "left 190ms cubic-bezier(0.22,1,0.36,1), top 190ms cubic-bezier(0.22,1,0.36,1), width 190ms cubic-bezier(0.22,1,0.36,1), height 190ms cubic-bezier(0.22,1,0.36,1)";
        setTimeout(() => { existingDom.style.transition = ""; scheduleWiresRedraw(); }, 210);
      }
      renderCardDOM(c);
    }
    for (const g of AppState.groups) window.renderGroupDOM(g);

    if (AppState.activeCardId) {
      setActiveCard(AppState.activeCardId);
    } else {
      const bar = document.getElementById("breadcrumb-bar");
      if (bar) bar.innerHTML = `<span id="active-root-title" class="tb-title">Canopy</span>`;
    }

    document.getElementById("empty-canvas-hint")?.classList.toggle("hidden", AppState.cards.length > 0 || AppState.notes.length > 0);
    window.syncMultiCardSelectionUI && window.syncMultiCardSelectionUI();
    window.renderGroupJumpStrip && window.renderGroupJumpStrip();
    renderSidebar();
    syncWatchedFolders();
    scheduleWiresRedraw();
    drawMinimap();
    scheduleSaveState();

    if (AppState.cards.length > 0) {
      Promise.all(AppState.cards.map(c => loadCardDirectory(c, workspaceSwitchGen))).then(() => scheduleWiresRedraw());
    }
  } finally {
    window.__canvasUndoSuppressDepth--;
  }
};

window.performCanvasUndo = async function() {
  const bucket = getActiveCanvasHistoryBucket();
  if (bucket.undo.length === 0) return null;
  const entry = bucket.undo.pop();
  const currentAfter = window.captureCanvasSnapshot();
  bucket.redo.push({ label: entry.label, before: entry.before, after: currentAfter });
  await window.restoreCanvasSnapshot(entry.before);
  return entry;
};

window.performCanvasRedo = async function() {
  const bucket = getActiveCanvasHistoryBucket();
  if (bucket.redo.length === 0) return null;
  const entry = bucket.redo.pop();
  const currentBefore = window.captureCanvasSnapshot();
  bucket.undo.push({ label: entry.label, before: currentBefore, after: entry.after });
  await window.restoreCanvasSnapshot(entry.after);
  return entry;
};

window.scheduleSaveState = function() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    serializeActiveWorkspace();
    const payload = {
      version: 2,
      activeWorkspaceId: AppState.activeWorkspaceId,
      workspaces: AppState.workspaces,
      scratchCards: AppState.scratchCards || [],
      scratchNotes: AppState.scratchNotes || [],
      scratchGroups: AppState.scratchGroups || [],
      scratchPanX: snapPx(AppState.panX),
      scratchPanY: snapPx(AppState.panY),
      scratchZoom: AppState.zoom,
      wireStyle: AppState.wireStyle || "metro",
      canvasSurface: AppState.canvasSurface || "crosshairs",
      customFavorites: AppState.customFavorites,
      shelf: AppState.shelf,
      showHidden: AppState.showHidden,
      viewMode: AppState.viewMode,
      theme: AppState.theme,
      fontFamily: window.resolveActiveFontId(),
      colorMode: AppState.colorMode,
      wallpaper: AppState.wallpaper,
      cardDesign: AppState.cardDesign,
      colorLogic: AppState.colorLogic,
      density: AppState.density,
      visibleColumns: AppState.visibleColumns,
      calculateSizes: !!AppState.calculateSizes,
      defaultGroupBy: AppState.defaultGroupBy,
      autoChain: AppState.autoChain,
      canvasLocked: !!AppState.canvasLocked,
      showMinimap: AppState.showMinimap,
      showInspector: AppState.showInspector,
      onboardingSeenVersion: AppState.onboardingSeenVersion || 0
    };
    CanopyBridge.call("saveState", { state: payload });
  }, 320);
};

window.clearToFreshCanvas = function() {
  workspaceSwitchGen += 1;
  AppState.activeWorkspaceId = null;
  AppState.activeCardId = null;
  AppState.activeGroupId = null;
  AppState.selectedCardIds.clear();
  AppState.selectedPaths.clear();
  AppState.cards = [];
  AppState.notes = [];
  AppState.groups = [];
  AppState.scratchCards = [];
  AppState.scratchNotes = [];
  AppState.scratchGroups = [];
  AppState.panX = 32;
  AppState.panY = 28;
  AppState.zoom = 1.0;

  cardDOMMap.clear();
  noteDOMMap.clear();
  groupDOMMap.clear();
  const gLayer = document.getElementById("groups-layer");
  if (gLayer) gLayer.innerHTML = "";
  const layer = document.getElementById("cards-layer");
  if (layer) layer.innerHTML = "";
  const bar = document.getElementById("breadcrumb-bar");
  if (bar) bar.innerHTML = `<span id="active-root-title" class="tb-title">Canopy</span>`;

  window.syncMultiCardSelectionUI && window.syncMultiCardSelectionUI();
  window.renderGroupJumpStrip && window.renderGroupJumpStrip();
  applyViewportTransform();
  renderSidebar();
  syncWatchedFolders();
  scheduleWiresRedraw();
  scheduleSaveState();
};

/* ==================== THEME, DARK/LIGHT MODE & WALLPAPER ENGINE ==================== */
window.applyWallpaperLayer = function() {
  const wp = AppState.wallpaper || { mode: "aurora-sky", blur: 5, dim: 5 };
  const wpEl = document.getElementById("wallpaper-layer");
  const scrimEl = document.getElementById("wallpaper-scrim");
  if (!wpEl || !scrimEl) return;

  if (!wp.mode || wp.mode === "none") {
    wpEl.classList.add("hidden");
    scrimEl.classList.add("hidden");
    wpEl.style.backgroundImage = "none";
    document.body.classList.remove("has-wallpaper");
    return;
  }

  let bgImg = "";
  if (wp.mode === "custom" && wp.customUrl) {
    bgImg = `url("${wp.customUrl}")`;
  } else if (SCENIC_WALLPAPERS[wp.mode]) {
    bgImg = SCENIC_WALLPAPERS[wp.mode];
  }

  if (!bgImg) {
    wpEl.classList.add("hidden");
    scrimEl.classList.add("hidden");
    document.body.classList.remove("has-wallpaper");
    return;
  }

  document.body.classList.add("has-wallpaper");
  wpEl.classList.remove("hidden");
  scrimEl.classList.remove("hidden");
  wpEl.style.backgroundImage = bgImg;
  const blurPx = Math.max(0, Number(wp.blur ?? 5));
  wpEl.style.filter = blurPx > 0 ? `blur(${blurPx}px)` : "none";

  const dimPct = Math.max(0, Math.min(88, Number(wp.dim ?? 5))) / 100;
  scrimEl.style.background = AppState.colorMode === "light"
    ? `rgba(245, 248, 252, ${dimPct})`
    : `rgba(7, 11, 18, ${dimPct})`;
};

window.resolveActiveFontId = function() {
  if (AppState.fontFamily && FONT_PRESETS[AppState.fontFamily]) {
    return AppState.fontFamily;
  }
  return THEME_DEFAULT_FONTS[AppState.theme] || "avenir";
};

window.applyCanopyThemeChoice = function(nextTheme, opts = {}) {
  const th = THEME_LABELS[nextTheme] ? nextTheme : "aurora";
  AppState.theme = th;

  if (opts.explicitFont && FONT_PRESETS[opts.explicitFont]) {
    AppState.fontFamily = opts.explicitFont;
  } else if (!opts.keepFont) {
    AppState.fontFamily = THEME_DEFAULT_FONTS[th] || "avenir";
  }

  if (opts.mode === "light" || opts.mode === "dark") {
    AppState.colorMode = opts.mode;
  } else if (opts.autoHeroMode) {
    if (th === "glassmorphism" || th === "neobrutalism" || th === "bento") {
      AppState.colorMode = "light";
    } else {
      AppState.colorMode = "dark";
    }
  }

  if (th === "glassmorphism" && (!AppState.wallpaper || AppState.wallpaper.mode === "none")) {
    AppState.wallpaper = {
      ...(AppState.wallpaper || { blur: 5, dim: 5, customUrl: "", customName: "" }),
      mode: "aurora-sky",
      blur: AppState.wallpaper?.blur ?? 5,
      dim: AppState.wallpaper?.dim ?? 5
    };
  } else if (opts.autoHeroMode && (th === "neobrutalism" || th === "bento") && AppState.wallpaper && ["misty-highlands", "pastel-prism", "aurora-sky"].includes(AppState.wallpaper.mode)) {
    AppState.wallpaper.mode = "none";
  }

  window.applyThemeAndStyle();
  if (opts.save !== false) window.scheduleSaveState();
};

window.applyCanopyFontChoice = function(fontId, opts = {}) {
  const fId = FONT_PRESETS[fontId] ? fontId : (THEME_DEFAULT_FONTS[AppState.theme] || "avenir");
  AppState.fontFamily = fId;
  window.applyThemeAndStyle();
  if (opts.save !== false) window.scheduleSaveState();
};

let lastAppliedCardPaletteKey = "";

window.applyThemeAndStyle = function(opts = {}) {
  const mode = AppState.colorMode === "light" ? "light" : "dark";
  const activeTheme = AppState.theme || "aurora";
  const activeFont = window.resolveActiveFontId();
  AppState.fontFamily = activeFont;
  document.documentElement.setAttribute("data-theme", activeTheme);
  document.documentElement.setAttribute("data-font", activeFont);
  document.documentElement.setAttribute("data-mode", mode);
  document.documentElement.setAttribute("data-density", AppState.density || "default");

  const collapsed = document.getElementById("sidebar").classList.contains("collapsed");
  const hasWp = AppState.wallpaper && AppState.wallpaper.mode && AppState.wallpaper.mode !== "none";
  const inStudio = AppState.activePage === "studio" || document.body.classList.contains("in-canopy-studio");
  const isInactive = document.body.classList.contains("app-inactive");
  document.body.className = `design-${AppState.cardDesign || "glass"}${collapsed ? " sidebar-hidden" : ""}${hasWp ? " has-wallpaper" : ""}${inStudio ? " in-canopy-studio" : ""}${isInactive ? " app-inactive" : ""}`;

  const modeBtn = document.getElementById("btn-mode-toggle");
  if (modeBtn) {
    modeBtn.innerHTML = mode === "light" ? CanopyIcons.sun : CanopyIcons.moon;
    modeBtn.title = mode === "light" ? "Light Mode Active — Click for Dark Mode" : "Dark Mode Active — Click for Light Mode";
  }

  const pill = document.getElementById("active-theme-pill");
  if (pill) {
    const tName = THEME_LABELS[activeTheme] || "Canopy Aurora";
    const fObj = FONT_PRESETS[activeFont];
    const fShort = fObj ? fObj.shortName : "Avenir";
    const isSig = activeFont === (THEME_DEFAULT_FONTS[activeTheme] || "avenir");
    pill.textContent = `${tName} ${isSig ? "·" : "×"} ${fShort} · ${mode === "light" ? "Light" : "Dark"}`;
  }

  CanopyBridge.call("setAppearance", {
    mode,
    theme: activeTheme,
    font: activeFont,
    wallpaperMode: AppState.wallpaper?.mode || "none",
    wallpaperUrl: AppState.wallpaper?.customUrl || ""
  });
  window.applyWallpaperLayer();
  window.syncSurfaceAndWireLabels && window.syncSurfaceAndWireLabels();
  window.syncPillarNavGlider && window.syncPillarNavGlider(false);

  const vp = document.getElementById("canvas-viewport");
  if (vp) vp.setAttribute("data-surface", AppState.canvasSurface || "crosshairs");
  const sp = document.getElementById("studio-page");
  if (sp) sp.setAttribute("data-surface", AppState.canvasSurface || "crosshairs");

  const nextPaletteKey = `${activeTheme}:${AppState.colorLogic || "depth"}:${AppState.cardDesign || "glass"}`;
  if (opts.forceRebuild || nextPaletteKey !== lastAppliedCardPaletteKey) {
    lastAppliedCardPaletteKey = nextPaletteKey;
    (AppState.groups || []).forEach(g => window.renderGroupDOM && window.renderGroupDOM(g));
    AppState.cards.forEach(c => renderCardDOM(c));
    (AppState.notes || []).forEach(n => window.renderNoteDOM(n));
    window.renderGroupJumpStrip && window.renderGroupJumpStrip();
    renderSidebar();
  } else {
    (AppState.groups || []).forEach(g => {
      if (!groupDOMMap.get(g.id)?.isConnected && window.renderGroupDOM) window.renderGroupDOM(g);
    });
    AppState.cards.forEach(c => {
      if (!cardDOMMap.get(c.id)?.isConnected) renderCardDOM(c);
    });
  }
  scheduleWiresRedraw();
  if (AppState.activePage === "studio") {
    window.renderPulseSidebarRail && window.renderPulseSidebarRail();
    window.renderCanopyStudio && window.renderCanopyStudio(false);
  }
};

/* ==================== RETINA VIEWPORT TRANSFORM & ANIMATED WIRES ==================== */
window.markPanningActive = function() {
  document.body.classList.add("is-panning");
  clearTimeout(panIdleTimer);
  panIdleTimer = setTimeout(() => {
    document.body.classList.remove("is-panning");
  }, 130);
};

window.applyViewportTransform = function() {
  AppState.panX = snapPx(AppState.panX);
  AppState.panY = snapPx(AppState.panY);
  const world = document.getElementById("canvas-world");
  const vp = document.getElementById("canvas-viewport");
  if (Math.abs(AppState.zoom - 1.0) < 0.004) {
    AppState.zoom = 1.0;
    world.style.transform = `translate(${AppState.panX}px, ${AppState.panY}px)`;
  } else {
    world.style.transform = `translate(${AppState.panX}px, ${AppState.panY}px) scale(${AppState.zoom})`;
  }

  const baseGrid = AppState.canvasSurface === "crosshairs" ? 36 : 24;
  const gridStep = Math.max(14, baseGrid * AppState.zoom);
  vp.style.backgroundSize = `${gridStep}px ${gridStep}px`;
  vp.style.backgroundPosition = `${AppState.panX % gridStep}px ${AppState.panY % gridStep}px`;

  document.getElementById("btn-zoom-label").textContent = `${Math.round(AppState.zoom * 100)}%`;
  scheduleWiresRedraw();
};

window.scheduleWiresRedraw = function() {
  if (wireRafPending) return;
  wireRafPending = true;
  requestAnimationFrame(() => {
    wireRafPending = false;
    drawAllWires();
    drawMinimap();
  });
};

function drawAllWires() {
  const svg = document.getElementById("wires-svg");
  const OFFSET = 20000;
  const byId = new Map(AppState.cards.map(c => [c.id, c]));
  const grpById = new Map((AppState.groups || []).map(g => [g.id, g]));
  const parts = [];

  for (const child of AppState.cards) {
    if (!child.parentId) continue;
    const parent = byId.get(child.parentId);
    if (!parent) continue;

    const parentGrp = parent.groupId ? grpById.get(parent.groupId) : null;
    const childGrp = child.groupId ? grpById.get(child.groupId) : null;
    const parentCollapsed = !!(parentGrp && parentGrp.collapsed);
    const childCollapsed = !!(childGrp && childGrp.collapsed);
    if (parentCollapsed && childCollapsed && parentGrp.id === childGrp.id) {
      continue;
    }

    const pBox = parentCollapsed ? parentGrp : parent;
    const cBox = childCollapsed ? childGrp : child;

    let anchorY = parentCollapsed ? (parentGrp.y + parentGrp.h * 0.5) : (parent.y + 52);
    if (!parentCollapsed) {
      const parentEl = cardDOMMap.get(parent.id);
      if (parentEl) {
        const listEl = parentEl.querySelector(".card-list");
        const rowEl = window.findEntryElement(listEl, child.path);
        if (listEl && rowEl) {
          const rawY = rowEl.offsetTop + rowEl.offsetHeight * 0.5 - listEl.scrollTop;
          const clamped = Math.max(4, Math.min(listEl.clientHeight - 4, rawY));
          anchorY = parent.y + listEl.offsetTop + clamped;
        }
      }
    }

    const childHeaderY = childCollapsed ? (childGrp.y + childGrp.h * 0.5) : (child.y + 22);
    let x1, y1, x2, y2, c1x, c1y, c2x, c2y;

    if (cBox.x >= pBox.x + pBox.w * 0.48) {
      x1 = pBox.x + pBox.w;
      y1 = anchorY;
      x2 = cBox.x;
      y2 = childHeaderY;
      const dx = Math.max(48, Math.abs(x2 - x1) * 0.48);
      c1x = x1 + dx; c1y = y1;
      c2x = x2 - dx; c2y = y2;
    } else if (cBox.x + cBox.w <= pBox.x + pBox.w * 0.35) {
      x1 = pBox.x;
      y1 = anchorY;
      x2 = cBox.x + cBox.w;
      y2 = childHeaderY;
      const dx = Math.max(48, Math.abs(x2 - x1) * 0.48);
      c1x = x1 - dx; c1y = y1;
      c2x = x2 + dx; c2y = y2;
    } else {
      x1 = pBox.x;
      y1 = anchorY;
      x2 = cBox.x;
      y2 = childHeaderY;
      const bow = 32;
      c1x = Math.min(x1, x2) - bow; c1y = y1;
      c2x = Math.min(x1, x2) - bow; c2y = y2;
    }

    const sx1 = x1 + OFFSET, sy1 = y1 + OFFSET;
    const sx2 = x2 + OFFSET, sy2 = y2 + OFFSET;
    const sc1x = c1x + OFFSET, sc1y = c1y + OFFSET;
    const sc2x = c2x + OFFSET, sc2y = c2y + OFFSET;

    const isHi = AppState.activeCardId === child.id || AppState.activeCardId === parent.id;
    const isFresh = newlyConnectedChildIds.has(child.id);
    const stroke = resolveCardColor(child, byId);
    const wStyle = AppState.wireStyle || "metro";

    let dPath = "";
    let extraDecor = "";
    if (wStyle === "straight") {
      dPath = `M ${sx1} ${sy1} L ${sx2} ${sy2}`;
    } else if (wStyle === "metro") {
      // 90-degree architectural circuit trace with smooth rounded corners & directional tick
      const midX = (sx1 + sx2) * 0.5;
      const dy = sy2 - sy1;
      const dx = sx2 - sx1;
      const r = Math.min(13, Math.abs(dy) * 0.45, Math.abs(dx) * 0.24);
      if (Math.abs(dy) < 3 || r < 2) {
        dPath = `M ${sx1} ${sy1} L ${sx2} ${sy2}`;
      } else {
        const sxDir = dx >= 0 ? 1 : -1;
        const syDir = dy >= 0 ? 1 : -1;
        dPath = `M ${sx1} ${sy1} L ${midX - r * sxDir} ${sy1} Q ${midX} ${sy1} ${midX} ${sy1 + r * syDir} L ${midX} ${sy2 - r * syDir} Q ${midX} ${sy2} ${midX + r * sxDir} ${sy2} L ${sx2} ${sy2}`;
        const midY = (sy1 + sy2) * 0.5;
        extraDecor = `<rect x="${midX - 2.4}" y="${midY - 2.4}" width="4.8" height="4.8" rx="1.2" fill="${stroke}" />`;
      }
    } else {
      dPath = `M ${sx1} ${sy1} C ${sc1x} ${sc1y}, ${sc2x} ${sc2y}, ${sx2} ${sy2}`;
    }

    parts.push(
      `<path class="wire-path${isHi ? " highlighted" : ""}${isFresh ? " wire-animate-in" : ""}" stroke="${stroke}" style="color:${stroke}" d="${dPath}" />`,
      extraDecor,
      `<circle cx="${sx1}" cy="${sy1}" r="2.8" fill="${stroke}" />`,
      `<circle cx="${sx2}" cy="${sy2}" r="3" fill="${stroke}" />`
    );
    if (isFresh) {
      parts.push(`<circle class="wire-socket-ring" cx="${sx2}" cy="${sy2}" r="5" fill="none" stroke="${stroke}" stroke-width="2" />`);
    }
  }

  svg.innerHTML = parts.join("");
}

/* ==================== RETINA DPI MINIMAP ==================== */
function getWorldBounds() {
  const vp = document.getElementById("canvas-viewport");
  const vw = vp.clientWidth || 1200;
  const vh = vp.clientHeight || 800;
  const viewLeft = -AppState.panX / AppState.zoom;
  const viewTop = -AppState.panY / AppState.zoom;
  const viewRight = viewLeft + vw / AppState.zoom;
  const viewBottom = viewTop + vh / AppState.zoom;

  let minX = viewLeft, minY = viewTop, maxX = viewRight, maxY = viewBottom;
  for (const g of (AppState.groups || [])) {
    minX = Math.min(minX, g.x - 40);
    minY = Math.min(minY, g.y - 40);
    maxX = Math.max(maxX, g.x + g.w + 40);
    maxY = Math.max(maxY, g.y + g.h + 40);
  }
  for (const c of AppState.cards) {
    if (window.isCardHiddenByCollapsedGroup && window.isCardHiddenByCollapsedGroup(c)) continue;
    minX = Math.min(minX, c.x - 40);
    minY = Math.min(minY, c.y - 40);
    maxX = Math.max(maxX, c.x + c.w + 40);
    maxY = Math.max(maxY, c.y + c.h + 40);
  }
  for (const n of (AppState.notes || [])) {
    if (window.isNoteHiddenByCollapsedGroup && window.isNoteHiddenByCollapsedGroup(n)) continue;
    minX = Math.min(minX, n.x - 40);
    minY = Math.min(minY, n.y - 40);
    maxX = Math.max(maxX, n.x + n.w + 40);
    maxY = Math.max(maxY, n.y + n.h + 40);
  }
  return { minX, minY, maxX, maxY, viewLeft, viewTop, viewW: vw / AppState.zoom, viewH: vh / AppState.zoom };
}

function drawMinimap() {
  const wrap = document.getElementById("minimap-container");
  if (!AppState.showMinimap || (AppState.cards.length === 0 && (!AppState.notes || AppState.notes.length === 0) && (!AppState.groups || AppState.groups.length === 0))) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");

  const canvas = document.getElementById("minimap-canvas");
  const dpr = window.devicePixelRatio || 2;
  const cssW = wrap.clientWidth || 180;
  const cssH = wrap.clientHeight || 112;
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const b = getWorldBounds();
  const byId = new Map(AppState.cards.map(c => [c.id, c]));
  const spanX = Math.max(400, b.maxX - b.minX);
  const spanY = Math.max(300, b.maxY - b.minY);
  const scale = Math.min((cssW - 16) / spanX, (cssH - 16) / spanY);
  const offX = (cssW - spanX * scale) * 0.5;
  const offY = (cssH - spanY * scale) * 0.5;

  const isBrutal = AppState.theme === "neobrutalism";
  const isLight = AppState.colorMode === "light";
  for (const g of (AppState.groups || [])) {
    const rx = offX + (g.x - b.minX) * scale;
    const ry = offY + (g.y - b.minY) * scale;
    const rw = Math.max(8, g.w * scale);
    const rh = Math.max(5, g.h * scale);
    ctx.fillStyle = hexToRgba(g.color || "#38bdf8", g.collapsed ? 0.45 : 0.16);
    ctx.strokeStyle = hexToRgba(g.color || "#38bdf8", g.locked ? 0.92 : 0.65);
    if (!g.collapsed && g._contourPathD && typeof Path2D === "function") {
      ctx.save();
      ctx.translate(rx, ry);
      ctx.scale(scale, scale);
      ctx.lineWidth = (g.locked ? 1.4 : 1.0) / Math.max(0.02, scale);
      const p2d = new Path2D(g._contourPathD);
      ctx.fill(p2d);
      ctx.stroke(p2d);
      ctx.restore();
    } else {
      ctx.lineWidth = g.locked ? 1.4 : 1.0;
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 3);
      ctx.fill();
      ctx.stroke();
    }
  }
  for (const n of (AppState.notes || [])) {
    if (window.isNoteHiddenByCollapsedGroup && window.isNoteHiddenByCollapsedGroup(n)) continue;
    const rx = offX + (n.x - b.minX) * scale;
    const ry = offY + (n.y - b.minY) * scale;
    const rw = Math.max(6, n.w * scale);
    const rh = Math.max(4, n.h * scale);
    ctx.fillStyle = hexToRgba(n.color || "#fde047", n.style === "zone" ? 0.25 : 0.65);
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 2);
    ctx.fill();
  }
  for (const c of AppState.cards) {
    if (window.isCardHiddenByCollapsedGroup && window.isCardHiddenByCollapsedGroup(c)) continue;
    const rx = offX + (c.x - b.minX) * scale;
    const ry = offY + (c.y - b.minY) * scale;
    const rw = Math.max(6, c.w * scale);
    const rh = Math.max(5, c.h * scale);
    const col = resolveCardColor(c, byId);
    ctx.fillStyle = hexToRgba(col, c.id === AppState.activeCardId ? 0.96 : 0.78);
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 2.5);
    ctx.fill();
    if (isBrutal || isLight) {
      ctx.strokeStyle = isBrutal ? (isLight ? "#111111" : "#f5f2eb") : "rgba(15, 23, 42, 0.25)";
      ctx.lineWidth = isBrutal ? 1.3 : 0.8;
      ctx.stroke();
    }
  }

  const vx = offX + (b.viewLeft - b.minX) * scale;
  const vy = offY + (b.viewTop - b.minY) * scale;
  const vw = b.viewW * scale;
  const vh = b.viewH * scale;
  ctx.strokeStyle = isBrutal ? (isLight ? "#111111" : "#facc15") : (isLight ? "#0284c7" : "#2dd4bf");
  ctx.lineWidth = isBrutal ? 1.9 : 1.6;
  ctx.fillStyle = isLight ? "rgba(2, 132, 199, 0.08)" : "rgba(45, 212, 191, 0.08)";
  ctx.beginPath();
  ctx.roundRect(vx, vy, vw, vh, 3);
  ctx.fill();
  ctx.stroke();

  canvas._minimapMeta = { b, scale, offX, offY, cssW, cssH };
}

/* ==================== SIDEBAR RENDERING WITH ANIMATED BESPOKE ICONS ==================== */
function triggerSidebarClickBounce(rowEl) {
  rowEl.classList.remove("pop-anim");
  void rowEl.offsetWidth;
  rowEl.classList.add("pop-anim");
  setTimeout(() => rowEl.classList.remove("pop-anim"), 400);
}

window.renderSidebar = function() {
  const byId = new Map(AppState.cards.map(c => [c.id, c]));
  const openByPath = new Map();
  for (const c of AppState.cards) {
    if (!openByPath.has(c.path) || !c.parentId) openByPath.set(c.path, c);
  }

  // 1. Canvases (with custom emoji icon + live node count pill!)
  const wsBox = document.getElementById("sb-workspaces");
  wsBox.innerHTML = "";
  AppState.workspaces.forEach(ws => {
    const isAct = ws.id === AppState.activeWorkspaceId;
    const nodeCount = isAct
      ? (AppState.cards.length + (AppState.notes || []).length)
      : ((ws.cards || []).length + (ws.notes || []).length);
    const row = document.createElement("div");
    row.className = "sb-item" + (isAct ? " active-ws" : "");
    const iconPart = ws.icon
      ? `<span class="sb-emoji">${escapeHTML(ws.icon)}</span>`
      : `<span class="sb-icon">${CanopyIcons.workspace}</span>`;
    row.innerHTML = `
      ${iconPart}
      <span class="sb-label">${escapeHTML(ws.name)}</span>
      <span class="sb-count-pill" title="${nodeCount} item${nodeCount === 1 ? "" : "s"} on canvas">${nodeCount}</span>
      <button class="sb-mini-btn ws-more" title="Edit, Duplicate or Delete Canvas">⋯</button>
    `;
    row.addEventListener("click", (e) => {
      if (e.target.closest(".ws-more")) {
        e.stopPropagation();
        window.showWorkspaceContextMenu(e.clientX, e.clientY, ws);
        return;
      }
      triggerSidebarClickBounce(row);
      window.switchWorkspace(ws.id);
    });
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      window.showWorkspaceContextMenu(e.clientX, e.clientY, ws);
    });
    wsBox.appendChild(row);
  });

  // 2. Quick Access Favorites (Built-in + User-Pinned Custom Finder Favorites!) & 3. Locations
  const buildLocationRows = (items, containerId, allowUnpinCustom = false) => {
    const box = document.getElementById(containerId);
    box.innerHTML = "";
    (items || []).forEach(item => {
      const activeC = openByPath.get(item.path);
      const row = document.createElement("div");
      row.className = "sb-item" + (activeC ? " on-canvas" : "");
      if (activeC) {
        const col = resolveCardColor(activeC, byId);
        row.style.setProperty("--sb-accent", col);
        row.style.setProperty("--sb-tint", hexToRgba(col, 0.16));
      }
      const ic = CanopyIcons[item.icon] || CanopyIcons.folderFill;
      let trailing = "";
      if (!item.isOnline && item.isOnline !== undefined) {
        trailing += `<span class="sb-offline-tag" title="Unplugged — Browsing Offline Snapshot">Offline</span>`;
      }
      if (item.isEjectable && item.isOnline) {
        trailing += `<button class="sb-mini-btn btn-eject" title="Safely Eject ${escapeHTML(item.name)}">${CanopyIcons.eject}</button>`;
      }
      if (activeC) {
        trailing += `<button class="sb-mini-btn btn-unmount-canvas" title="Close from Canvas">×</button>`;
      } else if (allowUnpinCustom && item.isCustomFav) {
        trailing += `<button class="sb-mini-btn btn-unpin-fav" title="Remove from Favorites">×</button>`;
      }
      const capTip = item.totalBytes > 0
        ? `${item.name} — ${formatBytes(item.freeBytes, false)} free of ${formatBytes(item.totalBytes, false)}\n${item.path}`
        : item.path;

      const showGauge = !allowUnpinCustom && (item.totalBytes > 0 || item.isOnline === false);
      if (showGauge) {
        row.classList.add("drive-gauge-item");
        let gaugeBarHTML = "";
        let metaText = "";
        if (item.isOnline === false) {
          metaText = "Offline Vault · Search & Browse Ready";
        } else if (item.totalBytes > 0) {
          const used = Math.max(0, item.totalBytes - (item.freeBytes || 0));
          const pct = Math.min(100, Math.max(3, Math.round((used / item.totalBytes) * 100)));
          const barCol = pct > 90 ? "#ef4444" : (pct > 76 ? "#f59e0b" : "#10b981");
          gaugeBarHTML = `<div class="drive-cap-track"><div class="drive-cap-fill" style="width:${pct}%;background:${barCol}"></div></div>`;
          metaText = `${formatBytes(item.freeBytes, false)} free of ${formatBytes(item.totalBytes, false)}`;
        }
        row.innerHTML = `
          <span class="sb-icon">${ic}</span>
          <div class="drive-row-stack" title="${escapeHTML(capTip)}">
            <div class="drive-row-top">
              <span class="sb-label">${escapeHTML(item.name)}</span>
              <span style="display:inline-flex;align-items:center;gap:2px">${trailing}</span>
            </div>
            ${gaugeBarHTML}
            ${metaText ? `<div class="drive-cap-meta">${escapeHTML(metaText)}</div>` : ""}
          </div>
        `;
      } else {
        row.innerHTML = `
          <span class="sb-icon">${ic}</span>
          <span class="sb-label" title="${escapeHTML(capTip)}">${escapeHTML(item.name)}</span>
          ${trailing}
        `;
      }
      row.addEventListener("click", async (e) => {
        if (e.target.closest(".btn-unmount-canvas")) {
          e.stopPropagation();
          if (activeC) window.closeCardBranch(activeC.id);
          return;
        }
        if (e.target.closest(".btn-unpin-fav")) {
          e.stopPropagation();
          AppState.customFavorites = AppState.customFavorites.filter(f => f.path !== item.path);
          renderSidebar();
          scheduleSaveState();
          return;
        }
        if (e.target.closest(".btn-eject")) {
          e.stopPropagation();
          const res = await CanopyBridge.call("eject", { path: item.path });
          if (res.error) toast(`Could not eject: ${res.error}`, true);
          else toast(`Ejected ${item.name}`);
          return;
        }
        triggerSidebarClickBounce(row);
        if (AppState.activePage === "studio" && containerId === "sb-locations" && window.focusStudioOnLocation) {
          window.focusStudioOnLocation(item);
          return;
        }
        if (window.switchToCanvasPage) window.switchToCanvasPage();
        window.openOrFocusRootCard(item.path, item.name);
      });
      box.appendChild(row);
    });
  };

  const mergedFavs = [
    ...(AppState.sidebar.favorites || []),
    ...(AppState.customFavorites || []).map(cf => ({
      id: `cfav:${cf.path}`,
      name: cf.name,
      path: cf.path,
      kind: "favorite",
      icon: "folderFill",
      isOnline: true,
      isCustomFav: true
    }))
  ];
  buildLocationRows(mergedFavs, "sb-favorites", true);
  buildLocationRows(AppState.sidebar.locations, "sb-locations", false);

  // 5. Finder Color Tags
  const tagBox = document.getElementById("sb-tags");
  tagBox.innerHTML = "";
  (AppState.sidebar.tags || []).forEach(t => {
    const tagPath = `__TAG__/${t.name}`;
    const activeRoot = openByPath.get(tagPath);
    const row = document.createElement("div");
    row.className = "sb-item" + (activeRoot ? " on-canvas" : "");
    if (activeRoot) {
      row.style.setProperty("--sb-accent", t.color);
      row.style.setProperty("--sb-tint", hexToRgba(t.color, 0.16));
    }
    row.innerHTML = `
      <span class="tag-dot" style="background:${t.color}"></span>
      <span class="sb-label">${escapeHTML(t.name)}</span>
      ${activeRoot ? `<button class="sb-mini-btn btn-unmount-tag" title="Close from Canvas">×</button>` : ""}
    `;
    row.addEventListener("click", (e) => {
      if (e.target.closest(".btn-unmount-tag")) {
        e.stopPropagation();
        if (activeRoot) window.closeCardBranch(activeRoot.id);
        return;
      }
      triggerSidebarClickBounce(row);
      window.openOrFocusRootCard(tagPath, `Tag: ${t.name}`, t.color);
    });
    tagBox.appendChild(row);
  });
};

/* ==================== FINDER SORTING & CATEGORIZATION (GROUP BY) ==================== */
function escapeHTML(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

window.sortEntries = function(entries, sortBy = "name", sortAsc = true) {
  const copy = [...(entries || [])];
  copy.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let cmp = 0;
    if (sortBy === "size") {
      const sa = a.isDir ? (a.calcSize ?? -1) : (a.size ?? 0);
      const sb = b.isDir ? (b.calcSize ?? -1) : (b.size ?? 0);
      cmp = sa - sb;
    } else if (sortBy === "mtime") {
      cmp = (a.mtime || 0) - (b.mtime || 0);
    } else if (sortBy === "ctime") {
      cmp = (a.ctime || 0) - (b.ctime || 0);
    } else if (sortBy === "kind") {
      cmp = (a.kind || "").localeCompare(b.kind || "");
    }
    if (cmp === 0) {
      cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    }
    return sortAsc ? cmp : -cmp;
  });
  return copy;
};

function dateBucketLabel(ts) {
  if (!ts || ts <= 0) return "Unknown Date";
  const now = Date.now();
  const diffDays = (now - ts * 1000) / 86400000;
  const d = new Date(ts * 1000);
  if (d.toDateString() === new Date().toDateString()) return "Today";
  if (diffDays < 2) return "Yesterday";
  if (diffDays <= 7) return "Previous 7 Days";
  if (diffDays <= 30) return "Previous 30 Days";
  return `${d.getFullYear()}`;
}

function kindBucketLabel(e) {
  if (e.isDir) return "Folders";
  const map = {
    video: "Videos & Timelines",
    image: "Images & Keyframes",
    audio: "Audio & Sound FX",
    pdf: "PDF Documents",
    doc: "Documents & Scripts",
    sheet: "Spreadsheets",
    archive: "Archives & Disk Images",
    app: "Applications",
    code: "Code & Config"
  };
  return map[e.kind] || "Other Files";
}

function sizeBucketLabel(e) {
  if (e.isDir) return "Folders";
  const s = e.size || 0;
  if (s >= 1e9) return "Huge (> 1 GB)";
  if (s >= 1e8) return "Large (100 MB – 1 GB)";
  if (s >= 1e7) return "Medium (10 – 100 MB)";
  if (s >= 1e6) return "Standard (1 – 10 MB)";
  return "Compact (< 1 MB)";
}

function groupEntries(entries, groupBy) {
  if (!groupBy || groupBy === "none") return [{ title: null, items: entries }];
  const buckets = new Map();
  for (const e of entries) {
    let key = "All";
    if (groupBy === "kind") key = kindBucketLabel(e);
    else if (groupBy === "mtime") key = dateBucketLabel(e.mtime);
    else if (groupBy === "ctime") key = dateBucketLabel(e.ctime);
    else if (groupBy === "size") key = sizeBucketLabel(e);
    else if (groupBy === "tag") key = (e.tags && e.tags.length > 0) ? `Tag: ${e.tags[0]}` : "Untagged";
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(e);
  }
  return [...buckets.entries()].map(([title, items]) => ({ title, items }));
}

/* ==================== ACTIVE CARD & CLICKABLE BREADCRUMBS ==================== */
window.setActiveCard = function(cardId) {
  const prevCard = AppState.cards.find(c => c.id === AppState.activeCardId);
  const nextCard = AppState.cards.find(c => c.id === cardId);
  if (!AppState._suppressNavPush && prevCard && nextCard && prevCard.path && nextCard.path && prevCard.path !== nextCard.path) {
    if (AppState.navBackStack[AppState.navBackStack.length - 1] !== prevCard.path) {
      AppState.navBackStack.push(prevCard.path);
      if (AppState.navBackStack.length > 40) AppState.navBackStack.shift();
    }
    AppState.navForwardStack = [];
  }
  AppState.activeCardId = cardId;
  window.updateNavButtons();
  for (const [id, el] of cardDOMMap.entries()) {
    el.classList.toggle("focused", id === cardId);
  }
  const card = AppState.cards.find(c => c.id === cardId);
  const bar = document.getElementById("breadcrumb-bar");
  if (card && bar) {
    const byId = new Map(AppState.cards.map(c => [c.id, c]));
    const accent = resolveCardColor(card, byId);
    let parentLabel = "";
    if (card.parentId && byId.has(card.parentId)) {
      parentLabel = byId.get(card.parentId).name || "";
    } else if (!card.isVirtual && card.path && !window.isFsRootPath(card.path)) {
      const segs = card.path.split("/").filter(Boolean);
      if (segs.length >= 2) parentLabel = segs[segs.length - 2];
    }
    bar.innerHTML = `
      <button type="button" class="active-path-pill" id="btn-active-path-pill"
              style="--path-accent:${accent}"
              title="${escapeHTML(card.path)} — Click to view full folder hierarchy">
        <span class="active-path-icon">${CanopyIcons.folderFill}</span>
        ${parentLabel ? `<span class="active-path-parent">${escapeHTML(parentLabel)}</span><span class="active-path-slash">/</span>` : ""}
        <span class="active-path-current">${escapeHTML(card.name)}</span>
        <span class="active-path-chev">${CanopyIcons.chevDown || "▾"}</span>
      </button>
    `;
    const pillBtn = document.getElementById("btn-active-path-pill");
    if (pillBtn) {
      pillBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const r = pillBtn.getBoundingClientRect();
        if (typeof window.openActivePathHierarchyMenu === "function") {
          window.openActivePathHierarchyMenu(r.left, r.bottom + 6, card);
        }
      });
    }
  } else if (bar) {
    bar.innerHTML = `<span id="active-root-title" class="tb-title">Canopy</span>`;
  }
  scheduleWiresRedraw();
};

const BROWSABLE_ARCHIVE_EXTS = new Set([
  "zip", "tar", "tgz", "tbz", "tbz2", "txz", "7z", "rar", "iso", "cpio", "xar", "cbz", "jar"
]);

window.isBrowsableArchivePath = function(p) {
  if (!p || typeof p !== "string") return false;
  const lower = p.split("/").pop().toLowerCase();
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tar.bz2") || lower.endsWith(".tar.xz") || lower.endsWith(".tar.zst")) {
    return true;
  }
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return false;
  return BROWSABLE_ARCHIVE_EXTS.has(lower.slice(dot + 1));
};

window.__thumbManualBustSeq = 0;

function pulseSpinButton(btn, durationMs = 520) {
  if (!btn) return;
  btn.classList.remove("is-spinning");
  void btn.offsetWidth;
  btn.classList.add("is-spinning");
  clearTimeout(btn._spinClearTimer);
  btn._spinClearTimer = setTimeout(() => {
    btn.classList.remove("is-spinning");
  }, durationMs);
}

window.loadCardDirectory = async function(card, expectedGen, opts = {}) {
  if (!card) return;
  const force = !!(opts && opts.force);
  const existingEl = cardDOMMap.get(card.id);
  const activeRenameInput = existingEl ? existingEl.querySelector(".inline-rename-input") : null;
  if (!force && activeRenameInput && document.activeElement === activeRenameInput) {
    card._pendingRefreshAfterRename = true;
    return;
  }

  card._loadSeq = (card._loadSeq || 0) + 1;
  const mySeq = card._loadSeq;

  // Serialize overlapping fetches per card so a slower earlier CloudStorage read can NEVER clobber a newer state,
  // while coalescing burst watcher ticks into a single trailing fetch!
  if (card._inFlightPromise && !force) {
    card._coalescedTargetSeq = mySeq;
    await card._inFlightPromise;
    if (mySeq < (card._coalescedTargetSeq || 0)) {
      if (card._inFlightPromise) await card._inFlightPromise;
      return;
    }
  }

  const runFetch = (async () => {
    const res = await CanopyBridge.call("listDir", {
      path: card.path,
      showHidden: AppState.showHidden,
      calculateSizes: !!AppState.calculateSizes,
      force
    });
    if (expectedGen !== undefined && expectedGen !== workspaceSwitchGen) return;
    if (mySeq < (card._appliedSeq || 0)) return;
    if (!AppState.cards.some(x => x.id === card.id)) return;

    if (res.isMissing && card.parentId && typeof window.closeCardBranch === "function") {
      window.closeCardBranch(card.id);
      return;
    }

    card._appliedSeq = mySeq;
    card.isLoading = false;
    card.name = res.name || card.name || card.path.split("/").pop() || "/";
    card.isOffline = !!res.isOffline;
    card.isVirtual = !!res.isVirtual;
    card.isArchiveView = !!res.isArchiveView;
    card.archivePath = res.archivePath || "";
    card.archiveInner = res.archiveInner || "";
    card.gitStatus = (res.gitStatus && res.gitStatus.isRepo) ? res.gitStatus : null;
    card.volumeName = res.volumeName || "";
    card.error = res.error || null;
    card.entries = sortEntries(res.entries || [], card.sortBy, card.sortAsc);
    __cardEntriesMemory.set(card.path, { entries: card.entries, gitStatus: card.gitStatus });
    renderCardDOM(card);
    syncWatchedFolders();
  })();

  card._inFlightPromise = runFetch;
  try {
    await runFetch;
  } finally {
    if (card._inFlightPromise === runFetch) {
      card._inFlightPromise = null;
    }
  }
};

window.refreshSingleCard = async function(cardOrId, opts = {}) {
  const card = typeof cardOrId === "string"
    ? AppState.cards.find(c => c.id === cardOrId)
    : cardOrId;
  if (!card) return false;
  const manual = opts.manual !== false;
  if (manual) {
    window.__thumbManualBustSeq = (window.__thumbManualBustSeq || 0) + 1;
  }
  card._spinUntil = Date.now() + 500;
  pulseSpinButton(cardDOMMap.get(card.id)?.querySelector(".card-refresh-btn"), 520);

  await window.loadCardDirectory(card, workspaceSwitchGen, { force: true });

  const rem = (card._spinUntil || 0) - Date.now();
  if (rem > 60) {
    pulseSpinButton(cardDOMMap.get(card.id)?.querySelector(".card-refresh-btn"), rem);
  }
  if (AppState.showInspector && AppState.selectedPaths.size === 1) {
    const selPath = [...AppState.selectedPaths][0];
    const basePrefix = card.path.endsWith("/") ? card.path : (card.path + "/");
    if (selPath === card.path || selPath.startsWith(basePrefix)) {
      window.loadInspectorForPath && window.loadInspectorForPath(selPath);
    }
  }
  if (manual) {
    toast(`↻ Refreshed “${card.name}”`);
  }
  return true;
};

window.refreshAllOpenFolders = async function(opts = {}) {
  const manual = opts.manual !== false;
  if (manual) {
    window.__thumbManualBustSeq = (window.__thumbManualBustSeq || 0) + 1;
  }
  pulseSpinButton(document.getElementById("btn-refresh-all"), 560);
  pulseSpinButton(document.getElementById("btn-dock-refresh"), 560);
  pulseSpinButton(document.getElementById("btn-refresh-drives"), 560);
  document.querySelectorAll(".folder-card .card-refresh-btn").forEach(b => pulseSpinButton(b, 540));

  const spinUntil = Date.now() + 500;
  AppState.cards.forEach(c => { c._spinUntil = spinUntil; });

  if (AppState.activePage === "studio" && typeof window.rescanCurrentPulsePage === "function") {
    await window.rescanCurrentPulsePage();
  }

  const watchedPaths = AppState.cards.map(c => c.path);
  const forceRes = await CanopyBridge.call("forceRefreshAll", { paths: watchedPaths });
  if (forceRes && forceRes.sidebar) {
    AppState.sidebar = forceRes.sidebar;
    window.renderSidebar && window.renderSidebar();
  }
  if (forceRes && forceRes.indexStatus && window.updateIndexStatusBar) {
    window.updateIndexStatusBar(forceRes.indexStatus);
  }
  if (forceRes && forceRes.undoStatus && window.ingestUndoStatus) {
    window.ingestUndoStatus(forceRes.undoStatus);
  }

  const cardsSnapshot = [...AppState.cards];
  await Promise.all(cardsSnapshot.map(c => window.loadCardDirectory(c, workspaceSwitchGen, { force: true })));
  syncWatchedFolders();

  const remSpin = spinUntil - Date.now();
  if (remSpin > 60) {
    document.querySelectorAll(".folder-card .card-refresh-btn").forEach(b => pulseSpinButton(b, remSpin));
  }

  if (AppState.showInspector) {
    const inspTarget = AppState.selectedPaths.size === 1
      ? [...AppState.selectedPaths][0]
      : (AppState.activeCardId ? AppState.cards.find(c => c.id === AppState.activeCardId)?.path : null);
    if (inspTarget && window.loadInspectorForPath) {
      window.loadInspectorForPath(inspTarget);
    }
  }

  if (manual) {
    const cnt = AppState.cards.length;
    toast(cnt > 0
      ? `↻ Refreshed ${cnt} open folder${cnt === 1 ? "" : "s"} & drives`
      : "↻ Refreshed mounted drives & workspace");
  }
  return true;
};

function syncWatchedFolders() {
  document.getElementById("empty-canvas-hint").classList.toggle(
    "hidden",
    AppState.cards.length > 0 || (AppState.notes && AppState.notes.length > 0) || (AppState.groups && AppState.groups.length > 0)
  );
  clearTimeout(watchTimerDebounce);
  watchTimerDebounce = setTimeout(() => {
    const paths = AppState.cards.map(c => c.path);
    CanopyBridge.call("watchFolders", { paths });
  }, 25);
}

/* ==================== RENDER FOLDER CARD DOM ==================== */
window.renderCardDOM = function(card) {
  if (!AppState.cards.some(x => x.id === card.id)) return;
  const layer = document.getElementById("cards-layer");
  let el = cardDOMMap.get(card.id);
  const activeRenameInput = el ? el.querySelector(".inline-rename-input") : null;
  if (activeRenameInput && document.activeElement === activeRenameInput) return;

  if (!el || !el.isConnected) {
    el = document.createElement("div");
    el.className = "folder-card" + (card._justSpawned ? " spawning" : "");
    card._justSpawned = false;
    el.dataset.cardId = card.id;
    layer.appendChild(el);
    cardDOMMap.set(card.id, el);
    attachCardInteractions(el, card);
  }

  const byId = new Map(AppState.cards.map(c => [c.id, c]));
  const accent = resolveCardColor(card, byId);

  // Auto-ensure comfortable width when extra Finder date/kind columns are enabled
  const cols = AppState.visibleColumns || { size: true };
  const extraColsCount = (cols.modified ? 1 : 0) + (cols.created ? 1 : 0) + (cols.kind ? 1 : 0);
  const minComfortW = 264 + extraColsCount * 88;
  const effectiveW = Math.max(card.w, extraColsCount > 0 ? minComfortW : card.w);

  el.style.left = `${snapPx(card.x)}px`;
  el.style.top = `${snapPx(card.y)}px`;
  el.style.width = `${snapPx(effectiveW)}px`;
  el.style.height = `${snapPx(card.h)}px`;
  el.style.setProperty("--card-accent", accent);
  el.style.setProperty("--branch-bg", hexToRgba(accent, 0.24));
  const cardGrp = window.getGroupForCard ? window.getGroupForCard(card) : null;
  const hiddenByGroup = !!(cardGrp && cardGrp.collapsed);
  const lockedByGroup = !!(cardGrp && cardGrp.locked);
  el.classList.toggle("focused", card.id === AppState.activeCardId);
  el.classList.toggle("multi-selected", AppState.selectedCardIds.has(card.id));
  el.classList.toggle("is-pinned", !!card.pinned);
  el.classList.toggle("in-locked-group", lockedByGroup);
  el.classList.toggle("hidden-in-collapsed-group", hiddenByGroup);

  const openChildrenByPath = new Map();
  AppState.cards.filter(c => c.parentId === card.id).forEach(c => {
    openChildrenByPath.set(c.path, resolveCardColor(c, byId));
  });

  const rawEntries = card.entries || [];
  // Living Folder Node: compute media-composition spectrum across rawEntries in <0.05ms
  const comp = { video: 0, image: 0, audio: 0, doc: 0, code: 0, folder: 0 };
  for (let i = 0; i < rawEntries.length; i++) {
    const it = rawEntries[i];
    if (it.isDir) comp.folder++;
    else if (it.kind === "video") comp.video++;
    else if (it.kind === "image") comp.image++;
    else if (it.kind === "audio") comp.audio++;
    else if (["pdf", "doc", "sheet"].includes(it.kind)) comp.doc++;
    else comp.code++;
  }
  let spectrumHTML = "";
  if (rawEntries.length > 0) {
    const segs = [
      { n: comp.video, col: "#fb7185", label: "Video" },
      { n: comp.image, col: "#2dd4bf", label: "Images" },
      { n: comp.audio, col: "#f59e0b", label: "Audio" },
      { n: comp.doc, col: "#38bdf8", label: "Docs" },
      { n: comp.code, col: "#a78bfa", label: "Code/Other" },
      { n: comp.folder, col: "rgba(148, 163, 184, 0.45)", label: "Folders" }
    ].filter(s => s.n > 0);
    const tip = segs.map(s => `${s.n} ${s.label}`).join(" · ");
    spectrumHTML = `<div class="card-spectrum-bar" title="${escapeHTML(tip)}">${
      segs.map(s => `<span class="card-spectrum-seg" style="width:${((s.n / rawEntries.length) * 100).toFixed(1)}%;background:${s.col}"></span>`).join("")
    }</div>`;
  }

  const qf = card.quickFilter || "all";
  const entries = qf === "all" ? rawEntries : rawEntries.filter(it => {
    if (openChildrenByPath.has(it.path)) return true;
    if (qf === "folders") return it.isDir;
    if (qf === "media") return !it.isDir && (it.kind === "video" || it.kind === "image");
    if (qf === "audio") return !it.isDir && it.kind === "audio";
    if (qf === "docs") return !it.isDir && ["pdf", "doc", "sheet", "code"].includes(it.kind);
    return true;
  });
  const activeGroupBy = (card.groupBy && card.groupBy !== "none") ? card.groupBy : AppState.defaultGroupBy;
  const groups = groupEntries(entries, activeGroupBy);
  const sortArrow = card.sortAsc ? "▴" : "▾";
  const isCloudCard = card.path.includes("/CloudStorage/") || card.path.includes("/Mobile Documents/");

  const renderSingleRow = (e) => {
    const childCol = openChildrenByPath.get(e.path);
    const isExp = childCol !== undefined;
    const isSel = AppState.selectedPaths.has(e.path);
    const branchStyle = isExp
      ? `style="--branch-bg:${hexToRgba(childCol, 0.24)};--branch-accent:${childCol}"`
      : "";
    const tagsHTML = (e.tags || []).slice(0, 3).map(t => {
      const col = TAG_COLORS[t] || "#94a3b8";
      return `<span class="entry-tag-dot" style="background:${col}" title="${escapeHTML(t)}"></span>`;
    }).join("");
    let cloudBadge = "";
    if (e.cloudState === "cloud_uploading") {
      cloudBadge = `<span class="cloud-ind syncing-pulse" title="Syncing to Cloud…">${CanopyIcons.cloudUp}</span>`;
    } else if (e.cloudState === "cloud_downloading") {
      cloudBadge = `<span class="cloud-ind syncing-pulse" title="Downloading from Cloud…">${CanopyIcons.cloudStub}</span>`;
    } else if (e.cloudState === "cloud_stub") {
      cloudBadge = `<span class="cloud-ind" title="Cloud-only (0 B local)">${CanopyIcons.cloudStub}</span>`;
    }

    const gitCode = (card.gitStatus && card.gitStatus.badges && card.gitStatus.badges[e.path]) || "";
    const gitBadgeHTML = gitCode
      ? `<span class="git-entry-badge git-${gitCode.toLowerCase()}" title="Git: ${gitCode === "M" ? "Modified" : gitCode === "A" ? "Added" : gitCode === "D" ? "Deleted" : "Untracked"}">${escapeHTML(gitCode)}</span>`
      : "";
    const isArcFile = !e.isDir && window.isBrowsableArchivePath(e.path);
    const arcHintHTML = isArcFile
      ? `<span class="arc-open-pill" title="Double-click to browse inside archive like a folder">ARCHIVE</span>`
      : "";

    let extraColsHTML = "";
    if (cols.modified) extraColsHTML += `<span class="entry-col-val col-meta">${formatShortDate(e.mtime)}</span>`;
    if (cols.created) extraColsHTML += `<span class="entry-col-val col-meta">${formatShortDate(e.ctime)}</span>`;
    if (cols.kind) extraColsHTML += `<span class="entry-col-val col-kind">${escapeHTML(e.isDir ? "Folder" : (e.ext ? e.ext.toUpperCase() : e.kind))}</span>`;
    if (cols.size !== false) extraColsHTML += `<span class="entry-col-val col-size">${formatBytes(e.size, e.isDir, e.calcSize)}</span>`;

    return `
      <div class="entry-row${isExp ? " expanded-branch" : ""}${isSel ? " selected" : ""}"
           ${branchStyle}
           data-entry-path="${escapeHTML(e.path)}"
           data-is-dir="${e.isDir ? "1" : "0"}"
           data-is-pkg="${e.isPackage ? "1" : "0"}"
           data-is-arc="${isArcFile ? "1" : "0"}">
        <span class="entry-icon">${iconForEntry(e, isExp ? childCol : accent)}</span>
        <span class="entry-name" title="${escapeHTML(e.name)}">${escapeHTML(e.name)}</span>
        ${arcHintHTML}
        ${gitBadgeHTML}
        ${tagsHTML ? `<span class="entry-tags">${tagsHTML}</span>` : ""}
        ${cloudBadge}
        ${extraColsHTML}
      </div>`;
  };

  let rowsHTML = "";
  const rowCap = card._renderLimit || 240;
  let truncatedCount = 0;

  if (card.error) {
    rowsHTML = `<div class="card-empty">${escapeHTML(card.error)}</div>`;
  } else if (card.isLoading && entries.length === 0) {
    rowsHTML = `<div class="card-empty">Loading folder…</div>`;
  } else if (entries.length === 0) {
    rowsHTML = `<div class="card-empty">${card.isOffline ? "Offline folder has no cached items" : "Empty folder"}</div>`;
  } else if (AppState.viewMode === "grid") {
    const gridCap = card._renderLimit || 140;
    const shown = entries.length > gridCap ? entries.slice(0, gridCap) : entries;
    truncatedCount = Math.max(0, entries.length - shown.length);
    rowsHTML = shown.map(e => {
      const isExp = openChildrenByPath.has(e.path);
      const isSel = AppState.selectedPaths.has(e.path);
      const canThumb = !e.isDir && e.cloudState !== "cloud_stub" && ["image", "video", "pdf", "doc"].includes(e.kind);
      const thumbBust = window.__thumbManualBustSeq ? `&r=${window.__thumbManualBustSeq}` : "";
      const thumbVer = `${Math.floor(e.mtime || 0)}_${e.size || 0}${thumbBust}`;
      const thumbHTML = canThumb
        ? `<img class="grid-thumb" loading="lazy" decoding="async" src="${window.canopyThumbUrl("icon", `path=${encodeURIComponent(e.path)}&size=144&v=${thumbVer}`)}" alt="" />`
        : `<div class="grid-thumb">${iconForEntry(e, accent)}</div>`;
      return `
        <div class="grid-tile${isExp ? " expanded-branch" : ""}${isSel ? " selected" : ""}"
             data-entry-path="${escapeHTML(e.path)}"
             data-is-dir="${e.isDir ? "1" : "0"}"
             data-is-pkg="${e.isPackage ? "1" : "0"}">
          ${thumbHTML}
          <div class="grid-name" title="${escapeHTML(e.name)}">${escapeHTML(e.name)}</div>
        </div>`;
    }).join("");
    if (truncatedCount > 0) {
      rowsHTML += `<button type="button" class="load-more-rows-btn" style="grid-column:1/-1">Show ${truncatedCount} more items…</button>`;
    }
  } else {
    let emitted = 0;
    const chunks = [];
    for (const g of groups) {
      const visibleInGroup = [];
      for (const item of g.items) {
        if (emitted < rowCap || openChildrenByPath.has(item.path)) {
          visibleInGroup.push(item);
          emitted++;
        } else {
          truncatedCount++;
        }
      }
      if (visibleInGroup.length > 0) {
        const hdr = g.title
          ? `<div class="group-section-hdr"><span>${escapeHTML(g.title)}</span><span>${g.items.length}</span></div>`
          : "";
        chunks.push(hdr + visibleInGroup.map(renderSingleRow).join(""));
      }
    }
    rowsHTML = chunks.join("");
    if (truncatedCount > 0) {
      rowsHTML += `<button type="button" class="load-more-rows-btn">Show ${truncatedCount} more items (${entries.length} total)…</button>`;
    }
  }

  const totalBytesKnown = entries.reduce((acc, e) => acc + (!e.isDir && e.size > 0 ? e.size : (e.isDir && e.calcSize > 0 ? e.calcSize : 0)), 0);
  const subParts = [`${entries.length} item${entries.length === 1 ? "" : "s"}`];
  if (totalBytesKnown > 0) subParts.push(formatBytes(totalBytesKnown, false));
  if (activeGroupBy && activeGroupBy !== "none") subParts.push(`Grouped by ${activeGroupBy === "mtime" ? "Modified" : activeGroupBy === "ctime" ? "Created" : activeGroupBy}`);

  let gitPillHTML = "";
  if (card.gitStatus && card.gitStatus.isRepo) {
    const gs = card.gitStatus;
    const dirtyTotal = (gs.modifiedCount || 0) + (gs.stagedCount || 0) + (gs.untrackedCount || 0);
    const syncArrows = `${gs.ahead > 0 ? ` ↑${gs.ahead}` : ""}${gs.behind > 0 ? ` ↓${gs.behind}` : ""}`;
    const tip = `Git Branch: ${gs.branch}${syncArrows} · ${gs.modifiedCount || 0} modified, ${gs.stagedCount || 0} staged, ${gs.untrackedCount || 0} untracked (Click to run Git / Quick Command)`;
    gitPillHTML = `<span class="card-git-pill${dirtyTotal > 0 ? " is-dirty" : ""}" title="${escapeHTML(tip)}">⎇ ${escapeHTML(gs.branch)}${escapeHTML(syncArrows)}${dirtyTotal > 0 ? ` · ${dirtyTotal}` : ""}</span>`;
  }
  const archivePillHTML = card.isArchiveView
    ? `<span class="card-archive-pill" title="Virtual Archive View — Space to Quick Look, Drag out to extract single files">📦 ARCHIVE</span>`
    : "";

  const prevList = el.querySelector(".card-list");
  const prevScroll = prevList ? prevList.scrollTop : (card.scrollTop || 0);

  el.innerHTML = `
    <div class="card-header" title="${escapeHTML(card.path)}">
      <div class="card-title-stack">
        <div class="card-title-row">
          <span class="card-folder-icon" style="color:${accent}">${card.isArchiveView ? CanopyIcons.archive : CanopyIcons.folderFill}</span>
          <span class="card-title">${escapeHTML(card.name)}</span>
          ${isCloudCard ? `<span class="cloud-ind" title="Cloud Synced Folder">${CanopyIcons.cloudStub}</span>` : ""}
        </div>
        <div class="card-subtitle" style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:2px">${archivePillHTML}${gitPillHTML}<span>${escapeHTML(subParts.join(" · "))}</span></div>
      </div>
      <div class="card-hdr-actions">
        <button class="card-hdr-btn card-refresh-btn${(card._spinUntil && Date.now() < card._spinUntil) ? " is-spinning" : ""}" title="Refresh Folder (⌘R)">${CanopyIcons.refresh}</button>
        <button class="card-hdr-btn card-pin-toggle${(card.pinned || lockedByGroup) ? " sorted is-locked-pin" : ""}" title="${lockedByGroup ? `Locked in spot by group “${escapeHTML(cardGrp.title || "Group")}” (Click 🔒 on group header to unlock)` : (card.pinned ? "Pinned in Spot — Click to Unlock Movement (⇧⌘L)" : "Pin Folder in Spot on Canvas (⇧⌘L)")}">${lockedByGroup ? CanopyIcons.lockClosed : CanopyIcons.pinSpot}</button>
        ${(!card.isVirtual && !card.isOffline && !card.isArchiveView) ? `<button class="card-hdr-btn card-cmd-toggle${card.showCmdBar ? " sorted" : ""}" title="Path Jump or Run Command Here (code ., git status, zsh · ⌘G)">&gt;_</button>` : ""}
        <button class="card-hdr-btn card-filter-toggle${(card.showFilterBar || qf !== "all") ? " sorted" : ""}" title="Toggle Quick Media Filters">${CanopyIcons.filter}</button>
        <button class="card-hdr-btn card-group-btn" title="Sort, Columns & Group By">${CanopyIcons.group}</button>
        <button class="card-close-btn" title="Close Card (Shift-Click closes branch)">×</button>
      </div>
    </div>
    ${spectrumHTML}
    ${card.showCmdBar ? `
      <div class="card-cmd-bar">
        <span class="card-cmd-prompt">&gt;_</span>
        <input type="text" class="card-cmd-input" placeholder="Path, code ., git status, or shell command…" value="${escapeHTML(card._lastCmd || "")}" spellcheck="false" autocomplete="off" />
        <button type="button" class="secondary-btn sm card-cmd-run">Run</button>
      </div>
    ` : ""}
    ${(card.showFilterBar || qf !== "all") ? `
      <div class="card-filter-bar">
        <button type="button" class="card-filter-chip${qf === "all" ? " active" : ""}" data-qf="all">All (${rawEntries.length})</button>
        ${comp.folder > 0 ? `<button type="button" class="card-filter-chip${qf === "folders" ? " active" : ""}" data-qf="folders">Folders (${comp.folder})</button>` : ""}
        ${(comp.video + comp.image) > 0 ? `<button type="button" class="card-filter-chip${qf === "media" ? " active" : ""}" data-qf="media">Media (${comp.video + comp.image})</button>` : ""}
        ${comp.audio > 0 ? `<button type="button" class="card-filter-chip${qf === "audio" ? " active" : ""}" data-qf="audio">Audio (${comp.audio})</button>` : ""}
        ${(comp.doc + comp.code) > 0 ? `<button type="button" class="card-filter-chip${qf === "docs" ? " active" : ""}" data-qf="docs">Docs (${comp.doc + comp.code})</button>` : ""}
      </div>
    ` : ""}
    ${card.isOffline ? `<div class="offline-banner"><span>Offline Snapshot (${escapeHTML(card.volumeName)})</span><span>Plug in drive to open</span></div>` : ""}
    <div class="card-col-bar">
      <span class="card-col-btn col-name${card.sortBy === "name" ? " sorted" : ""}" data-sort="name">Name ${card.sortBy === "name" ? sortArrow : ""}</span>
      ${cols.modified ? `<span class="card-col-btn col-meta${card.sortBy === "mtime" ? " sorted" : ""}" data-sort="mtime">Modified ${card.sortBy === "mtime" ? sortArrow : ""}</span>` : ""}
      ${cols.created ? `<span class="card-col-btn col-meta${card.sortBy === "ctime" ? " sorted" : ""}" data-sort="ctime">Created ${card.sortBy === "ctime" ? sortArrow : ""}</span>` : ""}
      ${cols.kind ? `<span class="card-col-btn col-kind${card.sortBy === "kind" ? " sorted" : ""}" data-sort="kind">Kind ${card.sortBy === "kind" ? sortArrow : ""}</span>` : ""}
      ${cols.size !== false ? `<span class="card-col-btn col-size${card.sortBy === "size" ? " sorted" : ""}" data-sort="size">Size ${card.sortBy === "size" ? sortArrow : ""}</span>` : ""}
    </div>
    <div class="card-list${AppState.viewMode === "grid" ? " grid-mode" : ""}">${rowsHTML}</div>
    <div class="card-resizer" title="Drag to resize card"></div>
  `;

  const refreshCardBtn = el.querySelector(".card-refresh-btn");
  if (refreshCardBtn) {
    refreshCardBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      window.refreshSingleCard(card, { manual: true });
    });
  }

  const pinToggleBtn = el.querySelector(".card-pin-toggle");
  if (pinToggleBtn) {
    pinToggleBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (lockedByGroup && cardGrp) {
        window.pulseLockedElement && window.pulseLockedElement(groupDOMMap.get(cardGrp.id) || el);
        toast(`Locked by group “${cardGrp.title}” — click 🔒 on the group header to unlock`);
        return;
      }
      window.toggleCardPinInSpot(card.id);
    });
  }

  const cmdToggleBtn = el.querySelector(".card-cmd-toggle");
  const gitPillBtn = el.querySelector(".card-git-pill");
  const toggleCmdBar = (prefill = "") => {
    card.showCmdBar = !card.showCmdBar;
    if (prefill && card.showCmdBar) card._lastCmd = prefill;
    renderCardDOM(card);
    if (card.showCmdBar) {
      const inp = cardDOMMap.get(card.id)?.querySelector(".card-cmd-input");
      if (inp) { inp.focus(); inp.select(); }
    }
  };
  if (cmdToggleBtn) {
    cmdToggleBtn.addEventListener("click", (ev) => { ev.stopPropagation(); toggleCmdBar(); });
  }
  if (gitPillBtn) {
    gitPillBtn.addEventListener("click", (ev) => { ev.stopPropagation(); toggleCmdBar("git status -sb"); });
  }
  const cmdInput = el.querySelector(".card-cmd-input");
  const cmdRunBtn = el.querySelector(".card-cmd-run");
  if (cmdInput) {
    cmdInput.addEventListener("mousedown", (ev) => ev.stopPropagation());
    cmdInput.addEventListener("keydown", async (ev) => {
      ev.stopPropagation();
      if (ev.key === "Escape") {
        card.showCmdBar = false;
        renderCardDOM(card);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        card._lastCmd = cmdInput.value;
        if (typeof window.executeFolderQuickCommand === "function") {
          await window.executeFolderQuickCommand(card, cmdInput.value);
        }
      }
    });
  }
  if (cmdRunBtn && cmdInput) {
    cmdRunBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      card._lastCmd = cmdInput.value;
      if (typeof window.executeFolderQuickCommand === "function") {
        await window.executeFolderQuickCommand(card, cmdInput.value);
      }
    });
  }

  const filterToggleBtn = el.querySelector(".card-filter-toggle");
  if (filterToggleBtn) {
    filterToggleBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      card.showFilterBar = !card.showFilterBar;
      if (!card.showFilterBar) card.quickFilter = "all";
      renderCardDOM(card);
    });
  }
  el.querySelectorAll("[data-qf]").forEach(chip => {
    chip.addEventListener("click", (ev) => {
      ev.stopPropagation();
      card.quickFilter = chip.dataset.qf;
      card.showFilterBar = true;
      renderCardDOM(card);
    });
  });

  const newList = el.querySelector(".card-list");
  if (newList) {
    newList.scrollTop = prevScroll;
    const moreBtn = newList.querySelector(".load-more-rows-btn");
    if (moreBtn) {
      moreBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        card._renderLimit = (card._renderLimit || 240) + 400;
        renderCardDOM(card);
      });
    }
    newList.addEventListener("scroll", () => {
      card.scrollTop = newList.scrollTop;
      if (truncatedCount > 0 && newList.scrollTop + newList.clientHeight >= newList.scrollHeight - 64) {
        card._renderLimit = (card._renderLimit || 240) + 300;
        renderCardDOM(card);
        return;
      }
      scheduleWiresRedraw();
    }, { passive: true });
  }

  if (cardGrp && !cardGrp.collapsed && window.updateGroupContourLive) {
    window.updateGroupContourLive(cardGrp);
  }
  scheduleWiresRedraw();
};

function attachCardInteractions(el, card) {
  el.addEventListener("mouseenter", () => {
    AppState.hoveredCardId = card.id;
  });
  el.addEventListener("mouseleave", () => {
    if (AppState.hoveredCardId === card.id) AppState.hoveredCardId = null;
  });

  el.addEventListener("mousedown", (e) => {
    window.deactivateAllNotes();
    setActiveCard(card.id);

    const hdr = e.target.closest(".card-header");
    if (hdr && !e.target.closest("button") && e.button === 0) {
      e.stopPropagation();
      // ⌘+Click (or Ctrl+Click on Windows) on card header toggles multi-folder selection for instant grouping / alignment!
      if (window.IS_WINDOWS ? (e.ctrlKey || e.metaKey) : e.metaKey) {
        if (AppState.selectedCardIds.size === 0 && AppState.activeCardId && AppState.activeCardId !== card.id) {
          AppState.selectedCardIds.add(AppState.activeCardId);
        }
        if (AppState.selectedCardIds.has(card.id)) AppState.selectedCardIds.delete(card.id);
        else AppState.selectedCardIds.add(card.id);
        window.syncMultiCardSelectionUI();
        return;
      }
      if (!AppState.selectedCardIds.has(card.id) && AppState.selectedCardIds.size > 0) {
        window.clearMultiCardSelection();
      }
      if (AppState.canvasLocked) return;
      if (window.isCardLockedInSpot(card)) {
        const g = window.getGroupForCard(card);
        window.pulseLockedElement(g ? (groupDOMMap.get(g.id) || el) : el);
        toast(g && g.locked
          ? `Group “${g.title}” is locked in spot — click 🔒 on group header to move`
          : `“${card.name}” is pinned in spot — click 📌 or press ⇧⌘L to unlock`);
        return;
      }

      const startX = e.clientX;
      const startY = e.clientY;
      let moveSet;
      if (AppState.selectedCardIds.has(card.id) && AppState.selectedCardIds.size > 1) {
        moveSet = AppState.cards.filter(c => AppState.selectedCardIds.has(c.id) && !window.isCardLockedInSpot(c));
      } else if (e.shiftKey) {
        moveSet = collectSubtreeCards(card.id).filter(c => !window.isCardLockedInSpot(c));
      } else {
        moveSet = [card];
      }
      if (moveSet.length === 0) return;

      const movingIdSet = new Set(moveSet.map(c => c.id));
      const dragUndoBefore = window.captureCanvasSnapshot();
      const origPositions = moveSet.map(c => ({ c, x: c.x, y: c.y, prevGroupId: c.groupId || null }));
      const leadOrig = origPositions.find(p => p.c.id === card.id) || origPositions[0];
      let hoveredDropGroup = null;
      let didDrag = false;
      let lastAltKey = e.altKey;

      const onMove = (ev) => {
        lastAltKey = ev.altKey;
        const rawDx = (ev.clientX - startX) / AppState.zoom;
        const rawDy = (ev.clientY - startY) / AppState.zoom;
        if (!didDrag && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 3) didDrag = true;

        const snapped = window.computeMagneticSnap(
          leadOrig.x + rawDx,
          leadOrig.y + rawDy,
          leadOrig.c.w,
          leadOrig.c.h,
          movingIdSet,
          null,
          ev.altKey
        );
        const effDx = snapped.x - leadOrig.x;
        const effDy = snapped.y - leadOrig.y;

        for (const item of origPositions) {
          item.c.x = snapPx(item.x + effDx);
          item.c.y = snapPx(item.y + effDy);
          const dom = cardDOMMap.get(item.c.id);
          if (dom) {
            dom.style.left = `${item.c.x}px`;
            dom.style.top = `${item.c.y}px`;
          }
        }

        // Reshape any unlocked groups containing the dragged card(s) LIVE at 120fps as the user customizes layout!
        const liveGroups = new Set();
        for (const item of origPositions) {
          if (item.c.groupId) liveGroups.add(item.c.groupId);
        }
        liveGroups.forEach(gid => {
          const grp = (AppState.groups || []).find(g => g.id === gid);
          if (grp && !grp.locked && !grp.collapsed && !ev.altKey) {
            window.updateGroupContourLive(grp);
          }
        });

        const candidateGrp = !ev.altKey ? window.findUnlockedGroupForRect(leadOrig.c, leadOrig.c.groupId || null) : null;
        if (candidateGrp !== hoveredDropGroup) {
          if (hoveredDropGroup) groupDOMMap.get(hoveredDropGroup.id)?.classList.remove("is-drop-target");
          hoveredDropGroup = candidateGrp;
          if (hoveredDropGroup) groupDOMMap.get(hoveredDropGroup.id)?.classList.add("is-drop-target");
        }
        scheduleWiresRedraw();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.clearSnapGuides();
        if (hoveredDropGroup) groupDOMMap.get(hoveredDropGroup.id)?.classList.remove("is-drop-target");

        if (didDrag) {
          const touchedGroupIds = new Set();
          for (const item of origPositions) {
            const c = item.c;
            const oldGid = c.groupId || null;
            if (oldGid) touchedGroupIds.add(oldGid);
            if (lastAltKey) {
              // Option-dragging a card explicitly detaches it from its group
              if (oldGid) {
                const oldG = (AppState.groups || []).find(g => g.id === oldGid);
                if (oldG && !oldG.locked) {
                  c.groupId = null;
                  toast(`Removed “${c.name}” from “${oldG.title}”`);
                }
              }
            } else {
              // Check if dropped onto a DIFFERENT unlocked group; otherwise keep existing membership & adapt group contour!
              const hitOtherGrp = window.findUnlockedGroupForRect(c, oldGid);
              if (hitOtherGrp) {
                c.groupId = hitOtherGrp.id;
                touchedGroupIds.add(hitOtherGrp.id);
              }
            }
          }
          touchedGroupIds.forEach(gid => {
            const grp = (AppState.groups || []).find(g => g.id === gid);
            if (grp) {
              if (!grp.locked && !grp.collapsed) window.fitGroupToMembers(grp);
              window.renderGroupDOM(grp);
            }
          });
          window.renderGroupJumpStrip();
          window.commitCanvasUndoSnapshot(
            moveSet.length > 1 ? `Move ${moveSet.length} Folders` : `Move “${card.name}”`,
            dragUndoBefore
          );
        }
        scheduleSaveState();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      return;
    }

    if (e.target.closest(".card-resizer") && e.button === 0) {
      e.stopPropagation();
      e.preventDefault();
      if (AppState.canvasLocked || window.isCardLockedInSpot(card)) {
        window.pulseLockedElement(el);
        toast("Folder is locked in spot — unlock before resizing");
        return;
      }
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = el.offsetWidth;
      const origH = card.h;
      const resizeUndoBefore = window.captureCanvasSnapshot();
      const memberGrp = window.getGroupForCard(card);
      const onMove = (ev) => {
        card.w = snapPx(Math.max(228, origW + (ev.clientX - startX) / AppState.zoom));
        card.h = snapPx(Math.max(136, origH + (ev.clientY - startY) / AppState.zoom));
        el.style.width = `${card.w}px`;
        el.style.height = `${card.h}px`;
        if (memberGrp && !memberGrp.locked && !memberGrp.collapsed) {
          window.updateGroupContourLive(memberGrp);
        }
        scheduleWiresRedraw();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        const grp = window.getGroupForCard(card);
        if (grp && !grp.locked && !grp.collapsed) {
          window.fitGroupToMembers(grp);
          window.renderGroupDOM(grp);
        }
        window.commitCanvasUndoSnapshot(`Resize “${card.name}”`, resizeUndoBefore);
        scheduleSaveState();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      return;
    }

    // Commit any active inline rename if clicking outside the rename text box
    if (!e.target.closest(".inline-rename-input") && typeof window.__activeInlineRenameCommit === "function") {
      window.__activeInlineRenameCommit(true);
    }

    const rowEl = e.target.closest("[data-entry-path]");
    if (rowEl && e.button === 0 && !e.target.closest(".inline-rename-input, input, textarea, select, button")) {
      e.preventDefault();
      window.beginPotentialEntryDrag(e, card, rowEl);
    }
  });
  el.addEventListener("dragstart", (e) => {
    if (e.target.closest("[data-entry-path]")) e.preventDefault();
  });

  el.addEventListener("click", (e) => {
    if (e.target.closest(".inline-rename-input, input, textarea, select")) return;
    if (e.target.closest(".card-close-btn")) {
      e.stopPropagation();
      if (e.shiftKey || !card.parentId) window.closeCardBranch(card.id);
      else window.closeSingleCard(card.id);
      return;
    }

    if (e.target.closest(".card-group-btn")) {
      e.stopPropagation();
      window.showCardViewOptionsMenu(e.clientX, e.clientY, card);
      return;
    }

    const sortBtn = e.target.closest(".card-col-btn");
    if (sortBtn) {
      const sortBefore = window.captureCanvasSnapshot();
      const col = sortBtn.dataset.sort;
      if (card.sortBy === col) card.sortAsc = !card.sortAsc;
      else { card.sortBy = col; card.sortAsc = (col === "name" || col === "kind"); }
      card.entries = sortEntries(card.entries || [], card.sortBy, card.sortAsc);
      renderCardDOM(card);
      window.commitCanvasUndoSnapshot(`Sort “${card.name}” by ${col}`, sortBefore);
      scheduleSaveState();
      return;
    }

    const rowEl = e.target.closest("[data-entry-path]");
    if (rowEl && !window.__suppressClickAfterDrag) {
      const path = rowEl.dataset.entryPath;
      const isDir = rowEl.dataset.isDir === "1";
      window.handleEntryClick(e, card, path, isDir);
    }
  });

  el.addEventListener("dblclick", (e) => {
    if (e.target.closest(".inline-rename-input, input, textarea, select")) return;
    const rowEl = e.target.closest("[data-entry-path]");
    if (rowEl) {
      const path = rowEl.dataset.entryPath;
      const isDir = rowEl.dataset.isDir === "1";
      const isArc = rowEl.dataset.isArc === "1" || window.isBrowsableArchivePath(path);
      if (isDir || isArc) window.openChildFolderCard(card, path);
      else if (card.isOffline) toast(`Offline file — plug in '${card.volumeName}' to open`, true);
      else CanopyBridge.call("open", { paths: [path] });
      return;
    }
    if (e.target.closest(".card-header")) {
      window.centerOnCard(card.id);
    }
  });

  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveCard(card.id);
    const rowEl = e.target.closest("[data-entry-path]");
    if (rowEl) {
      const p = rowEl.dataset.entryPath;
      if (!AppState.selectedPaths.has(p)) {
        AppState.selectedPaths.clear();
        AppState.selectedPaths.add(p);
        refreshSelectionHighlights();
      }
      window.showEntryContextMenu(e.clientX, e.clientY, card, p);
    } else {
      window.showCardContextMenu(e.clientX, e.clientY, card);
    }
  });
}

function collectSubtreeCards(rootId) {
  const result = [];
  const queue = [rootId];
  const seen = new Set();
  while (queue.length > 0) {
    const curId = queue.shift();
    if (seen.has(curId)) continue;
    seen.add(curId);
    const c = AppState.cards.find(x => x.id === curId);
    if (c) {
      result.push(c);
      AppState.cards.filter(x => x.parentId === curId).forEach(ch => queue.push(ch.id));
    }
  }
  return result;
}

/* ==================== SPAWNING, ANIMATED CLOSING & AUTO-ARRANGING ==================== */
function findNonOverlappingSlot(prefX, prefY, w, h) {
  let x = snapPx(prefX);
  let y = snapPx(prefY);
  const visibleGroups = (AppState.groups || []).filter(g => true);
  const groupBoxes = [];
  for (const g of visibleGroups) {
    if (g.collapsed || !Array.isArray(g._hitRects) || g._hitRects.length === 0) {
      groupBoxes.push({ x: g.x, y: g.y, w: g.collapsed ? 334 : (g.w || 560), h: g.collapsed ? 48 : (g.h || 380) });
    } else {
      for (const r of g._hitRects) {
        groupBoxes.push({ x: r.x1, y: r.y1, w: Math.max(10, r.x2 - r.x1), h: Math.max(10, r.y2 - r.y1) });
      }
    }
  }
  const visibleCards = AppState.cards
    .filter(c => !(window.isCardHiddenByCollapsedGroup && window.isCardHiddenByCollapsedGroup(c)))
    .map(c => ({ x: c.x, y: c.y, w: window.getRenderedCardWidth ? window.getRenderedCardWidth(c) : c.w, h: c.h || 336 }));
  const visibleNotes = (AppState.notes || [])
    .filter(n => !(window.isNoteHiddenByCollapsedGroup && window.isNoteHiddenByCollapsedGroup(n)));
  const boxes = [...visibleCards, ...visibleNotes, ...groupBoxes];
  for (let attempt = 0; attempt < 36; attempt++) {
    const hit = boxes.find(c =>
      x < c.x + c.w + 22 &&
      x + w + 22 > c.x &&
      y < c.y + c.h + 22 &&
      y + h + 22 > c.y
    );
    if (!hit) return { x, y };
    if (attempt % 4 === 3) {
      x = snapPx(hit.x + hit.w + 30);
      y = snapPx(prefY);
    } else {
      y = snapPx(hit.y + hit.h + 26);
    }
  }
  return { x, y };
}

window.openOrFocusRootCard = async function(path, label, preferredColor) {
  if (AppState.activePage === "studio" && window.switchToCanvasPage) {
    window.switchToCanvasPage();
  }
  const existing = AppState.cards.find(c => c.path === path);
  if (existing) {
    setActiveCard(existing.id);
    centerOnCard(existing.id);
    return existing;
  }
  const openUndoBefore = window.captureCanvasSnapshot();
  const baseWorldX = Math.max(24, Math.round((-AppState.panX + 60) / AppState.zoom));
  const baseWorldY = Math.max(24, Math.round((-AppState.panY + 46) / AppState.zoom));
  const slot = findNonOverlappingSlot(baseWorldX, baseWorldY, 286, 340);

  const card = {
    id: uid("card"),
    path,
    name: label || path.split("/").pop() || path,
    parentId: null,
    rootColor: nextRootColor(preferredColor),
    x: slot.x,
    y: slot.y,
    w: 286,
    h: 340,
    sortBy: "name",
    sortAsc: true,
    groupBy: "none",
    isLoading: true,
    _justSpawned: true,
    entries: []
  };
  AppState.cards.push(card);
  pushHistory(card.path, card.name);
  renderCardDOM(card);
  setActiveCard(card.id);
  renderSidebar();
  window.commitCanvasUndoSnapshot(`Open “${card.name}”`, openUndoBefore);
  await loadCardDirectory(card, workspaceSwitchGen);
  scheduleSaveState();
  return card;
};

window.openChildFolderCard = async function(parentCard, childPath) {
  const existing = AppState.cards.find(c => c.path === childPath);
  if (existing) {
    setActiveCard(existing.id);
    ensureCardVisible(existing);
    return existing;
  }
  const childUndoBefore = window.captureCanvasSnapshot();

  let prefX = parentCard.x + parentCard.w + 62;
  let prefY = parentCard.y;
  const parentGrp = window.getGroupForCard ? window.getGroupForCard(parentCard) : null;
  if (AppState.layoutMode === "down") {
    prefX = parentCard.x;
    prefY = (parentGrp && parentGrp.locked) ? (parentGrp.y + parentGrp.h + 38) : (parentCard.y + parentCard.h + 52);
  } else {
    if (parentGrp && parentGrp.locked) {
      prefX = Math.max(prefX, parentGrp.x + parentGrp.w + 42);
    }
    const parentEl = cardDOMMap.get(parentCard.id);
    const listEl = parentEl ? parentEl.querySelector(".card-list") : null;
    const rowEl = window.findEntryElement(listEl, childPath);
    if (listEl && rowEl) {
      const rowRelY = Math.max(0, Math.min(listEl.clientHeight - 26, rowEl.offsetTop - listEl.scrollTop));
      prefY = Math.max(16, parentCard.y + rowRelY);
    }
  }

  const slot = findNonOverlappingSlot(prefX, prefY, 288, 336);
  const child = {
    id: uid("card"),
    path: childPath,
    name: childPath.split("/").pop() || childPath,
    parentId: parentCard.id,
    rootColor: parentCard.rootColor || "#10b981",
    x: slot.x,
    y: slot.y,
    w: 288,
    h: 336,
    sortBy: "name",
    sortAsc: true,
    groupBy: "none",
    isLoading: true,
    _justSpawned: true,
    entries: []
  };
  AppState.cards.push(child);
  newlyConnectedChildIds.add(child.id);
  setTimeout(() => {
    newlyConnectedChildIds.delete(child.id);
    scheduleWiresRedraw();
  }, 540);

  pushHistory(child.path, child.name);
  renderCardDOM(parentCard);
  renderCardDOM(child);
  setActiveCard(child.id);
  if (AppState.autoChain) ensureCardVisible(child);
  window.commitCanvasUndoSnapshot(`Open “${child.name}”`, childUndoBefore);
  await loadCardDirectory(child, workspaceSwitchGen);
  scheduleSaveState();
  return child;
};

function animateRemoveCardElements(idsToRemove, onComplete) {
  const els = [];
  const touchedGroupIds = new Set();
  for (const id of idsToRemove) {
    AppState.selectedCardIds.delete(id);
    const cObj = AppState.cards.find(x => x.id === id);
    if (cObj && cObj.groupId) touchedGroupIds.add(cObj.groupId);
    const dom = cardDOMMap.get(id);
    if (dom) {
      dom.classList.add("closing");
      els.push(dom);
    }
    cardDOMMap.delete(id);
  }
  AppState.cards = AppState.cards.filter(c => !idsToRemove.has(c.id));
  touchedGroupIds.forEach(gid => {
    const g = (AppState.groups || []).find(x => x.id === gid);
    if (g && window.renderGroupDOM) window.renderGroupDOM(g);
  });
  window.syncMultiCardSelectionUI && window.syncMultiCardSelectionUI();
  window.renderGroupJumpStrip && window.renderGroupJumpStrip();
  scheduleWiresRedraw();
  setTimeout(() => {
    els.forEach(e => e.remove());
    if (onComplete) onComplete();
  }, 165);
}

window.closeSingleCard = function(cardId) {
  const card = AppState.cards.find(c => c.id === cardId);
  if (!card) return;
  const closeUndoBefore = window.captureCanvasSnapshot();
  AppState.cards.forEach(ch => {
    if (ch.parentId === cardId) ch.parentId = card.parentId || null;
  });
  const parentId = card.parentId;
  animateRemoveCardElements(new Set([cardId]), () => {
    if (parentId) {
      const p = AppState.cards.find(c => c.id === parentId);
      if (p) renderCardDOM(p);
    }
    if (AppState.activeCardId === cardId) {
      const next = AppState.cards.length ? AppState.cards[AppState.cards.length - 1].id : null;
      if (next) setActiveCard(next);
      else AppState.activeCardId = null;
    }
    renderSidebar();
    syncWatchedFolders();
    scheduleSaveState();
  });
  window.commitCanvasUndoSnapshot(`Close “${card.name}”`, closeUndoBefore);
};

window.closeCardBranch = function(rootId) {
  const subtree = collectSubtreeCards(rootId);
  const removeIds = new Set(subtree.map(c => c.id));
  const rootCard = AppState.cards.find(c => c.id === rootId);
  if (!rootCard) return;
  const branchUndoBefore = window.captureCanvasSnapshot();
  const parentId = rootCard ? rootCard.parentId : null;

  animateRemoveCardElements(removeIds, () => {
    if (parentId) {
      const p = AppState.cards.find(c => c.id === parentId);
      if (p) renderCardDOM(p);
    }
    if (removeIds.has(AppState.activeCardId)) {
      const next = AppState.cards.length ? AppState.cards[AppState.cards.length - 1].id : null;
      if (next) setActiveCard(next);
      else AppState.activeCardId = null;
    }
    renderSidebar();
    syncWatchedFolders();
    scheduleSaveState();
  });
  window.commitCanvasUndoSnapshot(
    subtree.length > 1 ? `Close “${rootCard.name}” Branch (${subtree.length})` : `Close “${rootCard.name}”`,
    branchUndoBefore
  );
};

function pushHistory(path, name) {
  if (!path || path.startsWith("__")) return;
  AppState.history = [{ path, name, ts: Date.now() }, ...AppState.history.filter(h => h.path !== path)].slice(0, 25);
}

/* ==================== 4 AUTO-LAYOUT ALGORITHMS (HONORS LOCKED GROUPS & PINNED CARDS!) ==================== */
window.applyAutoLayout = function(mode) {
  const layoutUndoBefore = window.captureCanvasSnapshot();
  AppState.layoutMode = mode;
  ["right", "down", "radial", "grid"].forEach(m => {
    document.getElementById(`btn-layout-${m}`).classList.toggle("active", m === mode);
  });
  if (AppState.cards.length === 0) return;

  const movableCards = AppState.cards.filter(c => !window.isCardLockedInSpot(c) && !window.isCardHiddenByCollapsedGroup(c));
  if (movableCards.length === 0) {
    toast("All folders on canvas are locked in spot");
    return;
  }

  // Place auto-arranged unlocked cards cleanly below any locked groups / pinned cards & top HUD rail
  const lockedObstacles = [
    ...(AppState.groups || []).filter(g => g.locked || g.collapsed),
    ...AppState.cards.filter(c => window.isCardLockedInSpot(c) && !window.isCardHiddenByCollapsedGroup(c))
  ];
  const hasAnyGroups = (AppState.groups || []).length > 0;
  let baseStartY = hasAnyGroups ? 76 : 44;
  for (const obs of lockedObstacles) {
    if (obs.x < 860) {
      baseStartY = Math.max(baseStartY, snapPx(obs.y + obs.h + (hasAnyGroups ? 72 : 44)));
    }
  }

  const cardW = (c) => (window.getRenderedCardWidth ? window.getRenderedCardWidth(c) : (c.w || 288));
  const cardH = (c) => (c.h || 340);

  const childrenMap = new Map();
  const byId = new Map(movableCards.map(c => [c.id, c]));
  const roots = [];
  for (const c of movableCards) {
    if (!c.parentId || !byId.has(c.parentId)) roots.push(c);
    else {
      if (!childrenMap.has(c.parentId)) childrenMap.set(c.parentId, []);
      childrenMap.get(c.parentId).push(c);
    }
  }

  if (mode === "right") {
    let cursorY = baseStartY;
    const gapX = 66;
    const gapY = hasAnyGroups ? 72 : 28;
    const depthWidths = new Map();
    const measureDepths = (node, depth) => {
      depthWidths.set(depth, Math.max(depthWidths.get(depth) || 288, cardW(node)));
      (childrenMap.get(node.id) || []).forEach(k => measureDepths(k, depth + 1));
    };
    roots.forEach(r => measureDepths(r, 0));
    const depthX = new Map([[0, 30]]);
    for (let d = 1; d <= depthWidths.size; d++) {
      depthX.set(d, (depthX.get(d - 1) || 30) + (depthWidths.get(d - 1) || 288) + gapX);
    }
    const layoutTreeRight = (node, depth, startY) => {
      node.x = snapPx(depthX.get(depth) || (30 + depth * (296 + gapX)));
      const kids = childrenMap.get(node.id) || [];
      if (kids.length === 0) {
        node.y = snapPx(startY);
        return startY + cardH(node) + gapY;
      }
      let childY = startY;
      for (const k of kids) childY = layoutTreeRight(k, depth + 1, childY);
      node.y = snapPx(Math.max(startY, (kids[0].y + kids[kids.length - 1].y) * 0.5));
      return Math.max(childY, node.y + cardH(node) + gapY);
    };
    for (const r of roots) cursorY = layoutTreeRight(r, 0, cursorY) + 22;
  } else if (mode === "down") {
    let cursorX = 30;
    const gapX = 44;
    const gapY = hasAnyGroups ? 82 : 60;
    const depthHeights = new Map();
    const measureDepths = (node, depth) => {
      depthHeights.set(depth, Math.max(depthHeights.get(depth) || 340, cardH(node)));
      (childrenMap.get(node.id) || []).forEach(k => measureDepths(k, depth + 1));
    };
    roots.forEach(r => measureDepths(r, 0));
    const depthY = new Map([[0, baseStartY]]);
    for (let d = 1; d <= depthHeights.size; d++) {
      depthY.set(d, (depthY.get(d - 1) || baseStartY) + (depthHeights.get(d - 1) || 340) + gapY);
    }
    const layoutTreeDown = (node, depth, startX) => {
      node.y = snapPx(depthY.get(depth) || (baseStartY + depth * (340 + gapY)));
      const kids = childrenMap.get(node.id) || [];
      if (kids.length === 0) {
        node.x = snapPx(startX);
        return startX + cardW(node) + gapX;
      }
      let childX = startX;
      for (const k of kids) childX = layoutTreeDown(k, depth + 1, childX);
      node.x = snapPx((kids[0].x + kids[kids.length - 1].x) * 0.5);
      return Math.max(childX, node.x + cardW(node) + gapX);
    };
    for (const r of roots) cursorX = layoutTreeDown(r, 0, cursorX) + 28;
  } else if (mode === "radial") {
    let centerX = 560, centerY = baseStartY + 430;
    roots.forEach((root, rIdx) => {
      const cx = centerX + rIdx * 1120;
      const cy = centerY;
      root.x = snapPx(cx - cardW(root) * 0.5);
      root.y = snapPx(cy - cardH(root) * 0.5);
      let ring = childrenMap.get(root.id) || [];
      let radius = 460;
      while (ring.length > 0) {
        ring.forEach((node, i) => {
          const angle = (2 * Math.PI * i) / ring.length - Math.PI * 0.5;
          node.x = snapPx(cx + Math.cos(angle) * radius - cardW(node) * 0.5);
          node.y = snapPx(cy + Math.sin(angle) * (radius * 0.88) - cardH(node) * 0.5);
        });
        const nextRing = [];
        ring.forEach(n => (childrenMap.get(n.id) || []).forEach(ch => nextRing.push(ch)));
        ring = nextRing;
        radius += 420;
      }
    });
  } else if (mode === "grid") {
    const cols = Math.max(2, Math.ceil(Math.sqrt(movableCards.length)));
    const rows = Math.ceil(movableCards.length / cols);
    const colWidths = new Array(cols).fill(288);
    const rowHeights = new Array(rows).fill(340);
    movableCards.forEach((c, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      colWidths[col] = Math.max(colWidths[col], cardW(c));
      rowHeights[row] = Math.max(rowHeights[row], cardH(c));
    });
    const gapX = hasAnyGroups ? 48 : 34;
    const gapY = hasAnyGroups ? 78 : 34;
    const colX = [30];
    for (let i = 1; i < cols; i++) colX[i] = colX[i - 1] + colWidths[i - 1] + gapX;
    const rowY = [baseStartY];
    for (let r = 1; r < rows; r++) rowY[r] = rowY[r - 1] + rowHeights[r - 1] + gapY;
    movableCards.forEach((c, idx) => {
      c.x = snapPx(colX[idx % cols]);
      c.y = snapPx(rowY[Math.floor(idx / cols)]);
    });
  }

  // Re-fit any unlocked uncollapsed groups whose member cards were repositioned
  (AppState.groups || []).forEach(g => {
    if (!g.locked && !g.collapsed) {
      window.fitGroupToMembers(g);
      window.renderGroupDOM(g);
    }
  });
  const modeNames = { right: "Tree Right Layout", down: "Tree Down Layout", radial: "Radial Layout", grid: "Align to Grid" };
  window.commitCanvasUndoSnapshot(modeNames[mode] || "Auto-Arrange Layout", layoutUndoBefore);

  for (const c of movableCards) {
    const el = cardDOMMap.get(c.id);
    if (el) {
      el.style.transition = "left 240ms cubic-bezier(0.22,1,0.36,1), top 240ms cubic-bezier(0.22,1,0.36,1)";
      el.style.left = `${c.x}px`;
      el.style.top = `${c.y}px`;
      setTimeout(() => { el.style.transition = ""; scheduleWiresRedraw(); }, 255);
    }
  }
  scheduleWiresRedraw();
  scheduleSaveState();
};

/* ==================== CAMERA, ZOOM & WORKSPACE SWITCH ==================== */
window.centerOnCard = function(cardId) {
  const c = AppState.cards.find(x => x.id === cardId);
  if (!c) return;
  const vp = document.getElementById("canvas-viewport");
  AppState.panX = snapPx(vp.clientWidth * 0.5 - (c.x + c.w * 0.5) * AppState.zoom);
  AppState.panY = snapPx(vp.clientHeight * 0.5 - (c.y + c.h * 0.5) * AppState.zoom);
  applyViewportTransform();
};

window.ensureCardVisible = function(card) {
  const vp = document.getElementById("canvas-viewport");
  const screenLeft = card.x * AppState.zoom + AppState.panX;
  const screenRight = (card.x + card.w) * AppState.zoom + AppState.panX;
  const screenTop = card.y * AppState.zoom + AppState.panY;
  const screenBottom = (card.y + card.h) * AppState.zoom + AppState.panY;
  const pad = 36;

  if (screenRight > vp.clientWidth - pad) AppState.panX -= (screenRight - (vp.clientWidth - pad));
  else if (screenLeft < pad) AppState.panX += (pad - screenLeft);
  if (screenBottom > vp.clientHeight - pad) AppState.panY -= (screenBottom - (vp.clientHeight - pad));
  else if (screenTop < pad) AppState.panY += (pad - screenTop);
  applyViewportTransform();
};

window.fitAllCards = function() {
  if (AppState.cards.length === 0 && (!AppState.notes || AppState.notes.length === 0) && (!AppState.groups || AppState.groups.length === 0)) {
    AppState.panX = 32;
    AppState.panY = 28;
    AppState.zoom = 1.0;
    applyViewportTransform();
    return;
  }
  const vp = document.getElementById("canvas-viewport");
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const g of (AppState.groups || [])) {
    minX = Math.min(minX, g.x);
    minY = Math.min(minY, g.y);
    maxX = Math.max(maxX, g.x + g.w);
    maxY = Math.max(maxY, g.y + g.h);
  }
  for (const c of AppState.cards) {
    if (window.isCardHiddenByCollapsedGroup && window.isCardHiddenByCollapsedGroup(c)) continue;
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + c.h);
  }
  for (const n of (AppState.notes || [])) {
    if (window.isNoteHiddenByCollapsedGroup && window.isNoteHiddenByCollapsedGroup(n)) continue;
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  const inspEl = document.getElementById("inspector-drawer");
  const shelfEl = document.getElementById("shelf-drawer");
  const topHudEl = document.getElementById("canvas-top-hud-rail");
  const dockEl = document.getElementById("spatial-dock");

  const leftSafe = (shelfEl && !shelfEl.classList.contains("hidden")) ? 378 : 34;
  const rightSafe = (inspEl && !inspEl.classList.contains("hidden")) ? 314 : 34;
  const topHudH = (topHudEl && topHudEl.offsetHeight > 4) ? (topHudEl.offsetHeight + 22) : 34;
  const bottomSafe = (dockEl && !dockEl.classList.contains("hidden")) ? 70 : 38;

  const availW = Math.max(180, vp.clientWidth - leftSafe - rightSafe);
  const availH = Math.max(180, vp.clientHeight - topHudH - bottomSafe);
  const spanW = Math.max(120, maxX - minX);
  const spanH = Math.max(120, maxY - minY);
  let z = Math.min(1.0, Math.max(0.28, Math.min(availW / spanW, availH / spanH)));
  if (z > 0.94 && spanW <= availW && spanH <= availH) z = 1.0;
  AppState.zoom = Math.round(z * 100) / 100;
  AppState.panX = snapPx(leftSafe + (availW - spanW * AppState.zoom) * 0.5 - minX * AppState.zoom);
  AppState.panY = snapPx(topHudH + (availH - spanH * AppState.zoom) * 0.5 - minY * AppState.zoom);
  applyViewportTransform();
};

window.zoomAroundPoint = function(newZoom, screenX, screenY) {
  let clamped = Math.min(2.2, Math.max(0.25, newZoom));
  if (Math.abs(clamped - 1.0) < 0.03) clamped = 1.0;
  const worldX = (screenX - AppState.panX) / AppState.zoom;
  const worldY = (screenY - AppState.panY) / AppState.zoom;
  AppState.zoom = clamped;
  AppState.panX = snapPx(screenX - worldX * clamped);
  AppState.panY = snapPx(screenY - worldY * clamped);
  applyViewportTransform();
};

const NOTE_SWATCHES = ["#fde047", "#fb7185", "#a78bfa", "#34d399", "#38bdf8", "#fb923c"];

window.renderNoteDOM = function(note) {
  if (!AppState.notes || !AppState.notes.some(x => x.id === note.id)) return;
  const layer = document.getElementById("cards-layer");
  let el = noteDOMMap.get(note.id);
  const isNew = !el || !el.isConnected;
  if (isNew) {
    el = document.createElement("div");
    el.dataset.noteId = note.id;
    layer.appendChild(el);
    noteDOMMap.set(note.id, el);
  }

  const isZone = note.style === "zone";
  const hiddenByGroup = window.isNoteHiddenByCollapsedGroup ? window.isNoteHiddenByCollapsedGroup(note) : false;
  el.className = "spatial-note-card" + (isZone ? " zone-mode" : "") + (hiddenByGroup ? " hidden-in-collapsed-group" : "");
  el.style.left = `${snapPx(note.x)}px`;
  el.style.top = `${snapPx(note.y)}px`;
  el.style.width = `${snapPx(note.w || 256)}px`;
  el.style.height = `${snapPx(note.h || (isZone ? 110 : 178))}px`;
  el.style.setProperty("--note-accent", note.color || "#fde047");

  if (!isNew && el.contains(document.activeElement)) {
    return;
  }

  const swHTML = NOTE_SWATCHES.map(c =>
    `<button type="button" class="note-sw" data-ncol="${c}" style="background:${c}" title="Note Accent"></button>`
  ).join("");

  el.innerHTML = `
    <div class="note-hdr">
      <button type="button" class="note-kind-pill" title="Click to toggle Sticky Note vs Zone Header">${isZone ? "ZONE FRAME" : "STICKY NOTE"}</button>
      <div class="note-swatches">${swHTML}</div>
      <span class="note-lock-badge">Click to edit</span>
      <button type="button" class="card-close-btn note-del-btn" title="Delete Note">×</button>
    </div>
    <input type="text" class="note-title-input" readonly tabindex="-1" value="${escapeHTML(note.title || "")}" placeholder="${isZone ? "ZONE TITLE (e.g. EP01 RUSHES)" : "Note title…"}" />
    <textarea class="note-body-area" readonly tabindex="-1" placeholder="${isZone ? "Optional zone caption or hand-off instructions…" : "Click to write production notes, shot checklists, or drive notes…"}">${escapeHTML(note.body || "")}</textarea>
    <div class="card-resizer" title="Drag to resize"></div>
  `;

  el.querySelector(".note-kind-pill").addEventListener("click", (e) => {
    e.stopPropagation();
    const noteBefore = window.captureCanvasSnapshot();
    note.style = note.style === "zone" ? "note" : "zone";
    if (note.style === "zone" && note.w < 340) { note.w = 380; note.h = 128; }
    window.renderNoteDOM(note);
    window.commitCanvasUndoSnapshot("Toggle Note Style", noteBefore);
    scheduleWiresRedraw();
    scheduleSaveState();
  });

  el.querySelectorAll("[data-ncol]").forEach(b => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const noteBefore = window.captureCanvasSnapshot();
      note.color = b.dataset.ncol;
      el.style.setProperty("--note-accent", note.color);
      window.commitCanvasUndoSnapshot("Change Note Color", noteBefore);
      scheduleWiresRedraw();
      scheduleSaveState();
    });
  });

  el.querySelector(".note-del-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    window.removeSpatialNote(note.id);
  });

  const titleInp = el.querySelector(".note-title-input");
  const bodyInp = el.querySelector(".note-body-area");
  const badgeEl = el.querySelector(".note-lock-badge");

  let noteEditBefore = null;
  const activateNoteForEditing = (targetInp) => {
    if (!el.classList.contains("note-active")) {
      noteEditBefore = window.captureCanvasSnapshot();
    }
    window.deactivateAllNotes(note.id);
    if (AppState.selectedPaths.size > 0) {
      AppState.selectedPaths.clear();
      window.refreshSelectionHighlights();
    }
    el.classList.add("note-active");
    if (badgeEl) badgeEl.textContent = "Editing";
    titleInp.readOnly = false;
    bodyInp.readOnly = false;
    titleInp.tabIndex = 0;
    bodyInp.tabIndex = 0;
    if (targetInp && document.activeElement !== targetInp) {
      targetInp.focus({ preventScroll: true });
    }
  };

  [titleInp, bodyInp].forEach(inp => {
    inp.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      if (!el.classList.contains("note-active")) {
        activateNoteForEditing(inp);
      }
    });
    inp.addEventListener("click", (e) => {
      e.stopPropagation();
      activateNoteForEditing(inp);
    });
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        window.deactivateAllNotes();
      }
    });
    inp.addEventListener("input", () => {
      if (inp.readOnly) return;
      note.title = titleInp.value;
      note.body = bodyInp.value;
      scheduleSaveState();
    });
    inp.addEventListener("blur", () => {
      setTimeout(() => {
        if (!el.contains(document.activeElement) && noteEditBefore) {
          window.commitCanvasUndoSnapshot("Edit Sticky Note", noteEditBefore);
          noteEditBefore = null;
        }
      }, 20);
    });
  });

  if (isNew) {
    el.addEventListener("mousedown", (e) => {
      const hdr = e.target.closest(".note-hdr");
      if (hdr && !e.target.closest("button") && e.button === 0) {
        e.stopPropagation();
        if (AppState.canvasLocked) return;
        if (window.isNoteLockedInSpot && window.isNoteLockedInSpot(note)) {
          window.pulseLockedElement(el);
          toast("Locked in spot by group — click 🔒 on group header to move");
          return;
        }
        const startX = e.clientX, startY = e.clientY;
        const origX = note.x, origY = note.y;
        const noteMoveBefore = window.captureCanvasSnapshot();
        const onMove = (ev) => {
          note.x = snapPx(origX + (ev.clientX - startX) / AppState.zoom);
          note.y = snapPx(origY + (ev.clientY - startY) / AppState.zoom);
          el.style.left = `${note.x}px`;
          el.style.top = `${note.y}px`;
          scheduleWiresRedraw();
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          const hitG = !e.altKey ? window.findUnlockedGroupForRect(note) : null;
          note.groupId = hitG ? hitG.id : null;
          window.commitCanvasUndoSnapshot("Move Sticky Note", noteMoveBefore);
          scheduleSaveState();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      } else if (e.target.closest(".card-resizer") && e.button === 0) {
        e.stopPropagation();
        e.preventDefault();
        if (AppState.canvasLocked || (window.isNoteLockedInSpot && window.isNoteLockedInSpot(note))) return;
        const startX = e.clientX, startY = e.clientY;
        const origW = el.offsetWidth, origH = el.offsetHeight;
        const noteResizeBefore = window.captureCanvasSnapshot();
        const onMove = (ev) => {
          note.w = snapPx(Math.max(190, origW + (ev.clientX - startX) / AppState.zoom));
          note.h = snapPx(Math.max(96, origH + (ev.clientY - startY) / AppState.zoom));
          el.style.width = `${note.w}px`;
          el.style.height = `${note.h}px`;
          scheduleWiresRedraw();
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          window.commitCanvasUndoSnapshot("Resize Sticky Note", noteResizeBefore);
          scheduleSaveState();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      }
    });
  }
};

window.addSpatialNote = function(opts = {}) {
  const noteAddBefore = window.captureCanvasSnapshot();
  const vp = document.getElementById("canvas-viewport");
  const centerX = (-AppState.panX + (vp.clientWidth || 900) * 0.42) / AppState.zoom;
  const centerY = (-AppState.panY + (vp.clientHeight || 600) * 0.24) / AppState.zoom;
  const isZone = opts.style === "zone";
  const w = opts.w || (isZone ? 380 : 252);
  const h = opts.h || (isZone ? 124 : 176);
  const slot = (opts.x !== undefined && opts.y !== undefined)
    ? { x: snapPx(opts.x), y: snapPx(opts.y) }
    : findNonOverlappingSlot(centerX, centerY, w, h);
  const note = {
    id: uid("note"),
    title: opts.title ?? (isZone ? "PRODUCTION ZONE" : "Studio Note"),
    body: opts.body ?? "",
    color: opts.color || NOTE_SWATCHES[(AppState.notes || []).length % NOTE_SWATCHES.length],
    style: isZone ? "zone" : "note",
    x: slot.x,
    y: slot.y,
    w,
    h
  };
  AppState.notes = AppState.notes || [];
  AppState.notes.push(note);
  window.renderNoteDOM(note);
  document.getElementById("empty-canvas-hint").classList.toggle("hidden", AppState.cards.length > 0 || AppState.notes.length > 0);
  renderSidebar();
  scheduleWiresRedraw();
  scheduleSaveState();
  window.commitCanvasUndoSnapshot(isZone ? "Add Zone Header" : "Add Sticky Note", noteAddBefore);
  return note;
};

window.removeSpatialNote = function(noteId) {
  const noteDelBefore = window.captureCanvasSnapshot();
  AppState.notes = (AppState.notes || []).filter(n => n.id !== noteId);
  const el = noteDOMMap.get(noteId);
  if (el) el.remove();
  noteDOMMap.delete(noteId);
  document.getElementById("empty-canvas-hint").classList.toggle("hidden", AppState.cards.length > 0 || AppState.notes.length > 0);
  renderSidebar();
  scheduleWiresRedraw();
  scheduleSaveState();
  window.commitCanvasUndoSnapshot("Delete Sticky Note", noteDelBefore);
};

window.switchWorkspace = async function(wsId) {
  if (AppState.activePage === "studio" && window.switchToCanvasPage) {
    window.switchToCanvasPage();
  }
  if (AppState.activeWorkspaceId && AppState.activeWorkspaceId !== wsId) {
    serializeActiveWorkspace();
  }
  const ws = wsId ? (AppState.workspaces.find(w => w.id === wsId) || AppState.workspaces[0]) : null;
  if (!ws) {
    // Scratch / 0-Workspace Fresh Mode
    workspaceSwitchGen += 1;
    const myGen = workspaceSwitchGen;
    AppState.activeWorkspaceId = null;
    AppState.activeGroupId = null;
    AppState.selectedCardIds.clear();
    AppState.selectedPaths.clear();
    cardDOMMap.clear();
    noteDOMMap.clear();
    groupDOMMap.clear();
    const gLayer = document.getElementById("groups-layer");
    if (gLayer) gLayer.innerHTML = "";
    const layer = document.getElementById("cards-layer");
    if (layer) layer.innerHTML = "";
    AppState.groups = (AppState.scratchGroups || []).map(g => ({ ...g }));
    AppState.cards = (AppState.scratchCards || []).map(c => ({ ...c, isLoading: true, entries: [] }));
    AppState.notes = (AppState.scratchNotes || []).map(n => ({ ...n }));
    AppState.activeCardId = (AppState.cards[0] && AppState.cards[0].id) || null;
    for (const g of AppState.groups) window.renderGroupDOM(g);
    for (const n of AppState.notes) window.renderNoteDOM(n);
    for (const c of AppState.cards) renderCardDOM(c);
    window.syncMultiCardSelectionUI();
    window.renderGroupJumpStrip();
    if (AppState.activeCardId) setActiveCard(AppState.activeCardId);
    else {
      const bar = document.getElementById("breadcrumb-bar");
      if (bar) bar.innerHTML = `<span id="active-root-title" class="tb-title">Canopy</span>`;
    }
    applyViewportTransform();
    renderSidebar();
    syncWatchedFolders();
    await Promise.all(AppState.cards.map(c => loadCardDirectory(c, myGen)));
    scheduleWiresRedraw();
    return;
  }

  workspaceSwitchGen += 1;
  const myGen = workspaceSwitchGen;

  AppState.activeWorkspaceId = ws.id;
  AppState.activeGroupId = null;
  AppState.selectedCardIds.clear();
  AppState.panX = snapPx(ws.panX ?? 32);
  AppState.panY = snapPx(ws.panY ?? 24);
  AppState.zoom = ws.zoom ?? 1.0;
  AppState.layoutMode = ws.layoutMode || "right";
  AppState.selectedPaths.clear();

  cardDOMMap.clear();
  noteDOMMap.clear();
  groupDOMMap.clear();
  const gLayer = document.getElementById("groups-layer");
  if (gLayer) gLayer.innerHTML = "";
  const layer = document.getElementById("cards-layer");
  if (layer) layer.innerHTML = "";

  AppState.groups = (ws.groups || []).map(g => ({ ...g }));
  AppState.cards = (ws.cards || []).map(c => ({ ...c, isLoading: true, entries: [] }));
  AppState.notes = (ws.notes || []).map(n => ({ ...n }));
  AppState.activeCardId = ws.activeCardId || (AppState.cards[0] && AppState.cards[0].id) || null;

  ["right", "down", "radial", "grid"].forEach(m => {
    document.getElementById(`btn-layout-${m}`).classList.toggle("active", m === AppState.layoutMode);
  });

  for (const g of AppState.groups) window.renderGroupDOM(g);
  for (const n of AppState.notes) window.renderNoteDOM(n);
  for (const c of AppState.cards) renderCardDOM(c);
  window.syncMultiCardSelectionUI();
  window.renderGroupJumpStrip();
  if (AppState.activeCardId) setActiveCard(AppState.activeCardId);

  applyViewportTransform();
  renderSidebar();
  syncWatchedFolders();

  await Promise.all(AppState.cards.map(c => loadCardDirectory(c, myGen)));
  if (myGen !== workspaceSwitchGen) return;
  if (AppState.activeCardId) setActiveCard(AppState.activeCardId);
  if (typeof window.syncUndoStatusUI === "function") window.syncUndoStatusUI(AppState.undoStatus);
  scheduleWiresRedraw();
  scheduleSaveState();
};

window.formatCompactPath = function(rawPath) {
  if (!rawPath) return "";
  let p = String(rawPath);
  // Turn long CloudStorage mount prefix into clean human provider root
  const csIdx = p.indexOf("/Library/CloudStorage/");
  if (csIdx >= 0) {
    const rest = p.slice(csIdx + "/Library/CloudStorage/".length);
    const slash = rest.indexOf("/");
    const mount = slash >= 0 ? rest.slice(0, slash) : rest;
    const tail = slash >= 0 ? rest.slice(slash + 1) : "";
    let provider = "Cloud Drive";
    const low = mount.toLowerCase();
    if (low.startsWith("googledrive")) provider = "Google Drive";
    else if (low.startsWith("onedrive")) provider = "OneDrive";
    else if (low.startsWith("dropbox")) provider = "Dropbox";
    else if (low.startsWith("box")) provider = "Box";
    const segs = tail.split("/").filter(Boolean);
    if (segs.length <= 3) return [provider, ...segs].join(" ▸ ");
    return `${provider} ▸ … ▸ ${segs.slice(-3).join(" ▸ ")}`;
  }
  if (p.includes("/Library/Mobile Documents/com~apple~CloudDocs")) {
    const rest = p.split("/Library/Mobile Documents/com~apple~CloudDocs")[1] || "";
    const segs = rest.split("/").filter(Boolean);
    if (segs.length <= 3) return ["iCloud Drive", ...segs].join(" ▸ ");
    return `iCloud Drive ▸ … ▸ ${segs.slice(-3).join(" ▸ ")}`;
  }
  const home = AppState.sidebar && AppState.sidebar.homePath;
  if (home && p.startsWith(home + "/")) {
    const segs = p.slice(home.length + 1).split("/").filter(Boolean);
    if (segs.length <= 4) return ["~", ...segs].join(" ▸ ");
    return `~ ▸ … ▸ ${segs.slice(-3).join(" ▸ ")}`;
  }
  const segs = p.split("/").filter(Boolean);
  if (/^[A-Za-z]:$/.test(segs[0] || "")) {
    if (segs.length <= 4) return segs.join(" ▸ ");
    return `${segs[0]} ▸ … ▸ ${segs.slice(-3).join(" ▸ ")}`;
  }
  if (segs.length <= 4) return "/" + segs.join(" / ");
  return `/${segs[0]} ▸ … ▸ ${segs.slice(-3).join(" ▸ ")}`;
};

window.refreshSelectionHighlights = function() {
  document.querySelectorAll("[data-entry-path]").forEach(el => {
    el.classList.toggle("selected", AppState.selectedPaths.has(el.dataset.entryPath));
  });
  const count = AppState.selectedPaths.size;
  const summary = document.getElementById("selection-summary");
  if (!summary) return;
  if (count === 0) {
    summary.textContent = window.IS_WINDOWS
      ? "Space: Quick Preview · Ctrl+L: Lock Canvas · Drag: Move to Explorer & Apps · Alt+Drag: Copy"
      : "Space: Quick Look · ⌘L: Lock Canvas · Drag: Move to Finder & Apps · ⌥Drag: Copy";
    summary.title = "Canopy Quick Shortcuts";
    delete summary.dataset.copyPath;
  } else if (count === 1) {
    const only = [...AppState.selectedPaths][0];
    summary.textContent = window.formatCompactPath(only);
    summary.title = `${only}\n(Click to copy full POSIX path)`;
    summary.dataset.copyPath = only;
    CanopyBridge.call("quickLook", { paths: [only], toggle: false });
    if (AppState.showInspector) window.loadInspectorForPath(only);
  } else {
    summary.textContent = `${count} items selected · Right-click for Batch Rename, Compress ZIP, or Quick Actions`;
    summary.title = `${count} items selected`;
    delete summary.dataset.copyPath;
    CanopyBridge.call("quickLook", { paths: [...AppState.selectedPaths], toggle: false });
  }
};

window.syncHudDrawerClasses = function() {
  const hud = document.getElementById("canvas-hud");
  if (!hud) return;
  const insp = document.getElementById("inspector-drawer");
  const shelf = document.getElementById("shelf-drawer");
  hud.classList.toggle("inspector-open", !!(insp && !insp.classList.contains("hidden")));
  hud.classList.toggle("shelf-open", !!(shelf && !shelf.classList.contains("hidden")));
};

window.bootstrapCanopy = async function() {
  try {
  window.syncHudDrawerClasses();
  if (!window.__hudDrawerObserverAttached && typeof MutationObserver !== "undefined") {
    const drawerObs = new MutationObserver(() => window.syncHudDrawerClasses());
    const inspEl = document.getElementById("inspector-drawer");
    const shelfEl = document.getElementById("shelf-drawer");
    if (inspEl) drawerObs.observe(inspEl, { attributes: true, attributeFilter: ["class"] });
    if (shelfEl) drawerObs.observe(shelfEl, { attributes: true, attributeFilter: ["class"] });
    window.__hudDrawerObserverAttached = true;
  }
  const logoSlot = document.getElementById("brand-logo-slot");
  if (logoSlot) logoSlot.innerHTML = CanopyIcons.canopyLogo;
  const updLogoSlot = document.getElementById("update-popup-logo-slot");
  if (updLogoSlot) updLogoSlot.innerHTML = CanopyIcons.canopyLogo;

  const iconMap = {
    "btn-collapse-sidebar": "sidebar",
    "btn-expand-sidebar": "sidebar",
    "btn-dock-undo": "undo",
    "btn-dock-redo": "redo",
    "btn-dock-refresh": "refresh",
    "btn-nav-back": "chevLeft",
    "btn-nav-fwd": "chevRight",
    "btn-nav-enclosing": "folderUp",
    "btn-refresh-all": "refresh",
    "btn-refresh-drives": "refresh",
    "icon-canvas-lock-slot": "lockOpen",
    "icon-top-studio": "commandCenter",
    "icon-ai-agent-slot": "aiAgent",
    "icon-pillar-canvas": "workspace",
    "icon-pillar-studio": "commandCenter",
    "btn-view-list": "list",
    "btn-view-grid": "grid",
    "btn-columns-menu": "columns",
    "btn-group-menu": "group",
    "btn-layout-right": "layoutRight",
    "btn-layout-down": "layoutDown",
    "btn-layout-radial": "layoutRadial",
    "btn-layout-grid": "layoutGrid",
    "btn-mode-pan": "pan",
    "btn-auto-chain": "chain",
    "icon-shelf-slot": "shelf",
    "btn-zoom-out": "minus",
    "btn-zoom-in": "plus",
    "btn-zoom-fit": "fit",
    "btn-add-folder": "plus",
    "btn-history": "clock",
    "btn-focus-active": "target",
    "btn-theme-studio": "theme",
    "btn-share": "share",
    "icon-more-slot": "more",
    "btn-compare": "compare",
    "btn-toggle-minimap": "minimap",
    "btn-toggle-inspector": "inspector",
    "search-icon-slot": "search",
    "icon-wire-slot": "wire",
    "icon-surface-slot": "surface",
    "icon-group-box-slot": "groupBox",
    "icon-note-slot": "note"
  };
  for (const [id, key] of Object.entries(iconMap)) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (id === "btn-theme-studio") {
      el.innerHTML = `<span class="btn-svg-wrap">${CanopyIcons[key]}</span><span class="tb-theme-aa-lbl">Themes · Aa</span>`;
    } else {
      el.innerHTML = CanopyIcons[key];
    }
  }

  const boot = await CanopyBridge.call("bootstrap");
  if (boot.platform === "windows") {
    window.IS_WINDOWS = true;
    document.documentElement.setAttribute("data-platform", "windows");
  }
  AppState.tempDir = boot.tempDir || (window.IS_WINDOWS ? "C:/Windows/Temp" : "/tmp");
  AppState.appsRootPath = boot.appsRootPath || (window.IS_WINDOWS ? "C:/Program Files" : "/Applications");
  AppState.isTestBuild = !!boot.isTestBuild;
  AppState.sidebar = boot.sidebar || AppState.sidebar;
  if (boot.indexStatus) window.updateIndexStatusBar(boot.indexStatus);
  if (boot.updateStatus) AppState.updateStatus = { ...AppState.updateStatus, ...boot.updateStatus };
  if (AppState.isTestBuild) {
    const lockup = document.querySelector(".brand-lockup");
    if (lockup && !lockup.querySelector(".brand-test-badge")) {
      const badge = document.createElement("span");
      badge.className = "brand-test-badge";
      badge.title = "Local Studio Test Build — Isolated workspaces-test.json";
      badge.textContent = "TEST";
      lockup.appendChild(badge);
    }
    const editionPill = document.querySelector(".unlocked-pill");
    if (editionPill) {
      const ver = (AppState.updateStatus && AppState.updateStatus.currentVersion) || "2.9.0-test";
      editionPill.textContent = `Local Studio Test · v${String(ver).replace(/^v/i, "")}`;
      editionPill.classList.add("is-test-build");
      editionPill.title = "Local test build using isolated workspaces-test.json";
    }
  }

  const saved = boot.savedState;
  if (saved && Array.isArray(saved.workspaces)) {
    const isLegacyV1 = !saved.version || saved.version < 2;
    AppState.workspaces = saved.workspaces.map(ws => ({
      ...ws,
      icon: ws.icon || "🗂️",
      zoom: isLegacyV1 && Math.abs((ws.zoom || 0.95) - 0.95) < 0.02 ? 1.0 : (ws.zoom || 1.0)
    }));
    AppState.activeWorkspaceId = AppState.workspaces.length > 0
      ? (AppState.workspaces.some(w => w.id === saved.activeWorkspaceId) ? saved.activeWorkspaceId : AppState.workspaces[0].id)
      : null;
    AppState.scratchCards = Array.isArray(saved.scratchCards) ? saved.scratchCards : [];
    AppState.scratchNotes = Array.isArray(saved.scratchNotes) ? saved.scratchNotes : [];
    AppState.scratchGroups = Array.isArray(saved.scratchGroups) ? saved.scratchGroups : [];
    AppState.wireStyle = saved.wireStyle || "metro";
    AppState.canvasSurface = saved.canvasSurface || "crosshairs";
    if (!AppState.activeWorkspaceId) {
      AppState.panX = snapPx(saved.scratchPanX ?? 32);
      AppState.panY = snapPx(saved.scratchPanY ?? 28);
      AppState.zoom = saved.scratchZoom || 1.0;
    }

    AppState.customFavorites = saved.customFavorites || [];
    AppState.shelf = saved.shelf || [];
    AppState.showHidden = !!saved.showHidden;
    AppState.viewMode = saved.viewMode || "list";

    // Migrate any legacy theme keys cleanly; default to Frosted Glass Light + SF Rounded + Aurora Sky (5px / 5%)
    let loadedTheme = saved.theme || "glassmorphism";
    let loadedMode = saved.colorMode || "light";
    if (loadedTheme === "liquid-glass") loadedTheme = "glassmorphism";
    else if (loadedTheme === "daylight") { loadedTheme = "aurora"; loadedMode = "light"; }
    else if (loadedTheme === "oled-neon" || loadedTheme === "cinema-warm") loadedTheme = "cinema";
    else if (!THEME_LABELS[loadedTheme]) loadedTheme = "glassmorphism";

    AppState.theme = loadedTheme;
    AppState.fontFamily = (saved.fontFamily && FONT_PRESETS[saved.fontFamily])
      ? saved.fontFamily
      : (THEME_DEFAULT_FONTS[loadedTheme] || "rounded");
    AppState.colorMode = loadedMode;
    if (saved.wallpaper && typeof saved.wallpaper === "object") {
      AppState.wallpaper = {
        mode: saved.wallpaper.mode || (loadedTheme === "glassmorphism" ? "aurora-sky" : "none"),
        customUrl: saved.wallpaper.customUrl || "",
        customName: saved.wallpaper.customName || "",
        blur: saved.wallpaper.blur ?? 5,
        dim: saved.wallpaper.dim ?? 5
      };
    }
    AppState.cardDesign = isLegacyV1 ? "glass" : (saved.cardDesign || "glass");
    AppState.colorLogic = saved.colorLogic || "root";
    AppState.density = saved.density || "default";
    AppState.visibleColumns = saved.visibleColumns || { modified: false, created: false, kind: false, size: true };
    AppState.calculateSizes = !!saved.calculateSizes;
    AppState.defaultGroupBy = saved.defaultGroupBy || "none";
    AppState.autoChain = saved.autoChain !== false;
    AppState.canvasLocked = !!saved.canvasLocked;
    AppState.showMinimap = saved.showMinimap !== false;
    AppState.showInspector = !!saved.showInspector;
    AppState.onboardingSeenVersion = Number(saved.onboardingSeenVersion) || 0;
  } else {
    // Brand-new installation on any Mac: start 100% fresh with Frosted Glass Light + SF Rounded + Aurora Sky (5px / 5%)!
    AppState.workspaces = [];
    AppState.activeWorkspaceId = null;
    AppState.scratchCards = [];
    AppState.theme = "glassmorphism";
    AppState.colorMode = "light";
    AppState.fontFamily = "rounded";
    AppState.wallpaper = { mode: "aurora-sky", customUrl: "", customName: "", blur: 5, dim: 5 };
    AppState.colorLogic = "root";
    AppState.density = "default";
    AppState.onboardingSeenVersion = 0;
  }

  document.getElementById("btn-view-list").classList.toggle("active", AppState.viewMode === "list");
  document.getElementById("btn-view-grid").classList.toggle("active", AppState.viewMode === "grid");
  document.getElementById("btn-auto-chain").classList.toggle("active", AppState.autoChain);
  document.getElementById("btn-toggle-minimap").classList.toggle("active", AppState.showMinimap);
  document.getElementById("btn-toggle-inspector").classList.toggle("active", AppState.showInspector);
  document.getElementById("inspector-drawer").classList.toggle("hidden", !AppState.showInspector);
  window.applyCanvasLockUI();
  window.updateNavButtons();

  window.applyThemeAndStyle();
  window.renderShelf();
  await window.switchWorkspace(AppState.activeWorkspaceId);

  const showcaseDir = boot.showcaseDir || (window.location.hash.startsWith("#showcase=") ? decodeURIComponent(window.location.hash.slice("#showcase=".length)) : "");
  const isSelftest = !!boot.selftest || window.location.hash === "#selftest";
  if (isSelftest || showcaseDir) {
    window.addEventListener("error", (ev) => {
      CanopyBridge.call("selftestDone", { log: [`FAIL_UNCAUGHT_ERROR: ${ev.message} at ${ev.filename}:${ev.lineno}`] });
    });
    window.addEventListener("unhandledrejection", (ev) => {
      CanopyBridge.call("selftestDone", { log: [`FAIL_UNHANDLED_REJECTION: ${ev.reason && ev.reason.stack ? ev.reason.stack : String(ev.reason)}`] });
    });
  }
  if (showcaseDir) {
    setTimeout(() => window.runCanopyShowcaseCapture && window.runCanopyShowcaseCapture(showcaseDir), 550);
  } else if (isSelftest) {
    setTimeout(() => window.runCanopySelfTest && window.runCanopySelfTest(), 650);
  } else if ((AppState.onboardingSeenVersion || 0) < 1) {
    setTimeout(() => {
      if (typeof window.startCanopyInteractiveTour === "function") {
        window.startCanopyInteractiveTour(0);
      }
    }, 520);
  }
  } catch (bootErr) {
    console.error("bootstrapCanopy error:", bootErr);
    CanopyBridge.call("selftestDone", { log: ["FAIL_BOOTSTRAP_EXCEPTION: " + (bootErr && bootErr.stack ? bootErr.stack : String(bootErr))] });
  }
};

/* ==========================================================================
   SPATIAL FOLDER GROUPS, LOCK-IN-SPOT, MAGNETIC SNAP GUIDES & MULTI-CARD UX
   ========================================================================== */

const GROUP_SWATCHES = ["#38bdf8", "#10b981", "#a855f7", "#f59e0b", "#fb7185", "#6366f1"];
const GROUP_PAD_X = 22;
const GROUP_PAD_TOP = 56;
const GROUP_PAD_BOTTOM = 22;

window.getGroupForCard = function(card) {
  if (!card || !card.groupId) return null;
  return (AppState.groups || []).find(g => g.id === card.groupId) || null;
};

window.getGroupForNote = function(note) {
  if (!note || !note.groupId) return null;
  return (AppState.groups || []).find(g => g.id === note.groupId) || null;
};

window.isCardLockedInSpot = function(card) {
  if (!card) return false;
  if (card.pinned) return true;
  const g = window.getGroupForCard(card);
  return !!(g && g.locked);
};

window.isNoteLockedInSpot = function(note) {
  const g = window.getGroupForNote(note);
  return !!(g && g.locked);
};

window.isCardHiddenByCollapsedGroup = function(card) {
  const g = window.getGroupForCard(card);
  return !!(g && g.collapsed);
};

window.isNoteHiddenByCollapsedGroup = function(note) {
  const g = window.getGroupForNote(note);
  return !!(g && g.collapsed);
};

window.pulseLockedElement = function(el) {
  if (!el) return;
  el.classList.remove("locked-pulse");
  void el.offsetWidth;
  el.classList.add("locked-pulse");
  setTimeout(() => el.classList.remove("locked-pulse"), 380);
};

window.getRenderedCardWidth = function(card) {
  if (!card) return 286;
  const cols = AppState.visibleColumns || { size: true };
  const extraColsCount = (cols.modified ? 1 : 0) + (cols.created ? 1 : 0) + (cols.kind ? 1 : 0);
  const minComfortW = 264 + extraColsCount * 88;
  return Math.max(card.w || 286, extraColsCount > 0 ? minComfortW : (card.w || 286));
};

window.rectCenterInsideGroup = function(item, grp) {
  if (!item || !grp || grp.collapsed) return false;
  const iw = item.path !== undefined ? window.getRenderedCardWidth(item) : (item.w || 256);
  const ih = item.h || 320;
  const cx = item.x + iw * 0.5;
  const cy = item.y + ih * 0.5;
  if (Array.isArray(grp._hitRects) && grp._hitRects.length > 0) {
    return grp._hitRects.some(r => cx >= r.x1 && cx <= r.x2 && cy >= r.y1 && cy <= r.y2);
  }
  return cx >= grp.x && cx <= grp.x + grp.w && cy >= grp.y && cy <= grp.y + grp.h;
};

window.findUnlockedGroupForRect = function(item, excludeGroupId = null) {
  if (!item) return null;
  const groups = AppState.groups || [];
  let best = null;
  let bestArea = Infinity;
  for (const g of groups) {
    if (g.id === excludeGroupId || g.locked || g.collapsed) continue;
    if (window.rectCenterInsideGroup(item, g)) {
      const area = (g._contourArea && g._contourArea > 0) ? g._contourArea : (g.w * g.h);
      if (area < bestArea) {
        bestArea = area;
        best = g;
      }
    }
  }
  return best;
};

window.getGroupMemberCards = function(groupId) {
  return AppState.cards.filter(c => c.groupId === groupId);
};

window.getGroupMemberNotes = function(groupId) {
  return (AppState.notes || []).filter(n => n.groupId === groupId);
};

/* ---------- Magnetic Alignment Snap Guides ---------- */
window.clearSnapGuides = function() {
  const layer = document.getElementById("snap-guides-layer");
  if (layer) layer.innerHTML = "";
};

window.computeMagneticSnap = function(candX, candY, w, h, ignoreCardIds = new Set(), ignoreGroupId = null, bypass = false) {
  if (bypass) {
    window.clearSnapGuides();
    return { x: snapPx(candX), y: snapPx(candY) };
  }
  const THRESH = 7;
  let bestDx = null;
  let bestDy = null;
  let guideX = null;
  let guideY = null;

  const targets = [];
  for (const c of AppState.cards) {
    if (ignoreCardIds && ignoreCardIds.has(c.id)) continue;
    if (window.isCardHiddenByCollapsedGroup(c)) continue;
    targets.push(c);
  }
  for (const g of (AppState.groups || [])) {
    if (g.id === ignoreGroupId) continue;
    targets.push(g);
  }

  const myXs = [candX, candX + w * 0.5, candX + w];
  const myYs = [candY, candY + h * 0.5, candY + h];

  for (const t of targets) {
    const tXs = [t.x, t.x + t.w * 0.5, t.x + t.w];
    const tYs = [t.y, t.y + t.h * 0.5, t.y + t.h];
    for (const mx of myXs) {
      for (const tx of tXs) {
        const diff = tx - mx;
        if (Math.abs(diff) <= THRESH && (bestDx === null || Math.abs(diff) < Math.abs(bestDx))) {
          bestDx = diff;
          guideX = tx;
        }
      }
    }
    for (const my of myYs) {
      for (const ty of tYs) {
        const diff = ty - my;
        if (Math.abs(diff) <= THRESH && (bestDy === null || Math.abs(diff) < Math.abs(bestDy))) {
          bestDy = diff;
          guideY = ty;
        }
      }
    }
  }

  const layer = document.getElementById("snap-guides-layer");
  if (layer) {
    let html = "";
    if (guideX !== null) {
      html += `<div class="snap-guide-line vertical" style="left:${snapPx(guideX)}px;top:${snapPx(candY - 900)}px;height:${snapPx(h + 1800)}px"></div>`;
    }
    if (guideY !== null) {
      html += `<div class="snap-guide-line horizontal" style="top:${snapPx(guideY)}px;left:${snapPx(candX - 900)}px;width:${snapPx(w + 1800)}px"></div>`;
    }
    layer.innerHTML = html;
  }

  return {
    x: snapPx(candX + (bestDx || 0)),
    y: snapPx(candY + (bestDy || 0))
  };
};

/* ---------- Multi-Card Selection & Floating Bar ---------- */
window.syncMultiCardSelectionUI = function() {
  for (const c of AppState.cards) {
    const el = cardDOMMap.get(c.id);
    if (el) el.classList.toggle("multi-selected", AppState.selectedCardIds.has(c.id));
  }
  const bar = document.getElementById("multi-card-bar");
  const countEl = document.getElementById("multi-card-count");
  const pinBtn = document.getElementById("btn-mcb-pin");
  if (!bar) return;

  // Prune any stale IDs
  const validIds = new Set(AppState.cards.map(c => c.id));
  for (const id of [...AppState.selectedCardIds]) {
    if (!validIds.has(id)) AppState.selectedCardIds.delete(id);
  }

  const count = AppState.selectedCardIds.size;
  if (count < 2) {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");
  if (countEl) countEl.textContent = `${count} Folders Selected`;
  if (pinBtn) {
    const selCards = AppState.cards.filter(c => AppState.selectedCardIds.has(c.id));
    const allPinned = selCards.length > 0 && selCards.every(c => c.pinned);
    pinBtn.textContent = allPinned ? "🔓 Unpin" : "📌 Lock Spot";
  }
};

window.clearMultiCardSelection = function() {
  if (AppState.selectedCardIds.size === 0) return;
  AppState.selectedCardIds.clear();
  window.syncMultiCardSelectionUI();
};

window.alignMultiSelectedCards = function(mode = "row") {
  const alignBefore = window.captureCanvasSnapshot();
  const cards = AppState.cards
    .filter(c => AppState.selectedCardIds.has(c.id) && !window.isCardLockedInSpot(c) && !window.isCardHiddenByCollapsedGroup(c))
    .sort((a, b) => (mode === "row" ? (a.x - b.x || a.y - b.y) : (a.y - b.y || a.x - b.x)));
  if (cards.length < 2) {
    toast("Select at least 2 unlocked folders first");
    return;
  }
  const startX = Math.min(...cards.map(c => c.x));
  const startY = Math.min(...cards.map(c => c.y));
  if (mode === "row") {
    let curX = startX;
    for (const c of cards) {
      c.x = snapPx(curX);
      c.y = snapPx(startY);
      curX += c.w + 22;
    }
  } else {
    const cols = Math.max(2, Math.ceil(Math.sqrt(cards.length)));
    const colW = Math.max(...cards.map(c => c.w)) + 22;
    const rowH = Math.max(...cards.map(c => c.h)) + 22;
    cards.forEach((c, idx) => {
      c.x = snapPx(startX + (idx % cols) * colW);
      c.y = snapPx(startY + Math.floor(idx / cols) * rowH);
    });
  }
  const touchedGroups = new Set();
  for (const c of cards) {
    if (c.groupId) touchedGroups.add(c.groupId);
    const el = cardDOMMap.get(c.id);
    if (el) {
      el.style.transition = "left 220ms cubic-bezier(0.22,1,0.36,1), top 220ms cubic-bezier(0.22,1,0.36,1)";
      el.style.left = `${c.x}px`;
      el.style.top = `${c.y}px`;
      setTimeout(() => { el.style.transition = ""; scheduleWiresRedraw(); }, 235);
    }
  }
  touchedGroups.forEach(gid => {
    const g = (AppState.groups || []).find(x => x.id === gid);
    if (g && !g.locked && !g.collapsed) {
      window.fitGroupToMembers(g);
      window.renderGroupDOM(g);
    }
  });
  scheduleWiresRedraw();
  window.commitCanvasUndoSnapshot(mode === "row" ? `Align ${cards.length} Folders in Row` : `Align ${cards.length} Folders to Grid`, alignBefore);
  scheduleSaveState();
};

window.toggleCardPinInSpot = function(cardId, forceVal) {
  const card = AppState.cards.find(c => c.id === cardId);
  if (!card) return;
  const g = window.getGroupForCard(card);
  if (g && g.locked) {
    toast(`Group “${g.title}” is locked — unlock the group to move its folders`);
    return;
  }
  const pinBefore = window.captureCanvasSnapshot();
  card.pinned = typeof forceVal === "boolean" ? forceVal : !card.pinned;
  renderCardDOM(card);
  window.syncMultiCardSelectionUI();
  window.commitCanvasUndoSnapshot(card.pinned ? `Lock “${card.name}” in Spot` : `Unlock “${card.name}”`, pinBefore);
  scheduleSaveState();
  toast(card.pinned
    ? `📌 Locked “${card.name}” in spot — files inside stay 100% live`
    : `Unlocked “${card.name}” movement`);
};

/* ---------- Dynamic Orthogonal Union Contour Engine (< 0.1 ms 120fps) ---------- */
function buildOrthogonalUnionSVG(rects, holeAvoidRects = [], cornerR = 17) {
  if (!rects || !rects.length) {
    return { d: "", minX: 0, minY: 0, maxX: 340, maxY: 220, area: 0 };
  }
  const xsSet = new Set();
  const ysSet = new Set();
  for (const r of rects) {
    xsSet.add(Math.round(r.x1));
    xsSet.add(Math.round(r.x2));
    ysSet.add(Math.round(r.y1));
    ysSet.add(Math.round(r.y2));
  }
  const xs = [...xsSet].sort((a, b) => a - b);
  const ys = [...ysSet].sort((a, b) => a - b);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx <= 0 || ny <= 0) {
    return { d: "", minX: xs[0] || 0, minY: ys[0] || 0, maxX: (xs[0] || 0) + 340, maxY: (ys[0] || 0) + 220, area: 0 };
  }

  const grid = Array.from({ length: ny }, () => new Uint8Array(nx));
  let area = 0;
  for (let iy = 0; iy < ny; iy++) {
    const cy = (ys[iy] + ys[iy + 1]) * 0.5;
    const ch = ys[iy + 1] - ys[iy];
    for (let ix = 0; ix < nx; ix++) {
      const cx = (xs[ix] + xs[ix + 1]) * 0.5;
      for (let k = 0; k < rects.length; k++) {
        const r = rects[k];
        if (cx > r.x1 && cx < r.x2 && cy > r.y1 && cy < r.y2) {
          grid[iy][ix] = 1;
          area += (xs[ix + 1] - xs[ix]) * ch;
          break;
        }
      }
    }
  }

  // Seal enclosed interior pinholes ONLY if no unselected card overlaps that interior cell
  const visitedExt = Array.from({ length: ny }, () => new Uint8Array(nx));
  const queue = [];
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if ((iy === 0 || iy === ny - 1 || ix === 0 || ix === nx - 1) && !grid[iy][ix]) {
        visitedExt[iy][ix] = 1;
        queue.push([ix, iy]);
      }
    }
  }
  while (queue.length) {
    const [cx, cy] = queue.shift();
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let d = 0; d < 4; d++) {
      const nx2 = cx + dirs[d][0];
      const ny2 = cy + dirs[d][1];
      if (nx2 >= 0 && nx2 < nx && ny2 >= 0 && ny2 < ny && !grid[ny2][nx2] && !visitedExt[ny2][nx2]) {
        visitedExt[ny2][nx2] = 1;
        queue.push([nx2, ny2]);
      }
    }
  }
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!grid[iy][ix] && !visitedExt[iy][ix]) {
        const hx1 = xs[ix], hx2 = xs[ix + 1], hy1 = ys[iy], hy2 = ys[iy + 1];
        const hitsExcluded = holeAvoidRects.some(u => u.x < hx2 && u.x + u.w > hx1 && u.y < hy2 && u.y + u.h > hy1);
        if (!hitsExcluded) grid[iy][ix] = 1;
      }
    }
  }

  const isFilled = (ix, iy) => (ix >= 0 && ix < nx && iy >= 0 && iy < ny) ? grid[iy][ix] === 1 : false;
  const outFrom = new Map();
  const addEdge = (x1, y1, x2, y2, dir) => {
    const key = `${x1},${y1}`;
    if (!outFrom.has(key)) outFrom.set(key, []);
    outFrom.get(key).push({ x1, y1, x2, y2, dir, used: false });
  };

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!isFilled(ix, iy)) continue;
      if (!isFilled(ix, iy - 1)) addEdge(xs[ix], ys[iy], xs[ix + 1], ys[iy], 0);
      if (!isFilled(ix + 1, iy)) addEdge(xs[ix + 1], ys[iy], xs[ix + 1], ys[iy + 1], 1);
      if (!isFilled(ix, iy + 1)) addEdge(xs[ix + 1], ys[iy + 1], xs[ix], ys[iy + 1], 2);
      if (!isFilled(ix - 1, iy)) addEdge(xs[ix], ys[iy + 1], xs[ix], ys[iy], 3);
    }
  }

  const loops = [];
  for (const edges of outFrom.values()) {
    for (const startEdge of edges) {
      if (startEdge.used) continue;
      const pts = [];
      let cur = startEdge;
      while (cur && !cur.used) {
        cur.used = true;
        pts.push({ x: cur.x1, y: cur.y1, dir: cur.dir });
        const nextList = outFrom.get(`${cur.x2},${cur.y2}`) || [];
        const rightTurn = (cur.dir + 1) % 4;
        cur = nextList.find(e => !e.used && e.dir === rightTurn) || nextList.find(e => !e.used) || null;
      }
      if (pts.length >= 4) {
        const simp = [];
        for (let i = 0; i < pts.length; i++) {
          const prev = pts[(i - 1 + pts.length) % pts.length];
          const curr = pts[i];
          const nxt = pts[(i + 1) % pts.length];
          const colX = (prev.x === curr.x && curr.x === nxt.x);
          const colY = (prev.y === curr.y && curr.y === nxt.y);
          if (!colX && !colY) simp.push({ x: curr.x, y: curr.y });
        }
        if (simp.length >= 4) loops.push(simp);
      }
    }
  }

  const minX = xs[0], minY = ys[0], maxX = xs[xs.length - 1], maxY = ys[ys.length - 1];
  const subpaths = loops.map(poly => {
    const n = poly.length;
    const parts = [];
    for (let i = 0; i < n; i++) {
      const prev = poly[(i - 1 + n) % n];
      const curr = poly[i];
      const next = poly[(i + 1) % n];
      const v1x = curr.x - prev.x, v1y = curr.y - prev.y;
      const v2x = next.x - curr.x, v2y = next.y - curr.y;
      const len1 = Math.max(1, Math.hypot(v1x, v1y));
      const len2 = Math.max(1, Math.hypot(v2x, v2y));
      const r = Math.min(cornerR, len1 * 0.46, len2 * 0.46);
      const sx = curr.x - (v1x / len1) * r;
      const sy = curr.y - (v1y / len1) * r;
      const ex = curr.x + (v2x / len2) * r;
      const ey = curr.y + (v2y / len2) * r;
      const ox = (v) => Math.round((v - minX) * 10) / 10;
      const oy = (v) => Math.round((v - minY) * 10) / 10;
      if (i === 0) parts.push(`M ${ox(sx)} ${oy(sy)}`);
      else parts.push(`L ${ox(sx)} ${oy(sy)}`);
      parts.push(`Q ${ox(curr.x)} ${oy(curr.y)} ${ox(ex)} ${oy(ey)}`);
    }
    parts.push("Z");
    return parts.join(" ");
  });

  return { d: subpaths.join(" "), minX, minY, maxX, maxY, area };
}

window.computeGroupContourGeometry = function(group) {
  if (!group || group.collapsed) return null;
  const memberCards = window.getGroupMemberCards(group.id);
  const memberNotes = window.getGroupMemberNotes(group.id);
  const items = [
    ...memberCards.map(c => ({ x: c.x, y: c.y, w: window.getRenderedCardWidth(c), h: c.h || 336 })),
    ...memberNotes.map(n => ({ x: n.x, y: n.y, w: n.w || 256, h: n.h || 176 }))
  ];
  const cornerR = AppState.theme === "neobrutalism" ? 12 : 17;

  if (items.length === 0) {
    const w = Math.max(340, group.w || 560);
    const h = Math.max(210, group.h || 380);
    const rect = { x1: Math.round(group.x), y1: Math.round(group.y), x2: Math.round(group.x + w), y2: Math.round(group.y + h) };
    const built = buildOrthogonalUnionSVG([rect], [], cornerR);
    group._hitRects = [rect];
    group._contourPathD = built.d;
    group._contourArea = w * h;
    group._hdrRelX = 0;
    group._hdrRelY = 0;
    group._hdrW = w;
    return built;
  }

  const PAD = 18;
  const nonMembers = AppState.cards
    .filter(c => c.groupId !== group.id && !window.isCardHiddenByCollapsedGroup(c))
    .map(c => ({ x: c.x, y: c.y, w: window.getRenderedCardWidth(c), h: c.h || 336 }));

  const hitsNonMember = (x1, y1, x2, y2) => {
    const ix1 = x1 + 6, iy1 = y1 + 6, ix2 = x2 - 6, iy2 = y2 - 6;
    if (ix2 <= ix1 || iy2 <= iy1) return false;
    return nonMembers.some(u => u.x < ix2 && u.x + u.w > ix1 && u.y < iy2 && u.y + u.h > iy1);
  };

  const baseRects = items.map(m => ({
    x1: Math.round(m.x - PAD),
    y1: Math.round(m.y - PAD),
    x2: Math.round(m.x + m.w + PAD),
    y2: Math.round(m.y + m.h + PAD),
    cx: Math.round(m.x + m.w * 0.5),
    cy: Math.round(m.y + m.h * 0.5)
  }));

  // Anchor Header Bar directly over the top-most row of member cards — strictly hugging top card(s) with ZERO right-edge overhang into neighboring cards!
  const minMemberY = Math.min(...items.map(m => m.y));
  let topRow = items.filter(m => m.y <= minMemberY + 68).sort((a, b) => a.x - b.x);
  if (topRow.length === 0) topRow = [items[0]];

  let hdrTop = Math.round(minMemberY - 56);
  let hdrBottom = Math.round(minMemberY + 8);
  let hdrLeft = Math.round(Math.min(...topRow.map(m => m.x)) - PAD);
  let hdrRight = Math.round(Math.max(...topRow.map(m => m.x + m.w)) + PAD);

  // If a non-member card sits between two widely separated top-row members or beside the header cap, clamp header span cleanly around the unobstructed top-most member so it NEVER collides with a neighbor card!
  const headerObstacles = [
    ...nonMembers,
    ...(AppState.groups || [])
      .filter(og => og.id !== group.id)
      .map(og => og.collapsed
        ? { x: og.x, y: og.y, w: 334, h: 48 }
        : { x: og.x + (og._hdrRelX || 0), y: og.y + (og._hdrRelY || 0), w: og._hdrW || og.w || 300, h: 46 })
  ];
  const primaryTop = [...topRow].sort((a, b) => (a.y - b.y) || (a.x - b.x))[0];
  let safeLeft = hdrLeft;
  let safeRight = hdrRight;
  for (const obs of headerObstacles) {
    const obsTop = obs.y - 4;
    const obsBottom = obs.y + obs.h + 4;
    if (obsBottom > hdrTop && obsTop < hdrBottom) {
      const obsCenter = obs.x + obs.w * 0.5;
      const primCenter = primaryTop.x + primaryTop.w * 0.5;
      if (obsCenter >= primCenter && obs.x - 6 < safeRight && obs.x - 6 >= primaryTop.x + 172) {
        safeRight = Math.round(obs.x - 6);
      } else if (obsCenter < primCenter && obs.x + obs.w + 6 > safeLeft && obs.x + obs.w + 6 <= primaryTop.x + primaryTop.w - 172) {
        safeLeft = Math.round(obs.x + obs.w + 6);
      }
    }
  }
  hdrLeft = safeLeft;
  hdrRight = Math.max(hdrLeft + 224, safeRight);
  // Final safety check: if any obstacle still overlaps vertically (e.g. a neighbor card directly above primaryTop), lift hdrTop above or tuck cleanly without intersecting
  for (let lift = 0; lift < 3; lift++) {
    const hitAbove = headerObstacles.find(obs =>
      obs.x < hdrRight - 2 &&
      obs.x + obs.w > hdrLeft + 2 &&
      obs.y < hdrBottom - 6 &&
      obs.y + obs.h > hdrTop + 2
    );
    if (!hitAbove) break;
    if (hitAbove.x >= primaryTop.x + primaryTop.w * 0.5 && hitAbove.x - 6 >= hdrLeft + 216) {
      hdrRight = Math.round(hitAbove.x - 6);
      break;
    }
    hdrTop = Math.round(hitAbove.y - 52);
    hdrBottom = Math.round(hdrTop + 50);
  }
  const hdrWidth = Math.max(224, hdrRight - hdrLeft);
  const headerRect = {
    x1: hdrLeft,
    y1: hdrTop,
    x2: hdrLeft + hdrWidth,
    y2: hdrBottom,
    cx: Math.round(hdrLeft + hdrWidth * 0.5),
    cy: Math.round((hdrTop + hdrBottom) * 0.5)
  };

  const allRects = [headerRect, ...baseRects];

  // Weld close horizontal or vertical neighbor gaps (<= 112px) strictly between aligned group members (never across diagonal empty cutouts!)
  const BRIDGE_GAP = 112;
  for (let i = 0; i < baseRects.length; i++) {
    for (let j = i + 1; j < baseRects.length; j++) {
      const a = baseRects[i], b = baseRects[j];
      const ovY1 = Math.max(a.y1, b.y1), ovY2 = Math.min(a.y2, b.y2);
      if (ovY2 - ovY1 >= 40) {
        const gapX = Math.max(a.x1, b.x1) - Math.min(a.x2, b.x2);
        if (gapX >= 0 && gapX <= BRIDGE_GAP) {
          const bx1 = Math.min(a.x2, b.x2) - 4;
          const bx2 = Math.max(a.x1, b.x1) + 4;
          if (!hitsNonMember(bx1, ovY1, bx2, ovY2)) {
            allRects.push({ x1: bx1, y1: ovY1, x2: bx2, y2: ovY2 });
          }
        }
      }
      const ovX1 = Math.max(a.x1, b.x1), ovX2 = Math.min(a.x2, b.x2);
      if (ovX2 - ovX1 >= 40) {
        const gapY = Math.max(a.y1, b.y1) - Math.min(a.y2, b.y2);
        if (gapY >= 0 && gapY <= BRIDGE_GAP) {
          const by1 = Math.min(a.y2, b.y2) - 4;
          const by2 = Math.max(a.y1, b.y1) + 4;
          if (!hitsNonMember(ovX1, by1, ovX2, by2)) {
            allRects.push({ x1: ovX1, y1: by1, x2: ovX2, y2: by2 });
          }
        }
      }
    }
  }

  // Ensure single connected silhouette via MST orthogonal corridors if any grouped folder was placed far away or diagonally
  const rectsTouch = (a, b) => Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) && Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1);
  for (let guard = 0; guard < 16; guard++) {
    const comp = new Int16Array(allRects.length).fill(-1);
    let compId = 0;
    for (let i = 0; i < allRects.length; i++) {
      if (comp[i] !== -1) continue;
      const q = [i];
      comp[i] = compId;
      while (q.length) {
        const u = q.shift();
        for (let v = 0; v < allRects.length; v++) {
          if (comp[v] === -1 && rectsTouch(allRects[u], allRects[v])) {
            comp[v] = compId;
            q.push(v);
          }
        }
      }
      compId++;
    }
    if (compId <= 1) break;

    let bestA = null, bestB = null, bestDist = Infinity;
    for (let i = 0; i < allRects.length; i++) {
      if (comp[i] !== 0) continue;
      const a = allRects[i];
      const acx = (a.x1 + a.x2) * 0.5, acy = (a.y1 + a.y2) * 0.5;
      for (let j = 0; j < allRects.length; j++) {
        if (comp[j] === 0) continue;
        const b = allRects[j];
        const bcx = (b.x1 + b.x2) * 0.5, bcy = (b.y1 + b.y2) * 0.5;
        const d = Math.abs(acx - bcx) + Math.abs(acy - bcy);
        if (d < bestDist) {
          bestDist = d;
          bestA = a;
          bestB = b;
        }
      }
    }
    if (!bestA || !bestB) break;

    const acx = Math.round((bestA.x1 + bestA.x2) * 0.5);
    const acy = Math.round((bestA.y1 + bestA.y2) * 0.5);
    const bcx = Math.round((bestB.x1 + bestB.x2) * 0.5);
    const bcy = Math.round((bestB.y1 + bestB.y2) * 0.5);
    const T = 18;
    const elbow1 = [
      { x1: Math.min(acx, bcx) - T, y1: acy - T, x2: Math.max(acx, bcx) + T, y2: acy + T },
      { x1: bcx - T, y1: Math.min(acy, bcy) - T, x2: bcx + T, y2: Math.max(acy, bcy) + T }
    ];
    const elbow2 = [
      { x1: acx - T, y1: Math.min(acy, bcy) - T, x2: acx + T, y2: Math.max(acy, bcy) + T },
      { x1: Math.min(acx, bcx) - T, y1: bcy - T, x2: Math.max(acx, bcx) + T, y2: bcy + T }
    ];
    const e1Hits = elbow1.some(r => hitsNonMember(r.x1, r.y1, r.x2, r.y2));
    const e2Hits = elbow2.some(r => hitsNonMember(r.x1, r.y1, r.x2, r.y2));
    const chosen = (e1Hits && !e2Hits) ? elbow2 : elbow1;
    allRects.push(...chosen);
  }

  const built = buildOrthogonalUnionSVG(allRects, nonMembers, cornerR);
  group.x = snapPx(built.minX);
  group.y = snapPx(built.minY);
  group.w = snapPx(Math.max(340, built.maxX - built.minX));
  group.h = snapPx(Math.max(200, built.maxY - built.minY));
  group.savedW = group.w;
  group.savedH = group.h;
  group._hitRects = allRects;
  group._contourPathD = built.d;
  group._contourArea = built.area;
  group._hdrRelX = snapPx(hdrLeft - built.minX);
  group._hdrRelY = snapPx(hdrTop - built.minY);
  group._hdrW = snapPx(hdrWidth);
  return built;
};

/* Live 120fps DOM contour morph without rebuilding buttons or event listeners */
window.updateGroupContourLive = function(group) {
  if (!group || group.collapsed) return;
  window.computeGroupContourGeometry(group);
  const el = groupDOMMap.get(group.id);
  if (!el) return;
  el.style.left = `${snapPx(group.x)}px`;
  el.style.top = `${snapPx(group.y)}px`;
  el.style.width = `${snapPx(group.w)}px`;
  el.style.height = `${snapPx(group.h)}px`;

  const glassEl = el.querySelector(".group-glass-backdrop");
  if (glassEl && group._contourPathD) {
    glassEl.style.clipPath = `path("${group._contourPathD}")`;
    glassEl.style.webkitClipPath = `path("${group._contourPathD}")`;
  }
  const svgEl = el.querySelector(".group-shape-svg");
  if (svgEl) {
    svgEl.setAttribute("viewBox", `0 0 ${Math.max(1, group.w)} ${Math.max(1, group.h)}`);
    svgEl.querySelectorAll("path").forEach(p => p.setAttribute("d", group._contourPathD || ""));
  }
  const hdrEl = el.querySelector(".group-header-bar");
  if (hdrEl) {
    const nextHdrW = group._hdrW || group.w;
    hdrEl.style.left = `${group._hdrRelX || 0}px`;
    hdrEl.style.top = `${group._hdrRelY || 0}px`;
    hdrEl.style.width = `${nextHdrW}px`;
    const isCompact = nextHdrW < 340;
    hdrEl.classList.toggle("is-compact-hdr", isCompact);
    const pillEl = hdrEl.querySelector(".grp-count-pill");
    if (pillEl && pillEl.dataset.fullCount) {
      pillEl.textContent = isCompact ? (pillEl.dataset.shortCount || pillEl.dataset.fullCount) : pillEl.dataset.fullCount;
    }
  }
};

/* ---------- Spatial Group Bounding, Rendering & Actions ---------- */
window.fitGroupToMembers = function(group) {
  if (!group || group.collapsed) return;
  const members = [
    ...window.getGroupMemberCards(group.id),
    ...window.getGroupMemberNotes(group.id)
  ];
  if (members.length === 0) return;
  window.computeGroupContourGeometry(group);
};

window.createSpatialGroup = function(opts = {}) {
  const groupCreateBefore = window.captureCanvasSnapshot();
  AppState.groups = AppState.groups || [];
  let targetCards = [];

  if (Array.isArray(opts.cardIds)) {
    if (opts.cardIds.length > 0) {
      const set = new Set(opts.cardIds);
      targetCards = AppState.cards.filter(c => set.has(c.id) && !window.isCardHiddenByCollapsedGroup(c));
    }
  } else if (AppState.selectedCardIds.size >= 1) {
    // STRICT SELECTION FIDELITY: Group ONLY the exact folders the user selected — NEVER sweep unselected neighbors in!
    targetCards = AppState.cards.filter(c => AppState.selectedCardIds.has(c.id) && !window.isCardHiddenByCollapsedGroup(c));
    if (targetCards.length === 1 && opts.includeSubtreeWhenSingle) {
      const sub = collectSubtreeCards(targetCards[0].id).filter(c => !c.groupId && !window.isCardLockedInSpot(c));
      if (sub.length > 1) targetCards = sub;
    }
  } else if (AppState.activeCardId) {
    const act = AppState.cards.find(c => c.id === AppState.activeCardId);
    if (act && !act.groupId && !window.isCardLockedInSpot(act)) {
      const sub = collectSubtreeCards(act.id).filter(c => !c.groupId && !window.isCardLockedInSpot(c));
      targetCards = sub.length > 0 ? sub : [act];
    }
  }

  // Filter out cards that belong to a locked group
  targetCards = targetCards.filter(c => {
    const g = window.getGroupForCard(c);
    return !(g && g.locked);
  });

  const color = opts.color || GROUP_SWATCHES[AppState.groups.length % GROUP_SWATCHES.length];
  let defaultTitle = opts.title;
  if (!defaultTitle) {
    if (targetCards.length === 1) defaultTitle = `${targetCards[0].name} Group`;
    else defaultTitle = `Group ${AppState.groups.length + 1}`;
  }

  let gx = 40, gy = 40, gw = snapPx(opts.w || 560), gh = snapPx(opts.h || 380);
  if (targetCards.length === 0) {
    if (opts.x !== undefined && opts.y !== undefined) {
      gx = snapPx(opts.x);
      gy = snapPx(opts.y);
    } else {
      const vp = document.getElementById("canvas-viewport");
      const cx = (-AppState.panX + (vp.clientWidth || 1000) * 0.25) / AppState.zoom;
      const cy = (-AppState.panY + (vp.clientHeight || 700) * 0.18) / AppState.zoom;
      const slot = findNonOverlappingSlot(cx, cy, gw, gh);
      gx = slot.x;
      gy = slot.y;
    }
  }

  const prevGroupIds = new Set();
  const group = {
    id: uid("grp"),
    title: defaultTitle,
    color,
    x: gx,
    y: gy,
    w: gw,
    h: gh,
    savedW: gw,
    savedH: gh,
    locked: !!opts.locked,
    collapsed: false,
    collapsedOffsets: null
  };

  for (const c of targetCards) {
    if (c.groupId) prevGroupIds.add(c.groupId);
    c.groupId = group.id;
  }

  AppState.groups.push(group);
  AppState.activeGroupId = group.id;
  window.computeGroupContourGeometry(group);
  window.clearMultiCardSelection();

  prevGroupIds.forEach(pid => {
    const pg = AppState.groups.find(x => x.id === pid);
    if (pg) {
      window.computeGroupContourGeometry(pg);
      window.renderGroupDOM(pg);
    }
  });

  window.renderGroupDOM(group);
  window.getGroupMemberCards(group.id).forEach(c => renderCardDOM(c));
  window.renderGroupJumpStrip();
  syncWatchedFolders();
  renderSidebar();
  scheduleWiresRedraw();
  scheduleSaveState();
  const memberCount = window.getGroupMemberCards(group.id).length;
  window.commitCanvasUndoSnapshot(
    memberCount > 0 ? `Group ${memberCount} Folder${memberCount === 1 ? "" : "s"}` : `Create Group “${group.title}”`,
    groupCreateBefore
  );
  if (opts.toast !== false) {
    toast(memberCount > 0
      ? `Grouped ${memberCount} folder${memberCount === 1 ? "" : "s"} into “${group.title}”`
      : `Created group “${group.title}” — drag any folder cards onto it`);
  }
  if (opts.focusRename) {
    setTimeout(() => window.startGroupInlineRename(group.id), 40);
  }
  return group;
};

window.toggleGroupLock = function(groupId, forceVal) {
  const grp = (AppState.groups || []).find(g => g.id === groupId);
  if (!grp) return;
  const lockBefore = window.captureCanvasSnapshot();
  grp.locked = typeof forceVal === "boolean" ? forceVal : !grp.locked;
  window.renderGroupDOM(grp);
  window.getGroupMemberCards(grp.id).forEach(c => renderCardDOM(c));
  window.renderGroupJumpStrip();
  window.commitCanvasUndoSnapshot(grp.locked ? `Lock “${grp.title}”` : `Unlock “${grp.title}”`, lockBefore);
  scheduleSaveState();
  toast(grp.locked
    ? `🔒 Locked “${grp.title}” in spot — folders inside remain 100% interactive`
    : `🔓 Unlocked “${grp.title}” — drag header to move group together`);
};

window.toggleGroupCollapse = function(groupId, forceVal) {
  const grp = (AppState.groups || []).find(g => g.id === groupId);
  if (!grp) return;
  const nextCollapsed = typeof forceVal === "boolean" ? forceVal : !grp.collapsed;
  if (nextCollapsed === !!grp.collapsed) return;
  const collapseBefore = window.captureCanvasSnapshot();

  const memberCards = window.getGroupMemberCards(grp.id);
  const memberNotes = window.getGroupMemberNotes(grp.id);

  if (nextCollapsed) {
    grp.savedW = grp.w;
    grp.savedH = grp.h;
    const cardOffsets = {};
    const noteOffsets = {};
    memberCards.forEach(c => { cardOffsets[c.id] = { dx: snapPx(c.x - grp.x), dy: snapPx(c.y - grp.y) }; });
    memberNotes.forEach(n => { noteOffsets[n.id] = { dx: snapPx(n.x - grp.x), dy: snapPx(n.y - grp.y) }; });
    grp.collapsedOffsets = { cards: cardOffsets, notes: noteOffsets };
    grp.collapsed = true;
    grp.w = 324;
    grp.h = 48;
  } else {
    grp.collapsed = false;
    grp.w = snapPx(Math.max(340, grp.savedW || 580));
    grp.h = snapPx(Math.max(220, grp.savedH || 390));
    const cardOffsets = (grp.collapsedOffsets && grp.collapsedOffsets.cards) || {};
    const noteOffsets = (grp.collapsedOffsets && grp.collapsedOffsets.notes) || {};
    memberCards.forEach((c, idx) => {
      const off = cardOffsets[c.id];
      if (off) {
        c.x = snapPx(grp.x + off.dx);
        c.y = snapPx(grp.y + off.dy);
      } else {
        c.x = snapPx(grp.x + GROUP_PAD_X + idx * 308);
        c.y = snapPx(grp.y + GROUP_PAD_TOP);
      }
    });
    memberNotes.forEach(n => {
      const off = noteOffsets[n.id];
      if (off) {
        n.x = snapPx(grp.x + off.dx);
        n.y = snapPx(grp.y + off.dy);
      }
    });
    window.fitGroupToMembers(grp, { expandOnly: true });
  }

  window.renderGroupDOM(grp);
  memberCards.forEach(c => renderCardDOM(c));
  memberNotes.forEach(n => window.renderNoteDOM(n));
  window.renderGroupJumpStrip();
  window.commitCanvasUndoSnapshot(nextCollapsed ? `Collapse “${grp.title}”` : `Expand “${grp.title}”`, collapseBefore);
  scheduleWiresRedraw();
  scheduleSaveState();
};

window.tidyCardsInsideGroup = function(groupId, style = "auto") {
  const grp = (AppState.groups || []).find(g => g.id === groupId);
  if (!grp) return;
  if (grp.locked) {
    window.pulseLockedElement(groupDOMMap.get(grp.id));
    toast(`Unlock “${grp.title}” first before rearranging folders inside`);
    return;
  }
  const tidyBefore = window.captureCanvasSnapshot();
  window.__canvasUndoSuppressDepth++;
  try {
    if (grp.collapsed) {
      window.toggleGroupCollapse(grp.id, false);
    }
    const cards = window.getGroupMemberCards(grp.id).filter(c => !c.pinned);
    if (cards.length === 0) {
      toast("Drag folders into this group first");
      return;
    }
    cards.sort((a, b) => (a.x - b.x) || (a.y - b.y));
    const cols = style === "row"
      ? cards.length
      : (style === "grid" ? Math.max(2, Math.ceil(Math.sqrt(cards.length))) : (cards.length <= 3 ? cards.length : Math.ceil(Math.sqrt(cards.length))));

    const startX = grp.x + GROUP_PAD_X;
    const startY = grp.y + GROUP_PAD_TOP;
    const colW = Math.max(...cards.map(c => c.w)) + 20;
    const rowH = Math.max(...cards.map(c => c.h)) + 20;

    cards.forEach((c, idx) => {
      c.x = snapPx(startX + (idx % cols) * colW);
      c.y = snapPx(startY + Math.floor(idx / cols) * rowH);
      const el = cardDOMMap.get(c.id);
      if (el) {
        el.style.transition = "left 220ms cubic-bezier(0.22,1,0.36,1), top 220ms cubic-bezier(0.22,1,0.36,1)";
        el.style.left = `${c.x}px`;
        el.style.top = `${c.y}px`;
        setTimeout(() => { el.style.transition = ""; scheduleWiresRedraw(); }, 235);
      }
    });

    window.fitGroupToMembers(grp, { expandOnly: false });
    window.renderGroupDOM(grp);
  } finally {
    window.__canvasUndoSuppressDepth--;
  }
  window.commitCanvasUndoSnapshot(`Tidy “${grp.title}”`, tidyBefore);
  scheduleWiresRedraw();
  scheduleSaveState();
};

window.ungroupSpatialGroup = function(groupId, alsoCloseCards = false) {
  const grp = (AppState.groups || []).find(g => g.id === groupId);
  if (!grp) return;
  const ungroupBefore = window.captureCanvasSnapshot();
  window.__canvasUndoSuppressDepth++;
  let memberCards = [];
  try {
    if (grp.collapsed) {
      window.toggleGroupCollapse(grp.id, false);
    }
    memberCards = window.getGroupMemberCards(grp.id);
    const memberNotes = window.getGroupMemberNotes(grp.id);
    memberCards.forEach(c => { c.groupId = null; });
    memberNotes.forEach(n => { n.groupId = null; });

    AppState.groups = (AppState.groups || []).filter(g => g.id !== groupId);
    if (AppState.activeGroupId === groupId) AppState.activeGroupId = null;
    const dom = groupDOMMap.get(groupId);
    if (dom) dom.remove();
    groupDOMMap.delete(groupId);

    if (alsoCloseCards && memberCards.length > 0) {
      const ids = new Set(memberCards.map(c => c.id));
      animateRemoveCardElements(ids, () => {
        renderSidebar();
        syncWatchedFolders();
        scheduleSaveState();
      });
    } else {
      memberCards.forEach(c => renderCardDOM(c));
      syncWatchedFolders();
      renderSidebar();
      scheduleWiresRedraw();
      scheduleSaveState();
    }
    window.renderGroupJumpStrip();
  } finally {
    window.__canvasUndoSuppressDepth--;
  }
  window.commitCanvasUndoSnapshot(
    alsoCloseCards ? `Close Group “${grp.title}”` : `Ungroup “${grp.title}”`,
    ungroupBefore
  );
  toast(alsoCloseCards
    ? `Closed group “${grp.title}” and its ${memberCards.length} folder${memberCards.length === 1 ? "" : "s"}`
    : `Ungrouped “${grp.title}” — folders kept open in place`);
};

window.centerOnGroup = function(groupId) {
  const grp = (AppState.groups || []).find(g => g.id === groupId);
  if (!grp) return;
  if (AppState.activePage === "studio" && window.switchToCanvasPage) {
    window.switchToCanvasPage();
  }
  AppState.activeGroupId = grp.id;
  const vp = document.getElementById("canvas-viewport");
  const pad = 72;
  const availW = Math.max(240, vp.clientWidth - pad * 2);
  const availH = Math.max(220, vp.clientHeight - pad * 2);
  let z = Math.min(1.0, Math.max(0.32, Math.min(availW / grp.w, availH / grp.h)));
  if (z > 0.88) z = 1.0;
  AppState.zoom = Math.round(z * 100) / 100;
  AppState.panX = snapPx(vp.clientWidth * 0.5 - (grp.x + grp.w * 0.5) * AppState.zoom);
  AppState.panY = snapPx(vp.clientHeight * 0.5 - (grp.y + grp.h * 0.5) * AppState.zoom);
  (AppState.groups || []).forEach(g => window.renderGroupDOM(g));
  window.renderGroupJumpStrip();
  applyViewportTransform();
  scheduleSaveState();
};

window.startGroupInlineRename = function(groupId) {
  const grp = (AppState.groups || []).find(g => g.id === groupId);
  const el = groupDOMMap.get(groupId);
  if (!grp || !el) return;
  const titleSpan = el.querySelector(".grp-title-text");
  if (!titleSpan) return;

  const inp = document.createElement("input");
  inp.type = "text";
  inp.className = "grp-title-input";
  inp.value = grp.title || "";
  inp.spellcheck = false;
  titleSpan.replaceWith(inp);
  inp.focus();
  inp.select();

  let done = false;
  const renameGrpBefore = window.captureCanvasSnapshot();
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit && inp.value.trim()) {
      grp.title = inp.value.trim();
    }
    window.renderGroupDOM(grp);
    window.renderGroupJumpStrip();
    window.commitCanvasUndoSnapshot(`Rename Group to “${grp.title}”`, renameGrpBefore);
    scheduleSaveState();
  };
  inp.addEventListener("mousedown", (e) => e.stopPropagation());
  inp.addEventListener("click", (e) => e.stopPropagation());
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  inp.addEventListener("blur", () => finish(true));
};

window.renderGroupJumpStrip = function() {
  const strip = document.getElementById("group-jump-strip");
  if (!strip) return;
  const groups = AppState.groups || [];
  if (groups.length === 0) {
    strip.classList.add("hidden");
    strip.innerHTML = "";
    return;
  }
  strip.classList.remove("hidden");
  strip.innerHTML = `<span class="gjs-kicker">GROUPS</span>` + groups.map(g => {
    const cnt = window.getGroupMemberCards(g.id).length;
    const isAct = AppState.activeGroupId === g.id;
    return `
      <button type="button" class="gjs-chip${isAct ? " active" : ""}${g.locked ? " locked" : ""}" data-jump-grp="${escapeHTML(g.id)}" title="Click to focus “${escapeHTML(g.title)}” (${cnt} folder${cnt === 1 ? "" : "s"})${g.locked ? " · Locked in Spot" : ""}">
        <span class="gjs-dot" style="background:${escapeHTML(g.color || "#38bdf8")}"></span>
        <span class="gjs-title">${escapeHTML(g.title || "Group")}</span>
        <span class="gjs-cnt">${cnt}</span>
        ${g.locked ? `<span class="gjs-lock" title="Locked in Spot">🔒</span>` : ""}
        ${g.collapsed ? `<span class="gjs-fold" title="Collapsed">▸</span>` : ""}
      </button>
    `;
  }).join("");

  strip.querySelectorAll("[data-jump-grp]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      window.centerOnGroup(btn.dataset.jumpGrp);
    });
    btn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const grp = (AppState.groups || []).find(x => x.id === btn.dataset.jumpGrp);
      if (grp && window.showGroupContextMenu) window.showGroupContextMenu(e.clientX, e.clientY, grp);
    });
  });
};

window.renderGroupDOM = function(group) {
  if (!AppState.groups || !AppState.groups.some(x => x.id === group.id)) return;
  const layer = document.getElementById("groups-layer");
  if (!layer) return;

  let el = groupDOMMap.get(group.id);
  if (el && el.querySelector(".grp-title-input") && el.contains(document.activeElement)) {
    return;
  }

  const isNew = !el || !el.isConnected;
  if (isNew) {
    el = document.createElement("div");
    el.dataset.groupId = group.id;
    layer.appendChild(el);
    groupDOMMap.set(group.id, el);
  }

  const col = group.color || "#38bdf8";
  const members = window.getGroupMemberCards(group.id);
  const memberNotes = window.getGroupMemberNotes(group.id);
  const hasMembers = (members.length + memberNotes.length) > 0;

  if (!group.collapsed) {
    window.computeGroupContourGeometry(group);
  }

  const fullCountText = members.length === 0
    ? "Empty"
    : `${members.length} folder${members.length === 1 ? "" : "s"}`;
  const shortCountText = members.length === 0 ? "0" : `${members.length}`;
  const effectiveHdrW = group.collapsed ? 324 : (hasMembers ? (group._hdrW || group.w || 340) : (group.w || 560));
  const isCompactHdr = !group.collapsed && effectiveHdrW < 340;
  const countText = isCompactHdr ? shortCountText : fullCountText;
  const isAct = AppState.activeGroupId === group.id;

  el.className = "spatial-group-frame" +
    (hasMembers && !group.collapsed ? " is-dynamic-contour" : " is-box-frame") +
    (group.locked ? " is-locked" : "") +
    (group.collapsed ? " is-collapsed" : "") +
    (isAct ? " is-active-group" : "");
  el.style.left = `${snapPx(group.x)}px`;
  el.style.top = `${snapPx(group.y)}px`;
  el.style.width = `${snapPx(group.collapsed ? 324 : (group.w || 560))}px`;
  el.style.height = `${snapPx(group.collapsed ? 48 : (group.h || 380))}px`;
  el.style.setProperty("--grp-accent", col);
  el.style.setProperty("--grp-tint", hexToRgba(col, 0.11));
  el.style.setProperty("--grp-border", hexToRgba(col, group.locked ? 0.68 : 0.48));

  const pathD = (!group.collapsed && group._contourPathD) ? group._contourPathD : "";
  const hdrStyle = (!group.collapsed && hasMembers)
    ? `style="left:${group._hdrRelX || 0}px;top:${group._hdrRelY || 0}px;width:${effectiveHdrW}px"`
    : "";

  const contourBackdropHTML = !group.collapsed ? `
    <div class="group-glass-backdrop" style="clip-path:path(&quot;${pathD}&quot;);-webkit-clip-path:path(&quot;${pathD}&quot;)"></div>
    <svg class="group-shape-svg" viewBox="0 0 ${Math.max(1, Math.round(group.w || 560))} ${Math.max(1, Math.round(group.h || 380))}" preserveAspectRatio="none">
      <path class="group-shape-shadow" d="${pathD}" transform="translate(5, 5)" />
      <path class="group-shape-fill" d="${pathD}" />
    </svg>
  ` : "";

  el.innerHTML = `
    ${contourBackdropHTML}
    <div class="group-header-bar${isCompactHdr ? " is-compact-hdr" : ""}" ${hdrStyle} title="${group.locked ? "Locked in Spot — Click 🔒 to unlock movement" : "Drag to move group together · Double-click title to rename · Click color dot for palette"}">
      <div class="grp-hdr-left">
        <button type="button" class="grp-collapse-btn" title="${group.collapsed ? "Expand Group Folders" : "Collapse Group into Summary Pill"}">${group.collapsed ? "▸" : "▾"}</button>
        <button type="button" class="grp-color-pip-btn" style="background:${escapeHTML(col)}" title="Change Group Color" aria-label="Change Group Color"></button>
        <span class="grp-title-text" title="${escapeHTML(group.title || "Group")} — Double-click to rename">${escapeHTML(group.title || "Group")}</span>
        <span class="grp-count-pill" data-full-count="${escapeHTML(fullCountText)}" data-short-count="${escapeHTML(shortCountText)}" title="${escapeHTML(fullCountText)}">${escapeHTML(countText)}</span>
      </div>
      <div class="grp-hdr-right">
        ${(!group.collapsed && !group.locked && members.length > 0) ? `
          <button type="button" class="grp-icon-btn grp-tidy-btn" title="Tidy & Align Folders Inside Group">${CanopyIcons.tidyGroup}</button>
        ` : ""}
        <button type="button" class="grp-lock-btn${group.locked ? " locked" : ""}" title="${group.locked ? "Group Locked in Spot — Click to Unlock Movement (⇧⌘L)" : "Lock Group in Spot so It Never Drifts or Moves (⇧⌘L)"}">
          <span class="grp-lock-ico">${group.locked ? CanopyIcons.lockClosed : CanopyIcons.lockOpen}</span>
          <span class="grp-lock-lbl">${group.locked ? "Locked" : "Lock"}</span>
        </button>
        <button type="button" class="grp-ungroup-btn" title="Ungroup (keeps folders open in place · Shift-Click closes group & folders)">×</button>
      </div>
    </div>
    ${(!group.collapsed && !hasMembers) ? `<div class="group-empty-drop-hint">Drop folder cards here to bind them to “${escapeHTML(group.title)}”</div>` : ""}
    ${(!group.collapsed && !group.locked && !hasMembers) ? `<div class="group-resizer" title="Drag to resize empty group zone"></div>` : ""}
  `;

  el.querySelector(".grp-collapse-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.toggleGroupCollapse(group.id);
  });

  el.querySelector(".grp-color-pip-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (window.openGroupColorPopover) {
      window.openGroupColorPopover(e.currentTarget, group);
    } else if (window.showGroupContextMenu) {
      const r = e.currentTarget.getBoundingClientRect();
      window.showGroupContextMenu(r.left, r.bottom + 6, group);
    }
  });

  el.querySelector(".grp-title-text")?.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    window.startGroupInlineRename(group.id);
  });

  el.querySelector(".grp-tidy-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.tidyCardsInsideGroup(group.id, "auto");
  });

  el.querySelector(".grp-lock-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.toggleGroupLock(group.id);
  });

  el.querySelector(".grp-ungroup-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.ungroupSpatialGroup(group.id, !!e.shiftKey);
  });

  if (isNew) {
    el.addEventListener("dblclick", (e) => {
      if (e.target.closest("button, input, .grp-title-text")) return;
      if (e.target.closest(".group-header-bar")) {
        e.stopPropagation();
        window.centerOnGroup(group.id);
      }
    });

    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      AppState.activeGroupId = group.id;
      if (window.showGroupContextMenu) window.showGroupContextMenu(e.clientX, e.clientY, group);
    });

    el.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || e.target.closest("button, input")) return;
      window.deactivateAllNotes();
      AppState.activeGroupId = group.id;
      (AppState.groups || []).forEach(g => {
        groupDOMMap.get(g.id)?.classList.toggle("is-active-group", g.id === group.id);
      });
      window.renderGroupJumpStrip();

      // Resizer handle
      if (e.target.closest(".group-resizer")) {
        e.stopPropagation();
        e.preventDefault();
        if (AppState.canvasLocked || group.locked || group.collapsed) {
          window.pulseLockedElement(el);
          return;
        }
        const startX = e.clientX, startY = e.clientY;
        const origW = group.w, origH = group.h;
        const grpResizeBefore = window.captureCanvasSnapshot();
        const onMove = (ev) => {
          group.w = snapPx(Math.max(340, origW + (ev.clientX - startX) / AppState.zoom));
          group.h = snapPx(Math.max(210, origH + (ev.clientY - startY) / AppState.zoom));
          group.savedW = group.w;
          group.savedH = group.h;
          window.updateGroupContourLive(group);
          scheduleWiresRedraw();
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          // Capture any ungrouped unlocked cards newly enclosed by resizing the group frame
          let captured = 0;
          for (const c of AppState.cards) {
            if (!c.groupId && !c.pinned && window.rectCenterInsideGroup(c, group)) {
              c.groupId = group.id;
              captured++;
            }
          }
          for (const n of (AppState.notes || [])) {
            if (!n.groupId && window.rectCenterInsideGroup(n, group)) {
              n.groupId = group.id;
            }
          }
          if (captured > 0) {
            window.fitGroupToMembers(group, { expandOnly: true });
            toast(`Added ${captured} folder${captured === 1 ? "" : "s"} to “${group.title}”`);
          }
          window.renderGroupDOM(group);
          window.renderGroupJumpStrip();
          window.commitCanvasUndoSnapshot(`Resize Group “${group.title}”`, grpResizeBefore);
          scheduleSaveState();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        return;
      }

      // Dragging group header or group backdrop moves the group + ALL member folders & notes together at 120fps!
      e.stopPropagation();
      if (AppState.canvasLocked) {
        toast("Canvas movement is locked (press ⌘L to unlock)");
        return;
      }
      if (group.locked) {
        window.pulseLockedElement(el);
        toast(`“${group.title}” is locked in spot — click 🔒 on the group header to move it`);
        return;
      }

      const startX = e.clientX;
      const startY = e.clientY;
      const origGroupX = group.x;
      const origGroupY = group.y;
      const grpMoveBefore = window.captureCanvasSnapshot();
      const memberCards = window.getGroupMemberCards(group.id);
      const memberNotes = window.getGroupMemberNotes(group.id);
      const movingCardIdSet = new Set(memberCards.map(c => c.id));
      const cardOrigs = memberCards.map(c => ({ c, x: c.x, y: c.y }));
      const noteOrigs = memberNotes.map(n => ({ n, x: n.x, y: n.y }));

      const onMove = (ev) => {
        const rawDx = (ev.clientX - startX) / AppState.zoom;
        const rawDy = (ev.clientY - startY) / AppState.zoom;
        const snapped = window.computeMagneticSnap(
          origGroupX + rawDx,
          origGroupY + rawDy,
          group.w,
          group.collapsed ? 48 : group.h,
          movingCardIdSet,
          group.id,
          ev.altKey
        );
        const dx = snapped.x - origGroupX;
        const dy = snapped.y - origGroupY;

        group.x = snapped.x;
        group.y = snapped.y;
        el.style.left = `${group.x}px`;
        el.style.top = `${group.y}px`;

        for (const item of cardOrigs) {
          item.c.x = snapPx(item.x + dx);
          item.c.y = snapPx(item.y + dy);
          const dom = cardDOMMap.get(item.c.id);
          if (dom) {
            dom.style.left = `${item.c.x}px`;
            dom.style.top = `${item.c.y}px`;
          }
        }
        for (const item of noteOrigs) {
          item.n.x = snapPx(item.x + dx);
          item.n.y = snapPx(item.y + dy);
          const dom = noteDOMMap.get(item.n.id);
          if (dom) {
            dom.style.left = `${item.n.x}px`;
            dom.style.top = `${item.n.y}px`;
          }
        }
        scheduleWiresRedraw();
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.clearSnapGuides();
        if (!group.collapsed) {
          window.computeGroupContourGeometry(group);
        }
        window.commitCanvasUndoSnapshot(`Move Group “${group.title}”`, grpMoveBefore);
        scheduleSaveState();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }
};
