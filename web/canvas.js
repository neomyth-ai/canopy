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
    stack: '"Avenir Next", "Avenir", -apple-system, BlinkMacSystemFont, sans-serif'
  },
  "rounded": {
    id: "rounded",
    name: "SF Rounded",
    shortName: "Rounded",
    sub: "Apple Optical Rounded",
    defaultForTheme: "glassmorphism",
    defaultForLabel: "Glass Default",
    stack: 'ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, sans-serif'
  },
  "swiss": {
    id: "swiss",
    name: "Helvetica Neue",
    shortName: "Swiss",
    sub: "Swiss Neo-Grotesque",
    defaultForTheme: "bento",
    defaultForLabel: "Bento Default",
    stack: '"Helvetica Neue", Helvetica, -apple-system, Arial, sans-serif'
  },
  "mono": {
    id: "mono",
    name: "SF Mono",
    shortName: "SF Mono",
    sub: "Technical Brutalist",
    defaultForTheme: "neobrutalism",
    defaultForLabel: "Brutal Default",
    stack: 'ui-monospace, "SF Mono", Menlo, Monaco, monospace'
  },
  "editorial": {
    id: "editorial",
    name: "New York Serif",
    shortName: "New York",
    sub: "Editorial Cinema Serif",
    defaultForTheme: "cinema",
    defaultForLabel: "Cinema Default",
    stack: 'ui-serif, "New York", Charter, "Iowan Old Style", Georgia, serif'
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

window.CanopyBridge = {
  async call(cmd, args = {}) {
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
  folderViews: [],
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
  updateStatus: { currentVersion: "2.6.0", available: false, latestVersion: "2.6.0", repo: "neomyth-ai/canopy", state: "idle", progress: 0, message: "" },

  cards: [],
  notes: [],
  scratchCards: [],
  scratchNotes: [],
  activeCardId: null,
  selectedPaths: new Set(),
  lastClickedPath: null,
  panX: 32,
  panY: 28,
  zoom: 1.0
};

const cardDOMMap = new Map();
const noteDOMMap = new Map();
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
  if (bUp) bUp.disabled = !active || active.isVirtual || active.path === "/";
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
  if (!active || active.isVirtual || active.path === "/") return;
  if (active.parentId) {
    const pCard = AppState.cards.find(c => c.id === active.parentId);
    if (pCard) {
      window.setActiveCard(pCard.id);
      if (!AppState.canvasLocked) window.ensureCardVisible(pCard);
      return;
    }
  }
  const parentPath = active.path.split("/").slice(0, -1).join("/") || "/";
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
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 220ms ease";
    setTimeout(() => el.remove(), 240);
  }, 2800);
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
    x: Math.round(n.x),
    y: Math.round(n.y),
    w: Math.round(n.w),
    h: Math.round(n.h)
  }));
}

function serializeActiveWorkspace() {
  const serializedCards = serializeCardArray();
  const serializedNotes = serializeNoteArray();
  const ws = AppState.workspaces.find(w => w.id === AppState.activeWorkspaceId);
  if (!ws) {
    AppState.scratchCards = serializedCards;
    AppState.scratchNotes = serializedNotes;
    return;
  }
  ws.panX = snapPx(AppState.panX);
  ws.panY = snapPx(AppState.panY);
  ws.zoom = AppState.zoom;
  ws.layoutMode = AppState.layoutMode;
  ws.activeCardId = AppState.activeCardId;
  ws.cards = serializedCards;
  ws.notes = serializedNotes;
}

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
      scratchPanX: snapPx(AppState.panX),
      scratchPanY: snapPx(AppState.panY),
      scratchZoom: AppState.zoom,
      wireStyle: AppState.wireStyle || "metro",
      canvasSurface: AppState.canvasSurface || "crosshairs",
      folderViews: AppState.folderViews,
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
  AppState.selectedPaths.clear();
  AppState.cards = [];
  AppState.notes = [];
  AppState.scratchCards = [];
  AppState.scratchNotes = [];
  AppState.panX = 32;
  AppState.panY = 28;
  AppState.zoom = 1.0;

  cardDOMMap.clear();
  noteDOMMap.clear();
  const layer = document.getElementById("cards-layer");
  if (layer) layer.innerHTML = "";
  const bar = document.getElementById("breadcrumb-bar");
  if (bar) bar.innerHTML = `<span id="active-root-title" class="tb-title">Canopy</span>`;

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
    AppState.cards.forEach(c => renderCardDOM(c));
    (AppState.notes || []).forEach(n => window.renderNoteDOM(n));
    renderSidebar();
  } else {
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
  const parts = [];

  for (const child of AppState.cards) {
    if (!child.parentId) continue;
    const parent = byId.get(child.parentId);
    if (!parent) continue;

    let anchorY = parent.y + 52;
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

    const childHeaderY = child.y + 22;
    let x1, y1, x2, y2, c1x, c1y, c2x, c2y;

    if (child.x >= parent.x + parent.w * 0.48) {
      x1 = parent.x + parent.w;
      y1 = anchorY;
      x2 = child.x;
      y2 = childHeaderY;
      const dx = Math.max(48, Math.abs(x2 - x1) * 0.48);
      c1x = x1 + dx; c1y = y1;
      c2x = x2 - dx; c2y = y2;
    } else if (child.x + child.w <= parent.x + parent.w * 0.35) {
      x1 = parent.x;
      y1 = anchorY;
      x2 = child.x + child.w;
      y2 = childHeaderY;
      const dx = Math.max(48, Math.abs(x2 - x1) * 0.48);
      c1x = x1 - dx; c1y = y1;
      c2x = x2 + dx; c2y = y2;
    } else {
      x1 = parent.x;
      y1 = anchorY;
      x2 = child.x;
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
  for (const c of AppState.cards) {
    minX = Math.min(minX, c.x - 40);
    minY = Math.min(minY, c.y - 40);
    maxX = Math.max(maxX, c.x + c.w + 40);
    maxY = Math.max(maxY, c.y + c.h + 40);
  }
  for (const n of (AppState.notes || [])) {
    minX = Math.min(minX, n.x - 40);
    minY = Math.min(minY, n.y - 40);
    maxX = Math.max(maxX, n.x + n.w + 40);
    maxY = Math.max(maxY, n.y + n.h + 40);
  }
  return { minX, minY, maxX, maxY, viewLeft, viewTop, viewW: vw / AppState.zoom, viewH: vh / AppState.zoom };
}

function drawMinimap() {
  const wrap = document.getElementById("minimap-container");
  if (!AppState.showMinimap || (AppState.cards.length === 0 && (!AppState.notes || AppState.notes.length === 0))) {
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
  for (const n of (AppState.notes || [])) {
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

  // 2. Folder Views
  const fvBox = document.getElementById("sb-folder-views");
  fvBox.innerHTML = "";
  AppState.folderViews.forEach(fv => {
    const activeC = openByPath.get(fv.path);
    const row = document.createElement("div");
    row.className = "sb-item" + (activeC ? " on-canvas" : "");
    if (activeC) {
      const col = resolveCardColor(activeC, byId);
      row.style.setProperty("--sb-accent", col);
      row.style.setProperty("--sb-tint", hexToRgba(col, 0.16));
    }
    const iconHTML = fv.icon
      ? `<span class="sb-emoji">${escapeHTML(fv.icon)}</span>`
      : `<span class="sb-icon" style="color:${fv.color || "#38bdf8"}">${CanopyIcons.folderFill}</span>`;
    row.innerHTML = `
      ${iconHTML}
      <span class="sb-label" title="${escapeHTML(fv.path)}">${escapeHTML(fv.name)}</span>
      <button class="sb-mini-btn fv-del" title="Remove Saved Folder View">×</button>
    `;
    row.addEventListener("click", async (e) => {
      if (e.target.closest(".fv-del")) {
        e.stopPropagation();
        AppState.folderViews = AppState.folderViews.filter(x => x.id !== fv.id);
        renderSidebar();
        scheduleSaveState();
        return;
      }
      triggerSidebarClickBounce(row);
      const card = await window.openOrFocusRootCard(fv.path, fv.name, fv.color);
      if (card && fv.preset) {
        const [sb, dir, gb] = fv.preset.split(":");
        card.sortBy = sb || "name";
        card.sortAsc = dir !== "desc";
        card.groupBy = gb || "none";
        card.entries = sortEntries(card.entries || [], card.sortBy, card.sortAsc);
        renderCardDOM(card);
        scheduleSaveState();
      }
    });
    fvBox.appendChild(row);
  });

  // 3. Favorites (Built-in + User-Pinned Custom Finder Favorites!) & 4. Locations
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
    } else if (!card.isVirtual && card.path && card.path !== "/") {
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

window.loadCardDirectory = async function(card, expectedGen) {
  const existingEl = cardDOMMap.get(card.id);
  const activeRenameInput = existingEl ? existingEl.querySelector(".inline-rename-input") : null;
  if (activeRenameInput && document.activeElement === activeRenameInput) return;

  const res = await CanopyBridge.call("listDir", {
    path: card.path,
    showHidden: AppState.showHidden,
    calculateSizes: !!AppState.calculateSizes
  });
  if (expectedGen !== undefined && expectedGen !== workspaceSwitchGen) return;
  if (!AppState.cards.some(x => x.id === card.id)) return;

  if (res.isMissing && card.parentId && typeof window.closeCardBranch === "function") {
    window.closeCardBranch(card.id);
    return;
  }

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
  renderCardDOM(card);
  syncWatchedFolders();
};

function syncWatchedFolders() {
  document.getElementById("empty-canvas-hint").classList.toggle("hidden", AppState.cards.length > 0 || (AppState.notes && AppState.notes.length > 0));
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
  el.classList.toggle("focused", card.id === AppState.activeCardId);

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
      const thumbVer = `${Math.floor(e.mtime || 0)}_${e.size || 0}`;
      const thumbHTML = canThumb
        ? `<img class="grid-thumb" loading="lazy" decoding="async" src="canopy-thumb://icon?path=${encodeURIComponent(e.path)}&size=144&v=${thumbVer}" alt="" />`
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
      if (AppState.canvasLocked) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const moveSubtree = e.shiftKey ? collectSubtreeCards(card.id) : [card];
      const origPositions = moveSubtree.map(c => ({ c, x: c.x, y: c.y }));

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / AppState.zoom;
        const dy = (ev.clientY - startY) / AppState.zoom;
        for (const item of origPositions) {
          item.c.x = snapPx(item.x + dx);
          item.c.y = snapPx(item.y + dy);
          const dom = cardDOMMap.get(item.c.id);
          if (dom) {
            dom.style.left = `${item.c.x}px`;
            dom.style.top = `${item.c.y}px`;
          }
        }
        scheduleWiresRedraw();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        scheduleSaveState();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      return;
    }

    if (e.target.closest(".card-resizer") && e.button === 0) {
      e.stopPropagation();
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = el.offsetWidth;
      const origH = card.h;
      const onMove = (ev) => {
        card.w = snapPx(Math.max(228, origW + (ev.clientX - startX) / AppState.zoom));
        card.h = snapPx(Math.max(136, origH + (ev.clientY - startY) / AppState.zoom));
        el.style.width = `${card.w}px`;
        el.style.height = `${card.h}px`;
        scheduleWiresRedraw();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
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
      const col = sortBtn.dataset.sort;
      if (card.sortBy === col) card.sortAsc = !card.sortAsc;
      else { card.sortBy = col; card.sortAsc = (col === "name" || col === "kind"); }
      card.entries = sortEntries(card.entries || [], card.sortBy, card.sortAsc);
      renderCardDOM(card);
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
  const boxes = [...AppState.cards, ...(AppState.notes || [])];
  for (let attempt = 0; attempt < 24; attempt++) {
    const hit = boxes.find(c =>
      x < c.x + c.w + 20 &&
      x + w + 20 > c.x &&
      y < c.y + c.h + 20 &&
      y + h + 20 > c.y
    );
    if (!hit) return { x, y };
    y = snapPx(hit.y + hit.h + 24);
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

  let prefX = parentCard.x + parentCard.w + 62;
  let prefY = parentCard.y;
  if (AppState.layoutMode === "down") {
    prefX = parentCard.x;
    prefY = parentCard.y + parentCard.h + 52;
  } else {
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
  await loadCardDirectory(child, workspaceSwitchGen);
  scheduleSaveState();
  return child;
};

function animateRemoveCardElements(idsToRemove, onComplete) {
  const els = [];
  for (const id of idsToRemove) {
    const dom = cardDOMMap.get(id);
    if (dom) {
      dom.classList.add("closing");
      els.push(dom);
    }
    cardDOMMap.delete(id);
  }
  AppState.cards = AppState.cards.filter(c => !idsToRemove.has(c.id));
  scheduleWiresRedraw();
  setTimeout(() => {
    els.forEach(e => e.remove());
    if (onComplete) onComplete();
  }, 165);
}

window.closeSingleCard = function(cardId) {
  const card = AppState.cards.find(c => c.id === cardId);
  if (!card) return;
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
};

window.closeCardBranch = function(rootId) {
  const subtree = collectSubtreeCards(rootId);
  const removeIds = new Set(subtree.map(c => c.id));
  const rootCard = AppState.cards.find(c => c.id === rootId);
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
};

function pushHistory(path, name) {
  if (!path || path.startsWith("__")) return;
  AppState.history = [{ path, name, ts: Date.now() }, ...AppState.history.filter(h => h.path !== path)].slice(0, 25);
}

/* ==================== 4 AUTO-LAYOUT ALGORITHMS ==================== */
window.applyAutoLayout = function(mode) {
  AppState.layoutMode = mode;
  ["right", "down", "radial", "grid"].forEach(m => {
    document.getElementById(`btn-layout-${m}`).classList.toggle("active", m === mode);
  });
  if (AppState.cards.length === 0) return;

  const childrenMap = new Map();
  const byId = new Map(AppState.cards.map(c => [c.id, c]));
  const roots = [];
  for (const c of AppState.cards) {
    if (!c.parentId || !byId.has(c.parentId)) roots.push(c);
    else {
      if (!childrenMap.has(c.parentId)) childrenMap.set(c.parentId, []);
      childrenMap.get(c.parentId).push(c);
    }
  }

  if (mode === "right") {
    let cursorY = 28;
    const gapX = 66;
    const gapY = 26;
    const layoutTreeRight = (node, depth, startY) => {
      node.x = snapPx(30 + depth * (296 + gapX));
      const kids = childrenMap.get(node.id) || [];
      if (kids.length === 0) {
        node.y = snapPx(startY);
        return startY + node.h + gapY;
      }
      let childY = startY;
      for (const k of kids) childY = layoutTreeRight(k, depth + 1, childY);
      node.y = snapPx(Math.max(startY, (kids[0].y + kids[kids.length - 1].y) * 0.5));
      return Math.max(childY, node.y + node.h + gapY);
    };
    for (const r of roots) cursorY = layoutTreeRight(r, 0, cursorY) + 22;
  } else if (mode === "down") {
    let cursorX = 30;
    const gapX = 32;
    const gapY = 60;
    const layoutTreeDown = (node, depth, startX) => {
      node.y = snapPx(28 + depth * (340 + gapY));
      const kids = childrenMap.get(node.id) || [];
      if (kids.length === 0) {
        node.x = snapPx(startX);
        return startX + node.w + gapX;
      }
      let childX = startX;
      for (const k of kids) childX = layoutTreeDown(k, depth + 1, childX);
      node.x = snapPx((kids[0].x + kids[kids.length - 1].x) * 0.5);
      return Math.max(childX, node.x + node.w + gapX);
    };
    for (const r of roots) cursorX = layoutTreeDown(r, 0, cursorX) + 28;
  } else if (mode === "radial") {
    let centerX = 540, centerY = 450;
    roots.forEach((root, rIdx) => {
      const cx = centerX + rIdx * 1080;
      const cy = centerY;
      root.x = snapPx(cx - root.w * 0.5);
      root.y = snapPx(cy - root.h * 0.5);
      let ring = childrenMap.get(root.id) || [];
      let radius = 440;
      while (ring.length > 0) {
        ring.forEach((node, i) => {
          const angle = (2 * Math.PI * i) / ring.length - Math.PI * 0.5;
          node.x = snapPx(cx + Math.cos(angle) * radius - node.w * 0.5);
          node.y = snapPx(cy + Math.sin(angle) * (radius * 0.85) - node.h * 0.5);
        });
        const nextRing = [];
        ring.forEach(n => (childrenMap.get(n.id) || []).forEach(ch => nextRing.push(ch)));
        ring = nextRing;
        radius += 400;
      }
    });
  } else if (mode === "grid") {
    const cols = Math.max(2, Math.ceil(Math.sqrt(AppState.cards.length)));
    AppState.cards.forEach((c, idx) => {
      c.x = snapPx(30 + (idx % cols) * 326);
      c.y = snapPx(28 + Math.floor(idx / cols) * 370);
    });
  }

  for (const c of AppState.cards) {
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
  if (AppState.cards.length === 0 && (!AppState.notes || AppState.notes.length === 0)) {
    AppState.panX = 32;
    AppState.panY = 28;
    AppState.zoom = 1.0;
    applyViewportTransform();
    return;
  }
  const vp = document.getElementById("canvas-viewport");
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of AppState.cards) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + c.h);
  }
  for (const n of (AppState.notes || [])) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  const pad = 44;
  const availW = Math.max(200, vp.clientWidth - pad * 2);
  const availH = Math.max(200, vp.clientHeight - pad * 2);
  let z = Math.min(1.0, Math.max(0.28, Math.min(availW / (maxX - minX), availH / (maxY - minY))));
  // Snap close-to-1.0 fits cleanly to 1.0 for 100% Retina crispness
  if (z > 0.88) z = 1.0;
  AppState.zoom = Math.round(z * 100) / 100;
  AppState.panX = snapPx((vp.clientWidth - (maxX - minX) * AppState.zoom) * 0.5 - minX * AppState.zoom);
  AppState.panY = snapPx((vp.clientHeight - (maxY - minY) * AppState.zoom) * 0.5 - minY * AppState.zoom);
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
  el.className = "spatial-note-card" + (isZone ? " zone-mode" : "");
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
    note.style = note.style === "zone" ? "note" : "zone";
    if (note.style === "zone" && note.w < 340) { note.w = 380; note.h = 128; }
    window.renderNoteDOM(note);
    scheduleWiresRedraw();
    scheduleSaveState();
  });

  el.querySelectorAll("[data-ncol]").forEach(b => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      note.color = b.dataset.ncol;
      el.style.setProperty("--note-accent", note.color);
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

  const activateNoteForEditing = (targetInp) => {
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
  });

  if (isNew) {
    el.addEventListener("mousedown", (e) => {
      const hdr = e.target.closest(".note-hdr");
      if (hdr && !e.target.closest("button") && e.button === 0) {
        e.stopPropagation();
        if (AppState.canvasLocked) return;
        const startX = e.clientX, startY = e.clientY;
        const origX = note.x, origY = note.y;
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
          scheduleSaveState();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      } else if (e.target.closest(".card-resizer") && e.button === 0) {
        e.stopPropagation();
        e.preventDefault();
        const startX = e.clientX, startY = e.clientY;
        const origW = el.offsetWidth, origH = el.offsetHeight;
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
          scheduleSaveState();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      }
    });
  }
};

window.addSpatialNote = function(opts = {}) {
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
  return note;
};

window.removeSpatialNote = function(noteId) {
  AppState.notes = (AppState.notes || []).filter(n => n.id !== noteId);
  const el = noteDOMMap.get(noteId);
  if (el) el.remove();
  noteDOMMap.delete(noteId);
  document.getElementById("empty-canvas-hint").classList.toggle("hidden", AppState.cards.length > 0 || AppState.notes.length > 0);
  renderSidebar();
  scheduleWiresRedraw();
  scheduleSaveState();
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
    AppState.selectedPaths.clear();
    cardDOMMap.clear();
    noteDOMMap.clear();
    const layer = document.getElementById("cards-layer");
    if (layer) layer.innerHTML = "";
    AppState.cards = (AppState.scratchCards || []).map(c => ({ ...c, isLoading: true, entries: [] }));
    AppState.notes = (AppState.scratchNotes || []).map(n => ({ ...n }));
    AppState.activeCardId = (AppState.cards[0] && AppState.cards[0].id) || null;
    for (const n of AppState.notes) window.renderNoteDOM(n);
    for (const c of AppState.cards) renderCardDOM(c);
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
  AppState.panX = snapPx(ws.panX ?? 32);
  AppState.panY = snapPx(ws.panY ?? 24);
  AppState.zoom = ws.zoom ?? 1.0;
  AppState.layoutMode = ws.layoutMode || "right";
  AppState.selectedPaths.clear();

  cardDOMMap.clear();
  noteDOMMap.clear();
  const layer = document.getElementById("cards-layer");
  if (layer) layer.innerHTML = "";

  AppState.cards = (ws.cards || []).map(c => ({ ...c, isLoading: true, entries: [] }));
  AppState.notes = (ws.notes || []).map(n => ({ ...n }));
  AppState.activeCardId = ws.activeCardId || (AppState.cards[0] && AppState.cards[0].id) || null;

  ["right", "down", "radial", "grid"].forEach(m => {
    document.getElementById(`btn-layout-${m}`).classList.toggle("active", m === AppState.layoutMode);
  });

  for (const n of AppState.notes) window.renderNoteDOM(n);
  for (const c of AppState.cards) renderCardDOM(c);
  if (AppState.activeCardId) setActiveCard(AppState.activeCardId);

  applyViewportTransform();
  renderSidebar();
  syncWatchedFolders();

  await Promise.all(AppState.cards.map(c => loadCardDirectory(c, myGen)));
  if (myGen !== workspaceSwitchGen) return;
  if (AppState.activeCardId) setActiveCard(AppState.activeCardId);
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
    summary.textContent = "Space: Quick Look · ⌘L: Lock Canvas · Drag: Move to Finder & Apps · ⌥Drag: Copy";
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

window.bootstrapCanopy = async function() {
  const logoSlot = document.getElementById("brand-logo-slot");
  if (logoSlot) logoSlot.innerHTML = CanopyIcons.canopyLogo;
  const updLogoSlot = document.getElementById("update-popup-logo-slot");
  if (updLogoSlot) updLogoSlot.innerHTML = CanopyIcons.canopyLogo;

  const iconMap = {
    "btn-collapse-sidebar": "sidebar",
    "btn-expand-sidebar": "sidebar",
    "btn-nav-back": "chevLeft",
    "btn-nav-fwd": "chevRight",
    "btn-nav-enclosing": "folderUp",
    "icon-canvas-lock-slot": "lockOpen",
    "icon-top-studio": "commandCenter",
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
  AppState.isTestBuild = !!boot.isTestBuild;
  AppState.sidebar = boot.sidebar || AppState.sidebar;
  if (boot.indexStatus) window.updateIndexStatusBar(boot.indexStatus);
  if (boot.updateStatus) AppState.updateStatus = { ...AppState.updateStatus, ...boot.updateStatus };
  if (AppState.isTestBuild) {
    const lockup = document.querySelector(".brand-lockup");
    if (lockup && !lockup.querySelector(".brand-test-badge")) {
      const badge = document.createElement("span");
      badge.className = "brand-test-badge";
      badge.title = "Local Studio Test Build — Isolated workspaces-test.json · GitHub pinned at v2.4.0";
      badge.textContent = "TEST";
      lockup.appendChild(badge);
    }
    const editionPill = document.querySelector(".unlocked-pill");
    if (editionPill) {
      const ver = (AppState.updateStatus && AppState.updateStatus.currentVersion) || "2.6.0-test";
      editionPill.textContent = `Local Studio Test · v${String(ver).replace(/^v/i, "")}`;
      editionPill.classList.add("is-test-build");
      editionPill.title = "Local test build on studio-test branch — GitHub stays live at v2.4.0";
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
    AppState.wireStyle = saved.wireStyle || "metro";
    AppState.canvasSurface = saved.canvasSurface || "crosshairs";
    if (!AppState.activeWorkspaceId) {
      AppState.panX = snapPx(saved.scratchPanX ?? 32);
      AppState.panY = snapPx(saved.scratchPanY ?? 28);
      AppState.zoom = saved.scratchZoom || 1.0;
    }

    const seenFV = new Set();
    AppState.folderViews = (saved.folderViews || []).filter(fv => {
      const key = `${fv.path}::${fv.preset || ""}`;
      if (seenFV.has(key)) return false;
      seenFV.add(key);
      return true;
    });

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

  if (window.location.hash.startsWith("#showcase=")) {
    const outDir = decodeURIComponent(window.location.hash.slice("#showcase=".length));
    setTimeout(() => window.runCanopyShowcaseCapture && window.runCanopyShowcaseCapture(outDir), 550);
  } else if (window.location.hash === "#selftest") {
    setTimeout(() => window.runCanopySelfTest && window.runCanopySelfTest(), 650);
  } else if ((AppState.onboardingSeenVersion || 0) < 1) {
    setTimeout(() => {
      if (typeof window.startCanopyInteractiveTour === "function") {
        window.startCanopyInteractiveTour(0);
      }
    }, 520);
  }
};
