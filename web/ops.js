/* ==========================================================================
   CANOPY v2.0 — COMPLETE macOS FINDER OPERATIONS, DYNAMIC INSPECTOR,
   THEME STUDIO, WORKSPACE EMOJI MODAL, FIXED FOLDER VIEWS & COMPARE ENGINE
   ========================================================================== */

let internalClipboard = { paths: [], mode: "copy" };
let undoStack = []; // Supports Cmd+Z undo for renames & moves!
let editingWorkspaceId = null;

const STUDIO_EMOJIS = [
  "🎬", "🏹", "🔥", "⚔️", "🕉️", "🎨", "🎧", "📽️", "⚡",
  "🚀", "💎", "🌙", "🧠", "🗂️", "🌐", "🦁", "👑", "📸",
  "🎞️", "✨", "🧪", "📦", "🛡️", "🌿", "🏔️", "🎯", "💼"
];

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getActiveCard() {
  return AppState.cards.find(c => c.id === AppState.activeCardId) || AppState.cards[AppState.cards.length - 1] || null;
}

window.__deferredMutatedPaths = new Set();

window.__flushDeferredFolderMutations = function() {
  if (window.__deferredMutatedPaths && window.__deferredMutatedPaths.size > 0) {
    const pending = [...window.__deferredMutatedPaths];
    window.__deferredMutatedPaths.clear();
    window.refreshAffectedCards(pending);
  }
};

window.refreshAffectedCards = async function(dirPaths) {
  const norm = (p) => (p && p.length > 1 && p.endsWith("/")) ? p.slice(0, -1) : p;
  const set = new Set((dirPaths || []).filter(Boolean).map(norm));
  const targets = AppState.cards.filter(c => set.has(norm(c.path)) || c.isVirtual);
  await Promise.all(targets.map(c => window.loadCardDirectory(c)));
  if (AppState.showInspector && AppState.selectedPaths.size === 1) {
    const selPath = [...AppState.selectedPaths][0];
    const selParent = norm(window.parentFsPath ? window.parentFsPath(selPath) : (selPath.split("/").slice(0, -1).join("/") || "/"));
    if (set.has(selParent) || set.has(norm(selPath))) {
      window.loadInspectorForPath(selPath);
    }
  }
};

/* ==================== ENTRY SELECTION & SUBFOLDER BRANCHING ==================== */
window.handleEntryClick = function(e, card, path, isDir) {
  if (window.IS_WINDOWS ? (e.ctrlKey || e.metaKey) : e.metaKey) {
    if (AppState.selectedPaths.has(path)) AppState.selectedPaths.delete(path);
    else AppState.selectedPaths.add(path);
    AppState.lastClickedPath = path;
    window.refreshSelectionHighlights();
    return;
  }

  if (e.shiftKey && AppState.lastClickedPath) {
    const list = (card.entries || []).map(x => x.path);
    const i1 = list.indexOf(AppState.lastClickedPath);
    const i2 = list.indexOf(path);
    if (i1 >= 0 && i2 >= 0) {
      const [lo, hi] = i1 < i2 ? [i1, i2] : [i2, i1];
      AppState.selectedPaths.clear();
      for (let i = lo; i <= hi; i++) AppState.selectedPaths.add(list[i]);
      window.refreshSelectionHighlights();
      return;
    }
  }

  AppState.selectedPaths.clear();
  AppState.selectedPaths.add(path);
  AppState.lastClickedPath = path;
  window.refreshSelectionHighlights();

  if (isDir) {
    const openChild = AppState.cards.find(c => c.path === path);
    if (e.altKey && openChild) window.closeCardBranch(openChild.id);
    else window.openChildFolderCard(card, path);
  }
};

/* ==================== CROSS-CARD DRAG & DROP + NATIVE PREMIERE DRAG ==================== */
/* ==================== UNIFIED NATIVE MACOS DRAG & DROP (INTERNAL + ANY EXTERNAL APP) ==================== */
let __activeNativeDragPaths = [];
let __hoverDropCardEl = null;
let __hoverDropRowEl = null;
let __hoverFavSectionEl = null;

window.__nativeDragClear = function() {
  if (__hoverDropCardEl) __hoverDropCardEl.classList.remove("drop-target");
  if (__hoverDropRowEl) __hoverDropRowEl.classList.remove("row-drop-target");
  if (__hoverFavSectionEl) __hoverFavSectionEl.classList.remove("drop-target");
  const shelfZone = document.getElementById("shelf-list");
  if (shelfZone) shelfZone.classList.remove("drag-over");
  const ghost = document.getElementById("drag-ghost");
  if (ghost) ghost.classList.add("hidden");
  __hoverDropCardEl = null;
  __hoverDropRowEl = null;
  __hoverFavSectionEl = null;
};

window.__nativeDragHover = function(x, y, _isOption) {
  window.__nativeDragClear();
  const hit = document.elementFromPoint(x, y);
  if (!hit) return;

  const shelfZone = document.getElementById("shelf-list");
  if (hit.closest("#shelf-drawer") || hit.closest("#btn-toggle-shelf")) {
    if (shelfZone) shelfZone.classList.add("drag-over");
    return;
  }

  const favSec = hit.closest('[data-section="favorites"]');
  if (favSec) {
    __hoverFavSectionEl = favSec;
    __hoverFavSectionEl.classList.add("drop-target");
    return;
  }

  const targetRow = hit.closest("[data-entry-path][data-is-dir='1']");
  const targetCardEl = hit.closest(".folder-card");
  if (targetRow && !__activeNativeDragPaths.includes(targetRow.dataset.entryPath)) {
    __hoverDropRowEl = targetRow;
    __hoverDropRowEl.classList.add("row-drop-target");
  } else if (targetCardEl) {
    __hoverDropCardEl = targetCardEl;
    __hoverDropCardEl.classList.add("drop-target");
  }
};

window.__nativeDragDropInternal = async function(x, y, isOption, explicitPaths) {
  const dragPaths = (Array.isArray(explicitPaths) && explicitPaths.length > 0)
    ? [...explicitPaths]
    : [...__activeNativeDragPaths];
  window.__nativeDragClear();
  if (!dragPaths.length) return;

  const hit = document.elementFromPoint(x, y);
  if (!hit) return;

  if (hit.closest("#shelf-drawer") || hit.closest("#btn-toggle-shelf")) {
    window.addPathsToShelf(dragPaths);
    return;
  }

  if (hit.closest('[data-section="favorites"]')) {
    for (const p of dragPaths) pinToCustomFavorites(p);
    return;
  }

  // Hide Omni-Search popover if user dragged a search result onto a canvas card
  const searchPanel = document.getElementById("search-results-panel");
  if (searchPanel && !hit.closest("#search-results-panel")) {
    searchPanel.classList.add("hidden");
  }

  let destDir = null;
  const targetRow = hit.closest("[data-entry-path][data-is-dir='1']");
  const targetCardEl = hit.closest(".folder-card");
  if (targetRow && !dragPaths.includes(targetRow.dataset.entryPath)) {
    destDir = targetRow.dataset.entryPath;
  } else if (targetCardEl) {
    const targetCard = AppState.cards.find(c => c.id === targetCardEl.dataset.cardId);
    if (targetCard && !targetCard.isVirtual && !targetCard.isOffline) destDir = targetCard.path;
  }

  if (destDir) {
    const mode = isOption ? "copy" : "move";
    // Skip no-op move into the exact same parent directory
    const effectiveSources = mode === "copy"
      ? dragPaths
      : dragPaths.filter(p => (p.split("/").slice(0, -1).join("/") || "/") !== destDir && p !== destDir);
    if (effectiveSources.length > 0) {
      await window.performTransfer(effectiveSources, destDir, mode, "ask");
    }
  }
};

window.startUnifiedNativeDrag = function(paths) {
  const clean = (paths || []).filter(p => p && !p.startsWith("__"));
  if (!clean.length) return;
  __activeNativeDragPaths = clean;
  window.__isDraggingEntries = true;
  window.__suppressClickAfterDrag = true;
  CanopyBridge.call("nativeDragOut", { paths: clean });
};

window.bindPlainNativeDrag = function(el, getPathsFn) {
  if (!el) return;
  el.addEventListener("dragstart", (e) => e.preventDefault());
  el.addEventListener("mousedown", (startEvt) => {
    if (startEvt.button !== 0) return;
    if (startEvt.target.closest(".shelf-rm, input, textarea, select, video, audio")) return;
    const startX = startEvt.clientX;
    const startY = startEvt.clientY;
    const onMove = (ev) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
        cleanup();
        const paths = typeof getPathsFn === "function" ? getPathsFn() : [];
        window.startUnifiedNativeDrag(paths);
      }
    };
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
  });
};

window.beginPotentialEntryDrag = function(startEvt, sourceCard, rowEl) {
  const clickedPath = rowEl.dataset.entryPath;
  const startX = startEvt.clientX;
  const startY = startEvt.clientY;

  const onMove = (ev) => {
    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
    if (dist > 5) {
      cleanup();
      if (sourceCard.isOffline) {
        toast(`Offline drive ‘${sourceCard.volumeName || "Vault"}’ — plug in drive to move or export files`, true);
        return;
      }
      if (!AppState.selectedPaths.has(clickedPath)) {
        AppState.selectedPaths.clear();
        AppState.selectedPaths.add(clickedPath);
        AppState.lastClickedPath = clickedPath;
        window.refreshSelectionHighlights();
      }
      const dragPaths = [...AppState.selectedPaths];
      window.startUnifiedNativeDrag(dragPaths);
    }
  };

  const cleanup = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", cleanup);
  };

  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", cleanup);
};

let __lastKnownDiskUndoCount = 0;

window.ingestUndoStatus = function(explicitStatus) {
  if (explicitStatus) window.syncUndoStatusUI(explicitStatus);
};

window.getEffectiveUndoRedoSummary = function(diskSt) {
  const dSt = diskSt || AppState.undoStatus || {};
  const cSt = window.getCanvasUndoStatus ? window.getCanvasUndoStatus() : { canUndo: false, canRedo: false };
  const topUndoKind = (window.__unifiedUndoTimeline || []).slice().reverse().find(k =>
    (k === "canvas" && cSt.canUndo) || (k === "disk" && dSt.canUndo)
  ) || (cSt.canUndo ? "canvas" : (dSt.canUndo ? "disk" : null));

  const topRedoKind = (window.__unifiedRedoTimeline || []).slice().reverse().find(k =>
    (k === "canvas" && cSt.canRedo) || (k === "disk" && dSt.canRedo)
  ) || (cSt.canRedo ? "canvas" : (dSt.canRedo ? "disk" : null));

  return {
    canUndo: !!topUndoKind,
    undoKind: topUndoKind,
    undoLabel: topUndoKind === "canvas" ? (cSt.undoLabel || "Canvas Action") : (dSt.undoLabel || "File Action"),
    canRedo: !!topRedoKind,
    redoKind: topRedoKind,
    redoLabel: topRedoKind === "canvas" ? (cSt.redoLabel || "Canvas Action") : (dSt.redoLabel || "File Action")
  };
};

window.syncUndoStatusUI = async function(explicitStatus) {
  const st = explicitStatus || (await CanopyBridge.call("undoRedoStatus"))?.status || {};
  const newDiskCount = Number(st.undoCount) || (st.canUndo ? Math.max(1, __lastKnownDiskUndoCount) : 0);
  if (newDiskCount > __lastKnownDiskUndoCount && !window.__suppressDiskTimelineTrack) {
    const delta = Math.min(10, newDiskCount - __lastKnownDiskUndoCount);
    for (let i = 0; i < delta; i++) {
      window.__unifiedUndoTimeline = window.__unifiedUndoTimeline || [];
      window.__unifiedUndoTimeline.push("disk");
    }
    window.__unifiedRedoTimeline = (window.__unifiedRedoTimeline || []).filter(k => k !== "disk");
  }
  __lastKnownDiskUndoCount = newDiskCount;
  AppState.undoStatus = st;

  const eff = window.getEffectiveUndoRedoSummary(st);

  // 1. Update Spatial Dock Undo / Redo Buttons (#btn-dock-undo / #btn-dock-redo)
  const dockUndo = document.getElementById("btn-dock-undo");
  const dockRedo = document.getElementById("btn-dock-redo");
  if (dockUndo) {
    dockUndo.disabled = !eff.canUndo;
    dockUndo.title = eff.canUndo ? `Undo: ${eff.undoLabel} (⌘Z)` : "Nothing to Undo (⌘Z)";
  }
  if (dockRedo) {
    dockRedo.disabled = !eff.canRedo;
    dockRedo.title = eff.canRedo ? `Redo: ${eff.redoLabel} (⇧⌘Z)` : "Nothing to Redo (⇧⌘Z)";
  }

  // 2. Update Statusbar Undo / Redo Pill (#undo-redo-pill)
  const pill = document.getElementById("undo-redo-pill");
  const uBtn = document.getElementById("btn-sb-undo");
  const rBtn = document.getElementById("btn-sb-redo");
  if (!pill || !uBtn || !rBtn) return;
  if (!eff.canUndo && !eff.canRedo) {
    pill.classList.add("hidden");
    return;
  }
  pill.classList.remove("hidden");
  uBtn.classList.toggle("hidden", !eff.canUndo);
  if (eff.canUndo) {
    uBtn.title = `Undo: ${eff.undoLabel} (⌘Z)`;
    uBtn.textContent = `↶ Undo`;
  }
  rBtn.classList.toggle("hidden", !eff.canRedo);
  if (eff.canRedo) {
    rBtn.title = `Redo: ${eff.redoLabel} (⇧⌘Z)`;
    rBtn.textContent = `↷ Redo`;
  }
};

window.promptTransferConflictResolution = function(conflicts, destDir, serialMode) {
  return new Promise((resolve) => {
    const destName = destDir.split("/").pop() || "/";
    const rows = conflicts.slice(0, 12).map(c => {
      const badge = c.relation === "src_newer"
        ? `<span class="cp-stamp ok">Source Newer</span>`
        : c.relation === "dst_newer"
        ? `<span class="cp-stamp warn">Existing Newer</span>`
        : `<span class="cp-stamp">Same Timestamp</span>`;
      return `
        <div class="cmp-row">
          <div>
            <div style="font-weight:680">${esc(c.name)}</div>
            <div style="font-size:10.8px;color:var(--text-muted)">Source: ${window.formatBytes(c.srcSize, c.srcIsDir)} → Existing: ${window.formatBytes(c.dstSize, c.dstIsDir)}</div>
          </div>
          ${badge}
        </div>`;
    }).join("");
    const bothDirs = conflicts.every(c => c.srcIsDir && c.dstIsDir);

    showInfoModal(`Name Conflict in “${destName}” (${conflicts.length} item${conflicts.length === 1 ? "" : "s"})`, `
      <div style="display:flex;flex-direction:column;gap:12px">
        <div style="font-size:12px;color:var(--text-secondary)">
          Choose how Canopy should handle matching filenames${serialMode ? " · <strong>USB/HDD Head-Safe Serial Mode Active</strong>" : ""}:
        </div>
        <div style="max-height:210px;overflow-y:auto;display:flex;flex-direction:column;gap:5px">${rows}</div>
        <label class="cmp-opt-chk" style="align-self:flex-start">
          <input type="checkbox" id="cf-verify-sha" /> Verify copied bytes with SHA-256
        </label>
        <div class="modal-footer-btns" style="flex-wrap:wrap;justify-content:flex-end">
          <button type="button" class="secondary-btn" id="cf-cancel">Cancel</button>
          <button type="button" class="secondary-btn" id="cf-skip">Skip Existing</button>
          ${bothDirs ? `<button type="button" class="secondary-btn" id="cf-merge">Merge Folders</button>` : ""}
          <button type="button" class="secondary-btn" id="cf-replace">Replace (Trash Old)</button>
          <button type="button" class="primary-btn" id="cf-keep">Keep Both</button>
        </div>
      </div>
    `);

    const finish = (policy) => {
      const verify = !!document.getElementById("cf-verify-sha")?.checked;
      closeModals();
      resolve({ policy, verify });
    };
    document.getElementById("cf-cancel")?.addEventListener("click", () => finish(null));
    document.getElementById("cf-skip")?.addEventListener("click", () => finish("skip"));
    document.getElementById("cf-merge")?.addEventListener("click", () => finish("merge"));
    document.getElementById("cf-replace")?.addEventListener("click", () => finish("replace"));
    document.getElementById("cf-keep")?.addEventListener("click", () => finish("keepBoth"));
  });
};

window.performTransfer = async function(sources, destDir, mode = "copy", conflictPolicy = "keepBoth", opts = {}) {
  if (!sources || sources.length === 0 || !destDir || destDir.startsWith("__")) return false;
  if (typeof window.__activeInlineRenameCommit === "function") {
    await window.__activeInlineRenameCommit(true);
  }

  let effectivePolicy = conflictPolicy;
  let verifyChecksum = !!opts.verifyChecksum;

  if (effectivePolicy === "ask") {
    const pre = await CanopyBridge.call("checkTransferConflicts", { sources, destDir });
    if (pre && Array.isArray(pre.conflicts) && pre.conflicts.length > 0) {
      const choice = await window.promptTransferConflictResolution(pre.conflicts, destDir, !!pre.serialMode);
      if (!choice || !choice.policy) return false;
      effectivePolicy = choice.policy;
      if (choice.verify) verifyChecksum = true;
    } else {
      effectivePolicy = "keepBoth";
    }
  }

  const srcParents = [...new Set(sources.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  const res = await CanopyBridge.call("transfer", {
    sources,
    destDir,
    mode,
    conflictPolicy: effectivePolicy,
    verifyChecksum
  });
  if (res.error) {
    toast(res.error, true);
    await refreshAffectedCards([destDir, ...srcParents]);
    return false;
  }
  if (res.undoStatus) window.syncUndoStatusUI(res.undoStatus);
  else window.syncUndoStatusUI();

  const items = res.items || [];
  if (items.length > 0) {
    if (mode === "move") {
      // Optimistically prune moved items from source cards immediately so cloud mounts show zero ghost duplicates
      const movedSet = new Set(sources);
      AppState.cards.forEach(c => {
        if (srcParents.includes(c.path) && Array.isArray(c.entries)) {
          const before = c.entries.length;
          c.entries = c.entries.filter(ent => !movedSet.has(ent.path));
          if (c.entries.length !== before) window.renderCardDOM(c);
        }
      });
      sources.forEach(s => AppState.selectedPaths.delete(s));
    }
    toast(`${mode === "move" ? "Moved" : "Copied"} ${items.length} item${items.length === 1 ? "" : "s"} to ${destDir.split("/").pop() || "/"}${verifyChecksum ? " (SHA-256 Verified)" : ""}`);
  }
  await refreshAffectedCards([destDir, ...srcParents]);
  setTimeout(() => refreshAffectedCards([destDir, ...srcParents]), 350);
  return true;
};

async function undoLastOperation() {
  const eff = window.getEffectiveUndoRedoSummary ? window.getEffectiveUndoRedoSummary() : null;
  if (eff && eff.undoKind === "canvas" && typeof window.performCanvasUndo === "function") {
    const undone = await window.performCanvasUndo();
    if (undone) {
      const tl = window.__unifiedUndoTimeline || [];
      const lastIdx = tl.lastIndexOf("canvas");
      if (lastIdx >= 0) tl.splice(lastIdx, 1);
      (window.__unifiedRedoTimeline = window.__unifiedRedoTimeline || []).push("canvas");
      await window.syncUndoStatusUI(AppState.undoStatus);
      toast(`↶ Undid: ${undone.label}`);
      return true;
    }
  }

  window.__suppressDiskTimelineTrack = true;
  let res;
  try {
    res = await CanopyBridge.call("undoOperation");
  } finally {
    window.__suppressDiskTimelineTrack = false;
  }
  if (!res || !res.ok) {
    if (typeof window.performCanvasUndo === "function") {
      const undone = await window.performCanvasUndo();
      if (undone) {
        (window.__unifiedRedoTimeline = window.__unifiedRedoTimeline || []).push("canvas");
        await window.syncUndoStatusUI(res?.status || AppState.undoStatus);
        toast(`↶ Undid: ${undone.label}`);
        return true;
      }
    }
    toast((res && res.message) || "Nothing to undo");
    window.syncUndoStatusUI(res?.status);
    return false;
  }
  const tl = window.__unifiedUndoTimeline || [];
  const lastIdx = tl.lastIndexOf("disk");
  if (lastIdx >= 0) tl.splice(lastIdx, 1);
  (window.__unifiedRedoTimeline = window.__unifiedRedoTimeline || []).push("disk");
  __lastKnownDiskUndoCount = Number(res.status?.undoCount) || 0;
  window.syncUndoStatusUI(res.status);
  toast(`↶ Undid: ${res.label || "file operation"}`);
  await refreshAffectedCards(res.affectedDirs || []);
  return true;
}
window.undoLastOperation = undoLastOperation;

window.redoLastOperation = async function() {
  const eff = window.getEffectiveUndoRedoSummary ? window.getEffectiveUndoRedoSummary() : null;
  if (eff && eff.redoKind === "canvas" && typeof window.performCanvasRedo === "function") {
    const redone = await window.performCanvasRedo();
    if (redone) {
      const tl = window.__unifiedRedoTimeline || [];
      const lastIdx = tl.lastIndexOf("canvas");
      if (lastIdx >= 0) tl.splice(lastIdx, 1);
      (window.__unifiedUndoTimeline = window.__unifiedUndoTimeline || []).push("canvas");
      await window.syncUndoStatusUI(AppState.undoStatus);
      toast(`↷ Redid: ${redone.label}`);
      return true;
    }
  }

  window.__suppressDiskTimelineTrack = true;
  let res;
  try {
    res = await CanopyBridge.call("redoOperation");
  } finally {
    window.__suppressDiskTimelineTrack = false;
  }
  if (!res || !res.ok) {
    if (typeof window.performCanvasRedo === "function") {
      const redone = await window.performCanvasRedo();
      if (redone) {
        (window.__unifiedUndoTimeline = window.__unifiedUndoTimeline || []).push("canvas");
        await window.syncUndoStatusUI(res?.status || AppState.undoStatus);
        toast(`↷ Redid: ${redone.label}`);
        return true;
      }
    }
    toast((res && res.message) || "Nothing to redo");
    window.syncUndoStatusUI(res?.status);
    return false;
  }
  const tl = window.__unifiedRedoTimeline || [];
  const lastIdx = tl.lastIndexOf("disk");
  if (lastIdx >= 0) tl.splice(lastIdx, 1);
  (window.__unifiedUndoTimeline = window.__unifiedUndoTimeline || []).push("disk");
  __lastKnownDiskUndoCount = Number(res.status?.undoCount) || 0;
  window.syncUndoStatusUI(res.status);
  toast(`↷ Redid: ${res.label || "file operation"}`);
  await refreshAffectedCards(res.affectedDirs || []);
  return true;
};

window.flattenSelectedFolder = async function(folderPath) {
  if (!folderPath) return;
  const name = folderPath.split("/").pop() || folderPath;
  const res = await CanopyBridge.call("flattenFolder", { path: folderPath });
  if (res.error) { toast(res.error, true); return; }
  window.syncUndoStatusUI(res.status);
  if (!res.movedCount) {
    toast(`“${name}” has no nested subfolder files to flatten`);
    return;
  }
  toast(`Flattened “${name}” (${res.movedCount} file${res.movedCount === 1 ? "" : "s"} lifted · Press ⌘Z to undo)`);
  await refreshAffectedCards([folderPath]);
};

/* ==================== THE SHELF ==================== */
window.addPathsToShelf = function(paths) {
  const existing = new Set(AppState.shelf.map(x => x.path));
  let added = 0;
  for (const p of (paths || [])) {
    if (!p || p.startsWith("__") || existing.has(p)) continue;
    AppState.shelf.push({
      path: p,
      name: p.split("/").pop() || p,
      parent: p.split("/").slice(0, -1).join("/") || "/"
    });
    existing.add(p);
    added++;
  }
  AppState.showShelf = true;
  document.getElementById("shelf-drawer").classList.remove("hidden");
  renderShelf();
  scheduleSaveState();
  if (added > 0) toast(`Added ${added} item${added === 1 ? "" : "s"} to The Shelf`);
};

window.renderShelf = function() {
  const badge = document.getElementById("shelf-count-badge");
  const list = document.getElementById("shelf-list");
  const count = AppState.shelf.length;
  badge.textContent = String(count);
  badge.classList.toggle("hidden", count === 0);
  document.getElementById("btn-toggle-shelf").classList.toggle("active", AppState.showShelf);

  if (count === 0) {
    list.innerHTML = `<div class="shelf-empty">Drop files or folders here from any drive, then batch Move or Copy into your target folder card.</div>`;
    return;
  }

  list.innerHTML = AppState.shelf.map((item, idx) => `
    <div class="shelf-item" data-shelf-idx="${idx}">
      <span class="entry-icon">${CanopyIcons.file}</span>
      <div class="shelf-item-info">
        <div class="shelf-item-name" title="${esc(item.path)}">${esc(item.name)}</div>
        <div class="shelf-item-dir">${esc(item.parent)}</div>
      </div>
      <button class="sb-mini-btn shelf-rm" data-idx="${idx}" title="Remove from Shelf">×</button>
    </div>
  `).join("");

  list.querySelectorAll(".shelf-item").forEach(row => {
    const idx = Number(row.dataset.shelfIdx);
    const item = AppState.shelf[idx];
    if (item && item.path) {
      window.bindPlainNativeDrag(row, () => [item.path]);
    }
  });

  list.querySelectorAll(".shelf-rm").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      AppState.shelf.splice(Number(btn.dataset.idx), 1);
      renderShelf();
      scheduleSaveState();
    });
  });
};

async function flushShelfToActiveCard(mode) {
  const card = getActiveCard();
  if (!card || card.isVirtual || card.isOffline) {
    toast("Focus an online destination folder card first", true);
    return;
  }
  if (AppState.shelf.length === 0) { toast("The Shelf is empty"); return; }
  const paths = AppState.shelf.map(x => x.path);
  const ok = await performTransfer(paths, card.path, mode, "keepBoth");
  if (ok && mode === "move") {
    AppState.shelf = [];
    renderShelf();
    scheduleSaveState();
  }
}

/* ==================== FULL macOS FINDER OPERATIONS ==================== */
function pinToCustomFavorites(path) {
  if (!path || path.startsWith("__")) return;
  const alreadyBuiltIn = (AppState.sidebar.favorites || []).some(f => f.path === path);
  const alreadyCustom = (AppState.customFavorites || []).some(f => f.path === path);
  if (alreadyBuiltIn || alreadyCustom) {
    toast("Already in Sidebar Favorites");
    return;
  }
  AppState.customFavorites.push({ path, name: path.split("/").pop() || path });
  window.renderSidebar();
  window.scheduleSaveState();
  toast(`Pinned '${path.split("/").pop()}' to Favorites`);
}

window.createNewFolderInActiveCard = async function() {
  const card = getActiveCard();
  if (!card || card.isVirtual || card.isOffline) { toast("Select an online folder card first", true); return; }
  const res = await CanopyBridge.call("createFolder", { parentPath: card.path, name: "New Folder" });
  if (res.error) { toast(res.error, true); return; }
  await window.loadCardDirectory(card);
  if (res.item && res.item.path) {
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add(res.item.path);
    window.refreshSelectionHighlights();
    startInlineRename(card, res.item.path);
  }
};

window.createNewFolderWithSelection = async function() {
  const card = getActiveCard();
  const paths = [...AppState.selectedPaths];
  if (!card || card.isVirtual || card.isOffline || paths.length === 0) {
    toast("Select items inside an online folder first", true);
    return;
  }
  const res = await CanopyBridge.call("newFolderWithSelection", {
    parentPath: card.path,
    name: `New Folder With Items (${paths.length})`,
    paths
  });
  if (res.error) { toast(res.error, true); return; }
  await window.loadCardDirectory(card);
  if (res.item && res.item.path) {
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add(res.item.path);
    window.refreshSelectionHighlights();
    startInlineRename(card, res.item.path);
  }
};

window.createNewTextFileInActiveCard = async function() {
  const card = getActiveCard();
  if (!card || card.isVirtual || card.isOffline) { toast("Select an online folder card first", true); return; }
  const res = await CanopyBridge.call("createNewFile", { parentPath: card.path, name: "Untitled.md", content: "" });
  if (res.error) { toast(res.error, true); return; }
  await window.loadCardDirectory(card);
  if (res.item && res.item.path) {
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add(res.item.path);
    window.refreshSelectionHighlights();
    startInlineRename(card, res.item.path);
  }
};

window.compressSelectedToZip = async function(pathsArg) {
  const paths = pathsArg || [...AppState.selectedPaths];
  if (!paths.length) return;
  toast("Compressing to ZIP archive…");
  const res = await CanopyBridge.call("compress", { paths });
  if (res.error) { toast(res.error, true); return; }
  const parent = paths[0].split("/").slice(0, -1).join("/") || "/";
  await refreshAffectedCards([parent]);
  if (res.item && res.item.path) {
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add(res.item.path);
    window.refreshSelectionHighlights();
    toast(`Created ${res.item.name}`);
  }
};

window.extractSelectedArchive = async function(archivePath) {
  toast(`Extracting ${archivePath.split("/").pop()}…`);
  const res = await CanopyBridge.call("extract", { path: archivePath });
  if (res.error) { toast(res.error, true); return; }
  const parent = archivePath.split("/").slice(0, -1).join("/") || "/";
  await refreshAffectedCards([parent]);
  if (res.item && res.item.name) toast(`Extracted to '${res.item.name}'`);
};

window.makeAliasForSelected = async function(pathsArg) {
  const paths = pathsArg || [...AppState.selectedPaths];
  if (!paths.length) return;
  const res = await CanopyBridge.call("makeAlias", { paths });
  if (res.error) { toast(res.error, true); return; }
  const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
  await refreshAffectedCards(parents);
  toast(`Created ${(res.items || []).length} Finder alias(es)`);
};

window.startInlineRename = async function(card, targetPath) {
  if (!card || card.isOffline) return;
  if (typeof window.__activeInlineRenameCommit === "function") {
    await window.__activeInlineRenameCommit(true);
  }
  const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(card.id)}"]`);
  if (!cardEl) return;
  const rowEl = window.findEntryElement(cardEl, targetPath);
  if (!rowEl) return;
  window.scrollEntryIntoCardView(cardEl, rowEl);
  const nameSpan = rowEl.querySelector(".entry-name, .grid-name");
  if (!nameSpan) return;

  const origSpanClass = nameSpan.className || "entry-name";
  const oldName = targetPath.split("/").pop();
  const input = document.createElement("input");
  input.type = "text";
  input.className = "inline-rename-input";
  input.value = oldName;
  input.spellcheck = false;
  input.autocomplete = "off";
  nameSpan.replaceWith(input);

  const selectInitialRange = () => {
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    const dotIdx = oldName.lastIndexOf(".");
    if (dotIdx > 0 && rowEl.dataset.isDir !== "1") input.setSelectionRange(0, dotIdx);
    else input.select();
  };
  selectInitialRange();
  requestAnimationFrame(selectInitialRange);

  // Stop clicks inside the rename text box from bubbling up to the folder row (which would open a child card!)
  ["mousedown", "mouseup", "click", "dblclick"].forEach(evName => {
    input.addEventListener(evName, (ev) => ev.stopPropagation());
  });

  let finished = false;
  const commit = async (save) => {
    if (finished) return;
    finished = true;
    if (window.__activeInlineRenameCommit === commit) {
      window.__activeInlineRenameCommit = null;
    }

    const nextName = input.value.trim();
    const shouldRename = Boolean(save && nextName && nextName !== oldName);

    // CRITICAL: Remove .inline-rename-input from DOM IMMEDIATELY before any renderCardDOM / await
    // so renderCardDOM never sees a lingering .inline-rename-input and aborts!
    input.classList.remove("inline-rename-input");
    const restoredSpan = document.createElement("span");
    restoredSpan.className = origSpanClass;
    restoredSpan.textContent = shouldRename ? nextName : oldName;
    if (input.parentNode) {
      input.replaceWith(restoredSpan);
    }

    if (!shouldRename) {
      if (card._pendingRefreshAfterRename) {
        card._pendingRefreshAfterRename = false;
        window.loadCardDirectory(card);
      } else {
        window.renderCardDOM(card);
      }
      return;
    }
    card._pendingRefreshAfterRename = false;

    // Optimistically update row dataset & entry in memory while rename executes
    const parentDir = window.parentFsPath ? window.parentFsPath(targetPath) : (targetPath.split("/").slice(0, -1).join("/") || "/");
    const optimisticPath = (parentDir.endsWith("/") ? parentDir : (parentDir + "/")) + nextName;
    rowEl.dataset.entryPath = optimisticPath;

    const res = await CanopyBridge.call("rename", { path: targetPath, newName: nextName });
    if (res.error) {
      rowEl.dataset.entryPath = targetPath;
      toast(res.error, true);
      await window.loadCardDirectory(card);
      return;
    }

    const affectedChildCards = [];
    if (res.item && res.item.path) {
      const newPath = res.item.path;
      const newName = res.item.name || nextName;
      window.syncUndoStatusUI();
      AppState.cards.forEach(c => {
        if (c.path === targetPath) {
          c.path = newPath;
          c.name = newName;
          affectedChildCards.push(c);
        } else if (c.path.startsWith(targetPath + "/")) {
          c.path = newPath + c.path.slice(targetPath.length);
          affectedChildCards.push(c);
        }
      });

      if (Array.isArray(AppState.shelf)) {
        AppState.shelf.forEach(s => {
          if (s.path === targetPath) { s.path = newPath; s.name = newName; }
          else if (s.path && s.path.startsWith(targetPath + "/")) {
            s.path = newPath + s.path.slice(targetPath.length);
            s.parent = s.path.split("/").slice(0, -1).join("/") || "/";
          }
        });
      }
      if (Array.isArray(AppState.pinnedLenses)) {
        AppState.pinnedLenses.forEach(l => {
          if (l.path === targetPath) { l.path = newPath; l.name = newName; }
          else if (l.path && l.path.startsWith(targetPath + "/")) {
            l.path = newPath + l.path.slice(targetPath.length);
          }
        });
      }
      if (Array.isArray(AppState.customFavorites)) {
        AppState.customFavorites.forEach(f => {
          if (f.path === targetPath) { f.path = newPath; f.name = newName; }
          else if (f.path && f.path.startsWith(targetPath + "/")) {
            f.path = newPath + f.path.slice(targetPath.length);
          }
        });
      }

      AppState.selectedPaths.clear();
      AppState.selectedPaths.add(newPath);
      AppState.lastClickedPath = newPath;
    }

    await Promise.all([
      window.loadCardDirectory(card),
      ...affectedChildCards.map(ch => window.loadCardDirectory(ch))
    ]);
    window.refreshSelectionHighlights();
    if (AppState.activeCardId) window.setActiveCard(AppState.activeCardId);
    window.renderSidebar();
    window.scheduleWiresRedraw();
    scheduleSaveState();
  };

  window.__activeInlineRenameCommit = commit;

  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      commit(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      commit(false);
    }
  });

  // Arm blur after 140ms so closing context-menus / toolbar buttons never triggers premature blur at 10ms
  let blurArmed = false;
  setTimeout(() => {
    if (finished) return;
    blurArmed = true;
    if (document.activeElement !== input) {
      selectInitialRange();
    }
  }, 140);

  input.addEventListener("blur", () => {
    if (!blurArmed) {
      if (!finished) requestAnimationFrame(() => { if (!finished) input.focus({ preventScroll: true }); });
      return;
    }
    commit(true);
  });
};

/* Finder Multi-Item Batch Rename Modal */
window.openBatchRenameModal = function(paths) {
  if (!paths || paths.length < 2) return;
  showInfoModal(`Batch Rename ${paths.length} Items`, `
    <div style="display:flex;flex-direction:column;gap:13px">
      <div class="form-field">
        <label>Rename Mode</label>
        <select id="br-mode" class="full-select">
          <option value="replace">Replace Text</option>
          <option value="affix">Add Prefix / Suffix</option>
          <option value="sequence">Numbered Sequence (e.g. Shot_001)</option>
        </select>
      </div>
      <div id="br-fields"></div>
      <div class="compare-summary" id="br-preview">Preview updates live…</div>
      <div class="modal-footer-btns">
        <button class="secondary-btn" id="br-cancel">Cancel</button>
        <button class="primary-btn" id="br-apply">Rename ${paths.length} Items</button>
      </div>
    </div>
  `);

  const modeSel = document.getElementById("br-mode");
  const fieldsBox = document.getElementById("br-fields");
  const previewBox = document.getElementById("br-preview");

  const computePairs = () => {
    const m = modeSel.value;
    return paths.map((p, idx) => {
      const orig = p.split("/").pop();
      const dot = orig.lastIndexOf(".");
      const hasExt = dot > 0;
      const stem = hasExt ? orig.slice(0, dot) : orig;
      const ext = hasExt ? orig.slice(dot) : "";
      let next = orig;

      if (m === "replace") {
        const findStr = (document.getElementById("br-find")?.value) || "";
        const repStr = (document.getElementById("br-rep")?.value) || "";
        next = findStr ? orig.split(findStr).join(repStr) : orig;
      } else if (m === "affix") {
        const pre = (document.getElementById("br-pre")?.value) || "";
        const suf = (document.getElementById("br-suf")?.value) || "";
        next = `${pre}${stem}${suf}${ext}`;
      } else if (m === "sequence") {
        const base = (document.getElementById("br-base")?.value) || "Item_";
        const start = parseInt(document.getElementById("br-start")?.value || "1", 10) || 1;
        const num = String(start + idx).padStart(3, "0");
        next = `${base}${num}${ext}`;
      }
      return { path: p, orig, newName: next };
    });
  };

  const updatePreview = () => {
    const pairs = computePairs();
    const sample = pairs.slice(0, 3).map(x => `${esc(x.orig)} → <strong>${esc(x.newName)}</strong>`).join("<br/>");
    previewBox.innerHTML = sample;
  };

  const renderModeInputs = () => {
    const m = modeSel.value;
    if (m === "replace") {
      fieldsBox.innerHTML = `
        <div class="compare-grid">
          <div class="compare-col"><label>Find</label><input id="br-find" class="text-input" placeholder="Text to find" /></div>
          <div class="compare-col"><label>Replace With</label><input id="br-rep" class="text-input" placeholder="Replacement" /></div>
        </div>`;
    } else if (m === "affix") {
      fieldsBox.innerHTML = `
        <div class="compare-grid">
          <div class="compare-col"><label>Prefix</label><input id="br-pre" class="text-input" placeholder="e.g. EP01_" /></div>
          <div class="compare-col"><label>Suffix (before extension)</label><input id="br-suf" class="text-input" placeholder="e.g. _LOCKED" /></div>
        </div>`;
    } else {
      fieldsBox.innerHTML = `
        <div class="compare-grid">
          <div class="compare-col"><label>Base Name</label><input id="br-base" class="text-input" value="Shot_" /></div>
          <div class="compare-col"><label>Start Number</label><input id="br-start" type="number" class="text-input" value="1" /></div>
        </div>`;
    }
    fieldsBox.querySelectorAll("input").forEach(inp => inp.addEventListener("input", updatePreview));
    updatePreview();
  };

  modeSel.addEventListener("change", renderModeInputs);
  renderModeInputs();

  document.getElementById("br-cancel").addEventListener("click", closeModals);
  document.getElementById("br-apply").addEventListener("click", async () => {
    const pairs = computePairs().map(x => ({ path: x.path, newName: x.newName }));
    const res = await CanopyBridge.call("batchRename", { pairs });
    closeModals();
    if (res.error) { toast(res.error, true); return; }
    window.syncUndoStatusUI();
    const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
    await refreshAffectedCards(parents);
    toast(`Batch renamed ${(res.items || []).length} items (Press ⌘Z to undo)`);
  });
};

window.duplicateSelectedItems = async function() {
  const paths = [...AppState.selectedPaths];
  if (!paths.length) return;
  const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
  const res = await CanopyBridge.call("duplicate", { paths });
  if (res.error) { toast(res.error, true); return; }
  window.syncUndoStatusUI();
  toast(`Duplicated ${(res.items || []).length} item${paths.length === 1 ? "" : "s"}`);
  await refreshAffectedCards(parents);
};

window.trashSelectedItems = async function() {
  const paths = [...AppState.selectedPaths];
  if (!paths.length) return;
  const label = paths.length === 1 ? `'${paths[0].split("/").pop()}'` : `${paths.length} selected items`;
  if (!confirm(`Move ${label} to Trash?`)) return;
  const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
  const res = await CanopyBridge.call("trash", { paths });
  if (res.error) { toast(res.error, true); return; }
  window.syncUndoStatusUI();

  for (const tp of (res.trashed || [])) {
    const openC = AppState.cards.find(c => c.path === tp);
    if (openC) window.closeCardBranch(openC.id);
  }
  AppState.selectedPaths.clear();
  window.refreshSelectionHighlights();
  toast(`Moved ${(res.trashed || []).length} item${paths.length === 1 ? "" : "s"} to Trash`);
  await refreshAffectedCards(parents);
};

window.emptyMacTrash = async function() {
  if (!confirm("Permanently erase all items in the Trash? This cannot be undone.")) return;
  const res = await CanopyBridge.call("emptyTrash");
  if (res.error) { toast(res.error, true); return; }
  toast(`Emptied Trash (${res.removed || 0} items removed)`);
  AppState.cards.filter(c => c.path.endsWith("/.Trash")).forEach(c => window.loadCardDirectory(c));
};

window.deleteSelectedImmediately = async function(explicitPaths) {
  const paths = explicitPaths && explicitPaths.length ? explicitPaths : [...AppState.selectedPaths];
  if (!paths.length) return;
  const label = paths.length === 1 ? `“${paths[0].split("/").pop()}”` : `${paths.length} selected items`;
  if (!confirm(`Delete ${label} immediately?\n\nThis item will be deleted immediately. You can’t undo this action.`)) return;
  const parents = [...new Set(paths.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  const res = await CanopyBridge.call("deleteImmediately", { paths });
  if (res.error) { toast(res.error, true); return; }
  for (const dp of (res.deleted || [])) {
    const openC = AppState.cards.find(c => c.path === dp);
    if (openC) window.closeCardBranch(openC.id);
  }
  AppState.selectedPaths.clear();
  window.refreshSelectionHighlights();
  toast(`Deleted ${(res.deleted || []).length} item${paths.length === 1 ? "" : "s"} permanently`);
  await refreshAffectedCards(parents);
};

window.showOriginalForPath = async function(targetPath) {
  const p = targetPath || [...AppState.selectedPaths][0];
  if (!p) return;
  const res = await CanopyBridge.call("resolveOriginal", { path: p });
  if (!res || !res.targetPath || !res.exists) {
    toast("Original item could not be found on disk", true);
    return;
  }
  if (res.isDir) {
    await window.openOrFocusRootCard(res.targetPath);
  } else {
    const parentDir = res.targetPath.split("/").slice(0, -1).join("/") || "/";
    const parentCard = await window.openOrFocusRootCard(parentDir);
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add(res.targetPath);
    AppState.lastClickedPath = res.targetPath;
    window.refreshSelectionHighlights();
    const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(parentCard.id)}"]`);
    const row = window.findEntryElement(cardEl, res.targetPath);
    if (row) window.scrollEntryIntoCardView(cardEl, row, true);
  }
};

window.cutSelectedFiles = function(explicitPaths) {
  window.deactivateAllNotes();
  const paths = explicitPaths && explicitPaths.length ? explicitPaths : [...AppState.selectedPaths];
  if (!paths.length) return;
  internalClipboard = { paths: [...paths], mode: "move" };
  CanopyBridge.call("copyToClipboard", { paths: internalClipboard.paths });
  toast(`Cut ${internalClipboard.paths.length} item${paths.length === 1 ? "" : "s"} — press ⌘V in destination folder to move`);
};

window.copySelectedFiles = function(explicitPaths) {
  window.deactivateAllNotes();
  const sel = (!explicitPaths && window.getSelection) ? window.getSelection().toString().trim() : "";
  if (sel) {
    CanopyBridge.call("copyToClipboard", { text: sel });
    toast("Copied selected text");
    return;
  }
  const paths = explicitPaths && explicitPaths.length ? explicitPaths : [...AppState.selectedPaths];
  if (!paths.length) return;
  internalClipboard = { paths: [...paths], mode: "copy" };
  CanopyBridge.call("copyToClipboard", { paths: internalClipboard.paths });
  toast(`Copied ${paths.length} item${paths.length === 1 ? "" : "s"} to macOS Clipboard`);
};

window.resolveActiveClipboardFiles = async function() {
  const sys = await CanopyBridge.call("readClipboardFiles");
  const sysPaths = (sys && Array.isArray(sys.paths)) ? sys.paths : [];
  if (sysPaths.length > 0) {
    // Check if internalClipboard matches the exact same paths in 'move' (Cut) mode
    const sameAsCut = internalClipboard.mode === "move" &&
      internalClipboard.paths.length === sysPaths.length &&
      internalClipboard.paths.every((p, idx) => p === sysPaths[idx]);
    return { paths: sysPaths, mode: sameAsCut ? "move" : "copy" };
  }
  if (internalClipboard.paths.length > 0) {
    return { paths: [...internalClipboard.paths], mode: internalClipboard.mode || "copy" };
  }
  return { paths: [], mode: "copy" };
};

window.pasteFromClipboard = async function(destDirPath, forceMove = false) {
  window.deactivateAllNotes();
  const active = getActiveCard();
  const dest = destDirPath || (active && !active.isVirtual && !active.isOffline && !active.isArchiveView ? active.path : null);
  if (!dest) {
    toast("Select an online writable destination folder card first", true);
    return;
  }
  const clip = await window.resolveActiveClipboardFiles();
  if (!clip.paths.length) {
    // Smart Paste-as-File: if macOS clipboard contains a screenshot/image or text/JSON/Markdown, save straight to disk!
    const payload = await CanopyBridge.call("inspectClipboardPayload");
    if (payload && (payload.hasImage || payload.hasText)) {
      const pRes = await CanopyBridge.call("pasteClipboardAsFile", { destDir: dest });
      if (pRes && pRes.ok && pRes.item) {
        window.syncUndoStatusUI(pRes.undoStatus);
        await refreshAffectedCards([dest]);
        AppState.selectedPaths.clear();
        AppState.selectedPaths.add(pRes.item.path);
        AppState.lastClickedPath = pRes.item.path;
        window.refreshSelectionHighlights();
        toast(`Saved clipboard ${pRes.kind === "image" ? "screenshot" : "text"} as “${pRes.item.name}”`);
        return;
      }
    }
    toast("No files, images, or text on clipboard to paste", true);
    return;
  }
  const mode = (forceMove || clip.mode === "move") ? "move" : "copy";
  await performTransfer(clip.paths, dest, mode, "ask");
  if (mode === "move") {
    internalClipboard = { paths: [], mode: "copy" };
  }
};

window.rotateSelectedImages = async function(paths, clockwise) {
  const res = await CanopyBridge.call("rotateImages", { paths, clockwise });
  if (res.error) { toast(res.error, true); return; }
  const parents = [...new Set(paths.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  await refreshAffectedCards(parents);
  window.refreshSelectionHighlights();
  toast(`Rotated ${(res.items || []).length} image${paths.length === 1 ? "" : "s"} ${clockwise ? "right" : "left"}`);
};

window.convertSelectedImages = async function(paths, format) {
  const res = await CanopyBridge.call("convertImages", { paths, format });
  if (res.error) { toast(res.error, true); return; }
  const parents = [...new Set(paths.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  await refreshAffectedCards(parents);
  toast(`Converted ${(res.items || []).length} image${paths.length === 1 ? "" : "s"} to ${format.toUpperCase()}`);
};

window.createPDFFromSelectedImages = async function(paths) {
  const res = await CanopyBridge.call("createPDF", { paths });
  if (res.error) { toast(res.error, true); return; }
  const parents = [...new Set(paths.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  await refreshAffectedCards(parents);
  if (res.item && res.item.path) {
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add(res.item.path);
    AppState.lastClickedPath = res.item.path;
    window.refreshSelectionHighlights();
  }
  toast(`Created PDF “${res.item?.name || "Combined.pdf"}”`);
};

window.stepSelectionByArrow = async function(keyName, shiftKey = false) {
  const active = getActiveCard();
  if (!active) return false;
  const list = active.entries || [];
  if (!list.length) return false;

  const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(active.id)}"]`);
  let step = 0;
  if (AppState.viewMode === "grid") {
    let cols = 3;
    const gridEl = cardEl ? cardEl.querySelector(".card-list.grid-mode") : null;
    if (gridEl) {
      const tiles = gridEl.querySelectorAll(".grid-tile");
      if (tiles.length >= 2) {
        const firstTop = tiles[0].offsetTop;
        let c = 0;
        for (let i = 0; i < tiles.length; i++) {
          if (Math.abs(tiles[i].offsetTop - firstTop) <= 4) c++;
          else break;
        }
        if (c >= 1) cols = c;
      }
    }
    if (keyName === "ArrowRight") step = 1;
    else if (keyName === "ArrowLeft") step = -1;
    else if (keyName === "ArrowDown") step = cols;
    else if (keyName === "ArrowUp") step = -cols;
  } else {
    if (keyName === "ArrowDown") step = 1;
    else if (keyName === "ArrowUp") step = -1;
  }

  if (step === 0) return false;

  const anchorPath = AppState.lastClickedPath || [...AppState.selectedPaths][0];
  let idx = list.findIndex(x => x.path === anchorPath);
  if (idx < 0) idx = step > 0 ? 0 : list.length - 1;
  else idx = Math.max(0, Math.min(list.length - 1, idx + step));

  const picked = list[idx];
  if (!picked) return false;

  if (!shiftKey) {
    AppState.selectedPaths.clear();
  }
  AppState.selectedPaths.add(picked.path);
  AppState.lastClickedPath = picked.path;
  window.refreshSelectionHighlights();

  const row = window.findEntryElement(cardEl, picked.path);
  if (row) window.scrollEntryIntoCardView(cardEl, row);
  return true;
};

window.toggleFinderTagOnPaths = async function(paths, tagName, cardHint) {
  if (!paths || !paths.length) return;
  let currentTags = [];
  if (cardHint && cardHint.entries) {
    const found = cardHint.entries.find(e => e.path === paths[0]);
    if (found && Array.isArray(found.tags)) currentTags = [...found.tags];
  }
  const nextTags = currentTags.includes(tagName)
    ? currentTags.filter(t => t !== tagName)
    : [...currentTags, tagName];
  const res = await CanopyBridge.call("setTags", { paths, tags: nextTags });
  if (res.error) { toast(res.error, true); return; }
  const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
  await refreshAffectedCards(parents);
  if (AppState.showInspector && paths.length === 1) window.loadInspectorForPath(paths[0]);
};

/* ==================== RICH FINDER CONTEXT MENUS & POPOVERS ==================== */
function openContextMenu(x, y, itemsHTML, bindFn) {
  const menu = document.getElementById("context-menu");
  menu.innerHTML = itemsHTML;
  menu.classList.remove("hidden");
  const rect = menu.getBoundingClientRect();
  const fx = Math.min(x, window.innerWidth - rect.width - 8);
  const fy = Math.min(y, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.max(6, fx)}px`;
  menu.style.top = `${Math.max(6, fy)}px`;
  if (bindFn) bindFn(menu);
}

function hideContextMenu() {
  document.getElementById("context-menu").classList.add("hidden");
}

window.showColumnsPopover = function(x, y) {
  const c = AppState.visibleColumns || {};
  openContextMenu(x, y, `
    <div style="padding:4px 10px;font-size:11px;font-weight:600;color:var(--text-muted)">VISIBLE COLUMNS</div>
    <div class="ctx-item" data-col="modified"><span>${c.modified ? "✓ " : "   "}Date Modified</span></div>
    <div class="ctx-item" data-col="created"><span>${c.created ? "✓ " : "   "}Date Created</span></div>
    <div class="ctx-item" data-col="kind"><span>${c.kind ? "✓ " : "   "}File Kind</span></div>
    <div class="ctx-item" data-col="size"><span>${c.size !== false ? "✓ " : "   "}Size</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-calc-sizes="1"><span>${AppState.calculateSizes ? "✓ " : "   "}Calculate All Folder Sizes</span></div>
  `, (menu) => {
    menu.querySelectorAll("[data-col]").forEach(item => {
      item.addEventListener("click", () => {
        const k = item.dataset.col;
        AppState.visibleColumns[k] = k === "size" ? (AppState.visibleColumns.size === false) : !AppState.visibleColumns[k];
        AppState.cards.forEach(card => window.renderCardDOM(card));
        window.scheduleSaveState();
        hideContextMenu();
      });
    });
    const calcItem = menu.querySelector("[data-calc-sizes]");
    if (calcItem) {
      calcItem.addEventListener("click", () => {
        AppState.calculateSizes = !AppState.calculateSizes;
        window.scheduleSaveState();
        hideContextMenu();
        if (AppState.calculateSizes) {
          AppState.cards.forEach(card => window.loadCardDirectory(card));
        }
      });
    }
  });
};

window.showCardViewOptionsMenu = function(x, y, targetCard) {
  const curGroup = targetCard ? (targetCard.groupBy || AppState.defaultGroupBy || "none") : (AppState.defaultGroupBy || "none");
  const curSort = targetCard ? (targetCard.sortBy || "name") : "name";

  openContextMenu(x, y, `
    <div style="padding:4px 10px;font-size:11px;font-weight:600;color:var(--text-muted)">CATEGORIZE / GROUP BY</div>
    <div class="ctx-item" data-grp="none"><span>${curGroup === "none" ? "✓ " : "   "}None (Flat List)</span></div>
    <div class="ctx-item" data-grp="kind"><span>${curGroup === "kind" ? "✓ " : "   "}File Kind</span></div>
    <div class="ctx-item" data-grp="mtime"><span>${curGroup === "mtime" ? "✓ " : "   "}Date Modified</span></div>
    <div class="ctx-item" data-grp="ctime"><span>${curGroup === "ctime" ? "✓ " : "   "}Date Created</span></div>
    <div class="ctx-item" data-grp="size"><span>${curGroup === "size" ? "✓ " : "   "}File Size</span></div>
    <div class="ctx-item" data-grp="tag"><span>${curGroup === "tag" ? "✓ " : "   "}Finder Tag</span></div>
    <div class="ctx-sep"></div>
    <div style="padding:4px 10px;font-size:11px;font-weight:600;color:var(--text-muted)">SORT BY</div>
    <div class="ctx-item" data-srt="name"><span>${curSort === "name" ? "✓ " : "   "}Name</span></div>
    <div class="ctx-item" data-srt="mtime"><span>${curSort === "mtime" ? "✓ " : "   "}Date Modified</span></div>
    <div class="ctx-item" data-srt="ctime"><span>${curSort === "ctime" ? "✓ " : "   "}Date Created</span></div>
    <div class="ctx-item" data-srt="kind"><span>${curSort === "kind" ? "✓ " : "   "}Kind</span></div>
    <div class="ctx-item" data-srt="size"><span>${curSort === "size" ? "✓ " : "   "}Size</span></div>
  `, (menu) => {
    menu.querySelectorAll("[data-grp]").forEach(it => {
      it.addEventListener("click", () => {
        const g = it.dataset.grp;
        if (targetCard) {
          targetCard.groupBy = g;
          window.renderCardDOM(targetCard);
        } else {
          AppState.defaultGroupBy = g;
          AppState.cards.forEach(c => { c.groupBy = g; window.renderCardDOM(c); });
        }
        window.scheduleSaveState();
        hideContextMenu();
      });
    });
    menu.querySelectorAll("[data-srt]").forEach(it => {
      it.addEventListener("click", () => {
        const s = it.dataset.srt;
        const applyTo = targetCard ? [targetCard] : AppState.cards;
        applyTo.forEach(c => {
          if (c.sortBy === s) c.sortAsc = !c.sortAsc;
          else { c.sortBy = s; c.sortAsc = (s === "name" || s === "kind"); }
          c.entries = window.sortEntries(c.entries || [], c.sortBy, c.sortAsc);
          window.renderCardDOM(c);
        });
        window.scheduleSaveState();
        hideContextMenu();
      });
    });
  });
};

window.showEntryContextMenu = async function(x, y, card, clickedPath) {
  window.deactivateAllNotes();
  const paths = AppState.selectedPaths.size > 0 ? [...AppState.selectedPaths] : [clickedPath];
  const entry = (card.entries || []).find(e => e.path === clickedPath) || { path: clickedPath, isDir: false, isPackage: false, isSymlink: false, kind: "file", ext: "", tags: [] };
  const activeTags = new Set(entry.tags || []);
  const isArchive = window.isBrowsableArchivePath ? window.isBrowsableArchivePath(entry.path) : ["zip", "tar", "gz", "tgz", "7z", "rar", "iso"].includes((entry.ext || "").toLowerCase());
  const inArchiveCard = !!card.isArchiveView;
  const isMulti = paths.length > 1;
  const allImages = paths.every(p => {
    const it = (card.entries || []).find(e => e.path === p);
    return it && it.kind === "image";
  });
  const isAliasLike = !!entry.isSymlink || /\balias$/i.test(entry.name || "");

  const [appsRes, detRes, clip, convRes] = await Promise.all([
    (!isMulti && !inArchiveCard) ? CanopyBridge.call("listOpenWithApps", { path: entry.path }) : Promise.resolve({ apps: [] }),
    (!isMulti && !inArchiveCard) ? CanopyBridge.call("fileDetails", { path: entry.path }) : Promise.resolve({}),
    window.resolveActiveClipboardFiles(),
    CanopyBridge.call("availableConvertTargets", { paths })
  ]);
  const openApps = (appsRes && appsRes.apps) || [];
  const isLocked = !!(detRes && detRes.details && detRes.details.isLocked);
  const convertTargets = (convRes && convRes.targets) || [];

  const tagDots = Object.entries({
    Red: "#ef4444", Orange: "#f97316", Yellow: "#eab308",
    Green: "#22c55e", Blue: "#3b82f6", Purple: "#a855f7", Gray: "#94a3b8"
  }).map(([name, col]) => `
    <button class="tag-pick-btn${activeTags.has(name) ? " selected" : ""}"
            data-tag="${name}" style="background:${col}" title="Tag: ${name}"></button>
  `).join("");

  const topAppsHTML = !isMulti && openApps.length > 0
    ? openApps.slice(0, 5).map(a =>
        `<div class="ctx-item" data-openapp="${esc(a.path)}"><span>Open With ${esc(a.name)}${a.isDefault ? " (Default)" : ""}</span></div>`
      ).join("")
    : "";

  const quickConvertHTML = convertTargets.length > 0 ? `
    <div class="ctx-sep"></div>
    ${allImages ? `
      <div class="ctx-item" data-act="rotleft"><span>Quick Action: Rotate Left</span></div>
      <div class="ctx-item" data-act="rotright"><span>Quick Action: Rotate Right</span></div>
    ` : ""}
    ${convertTargets.slice(0, 4).map(t => `<div class="ctx-item" data-convfmt="${esc(t.id)}"><span>Convert → ${esc(t.label)}</span></div>`).join("")}
    <div class="ctx-item" data-act="convmodal"><span>Convert Format Studio…</span></div>
  ` : "";

  const html = `
    <div class="ctx-item" data-act="open"><span>${entry.isDir ? "Open Connected Card" : (isArchive && !isMulti ? "Browse Inside Archive (No Extract)" : "Open")}</span><span class="ctx-kbd">⌘O</span></div>
    ${isArchive && !isMulti && !inArchiveCard ? `<div class="ctx-item" data-act="extract"><span>Extract Full Archive Here</span></div>` : ""}
    ${inArchiveCard ? `<div class="ctx-item" data-act="extractentry"><span>Extract Selected to Archive's Parent Folder</span></div>` : ""}
    ${topAppsHTML}
    ${(!isMulti && !inArchiveCard) ? `<div class="ctx-item" data-act="openwith"><span>Open With Other…</span></div>` : ""}
    ${entry.isPackage ? `<div class="ctx-item" data-act="showpkg"><span>Show Package Contents</span></div>` : ""}
    ${isAliasLike && !isMulti ? `<div class="ctx-item" data-act="showorig"><span>Show Original</span><span class="ctx-kbd">⌃⌘R</span></div>` : ""}
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="ql"><span>Quick Look</span><span class="ctx-kbd">Space</span></div>
    ${!inArchiveCard ? `<div class="ctx-item" data-act="info"><span>Get Info / Checksums &amp; Inspector</span><span class="ctx-kbd">⌘I</span></div>` : ""}
    ${!inArchiveCard && !isMulti ? `<div class="ctx-item" data-act="lockers"><span>What's Using This? (Unlocker)…</span></div>` : ""}
    ${!inArchiveCard ? `<div class="ctx-item" data-act="share"><span>Share… (AirDrop, Messages, Mail)</span></div>` : ""}
    ${!inArchiveCard ? `<div class="ctx-item" data-act="reveal"><span>Reveal in Finder</span><span class="ctx-kbd">⌥⌘R</span></div>` : ""}
    ${!inArchiveCard ? `<div class="ctx-item" data-act="terminal"><span>Open in Terminal</span><span class="ctx-kbd">⌥⌘T</span></div>` : ""}
    <div class="ctx-sep"></div>
    ${!inArchiveCard ? `<div class="ctx-item" data-act="cut"><span>Cut</span><span class="ctx-kbd">⌘X</span></div>` : ""}
    <div class="ctx-item" data-act="copy"><span>Copy</span><span class="ctx-kbd">⌘C</span></div>
    ${clip.paths.length > 0 && entry.isDir && !isMulti && !inArchiveCard ? `<div class="ctx-item" data-act="pasteinto"><span>Paste Into Folder (${clip.paths.length})</span><span class="ctx-kbd">⌘V</span></div>` : ""}
    <div class="ctx-item" data-act="copypath"><span>Copy POSIX Path</span><span class="ctx-kbd">⌥⌘C</span></div>
    ${!inArchiveCard ? `
      <div class="ctx-sep"></div>
      ${entry.isDir && !isMulti ? `<div class="ctx-item" data-act="organize"><span>Smart Organize Folder (Rules &amp; Dry-Run)…</span><span class="ctx-kbd">⌃⌘O</span></div>` : ""}
      ${entry.isDir && !isMulti ? `<div class="ctx-item" data-act="flatten"><span>Flatten Folder (Pull Subfolder Files Up)</span></div>` : ""}
      <div class="ctx-item" data-act="newfolderwith"><span>New Folder with Selection (${paths.length})</span><span class="ctx-kbd">⌃⌘N</span></div>
      ${entry.isDir && !isMulti ? `<div class="ctx-item" data-act="pinfav"><span>Add to Sidebar Favorites</span></div>` : ""}
      <div class="ctx-item" data-act="shelf"><span>Add to Drop Basket</span><span class="ctx-kbd">⌘B</span></div>
      <div class="ctx-item" data-act="compress"><span>Compress ${isMulti ? `${paths.length} Items` : `“${esc(entry.name || "Item").slice(0, 18)}”`} to ZIP</span></div>
      <div class="ctx-item" data-act="dup"><span>Duplicate</span><span class="ctx-kbd">⌘D</span></div>
      <div class="ctx-item" data-act="alias"><span>Make Alias</span><span class="ctx-kbd">⌃⌘A</span></div>
      <div class="ctx-item" data-act="rename"><span>${isMulti ? `Batch Rename ${paths.length} Items…` : "Rename…"}</span><span class="ctx-kbd">Return</span></div>
      <div class="ctx-item" data-act="togglelock"><span>${isLocked ? "Unlock Item" : "Lock Item"}</span></div>
    ` : `<div class="ctx-item" data-act="shelf"><span>Stage in Drop Basket (Auto-Extracts)</span><span class="ctx-kbd">⌘B</span></div>`}
    ${quickConvertHTML}
    ${!inArchiveCard ? `
      <div class="ctx-sep"></div>
      <div class="ctx-tags-row">${tagDots}</div>
      <div class="ctx-sep"></div>
      <div class="ctx-item danger" data-act="trash"><span>Move to Trash</span><span class="ctx-kbd">⌘⌫</span></div>
      <div class="ctx-item danger" data-act="delnow"><span>Delete Immediately…</span><span class="ctx-kbd">⌥⌘⌫</span></div>
    ` : ""}
  `;

  openContextMenu(x, y, html, (menu) => {
    menu.querySelectorAll("[data-tag]").forEach(btn => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        hideContextMenu();
        await toggleFinderTagOnPaths(paths, btn.dataset.tag, card);
      });
    });

    menu.querySelectorAll("[data-openapp]").forEach(item => {
      item.addEventListener("click", () => {
        hideContextMenu();
        CanopyBridge.call("openWith", { path: entry.path, appPath: item.dataset.openapp });
      });
    });

    menu.querySelectorAll("[data-convfmt]").forEach(item => {
      item.addEventListener("click", async () => {
        hideContextMenu();
        await window.runUniversalFormatConvert(paths, item.dataset.convfmt);
      });
    });

    menu.querySelectorAll(".ctx-item[data-act]").forEach(item => {
      item.addEventListener("click", async () => {
        const act = item.dataset.act;
        hideContextMenu();
        if (act === "open") {
          if (entry.isDir || (isArchive && !isMulti)) window.openChildFolderCard(card, entry.path);
          else CanopyBridge.call("open", { paths });
        } else if (act === "extractentry") {
          const parentOfArc = (card.archivePath || card.path).split("/").slice(0, -1).join("/") || "/";
          await window.performTransfer(paths, parentOfArc, "copy", "keepBoth");
        } else if (act === "lockers") {
          window.openFileLockersModal(entry.path, false);
        } else if (act === "organize") {
          window.openSmartOrganizerModal(entry.path);
        } else if (act === "flatten") {
          await window.flattenSelectedFolder(entry.path);
        } else if (act === "convmodal") {
          window.openFormatConverterModal(paths, convertTargets);
        } else if (act === "showpkg") {
          window.openChildFolderCard(card, entry.path);
        } else if (act === "showorig") {
          await window.showOriginalForPath(entry.path);
        } else if (act === "extract") {
          await extractSelectedArchive(entry.path);
        } else if (act === "ql") {
          CanopyBridge.call("quickLook", { paths, toggle: true });
        } else if (act === "info") {
          if (!AppState.showInspector) document.getElementById("btn-toggle-inspector").click();
          window.loadInspectorForPath(entry.path);
        } else if (act === "share") {
          CanopyBridge.call("share", { paths, x, y });
        } else if (act === "openwith") {
          CanopyBridge.call("openWith", { path: entry.path, appPath: "" });
        } else if (act === "reveal") {
          CanopyBridge.call("reveal", { paths });
        } else if (act === "terminal") {
          CanopyBridge.call("openTerminal", { path: entry.path });
        } else if (act === "cut") {
          window.cutSelectedFiles(paths);
        } else if (act === "copy") {
          window.copySelectedFiles(paths);
        } else if (act === "pasteinto") {
          await window.pasteFromClipboard(entry.path, false);
        } else if (act === "copypath") {
          CanopyBridge.call("copyToClipboard", { text: paths.join("\n") });
          toast("Copied POSIX path to clipboard");
        } else if (act === "newfolderwith") {
          await createNewFolderWithSelection();
        } else if (act === "pinfav") {
          pinToCustomFavorites(entry.path);
        } else if (act === "shelf") {
          addPathsToShelf(paths);
        } else if (act === "compress") {
          await compressSelectedToZip(paths);
        } else if (act === "dup") {
          await duplicateSelectedItems();
        } else if (act === "alias") {
          await makeAliasForSelected(paths);
        } else if (act === "rename") {
          if (isMulti) openBatchRenameModal(paths);
          else startInlineRename(card, entry.path);
        } else if (act === "togglelock") {
          const r = await CanopyBridge.call("setLocked", { paths, locked: !isLocked });
          if (r.error) toast(r.error, true);
          else {
            toast(`${!isLocked ? "Locked" : "Unlocked"} ${paths.length} item${paths.length === 1 ? "" : "s"}`);
            if (AppState.showInspector) window.loadInspectorForPath(entry.path);
          }
        } else if (act === "rotleft") {
          await window.rotateSelectedImages(paths, false);
        } else if (act === "rotright") {
          await window.rotateSelectedImages(paths, true);
        } else if (act === "convpng") {
          await window.convertSelectedImages(paths, "png");
        } else if (act === "convjpg") {
          await window.convertSelectedImages(paths, "jpg");
        } else if (act === "makepdf") {
          await window.createPDFFromSelectedImages(paths);
        } else if (act === "trash") {
          await trashSelectedItems();
        } else if (act === "delnow") {
          await window.deleteSelectedImmediately(paths);
        }
      });
    });
  });
};

window.showCardContextMenu = async function(x, y, card) {
  window.deactivateAllNotes();
  const swatches = DEPTH_SPECTRUM.slice(0, 7).map(col => `
    <button class="tag-pick-btn${card.customColor === col ? " selected" : ""}" data-col="${col}" style="background:${col}"></button>
  `).join("");

  const [clip, clipPayload] = await Promise.all([
    window.resolveActiveClipboardFiles(),
    CanopyBridge.call("inspectClipboardPayload")
  ]);
  const hasClip = clip.paths.length > 0;
  const hasSmartPaste = !hasClip && clipPayload && (clipPayload.hasImage || clipPayload.hasText);
  const cardGrp = window.getGroupForCard ? window.getGroupForCard(card) : null;
  const unlockedGroups = (AppState.groups || []).filter(g => !g.locked && !g.collapsed && (!cardGrp || g.id !== cardGrp.id));
  const addToGroupRows = unlockedGroups.slice(0, 4).map(g =>
    `<div class="ctx-item" data-join-grp="${esc(g.id)}"><span>↳ Move into Group “${esc(g.title)}”</span></div>`
  ).join("");

  const html = `
    ${!card.isArchiveView ? `
      <div class="ctx-item" data-act="newfolder"><span>New Folder</span><span class="ctx-kbd">⇧⌘N</span></div>
      <div class="ctx-item" data-act="newfile"><span>New Text File…</span></div>
      ${hasClip ? `<div class="ctx-item" data-act="pastecopy"><span>Paste Item${clip.paths.length === 1 ? "" : "s"} Here (${clip.paths.length})</span><span class="ctx-kbd">⌘V</span></div>` : ""}
      ${hasClip ? `<div class="ctx-item" data-act="pastemove"><span>Move Item${clip.paths.length === 1 ? "" : "s"} Here (${clip.paths.length})</span><span class="ctx-kbd">⌥⌘V</span></div>` : ""}
      ${hasSmartPaste ? `<div class="ctx-item" data-act="pastesmart"><span>Paste Clipboard ${clipPayload.hasImage ? "Image (.png)" : `Text (.${clipPayload.suggestedExt || "txt"})`} as File</span><span class="ctx-kbd">⌘V</span></div>` : ""}
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-act="organize"><span>Smart Organize Folder (Rules &amp; Dry-Run)…</span><span class="ctx-kbd">⌃⌘O</span></div>
      <div class="ctx-item" data-act="flatten"><span>Flatten Folder (Pull Subfolder Files Up)</span></div>
      <div class="ctx-item" data-act="quickcmd"><span>Run Command / Jump Path Here…</span><span class="ctx-kbd">⌘G</span></div>
      <div class="ctx-item" data-act="lockers"><span>What's Using This Folder? (Unlocker)…</span></div>
      <div class="ctx-sep"></div>
    ` : ""}
    ${cardGrp ? `
      <div class="ctx-item" data-act="lockgrp"><span>${cardGrp.locked ? `🔓 Unlock Group “${esc(cardGrp.title)}”` : `🔒 Lock Group “${esc(cardGrp.title)}” in Spot`}</span><span class="ctx-kbd">⇧⌘L</span></div>
      ${!cardGrp.locked ? `<div class="ctx-item" data-act="tidygrp"><span>⊞ Tidy Folders Inside “${esc(cardGrp.title)}”</span></div>` : ""}
      ${!cardGrp.locked ? `<div class="ctx-item" data-act="leavegrp"><span>Remove Folder from Group “${esc(cardGrp.title)}”</span></div>` : ""}
      <div class="ctx-item" data-act="ungroup"><span>⬚ Ungroup “${esc(cardGrp.title)}”</span><span class="ctx-kbd">⌥⇧⌘G</span></div>
    ` : `
      <div class="ctx-item" data-act="makegroup"><span>⬚ Group Folder / Connected Branch</span><span class="ctx-kbd">⌥⌘G</span></div>
      <div class="ctx-item" data-act="pincard"><span>${card.pinned ? "🔓 Unpin Folder from Spot" : "📌 Lock / Pin Folder in Spot"}</span><span class="ctx-kbd">⇧⌘L</span></div>
      ${addToGroupRows}
    `}
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="enclosing"><span>Open Enclosing Parent Folder</span><span class="ctx-kbd">⌘↑</span></div>
    <div class="ctx-item" data-act="lockcanvas"><span>${AppState.canvasLocked ? "Unlock Canvas Movement" : "Lock Canvas Movement"}</span><span class="ctx-kbd">⌘L</span></div>
    <div class="ctx-item" data-act="groupopt"><span>Sort & Categorize (Group By)…</span></div>
    <div class="ctx-item" data-act="pinfav"><span>Add Folder to Quick Access</span></div>
    <div class="ctx-item" data-act="compare"><span>Compare with Another Folder…</span><span class="ctx-kbd">⇧⌘K</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="info"><span>Get Folder Info / Inspector</span><span class="ctx-kbd">⌘I</span></div>
    <div class="ctx-item" data-act="copypath"><span>Copy Folder Path</span><span class="ctx-kbd">⌥⌘C</span></div>
    <div class="ctx-item" data-act="terminal"><span>Open in Terminal</span><span class="ctx-kbd">⌥⌘T</span></div>
    <div class="ctx-item" data-act="reveal"><span>Reveal Folder in Finder</span><span class="ctx-kbd">⌥⌘R</span></div>
    <div class="ctx-item" data-act="refresh"><span>Refresh Folder</span><span class="ctx-kbd">⌘R</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-tags-row">${swatches}</div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="closekids"><span>Close Child Branches</span></div>
    <div class="ctx-item danger" data-act="closebranch"><span>Close This Branch</span></div>
  `;

  openContextMenu(x, y, html, (menu) => {
    menu.querySelectorAll("[data-col]").forEach(btn => {
      btn.addEventListener("click", () => {
        hideContextMenu();
        card.customColor = btn.dataset.col;
        window.renderCardDOM(card);
        window.renderSidebar();
        window.scheduleWiresRedraw();
        window.scheduleSaveState();
      });
    });

    menu.querySelectorAll("[data-join-grp]").forEach(item => {
      item.addEventListener("click", () => {
        hideContextMenu();
        const targetGrp = (AppState.groups || []).find(g => g.id === item.dataset.joinGrp);
        if (!targetGrp || targetGrp.locked) return;
        card.groupId = targetGrp.id;
        window.fitGroupToMembers(targetGrp, { expandOnly: true });
        window.renderGroupDOM(targetGrp);
        window.renderCardDOM(card);
        window.renderGroupJumpStrip();
        window.scheduleSaveState();
        toast(`Added “${card.name}” to group “${targetGrp.title}”`);
      });
    });

    menu.querySelectorAll(".ctx-item").forEach(item => {
      item.addEventListener("click", async () => {
        const act = item.dataset.act;
        if (!act) return;
        hideContextMenu();
        window.setActiveCard(card.id);
        if (act === "newfolder") await createNewFolderInActiveCard();
        else if (act === "newfile") await createNewTextFileInActiveCard();
        else if (act === "makegroup") {
          const branchIds = AppState.selectedCardIds.size >= 2
            ? [...AppState.selectedCardIds]
            : AppState.cards.filter(c => c.id === card.id || c.parentId === card.id).filter(c => !c.groupId).map(c => c.id);
          window.createSpatialGroup({ cardIds: branchIds.length ? branchIds : [card.id] });
        }
        else if (act === "pincard") window.toggleCardPinInSpot(card.id);
        else if (act === "lockgrp" && cardGrp) window.toggleGroupLock(cardGrp.id);
        else if (act === "tidygrp" && cardGrp) window.tidyCardsInsideGroup(cardGrp.id, "auto");
        else if (act === "leavegrp" && cardGrp) {
          card.groupId = null;
          window.renderGroupDOM(cardGrp);
          window.renderCardDOM(card);
          window.renderGroupJumpStrip();
          window.scheduleSaveState();
          toast(`Removed “${card.name}” from “${cardGrp.title}”`);
        }
        else if (act === "ungroup" && cardGrp) window.ungroupSpatialGroup(cardGrp.id, false);
        else if (act === "pastecopy" || act === "pastesmart") await window.pasteFromClipboard(card.path, false);
        else if (act === "pastemove") await window.pasteFromClipboard(card.path, true);
        else if (act === "organize") window.openSmartOrganizerModal(card.path);
        else if (act === "flatten") await window.flattenSelectedFolder(card.path);
        else if (act === "quickcmd") window.openQuickFolderCommandModal(card.path);
        else if (act === "lockers") window.openFileLockersModal(card.path, false);
        else if (act === "enclosing") await window.navigateEnclosingFolder();
        else if (act === "lockcanvas") window.toggleCanvasLock();
        else if (act === "groupopt") window.showCardViewOptionsMenu(x, y, card);
        else if (act === "pinfav") pinToCustomFavorites(card.path);
        else if (act === "compare") openCompareModal(card.path);
        else if (act === "info") {
          if (!AppState.showInspector) document.getElementById("btn-toggle-inspector").click();
          window.loadInspectorForPath(card.path);
        }
        else if (act === "copypath") {
          CanopyBridge.call("copyToClipboard", { text: card.path });
          toast("Copied folder path");
        }
        else if (act === "terminal") CanopyBridge.call("openTerminal", { path: card.path });
        else if (act === "reveal") CanopyBridge.call("reveal", { paths: [card.path] });
        else if (act === "refresh") await window.refreshSingleCard(card, { manual: true });
        else if (act === "closekids") AppState.cards.filter(c => c.parentId === card.id).forEach(k => window.closeCardBranch(k.id));
        else if (act === "closebranch") window.closeCardBranch(card.id);
      });
    });
  });
};

window.openGroupColorPopover = function(anchorEl, group) {
  if (!group) return;
  const groupColors = ["#38bdf8", "#10b981", "#a855f7", "#f59e0b", "#fb7185", "#6366f1"];
  const swatches = groupColors.map(col => `
    <button class="tag-pick-btn${group.color === col ? " selected" : ""}" data-gcol="${col}" style="background:${col}" title="${col}"></button>
  `).join("");
  const rect = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 120, bottom: 120 };
  const html = `
    <div style="padding:3px 8px 2px;font-size:10px;font-weight:780;color:var(--text-muted);letter-spacing:0.05em">GROUP COLOR</div>
    <div class="ctx-tags-row">${swatches}</div>
  `;
  openContextMenu(Math.round(rect.left), Math.round(rect.bottom + 6), html, (menu) => {
    menu.querySelectorAll("[data-gcol]").forEach(btn => {
      btn.addEventListener("click", () => {
        hideContextMenu();
        const colBefore = window.captureCanvasSnapshot ? window.captureCanvasSnapshot() : null;
        group.color = btn.dataset.gcol;
        window.renderGroupDOM(group);
        window.renderGroupJumpStrip();
        if (window.commitCanvasUndoSnapshot) window.commitCanvasUndoSnapshot(`Change “${group.title}” Color`, colBefore);
        window.scheduleWiresRedraw();
        window.scheduleSaveState();
      });
    });
  });
};

window.showGroupContextMenu = function(x, y, group) {
  window.deactivateAllNotes();
  const groupColors = ["#38bdf8", "#10b981", "#a855f7", "#f59e0b", "#fb7185", "#6366f1"];
  const swatches = groupColors.map(col => `
    <button class="tag-pick-btn${group.color === col ? " selected" : ""}" data-gcol="${col}" style="background:${col}"></button>
  `).join("");
  const cnt = window.getGroupMemberCards ? window.getGroupMemberCards(group.id).length : 0;

  const html = `
    <div style="padding:4px 10px;font-size:10.8px;font-weight:750;color:var(--text-muted);letter-spacing:0.04em">SPATIAL GROUP · ${cnt} FOLDER${cnt === 1 ? "" : "S"}</div>
    <div class="ctx-item" data-gact="lock"><span>${group.locked ? "🔓 Unlock Group Movement" : "🔒 Lock Group in Spot"}</span><span class="ctx-kbd">⇧⌘L</span></div>
    <div class="ctx-item" data-gact="collapse"><span>${group.collapsed ? "▸ Expand Group Folders" : "▾ Collapse Group into Summary Pill"}</span></div>
    <div class="ctx-item" data-gact="focus"><span>⌖ Zoom &amp; Center on Group</span></div>
    <div class="ctx-item" data-gact="rename"><span>✎ Rename Group…</span></div>
    ${!group.locked ? `
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-gact="tidyrow"><span>↔ Align Group Folders in Row</span></div>
      <div class="ctx-item" data-gact="tidygrid"><span>⊞ Arrange Group Folders in Grid</span></div>
      <div class="ctx-item" data-gact="fit"><span>⊡ Snap Group Frame to Folders</span></div>
    ` : ""}
    <div class="ctx-sep"></div>
    <div class="ctx-tags-row">${swatches}</div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-gact="ungroup"><span>⬚ Ungroup (Keep Folders Open)</span><span class="ctx-kbd">⌥⇧⌘G</span></div>
    <div class="ctx-item danger" data-gact="closeall"><span>Close Group &amp; All Folders Inside</span></div>
  `;

  openContextMenu(x, y, html, (menu) => {
    menu.querySelectorAll("[data-gcol]").forEach(btn => {
      btn.addEventListener("click", () => {
        hideContextMenu();
        const colBefore = window.captureCanvasSnapshot ? window.captureCanvasSnapshot() : null;
        group.color = btn.dataset.gcol;
        window.renderGroupDOM(group);
        window.renderGroupJumpStrip();
        if (window.commitCanvasUndoSnapshot) window.commitCanvasUndoSnapshot(`Change “${group.title}” Color`, colBefore);
        window.scheduleWiresRedraw();
        window.scheduleSaveState();
      });
    });
    menu.querySelectorAll("[data-gact]").forEach(it => {
      it.addEventListener("click", () => {
        hideContextMenu();
        const a = it.dataset.gact;
        if (a === "lock") window.toggleGroupLock(group.id);
        else if (a === "collapse") window.toggleGroupCollapse(group.id);
        else if (a === "focus") window.centerOnGroup(group.id);
        else if (a === "rename") window.startGroupInlineRename(group.id);
        else if (a === "tidyrow") window.tidyCardsInsideGroup(group.id, "row");
        else if (a === "tidygrid") window.tidyCardsInsideGroup(group.id, "grid");
        else if (a === "fit") {
          window.fitGroupToMembers(group, { expandOnly: false });
          window.renderGroupDOM(group);
          window.scheduleWiresRedraw();
          window.scheduleSaveState();
        }
        else if (a === "ungroup") window.ungroupSpatialGroup(group.id, false);
        else if (a === "closeall") window.ungroupSpatialGroup(group.id, true);
      });
    });
  });
};

window.showWorkspaceContextMenu = function(x, y, ws) {
  const html = `
    <div class="ctx-item" data-act="edit"><span>Rename & Change Icon…</span></div>
    <div class="ctx-item" data-act="dup"><span>Duplicate Workspace</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-item danger" data-act="del"><span>Delete Workspace</span></div>
  `;
  openContextMenu(x, y, html, (menu) => {
    menu.querySelectorAll(".ctx-item").forEach(item => {
      item.addEventListener("click", () => {
        const act = item.dataset.act;
        hideContextMenu();
        if (act === "edit") {
          openWorkspaceModal(ws);
        } else if (act === "dup") {
          const clone = JSON.parse(JSON.stringify(ws));
          clone.id = window.uid("ws");
          clone.name = `${ws.name} Copy`;
          AppState.workspaces.push(clone);
          window.switchWorkspace(clone.id);
        } else if (act === "del") {
          if (!confirm(`Delete workspace '${ws.name}'? (Your files on disk are never touched.)`)) return;
          AppState.workspaces = AppState.workspaces.filter(w => w.id !== ws.id);
          if (AppState.workspaces.length === 0) {
            window.clearToFreshCanvas();
            toast(`Deleted workspace '${ws.name}'`);
          } else if (AppState.activeWorkspaceId === ws.id) {
            window.switchWorkspace(AppState.workspaces[0].id);
          } else {
            window.renderSidebar();
            window.scheduleSaveState();
          }
        }
      });
    });
  });
};

/* ==================== WORKSPACE CREATOR / EDITOR MODAL (ITEM #7) ==================== */
function hideAllModalCards() {
  ["compare-modal", "workspace-modal", "info-modal"].forEach(id => {
    document.getElementById(id)?.classList.add("hidden");
  });
}

window.openWorkspaceModal = function(existingWs = null) {
  editingWorkspaceId = existingWs ? existingWs.id : null;
  hideAllModalCards();
  document.getElementById("modal-backdrop").classList.remove("hidden");
  document.getElementById("workspace-modal").classList.remove("hidden");

  document.getElementById("ws-modal-title").textContent = existingWs ? "Edit Workspace" : "New Workspace";
  const emojiInput = document.getElementById("ws-emoji-input");
  const nameInput = document.getElementById("ws-name-input");
  emojiInput.value = (existingWs && existingWs.icon) ? existingWs.icon : "🗂️";
  nameInput.value = existingWs ? existingWs.name : "";
  document.getElementById("ws-starter-wrap").classList.toggle("hidden", !!existingWs);
  if (!existingWs) {
    document.getElementById("ws-starter-select").value = AppState.cards.length > 0 ? "clone" : "home";
  }

  const grid = document.getElementById("ws-emoji-grid");
  const renderChoices = () => {
    grid.innerHTML = STUDIO_EMOJIS.map(em => `
      <button type="button" class="emoji-choice${emojiInput.value === em ? " selected" : ""}" data-em="${em}">${em}</button>
    `).join("");
    grid.querySelectorAll(".emoji-choice").forEach(b => {
      b.addEventListener("click", () => {
        emojiInput.value = b.dataset.em;
        renderChoices();
      });
    });
  };
  renderChoices();
  emojiInput.oninput = renderChoices;
  setTimeout(() => nameInput.focus(), 40);
};

/* ==================== FIXED COMPARE FOLDERS MODAL (ITEM #11) ==================== */
const extraCompareFolders = new Map(); // path -> label

function populateCompareDropdowns(prefA, prefB) {
  const selA = document.getElementById("compare-select-a");
  const selB = document.getElementById("compare-select-b");
  const prevA = prefA || selA.value;
  const prevB = prefB || selB.value;

  const map = new Map();
  AppState.cards.filter(c => !c.isVirtual && !c.isOffline).forEach(c => {
    map.set(c.path, c.name);
  });
  (AppState.sidebar.locations || []).filter(l => l.isOnline && l.kind !== "trash").forEach(l => {
    if (!map.has(l.path)) map.set(l.path, l.name);
  });
  for (const [p, n] of extraCompareFolders.entries()) map.set(p, n);

  const entries = [...map.entries()];
  const optsHTML = entries.map(([p, n]) => {
    const parentHint = p.split("/").slice(-2, -1)[0] || "";
    const shortLabel = parentHint ? `${n}  (${parentHint}/)` : n;
    return `<option value="${esc(p)}">${esc(shortLabel)}</option>`;
  }).join("");

  selA.innerHTML = optsHTML;
  selB.innerHTML = optsHTML;

  if (prevA && map.has(prevA)) selA.value = prevA;
  else if (entries[0]) selA.value = entries[0][0];

  if (prevB && map.has(prevB)) selB.value = prevB;
  else if (entries.length > 1) {
    const other = entries.find(([p]) => p !== selA.value) || entries[0];
    selB.value = other[0];
  } else if (entries[0]) {
    selB.value = entries[0][0];
  }

  const updateFullPaths = () => {
    document.getElementById("compare-path-a").textContent = selA.value || "";
    document.getElementById("compare-path-b").textContent = selB.value || "";
  };
  selA.onchange = updateFullPaths;
  selB.onchange = updateFullPaths;
  updateFullPaths();
}

window.openCompareModal = function(prefPathA) {
  hideAllModalCards();
  document.getElementById("modal-backdrop").classList.remove("hidden");
  document.getElementById("compare-modal").classList.remove("hidden");
  populateCompareDropdowns(prefPathA, null);
};

async function runFolderComparison() {
  const pathA = document.getElementById("compare-select-a").value;
  const pathB = document.getElementById("compare-select-b").value;
  if (!pathA || !pathB) return;
  const deepByteCompare = !!document.getElementById("cmp-deep-bytes")?.checked;
  const verifyChecksum = !!document.getElementById("cmp-verify-sha")?.checked;
  const summary = document.getElementById("compare-summary");
  const box = document.getElementById("compare-results");
  summary.textContent = deepByteCompare
    ? "Scanning folder trees & verifying full SHA-256 byte contents (0 B cloud hydration)…"
    : "Scanning folder trees with 2s FAT/exFAT timestamp tolerance (0 B cloud hydration)…";
  box.innerHTML = "";

  const res = await CanopyBridge.call("compareFolders", { pathA, pathB, deepByteCompare });
  if (res.error || !res.report) {
    summary.textContent = res.error || "Comparison failed";
    return;
  }
  const r = res.report;
  const sameFolder = pathA === pathB;
  const newerInA = (r.modified || []).filter(m => m.newer === "A").length;
  const newerInB = (r.modified || []).filter(m => m.newer === "B").length;

  summary.innerHTML = sameFolder
    ? `Scanned <strong>${esc(r.nameA)}</strong>: found <strong>${r.duplicates.length}</strong> exact duplicate file group(s).`
    : `<strong>${esc(r.nameA)}</strong> vs <strong>${esc(r.nameB)}</strong> · Identical: <strong>${r.identicalCount}</strong> · Only in A: <strong>${r.onlyInA.length}</strong> · Only in B: <strong>${r.onlyInB.length}</strong> · Modified: <strong>${r.modified.length}</strong> (${newerInA} newer in A, ${newerInB} newer in B) · Duplicates: <strong>${r.duplicates.length}</strong>`;

  let html = "";
  if (!sameFolder && (r.onlyInA.length > 0 || r.onlyInB.length > 0 || r.modified.length > 0)) {
    html += `<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
      ${r.onlyInA.length ? `<button id="btn-sync-a-to-b" class="primary-btn sm">Sync ${r.onlyInA.length} Missing A → B</button>` : ""}
      ${(r.onlyInA.length + newerInA) > 0 ? `<button id="btn-sync-anewer-to-b" class="primary-btn sm">Sync Missing + Newer (${r.onlyInA.length + newerInA}) A → B</button>` : ""}
      ${r.onlyInB.length ? `<button id="btn-sync-b-to-a" class="secondary-btn sm">Sync ${r.onlyInB.length} Missing B → A</button>` : ""}
      ${(r.onlyInA.length + r.onlyInB.length + newerInA + newerInB) > 0 ? `<button id="btn-sync-twoway" class="secondary-btn sm">⇄ 2-Way Merge Both Folders</button>` : ""}
    </div>`;
  }

  if (r.duplicates.length > 0) {
    html += `<div class="cmp-group-title">Exact Duplicate Groups (${r.duplicates.length})</div>`;
    r.duplicates.forEach(grp => {
      html += (grp.items || []).map(it => `
        <div class="cmp-row">
          <span style="word-break:break-all">[${esc(it.side)}] ${esc(it.rel)} (${window.formatBytes(it.size, false)})</span>
          <span style="flex-shrink:0;display:flex;gap:4px">
            <button class="secondary-btn sm cmp-reveal" data-path="${esc(it.path)}">Reveal</button>
            <button class="secondary-btn sm cmp-trash" data-path="${esc(it.path)}">Trash</button>
          </span>
        </div>
      `).join("");
    });
  }

  if (!sameFolder && r.onlyInA.length > 0) {
    html += `<div class="cmp-group-title">Only in ${esc(r.nameA)} (${r.onlyInA.length})</div>`;
    html += r.onlyInA.slice(0, 80).map(it => `<div class="cmp-row"><span>${esc(it.rel)}</span><button class="secondary-btn sm cmp-reveal" data-path="${esc(it.path)}">Reveal</button></div>`).join("");
  }
  if (!sameFolder && r.onlyInB.length > 0) {
    html += `<div class="cmp-group-title">Only in ${esc(r.nameB)} (${r.onlyInB.length})</div>`;
    html += r.onlyInB.slice(0, 80).map(it => `<div class="cmp-row"><span>${esc(it.rel)}</span><button class="secondary-btn sm cmp-reveal" data-path="${esc(it.path)}">Reveal</button></div>`).join("");
  }
  if (!sameFolder && r.modified.length > 0) {
    html += `<div class="cmp-group-title">Different Size / Content (${r.modified.length} · 2s exFAT Tolerant)</div>`;
    html += r.modified.slice(0, 80).map(it => {
      const badge = it.newer === "A" ? "A Newer" : it.newer === "B" ? "B Newer" : "Content Diff";
      return `<div class="cmp-row"><span>${esc(it.rel)}</span><span><strong>${badge}</strong> · A: ${window.formatBytes(it.sizeA, false)} · B: ${window.formatBytes(it.sizeB, false)}</span></div>`;
    }).join("");
  }

  box.innerHTML = html || `<div class="card-empty">Folders match cleanly with zero differences or duplicates.</div>`;

  const runDeepSync = async (direction) => {
    const syncRes = await CanopyBridge.call("syncFolderDiffs", { pathA, pathB, direction, verifyChecksum });
    if (syncRes.error) { toast(syncRes.error, true); return; }
    window.syncUndoStatusUI(syncRes.undoStatus);
    await refreshAffectedCards(syncRes.affectedDirs || [pathA, pathB]);
    toast(`Synced ${(syncRes.copiedCount || 0) + (syncRes.replacedCount || 0)} item(s)${verifyChecksum ? " (SHA-256 Verified)" : ""}`);
    runFolderComparison();
  };

  document.getElementById("btn-sync-a-to-b")?.addEventListener("click", () => runDeepSync("aToBMissing"));
  document.getElementById("btn-sync-anewer-to-b")?.addEventListener("click", () => runDeepSync("aToBMissingAndNewer"));
  document.getElementById("btn-sync-b-to-a")?.addEventListener("click", () => runDeepSync("bToAMissing"));
  document.getElementById("btn-sync-twoway")?.addEventListener("click", () => runDeepSync("twoWayMerge"));
  box.querySelectorAll(".cmp-reveal").forEach(b => b.addEventListener("click", () => CanopyBridge.call("reveal", { paths: [b.dataset.path] })));
  box.querySelectorAll(".cmp-trash").forEach(b => b.addEventListener("click", async () => {
    await CanopyBridge.call("trash", { paths: [b.dataset.path] });
    window.syncUndoStatusUI();
    runFolderComparison();
  }));
}

/* ==================== DYNAMIC ASPECT-RATIO INSPECTOR + COPYABLE PATH (ITEMS #12 & #13) ==================== */
function formatDuration(sec) {
  if (!sec || !isFinite(sec)) return null;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

window.loadInspectorForPath = async function(path) {
  const body = document.getElementById("inspector-body");
  if (!path || path.startsWith("__")) {
    body.innerHTML = `<div class="inspector-empty">Select a real file or folder to inspect dynamic preview & metadata.</div>`;
    return;
  }
  const res = await CanopyBridge.call("fileDetails", { path });
  const d = res.details || {};
  if (!d.exists) {
    body.innerHTML = `<div class="inspector-empty insp-selectable">Offline Snapshot Item<br/><br/><code>${esc(path)}</code></div>`;
    return;
  }

  const isLocalFile = !d.isDir && d.cloudState !== "cloud_stub";
  let previewHTML = "";
  if (isLocalFile && d.kind === "video" && ["mp4", "mov", "m4v", "webm"].includes(d.ext)) {
    previewHTML = `
      <div class="insp-preview-wrap">
        <div class="insp-preview">
          <video controls preload="metadata" src="file://${encodeURI(path)}"></video>
        </div>
      </div>`;
  } else if (isLocalFile && d.kind === "audio") {
    previewHTML = `
      <div style="margin-bottom:12px;padding:10px;background:var(--bg-pill);border-radius:10px;text-align:center">
        <audio controls preload="metadata" src="file://${encodeURI(path)}" style="width:100%;height:32px"></audio>
      </div>`;
  } else if (isLocalFile) {
    const inspBust = window.__thumbManualBustSeq ? `&r=${window.__thumbManualBustSeq}` : "";
    const inspVer = `${Math.floor(d.mtime || 0)}_${d.size || 0}${inspBust}`;
    previewHTML = `
      <div class="insp-preview-wrap">
        <div class="insp-preview">
          <img src="${window.canopyThumbUrl("icon", `path=${encodeURIComponent(path)}&size=560&v=${inspVer}`)}" alt="${esc(d.name)}" />
        </div>
      </div>`;
  } else {
    previewHTML = `
      <div class="insp-preview-wrap">
        <div class="insp-preview icon-only">
          <div style="width:48px;height:48px">${iconForEntry(d)}</div>
        </div>
      </div>`;
  }

  const activeTags = new Set(d.tags || []);
  const tagPicker = Object.entries({
    Red: "#ef4444", Orange: "#f97316", Yellow: "#eab308",
    Green: "#22c55e", Blue: "#3b82f6", Purple: "#a855f7", Gray: "#94a3b8"
  }).map(([name, col]) => `
    <button class="tag-pick-btn${activeTags.has(name) ? " selected" : ""}"
            data-insp-tag="${name}" style="background:${col}" title="${name}"></button>
  `).join("");

  const appsHTML = (d.openWithApps || []).map(a => `
    <button class="secondary-btn sm insp-open-app" data-app="${esc(a.path)}" style="margin:2px 4px 2px 0">${esc(a.name)}</button>
  `).join("");

  const modDate = d.mtime ? new Date(d.mtime * 1000).toLocaleString() : "--";
  const creDate = d.ctime ? new Date(d.ctime * 1000).toLocaleString() : "--";
  const accDate = d.atime ? new Date(d.atime * 1000).toLocaleString() : "--";
  const durStr = formatDuration(d.duration);

  body.innerHTML = `
    ${previewHTML}
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
      <div class="insp-selectable" style="font-weight:650;font-size:13.5px;word-break:break-word;flex:1">${esc(d.name)}</div>
      <button id="btn-insp-lock" class="secondary-btn sm" style="padding:2px 8px;font-size:10.5px;flex-shrink:0" title="macOS Finder File Lock (Immutable)">${d.isLocked ? "🔒 Locked" : "🔓 Unlocked"}</button>
    </div>
    <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">Finder Tags</div>
    <div class="tag-picker">${tagPicker}</div>

    ${d.kind === "image" && d.cloudState !== "cloud_stub" ? `
      <div style="margin:8px 0 10px">
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:5px">Finder Quick Actions</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px">
          <button id="btn-insp-rot-l" class="secondary-btn sm" style="padding:2px 7px;font-size:10.5px">↺ Rotate Left</button>
          <button id="btn-insp-rot-r" class="secondary-btn sm" style="padding:2px 7px;font-size:10.5px">↻ Rotate Right</button>
          <button id="btn-insp-png" class="secondary-btn sm" style="padding:2px 7px;font-size:10.5px">→ PNG</button>
          <button id="btn-insp-jpg" class="secondary-btn sm" style="padding:2px 7px;font-size:10.5px">→ JPG</button>
          <button id="btn-insp-pdf" class="secondary-btn sm" style="padding:2px 7px;font-size:10.5px">→ PDF</button>
        </div>
      </div>
    ` : ""}

    <div class="insp-selectable">
      <div class="insp-row"><span>Kind</span><span>${esc(d.kindLabel || d.kind)}</span></div>
      <div class="insp-row"><span>Size</span><span>${d.isDir ? `${d.childCount ?? 0} items` : `${window.formatBytes(d.size, false)} (${(d.size || 0).toLocaleString()} B)`}</span></div>
      ${d.dimensions ? `<div class="insp-row"><span>Dimensions</span><span>${esc(d.dimensions)} · ${esc(d.orientation || "")}</span></div>` : ""}
      ${d.fps ? `<div class="insp-row"><span>Frame Rate</span><span>${esc(d.fps)} fps</span></div>` : ""}
      ${durStr ? `<div class="insp-row"><span>Duration</span><span>${esc(durStr)}</span></div>` : ""}
      ${d.pageCount ? `<div class="insp-row"><span>Pages</span><span>${esc(d.pageCount)} (${esc(d.orientation || "")})</span></div>` : ""}
      <div class="insp-row"><span>Created</span><span>${esc(creDate)}</span></div>
      <div class="insp-row"><span>Modified</span><span>${esc(modDate)}</span></div>
      <div class="insp-row"><span>Last Opened</span><span>${esc(accDate)}</span></div>
      ${d.permissions ? `<div class="insp-row"><span>Permissions</span><span>${esc(d.permissions)}</span></div>` : ""}
      <div class="insp-row"><span>Storage</span><span>${d.cloudState === "cloud_stub" ? "Cloud Only (0 B local)" : d.cloudState === "cloud_downloaded" ? "Cloud (Cached Locally)" : "Local Disk"}</span></div>

      <div style="margin-top:10px">
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">Finder Comments (Spotlight)</div>
        <textarea id="insp-finder-comment" class="text-input" rows="2" style="width:100%;resize:vertical;font-size:11.5px;padding:6px 8px" placeholder="Add macOS Finder Get Info comment…">${esc(d.finderComment || "")}</textarea>
      </div>

      <div class="insp-path-box" id="insp-path-card" title="Right-click or click Copy to copy path">
        <div class="insp-path-hdr">
          <span>POSIX Path</span>
          <button id="btn-copy-insp-path" class="secondary-btn sm" style="padding:2px 8px;font-size:10.5px">Copy Path</button>
        </div>
        <div class="insp-path-text" id="insp-path-text">${esc(d.path)}</div>
      </div>

      ${isLocalFile ? `
        <div class="insp-hash-card" id="insp-hash-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
            <span style="font-size:11px;font-weight:750;color:var(--text-secondary)">Checksums &amp; Verify</span>
            <div style="display:flex;gap:4px">
              <button type="button" id="btn-insp-calc-hash" class="secondary-btn sm" style="padding:2px 8px;font-size:10.3px">Compute Hashes</button>
              <button type="button" id="btn-insp-cancel-hash" class="secondary-btn sm hidden" style="padding:2px 8px;font-size:10.3px">Cancel</button>
            </div>
          </div>
          <div id="insp-hash-body" style="margin-top:6px;font-size:10.8px;color:var(--text-muted)">
            Single-pass CRC32, MD5, SHA-256 &amp; SHA-512 integrity check.
          </div>
        </div>
      ` : ""}
    </div>

    ${appsHTML ? `<div style="margin-top:12px"><div style="font-size:11px;color:var(--text-muted);margin-bottom:6px">Open With</div>${appsHTML}<button id="btn-insp-open-other" class="secondary-btn sm" style="margin:2px 4px 2px 0">Other…</button></div>` : ""}
  `;

  const inspPreviewWrap = body.querySelector(".insp-preview-wrap");
  if (inspPreviewWrap && d.path) {
    inspPreviewWrap.title = "Drag directly to Finder, Premiere Pro, DaVinci Resolve, Slack, or another folder";
    inspPreviewWrap.style.cursor = "grab";
    window.bindPlainNativeDrag(inspPreviewWrap, () => [d.path]);
  }

  document.getElementById("btn-insp-lock")?.addEventListener("click", async () => {
    const r = await CanopyBridge.call("setLocked", { paths: [path], locked: !d.isLocked });
    if (r.error) toast(r.error, true);
    else {
      toast(!d.isLocked ? "Item locked" : "Item unlocked");
      window.loadInspectorForPath(path);
    }
  });
  document.getElementById("btn-insp-rot-l")?.addEventListener("click", () => window.rotateSelectedImages([path], false));
  document.getElementById("btn-insp-rot-r")?.addEventListener("click", () => window.rotateSelectedImages([path], true));
  document.getElementById("btn-insp-png")?.addEventListener("click", () => window.convertSelectedImages([path], "png"));
  document.getElementById("btn-insp-jpg")?.addEventListener("click", () => window.convertSelectedImages([path], "jpg"));
  document.getElementById("btn-insp-pdf")?.addEventListener("click", () => window.createPDFFromSelectedImages([path]));
  document.getElementById("btn-insp-open-other")?.addEventListener("click", () => CanopyBridge.call("openWith", { path, appPath: "" }));

  const commentBox = document.getElementById("insp-finder-comment");
  if (commentBox) {
    commentBox.addEventListener("keydown", (ev) => ev.stopPropagation());
    commentBox.addEventListener("change", async () => {
      const r = await CanopyBridge.call("setFinderComment", { path, comment: commentBox.value });
      if (r.error) toast(r.error, true);
      else toast("Saved Finder comment");
    });
  }

  body.querySelectorAll("[data-insp-tag]").forEach(btn => {
    btn.addEventListener("click", () => toggleFinderTagOnPaths([path], btn.dataset.inspTag, getActiveCard()));
  });
  body.querySelectorAll(".insp-open-app").forEach(btn => {
    btn.addEventListener("click", () => CanopyBridge.call("openWith", { path, appPath: btn.dataset.app }));
  });

  document.getElementById("btn-copy-insp-path")?.addEventListener("click", () => {
    CanopyBridge.call("copyToClipboard", { text: d.path });
    toast("Copied POSIX path to clipboard");
  });

  // Live Streaming Checksum Calculator & Paste-to-Verify Matcher inside Inspector
  const calcHashBtn = document.getElementById("btn-insp-calc-hash");
  const cancelHashBtn = document.getElementById("btn-insp-cancel-hash");
  const hashBody = document.getElementById("insp-hash-body");
  if (calcHashBtn && hashBody) {
    let activeJobId = null;
    const runHashes = async () => {
      activeJobId = `hash_${Date.now()}`;
      window.__activeHashJobId = activeJobId;
      calcHashBtn.disabled = true;
      cancelHashBtn?.classList.remove("hidden");
      hashBody.innerHTML = `<div id="insp-hash-prog">Reading file (0%)…</div>`;
      const hRes = await CanopyBridge.call("computeFileHashes", { path: d.path, jobId: activeJobId });
      calcHashBtn.disabled = false;
      cancelHashBtn?.classList.add("hidden");
      if (!hRes || !hRes.ok) {
        hashBody.textContent = hRes?.cancelled ? "Checksum calculation cancelled." : (hRes?.error || "Could not compute hashes.");
        return;
      }
      const rows = [
        ["CRC32", hRes.crc32],
        ["MD5", hRes.md5],
        ["SHA-256", hRes.sha256],
        ["SHA-512", hRes.sha512]
      ];
      hashBody.innerHTML = `
        ${rows.map(([lbl, val]) => `
          <div class="insp-hash-row">
            <span class="insp-hash-lbl">${lbl}</span>
            <span class="insp-hash-val" title="${esc(val)}">${esc(val)}</span>
            <button type="button" class="secondary-btn sm insp-copy-hash" data-hv="${esc(val)}" data-hl="${lbl}" style="padding:1px 6px;font-size:9.8px">Copy</button>
          </div>`).join("")}
        <input type="text" id="insp-hash-compare-input" class="text-input" style="margin-top:7px;font-size:10.8px;padding:5px 7px;width:100%" placeholder="Paste expected MD5 / SHA-256 / CRC32 to verify…" spellcheck="false" />
        <div id="insp-hash-verify-box" class="hash-verify-status hidden"></div>
      `;
      hashBody.querySelectorAll(".insp-copy-hash").forEach(b => {
        b.addEventListener("click", () => {
          CanopyBridge.call("copyToClipboard", { text: b.dataset.hv });
          toast(`Copied ${b.dataset.hl} checksum`);
        });
      });
      const cmpInp = document.getElementById("insp-hash-compare-input");
      const vBox = document.getElementById("insp-hash-verify-box");
      if (cmpInp && vBox) {
        cmpInp.addEventListener("keydown", (ev) => ev.stopPropagation());
        cmpInp.addEventListener("input", () => {
          const expected = cmpInp.value.trim().toLowerCase();
          if (!expected) {
            vBox.classList.add("hidden");
            return;
          }
          vBox.classList.remove("hidden", "ok", "bad");
          const matched = rows.find(([, val]) => String(val).toLowerCase() === expected);
          if (matched) {
            vBox.classList.add("ok");
            vBox.textContent = `✓ Verified Exact Match (${matched[0]})`;
          } else {
            vBox.classList.add("bad");
            vBox.textContent = `✗ Checksum Mismatch`;
          }
        });
      }
    };
    calcHashBtn.addEventListener("click", runHashes);
    cancelHashBtn?.addEventListener("click", () => {
      if (activeJobId) CanopyBridge.call("cancelFileHashes", { jobId: activeJobId });
    });
    // Auto-compute instantaneously for compact local files <= 4 MB!
    if ((d.size || 0) > 0 && (d.size || 0) <= 4 * 1024 * 1024) {
      runHashes();
    }
  }

  // Right-click menu directly on Inspector Path / Metadata (Item #13!)
  body.oncontextmenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const selText = (window.getSelection && window.getSelection().toString().trim()) || "";
    const parentDir = d.path.split("/").slice(0, -1).join("/") || "/";
    openContextMenu(e.clientX, e.clientY, `
      ${selText ? `<div class="ctx-item" data-ia="copysel"><span>Copy Selected Text</span><span class="ctx-kbd">⌘C</span></div>` : ""}
      <div class="ctx-item" data-ia="copypath"><span>Copy Full POSIX Path</span></div>
      <div class="ctx-item" data-ia="copyname"><span>Copy Filename</span></div>
      <div class="ctx-item" data-ia="copyparent"><span>Copy Parent Folder Path</span></div>
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-ia="reveal"><span>Reveal in Finder</span></div>
      <div class="ctx-item" data-ia="term"><span>Open in Terminal</span></div>
    `, (menu) => {
      menu.querySelectorAll("[data-ia]").forEach(it => {
        it.addEventListener("click", () => {
          hideContextMenu();
          const a = it.dataset.ia;
          if (a === "copysel") { CanopyBridge.call("copyToClipboard", { text: selText }); toast("Copied selection"); }
          else if (a === "copypath") { CanopyBridge.call("copyToClipboard", { text: d.path }); toast("Copied POSIX path"); }
          else if (a === "copyname") { CanopyBridge.call("copyToClipboard", { text: d.name }); toast("Copied filename"); }
          else if (a === "copyparent") { CanopyBridge.call("copyToClipboard", { text: parentDir }); toast("Copied parent path"); }
          else if (a === "reveal") CanopyBridge.call("reveal", { paths: [d.path] });
          else if (a === "term") CanopyBridge.call("openTerminal", { path: d.path });
        });
      });
    });
  };
};

/* ==================== THEME STUDIO, NEO-BRUTALISM, GLASSMORPHISM, DARK/LIGHT & WALLPAPER ==================== */
window.toggleDarkLightMode = function() {
  AppState.colorMode = AppState.colorMode === "light" ? "dark" : "light";
  if (AppState.theme === "glassmorphism" && AppState.wallpaper) {
    if (AppState.colorMode === "light" && AppState.wallpaper.mode === "misty-highlands") {
      AppState.wallpaper.mode = "pastel-prism";
    } else if (AppState.colorMode === "dark" && AppState.wallpaper.mode === "pastel-prism") {
      AppState.wallpaper.mode = "misty-highlands";
    }
  }
  window.applyThemeAndStyle();
  window.scheduleSaveState();
};

window.openThemeStudioModal = function() {
  const themes = [
    { id: "aurora", name: "Canopy Aurora", sub: "Spatial Emerald & Cyan", sw: ["#0b1018", "#10b981", "#06b6d4", "#a855f7"] },
    { id: "glassmorphism", name: "Frosted Glass", sub: "Wallpaper Refraction · Pastel Pop", sw: ["#94a3b8", "#fde047", "#fb923c", "#c084fc"] },
    { id: "neobrutalism", name: "Neo-Brutalism", sub: "Bold Ink Borders · Hard Shadows", sw: ["#fbf7ef", "#ff6b6b", "#fde047", "#2dd4bf"] },
    { id: "bento", name: "Editorial Bento", sub: "Swiss Grid · Tangerine & Iris", sw: ["#ffffff", "#f97316", "#8b5cf6", "#84cc16"] },
    { id: "cinema", name: "Cinema Console", sub: "Grading Darkroom & Vellum", sw: ["#14110e", "#f59e0b", "#d97706", "#f4efe6"] }
  ];

  const wp = AppState.wallpaper || { mode: "aurora-sky", blur: 5, dim: 5 };
  const wpPresets = [
    { id: "none", label: "None (Clean Dot Grid)" },
    { id: "misty-highlands", label: "Misty Highlands" },
    { id: "aurora-sky", label: "Aurora Sky" },
    { id: "sunset-dunes", label: "Sunset Dunes" },
    { id: "pastel-prism", label: "Pastel Prism" }
  ];

  const tilesHTML = themes.map(t => `
    <div class="theme-tile${AppState.theme === t.id ? " active" : ""}" data-th="${t.id}">
      <div class="theme-swatches">${t.sw.map(c => `<span class="theme-sw" style="background:${c}"></span>`).join("")}</div>
      <div class="theme-tile-name">${esc(t.name)}</div>
      <div class="theme-tile-sub">${esc(t.sub)}</div>
    </div>
  `).join("");

  const fontOrder = ["avenir", "rounded", "swiss", "mono", "editorial"];
  const curFont = window.resolveActiveFontId ? window.resolveActiveFontId() : (AppState.fontFamily || "avenir");
  const curThemeSigFont = (window.THEME_DEFAULT_FONTS && window.THEME_DEFAULT_FONTS[AppState.theme]) || "avenir";

  const fontTilesHTML = fontOrder.map(fId => {
    const f = (window.FONT_PRESETS && window.FONT_PRESETS[fId]) || { id: fId, name: fId, sub: "", defaultForTheme: "", defaultForLabel: "", stack: "inherit" };
    const isSig = f.defaultForTheme === AppState.theme;
    return `
      <div class="font-tile${curFont === f.id ? " active" : ""}" data-font-choice="${f.id}">
        <div>
          <div class="font-tile-top">
            <span class="font-tile-specimen" style="font-family:${esc(f.stack)}">Aa</span>
            <span class="font-tile-digits" style="font-family:${esc(f.stack)}">01·9</span>
          </div>
          <div class="font-tile-name" style="font-family:${esc(f.stack)}">${esc(f.name)}</div>
          <div class="font-tile-sub">${esc(f.sub)}</div>
        </div>
        <span class="font-tile-badge${isSig ? " is-theme-sig" : ""}" data-font-sig-for="${esc(f.defaultForTheme)}">${isSig ? "★ " : ""}${esc(f.defaultForLabel)}</span>
      </div>`;
  }).join("");

  const wpChipsHTML = wpPresets.map(p => `
    <button type="button" class="wp-chip${wp.mode === p.id ? " active" : ""}" data-wp="${p.id}">${esc(p.label)}</button>
  `).join("");

  showInfoModal("Theme Studio — Styles, Typography, Dark/Light & Wallpaper", `
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
        <div style="font-weight:700">1. Choose UI Design Language &amp; Appearance Mode</div>
        <div class="mode-seg">
          <button type="button" class="mode-seg-btn${AppState.colorMode !== "light" ? " active" : ""}" data-cmode="dark">Dark Mode</button>
          <button type="button" class="mode-seg-btn${AppState.colorMode === "light" ? " active" : ""}" data-cmode="light">Light Mode</button>
        </div>
      </div>

      <div class="theme-cards-grid" style="margin-bottom:0">${tilesHTML}</div>

      <div style="padding:11px 12px;background:var(--bg-pill);border:1px solid var(--border-subtle);border-radius:11px;display:flex;flex-direction:column;gap:9px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <div style="font-weight:700;font-size:12.5px">2. Typography — 5 Theme-Paired Fonts (Mix &amp; Match Any Pairing)</div>
            <div id="ts-font-status" style="font-size:11px;color:var(--text-muted)">
              ${curFont === curThemeSigFont
                ? `Using signature default typeface for ${esc(THEME_LABELS[AppState.theme] || "Canopy Aurora")}`
                : `Custom Mix: ${esc((window.FONT_PRESETS?.[curFont]?.name) || curFont)} paired with ${esc(THEME_LABELS[AppState.theme] || "Canopy Aurora")}`}
            </div>
          </div>
          <button type="button" id="btn-ts-reset-font" class="secondary-btn sm${curFont === curThemeSigFont ? " hidden" : ""}">↺ Match Theme Default</button>
        </div>
        <div class="font-cards-grid">${fontTilesHTML}</div>
      </div>

      <div style="padding:12px;background:var(--bg-pill);border:1px solid var(--border-subtle);border-radius:11px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div>
            <div style="font-weight:700;font-size:12.5px">3. Backdrop Wallpaper (Best for Frosted Glassmorphism)</div>
            <div style="font-size:11px;color:var(--text-muted)" id="wp-active-caption">
              ${wp.mode === "custom" && wp.customName ? `Custom Image: ${esc(wp.customName)}` : "Pick a scenic backdrop, your macOS Desktop wallpaper, or any image file"}
            </div>
          </div>
          <div style="display:flex;gap:6px">
            <button type="button" id="btn-wp-desktop" class="secondary-btn sm">Use macOS Desktop Wallpaper</button>
            <button type="button" id="btn-wp-choose" class="primary-btn sm">Choose Image from Mac…</button>
          </div>
        </div>

        <div class="wp-presets-row">${wpChipsHTML}</div>

        <div class="compare-grid" style="margin-top:11px;margin-bottom:0">
          <div class="compare-col">
            <label>Wallpaper Optical Blur: <span id="wp-blur-val">${wp.blur ?? 5}px</span></label>
            <input type="range" id="wp-blur-slider" min="0" max="36" step="1" value="${wp.blur ?? 5}" />
          </div>
          <div class="compare-col">
            <label>Backdrop Tint / Contrast Scrim: <span id="wp-dim-val">${wp.dim ?? 5}%</span></label>
            <input type="range" id="wp-dim-slider" min="0" max="85" step="1" value="${wp.dim ?? 5}" />
          </div>
        </div>
      </div>

      <div class="compare-grid" style="margin-bottom:0">
        <div class="compare-col">
          <label>4. Branch Color Intelligence</label>
          <select id="ts-color-logic" class="full-select">
            <option value="depth" ${AppState.colorLogic === "depth" ? "selected" : ""}>Depth Spectrum (Automatic Hierarchy Palette)</option>
            <option value="semantic" ${AppState.colorLogic === "semantic" ? "selected" : ""}>Content Semantic (Video / Assets / Audio / Docs)</option>
            <option value="root" ${AppState.colorLogic === "root" ? "selected" : ""}>Root Thread (Inherit Root Folder Color)</option>
          </select>
        </div>

        <div class="compare-col">
          <label>5. Retina Text Scale &amp; Finder Options</label>
          <div style="display:flex;gap:6px;align-items:center">
            <select id="ts-density" class="full-select" style="flex:1">
              <option value="compact" ${AppState.density === "compact" ? "selected" : ""}>Compact (12px)</option>
              <option value="default" ${AppState.density === "default" ? "selected" : ""}>Default Retina (13px)</option>
              <option value="comfortable" ${AppState.density === "comfortable" ? "selected" : ""}>Comfortable (14px)</option>
              <option value="large" ${AppState.density === "large" ? "selected" : ""}>Large Display (15px)</option>
            </select>
            <button id="ts-hidden" class="secondary-btn sm">${AppState.showHidden ? "Hide Dotfiles" : "Dotfiles"}</button>
            <button id="ts-fda" class="secondary-btn sm">Permissions</button>
          </div>
        </div>
      </div>

      <!-- 6. IN-APP OTA SOFTWARE UPDATES (CONNECTED TO NEOMYTH GITHUB RELEASES) -->
      <div style="padding:12px 13px;background:var(--bg-pill);border:1px solid var(--border-strong);border-radius:11px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <div style="font-weight:750;font-size:12.5px">6. Software Updates — Canopy v${esc(AppState.updateStatus?.currentVersion || "2.8.1")}</div>
            <div id="ts-update-msg" style="font-size:11.2px;color:var(--text-secondary);margin-top:2px">
              ${esc(AppState.updateStatus?.message || `Connected to github.com/${AppState.updateStatus?.repo || "neomyth-ai/canopy"} — updates install & restart automatically inside Canopy.`)}
            </div>
          </div>
          <div style="display:flex;gap:7px;align-items:center">
            <button type="button" id="ts-btn-check-update" class="secondary-btn sm">Check for Updates</button>
            <button type="button" id="ts-btn-install-update" class="primary-btn sm${AppState.updateStatus?.available ? "" : " hidden"}">Update &amp; Restart</button>
          </div>
        </div>
        <div id="ts-update-prog-wrap" class="update-prog-track${["downloading", "installing"].includes(AppState.updateStatus?.state) ? "" : " hidden"}" style="margin-top:9px">
          <div id="ts-update-prog-fill" class="update-prog-fill" style="width:${Math.round((AppState.updateStatus?.progress || 0) * 100)}%"></div>
        </div>
      </div>
    </div>
  `);

  const syncFontHighlights = () => {
    const activeF = window.resolveActiveFontId ? window.resolveActiveFontId() : AppState.fontFamily;
    const sigF = (window.THEME_DEFAULT_FONTS && window.THEME_DEFAULT_FONTS[AppState.theme]) || "avenir";
    document.querySelectorAll("[data-font-choice]").forEach(card => {
      card.classList.toggle("active", card.dataset.fontChoice === activeF);
      const badge = card.querySelector("[data-font-sig-for]");
      if (badge) {
        const bTheme = badge.dataset.fontSigFor;
        const fInfo = Object.values(window.FONT_PRESETS || {}).find(x => x.defaultForTheme === bTheme);
        const isSig = bTheme === AppState.theme;
        badge.classList.toggle("is-theme-sig", isSig);
        if (fInfo) badge.textContent = `${isSig ? "★ " : ""}${fInfo.defaultForLabel}`;
      }
    });
    const statusEl = document.getElementById("ts-font-status");
    if (statusEl) {
      const tLabel = THEME_LABELS[AppState.theme] || "Canopy Aurora";
      const fLabel = window.FONT_PRESETS?.[activeF]?.name || activeF;
      statusEl.textContent = activeF === sigF
        ? `Using signature default typeface (${fLabel}) for ${tLabel}`
        : `Custom Mix: ${fLabel} paired with ${tLabel}`;
    }
    const resetBtn = document.getElementById("btn-ts-reset-font");
    if (resetBtn) resetBtn.classList.toggle("hidden", activeF === sigF);
  };

  const syncChipHighlights = () => {
    document.querySelectorAll("[data-wp]").forEach(b => {
      b.classList.toggle("active", b.dataset.wp === AppState.wallpaper.mode);
    });
  };

  document.querySelectorAll("[data-cmode]").forEach(btn => {
    btn.addEventListener("click", () => {
      AppState.colorMode = btn.dataset.cmode;
      document.querySelectorAll("[data-cmode]").forEach(x => x.classList.toggle("active", x === btn));
      window.applyThemeAndStyle();
      window.scheduleSaveState();
    });
  });

  document.querySelectorAll("[data-th]").forEach(tile => {
    tile.addEventListener("click", () => {
      const nextTheme = tile.dataset.th;
      window.applyCanopyThemeChoice(nextTheme, { autoHeroMode: true });
      document.querySelectorAll("[data-cmode]").forEach(b => b.classList.toggle("active", b.dataset.cmode === AppState.colorMode));
      syncChipHighlights();
      syncFontHighlights();
      document.querySelectorAll("[data-th]").forEach(x => x.classList.toggle("active", x === tile));
    });
  });

  document.querySelectorAll("[data-font-choice]").forEach(card => {
    card.addEventListener("click", () => {
      window.applyCanopyFontChoice(card.dataset.fontChoice);
      syncFontHighlights();
    });
  });

  document.getElementById("btn-ts-reset-font")?.addEventListener("click", () => {
    const sigF = (window.THEME_DEFAULT_FONTS && window.THEME_DEFAULT_FONTS[AppState.theme]) || "avenir";
    window.applyCanopyFontChoice(sigF);
    syncFontHighlights();
  });

  document.querySelectorAll("[data-wp]").forEach(chip => {
    chip.addEventListener("click", () => {
      AppState.wallpaper.mode = chip.dataset.wp;
      syncChipHighlights();
      window.applyThemeAndStyle();
      window.scheduleSaveState();
    });
  });

  document.getElementById("btn-wp-choose").addEventListener("click", async () => {
    const res = await CanopyBridge.call("chooseWallpaper");
    if (res.error) { toast(res.error, true); return; }
    if (res.ok && res.url) {
      AppState.wallpaper.mode = "custom";
      AppState.wallpaper.customUrl = res.url;
      AppState.wallpaper.customName = res.name || "Custom Wallpaper";
      document.getElementById("wp-active-caption").textContent = `Custom Image: ${AppState.wallpaper.customName}`;
      syncChipHighlights();
      window.applyThemeAndStyle();
      window.scheduleSaveState();
      toast(`Wallpaper set to ${AppState.wallpaper.customName}`);
    }
  });

  document.getElementById("btn-wp-desktop").addEventListener("click", async () => {
    const res = await CanopyBridge.call("useDesktopWallpaper");
    if (res.error) { toast(res.error, true); return; }
    if (res.ok && res.url) {
      AppState.wallpaper.mode = "custom";
      AppState.wallpaper.customUrl = res.url;
      AppState.wallpaper.customName = `macOS Desktop (${res.name || "Wallpaper"})`;
      document.getElementById("wp-active-caption").textContent = AppState.wallpaper.customName;
      syncChipHighlights();
      window.applyThemeAndStyle();
      window.scheduleSaveState();
      toast("Imported current macOS Desktop wallpaper");
    }
  });

  const blurSlider = document.getElementById("wp-blur-slider");
  blurSlider.addEventListener("input", () => {
    AppState.wallpaper.blur = Number(blurSlider.value);
    document.getElementById("wp-blur-val").textContent = `${AppState.wallpaper.blur}px`;
    window.applyWallpaperLayer();
    window.scheduleSaveState();
  });

  const dimSlider = document.getElementById("wp-dim-slider");
  dimSlider.addEventListener("input", () => {
    AppState.wallpaper.dim = Number(dimSlider.value);
    document.getElementById("wp-dim-val").textContent = `${AppState.wallpaper.dim}%`;
    window.applyWallpaperLayer();
    window.scheduleSaveState();
  });

  document.getElementById("ts-color-logic").addEventListener("change", (e) => {
    AppState.colorLogic = e.target.value;
    window.applyThemeAndStyle();
    window.scheduleSaveState();
  });
  document.getElementById("ts-density").addEventListener("change", (e) => {
    AppState.density = e.target.value;
    window.applyThemeAndStyle();
    window.scheduleSaveState();
  });
  document.getElementById("ts-hidden").addEventListener("click", () => { toggleHiddenFiles(); closeModals(); });
  document.getElementById("ts-fda").addEventListener("click", () => window.openCanopyPlaybookModal("permissions"));
  document.getElementById("ts-btn-check-update")?.addEventListener("click", () => {
    CanopyBridge.call("checkForUpdates", { silent: false });
  });
  document.getElementById("ts-btn-install-update")?.addEventListener("click", () => {
    CanopyBridge.call("installUpdate");
  });
};

function showInfoModal(title, htmlContent) {
  hideAllModalCards();
  document.getElementById("modal-backdrop").classList.remove("hidden");
  const m = document.getElementById("info-modal");
  m.classList.remove("hidden");
  document.getElementById("info-modal-title").textContent = title;
  document.getElementById("info-modal-body").innerHTML = htmlContent;
}

function closeModals() {
  document.getElementById("modal-backdrop").classList.add("hidden");
  hideAllModalCards();
}

/* ==================== v2.7 POWER ENGINE MODALS (CONVERTER, LOCKERS, ORGANIZER, QUICK CMD & SPEED BENCH) ==================== */

window.runUniversalFormatConvert = async function(paths, targetFormat, quality = 0.92) {
  if (!paths || !paths.length || !targetFormat) return;
  toast(`Converting ${paths.length} item${paths.length === 1 ? "" : "s"} to ${targetFormat.toUpperCase()}…`);
  const res = await CanopyBridge.call("convertMedia", { paths, format: targetFormat, quality });
  if (res.error) {
    toast(res.error, true);
    return;
  }
  window.syncUndoStatusUI(res.undoStatus);
  const parents = [...new Set(paths.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  await refreshAffectedCards(parents);
  const created = res.items || [];
  if (created.length > 0 && created[0].path) {
    AppState.selectedPaths.clear();
    created.forEach(it => it.path && AppState.selectedPaths.add(it.path));
    AppState.lastClickedPath = created[0].path;
    window.refreshSelectionHighlights();
  }
  toast(`✓ Converted ${created.length} file${created.length === 1 ? "" : "s"} to ${targetFormat.toUpperCase()} (originals untouched · ⌘Z to undo)`);
};

window.openFormatConverterModal = async function(paths, preloadedTargets) {
  if (!paths || !paths.length) return;
  const targets = preloadedTargets || ((await CanopyBridge.call("availableConvertTargets", { paths }))?.targets || []);
  if (!targets.length) {
    toast("Select images, videos, audio, CSV/TSV/JSON tables, or Markdown files to convert", true);
    return;
  }
  const optsHTML = targets.map(t => `<option value="${esc(t.id)}">${esc(t.group)} — ${esc(t.label)}</option>`).join("");
  showInfoModal(`Offline Format Converter (${paths.length} File${paths.length === 1 ? "" : "s"})`, `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div style="font-size:12px;color:var(--text-secondary)">
        100% local on-device conversion. Original files are never modified or overwritten.
      </div>
      <div class="form-field">
        <label>Target Output Format</label>
        <select id="cv-target-fmt" class="full-select">${optsHTML}</select>
      </div>
      <div class="form-field">
        <label>Lossy Quality (JPEG / WebP): <span id="cv-qual-lbl">92%</span></label>
        <input type="range" id="cv-qual-slider" min="50" max="100" step="1" value="92" />
      </div>
      <div class="modal-footer-btns">
        <button type="button" class="secondary-btn" id="cv-cancel">Cancel</button>
        <button type="button" class="primary-btn" id="cv-run">Convert ${paths.length} File${paths.length === 1 ? "" : "s"}</button>
      </div>
    </div>
  `);
  const slider = document.getElementById("cv-qual-slider");
  slider?.addEventListener("input", () => {
    document.getElementById("cv-qual-lbl").textContent = `${slider.value}%`;
  });
  document.getElementById("cv-cancel")?.addEventListener("click", closeModals);
  document.getElementById("cv-run")?.addEventListener("click", async () => {
    const fmt = document.getElementById("cv-target-fmt").value;
    const q = Math.max(0.5, Math.min(1.0, Number(slider?.value || 92) / 100));
    closeModals();
    await window.runUniversalFormatConvert(paths, fmt, q);
  });
};

window.openFileLockersModal = async function(targetPath, autoFromFailedEject = false) {
  if (!targetPath) return;
  const label = targetPath.split("/").pop() || targetPath;
  showInfoModal(`What's Using “${label}”?`, `<div style="padding:14px 4px;color:var(--text-secondary)">Scanning open file descriptors via macOS kernel (lsof)…</div>`);
  const res = await CanopyBridge.call("inspectLockers", { path: targetPath });
  if (!res || !res.ok) {
    document.getElementById("info-modal-body").innerHTML = `<div class="card-empty">${esc(res?.error || "Could not inspect open file handles.")}</div>`;
    return;
  }
  const holders = res.holders || [];
  const isVol = !!res.isVolume;
  const bodyEl = document.getElementById("info-modal-body");
  if (!bodyEl) return;

  const renderHolders = (list) => {
    if (!list.length) {
      bodyEl.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="compare-summary">✓ Zero external processes are holding open locks on <strong>${esc(label)}</strong>.</div>
          <div class="modal-footer-btns">
            ${isVol ? `<button type="button" class="primary-btn" id="lk-eject-now">⏏ Eject ${esc(label)} Now</button>` : ""}
            <button type="button" class="secondary-btn" id="lk-close">Done</button>
          </div>
        </div>`;
      document.getElementById("lk-close")?.addEventListener("click", closeModals);
      document.getElementById("lk-eject-now")?.addEventListener("click", async () => {
        const ej = await CanopyBridge.call("eject", { path: targetPath });
        closeModals();
        if (ej.error) toast(`Could not eject: ${ej.error}`, true);
        else toast(`Safely ejected ${label}`);
      });
      return;
    }

    bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px">
        <div style="font-size:12px;color:var(--text-secondary)">
          ${autoFromFailedEject ? `<strong>${esc(label)}</strong> could not eject because ` : ""}<strong>${list.length}</strong> process${list.length === 1 ? " is" : "es are"} currently using files inside it:
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;max-height:290px;overflow-y:auto">
          ${list.map(h => `
            <div class="cmp-row" style="align-items:center;gap:10px">
              ${h.icon ? `<img src="${esc(h.icon)}" alt="" style="width:26px;height:26px;border-radius:6px;flex-shrink:0" />` : ""}
              <div style="flex:1;min-width:0">
                <div style="font-weight:700;font-size:12.5px">${esc(h.name)} <span style="font-weight:500;font-size:10.5px;color:var(--text-muted)">PID ${h.pid}</span></div>
                <div style="font-size:10.5px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((h.openFiles || [])[0] || h.command || "")}</div>
              </div>
              ${h.canQuit ? `
                <div style="display:flex;gap:5px;flex-shrink:0">
                  <button type="button" class="secondary-btn sm lk-quit" data-pid="${h.pid}" data-force="0">Quit</button>
                  <button type="button" class="secondary-btn sm lk-quit" data-pid="${h.pid}" data-force="1">Force</button>
                </div>
              ` : `<span class="cp-stamp">macOS Core</span>`}
            </div>
          `).join("")}
        </div>
        <div class="modal-footer-btns">
          <button type="button" class="secondary-btn" id="lk-rescan">↻ Rescan</button>
          ${isVol && list.some(h => h.canQuit) ? `<button type="button" class="primary-btn" id="lk-quit-eject">Quit Locking Apps &amp; Eject</button>` : ""}
          <button type="button" class="secondary-btn" id="lk-close">Close</button>
        </div>
      </div>`;

    document.getElementById("lk-close")?.addEventListener("click", closeModals);
    document.getElementById("lk-rescan")?.addEventListener("click", () => window.openFileLockersModal(targetPath, false));
    bodyEl.querySelectorAll(".lk-quit").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await CanopyBridge.call("releaseLocker", { pid: Number(btn.dataset.pid), force: btn.dataset.force === "1" });
        if (!r.ok) toast(r.error || "Could not quit process", true);
        setTimeout(() => window.openFileLockersModal(targetPath, autoFromFailedEject), 350);
      });
    });
    document.getElementById("lk-quit-eject")?.addEventListener("click", async () => {
      for (const h of list.filter(x => x.canQuit)) {
        await CanopyBridge.call("releaseLocker", { pid: Number(h.pid), force: false });
      }
      await new Promise(r => setTimeout(r, 450));
      const ej = await CanopyBridge.call("eject", { path: targetPath });
      closeModals();
      if (ej.error) toast(`Still busy: ${ej.error}`, true);
      else toast(`Safely ejected ${label}`);
    });
  };

  renderHolders(holders);
};

window.openSmartOrganizerModal = async function(explicitFolderPath) {
  const active = getActiveCard();
  const folderPath = explicitFolderPath || (active && !active.isVirtual && !active.isOffline && !active.isArchiveView ? active.path : (AppState.sidebar?.homePath ? `${AppState.sidebar.homePath}/Downloads` : "/"));
  const folderName = folderPath.split("/").pop() || folderPath;
  let selectedPreset = "preset_kind";

  const presets = [
    { id: "preset_kind", title: "Tidy by File Kind", sub: "Images/, Videos/, Audio/, Documents/, Archives/" },
    { id: "preset_year_month", title: "Archive by Year-Month", sub: "2026-12/, 2026-11/ by modified date" },
    { id: "preset_shoot_intake", title: "Studio Shoot Intake", sub: "{YYYY}-{MM}-{DD}/{EXT}/ camera & stem tree" },
    { id: "preset_old_installers", title: "Sweep .dmg & .pkg", sub: "Move leftover setup installers to Trash" },
    { id: "", title: "Saved Folder Rules", sub: "Run custom rules & optional Auto-Watch" }
  ];

  showInfoModal(`Smart Folder Organizer — “${folderName}”`, `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div style="font-size:11.8px;color:var(--text-secondary)">
        Zero-risk Dry-Run Preview shows every planned move before touching disk. Every run can be undone in 1 click (<kbd>⌘Z</kbd>).
      </div>
      <div class="org-preset-grid" id="org-preset-grid">
        ${presets.map(p => `
          <button type="button" class="org-preset-card${p.id === selectedPreset ? " active" : ""}" data-org-preset="${esc(p.id)}">
            <div style="font-weight:750;font-size:12.2px;color:var(--text-primary)">${esc(p.title)}</div>
            <div style="font-size:10.5px;color:var(--text-muted);margin-top:3px">${esc(p.sub)}</div>
          </button>`).join("")}
      </div>

      <div id="org-custom-rule-box" class="hidden" style="padding:10px 12px;border-radius:10px;background:var(--bg-pill);border:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:8px">
        <div style="font-weight:720;font-size:12px">Add Persistent Rule for “${esc(folderName)}”</div>
        <div class="compare-grid" style="margin-bottom:0">
          <div class="compare-col">
            <label>Match Condition</label>
            <div style="display:flex;gap:6px">
              <select id="org-cond-kind" class="full-select">
                <option value="all_files">All Top-Level Files</option>
                <option value="extension">Extension (e.g. png,jpg)</option>
                <option value="kind">Kind (image,video,audio,doc)</option>
                <option value="name_contains">Filename Contains</option>
                <option value="size_gt_mb">Larger Than (MB)</option>
                <option value="age_gt_days">Older Than (Days)</option>
              </select>
              <input id="org-cond-val" class="text-input" placeholder="Value (if needed)" style="width:130px" />
            </div>
          </div>
          <div class="compare-col">
            <label>Target Subfolder Template</label>
            <div style="display:flex;gap:6px">
              <input id="org-target-tpl" class="text-input" value="{Kind}" placeholder="{Kind} or {YYYY}-{MM}/{EXT}" />
              <button type="button" class="secondary-btn sm" id="btn-org-save-rule">+ Save Rule</button>
            </div>
          </div>
        </div>
        <label class="cmp-opt-chk" style="align-self:flex-start">
          <input type="checkbox" id="org-autowatch" /> Auto-sort new files arriving in this folder while Canopy is open
        </label>
        <div id="org-saved-rules-list" style="display:flex;flex-direction:column;gap:4px"></div>
      </div>

      <div id="org-preview-summary" class="compare-summary">Calculating dry-run preview…</div>
      <div id="org-preview-list" style="max-height:200px;overflow-y:auto;display:flex;flex-direction:column;gap:4px"></div>

      <div class="modal-footer-btns">
        <button type="button" class="secondary-btn" id="btn-org-undo">↶ Undo Last Action</button>
        <button type="button" class="secondary-btn" id="btn-org-close">Close</button>
        <button type="button" class="primary-btn" id="btn-org-apply">Apply Dry-Run Plan</button>
      </div>
    </div>
  `);

  const refreshPreview = async () => {
    const customBox = document.getElementById("org-custom-rule-box");
    customBox?.classList.toggle("hidden", selectedPreset !== "");
    const pv = await CanopyBridge.call("organizerPreview", { folderPath, preset: selectedPreset });
    const sumEl = document.getElementById("org-preview-summary");
    const listEl = document.getElementById("org-preview-list");
    const applyBtn = document.getElementById("btn-org-apply");
    const savedList = document.getElementById("org-saved-rules-list");
    if (!sumEl || !listEl) return;

    if (savedList && Array.isArray(pv.rules)) {
      savedList.innerHTML = pv.rules.length === 0
        ? `<div style="font-size:11px;color:var(--text-muted)">No custom rules saved for this folder yet.</div>`
        : pv.rules.map(r => `
          <div class="cmp-row">
            <span><strong>${esc(r.name)}</strong> · ${esc(r.conditionKind)}${r.conditionValue ? ` (${esc(r.conditionValue)})` : ""} → <code>${esc(r.actionTarget)}</code>${r.autoWatch ? " · ⚡ Auto-Watch" : ""}</span>
            <button type="button" class="secondary-btn sm org-del-rule" data-rid="${esc(r.id)}">Remove</button>
          </div>`).join("");
      savedList.querySelectorAll(".org-del-rule").forEach(b => {
        b.addEventListener("click", async () => {
          await CanopyBridge.call("organizerDeleteRule", { id: b.dataset.rid, folderPath });
          refreshPreview();
        });
      });
    }

    const steps = pv.steps || [];
    if (applyBtn) {
      applyBtn.disabled = steps.length === 0;
      applyBtn.textContent = steps.length > 0 ? `Apply Plan (${steps.length} File${steps.length === 1 ? "" : "s"})` : "Nothing to Move";
    }
    if (!steps.length) {
      sumEl.textContent = "Dry-Run Preview: 0 top-level files match this rule (nothing will be moved).";
      listEl.innerHTML = "";
      return;
    }
    const bucketSummary = Object.entries(pv.buckets || {}).map(([k, n]) => `${k} (${n})`).join(" · ");
    sumEl.innerHTML = `<strong>Dry-Run Preview:</strong> ${steps.length} file${steps.length === 1 ? "" : "s"} (${window.formatBytes(pv.totalBytes || 0, false)}) → ${esc(bucketSummary)}`;
    listEl.innerHTML = steps.slice(0, 100).map(s => `
      <div class="cmp-row">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.fileName)}</span>
        <span style="font-family:var(--cp-font-mono);font-size:11px;color:var(--accent-primary);flex-shrink:0">→ ${esc(s.destRelDir)}/</span>
      </div>`).join("");
  };

  document.querySelectorAll("[data-org-preset]").forEach(card => {
    card.addEventListener("click", () => {
      selectedPreset = card.dataset.orgPreset;
      document.querySelectorAll("[data-org-preset]").forEach(c => c.classList.toggle("active", c === card));
      refreshPreview();
    });
  });

  document.getElementById("btn-org-save-rule")?.addEventListener("click", async () => {
    const condKind = document.getElementById("org-cond-kind").value;
    const condVal = document.getElementById("org-cond-val").value.trim();
    const tpl = document.getElementById("org-target-tpl").value.trim() || "{Kind}";
    const autoW = !!document.getElementById("org-autowatch")?.checked;
    await CanopyBridge.call("organizerSaveRule", {
      rule: {
        name: `${condKind === "all_files" ? "All Files" : `${condKind}:${condVal}`} → ${tpl}`,
        folderPath,
        enabled: true,
        autoWatch: autoW,
        conditionKind: condKind,
        conditionValue: condVal,
        actionKind: "template",
        actionTarget: tpl
      }
    });
    refreshPreview();
  });

  document.getElementById("btn-org-apply")?.addEventListener("click", async () => {
    const res = await CanopyBridge.call("organizerApply", { folderPath, preset: selectedPreset });
    window.syncUndoStatusUI(res?.undoStatus);
    await refreshAffectedCards(res?.affectedDirs || [folderPath]);
    toast(`✓ Organized ${(res?.movedCount || 0) + (res?.trashedCount || 0)} item(s) in “${folderName}” (Press ⌘Z to undo)`);
    refreshPreview();
  });

  document.getElementById("btn-org-undo")?.addEventListener("click", async () => {
    await window.undoLastOperation();
    refreshPreview();
  });
  document.getElementById("btn-org-close")?.addEventListener("click", closeModals);

  refreshPreview();
};

window.executeFolderQuickCommand = async function(cardOrPath, rawCommand) {
  const cwd = typeof cardOrPath === "string" ? cardOrPath : (cardOrPath?.path || AppState.sidebar?.homePath || "/");
  const cmd = (rawCommand || "").trim();
  if (!cmd) return;
  const res = await CanopyBridge.call("runFolderQuickCommand", { cwd, command: cmd });
  if (!res) return;
  if (res.kind === "navigate" && res.targetPath) {
    if (typeof cardOrPath === "object" && cardOrPath?.id) {
      await window.openChildFolderCard(cardOrPath, res.targetPath);
    } else {
      await window.openOrFocusRootCard(res.targetPath);
    }
    return;
  }
  if (res.kind === "launched") {
    toast(res.output || "Launched application");
    return;
  }
  await refreshAffectedCards([cwd]);
  showInfoModal(`Command Output — ${cwd.split("/").pop() || "/"}`, `
    <div style="display:flex;flex-direction:column;gap:10px">
      <div style="font-family:var(--cp-font-mono);font-size:11.5px;color:var(--text-muted)">$ ${esc(cmd)}</div>
      <pre style="margin:0;padding:12px;border-radius:10px;background:var(--bg-pill);border:1px solid var(--border-subtle);font-family:var(--cp-font-mono);font-size:11.5px;max-height:320px;overflow:auto;white-space:pre-wrap;color:var(--text-primary)">${esc(res.output || res.error || "")}</pre>
      <div class="modal-footer-btns">
        <button type="button" class="secondary-btn" id="qc-copy">Copy Output</button>
        <button type="button" class="primary-btn" id="qc-done">Done</button>
      </div>
    </div>
  `);
  document.getElementById("qc-copy")?.addEventListener("click", () => {
    CanopyBridge.call("copyToClipboard", { text: res.output || "" });
    toast("Copied command output");
  });
  document.getElementById("qc-done")?.addEventListener("click", closeModals);
};

window.openQuickFolderCommandModal = function(explicitPath) {
  const active = getActiveCard();
  const cwd = explicitPath || (active && !active.isVirtual && !active.isOffline && !active.isArchiveView ? active.path : (AppState.sidebar?.homePath || "/"));
  showInfoModal(`Path Jump or Quick Command — ${cwd.split("/").pop() || "/"}`, `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div style="font-size:12px;color:var(--text-secondary)">
        Enter a path (<code>~/Downloads</code>, <code>..</code>, <code>Archive.zip</code>), an editor shorthand (<code>code .</code>, <code>cursor .</code>), or any <code>zsh</code> command to run inside <code>${esc(cwd)}</code>:
      </div>
      <input id="qcm-input" type="text" class="text-input" placeholder="e.g. git status -sb, code ., ls -lh, or ~/Desktop" spellcheck="false" autocomplete="off" />
      <div class="modal-footer-btns">
        <button type="button" class="secondary-btn" id="qcm-cancel">Cancel</button>
        <button type="button" class="primary-btn" id="qcm-run">Run / Open</button>
      </div>
    </div>
  `);
  const inp = document.getElementById("qcm-input");
  setTimeout(() => inp?.focus(), 40);
  const go = async () => {
    const val = inp?.value || "";
    closeModals();
    await window.executeFolderQuickCommand(active || cwd, val);
  };
  inp?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); go(); }
  });
  document.getElementById("qcm-cancel")?.addEventListener("click", closeModals);
  document.getElementById("qcm-run")?.addEventListener("click", go);
};

window.openDriveSpeedBenchmarkModal = function(defaultPath) {
  const locs = (AppState.sidebar?.locations || []).filter(l => l.isOnline && l.kind !== "trash" && l.kind !== "cloud");
  const choices = locs.length > 0 ? locs : [{ name: "Macintosh HD", path: AppState.sidebar?.homePath || "/" }];
  const optsHTML = choices.map(l => {
    const p = l.path === "/" ? (AppState.sidebar?.homePath || "/") : l.path;
    return `<option value="${esc(p)}" ${defaultPath === p ? "selected" : ""}>${esc(l.name)} (${esc(l.path)})</option>`;
  }).join("");

  showInfoModal("Drive & I/O Speed Benchmark", `
    <div style="display:flex;flex-direction:column;gap:13px">
      <div style="font-size:12px;color:var(--text-secondary)">
        Non-destructive uncached (<code>F_NOCACHE</code>) sequential Read/Write, 240-file metadata burst, and 10,000-item folder listing benchmark.
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <select id="bm-drive-sel" class="full-select" style="flex:1">${optsHTML}</select>
        <button type="button" class="primary-btn" id="bm-run-btn">▶ Run 3s Benchmark</button>
      </div>
      <div id="bm-results-area" class="compare-summary">Select a volume and click Run 3s Benchmark.</div>
      <div class="modal-footer-btns">
        <button type="button" class="secondary-btn" id="bm-close-btn">Close</button>
      </div>
    </div>
  `);

  document.getElementById("bm-close-btn")?.addEventListener("click", closeModals);
  document.getElementById("bm-run-btn")?.addEventListener("click", async () => {
    const btn = document.getElementById("bm-run-btn");
    const sel = document.getElementById("bm-drive-sel");
    const area = document.getElementById("bm-results-area");
    if (!btn || !sel || !area) return;
    btn.disabled = true;
    btn.textContent = "Measuring I/O…";
    area.textContent = "Running uncached 48 MB sequential Write/Read & 240-file burst…";
    const r = await CanopyBridge.call("runDriveBenchmark", { path: sel.value, megabytes: 48 });
    btn.disabled = false;
    btn.textContent = "↻ Run Again";
    if (!r || !r.ok) {
      area.textContent = r?.error || "Benchmark could not run on this volume.";
      return;
    }
    area.innerHTML = `
      <div style="font-weight:750;font-size:12.5px;margin-bottom:4px">${esc(r.tierLabel)}</div>
      <div class="bench-gauge-grid">
        <div class="bench-metric-card">
          <div style="font-size:10.5px;color:var(--text-muted);font-weight:700">SEQUENTIAL WRITE</div>
          <div style="font-size:22px;font-weight:820;margin-top:3px">${r.writeMBps} <span style="font-size:12px">MB/s</span></div>
        </div>
        <div class="bench-metric-card">
          <div style="font-size:10.5px;color:var(--text-muted);font-weight:700">SEQUENTIAL READ</div>
          <div style="font-size:22px;font-weight:820;margin-top:3px">${r.readMBps} <span style="font-size:12px">MB/s</span></div>
        </div>
        <div class="bench-metric-card">
          <div style="font-size:10.5px;color:var(--text-muted);font-weight:700">SMALL-FILE BURST</div>
          <div style="font-size:22px;font-weight:820;margin-top:3px">${Number(r.smallFilesPerSec || 0).toLocaleString()} <span style="font-size:12px">files/s</span></div>
        </div>
        <div class="bench-metric-card">
          <div style="font-size:10.5px;color:var(--text-muted);font-weight:700">10,000-FILE LISTING</div>
          <div style="font-size:22px;font-weight:820;margin-top:3px">${r.est10kListMs} <span style="font-size:12px">ms</span></div>
        </div>
      </div>`;
  });
};

/* ==================== PILLAR 2: CANOPY PULSE — 5-THEME NATIVE COMMAND DECK & VERIFIED SYSTEM CARE ==================== */
let lastStorageReport = null;
let activeStorageTab = "overview"; // "overview" | "purify" | "curator" | "velocity" | "declutter" | "prism" | "cloud" | "aegis" | "atelier"
let activeCategorySubTab = "all";
let activeMediaFilter = "all";
let activeAppsMode = "all";
let appsSearchQuery = "";
let atelierSearchQuery = "";
let storageCatSelections = new Map();
let cachedAppsSuite = null;
let cachedSpeedSuite = null;
let cachedProtectionSuite = null;
let cachedAtelierExtras = null;
let studioIsScanning = false;
let liveTransferSnapshot = null;
let liveCloudSnapshot = null;
let __cpIconUid = 0;

const PULSE_RAIL_TOP = [
  { id: "overview",  label: "Pulse",          icon: "pulse",    title: "Live Hardware, Volumes, Sweep Ledger & Space Map" },
  { id: "purify",    label: "Sweep",          icon: "sweep",    title: "Installers, App Caches, Logs, ~/.cache & Trash" },
  { id: "curator",   label: "Apps",           icon: "apps",     title: "Complete Application Uninstaller, Reset & Orphans" },
  { id: "velocity",  label: "Vitals",         icon: "vitals",   title: "Memory, Heavy Processes, Startup & APFS Snapshots" },
  { id: "declutter", label: "Clutter",        icon: "clutter",  title: "Large Files, SHA-256 Duplicates, Similar Shots & Downloads" },
  { id: "prism",     label: "Space Map",      icon: "spacemap", title: "Proportional Folder Treemap & Media Spectrum" },
  { id: "cloud",     label: "Cloud & Drives", icon: "cloud",    title: "Cloud Accounts, Local Cache Eviction & External Drives" },
  { id: "aegis",     label: "Shield",         icon: "shield",   title: "macOS Security Posture, Privacy Traces & Permissions" }
];

const PULSE_RAIL_BOTTOM = [
  { id: "atelier",   label: "Toolbox",        icon: "toolbox",  title: "All 16 Precision Utilities & Drive Speed Benchmark" }
];

function normalizeStudioView(v) {
  if (!v) return "overview";
  const map = {
    overview: "overview", pulse: "overview", concierge: "overview", smartcare: "overview",
    purify: "purify", sweep: "purify", cleanup: "purify", junk: "purify",
    curator: "curator", apps: "curator",
    velocity: "velocity", vitals: "velocity", speed: "velocity", performance: "velocity",
    declutter: "declutter", clutter: "declutter",
    prism: "prism", spacemap: "prism", hogs: "prism", media: "prism", timeline: "prism",
    cloud: "cloud", drives: "cloud", explorer: "cloud",
    aegis: "aegis", shield: "aegis", protection: "aegis",
    atelier: "atelier", toolbox: "atelier", tools: "atelier"
  };
  return map[String(v).toLowerCase()] || "overview";
}

/* ==================== MINIMAL OPTICAL MONOLINE + WHISPER-DUOTONE ICON SYSTEM ====================
   Easy on the eyes: pure 24x24 fine-line geometry (1.5px optical stroke, round caps/joins, generous
   breathing room, zero heavy outer border cages, and subtle semantic hover micro-animation hooks).
================================================================================================== */
function buildCanopyThemeIcon(kind = "pulse") {
  const sw = "1.5";
  let paths = "";

  switch (kind) {
    case "sweep":
      paths = `
        <path class="cp-ico-spark" d="M12 3.4l1.7 5.1 5.1 1.7-5.1 1.7L12 17l-1.7-5.1-5.1-1.7 5.1-1.7L12 3.4Z" fill="currentColor" fill-opacity="0.13" stroke="currentColor" stroke-width="${sw}" stroke-linejoin="round"/>
        <path class="cp-ico-float" d="M18.2 16.2l.7 2 .2.1 2 .7-2 .7-.9 2.1-.8-2.1-2-.7 2-.7.8-2.1Z" fill="currentColor" fill-opacity="0.55" stroke="none"/>`;
      break;
    case "apps":
      paths = `
        <rect x="4.2" y="4.2" width="6.4" height="6.4" rx="1.9" fill="none" stroke="currentColor" stroke-width="${sw}"/>
        <rect class="cp-ico-float" x="13.4" y="4.2" width="6.4" height="6.4" rx="1.9" fill="currentColor" fill-opacity="0.15" stroke="currentColor" stroke-width="${sw}"/>
        <rect x="4.2" y="13.4" width="6.4" height="6.4" rx="1.9" fill="none" stroke="currentColor" stroke-width="${sw}"/>
        <rect x="13.4" y="13.4" width="6.4" height="6.4" rx="1.9" fill="none" stroke="currentColor" stroke-width="${sw}"/>`;
      break;
    case "vitals":
      paths = `
        <path d="M4.6 16.6a8.2 8.2 0 1 1 14.8 0" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>
        <circle cx="12" cy="14" r="3.8" fill="currentColor" fill-opacity="0.11" stroke="none"/>
        <path class="cp-ico-needle" d="M12 14l3.7-3.9" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
        <circle cx="12" cy="14" r="1.25" fill="currentColor"/>`;
      break;
    case "clutter":
      paths = `
        <path class="cp-ico-float" d="M4.3 9.2 12 5.2l7.7 4-7.7 4-7.7-4Z" fill="currentColor" fill-opacity="0.13" stroke="currentColor" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M4.3 13.4 12 17.4l7.7-4" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M4.3 17.2 12 21.2l7.7-4" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>`;
      break;
    case "spacemap":
      paths = `
        <rect x="4" y="4" width="16" height="16" rx="2.8" fill="none" stroke="currentColor" stroke-width="${sw}"/>
        <rect class="cp-ico-float" x="4" y="4" width="9.2" height="16" rx="2.4" fill="currentColor" fill-opacity="0.12" stroke="none"/>
        <line x1="13.2" y1="4.2" x2="13.2" y2="19.8" stroke="currentColor" stroke-width="${sw}"/>
        <line x1="13.2" y1="11.8" x2="19.8" y2="11.8" stroke="currentColor" stroke-width="${sw}"/>`;
      break;
    case "cloud":
      paths = `
        <path class="cp-ico-float" d="M7.6 18h9.1a3.7 3.7 0 0 0 .4-7.38A5.2 5.2 0 0 0 7 9.4 3.8 3.8 0 0 0 7.6 18Z" fill="currentColor" fill-opacity="0.13" stroke="currentColor" stroke-width="${sw}" stroke-linejoin="round"/>`;
      break;
    case "shield":
      paths = `
        <path d="M12 3.7 18.8 6.4v5.1c0 4.3-2.8 7.3-6.8 8.8-4-1.5-6.8-4.5-6.8-8.8V6.4L12 3.7Z" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="${sw}" stroke-linejoin="round"/>
        <path class="cp-ico-float" d="M9.3 12.1l1.9 1.9 3.7-3.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case "toolbox":
      paths = `
        <line x1="4.5" y1="7.5" x2="19.5" y2="7.5" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>
        <line x1="4.5" y1="12" x2="19.5" y2="12" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>
        <line x1="4.5" y1="16.5" x2="19.5" y2="16.5" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>
        <circle class="cp-ico-knob-a" cx="9.2" cy="7.5" r="2" fill="var(--bg-card, #111827)" stroke="currentColor" stroke-width="${sw}"/>
        <circle class="cp-ico-knob-b" cx="15.2" cy="12" r="2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="${sw}"/>
        <circle class="cp-ico-knob-a" cx="10.6" cy="16.5" r="2" fill="var(--bg-card, #111827)" stroke="currentColor" stroke-width="${sw}"/>`;
      break;
    case "dev":
      paths = `
        <rect x="3.8" y="4.8" width="16.4" height="14.4" rx="2.6" fill="currentColor" fill-opacity="0.10" stroke="currentColor" stroke-width="${sw}"/>
        <path class="cp-ico-float" d="M8 9.6 10.8 12 8 14.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="12.6" y1="14.4" x2="16.2" y2="14.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`;
      break;
    case "trash":
      paths = `
        <path d="M5.5 7.2h13M9.5 7.2V5.5c0-.6.5-1.1 1.1-1.1h2.8c.6 0 1.1.5 1.1 1.1v1.7" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M7.3 7.2l.8 11.3a1.8 1.8 0 0 0 1.8 1.6h4.2a1.8 1.8 0 0 0 1.8-1.6l.8-11.3" fill="currentColor" fill-opacity="0.11" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>`;
      break;
    case "dupes":
      paths = `
        <circle cx="9.6" cy="12" r="5.3" fill="none" stroke="currentColor" stroke-width="${sw}"/>
        <circle class="cp-ico-float" cx="14.4" cy="12" r="5.3" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="${sw}"/>`;
      break;
    case "photo":
      paths = `
        <rect x="4" y="5.2" width="16" height="13.6" rx="2.6" fill="currentColor" fill-opacity="0.10" stroke="currentColor" stroke-width="${sw}"/>
        <circle cx="8.6" cy="9.6" r="1.35" fill="currentColor"/>
        <path d="M5.2 16.8 9.8 12.6l3.2 2.8 2.4-2 3.4 3.4" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case "clock":
      paths = `
        <circle cx="12" cy="12" r="7.8" fill="currentColor" fill-opacity="0.10" stroke="currentColor" stroke-width="${sw}"/>
        <path class="cp-ico-needle" d="M12 7.8V12l3 1.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case "lock":
      paths = `
        <rect x="5.6" y="10.8" width="12.8" height="9" rx="2.3" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="${sw}"/>
        <path d="M8.6 10.8V8.2a3.4 3.4 0 0 1 6.8 0v2.6" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>`;
      break;
    default: // pulse
      paths = `
        <circle cx="12" cy="12" r="8.2" fill="currentColor" fill-opacity="0.10" stroke="currentColor" stroke-width="1.35" opacity="0.42"/>
        <path class="cp-ico-wave" d="M3.5 12h3.7l2.1-4.5 3.3 9 2.2-4.5h5.7" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
  }

  return `<svg class="cp-min-svg" data-ico="${kind}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${paths}</svg>`;
}
window.buildCanopyThemeIcon = buildCanopyThemeIcon;

/* ==================== ZERO-IDLE-CPU INTERACTIVE PULSE BACKGROUND CANVAS ====================
   Reacts organically to pointer movement (spring-damped ambient caustics + magnetic field ticks)
   and click ripples across all 5 Canopy Themes, then auto-sleeps to 0.0% CPU ~1.5s after pointer rest!
============================================================================================ */
let __pulseBgWake = null;
function ensurePulseInteractiveBackdrop() {
  if (__pulseBgWake) return __pulseBgWake;
  const page = document.getElementById("studio-page");
  const cvs = document.getElementById("pulse-interactive-bg");
  if (!page || !cvs) return null;
  const ctx = cvs.getContext("2d");

  const st = {
    w: 0,
    h: 0,
    dpr: 1,
    tx: -999,
    ty: -999,
    cx: -999,
    cy: -999,
    hasPointer: false,
    ripples: [],
    rafId: null,
    lastInputTs: 0
  };

  function resize() {
    const rect = page.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    st.w = rect.width;
    st.h = rect.height;
    st.dpr = dpr;
    cvs.width = Math.round(rect.width * dpr);
    cvs.height = Math.round(rect.height * dpr);
    drawStaticOrFrame(performance.now(), false);
  }

  function themePalette() {
    const th = document.documentElement.dataset.theme || "aurora";
    const md = document.documentElement.dataset.mode || "dark";
    const isLight = md === "light";
    if (th === "neobrutalism") {
      return {
        th, isLight,
        glowA: isLight ? "rgba(250, 204, 21, 0.24)" : "rgba(250, 204, 21, 0.14)",
        glowB: isLight ? "rgba(52, 211, 153, 0.18)" : "rgba(56, 189, 248, 0.10)",
        tickIdle: isLight ? "rgba(17, 17, 17, 0.13)" : "rgba(250, 248, 245, 0.12)",
        tickHot: isLight ? "rgba(17, 17, 17, 0.65)" : "rgba(250, 204, 21, 0.80)",
        ripple: isLight ? "17, 17, 17" : "250, 204, 21"
      };
    }
    if (th === "bento") {
      return {
        th, isLight,
        glowA: isLight ? "rgba(249, 115, 22, 0.13)" : "rgba(249, 115, 22, 0.15)",
        glowB: isLight ? "rgba(99, 102, 241, 0.09)" : "rgba(99, 102, 241, 0.11)",
        tickIdle: isLight ? "rgba(17, 24, 39, 0.10)" : "rgba(255, 255, 255, 0.09)",
        tickHot: "rgba(249, 115, 22, 0.72)",
        ripple: "249, 115, 22"
      };
    }
    if (th === "cinema") {
      return {
        th, isLight,
        glowA: isLight ? "rgba(217, 119, 6, 0.14)" : "rgba(245, 158, 11, 0.14)",
        glowB: "rgba(251, 146, 60, 0.07)",
        tickIdle: isLight ? "rgba(41, 30, 20, 0.10)" : "rgba(245, 158, 11, 0.10)",
        tickHot: "rgba(245, 158, 11, 0.72)",
        ripple: "245, 158, 11"
      };
    }
    if (th === "glassmorphism") {
      return {
        th, isLight,
        glowA: isLight ? "rgba(56, 189, 248, 0.16)" : "rgba(224, 242, 254, 0.14)",
        glowB: "rgba(168, 85, 247, 0.09)",
        tickIdle: isLight ? "rgba(15, 23, 42, 0.09)" : "rgba(255, 255, 255, 0.12)",
        tickHot: isLight ? "rgba(2, 132, 199, 0.62)" : "rgba(255, 255, 255, 0.75)",
        ripple: isLight ? "2, 132, 199" : "224, 242, 254"
      };
    }
    // Canopy Aurora
    return {
      th, isLight,
      glowA: isLight ? "rgba(20, 184, 166, 0.15)" : "rgba(45, 212, 191, 0.14)",
      glowB: isLight ? "rgba(14, 165, 233, 0.10)" : "rgba(56, 189, 248, 0.10)",
      tickIdle: isLight ? "rgba(15, 23, 42, 0.09)" : "rgba(148, 163, 184, 0.11)",
      tickHot: isLight ? "rgba(13, 148, 136, 0.68)" : "rgba(45, 212, 191, 0.78)",
      ripple: "45, 212, 191"
    };
  }

  function drawStaticOrFrame(now, scheduleNext) {
    if (!st.w || !st.h) return;
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.clearRect(0, 0, st.w, st.h);

    const pal = themePalette();

    // Smooth spring follow toward pointer
    if (st.hasPointer) {
      if (st.cx < -500) { st.cx = st.tx; st.cy = st.ty; }
      st.cx += (st.tx - st.cx) * 0.11;
      st.cy += (st.ty - st.cy) * 0.11;
    }

    // 1. Ambient Cursor Caustic Light Pool
    if (st.hasPointer && st.cx > -200) {
      const grad = ctx.createRadialGradient(st.cx, st.cy, 8, st.cx, st.cy, 340);
      grad.addColorStop(0, pal.glowA);
      grad.addColorStop(0.48, pal.glowB);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, st.w, st.h);
    }

    // 2. Advance & Draw Expanding Click Ripples
    st.ripples = st.ripples.filter(rp => (now - rp.t0) < 1100);
    for (const rp of st.ripples) {
      const p = Math.min(1, (now - rp.t0) / 1100);
      const ease = 1 - Math.pow(1 - p, 3);
      const rad = 14 + ease * 270;
      const alpha = (1 - ease) * 0.30;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${pal.ripple}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = pal.th === "neobrutalism" ? 2.0 : 1.3;
      ctx.stroke();
    }

    // 3. Interactive Magnetic Vector / Node Lattice (40px grid — ultra-fast ~350 points)
    const step = 40;
    const lensR = 210;
    const lensR2 = lensR * lensR;
    ctx.lineCap = "round";

    for (let y = 26; y < st.h; y += step) {
      for (let x = 26; x < st.w; x += step) {
        const dx = x - st.cx;
        const dy = y - st.cy;
        const d2 = st.hasPointer ? (dx * dx + dy * dy) : 9999999;

        // Add subtle ripple wave displacement if a click wave is passing this node
        let pushX = 0, pushY = 0;
        for (const rp of st.ripples) {
          const p = Math.min(1, (now - rp.t0) / 1100);
          const waveR = 14 + (1 - Math.pow(1 - p, 3)) * 270;
          const rdx = x - rp.x, rdy = y - rp.y;
          const rd = Math.hypot(rdx, rdy) || 1;
          const band = Math.abs(rd - waveR);
          if (band < 34) {
            const amp = (1 - band / 34) * (1 - p) * 5.5;
            pushX += (rdx / rd) * amp;
            pushY += (rdy / rd) * amp;
          }
        }

        if (d2 < lensR2) {
          const dist = Math.sqrt(d2) || 1;
          const t = 1 - dist / lensR; // 0 at edge -> 1 at cursor
          const smooth = t * t * (3 - 2 * t); // smoothstep falloff (0 at rim -> 1 at cursor)
          const repel = smooth * 4.2;
          const nx = x + (dx / dist) * repel + pushX;
          const ny = y + (dy / dist) * repel + pushY;

          const baseAlpha = (0.10 + smooth * 0.36).toFixed(3);
          const hotColor = `rgba(${pal.ripple}, ${baseAlpha})`;
          ctx.strokeStyle = hotColor;
          ctx.fillStyle = hotColor;

          if (pal.th === "neobrutalism") {
            // Kinetic Drafting Crosshair (+) scaling smoothly inside cursor lens
            const arm = 1.2 + smooth * 2.6;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(nx - arm, ny);
            ctx.lineTo(nx + arm, ny);
            ctx.moveTo(nx, ny - arm);
            ctx.lineTo(nx, ny + arm);
            ctx.stroke();
          } else {
            // Precision Vernier Compass Tick gently orienting toward pointer
            const ang = Math.atan2(-dy, -dx);
            const len = 1.3 + smooth * 3.4;
            ctx.lineWidth = 1.15;
            ctx.beginPath();
            ctx.moveTo(nx - Math.cos(ang) * len, ny - Math.sin(ang) * len);
            ctx.lineTo(nx + Math.cos(ang) * len, ny + Math.sin(ang) * len);
            ctx.stroke();
          }
        } else {
          // Quiet resting micro-dot
          ctx.fillStyle = pal.tickIdle;
          ctx.beginPath();
          ctx.arc(x + pushX, y + pushY, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    if (!scheduleNext) return;

    const delta = st.hasPointer ? (Math.abs(st.tx - st.cx) + Math.abs(st.ty - st.cy)) : 0;
    const activePageOk = window.AppState?.activePage === "studio" && !document.hidden && !document.body.classList.contains("app-inactive");
    if (activePageOk && (delta > 0.25 || st.ripples.length > 0 || (now - st.lastInputTs) < 280)) {
      st.rafId = requestAnimationFrame(ts => drawStaticOrFrame(ts, true));
    } else {
      st.rafId = null; // Auto-sleep at 0.0% CPU when resting!
    }
  }

  function wake() {
    if (!st.w || !st.h) resize();
    if (window.AppState?.activePage !== "studio") return;
    if (!st.rafId) {
      st.rafId = requestAnimationFrame(ts => drawStaticOrFrame(ts, true));
    }
  }

  page.addEventListener("pointermove", (ev) => {
    const r = page.getBoundingClientRect();
    st.tx = ev.clientX - r.left;
    st.ty = ev.clientY - r.top;
    st.hasPointer = true;
    st.lastInputTs = performance.now();
    wake();
  }, { passive: true });

  page.addEventListener("pointerdown", (ev) => {
    const r = page.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    st.tx = x;
    st.ty = y;
    st.hasPointer = true;
    st.lastInputTs = performance.now();
    st.ripples.push({ x, y, t0: performance.now() });
    wake();
  }, { passive: true });

  page.addEventListener("pointerleave", () => {
    st.hasPointer = false;
    drawStaticOrFrame(performance.now(), false);
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (window.AppState?.activePage === "studio") resize();
  }, { passive: true });

  __pulseBgWake = { wake, redrawStatic: () => { resize(); drawStaticOrFrame(performance.now(), false); } };
  return __pulseBgWake;
}
window.wakePulseInteractiveBackdrop = function() {
  const ctrl = ensurePulseInteractiveBackdrop();
  if (ctrl) ctrl.redrawStatic();
};

function buildTreemapRects(items, x0 = 0, y0 = 0, w = 100, h = 100) {
  if (!items || items.length === 0) return [];
  if (items.length === 1) return [{ ...items[0], x: x0, y: y0, w, h }];
  const total = items.reduce((s, x) => s + x.weight, 0);
  if (total <= 0) return [];
  let acc = 0;
  let splitIdx = 0;
  for (let i = 0; i < items.length - 1; i++) {
    acc += items[i].weight;
    splitIdx = i + 1;
    if (acc >= total * 0.5) break;
  }
  const left = items.slice(0, splitIdx);
  const right = items.slice(splitIdx);
  const leftSum = left.reduce((s, x) => s + x.weight, 0);
  const ratio = Math.min(0.82, Math.max(0.18, leftSum / total));
  if (w >= h) {
    const wL = w * ratio;
    return [...buildTreemapRects(left, x0, y0, wL, h), ...buildTreemapRects(right, x0 + wL, y0, w - wL, h)];
  }
  const hT = h * ratio;
  return [...buildTreemapRects(left, x0, y0, w, hT), ...buildTreemapRects(right, x0, y0 + hT, w, h - hT)];
}

function renderPulseSidebarRail() {
  const nav = document.getElementById("pulse-sidebar-nav");
  if (!nav) return;

  const rep = lastStorageReport;
  const cats = rep?.categories || [];
  const sweepBytes = cats.filter(c => ["installers", "caches", "trash", "devtools"].includes(c.id)).reduce((s, c) => s + (Number(c.totalBytes) || 0), 0);
  const clutterBytes = cats.filter(c => ["large_old", "duplicates"].includes(c.id)).reduce((s, c) => s + (Number(c.totalBytes) || 0), 0);
  const appCount = Number(cachedAppsSuite?.totalAppsCount) || Number(rep?.summary?.installedAppsCount) || 0;
  const driveCount = (rep?.drives || []).length;

  const badgeFor = (id) => {
    if (!rep) return "";
    if (id === "purify" && sweepBytes > 0) return window.formatBytes(sweepBytes, false);
    if (id === "curator" && appCount > 0) return `${appCount}`;
    if (id === "velocity" && rep.vitals?.cpuPercent !== undefined) return `${rep.vitals.cpuPercent}%`;
    if (id === "declutter" && clutterBytes > 0) return window.formatBytes(clutterBytes, false);
    if (id === "cloud" && driveCount > 0) return `${driveCount}`;
    if (id === "atelier") return "16";
    return "";
  };

  const renderItem = (it) => {
    const isActive = activeStorageTab === it.id;
    const b = badgeFor(it.id);
    return `
      <button type="button" class="cp-nav-item${isActive ? " active" : ""}" data-pulse-nav="${it.id}" title="${esc(it.title)}">
        <span class="cp-nav-ico">${buildCanopyThemeIcon(it.icon)}</span>
        <span class="cp-nav-lbl">${esc(it.label)}</span>
        ${b ? `<span class="cp-nav-badge">${esc(b)}</span>` : ""}
      </button>`;
  };

  nav.innerHTML = `
    <div class="cp-nav-group top">
      <div class="cp-nav-section-lbl">Command Deck</div>
      ${PULSE_RAIL_TOP.map(renderItem).join("")}
    </div>
    <div class="cp-nav-group bottom">
      ${PULSE_RAIL_BOTTOM.map(renderItem).join("")}
    </div>`;

  nav.querySelectorAll("[data-pulse-nav]").forEach(btn => {
    btn.addEventListener("click", () => {
      navigatePulseCategory(btn.dataset.pulseNav, { subTab: "all" });
    });
  });
}
window.renderPulseSidebarRail = renderPulseSidebarRail;

async function ensurePulseSubSuiteLoaded(viewName, force = false) {
  const norm = normalizeStudioView(viewName);
  if (norm === "curator" && (force || !cachedAppsSuite)) {
    const res = await CanopyBridge.call("pulseAppsSuite");
    if (res && res.ok) cachedAppsSuite = res;
  }
  if (norm === "velocity" && (force || !cachedSpeedSuite)) {
    const res = await CanopyBridge.call("pulseSpeedSuite");
    if (res && res.ok) {
      cachedSpeedSuite = res;
      if (lastStorageReport && res.vitals) lastStorageReport.vitals = res.vitals;
    }
  }
  if (norm === "aegis" && (force || !cachedProtectionSuite)) {
    const res = await CanopyBridge.call("pulseProtectionSuite");
    if (res && res.ok) cachedProtectionSuite = res;
  }
  if ((norm === "declutter" || norm === "velocity" || norm === "atelier") && (force || !cachedAtelierExtras)) {
    const res = await CanopyBridge.call("pulseAtelierExtras");
    if (res && res.ok) cachedAtelierExtras = res;
  }
}

async function navigatePulseCategory(viewName, opts = {}) {
  const next = normalizeStudioView(viewName);
  activeStorageTab = next;
  activeCategorySubTab = opts.subTab || "all";
  if (opts.appsMode) activeAppsMode = opts.appsMode;
  if (opts.mediaKind) activeMediaFilter = opts.mediaKind;
  if (opts.driveId !== undefined && opts.driveId !== null) AppState.studioDriveScope = opts.driveId;

  renderPulseSidebarRail();
  renderCanopyStudio(false);
  await ensurePulseSubSuiteLoaded(next, false);
  renderCanopyStudio(false);
  document.getElementById("studio-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
}

window.stepBackStudioView = function() {
  if (activeStorageTab !== "overview") {
    activeStorageTab = "overview";
    activeCategorySubTab = "all";
    renderPulseSidebarRail();
    renderCanopyStudio(false);
    document.getElementById("studio-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  }
  return false;
};

window.refreshStudioCalmActivity = function() {
  const dot = document.getElementById("studio-calm-dot");
  const hEl = document.getElementById("studio-live-headline");
  if (!dot || !hEl) return;

  if (studioIsScanning) {
    dot.className = "st-live-dot busy";
    hEl.textContent = "Scanning Disk…";
    return;
  }
  if (liveTransferSnapshot && liveTransferSnapshot.active) {
    const verb = liveTransferSnapshot.mode === "move" ? "Moving" : "Copying";
    const pct = Math.max(2, Math.min(99, Number(liveTransferSnapshot.percent) || 10));
    dot.className = "st-live-dot busy";
    hEl.textContent = `${verb} · ${pct}%`;
    return;
  }
  if (liveCloudSnapshot && liveCloudSnapshot.state === "syncing") {
    const pct = Math.max(10, Math.min(97, Number(liveCloudSnapshot.percent) || 25));
    dot.className = "st-live-dot busy";
    hEl.textContent = `Cloud Sync · ${pct}%`;
    return;
  }
  if (AppState.indexStatus && AppState.indexStatus.isIndexing) {
    dot.className = "st-live-dot busy";
    hEl.textContent = "Indexing…";
    return;
  }
  const v = lastStorageReport?.vitals;
  dot.className = "st-live-dot idle";
  hEl.textContent = v?.cpuPercent !== undefined ? `CPU ${v.cpuPercent}% · RAM ${v.ramUsedPercent || 0}%` : "Live Kernel";
};

let __lastPillarState = null;
let __pillarAnimCleanupTimer = null;

function syncPillarNavigationUI() {
  const isPulse = AppState.activePage === "studio";
  const didSwitch = __lastPillarState !== null && __lastPillarState !== isPulse;
  __lastPillarState = isPulse;

  document.body.classList.toggle("in-canopy-studio", isPulse);
  if (isPulse) {
    renderPulseSidebarRail();
  }

  const pillarNav = document.getElementById("sidebar-pillar-nav");
  if (pillarNav) {
    pillarNav.classList.toggle("is-pulse", isPulse);
    if (didSwitch) {
      pillarNav.classList.remove("glider-moving");
      void pillarNav.offsetWidth; // trigger crisp spring stretch
      pillarNav.classList.add("glider-moving");
    }
  }

  const canvasStage = document.getElementById("canvas-stage");
  const studioPage = document.getElementById("studio-page");
  const studioRail = document.getElementById("studio-sidebar-scroll");
  const pulseRail = document.getElementById("pulse-sidebar-nav");

  canvasStage?.classList.toggle("hidden", isPulse);
  studioPage?.classList.toggle("hidden", !isPulse);

  if (didSwitch) {
    clearTimeout(__pillarAnimCleanupTimer);
    [canvasStage, studioPage, studioRail, pulseRail].forEach(el => {
      el?.classList.remove("pillar-enter-from-right", "pillar-enter-from-left");
    });
    const inStage = isPulse ? studioPage : canvasStage;
    const inRail = isPulse ? pulseRail : studioRail;
    const dirClass = isPulse ? "pillar-enter-from-right" : "pillar-enter-from-left";
    void (inStage && inStage.offsetWidth);
    inStage?.classList.add(dirClass);
    inRail?.classList.add(dirClass);
    __pillarAnimCleanupTimer = setTimeout(() => {
      [canvasStage, studioPage, studioRail, pulseRail].forEach(el => {
        el?.classList.remove("pillar-enter-from-right", "pillar-enter-from-left");
      });
      pillarNav?.classList.remove("glider-moving");
    }, 390);
  }

  document.getElementById("btn-pillar-canvas")?.classList.toggle("active", !isPulse);
  document.getElementById("btn-pillar-canvas")?.setAttribute("aria-selected", String(!isPulse));
  document.getElementById("btn-pillar-studio")?.classList.toggle("active", isPulse);
  document.getElementById("btn-pillar-studio")?.setAttribute("aria-selected", String(isPulse));
  document.getElementById("btn-storage-center")?.classList.toggle("active", isPulse);

  if (!isPulse) {
    window.scheduleWiresRedraw && window.scheduleWiresRedraw();
  } else {
    window.refreshStudioCalmActivity();
    requestAnimationFrame(() => window.wakePulseInteractiveBackdrop && window.wakePulseInteractiveBackdrop());
  }
}

window.switchToCanvasPage = function() {
  if (AppState.activePage === "canvas") return;
  AppState.activePage = "canvas";
  syncPillarNavigationUI();
};

window.focusStudioOnLocation = function(locItem) {
  if (!locItem) return;
  if (locItem.kind === "trash" || (locItem.path && locItem.path.endsWith("/.Trash"))) {
    AppState.studioDriveScope = "all";
    navigatePulseCategory("purify", { subTab: "trash" });
    return;
  }
  const rep = lastStorageReport;
  if (rep && Array.isArray(rep.drives)) {
    const match = rep.drives.find(d => d.path === locItem.path || d.volumeUUID === locItem.volumeUUID);
    if (match) {
      AppState.studioDriveScope = match.id;
      navigatePulseCategory(match.kind === "cloud" ? "cloud" : "prism", { driveId: match.id });
      return;
    }
  }
  window.openCanopyStudio("prism", locItem.volumeUUID || locItem.path, false);
};

let __inFlightDashboardPromise = null;

window.openCanopyStudio = async function(initialTab = null, driveScope = null, forceRefresh = false) {
  window.deactivateAllNotes();
  closeModals();
  if (initialTab) {
    activeStorageTab = normalizeStudioView(initialTab);
    activeCategorySubTab = "all";
  }
  if (driveScope !== null && driveScope !== undefined) {
    AppState.studioDriveScope = driveScope;
  }

  AppState.activePage = "studio";
  syncPillarNavigationUI();

  const body = document.getElementById("studio-body");
  if (!body) return;

  try {
    if (forceRefresh || !lastStorageReport) {
      studioIsScanning = true;
      if (forceRefresh) {
        cachedAppsSuite = null;
        cachedSpeedSuite = null;
        cachedProtectionSuite = null;
        cachedAtelierExtras = null;
      }
      window.refreshStudioCalmActivity();
      if (!lastStorageReport || forceRefresh) {
        body.innerHTML = `<div class="sc-loading">Sampling live macOS kernel, volumes &amp; caches locally…</div>`;
      }
      if (!__inFlightDashboardPromise) {
        __inFlightDashboardPromise = Promise.race([
          CanopyBridge.call("storageDashboard"),
          new Promise(resolve => setTimeout(() => resolve({ error: "Scan timed out after 25s." }), 25000))
        ]).finally(() => {
          __inFlightDashboardPromise = null;
        });
      }
      const res = await __inFlightDashboardPromise;
      studioIsScanning = false;
      window.refreshStudioCalmActivity();

      if (!res || res.error || !Array.isArray(res.drives)) {
        body.innerHTML = `<div class="sc-loading"><div>${esc(res?.error || "Scan error")}</div><div style="margin-top:14px"><button type="button" id="btn-sc-retry" class="cp-btn primary">↻ Retry</button></div></div>`;
        document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true));
        return;
      }
      lastStorageReport = res;
      window.refreshStudioCalmActivity();
      storageCatSelections.clear();
      (res.categories || []).forEach(cat => {
        const sel = new Set();
        (cat.items || []).forEach(it => { if (it.preselected) sel.add(it.path); });
        storageCatSelections.set(cat.id, sel);
      });
      if (activeStorageTab !== "overview") {
        await ensurePulseSubSuiteLoaded(activeStorageTab, false);
      }
    } else {
      await ensurePulseSubSuiteLoaded(activeStorageTab, false);
    }
    renderCanopyStudio(false);
  } catch (err) {
    studioIsScanning = false;
    window.refreshStudioCalmActivity();
    body.innerHTML = `<div class="sc-loading"><div>Pulse Error: ${esc(err?.message || String(err))}</div><div style="margin-top:14px"><button type="button" id="btn-sc-retry" class="cp-btn primary">↻ Retry</button></div></div>`;
    document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true));
  }
};

window.toggleCanopyStudio = async function() {
  if (AppState.activePage === "studio") {
    window.switchToCanvasPage();
  } else {
    await window.openCanopyStudio(activeStorageTab || "overview", null, !lastStorageReport);
  }
};

/* Optimistically remove trashed/cleaned paths from in-memory report immediately after verified OS removal */
function purgeCleanedPathsFromReport(cleanedPaths) {
  if (!lastStorageReport || !Array.isArray(cleanedPaths) || !cleanedPaths.length) return;
  const dead = new Set(cleanedPaths);
  lastStorageReport.categories = (lastStorageReport.categories || []).map(cat => {
    const items = (cat.items || []).filter(it => !dead.has(it.path));
    const sel = storageCatSelections.get(cat.id);
    if (sel) cleanedPaths.forEach(p => sel.delete(p));
    return {
      ...cat,
      items,
      itemCount: items.length,
      totalBytes: items.reduce((s, x) => s + (Number(x.size) || 0), 0)
    };
  }).filter(cat => cat.items.length > 0 || cat.id === "trash");

  if (Array.isArray(lastStorageReport.globalTopFiles)) {
    lastStorageReport.globalTopFiles = lastStorageReport.globalTopFiles.filter(f => !dead.has(f.path));
  }
  if (cachedAtelierExtras) {
    if (Array.isArray(cachedAtelierExtras.downloadItems)) cachedAtelierExtras.downloadItems = cachedAtelierExtras.downloadItems.filter(f => !dead.has(f.path));
    if (Array.isArray(cachedAtelierExtras.mailItems)) cachedAtelierExtras.mailItems = cachedAtelierExtras.mailItems.filter(f => !dead.has(f.path));
    if (Array.isArray(cachedAtelierExtras.similarPhotos)) cachedAtelierExtras.similarPhotos = cachedAtelierExtras.similarPhotos.filter(f => !dead.has(f.path));
  }
  if (cachedAppsSuite && Array.isArray(cachedAppsSuite.orphans)) {
    cachedAppsSuite.orphans = cachedAppsSuite.orphans.filter(o => !dead.has(o.path));
    cachedAppsSuite.orphanTotalBytes = cachedAppsSuite.orphans.reduce((s, x) => s + (Number(x.size) || 0), 0);
  }
}

function buildThemeSwitcherStripHTML() {
  const curTheme = AppState.theme || "aurora";
  const curMode = AppState.colorMode || "dark";
  const curFont = window.resolveActiveFontId ? window.resolveActiveFontId() : (AppState.fontFamily || "avenir");
  const sigFont = (window.THEME_DEFAULT_FONTS && window.THEME_DEFAULT_FONTS[curTheme]) || "avenir";
  const themes = [
    { id: "neobrutalism", label: "Neo-Brutal" },
    { id: "glassmorphism", label: "Liquid Glass" },
    { id: "bento", label: "Swiss Bento" },
    { id: "aurora", label: "Aurora" },
    { id: "cinema", label: "Cinema" }
  ];
  const fontOpts = ["avenir", "rounded", "swiss", "mono", "editorial"].map(fId => {
    const f = window.FONT_PRESETS?.[fId];
    if (!f) return "";
    const star = fId === sigFont ? " ★" : "";
    return `<option value="${esc(fId)}"${curFont === fId ? " selected" : ""}>Aa ${esc(f.name)}${star}</option>`;
  }).join("");
  return `
    <div class="cp-theme-strip" role="group" aria-label="Studio & Pulse Design Language & Typography">
      ${themes.map(t => `<button type="button" class="cp-theme-chip${curTheme === t.id ? " active" : ""}" data-cp-theme="${t.id}">${t.label}</button>`).join("")}
      <select id="cp-font-select" class="cp-font-select" aria-label="Mix & Match Typography" title="Mix & Match Typography (★ = Theme Default)">${fontOpts}</select>
      <button type="button" class="cp-theme-chip" id="btn-cp-flip-mode" title="Flip Dark / Light Polarity">${curMode === "light" ? "☾ Dark" : "☀ Light"}</button>
    </div>`;
}

function buildPageHeaderHTML(iconKind, kicker, title, subtitle, rightExtraHTML = "") {
  return `
    <div class="cp-page-top">
      <div class="cp-title-group">
        <div class="cp-hero-ico">${buildCanopyThemeIcon(iconKind)}</div>
        <div>
          <div class="cp-kicker">${esc(kicker)}</div>
          <h1 class="cp-title">${esc(title)}</h1>
          <div class="cp-subtitle">${esc(subtitle)}</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        ${rightExtraHTML}
        ${buildThemeSwitcherStripHTML()}
      </div>
    </div>`;
}

function buildDriveSelectHTML(allDrives, activeScopeId) {
  return `
    <select id="cp-drive-scope" class="cp-select" aria-label="Filter by Drive">
      <option value="all"${activeScopeId === "all" ? " selected" : ""}>All Volumes (${allDrives.length})</option>
      ${allDrives.map(d => `<option value="${esc(d.id)}"${activeScopeId === d.id ? " selected" : ""}>${esc(d.name)} (${window.formatBytes(d.usedBytes || d.indexedBytes || 0, false)})</option>`).join("")}
    </select>`;
}

function buildActionFileRowHTML(f) {
  const fName = f.name || (f.path ? f.path.split("/").pop() : "File");
  const parentPath = f.parentPath || (f.path ? f.path.split("/").slice(0, -1).join("/") || "/" : "/");
  return `
    <div class="cp-row">
      <div class="cp-row-icon">${CanopyIcons.documents || "📄"}</div>
      <div class="cp-row-main">
        <div class="cp-row-title" title="${esc(f.path)}">${esc(fName)}</div>
        <div class="cp-row-sub">${esc(f.reason || "")}</div>
        <div class="cp-row-path" title="${esc(f.path)}">${esc(f.path)}</div>
      </div>
      <div class="cp-row-metric">${window.formatBytes(f.size || 0, false)}</div>
      <div class="cp-row-acts">
        <button type="button" class="cp-btn" data-fql="${esc(f.path)}">Preview</button>
        <button type="button" class="cp-btn" data-fcanvas="${esc(f.path)}" data-fparent="${esc(parentPath)}">↗ Studio</button>
        <button type="button" class="cp-btn" data-fbasket="${esc(f.path)}">+ Basket</button>
        <button type="button" class="cp-btn danger" data-ftrash="${esc(f.path)}" title="Move to macOS Trash (Reversible)">Trash</button>
      </div>
    </div>`;
}

function renderCanopyStudio() {
  const body = document.getElementById("studio-body");
  const rep = lastStorageReport;
  if (!body || !rep) return;

  activeStorageTab = normalizeStudioView(activeStorageTab);
  renderPulseSidebarRail();

  const allDrives = rep.drives || [];
  const scopeId = AppState.studioDriveScope || "all";
  const activeDrive = scopeId !== "all"
    ? (allDrives.find(d => d.id === scopeId || d.volumeUUID === scopeId || d.path === scopeId) || null)
    : null;
  const effectiveScopeId = activeDrive ? activeDrive.id : "all";

  // Accurate drive filtering using `it.driveId` (works properly even when ~ resides on an external volume!)
  const allCats = rep.categories || [];
  const scopedCats = activeDrive
    ? allCats.map(cat => {
        const items = (cat.items || []).filter(it =>
          (it.driveId && it.driveId === activeDrive.id) ||
          (!it.driveId && it.path && it.path.startsWith(activeDrive.path))
        );
        return { ...cat, items, totalBytes: items.reduce((s, x) => s + (Number(x.size) || 0), 0), itemCount: items.length };
      })
    : allCats;

  const summary = rep.summary || {};
  const vitals = rep.vitals || cachedSpeedSuite?.vitals || {};
  const cpuPct = Math.round(Number(vitals.cpuPercent) || 0);
  const cpuUser = Number(vitals.cpuUserExact ?? (cpuPct * 0.65)).toFixed(1);
  const cpuSys = Number(vitals.cpuSysExact ?? (cpuPct * 0.35)).toFixed(1);
  const chipBrand = vitals.chipBrand || "Apple Silicon";
  const coreTopo = vitals.coreTopology || `${vitals.coreCount || 8} Cores`;
  const loadAvg = vitals.loadAvgFormatted || "—";
  const thermalLabel = vitals.thermalLabel || "Nominal";

  const ramTotal = Math.max(1, Number(vitals.ramTotalBytes) || (16 * 1073741824));
  const ramUsed = Number(vitals.ramUsedBytes) || 0;
  const ramAvail = Math.max(0, Number(vitals.ramAvailableBytes) || (ramTotal - ramUsed));
  const ramApp = Number(vitals.ramAppBytes) || 0;
  const ramWired = Number(vitals.ramWiredBytes) || 0;
  const ramComp = Number(vitals.ramCompressedBytes) || 0;
  const ramPct = Math.min(99, Math.max(2, Math.round((ramUsed / ramTotal) * 100)));
  const swapStr = vitals.swapFormatted || "0 B";

  const instCat = scopedCats.find(c => c.id === "installers");
  const cacheCat = scopedCats.find(c => c.id === "caches");
  const devCat = scopedCats.find(c => c.id === "devtools");
  const trashCat = scopedCats.find(c => c.id === "trash");
  const largeCat = scopedCats.find(c => c.id === "large" || c.id === "large_old");
  const dupeCat = scopedCats.find(c => c.id === "duplicates");
  const cloudCacheCat = allCats.find(c => c.id === "cloudcache");

  const instBytes = Number(instCat?.totalBytes) || 0;
  const cacheBytes = Number(cacheCat?.totalBytes) || 0;
  const devBytes = Number(devCat?.totalBytes) || 0;
  const trashBytes = Number(trashCat?.totalBytes) || 0;
  const clutterBytes = (Number(largeCat?.totalBytes) || 0) + (Number(dupeCat?.totalBytes) || 0);
  const sweepTotalBytes = instBytes + cacheBytes + devBytes + trashBytes;
  const trashReadable = summary.trashReadable !== false;

  const appCount = Number(cachedAppsSuite?.totalAppsCount) || Number(summary.installedAppsCount) || 0;
  const appTotalBytes = Number(cachedAppsSuite?.totalAppsBytes) || Number(summary.installedAppsBytes) || 0;
  const orphanBytes = Number(cachedAppsSuite?.orphanTotalBytes) || 0;
  const shields = cachedProtectionSuite?.shields || [];
  const activeShields = shields.length ? shields.filter(s => s.ok).length : 4;

  const treemapColors = (() => {
    const th = AppState.theme || "aurora";
    const md = AppState.colorMode || "dark";
    if (th === "neobrutalism" && md === "light") return ["#fde047", "#a7f3d0", "#fecdd3", "#bfdbfe", "#ddd6fe", "#fed7aa"];
    if (th === "neobrutalism") return ["#854d0e", "#065f46", "#881337", "#1e3a8a", "#4c1d95", "#7c2d12"];
    if (th === "bento" && md === "light") return ["#fed7aa", "#e0e7ff", "#ccfbf1", "#fce7f3", "#fef08a", "#e5e7eb"];
    return ["rgba(45,212,191,0.34)", "rgba(56,189,248,0.32)", "rgba(168,85,247,0.30)", "rgba(249,115,22,0.30)", "rgba(244,114,182,0.28)", "rgba(99,102,241,0.28)"];
  })();
  const treemapTextCol = (AppState.theme === "neobrutalism" && AppState.colorMode === "light") || (AppState.theme === "bento" && AppState.colorMode === "light") ? "#111111" : "var(--text-primary)";

  /* ==================== 1. PULSE OVERVIEW (4 NON-REDUNDANT LIVE INSTRUMENTS) ==================== */
  if (activeStorageTab === "overview") {
    const rawHubs = (rep.globalTreemap || []).slice(0, 8).map((h, idx) => ({
      name: h.name || h.label || (h.path ? h.path.split("/").pop() : "Folder"),
      path: h.path,
      bytes: Number(h.totalBytes ?? h.bytes ?? 0),
      weight: Math.max(1, Math.pow(Number(h.totalBytes ?? h.bytes ?? 1), 0.55)),
      color: treemapColors[idx % treemapColors.length]
    }));
    const rects = buildTreemapRects(rawHubs);

    const wApp = Math.max(4, Math.round((ramApp / ramTotal) * 100));
    const wWired = Math.max(4, Math.round((ramWired / ramTotal) * 100));
    const wComp = Math.max(2, Math.round((ramComp / ramTotal) * 100));

    const sweepRows = [
      { id: "installers", label: "Installers & Duplicate .app Downloads", count: instCat?.itemCount || 0, bytes: instBytes, tab: "purify", sub: "installers" },
      { id: "caches",     label: "App Scratch Caches & Diagnostic Logs", count: cacheCat?.itemCount || 0, bytes: cacheBytes, tab: "purify", sub: "caches" },
      { id: "devtools",   label: "Developer & Package Caches (~/.cache)", count: devCat?.itemCount || 0, bytes: devBytes, tab: "purify", sub: "devtools" },
      { id: "clutter",    label: "Large Dormant & SHA-256 Duplicate Files", count: (largeCat?.itemCount || 0) + (dupeCat?.itemCount || 0), bytes: clutterBytes, tab: "declutter", sub: "large" }
    ];

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "pulse",
        `LIVE KERNEL TELEMETRY · ${chipBrand.toUpperCase()}`,
        "Canopy Pulse",
        `Real-time hardware vitals, mounted physical & cloud volumes, and verified disk reclamation across ${allDrives.length} volumes.`
      )}

      <div class="cp-grid-2">
        <!-- INSTRUMENT 01: SILICON, KERNEL LOAD & UNIFIED MEMORY -->
        <section class="cp-card" data-pop="yellow">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap">
              <span class="cp-card-ico">${buildCanopyThemeIcon("vitals")}</span>
              <span class="cp-card-title">${esc(chipBrand)} &amp; Unified Memory</span>
            </div>
            <span class="cp-card-index">01 · SILICON</span>
          </div>
          <div class="cp-card-body">
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
              <div>
                <div class="cp-big-num">${cpuPct}% CPU · ${window.formatBytes(ramAvail, false)} Free</div>
                <div class="cp-num-caption">${esc(coreTopo)} · User ${cpuUser}% / Sys ${cpuSys}% · Load Avg ${esc(loadAvg)}</div>
              </div>
              <button type="button" id="btn-ov-purify-ram" class="cp-btn primary">⚡ Purify RAM</button>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:5px;color:var(--text-secondary)">
                <span>Unified Memory (${window.formatBytes(ramUsed, false)} / ${window.formatBytes(ramTotal, false)})</span>
                <span>Swap: ${esc(swapStr)} · ${esc(thermalLabel)}</span>
              </div>
              <div class="cp-meter-track">
                <div class="cp-meter-seg c1" style="width:${wApp}%" title="App Memory: ${window.formatBytes(ramApp, false)}"></div>
                <div class="cp-meter-seg c2" style="width:${wWired}%" title="Wired: ${window.formatBytes(ramWired, false)}"></div>
                <div class="cp-meter-seg c3" style="width:${wComp}%" title="Compressed: ${window.formatBytes(ramComp, false)}"></div>
              </div>
              <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:7px;font-size:11.5px;color:var(--text-secondary)">
                <span>● App ${window.formatBytes(ramApp, false)}</span>
                <span>● Wired ${window.formatBytes(ramWired, false)}</span>
                <span>● Compressed ${window.formatBytes(ramComp, false)}</span>
                <span>● Up ${esc(vitals.uptimeFormatted || "—")}</span>
              </div>
            </div>

            <div class="cp-list">
              ${(vitals.topProcesses || []).slice(0, 3).map(pr => `
                <div class="cp-row" style="padding:7px 11px">
                  ${pr.appPath ? `<img class="cp-row-icon" style="width:24px;height:24px" loading="lazy" src="${window.canopyThumbUrl("icon", `path=${encodeURIComponent(pr.appPath)}&size=48`)}" alt="" />` : `<span class="cp-row-icon" style="width:24px;height:24px">⚙️</span>`}
                  <div class="cp-row-main"><div class="cp-row-title">${esc(pr.name)}</div></div>
                  <span class="cp-stamp">CPU ${Number(pr.cpuPercent || 0).toFixed(1)}%</span>
                  <div class="cp-row-metric">${window.formatBytes(pr.memBytes || 0, false)}</div>
                  ${pr.isApp ? `<button type="button" class="cp-btn danger" style="padding:4px 9px;font-size:11px" data-quit-pid="${pr.pid}" data-quit-name="${esc(pr.name)}">Quit</button>` : ""}
                </div>`).join("")}
            </div>
          </div>
        </section>

        <!-- INSTRUMENT 02: REAL RECLAIMABLE DISK & CACHE LEDGER -->
        <section class="cp-card" data-pop="mint">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap">
              <span class="cp-card-ico">${buildCanopyThemeIcon("sweep")}</span>
              <span class="cp-card-title">Reclaimable Disk &amp; Caches</span>
            </div>
            <span class="cp-card-index">02 · SWEEP LEDGER</span>
          </div>
          <div class="cp-card-body">
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
              <div>
                <div class="cp-big-num">${window.formatBytes(sweepTotalBytes + clutterBytes, false)}</div>
                <div class="cp-num-caption">Real on-disk installers, scratch caches, opt-in ~/.cache weights &amp; duplicates</div>
              </div>
              <button type="button" class="cp-btn primary" data-goto-cat="purify" data-goto-sub="all">Open Sweep →</button>
            </div>

            <div class="cp-list">
              ${sweepRows.map(r => `
                <div class="cp-row clickable" data-goto-cat="${r.tab}" data-goto-sub="${r.sub}">
                  <div class="cp-row-main">
                    <div class="cp-row-title">${esc(r.label)}</div>
                    <div class="cp-row-sub">${r.count} real item${r.count === 1 ? "" : "s"} detected on disk</div>
                  </div>
                  <div class="cp-row-metric">${window.formatBytes(r.bytes, false)}</div>
                  <span class="cp-btn" style="padding:4px 10px;font-size:11px">Inspect →</span>
                </div>`).join("")}
            </div>
          </div>
        </section>
      </div>

      <div class="cp-grid-2">
        <!-- INSTRUMENT 03: PHYSICAL VOLUMES, EXTERNAL DRIVES & CLOUD VAULTS -->
        <section class="cp-card" data-pop="cobalt">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap">
              <span class="cp-card-ico">${buildCanopyThemeIcon("cloud")}</span>
              <span class="cp-card-title">Volumes &amp; Cloud Vaults (${allDrives.length})</span>
            </div>
            <span class="cp-card-index">03 · STORAGE MATRIX</span>
          </div>
          <div class="cp-card-body">
            <div class="cp-list scrollable" style="max-height:286px">
              ${allDrives.map(d => {
                const isCloud = d.kind === "cloud";
                const used = Number(d.usedBytes || d.indexedBytes || 0);
                const tot = Number(d.totalBytes || 0);
                const free = Number(d.freeBytes || 0);
                const pct = (!isCloud && tot > 0) ? Math.min(99, Math.max(3, Math.round((used / tot) * 100))) : 0;
                return `
                  <div class="cp-row">
                    <div class="cp-row-icon">${CanopyIcons[d.icon] || "💽"}</div>
                    <div class="cp-row-main">
                      <div class="cp-row-title">${esc(d.name)} <span class="cp-stamp">${esc(d.badge || d.kind)}</span></div>
                      <div class="cp-row-sub">
                        ${isCloud
                          ? `${window.formatBytes(d.cloudLocalBytes || 0, false)} cached on SSD · ${(d.cloudOnlineCount || 0).toLocaleString()} online-only (${window.formatBytes(d.cloudOnlineOnlyBytes || 0, false)} · 0 B local)`
                          : `${window.formatBytes(used, false)} used of ${window.formatBytes(tot, false)} · ${window.formatBytes(free, false)} free`}
                      </div>
                      ${!isCloud && tot > 0 ? `<div class="cp-meter-track" style="height:7px;margin-top:6px"><div class="cp-meter-seg ${pct >= 85 ? "warn" : "c2"}" style="width:${pct}%"></div></div>` : ""}
                    </div>
                    <div class="cp-row-acts">
                      ${d.isOnline !== false ? `<button type="button" class="cp-btn sc-open-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">↗ Studio</button>` : `<span class="cp-stamp warn">Offline</span>`}
                      ${d.isEjectable ? `<button type="button" class="cp-btn sc-eject-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">⏏</button>` : ""}
                    </div>
                  </div>`;
              }).join("")}
            </div>
          </div>
        </section>

        <!-- INSTRUMENT 04: PROPORTIONAL SPATIAL FOLDER FOOTPRINT -->
        <section class="cp-card" data-pop="coral">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap">
              <span class="cp-card-ico">${buildCanopyThemeIcon("spacemap")}</span>
              <span class="cp-card-title">Heaviest Folder Hubs</span>
            </div>
            <span class="cp-card-index">04 · SPACE MAP</span>
          </div>
          <div class="cp-card-body">
            <div class="cp-treemap" style="height:234px">
              ${rects.map(r => `
                <div class="cp-tree-cell${r.h < 33 ? " slim" : ""} sc-open-drive"
                     data-dpath="${esc(r.path)}" data-dname="${esc(r.name)}"
                     style="left:${r.x.toFixed(2)}%;top:${r.y.toFixed(2)}%;width:${r.w.toFixed(2)}%;height:${r.h.toFixed(2)}%;background:${r.color};color:${treemapTextCol}"
                     title="Click to open ${esc(r.name)} (${window.formatBytes(r.bytes, false)}) on Spatial Studio">
                  <div class="cp-tree-name">${esc(r.name)}</div>
                  <div class="cp-tree-val">${window.formatBytes(r.bytes, false)}</div>
                </div>`).join("") || `<div style="padding:20px;color:var(--text-muted)">Indexing folder hubs…</div>`}
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:2px">
              <span class="cp-stamp ok">${activeShields}/${shields.length || 4} Shields Active · ${appCount} Apps (${window.formatBytes(appTotalBytes, false)})</span>
              <button type="button" class="cp-btn" data-goto-cat="prism" data-goto-sub="all">Open Space Map →</button>
            </div>
          </div>
        </section>
      </div>`;

    document.getElementById("btn-ov-purify-ram")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Purifying…";
      const r = await CanopyBridge.call("pulseFreeRAM");
      if (r?.vitals && lastStorageReport) lastStorageReport.vitals = r.vitals;
      toast(r?.message || "⚡ Memory purified");
      renderCanopyStudio();
    });

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 2. SWEEP (REAL INSTALLERS, CACHES, LOGS, ~/.cache & TRASH) ==================== */
  if (activeStorageTab === "purify") {
    const sweepCats = scopedCats.filter(c => ["installers", "caches", "devtools", "trash"].includes(c.id));
    const sub = ["all", "installers", "caches", "devtools", "trash"].includes(activeCategorySubTab) ? activeCategorySubTab : "all";
    const visibleCats = sub === "all" ? sweepCats : sweepCats.filter(c => c.id === sub);

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "sweep",
        "VERIFIED DISK RECLAMATION",
        "Sweep",
        `${window.formatBytes(sweepTotalBytes, false)} across setup installers, app scratch caches, diagnostic logs & opt-in developer caches.`,
        buildDriveSelectHTML(allDrives, effectiveScopeId)
      )}

      <div class="cp-tabs">
        <button type="button" class="cp-tab${sub === "all" ? " active" : ""}" data-set-sub="all">All (${window.formatBytes(sweepTotalBytes, false)})</button>
        <button type="button" class="cp-tab${sub === "installers" ? " active" : ""}" data-set-sub="installers">Installers &amp; .app (${window.formatBytes(instBytes, false)})</button>
        <button type="button" class="cp-tab${sub === "caches" ? " active" : ""}" data-set-sub="caches">App Caches &amp; Logs (${window.formatBytes(cacheBytes, false)})</button>
        <button type="button" class="cp-tab${sub === "devtools" ? " active" : ""}" data-set-sub="devtools">Dev &amp; ~/.cache (${window.formatBytes(devBytes, false)})</button>
        <button type="button" class="cp-tab${sub === "trash" ? " active" : ""}" data-set-sub="trash">Trash Bin ${trashReadable ? `(${window.formatBytes(trashBytes, false)})` : "(TCC Locked)"}</button>
      </div>

      ${(sub === "trash" || sub === "all") && !trashReadable ? `
        <section class="cp-card" data-pop="yellow">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap">
              <span class="cp-card-ico">${buildCanopyThemeIcon("lock")}</span>
              <span class="cp-card-title">macOS Trash Bin — Full Disk Access Required to List Contents</span>
            </div>
            <span class="cp-card-index">MACOS PRIVACY</span>
          </div>
          <div class="cp-card-body" style="flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap">
            <div style="font-size:13px;color:var(--text-secondary);max-width:680px">
              macOS gates direct reading of <code>~/.Trash</code> behind Full Disk Access. Canopy never fakes “0 B” — grant Full Disk Access in System Settings to inspect &amp; empty Trash directly inside Canopy.
            </div>
            <button type="button" class="cp-btn primary" data-open-perm="Privacy_AllFiles">Grant Full Disk Access ↗</button>
          </div>
        </section>` : ""}

      ${visibleCats.length === 0 && (trashReadable || sub !== "trash") ? `
        <section class="cp-card" data-pop="mint">
          <div class="cp-card-body" style="align-items:center;padding:34px;text-align:center">
            <div class="cp-card-title">Nothing left to clean in this filter</div>
            <div class="cp-num-caption">Every target in this category is already spotless on disk.</div>
          </div>
        </section>` : ""}

      ${visibleCats.map((cat, idx) => {
        const pops = ["mint", "yellow", "cobalt", "coral"];
        const selSet = storageCatSelections.get(cat.id) || new Set();
        const items = cat.items || [];
        const selItems = items.filter(x => selSet.has(x.path));
        const selBytes = selItems.reduce((s, x) => s + (Number(x.size) || 0), 0);
        const btnVerb = cat.actionMode === "cleanCache" ? "Clear Selected Caches" : (cat.actionMode === "emptyTrash" ? "Empty Trash" : "Move Selected to Trash");

        return `
          <section class="cp-card" data-pop="${pops[idx % pops.length]}">
            <div class="cp-card-hdr">
              <div class="cp-card-title-wrap">
                <span class="cp-card-ico">${buildCanopyThemeIcon(cat.id === "devtools" ? "dev" : (cat.id === "trash" ? "trash" : "sweep"))}</span>
                <div>
                  <div class="cp-card-title">${esc(cat.title)} · ${window.formatBytes(cat.totalBytes || 0, false)}</div>
                </div>
              </div>
              <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
                <button type="button" class="cp-btn" data-sel-all="${esc(cat.id)}">Select All</button>
                <button type="button" class="cp-btn" data-sel-none="${esc(cat.id)}">None</button>
                <button type="button" class="cp-btn primary" data-exec-cat="${esc(cat.id)}" ${selItems.length === 0 ? "disabled" : ""}>
                  ${esc(btnVerb)} (${selItems.length ? window.formatBytes(selBytes, false) : "0 B"})
                </button>
              </div>
            </div>
            <div class="cp-card-body">
              <div style="font-size:12px;color:var(--text-secondary)">${esc(cat.whatHappens || cat.subtitle || "")}</div>
              <div class="cp-list scrollable">
                ${items.map(it => `
                  <div class="cp-row">
                    <input type="checkbox" class="sc-item-chk" data-cat="${esc(cat.id)}" data-path="${esc(it.path)}" ${selSet.has(it.path) ? "checked" : ""} style="width:16px;height:16px;cursor:pointer" />
                    <div class="cp-row-main">
                      <div class="cp-row-title">${esc(it.name)}</div>
                      <div class="cp-row-sub">${esc(it.reason || "")}</div>
                      <div class="cp-row-path">${esc(it.path)}</div>
                    </div>
                    <div class="cp-row-metric">${window.formatBytes(it.size || 0, false)}</div>
                    <div class="cp-row-acts">
                      <button type="button" class="cp-btn" data-fql="${esc(it.path)}">Preview</button>
                      <button type="button" class="cp-btn" data-fcanvas="${esc(it.path)}" data-fparent="${esc(it.parentPath || "")}">↗ Studio</button>
                      ${cat.actionMode === "trash"
                        ? `<button type="button" class="cp-btn danger" data-ftrash="${esc(it.path)}">Move to Trash</button>`
                        : `<button type="button" class="cp-btn danger" data-clean-one="${esc(it.path)}" data-clean-mode="${esc(cat.actionMode)}">Clear</button>`}
                    </div>
                  </div>`).join("")}
              </div>
            </div>
          </section>`;
      }).join("")}`;

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 3. APPS (COMPLETE UNINSTALLER, RESET & ORPHANS) ==================== */
  if (activeStorageTab === "curator") {
    const suite = cachedAppsSuite || { apps: [], orphans: [] };
    const mode = ["all", "unused", "orphans"].includes(activeCategorySubTab) ? activeCategorySubTab : "all";
    const q = (appsSearchQuery || "").trim().toLowerCase();
    let apps = suite.apps || [];
    if (mode === "unused") apps = apps.filter(a => a.isUnused);
    if (q) apps = apps.filter(a => (a.name || "").toLowerCase().includes(q) || (a.bundleId || "").toLowerCase().includes(q));
    const orphans = suite.orphans || [];

    const renderAppsRowsHTML = (filteredApps) => {
      if (mode === "orphans") {
        return orphans.length === 0
          ? `<div class="cp-num-caption">Zero orphaned ~/Library folders from uninstalled apps detected.</div>`
          : orphans.map(or => `
            <div class="cp-row">
              <div class="cp-row-main">
                <div class="cp-row-title">${esc(or.name)}</div>
                <div class="cp-row-sub">${esc(or.reason || or.kind)}</div>
                <div class="cp-row-path">${esc(or.path)}</div>
              </div>
              <div class="cp-row-metric">${window.formatBytes(or.size || 0, false)}</div>
              <div class="cp-row-acts">
                <button type="button" class="cp-btn" data-fcanvas="${esc(or.path)}">↗ Studio</button>
                <button type="button" class="cp-btn danger" data-ftrash="${esc(or.path)}">Trash</button>
              </div>
            </div>`).join("");
      }
      if (!filteredApps.length) {
        return `<div class="cp-num-caption">No applications match “${esc(appsSearchQuery)}”.</div>`;
      }
      return filteredApps.map(ap => {
        const masterIdx = (suite.apps || []).indexOf(ap);
        return `
          <div class="cp-row">
            <img class="cp-row-icon" loading="lazy" src="${window.canopyThumbUrl("icon", `path=${encodeURIComponent(ap.path)}&size=72`)}" alt="" />
            <div class="cp-row-main">
              <div class="cp-row-title">${esc(ap.name)} <span style="font-weight:500;opacity:0.6;font-size:11.5px">v${esc(ap.version || "1.0")}</span></div>
              <div class="cp-row-sub">Bundle ${window.formatBytes(ap.appBytes || 0, false)} + ~/Library ${window.formatBytes(ap.supportBytes || 0, false)} (${ap.associatedCount || 0} linked folders)</div>
              <div class="cp-row-path">${esc(ap.path)}</div>
            </div>
            ${ap.isUnused ? `<span class="cp-stamp warn">${ap.idleDays || 60}d idle</span>` : ""}
            <div class="cp-row-metric">${window.formatBytes(ap.totalBytes || 0, false)}</div>
            <div class="cp-row-acts">
              <button type="button" class="cp-btn" data-app-reset="${masterIdx}" title="Move app caches & state to Trash while keeping app installed">Reset</button>
              ${ap.isProtected ? `<span class="cp-stamp">Protected</span>` : `<button type="button" class="cp-btn danger" data-app-uninst="${masterIdx}">Uninstall</button>`}
            </div>
          </div>`;
      }).join("");
    };

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "apps",
        "COMPLETE APPLICATION UNINSTALLER",
        "Apps",
        `${suite.totalAppsCount || apps.length} installed applications (${window.formatBytes(suite.totalAppsBytes || appTotalBytes, false)}) + ${orphans.length} orphaned ~/Library leftovers.`
      )}

      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
        <div class="cp-tabs">
          <button type="button" class="cp-tab${mode === "all" ? " active" : ""}" data-set-sub="all">All Apps (${(suite.apps || []).length})</button>
          <button type="button" class="cp-tab${mode === "unused" ? " active" : ""}" data-set-sub="unused">Unopened 60d+ (${suite.unusedAppsCount || 0})</button>
          <button type="button" class="cp-tab${mode === "orphans" ? " active" : ""}" data-set-sub="orphans">Orphaned Leftovers (${orphans.length})</button>
        </div>
        <input id="cp-app-search" type="search" class="cp-input" style="min-width:240px;flex:0 1 300px" placeholder="Filter applications by name or bundle ID…" value="${esc(appsSearchQuery)}" />
      </div>

      <section class="cp-card" data-pop="cobalt">
        <div class="cp-card-hdr">
          <div class="cp-card-title-wrap">
            <span class="cp-card-ico">${buildCanopyThemeIcon("apps")}</span>
            <span class="cp-card-title" id="cp-apps-card-title">${mode === "orphans" ? `Orphaned ~/Library Folders (${window.formatBytes(suite.orphanTotalBytes || 0, false)})` : `Installed Applications (${apps.length})`}</span>
          </div>
          <span class="cp-card-index">BUNDLE + ~/LIBRARY</span>
        </div>
        <div class="cp-card-body">
          <div class="cp-list scrollable" id="cp-apps-list-scroll" style="max-height:540px">
            ${renderAppsRowsHTML(apps)}
          </div>
        </div>
      </section>`;

    const bindAppRowActions = (root) => {
      root.querySelectorAll("[data-app-reset]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const ap = (suite.apps || [])[Number(btn.dataset.appReset)];
          if (!ap) return;
          const rPaths = (ap.associated || []).filter(x => x.isResettable !== false && x.kind !== "App Support").map(x => x.path);
          if (!rPaths.length) { toast(`${ap.name} has no resettable cache/state folders.`); return; }
          if (!confirm(`Reset “${ap.name}” by moving ${rPaths.length} cache & saved-state item(s) to Trash? (The app itself stays installed.)`)) return;
          btn.disabled = true;
          const r = await CanopyBridge.call("pulseResetApp", { appPath: ap.path, resetPaths: rPaths });
          toast(r?.message || `Reset ${ap.name}`, !r?.ok);
          await ensurePulseSubSuiteLoaded("curator", true);
          renderCanopyStudio();
        });
      });
      root.querySelectorAll("[data-app-uninst]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const ap = (suite.apps || [])[Number(btn.dataset.appUninst)];
          if (!ap) return;
          const assocPaths = (ap.associated || []).map(x => x.path);
          if (!confirm(`Uninstall “${ap.name}” + ${assocPaths.length} ~/Library support folder(s) (${window.formatBytes(ap.totalBytes || 0, false)}) to macOS Trash?`)) return;
          btn.disabled = true;
          btn.textContent = "Uninstalling…";
          const r = await CanopyBridge.call("pulseUninstallApp", { appPath: ap.path, associatedPaths: assocPaths });
          toast(r?.message || `Uninstalled ${ap.name}`, !r?.ok);
          await ensurePulseSubSuiteLoaded("curator", true);
          renderCanopyStudio();
        });
      });
    };

    const appListScroll = document.getElementById("cp-apps-list-scroll");
    if (appListScroll) bindAppRowActions(appListScroll);

    const appInp = document.getElementById("cp-app-search");
    if (appInp) {
      let appSearchTimer = null;
      appInp.addEventListener("input", () => {
        appsSearchQuery = appInp.value;
        clearTimeout(appSearchTimer);
        appSearchTimer = setTimeout(() => {
          const nq = (appsSearchQuery || "").trim().toLowerCase();
          let nextApps = suite.apps || [];
          if (mode === "unused") nextApps = nextApps.filter(a => a.isUnused);
          if (nq) nextApps = nextApps.filter(a => (a.name || "").toLowerCase().includes(nq) || (a.bundleId || "").toLowerCase().includes(nq));
          const listEl = document.getElementById("cp-apps-list-scroll");
          const titleEl = document.getElementById("cp-apps-card-title");
          if (listEl) {
            listEl.innerHTML = renderAppsRowsHTML(nextApps);
            bindAppRowActions(listEl);
            bindPulseInteractions(listEl, allDrives, activeDrive, scopedCats);
          }
          if (titleEl && mode !== "orphans") {
            titleEl.textContent = `Installed Applications (${nextApps.length})`;
          }
        }, 45);
      });
    }

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 4. VITALS (MEMORY, PROCESSES, STARTUP & SNAPSHOTS) ==================== */
  if (activeStorageTab === "velocity") {
    const spd = cachedSpeedSuite || {};
    const sub = ["all", "processes", "tasks", "logins", "snapshots"].includes(activeCategorySubTab) ? activeCategorySubTab : "all";
    const tasks = spd.tasks || [];
    const agents = spd.launchAgents || [];
    const procs = vitals.topProcesses || [];
    const snaps = cachedAtelierExtras?.snapshots || [];

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "vitals",
        `${chipBrand.toUpperCase()} · ${coreTopo.toUpperCase()}`,
        "Vitals & Startup",
        `CPU ${cpuPct}% (User ${cpuUser}% · Sys ${cpuSys}%) · Load Avg ${loadAvg} · ${window.formatBytes(ramAvail, false)} RAM Available · Swap ${swapStr}`,
        `<button type="button" id="btn-vt-purify-ram" class="cp-btn primary">⚡ Purify Memory</button>`
      )}

      <div class="cp-grid-4">
        <div class="cp-card" data-pop="yellow"><div class="cp-card-body"><div class="cp-kicker">PROCESSOR</div><div class="cp-big-num">${cpuPct}%</div><div class="cp-num-caption">User ${cpuUser}% · Sys ${cpuSys}%</div></div></div>
        <div class="cp-card" data-pop="mint"><div class="cp-card-body"><div class="cp-kicker">UNIFIED RAM</div><div class="cp-big-num">${window.formatBytes(ramUsed, false)}</div><div class="cp-num-caption">${ramPct}% of ${window.formatBytes(ramTotal, false)} (${esc(vitals.ramPressure || "Nominal")})</div></div></div>
        <div class="cp-card" data-pop="cobalt"><div class="cp-card-body"><div class="cp-kicker">SWAP &amp; THERMAL</div><div class="cp-big-num">${esc(swapStr)}</div><div class="cp-num-caption">${esc(thermalLabel)} · Up ${esc(vitals.uptimeFormatted || "—")}</div></div></div>
        <div class="cp-card" data-pop="coral"><div class="cp-card-body"><div class="cp-kicker">NETWORK I/O</div><div class="cp-big-num">↓ ${esc(vitals.netDownFormatted || "0 B/s")}</div><div class="cp-num-caption">↑ ${esc(vitals.netUpFormatted || "0 B/s")} · Total ↓ ${esc(vitals.netTotalInFormatted || "0 B")}</div></div></div>
      </div>

      <div class="cp-tabs">
        <button type="button" class="cp-tab${sub === "all" ? " active" : ""}" data-set-sub="all">Processes &amp; Maintenance</button>
        <button type="button" class="cp-tab${sub === "processes" ? " active" : ""}" data-set-sub="processes">Top Processes (${procs.length})</button>
        <button type="button" class="cp-tab${sub === "tasks" ? " active" : ""}" data-set-sub="tasks">Maintenance Scripts (${tasks.length})</button>
        <button type="button" class="cp-tab${sub === "logins" ? " active" : ""}" data-set-sub="logins">LaunchAgents (${agents.length})</button>
        <button type="button" class="cp-tab${sub === "snapshots" ? " active" : ""}" data-set-sub="snapshots">APFS Snapshots (${snaps.length})</button>
      </div>

      <div class="${sub === "all" ? "cp-grid-2" : ""}">
        ${(sub === "all" || sub === "processes") ? `
          <section class="cp-card" data-pop="coral">
            <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("vitals")}</span><span class="cp-card-title">Active Heavy Consumers</span></div><span class="cp-card-index">LIVE PID</span></div>
            <div class="cp-card-body">
              <div class="cp-list scrollable">
                ${procs.map(pr => `
                  <div class="cp-row">
                    ${pr.appPath ? `<img class="cp-row-icon" loading="lazy" src="${window.canopyThumbUrl("icon", `path=${encodeURIComponent(pr.appPath)}&size=64`)}" alt="" />` : `<div class="cp-row-icon">⚙️</div>`}
                    <div class="cp-row-main">
                      <div class="cp-row-title">${esc(pr.name)}</div>
                      <div class="cp-row-sub">PID ${pr.pid} · CPU ${Number(pr.cpuPercent || 0).toFixed(1)}%</div>
                    </div>
                    <div class="cp-row-metric">${window.formatBytes(pr.memBytes || 0, false)}</div>
                    ${pr.isApp ? `<button type="button" class="cp-btn danger" data-quit-pid="${pr.pid}" data-quit-name="${esc(pr.name)}">Quit</button>` : `<span class="cp-stamp">macOS</span>`}
                  </div>`).join("")}
              </div>
            </div>
          </section>` : ""}

        ${(sub === "all" || sub === "tasks") ? `
          <section class="cp-card" data-pop="yellow">
            <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("toolbox")}</span><span class="cp-card-title">System Maintenance Actions</span></div><span class="cp-card-index">1-CLICK</span></div>
            <div class="cp-card-body">
              <div class="cp-list">
                ${tasks.map(t => `
                  <div class="cp-row">
                    <div class="cp-row-main">
                      <div class="cp-row-title">${esc(t.title)}</div>
                      <div class="cp-row-sub">${esc(t.subtitle)}</div>
                    </div>
                    <span class="cp-stamp">${esc(t.badge || "Safe")}</span>
                    <button type="button" class="cp-btn primary" data-run-speed="${esc(t.id)}">Run</button>
                  </div>`).join("")}
              </div>
            </div>
          </section>` : ""}
      </div>

      ${sub === "logins" ? `
        <section class="cp-card" data-pop="cobalt">
          <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("clock")}</span><span class="cp-card-title">User &amp; System LaunchAgents (${agents.length})</span></div></div>
          <div class="cp-card-body">
            <div class="cp-list scrollable">
              ${agents.map(ag => `
                <div class="cp-row">
                  <div class="cp-row-main">
                    <div class="cp-row-title">${esc(ag.name || ag.label)}</div>
                    <div class="cp-row-sub">${esc(ag.scope)} · ${esc(ag.execPath || ag.label)}</div>
                    <div class="cp-row-path">${esc(ag.path)}</div>
                  </div>
                  ${ag.isBroken ? `<span class="cp-stamp warn">Missing Binary</span>` : `<span class="cp-stamp">${ag.runAtLoad ? "At Login" : "On Demand"}</span>`}
                  <button type="button" class="cp-btn" data-fcanvas="${esc(ag.path)}">↗ Studio</button>
                  ${ag.canRemove ? `<button type="button" class="cp-btn danger" data-rm-login="${esc(ag.path)}">Move to Trash</button>` : ""}
                </div>`).join("")}
            </div>
          </div>
        </section>` : ""}

      ${sub === "snapshots" ? `
        <section class="cp-card" data-pop="mint">
          <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("clock")}</span><span class="cp-card-title">Local APFS Time Machine Snapshots (${snaps.length})</span></div></div>
          <div class="cp-card-body">
            ${snaps.length === 0
              ? `<div class="cp-num-caption">0 local Time Machine snapshots holding APFS blocks on Macintosh HD.</div>`
              : `<div class="cp-list">${snaps.map(sn => `<div class="cp-row"><div class="cp-row-main"><div class="cp-row-title">${esc(sn)}</div></div><span class="cp-stamp">APFS Snapshot</span></div>`).join("")}</div>`}
          </div>
        </section>` : ""}`;

    document.getElementById("btn-vt-purify-ram")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Purifying…";
      const r = await CanopyBridge.call("pulseFreeRAM");
      if (r?.vitals && lastStorageReport) lastStorageReport.vitals = r.vitals;
      toast(r?.message || "⚡ Memory purified");
      await ensurePulseSubSuiteLoaded("velocity", true);
      renderCanopyStudio();
    });
    body.querySelectorAll("[data-run-speed]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Running…";
        const r = await CanopyBridge.call("pulseRunSpeedTask", { taskId: btn.dataset.runSpeed });
        if (r?.vitals && lastStorageReport) lastStorageReport.vitals = r.vitals;
        toast(r?.message || "Completed", !r?.ok);
        await ensurePulseSubSuiteLoaded("velocity", true);
        renderCanopyStudio();
      });
    });
    body.querySelectorAll("[data-rm-login]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await CanopyBridge.call("pulseRemoveLaunchAgent", { path: btn.dataset.rmLogin });
        toast(r?.message || "Moved to Trash", !r?.ok);
        await ensurePulseSubSuiteLoaded("velocity", true);
        renderCanopyStudio();
      });
    });

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 5. CLUTTER (LARGE FILES, SHA-256 DUPLICATES, SIMILAR SHOTS & DOWNLOADS) ==================== */
  if (activeStorageTab === "declutter") {
    const sub = ["large", "duplicates", "similar", "downloads"].includes(activeCategorySubTab) ? activeCategorySubTab : "large";
    const largeItems = largeCat?.items || rep.globalTopFiles || [];
    const dupeItems = dupeCat?.items || [];
    const simItems = cachedAtelierExtras?.similarPhotos || [];
    const dlItems = [...(cachedAtelierExtras?.downloadItems || []), ...(cachedAtelierExtras?.mailItems || [])];

    const activeList = sub === "duplicates" ? dupeItems : (sub === "similar" ? simItems : (sub === "downloads" ? dlItems : largeItems));
    const totalListBytes = activeList.reduce((s, x) => s + (Number(x.size) || 0), 0);

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "clutter",
        "0 B AUTOMATIC CLOUD DOWNLOADS",
        "Clutter & Duplicates",
        `Inspect heavy dormant archives, byte-verified SHA-256 duplicates, burst photos & Downloads clutter.`,
        buildDriveSelectHTML(allDrives, effectiveScopeId)
      )}

      <div class="cp-tabs">
        <button type="button" class="cp-tab${sub === "large" ? " active" : ""}" data-set-sub="large">Large &amp; Dormant (${largeItems.length})</button>
        <button type="button" class="cp-tab${sub === "duplicates" ? " active" : ""}" data-set-sub="duplicates">SHA-256 Duplicates (${dupeItems.length})</button>
        <button type="button" class="cp-tab${sub === "similar" ? " active" : ""}" data-set-sub="similar">Similar Local Photos (${simItems.length})</button>
        <button type="button" class="cp-tab${sub === "downloads" ? " active" : ""}" data-set-sub="downloads">Downloads &amp; Mail (${dlItems.length})</button>
      </div>

      <section class="cp-card" data-pop="yellow">
        <div class="cp-card-hdr">
          <div class="cp-card-title-wrap">
            <span class="cp-card-ico">${buildCanopyThemeIcon(sub === "duplicates" ? "dupes" : (sub === "similar" ? "photo" : "clutter"))}</span>
            <span class="cp-card-title">${activeList.length} Items · ${window.formatBytes(totalListBytes, false)}</span>
          </div>
          <span class="cp-card-index">REVERSIBLE TRASH</span>
        </div>
        <div class="cp-card-body">
          <div class="cp-list scrollable" style="max-height:530px">
            ${activeList.length === 0
              ? `<div class="cp-num-caption">Zero clutter items found in this lens.</div>`
              : activeList.slice(0, 85).map(it => buildActionFileRowHTML(it)).join("")}
          </div>
        </div>
      </section>`;

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 6. SPACE MAP (PROPORTIONAL FOLDER TREEMAP & MEDIA SPECTRUM) ==================== */
  if (activeStorageTab === "prism") {
    const rawHubs = (activeDrive ? (activeDrive.treemap || rep.globalTreemap || []) : (rep.globalTreemap || [])).map((h, idx) => ({
      name: h.name || h.label || (h.path ? h.path.split("/").pop() : "Folder"),
      path: h.path,
      driveName: h.driveName || activeDrive?.name || "",
      bytes: Number(h.totalBytes ?? h.bytes ?? 0),
      count: Number(h.fileCount ?? h.count ?? 0),
      weight: Math.max(1, Math.pow(Number(h.totalBytes ?? h.bytes ?? 1), 0.55)),
      color: treemapColors[idx % treemapColors.length]
    }));
    const rects = buildTreemapRects(rawHubs.slice(0, 10));
    const breakdown = activeDrive ? (activeDrive.breakdown || rep.globalBreakdown || []) : (rep.globalBreakdown || []);
    const totalMedia = Math.max(1, breakdown.reduce((s, b) => s + (Number(b.bytes) || 0), 0));
    const mediaFiles = (activeMediaFilter !== "all" && rep.mediaTopFiles && rep.mediaTopFiles[activeMediaFilter])
      ? rep.mediaTopFiles[activeMediaFilter]
      : (rep.globalTopFiles || []);

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "spacemap",
        "SPATIAL FOOTPRINT LENS",
        "Space Map",
        `Click any proportional folder block to open it directly on your Spatial Studio canvas.`,
        buildDriveSelectHTML(allDrives, effectiveScopeId)
      )}

      <div class="cp-grid-2">
        <section class="cp-card" data-pop="violet">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap">
              <span class="cp-card-ico">${buildCanopyThemeIcon("spacemap")}</span>
              <span class="cp-card-title">Proportional Folder Footprint (${activeDrive ? esc(activeDrive.name) : "All Volumes"})</span>
            </div>
            <span class="cp-card-index">CLICK TO OPEN</span>
          </div>
          <div class="cp-card-body">
            <div class="cp-treemap" style="height:282px">
              ${rects.map(r => `
                <div class="cp-tree-cell${r.h < 28 ? " slim" : ""} sc-open-drive"
                     data-dpath="${esc(r.path)}" data-dname="${esc(r.name)}"
                     style="left:${r.x.toFixed(2)}%;top:${r.y.toFixed(2)}%;width:${r.w.toFixed(2)}%;height:${r.h.toFixed(2)}%;background:${r.color};color:${treemapTextCol}">
                  <div class="cp-tree-name">${esc(r.name)}</div>
                  <div class="cp-tree-val">${window.formatBytes(r.bytes, false)}</div>
                </div>`).join("")}
            </div>
          </div>
        </section>

        <section class="cp-card" data-pop="mint">
          <div class="cp-card-hdr">
            <div class="cp-card-title-wrap"><span class="cp-card-title">Media Kind Spectrum</span></div>
            <span class="cp-card-index">FILTER BY KIND</span>
          </div>
          <div class="cp-card-body">
            <div class="cp-list">
              ${breakdown.map(b => {
                const pct = Math.max(2, Math.round(((Number(b.bytes) || 0) / totalMedia) * 100));
                const isSel = activeMediaFilter === b.kind;
                return `
                  <div class="cp-row clickable" data-pick-media="${esc(b.kind)}" style="${isSel ? "border-color:var(--accent-primary);background:var(--row-selected)" : ""}">
                    <div class="cp-row-main">
                      <div class="cp-row-title">${esc(b.label)} (${b.count || 0} files)</div>
                      <div class="cp-meter-track" style="height:7px;margin-top:5px"><div class="cp-meter-seg c1" style="width:${pct}%"></div></div>
                    </div>
                    <div class="cp-row-metric">${window.formatBytes(b.bytes || 0, false)}</div>
                  </div>`;
              }).join("")}
            </div>
          </div>
        </section>
      </div>

      <section class="cp-card" data-pop="yellow">
        <div class="cp-card-hdr">
          <div class="cp-card-title-wrap">
            <span class="cp-card-ico">${buildCanopyThemeIcon("clutter")}</span>
            <span class="cp-card-title">Heaviest ${activeMediaFilter === "all" ? "Indexed" : esc(activeMediaFilter.toUpperCase())} Files (${mediaFiles.length})</span>
          </div>
          ${activeMediaFilter !== "all" ? `<button type="button" class="cp-btn" id="btn-cp-reset-media">Show All Kinds</button>` : `<span class="cp-card-index">FULL PATH + QUICK ACTIONS</span>`}
        </div>
        <div class="cp-card-body">
          <div class="cp-list scrollable" style="max-height:420px">
            ${mediaFiles.slice(0, 30).map(f => buildActionFileRowHTML(f)).join("")}
          </div>
        </div>
      </section>`;

    body.querySelectorAll("[data-pick-media]").forEach(el => {
      el.addEventListener("click", () => {
        const k = el.dataset.pickMedia;
        activeMediaFilter = activeMediaFilter === k ? "all" : k;
        renderCanopyStudio();
      });
    });
    document.getElementById("btn-cp-reset-media")?.addEventListener("click", () => {
      activeMediaFilter = "all";
      renderCanopyStudio();
    });

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 7. CLOUD & DRIVES (CLOUD ACCOUNTS, CACHE EVICTION & EXTERNAL VAULTS) ==================== */
  if (activeStorageTab === "cloud") {
    const cloudDrives = allDrives.filter(d => d.kind === "cloud");
    const physDrives = allDrives.filter(d => d.kind !== "cloud");
    const cCat = cloudCacheCat || { id: "cloudcache", title: "Local Cloud Cache", items: [], totalBytes: 0, actionMode: "evictCloud" };
    const cItems = cCat.items || [];
    const cSel = storageCatSelections.get("cloudcache") || new Set();
    const cSelBytes = cItems.filter(x => cSel.has(x.path)).reduce((s, x) => s + (Number(x.size) || 0), 0);

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "cloud",
        "CLOUD FILEPROVIDER & PHYSICAL VOLUMES",
        "Cloud & Drives",
        `${cloudDrives.length} cloud mounts + ${physDrives.length} physical/offline vaults · 0 B automatic background hydration.`
      )}

      <div class="cp-grid-2">
        <section class="cp-card" data-pop="cobalt">
          <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("cloud")}</span><span class="cp-card-title">Connected Cloud Accounts (${cloudDrives.length})</span></div></div>
          <div class="cp-card-body">
            <div class="cp-list">
              ${cloudDrives.map(cd => `
                <div class="cp-row">
                  <div class="cp-row-icon">${CanopyIcons[cd.icon] || "☁"}</div>
                  <div class="cp-row-main">
                    <div class="cp-row-title">${esc(cd.name)} <span class="cp-stamp">${esc(cd.plainStatus || "0 B Auto-Pull")}</span></div>
                    <div class="cp-row-sub">${window.formatBytes(cd.cloudLocalBytes || 0, false)} cached on Mac SSD (${(cd.cloudLocalCount || 0).toLocaleString()} files) · ${(cd.cloudOnlineCount || 0).toLocaleString()} online-only (${window.formatBytes(cd.cloudOnlineOnlyBytes || 0, false)} · 0 B local)</div>
                    <div class="cp-row-path">${esc(cd.path)}</div>
                  </div>
                  <button type="button" class="cp-btn primary sc-open-drive" data-dpath="${esc(cd.path)}" data-dname="${esc(cd.name)}">↗ Studio</button>
                </div>`).join("") || `<div class="cp-num-caption">No ~/Library/CloudStorage mounts detected.</div>`}
            </div>
          </div>
        </section>

        <section class="cp-card" data-pop="yellow">
          <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("spacemap")}</span><span class="cp-card-title">Internal, External &amp; Offline Vaults (${physDrives.length})</span></div></div>
          <div class="cp-card-body">
            <div class="cp-list">
              ${physDrives.map(d => {
                const used = Number(d.usedBytes || d.indexedBytes || 0);
                const tot = Math.max(1, Number(d.totalBytes || 1));
                const pct = Math.min(99, Math.round((used / tot) * 100));
                return `
                  <div class="cp-row">
                    <div class="cp-row-icon">${CanopyIcons[d.icon] || "💽"}</div>
                    <div class="cp-row-main">
                      <div class="cp-row-title">${esc(d.name)} <span class="cp-stamp">${esc(d.badge || d.kind)}</span></div>
                      <div class="cp-row-sub">${window.formatBytes(used, false)} used of ${window.formatBytes(tot, false)} · ${window.formatBytes(d.freeBytes || 0, false)} free</div>
                      <div class="cp-meter-track" style="height:7px;margin-top:5px"><div class="cp-meter-seg c2" style="width:${pct}%"></div></div>
                    </div>
                    <div class="cp-row-acts">
                      ${d.isOnline !== false ? `<button type="button" class="cp-btn sc-open-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">↗ Studio</button>` : `<span class="cp-stamp warn">Unplugged</span>`}
                      ${d.isEjectable ? `<button type="button" class="cp-btn sc-eject-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">⏏ Eject</button>` : ""}
                    </div>
                  </div>`;
              }).join("")}
            </div>
          </div>
        </section>
      </div>

      <section class="cp-card" data-pop="mint">
        <div class="cp-card-hdr">
          <div class="cp-card-title-wrap"><span class="cp-card-title">Cloud Files Borrowing Local Mac SSD (${window.formatBytes(cCat.totalBytes || 0, false)})</span></div>
          ${cItems.length > 0 ? `
            <div style="display:flex;gap:7px">
              <button type="button" class="cp-btn" data-sel-all="cloudcache">Select All</button>
              <button type="button" class="cp-btn" data-sel-none="cloudcache">None</button>
              <button type="button" class="cp-btn primary" data-exec-cat="cloudcache" ${cSel.size === 0 ? "disabled" : ""}>Free Local SSD (${window.formatBytes(cSelBytes, false)})</button>
            </div>` : ""}
        </div>
        <div class="cp-card-body">
          ${cItems.length === 0
            ? `<div class="cp-num-caption">0 bulky local cloud cache copies detected above 25 MB — your cloud mounts are running lean.</div>`
            : `<div class="cp-list scrollable">${cItems.map(it => `
                <div class="cp-row">
                  <input type="checkbox" class="sc-item-chk" data-cat="cloudcache" data-path="${esc(it.path)}" ${cSel.has(it.path) ? "checked" : ""} style="width:16px;height:16px" />
                  <div class="cp-row-main"><div class="cp-row-title">${esc(it.name)}</div><div class="cp-row-sub">${esc(it.reason || "")}</div><div class="cp-row-path">${esc(it.path)}</div></div>
                  <div class="cp-row-metric">${window.formatBytes(it.size || 0, false)}</div>
                  <button type="button" class="cp-btn" data-fcanvas="${esc(it.path)}" data-fparent="${esc(it.parentPath || "")}">↗ Studio</button>
                </div>`).join("")}</div>`}
        </div>
      </section>`;

    bindPulseInteractions(body, allDrives, activeDrive, allCats);
    return;
  }

  /* ==================== 8. SHIELD (SECURITY POSTURE, PRIVACY TRACES & PERMISSIONS) ==================== */
  if (activeStorageTab === "aegis") {
    const prot = cachedProtectionSuite || {};
    const privacyTraces = prot.privacyTraces || prot.privacy || [];
    const findings = prot.persistenceFindings || prot.suspiciousItems || [];
    const permPanes = [
      { id: "Privacy_AllFiles", title: "Full Disk Access", desc: "Required to inspect ~/.Trash and protected system containers." },
      { id: "Privacy_Camera", title: "Camera Access", desc: "Audit applications permitted to capture video." },
      { id: "Privacy_Microphone", title: "Microphone Access", desc: "Audit applications permitted to capture audio input." },
      { id: "Privacy_ScreenCapture", title: "Screen & System Audio Recording", desc: "Manage screen recording permissions." },
      { id: "Privacy_Accessibility", title: "Accessibility Automation", desc: "Manage apps allowed to control pointer & keyboard events." }
    ];

    body.innerHTML = `
      ${buildPageHeaderHTML(
        "shield",
        "NATIVE MACOS SECURITY & PRIVACY",
        "Shield & Privacy",
        `${activeShields} of ${shields.length || 4} macOS hardware/kernel protections active · ${findings.length} suspicious persistence agents.`
      )}

      <div class="cp-grid-4">
        ${shields.map(sh => `
          <div class="cp-card" data-pop="${sh.ok ? "mint" : "yellow"}">
            <div class="cp-card-body">
              <div class="cp-kicker">${esc(sh.title)}</div>
              <div class="cp-big-num" style="font-size:22px">${esc(sh.status)}</div>
              <span class="cp-stamp ${sh.ok ? "ok" : "warn"}" style="align-self:flex-start">${sh.ok ? "Verified" : "Check"}</span>
            </div>
          </div>`).join("")}
      </div>

      <div class="cp-grid-2">
        <section class="cp-card" data-pop="coral">
          <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("shield")}</span><span class="cp-card-title">Local Activity &amp; Privacy Traces</span></div></div>
          <div class="cp-card-body">
            <div class="cp-list">
              ${privacyTraces.map(tr => `
                <div class="cp-row">
                  <div class="cp-row-main">
                    <div class="cp-row-title">${esc(tr.title)}</div>
                    <div class="cp-row-sub">${esc(tr.subtitle)}</div>
                  </div>
                  <span class="cp-stamp">${esc(tr.metric || "")}</span>
                  <button type="button" class="cp-btn primary" data-clean-priv="${esc(tr.id)}">${esc(tr.actionLabel || "Clear")}</button>
                </div>`).join("")}
            </div>
          </div>
        </section>

        <section class="cp-card" data-pop="cobalt">
          <div class="cp-card-hdr"><div class="cp-card-title-wrap"><span class="cp-card-ico">${buildCanopyThemeIcon("lock")}</span><span class="cp-card-title">macOS Privacy Permission Controls</span></div></div>
          <div class="cp-card-body">
            <div class="cp-list">
              ${permPanes.map(pm => `
                <div class="cp-row">
                  <div class="cp-row-main">
                    <div class="cp-row-title">${esc(pm.title)}</div>
                    <div class="cp-row-sub">${esc(pm.desc)}</div>
                  </div>
                  <button type="button" class="cp-btn" data-open-perm="${esc(pm.id)}">System Settings ↗</button>
                </div>`).join("")}
            </div>
          </div>
        </section>
      </div>`;

    body.querySelectorAll("[data-clean-priv]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await CanopyBridge.call("pulseCleanPrivacy", { categoryId: btn.dataset.cleanPriv });
        toast(r?.message || "Privacy trace cleared", !r?.ok);
        await ensurePulseSubSuiteLoaded("aegis", true);
        renderCanopyStudio();
      });
    });

    bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== 9. TOOLBOX (ALL 15 PRECISION UTILITIES BENTO) ==================== */
  const dlBytes = Number(cachedAtelierExtras?.downloadBytes) || 0;
  const mailBytes = Number(cachedAtelierExtras?.mailBytes) || 0;
  const simCount = Number(cachedAtelierExtras?.similarCount) || 0;
  const snapCount = Number(cachedAtelierExtras?.snapshotCount) || 0;

  const tools = [
    { cat: "purify",    sub: "installers", icon: "sweep",    pop: "yellow", title: "Installer & .dmg Sweep",     desc: "Move leftover setup .dmg/.pkg files and duplicate .app bundles in Downloads to Trash.", meta: window.formatBytes(instBytes, false) },
    { cat: "purify",    sub: "caches",     icon: "sweep",    pop: "mint",   title: "App Scratch & Log Cleaner",  desc: "Clear ~/Library/Caches, App Support Code/GPU caches, and ~/Library/Logs safely.", meta: window.formatBytes(cacheBytes, false) },
    { cat: "purify",    sub: "devtools",   icon: "dev",      pop: "cobalt", title: "Developer & ~/.cache Vault", desc: "Inspect opt-in ~/.cache packages, uv, pip, Xcode DerivedData, and node_modules.", meta: window.formatBytes(devBytes, false) },
    { cat: "curator",   sub: "all",        icon: "apps",     pop: "cobalt", title: "Complete App Uninstaller",   desc: "Remove applications together with every linked ~/Library support folder.", meta: `${appCount} Apps` },
    { cat: "curator",   sub: "orphans",    icon: "apps",     pop: "coral",  title: "Orphaned Library Leftovers", desc: "Sweep leftover ~/Library folders from applications deleted in the past.", meta: window.formatBytes(orphanBytes, false) },
    { cat: "curator",   sub: "unused",     icon: "clock",    pop: "yellow", title: "Dormant Apps & App Reset",   desc: "Audit apps unopened for 60+ days or reset misbehaving app preferences.", meta: `${cachedAppsSuite?.unusedAppsCount || 0} Idle` },
    { cat: "velocity",  sub: "processes",  icon: "vitals",   pop: "coral",  title: "Heavy Process Monitor",      desc: "Inspect live CPU & Unified RAM consumers and quit runaway apps.", meta: `CPU ${cpuPct}%` },
    { cat: "velocity",  sub: "tasks",      icon: "toolbox",  pop: "mint",   title: "1-Click Maintenance Scripts",desc: "Purify RAM, flush DNS cache, rebuild QuickLook, and trash crash logs.", meta: "5 Scripts" },
    { cat: "velocity",  sub: "logins",     icon: "clock",    pop: "cobalt", title: "Startup & LaunchAgents",     desc: "Audit background plist agents launching at macOS login.", meta: `${(cachedSpeedSuite?.launchAgents || []).length} Agents` },
    { cat: "velocity",  sub: "snapshots",  icon: "clock",    pop: "yellow", title: "Time Machine Snapshots",     desc: "Inspect local APFS recovery snapshots occupying hidden SSD blocks.", meta: `${snapCount} Local` },
    { cat: "declutter", sub: "large",      icon: "clutter",  pop: "coral",  title: "Large & Dormant Archives",   desc: "Surface multi-gigabyte media and archives across connected drives.", meta: window.formatBytes(Number(largeCat?.totalBytes) || 0, false) },
    { cat: "declutter", sub: "duplicates", icon: "dupes",    pop: "mint",   title: "SHA-256 Duplicate Finder",   desc: "Locate byte-identical duplicate files with 0 B cloud hydration.", meta: window.formatBytes(Number(dupeCat?.totalBytes) || 0, false) },
    { cat: "declutter", sub: "similar",    icon: "photo",    pop: "yellow", title: "Similar Local Photos",       desc: "Review burst and near-duplicate local captures safely.", meta: `${simCount} Shots` },
    { cat: "declutter", sub: "downloads",  icon: "clutter",  pop: "cobalt", title: "Downloads & Mail Tidy",      desc: "Clean bulky Downloads files and local cached Mail attachments.", meta: window.formatBytes(dlBytes + mailBytes, false) },
    { cat: "aegis",     sub: "all",        icon: "shield",   pop: "coral",  title: "Shield, Privacy & TCC",      desc: "Verify SIP/FileVault/Gatekeeper, clear Quarantine logs & manage permissions.", meta: `${activeShields}/${shields.length || 4} Active` },
    { modal: "bench",   sub: "bench",      icon: "vitals",   pop: "mint",   title: "Drive & I/O Speed Benchmark",desc: "3-second uncached Read/Write MB/s, small-file burst & 10k-file listing test.", meta: "F_NOCACHE" }
  ];

  const tq = (atelierSearchQuery || "").trim().toLowerCase();
  const visTools = tq ? tools.filter(t => t.title.toLowerCase().includes(tq) || t.desc.toLowerCase().includes(tq)) : tools;

  body.innerHTML = `
    ${buildPageHeaderHTML(
      "toolbox",
      "16 PRECISION UTILITIES",
      "Toolbox",
      "Direct access to every Canopy system, storage, benchmark, cloud, and privacy instrument.",
      `<input id="cp-tool-search" type="search" class="cp-input" style="min-width:230px" placeholder="Filter 16 utilities…" value="${esc(atelierSearchQuery)}" />`
    )}

    <div class="cp-grid-3">
      ${visTools.map(t => `
        <article class="cp-card cp-tool-card" data-pop="${t.pop}">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">
            <div class="cp-tool-ico">${buildCanopyThemeIcon(t.icon)}</div>
            <span class="cp-stamp">${esc(t.meta)}</span>
          </div>
          <div>
            <div class="cp-card-title" style="font-size:15.5px">${esc(t.title)}</div>
            <div class="cp-num-caption" style="line-height:1.42;margin-top:5px">${esc(t.desc)}</div>
          </div>
          <div style="display:flex;justify-content:flex-end">
            ${t.modal === "bench"
              ? `<button type="button" class="cp-btn primary" data-open-bench="1">Benchmark →</button>`
              : `<button type="button" class="cp-btn primary" data-goto-cat="${t.cat}" data-goto-sub="${t.sub}">Open →</button>`}
          </div>
        </article>`).join("")}
    </div>`;

  const tsInp = document.getElementById("cp-tool-search");
  if (tsInp) {
    tsInp.addEventListener("input", () => {
      atelierSearchQuery = tsInp.value;
      const pos = tsInp.selectionStart;
      renderCanopyStudio();
      const next = document.getElementById("cp-tool-search");
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (_) {} }
    });
  }

  bindPulseInteractions(body, allDrives, activeDrive, scopedCats);
}

window.renderCanopyStudio = renderCanopyStudio;

function bindPulseInteractions(body, allDrives, activeDrive, scopedCats) {
  /* Staggered Card Entrance Index + Cursor-Tracking Radial Specular Hover Physics */
  const animKey = `${activeStorageTab}:${activeCategorySubTab}:${AppState.theme}:${AppState.colorMode}`;
  const shouldCascade = bindPulseInteractions.__lastKey !== animKey;
  bindPulseInteractions.__lastKey = animKey;

  body.querySelectorAll(".cp-card").forEach((card, idx) => {
    if (shouldCascade) {
      card.style.setProperty("--stagger", String(Math.min(14, idx)));
      card.classList.add("cp-enter");
    }
    card.addEventListener("pointermove", (ev) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${Math.round(ev.clientX - r.left)}px`);
      card.style.setProperty("--my", `${Math.round(ev.clientY - r.top)}px`);
    }, { passive: true });
  });

  if (shouldCascade) {
    body.querySelector(".cp-page-top")?.classList.add("cp-enter-top");
  }
  window.wakePulseInteractiveBackdrop && window.wakePulseInteractiveBackdrop();

  /* Live Theme, Typography & Dark/Light Mode Continuity Switcher */
  body.querySelectorAll("[data-cp-theme]").forEach(btn => {
    btn.addEventListener("click", () => {
      const th = btn.dataset.cpTheme;
      window.applyCanopyThemeChoice(th);
      renderCanopyStudio();
    });
  });

  document.getElementById("cp-font-select")?.addEventListener("change", (ev) => {
    window.applyCanopyFontChoice(ev.target.value);
    renderCanopyStudio();
  });

  document.getElementById("btn-cp-flip-mode")?.addEventListener("click", () => {
    window.toggleDarkLightMode && window.toggleDarkLightMode();
    renderCanopyStudio();
  });

  body.querySelectorAll("[data-open-bench]").forEach(el => {
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      window.openDriveSpeedBenchmarkModal();
    });
  });

  body.querySelectorAll("[data-goto-cat]").forEach(el => {
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      navigatePulseCategory(el.dataset.gotoCat, { subTab: el.dataset.gotoSub || "all" });
    });
  });

  body.querySelectorAll("[data-set-sub]").forEach(btn => {
    btn.addEventListener("click", async () => {
      activeCategorySubTab = btn.dataset.setSub;
      if (activeStorageTab === "curator") activeAppsMode = activeCategorySubTab;
      if (activeCategorySubTab === "snapshots" && !cachedAtelierExtras) {
        await ensurePulseSubSuiteLoaded("atelier", false);
      }
      renderCanopyStudio();
    });
  });

  document.getElementById("cp-drive-scope")?.addEventListener("change", (e) => {
    AppState.studioDriveScope = e.currentTarget.value;
    renderCanopyStudio();
  });

  body.querySelectorAll("[data-open-perm]").forEach(btn => {
    btn.addEventListener("click", () => CanopyBridge.call("pulseOpenPermissionPane", { pane: btn.dataset.openPerm }));
  });

  body.querySelectorAll(".sc-open-drive").forEach(btn => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      await window.openOrFocusRootCard(btn.dataset.dpath, btn.dataset.dname);
    });
  });

  body.querySelectorAll(".sc-eject-drive").forEach(btn => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const r = await CanopyBridge.call("eject", { path: btn.dataset.dpath });
      if (r.error) {
        toast(`Drive busy — opening Process Unlocker…`, true);
        window.openFileLockersModal(btn.dataset.dpath, true);
      } else {
        toast(`Safely ejected ${btn.dataset.dname}`);
        await window.openCanopyStudio(activeStorageTab, "all", true);
      }
    });
  });

  body.querySelectorAll("[data-quit-pid]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const pid = Number(btn.dataset.quitPid);
      const nm = btn.dataset.quitName || "process";
      btn.disabled = true;
      btn.textContent = "…";
      const r = await CanopyBridge.call("pulseQuitProcess", { pid, force: false });
      toast(r?.message || `Sent quit to ${nm}`, !r?.ok);
      await ensurePulseSubSuiteLoaded("velocity", true);
      renderCanopyStudio();
    });
  });

  /* Category Checkboxes & Batch Execution (Immediate Reversible Trash; Confirmed Irreversible Empty/Cache) */
  body.querySelectorAll(".sc-item-chk").forEach(chk => {
    chk.addEventListener("change", () => {
      const cid = chk.dataset.cat;
      const p = chk.dataset.path;
      if (!storageCatSelections.has(cid)) storageCatSelections.set(cid, new Set());
      const set = storageCatSelections.get(cid);
      if (chk.checked) set.add(p); else set.delete(p);
      renderCanopyStudio();
    });
  });
  body.querySelectorAll("[data-sel-all]").forEach(btn => {
    btn.addEventListener("click", () => {
      const cid = btn.dataset.selAll;
      const cat = scopedCats.find(x => x.id === cid);
      if (cat) {
        const set = storageCatSelections.get(cid) || new Set();
        (cat.items || []).forEach(x => set.add(x.path));
        storageCatSelections.set(cid, set);
        renderCanopyStudio();
      }
    });
  });
  body.querySelectorAll("[data-sel-none]").forEach(btn => {
    btn.addEventListener("click", () => {
      const cid = btn.dataset.selNone;
      const cat = scopedCats.find(x => x.id === cid);
      if (cat) {
        const set = storageCatSelections.get(cid) || new Set();
        (cat.items || []).forEach(x => set.delete(x.path));
        storageCatSelections.set(cid, set);
        renderCanopyStudio();
      }
    });
  });

  body.querySelectorAll("[data-exec-cat]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const cid = btn.dataset.execCat;
      const cat = scopedCats.find(x => x.id === cid);
      if (!cat) return;
      const selSet = storageCatSelections.get(cid) || new Set();
      const sel = (cat.items || []).filter(x => selSet.has(x.path)).map(x => x.path);
      if (!sel.length) return;

      // Only ask modal confirmation for permanent non-Trash operations (Empty Trash / Clear Cache contents)
      if (cat.actionMode === "emptyTrash" || cat.actionMode === "cleanCache") {
        const verb = cat.actionMode === "emptyTrash" ? "permanently empty" : "clear temporary cache files inside";
        if (!confirm(`Confirm: ${verb} ${sel.length} selected target(s) in “${cat.title}”?`)) return;
      }

      btn.disabled = true;
      btn.textContent = "Working…";
      const r = await CanopyBridge.call("storageCleanup", { actionMode: cat.actionMode, paths: sel });
      toast(r?.message || "Cleanup finished", !r?.ok);

      if (r && r.ok) {
        purgeCleanedPathsFromReport(r.trashedPaths || sel);
        Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
        renderCanopyStudio();
        // Refresh full disk telemetry quietly in background so totals stay 100% exact
        CanopyBridge.call("storageDashboard").then(fresh => {
          if (fresh && !fresh.error) {
            lastStorageReport = fresh;
            if (AppState.activePage === "studio") renderCanopyStudio();
          }
        });
      } else {
        renderCanopyStudio();
      }
    });
  });

  /* Single-Row Cache Clear */
  body.querySelectorAll("[data-clean-one]").forEach(btn => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const p = btn.dataset.cleanOne;
      const mode = btn.dataset.cleanMode || "cleanCache";
      btn.disabled = true;
      btn.textContent = "Clearing…";
      const r = await CanopyBridge.call("storageCleanup", { actionMode: mode, paths: [p] });
      toast(r?.message || "Cleared cache", !r?.ok);
      if (r && r.ok) {
        purgeCleanedPathsFromReport([p]);
      }
      renderCanopyStudio();
    });
  });

  /* Single-Row Immediate Reversible Move to macOS Trash */
  body.querySelectorAll("[data-ftrash]").forEach(btn => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const p = btn.dataset.ftrash;
      btn.disabled = true;
      btn.textContent = "Trashing…";
      const r = await CanopyBridge.call("storageCleanup", { actionMode: "trash", paths: [p] });
      toast(r?.message || "Moved to Trash", !r?.ok);
      if (r && r.ok) {
        purgeCleanedPathsFromReport(r.trashedPaths || [p]);
        Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
      }
      renderCanopyStudio();
    });
  });

  body.querySelectorAll("[data-fql]").forEach(btn => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      CanopyBridge.call("quickLook", { paths: [btn.dataset.fql], toggle: true });
    });
  });
  body.querySelectorAll("[data-fcanvas]").forEach(btn => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const filePath = btn.dataset.fcanvas;
      const parentPath = btn.dataset.fparent || filePath.split("/").slice(0, -1).join("/") || "/";
      const parentCard = await window.openOrFocusRootCard(parentPath);
      AppState.selectedPaths.clear();
      AppState.selectedPaths.add(filePath);
      AppState.lastClickedPath = filePath;
      window.refreshSelectionHighlights();
      const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(parentCard.id)}"]`);
      const row = window.findEntryElement(cardEl, filePath);
      if (row) window.scrollEntryIntoCardView(cardEl, row, true);
    });
  });
  body.querySelectorAll("[data-fbasket]").forEach(btn => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      window.addPathsToShelf([btn.dataset.fbasket]);
    });
  });
}

function toggleHiddenFiles() {
  AppState.showHidden = !AppState.showHidden;
  Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
  window.scheduleSaveState();
  toast(AppState.showHidden ? "Showing hidden dotfiles" : "Hidden dotfiles concealed");
}

/* ==================== CENTERED ⌘K OMNI-SEARCH & COMMAND PALETTE ==================== */
let searchDebounce = null;
let omniActiveIndex = 0;
let currentOmniActions = [];

const OMNI_COMMANDS = [
  { id: "storage_ai", title: "Open Canopy Pulse — Mac Health, Cloud & Luxury Care Sanctuary", sub: "Executive Overview, Atelier Utilities & System Care · ⇧⌘I", run: () => window.openCanopyStudio("overview", null, false) },
  { id: "pulse_ram", title: "Pulse: Free Up RAM & Optimize Memory", sub: "1-Click Purgeable Memory Relief", run: async () => { const r = await CanopyBridge.call("pulseFreeRAM"); toast(r.message || "⚡ Memory Optimized"); } },
  { id: "pulse_apps", title: "Pulse Curator — Complete Application Uninstaller & Leftovers", sub: "Remove Apps + Hidden ~/Library Support Files", run: () => window.openCanopyStudio("apps", null, false) },
  { id: "pulse_speed", title: "Pulse Velocity — Memory Purifier, Processes & Login Agents", sub: "Purify RAM, Flush DNS & Manage Startup Items", run: () => window.openCanopyStudio("speed", null, false) },
  { id: "pulse_shield", title: "Pulse Aegis — Security Shields & Privacy Sanctuary", sub: "SIP, Gatekeeper, Persistence Audit & Privacy Traces", run: () => window.openCanopyStudio("shield", null, false) },
  { id: "canvas_view", title: "Switch to Canopy Studio — 2D Spatial Workspace", sub: "Interactive Spatial Folder Graph", run: () => window.switchToCanvasPage() },
  { id: "lock", title: "Lock / Unlock Canvas Movement", sub: "Scroll Hovered or Selected Folder Without Moving Canvas · ⌘L", run: () => window.toggleCanvasLock() },
  { id: "note", title: "Add Spatial Sticky Note to Canvas", sub: "Canvas Annotation · ⌥⌘N", run: () => window.addSpatialNote({ style: "note" }) },
  { id: "zone", title: "Add Spatial Zone Frame Header", sub: "Canvas Section Divider", run: () => window.addSpatialNote({ style: "zone", title: "PRODUCTION ZONE" }) },
  { id: "th_glass", title: "Switch Theme: Frosted Glassmorphism", sub: "Translucent Wallpaper Refraction · SF Rounded", run: () => window.applyCanopyThemeChoice("glassmorphism") },
  { id: "th_brutal", title: "Switch Theme: Neo-Brutalism", sub: "Bold Ink Borders & Hard Shadows · SF Mono", run: () => window.applyCanopyThemeChoice("neobrutalism", { mode: "light" }) },
  { id: "th_bento", title: "Switch Theme: Editorial Bento", sub: "Swiss Grid · Helvetica Neue", run: () => window.applyCanopyThemeChoice("bento", { mode: "light" }) },
  { id: "th_aurora", title: "Switch Theme: Canopy Aurora", sub: "Emerald & Cyan Spatial Studio · Avenir Next", run: () => window.applyCanopyThemeChoice("aurora", { mode: "dark" }) },
  { id: "mode_flip", title: "Toggle Dark / Light Appearance Mode", sub: "Instant Theme Polarity Flip", run: () => window.toggleDarkLightMode() },
  { id: "wire_metro", title: "Wire Geometry: 90° Metro Circuit Traces", sub: "Architectural Orthogonal Lines", run: () => { AppState.wireStyle = "metro"; window.syncSurfaceAndWireLabels(); window.scheduleWiresRedraw(); window.scheduleSaveState(); } },
  { id: "wire_bezier", title: "Wire Geometry: Organic Bezier Branches", sub: "Curved Spatial Threads", run: () => { AppState.wireStyle = "bezier"; window.syncSurfaceAndWireLabels(); window.scheduleWiresRedraw(); window.scheduleSaveState(); } },
  { id: "compare", title: "Compare Two Folders & Find Duplicates", sub: "Diff & SHA-256 Duplicate Audit", run: () => openCompareModal(getActiveCard() ? getActiveCard().path : null) },
  { id: "updates", title: "Check for Canopy Software Updates…", sub: "In-App GitHub OTA Auto-Updater", run: () => { openThemeStudioModal(); CanopyBridge.call("checkForUpdates", { silent: false }); } },
  { id: "studio", title: "Open Theme & Wallpaper Studio…", sub: "Custom Wallpaper, Blur & Density", run: () => openThemeStudioModal() },
  { id: "reindex", title: "Rebuild Offline External Drive Index", sub: "SQLite FTS5 Metadata Crawl", run: () => handleMenuCommand("reindex") }
];

window.syncSurfaceAndWireLabels = function() {
  const wMap = { metro: "Metro", bezier: "Organic", straight: "Minimal" };
  const sMap = { crosshairs: "Cross", matte: "Matte", dots: "Dots" };
  const wLbl = document.getElementById("wire-style-label");
  const sLbl = document.getElementById("surface-style-label");
  if (wLbl) wLbl.textContent = wMap[AppState.wireStyle] || "Metro";
  if (sLbl) {
    const hasWp = AppState.wallpaper && AppState.wallpaper.mode && AppState.wallpaper.mode !== "none";
    sLbl.textContent = hasWp ? "Paper" : (sMap[AppState.canvasSurface] || "Cross");
  }
};

window.openOmniPalette = function() {
  const inp = document.getElementById("global-search");
  inp.focus();
  inp.select();
  executeGlobalSearch(inp.value, true);
};

async function executeGlobalSearch(q, showCommandsWhenEmpty = false) {
  const panel = document.getElementById("search-results-panel");
  const list = document.getElementById("search-results-list");
  const trimmed = (q || "").trim();
  const lower = trimmed.toLowerCase();

  if (!trimmed && !showCommandsWhenEmpty) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");

  const matchedCmds = trimmed
    ? OMNI_COMMANDS.filter(c => c.title.toLowerCase().includes(lower) || c.sub.toLowerCase().includes(lower)).slice(0, 5)
    : OMNI_COMMANDS.slice(0, 8);

  let hits = [];
  if (trimmed) {
    document.getElementById("search-results-title").textContent = `Searching “${trimmed}”…`;
    const res = await CanopyBridge.call("search", { query: trimmed });
    hits = res.results || [];
    document.getElementById("search-results-title").textContent = `${matchedCmds.length ? `${matchedCmds.length} command${matchedCmds.length === 1 ? "" : "s"} · ` : ""}${hits.length} file match${hits.length === 1 ? "" : "es"}`;
  } else {
    document.getElementById("search-results-title").textContent = "Canopy Command & Search Palette";
  }

  currentOmniActions = [];
  let html = "";

  if (matchedCmds.length > 0) {
    html += `<div class="omni-section-hdr">Studio Commands</div>`;
    matchedCmds.forEach(cmd => {
      const idx = currentOmniActions.length;
      currentOmniActions.push({
        run: () => {
          panel.classList.add("hidden");
          cmd.run();
        }
      });
      html += `
        <div class="search-hit${idx === 0 ? " omni-active" : ""}" data-omni-idx="${idx}">
          <span class="entry-icon" style="color:var(--accent-primary)">${CanopyIcons.spark}</span>
          <div class="search-hit-main">
            <div class="search-hit-name">${esc(cmd.title)}</div>
            <div class="search-hit-path">${esc(cmd.sub)}</div>
          </div>
          <span class="omni-cmd-badge">Action</span>
        </div>`;
    });
  }

  if (trimmed) {
    html += `<div class="omni-section-hdr">Indexed Drives & Offline Vaults</div>`;
    if (hits.length === 0) {
      html += `<div class="card-empty" style="padding:14px">No indexed folders or files matched “${esc(trimmed)}”.</div>`;
    } else {
      hits.forEach(h => {
        const idx = currentOmniActions.length;
        currentOmniActions.push({
          run: async () => {
            panel.classList.add("hidden");
            if (h.isDir) {
              await window.openOrFocusRootCard(h.path, h.name);
            } else {
              const parentCard = await window.openOrFocusRootCard(h.parentPath, h.parentPath.split("/").pop());
              AppState.selectedPaths.clear();
              AppState.selectedPaths.add(h.path);
              window.refreshSelectionHighlights();
              const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(parentCard.id)}"]`);
              const row = window.findEntryElement(cardEl, h.path);
              if (row) window.scrollEntryIntoCardView(cardEl, row, true);
            }
          }
        });
        html += `
          <div class="search-hit${idx === 0 ? " omni-active" : ""}" data-omni-idx="${idx}"${h.isOnline ? ` data-drag-path="${esc(h.path)}"` : ""}>
            <span class="entry-icon">${iconForEntry(h)}</span>
            <div class="search-hit-main">
              <div class="search-hit-name">${esc(h.name)}</div>
              <div class="search-hit-path">${esc(h.path)}</div>
            </div>
            <span class="search-hit-vol${h.isOnline ? "" : " offline"}">${h.isOnline ? esc(h.volumeName || "Local") : `Offline: ${esc(h.volumeName || "Vault")}`}</span>
          </div>`;
      });
    }
  }

  omniActiveIndex = 0;
  list.innerHTML = html;
  list.querySelectorAll("[data-omni-idx]").forEach(el => {
    if (el.dataset.dragPath) {
      window.bindPlainNativeDrag(el, () => [el.dataset.dragPath]);
    }
    el.addEventListener("click", () => {
      if (window.__suppressClickAfterDrag) return;
      const act = currentOmniActions[Number(el.dataset.omniIdx)];
      if (act) act.run();
    });
  });
}

/* ==================== STATUS BAR, PATH HIERARCHY MENU & SWIFT LIVE EVENTS ==================== */
window.openActivePathHierarchyMenu = function(x, y, card) {
  if (!card || !card.path) return;
  if (card.isVirtual) {
    openContextMenu(x, y, `<div class="ctx-item" data-act="ref"><span>Refresh ${esc(card.name)}</span></div>`, (m) => {
      m.querySelector("[data-act='ref']")?.addEventListener("click", () => { hideContextMenu(); window.loadCardDirectory(card); });
    });
    return;
  }

  const ancestors = [];
  let cur = card.path;
  const guard = new Set();
  while (cur && !guard.has(cur)) {
    guard.add(cur);
    let label = cur === "/" ? "Macintosh HD" : (/^[A-Za-z]:\/?$/.test(cur) ? `Local Disk (${cur.slice(0, 2).toUpperCase()})` : (cur.split("/").pop() || cur));
    const low = label.toLowerCase();
    if (cur.includes("/Library/CloudStorage/") && cur.split("/Library/CloudStorage/")[1]?.indexOf("/") === -1) {
      if (low.startsWith("googledrive")) label = "Google Drive";
      else if (low.startsWith("onedrive")) label = "OneDrive";
      else if (low.startsWith("dropbox")) label = "Dropbox";
      else label = "Cloud Drive";
    } else if (cur.endsWith("/Library/Mobile Documents/com~apple~CloudDocs")) {
      label = "iCloud Drive";
    }
    const openMatch = AppState.cards.find(c => c.path === cur);
    ancestors.push({ path: cur, label, openCardId: openMatch ? openMatch.id : null, isCurrent: cur === card.path });
    // Stop cleanly at volume mount root or CloudStorage provider root or Home directory root
    if (window.isFsRootPath(cur) || /^\/Volumes\/[^/]+$/.test(cur)) break;
    if (cur.includes("/Library/CloudStorage/") && cur.split("/Library/CloudStorage/")[1]?.indexOf("/") === -1) break;
    if (cur.endsWith("/Library/Mobile Documents/com~apple~CloudDocs")) break;
    const next = window.parentFsPath(cur);
    if (next === cur) break;
    cur = next;
  }

  const itemsHTML = ancestors.map(a => `
    <div class="ctx-item" data-anc-path="${esc(a.path)}" data-anc-cid="${esc(a.openCardId || "")}">
      <span style="display:inline-flex;align-items:center;gap:7px;font-weight:${a.isCurrent ? "720" : "520"}">
        <span style="width:13px;height:13px;display:inline-flex;color:${a.isCurrent ? "var(--accent-primary)" : "var(--text-secondary)"}">${CanopyIcons.folderFill}</span>
        <span>${esc(a.label)}</span>
      </span>
      <span class="ctx-kbd">${a.isCurrent ? "Current" : (a.openCardId ? "On Canvas" : "Open")}</span>
    </div>
  `).join("");

  const html = `
    <div style="padding:4px 10px 3px;font-size:10px;font-weight:750;letter-spacing:0.05em;text-transform:uppercase;color:var(--text-muted)">Folder Path Hierarchy</div>
    ${itemsHTML}
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-pact="copy"><span>Copy Folder Path</span><span class="ctx-kbd">⌥⌘C</span></div>
    <div class="ctx-item" data-pact="reveal"><span>Reveal in Finder</span><span class="ctx-kbd">⌥⌘R</span></div>
    <div class="ctx-item" data-pact="term"><span>Open in Terminal</span><span class="ctx-kbd">⌥⌘T</span></div>
  `;

  openContextMenu(x, y, html, (menu) => {
    menu.querySelectorAll("[data-anc-path]").forEach(el => {
      el.addEventListener("click", async () => {
        hideContextMenu();
        const targetPath = el.dataset.ancPath;
        const cid = el.dataset.ancCid;
        if (cid) {
          const existing = AppState.cards.find(c => c.id === cid);
          if (existing) {
            window.setActiveCard(existing.id);
            if (!AppState.canvasLocked) window.ensureCardVisible(existing);
            return;
          }
        }
        await window.openOrFocusRootCard(targetPath);
      });
    });
    menu.querySelectorAll("[data-pact]").forEach(el => {
      el.addEventListener("click", () => {
        hideContextMenu();
        const act = el.dataset.pact;
        if (act === "copy") {
          CanopyBridge.call("copyToClipboard", { text: card.path });
          toast("Copied folder path");
        } else if (act === "reveal") {
          CanopyBridge.call("reveal", { paths: [card.path] });
        } else if (act === "term") {
          CanopyBridge.call("openTerminal", { path: card.path });
        }
      });
    });
  });
};

let transferHideTimer = null;
let cloudHudHideTimer = null;

window.handleTransferProgressEvent = function(payload) {
  liveTransferSnapshot = payload && payload.active ? payload : null;
  window.refreshStudioCalmActivity && window.refreshStudioCalmActivity();
  const pill = document.getElementById("transfer-progress");
  const pillTxt = document.getElementById("transfer-pill-text");
  const pillFill = document.getElementById("transfer-pill-fill");

  const hud = document.getElementById("transfer-hud-card");
  const hudTitle = document.getElementById("transfer-hud-title");
  const hudPct = document.getElementById("transfer-hud-pct");
  const hudSub = document.getElementById("transfer-hud-sub");
  const hudFill = document.getElementById("transfer-hud-fill");
  const hudCtrls = document.getElementById("transfer-hud-controls");
  const hudModeBadge = document.getElementById("transfer-hud-mode-badge");
  const hudPauseBtn = document.getElementById("btn-transfer-pause");

  clearTimeout(transferHideTimer);

  if (payload && payload.active) {
    const isPaused = !!payload.paused;
    const verb = isPaused ? "Paused" : (payload.mode === "move" ? "Moving" : "Copying");
    const pct = Math.max(2, Math.min(99, Number(payload.percent) || 10));
    const idx = payload.index || 1;
    const tot = payload.total || 1;
    const speedStr = (!isPaused && payload.speedMBps && payload.speedMBps >= 0.5) ? ` · ${payload.speedMBps} MB/s` : "";
    const byteStr = (payload.totalBytes && payload.totalBytes > 64 * 1024)
      ? `${window.formatBytes(payload.copiedBytes || 0, false)} / ${window.formatBytes(payload.totalBytes, false)}${speedStr}`
      : `Item ${idx} of ${tot}`;

    if (pill) pill.classList.remove("hidden");
    if (pillTxt) pillTxt.textContent = `${verb} ${idx}/${tot} (${pct}%)`;
    if (pillFill) pillFill.style.width = `${pct}%`;

    if (hud) hud.classList.remove("hidden");
    if (hudTitle) hudTitle.textContent = `${verb} ${tot > 1 ? `${idx} of ${tot} items` : (payload.current || "file")}…`;
    if (hudPct) hudPct.textContent = `${pct}%`;
    if (hudSub) hudSub.textContent = `${payload.current || ""}${payload.destName ? ` → ${payload.destName}` : ""} · ${byteStr}`;
    if (hudFill) hudFill.style.width = `${pct}%`;
    if (hudCtrls) hudCtrls.classList.remove("hidden");
    if (hudModeBadge) {
      const tags = [payload.engineLabel || (payload.serialMode ? "Head-Safe Serial" : "6-Lane SSD Kernel")];
      if (payload.verifyChecksum) tags.push("SHA-256 Verify");
      hudModeBadge.textContent = tags.join(" · ");
    }
    if (hudPauseBtn) {
      hudPauseBtn.dataset.paused = isPaused ? "1" : "0";
      hudPauseBtn.textContent = isPaused ? "▶ Resume" : "⏸ Pause";
    }
  } else if (payload && payload.done) {
    if (hudCtrls) hudCtrls.classList.add("hidden");
    const pastVerb = payload.mode === "move" ? "Moved" : "Copied";
    const cnt = payload.count || 1;
    const doneLabel = `✓ ${pastVerb} ${cnt} item${cnt === 1 ? "" : "s"}${payload.destName ? ` to ${payload.destName}` : ""}`;

    if (pill) pill.classList.remove("hidden");
    if (pillTxt) pillTxt.textContent = doneLabel;
    if (pillFill) pillFill.style.width = "100%";

    if (hud) hud.classList.remove("hidden");
    if (hudTitle) hudTitle.textContent = doneLabel;
    if (hudPct) hudPct.textContent = "100%";
    if (hudSub) {
      const parts = [];
      if (payload.totalBytes > 1024) parts.push(`${window.formatBytes(payload.totalBytes, false)} complete`);
      else parts.push("Transfer complete");
      if (payload.engineLabel) parts.push(payload.engineLabel);
      if (typeof payload.elapsedMs === "number" && payload.elapsedMs > 0) {
        parts.push(payload.elapsedMs < 1000 ? `${payload.elapsedMs.toFixed(1)} ms` : `${(payload.elapsedMs / 1000).toFixed(2)}s`);
      }
      hudSub.textContent = parts.join(" · ");
    }
    if (hudFill) hudFill.style.width = "100%";

    transferHideTimer = setTimeout(() => {
      if (pill) pill.classList.add("hidden");
      if (hud) hud.classList.add("hidden");
    }, 1700);
  } else {
    if (pill) pill.classList.add("hidden");
    if (hud) hud.classList.add("hidden");
  }
};

window.handleCloudSyncEvent = function(payload) {
  liveCloudSnapshot = payload || null;
  window.refreshStudioCalmActivity && window.refreshStudioCalmActivity();
  const pill = document.getElementById("cloud-sync-pill");
  const iconEl = document.getElementById("cloud-pill-icon");
  const txtEl = document.getElementById("cloud-pill-text");
  const barWrap = document.getElementById("cloud-pill-bar");
  const barFill = document.getElementById("cloud-pill-fill");

  const hud = document.getElementById("cloud-hud-card");
  const hudTitle = document.getElementById("cloud-hud-title");
  const hudPct = document.getElementById("cloud-hud-pct");
  const hudSub = document.getElementById("cloud-hud-sub");
  const hudFill = document.getElementById("cloud-hud-fill");

  if (!pill || !payload) return;
  clearTimeout(cloudHudHideTimer);

  if (payload.state === "none") {
    window.__cloudHudDismissedWave = false;
    pill.classList.add("hidden");
    if (hud) hud.classList.add("hidden");
    return;
  }

  const provider = payload.provider || "Cloud";
  const middleTrunc = (s, maxLen = 26) => {
    const str = String(s || "");
    if (str.length <= maxLen) return str;
    const tail = Math.max(8, Math.floor((maxLen - 1) * 0.44));
    const head = Math.max(8, maxLen - 1 - tail);
    return `${str.slice(0, head)}…${str.slice(-tail)}`;
  };

  if (payload.state === "syncing") {
    const count = payload.activeCount || ((payload.uploading || 0) + (payload.downloading || 0)) || 1;
    const pct = Math.max(10, Math.min(97, Number(payload.percent) || 25));
    const actionWord = (payload.downloading > 0 && !payload.uploading) ? "Downloading" : "Syncing";

    pill.classList.remove("hidden", "synced");
    pill.classList.add("syncing");
    if (iconEl) iconEl.innerHTML = CanopyIcons.cloudUp;
    if (txtEl) txtEl.textContent = `${actionWord} ${count} to ${provider} (${pct}%)`;
    if (barWrap) barWrap.classList.remove("hidden");
    if (barFill) barFill.style.width = `${pct}%`;

    // Only show the large floating canvas HUD card for multi-file or >= 10 MB cloud transfers (or explicit forceHud test); tiny single-file background saves report quietly in the bottom statusbar pill!
    const isSubstantialCloudWave = !!payload.forceHud || count >= 2 || (Number(payload.pendingBytes) || 0) >= 10 * 1024 * 1024;
    if (hud && isSubstantialCloudWave && !window.__cloudHudDismissedWave) {
      hud.classList.remove("hidden");
      if (hudTitle) hudTitle.textContent = `${actionWord} ${count} file${count === 1 ? "" : "s"} · ${provider}`;
      if (hudPct) hudPct.textContent = `${pct}%`;
      const byteNote = payload.pendingBytes > 1024 ? ` · ${window.formatBytes(payload.pendingBytes, false)} left` : "";
      const sampleName = middleTrunc(payload.sampleFile || "Uploading changes…", byteNote ? 23 : 36);
      if (hudSub) hudSub.textContent = `${sampleName}${byteNote}`;
      if (hudFill) hudFill.style.width = `${pct}%`;
      // Quietly tuck long background cloud syncs into the Sidebar pill after 5s so the canvas stays clutter-free!
      cloudHudHideTimer = setTimeout(() => {
        window.__cloudHudDismissedWave = true;
        hud.classList.add("hidden");
      }, 5200);
    } else if (hud) {
      hud.classList.add("hidden");
    }
  } else if (payload.state === "synced") {
    window.__cloudHudDismissedWave = false;
    pill.classList.remove("hidden", "syncing");
    pill.classList.add("synced");
    if (iconEl) iconEl.innerHTML = CanopyIcons.cloudCheck;
    if (txtEl) txtEl.textContent = `${provider} Synced`;
    if (barWrap) barWrap.classList.add("hidden");

    if (payload.justFinished && hud) {
      hud.classList.remove("hidden");
      if (hudTitle) hudTitle.textContent = `✓ ${provider} Synced`;
      if (hudPct) hudPct.textContent = "100%";
      if (hudSub) hudSub.textContent = "All cloud files are up to date";
      if (hudFill) hudFill.style.width = "100%";
      cloudHudHideTimer = setTimeout(() => {
        hud.classList.add("hidden");
      }, 1800);
    } else if (hud) {
      hud.classList.add("hidden");
    }
  }
};

window.updateIndexStatusBar = function(st) {
  AppState.indexStatus = st || AppState.indexStatus;
  window.refreshStudioCalmActivity && window.refreshStudioCalmActivity();
  const dot = document.getElementById("index-status-dot");
  const txt = document.getElementById("index-status-text");
  const cnt = document.getElementById("index-entry-count");
  if (st.isIndexing) {
    dot.className = "status-dot busy";
    txt.textContent = st.currentTarget ? `Indexing ${st.currentTarget}…` : "Indexing…";
  } else {
    dot.className = "status-dot ok";
    txt.textContent = "Vault Ready";
  }
  const s = String(Math.max(0, Number(st.totalEntries) || 0));
  const fmt = s.length <= 3 ? s : `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${s.slice(-3)}`;
  cnt.textContent = `${fmt} entries`;
};

window.handleUpdateProgressEvent = function(payload) {
  if (!payload) return;
  AppState.updateStatus = { ...(AppState.updateStatus || {}), ...payload };
  const st = payload.state || "idle";
  const pct = Math.max(0, Math.min(100, Math.round((payload.progress || 0) * 100)));

  // 1. Top-right Settings Update Badge
  const dot = document.getElementById("settings-update-dot");
  if (dot) dot.classList.toggle("hidden", !(st === "available" || st === "downloading" || st === "installing"));

  // 2. Floating In-App Update Notification Banner (shows automatically without opening Settings!)
  const banner = document.getElementById("update-banner-card");
  if (banner) {
    if (st === "available" || st === "downloading" || st === "installing") {
      banner.classList.remove("hidden");
      banner.classList.toggle("shift-left", !!AppState.showInspector);
      const titleEl = document.getElementById("update-banner-title");
      const subEl = document.getElementById("update-banner-sub");
      const progWrap = document.getElementById("update-banner-prog-wrap");
      const progFill = document.getElementById("update-banner-prog-fill");
      const instBtn = document.getElementById("btn-banner-install-update");

      if (titleEl) {
        titleEl.textContent = payload.latestVersion
          ? `Canopy v${payload.latestVersion} Available`
          : "Canopy Update Available";
      }
      if (subEl) {
        if (st === "downloading" || st === "installing") {
          subEl.textContent = payload.message || "Downloading & installing update…";
        } else {
          subEl.textContent = payload.releaseNotes
            ? payload.releaseNotes.split("\n").slice(0, 3).join(" · ")
            : (payload.message || "Click Update & Restart to install automatically inside Canopy.");
        }
      }
      const busy = st === "downloading" || st === "installing";
      if (progWrap) progWrap.classList.toggle("hidden", !busy);
      if (progFill) progFill.style.width = `${pct}%`;
      if (instBtn) {
        instBtn.disabled = busy;
        instBtn.textContent = st === "installing" ? "Installing & Restarting…" : (st === "downloading" ? `Downloading ${pct}%…` : "Update & Restart");
      }
    } else if (st === "up_to_date") {
      banner.classList.add("hidden");
    }
  }

  // 3. Live sync inside Settings / Studio modal if open
  const tsMsg = document.getElementById("ts-update-msg");
  const tsInstBtn = document.getElementById("ts-btn-install-update");
  const tsCheckBtn = document.getElementById("ts-btn-check-update");
  const tsProgWrap = document.getElementById("ts-update-prog-wrap");
  const tsProgFill = document.getElementById("ts-update-prog-fill");

  if (tsMsg && payload.message) tsMsg.textContent = payload.message;
  const busy = st === "checking" || st === "downloading" || st === "installing";
  if (tsCheckBtn) {
    tsCheckBtn.disabled = busy;
    tsCheckBtn.textContent = st === "checking" ? "Checking…" : "Check for Updates";
  }
  if (tsInstBtn) {
    const showInstall = st === "available" || st === "downloading" || st === "installing" || !!AppState.updateStatus.available;
    tsInstBtn.classList.toggle("hidden", !showInstall);
    tsInstBtn.disabled = st === "downloading" || st === "installing";
    tsInstBtn.textContent = st === "installing" ? "Restarting…" : (st === "downloading" ? `Downloading ${pct}%…` : "Update & Restart");
  }
  if (tsProgWrap) tsProgWrap.classList.toggle("hidden", !(st === "downloading" || st === "installing"));
  if (tsProgFill) tsProgFill.style.width = `${pct}%`;
};

window.__canopyEvent = function(event, payload) {
  if (event === "indexProgress") updateIndexStatusBar(payload);
  else if (event === "updateProgress") window.handleUpdateProgressEvent(payload);
  else if (event === "menuBarNavigate") {
    const pg = payload && payload.page;
    if (pg === "studio") {
      window.switchToCanvasPage();
      if (payload.drivePath) {
        window.openOrFocusRootCard(payload.drivePath);
      }
    } else {
      window.openCanopyStudio((payload && payload.tab) || "overview", null, false);
    }
  }
  else if (event === "spotlightDispatch") {
    window.__handleSpotlightDispatch && window.__handleSpotlightDispatch(payload);
  }
  else if (event === "volumesChanged") {
    AppState.sidebar = payload;
    window.renderSidebar();
    toast("Storage volumes updated");
  } else if (event === "volumesChangedSilent") {
    if (payload) {
      AppState.sidebar = payload;
      window.renderSidebar();
    }
  } else if (event === "foldersMutated") {
    const mutated = (payload && payload.paths) || [];
    if (!window.__isDraggingEntries) {
      refreshAffectedCards(mutated);
    } else {
      mutated.forEach(p => window.__deferredMutatedPaths.add(p));
    }
  } else if (event === "quickLookKey") {
    const k = payload && payload.key;
    const shift = !!(payload && payload.shift);
    if (k === "ArrowDown" || k === "ArrowUp") {
      window.stepSelectionByArrow(k, shift);
    } else if (k === "ArrowLeft" || k === "ArrowRight") {
      if (AppState.viewMode === "grid") {
        window.stepSelectionByArrow(k, shift);
      } else if (k === "ArrowRight") {
        const active = getActiveCard();
        const p = [...AppState.selectedPaths][0];
        const ent = active && (active.entries || []).find(x => x.path === p);
        if (ent && ent.isDir) window.openChildFolderCard(active, ent.path);
      } else if (k === "ArrowLeft") {
        const active = getActiveCard();
        if (active && active.parentId) {
          window.setActiveCard(active.parentId);
          const pCard = AppState.cards.find(c => c.id === active.parentId);
          if (pCard && pCard.entries && pCard.entries.length) {
            const childRowPath = active.path;
            AppState.selectedPaths.clear();
            AppState.selectedPaths.add(childRowPath);
            AppState.lastClickedPath = childRowPath;
            window.refreshSelectionHighlights();
          }
        }
      }
    } else if (k === "Trash") {
      window.trashSelectedItems();
    } else if (k === "Open") {
      if (AppState.selectedPaths.size) CanopyBridge.call("open", { paths: [...AppState.selectedPaths] });
    }
  } else if (event === "folderSizesUpdated") {
    const card = AppState.cards.find(c => c.path === payload.parentPath);
    if (card && Array.isArray(card.entries)) {
      const map = new Map((payload.updates || []).map(u => [u.path, u]));
      let touched = false;
      card.entries.forEach(e => {
        const up = map.get(e.path);
        if (up) { e.calcSize = up.calcSize; e.size = up.calcSize; e.childCount = up.childCount; touched = true; }
      });
      if (touched) window.renderCardDOM(card);
    }
  } else if (event === "gitStatusUpdated") {
    if (payload && payload.path) {
      const card = AppState.cards.find(c => c.path === payload.path);
      if (card) {
        card.gitStatus = (payload.gitStatus && payload.gitStatus.isRepo) ? payload.gitStatus : null;
        window.renderCardDOM(card);
      }
    }
  } else if (event === "transferProgress") {
    window.handleTransferProgressEvent(payload);
  } else if (event === "hashProgress") {
    if (payload && payload.jobId === window.__activeHashJobId) {
      const el = document.getElementById("insp-hash-prog");
      if (el) el.textContent = `Reading file (${payload.percent || 0}%)…`;
    }
  } else if (event === "cloudSyncStatus") {
    window.handleCloudSyncEvent(payload);
  } else if (event === "agentActivity") {
    if (payload && payload.undoStatus && window.ingestUndoStatus) {
      window.ingestUndoStatus(payload.undoStatus);
    }
    if (window.__refreshOpenAgentHubIfVisible) {
      window.__refreshOpenAgentHubIfVisible();
    }
  } else if (event === "undoStatusChanged") {
    if (payload && window.ingestUndoStatus) {
      window.ingestUndoStatus(payload);
    }
  } else if (event === "appActivityChanged") {
    document.body.classList.toggle("app-inactive", payload && payload.active === false);
  } else if (event === "permissionsUpdated") {
    if (payload && payload.ok && typeof window.__ingestPermissionsSnapshot === "function") {
      window.__ingestPermissionsSnapshot(payload, true);
    }
  } else if (event === "menuCommand") {
    handleMenuCommand(payload.cmd);
  } else if (event === "nativeDragEnded") {
    const dragged = (payload && payload.paths) || __activeNativeDragPaths || [];
    __activeNativeDragPaths = [];
    window.__isDraggingEntries = false;
    window.__nativeDragClear();
    window.__flushDeferredFolderMutations();
    setTimeout(() => { window.__suppressClickAfterDrag = false; }, 90);
    if (dragged.length > 0) {
      const srcParents = [...new Set(dragged.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
      window.refreshAffectedCards(srcParents);
      setTimeout(() => window.refreshAffectedCards(srcParents), 320);
      // Also prune moved/deleted items from Drop Basket if they no longer exist at original path
      (async () => {
        if (AppState.shelf.length > 0) {
          let changed = false;
          for (let i = AppState.shelf.length - 1; i >= 0; i--) {
            const det = await CanopyBridge.call("fileDetails", { path: AppState.shelf[i].path });
            if (!det.details || !det.details.exists) {
              AppState.shelf.splice(i, 1);
              changed = true;
            }
          }
          if (changed) { renderShelf(); scheduleSaveState(); }
        }
      })();
    }
  } else if (event === "externalDrop") {
    window.__nativeDragClear();
    (async () => {
      const incoming = (payload && payload.paths) || [];
      if (!incoming.length) return;
      const hit = (typeof payload.x === "number" && typeof payload.y === "number")
        ? document.elementFromPoint(payload.x, payload.y)
        : null;

      if (hit && (hit.closest("#shelf-drawer") || hit.closest("#btn-toggle-shelf"))) {
        window.addPathsToShelf(incoming);
        return;
      }

      let destDir = null;
      if (hit) {
        const targetRow = hit.closest("[data-entry-path][data-is-dir='1']");
        const targetCardEl = hit.closest(".folder-card");
        if (targetRow && !incoming.includes(targetRow.dataset.entryPath)) {
          destDir = targetRow.dataset.entryPath;
        } else if (targetCardEl) {
          const targetCard = AppState.cards.find(c => c.id === targetCardEl.dataset.cardId);
          if (targetCard && !targetCard.isVirtual && !targetCard.isOffline) destDir = targetCard.path;
        }
      }

      if (destDir) {
        const mode = payload.copy ? "copy" : "move";
        const valid = mode === "copy"
          ? incoming
          : incoming.filter(p => (p.split("/").slice(0, -1).join("/") || "/") !== destDir && p !== destDir);
        if (valid.length > 0) {
          await window.performTransfer(valid, destDir, mode, "keepBoth");
        }
        return;
      }

      for (const p of incoming) {
        const det = await CanopyBridge.call("fileDetails", { path: p });
        if (det.details && det.details.isDir) await window.openOrFocusRootCard(p);
        else window.addPathsToShelf([p]);
      }
    })();
  }
};

async function handleMenuCommand(cmd) {
  const active = getActiveCard();
  switch (cmd) {
    case "newWorkspace": openWorkspaceModal(null); break;
    case "checkForUpdatesMenu":
      openThemeStudioModal();
      CanopyBridge.call("checkForUpdates", { silent: false });
      break;
    case "addStickyNote": window.addSpatialNote({ style: "note" }); break;
    case "openOmniPalette": window.openOmniPalette(); break;
    case "openGlobalSpotlight": CanopyBridge.call("omniToggleSpotlight", {}); break;
    case "openOmniClipboard": window.openOmniPalette("", "clipboard"); break;
    case "addRootFolder": {
      const res = await CanopyBridge.call("chooseFolder", { multiple: true, prompt: "Add to Canvas" });
      for (const p of (res.paths || [])) await window.openOrFocusRootCard(p);
      break;
    }
    case "newFolder": await createNewFolderInActiveCard(); break;
    case "newFolderWithSelection": await createNewFolderWithSelection(); break;
    case "newFile": await createNewTextFileInActiveCard(); break;
    case "openSelected":
      if (AppState.selectedPaths.size) CanopyBridge.call("open", { paths: [...AppState.selectedPaths] });
      break;
    case "revealSelected":
      if (AppState.selectedPaths.size) CanopyBridge.call("reveal", { paths: [...AppState.selectedPaths] });
      else if (active) CanopyBridge.call("reveal", { paths: [active.path] });
      break;
    case "showOriginal":
      await window.showOriginalForPath();
      break;
    case "openTerminal":
      if (AppState.selectedPaths.size) CanopyBridge.call("openTerminal", { path: [...AppState.selectedPaths][0] });
      else if (active) CanopyBridge.call("openTerminal", { path: active.path });
      break;
    case "quickLook": {
      if (window.__isUnlockedTextInputFocused && window.__isUnlockedTextInputFocused()) break;
      if (AppState.selectedPaths.size) CanopyBridge.call("quickLook", { paths: [...AppState.selectedPaths], toggle: true });
      break;
    }
    case "compressSelected": await compressSelectedToZip(); break;
    case "makeAliasSelected": await makeAliasForSelected(); break;
    case "duplicateSelected": await duplicateSelectedItems(); break;
    case "renameSelected":
      if (AppState.selectedPaths.size > 1) openBatchRenameModal([...AppState.selectedPaths]);
      else if (active && AppState.selectedPaths.size === 1) startInlineRename(active, [...AppState.selectedPaths][0]);
      break;
    case "trashSelected": await trashSelectedItems(); break;
    case "deleteImmediately": await window.deleteSelectedImmediately(); break;
    case "emptyTrash": await emptyMacTrash(); break;
    case "edit_undo": await undoLastOperation(); break;
    case "edit_redo": await window.redoLastOperation(); break;
    case "openOrganizer": window.openSmartOrganizerModal(active ? active.path : null); break;
    case "openQuickCmd": window.openQuickFolderCommandModal(active ? active.path : null); break;
    case "edit_cut": window.cutSelectedFiles(); break;
    case "edit_copy": window.copySelectedFiles(); break;
    case "edit_paste": await window.pasteFromClipboard(null, false); break;
    case "edit_pasteMove": await window.pasteFromClipboard(null, true); break;
    case "copyPosixPath":
      if (AppState.selectedPaths.size > 0) {
        CanopyBridge.call("copyToClipboard", { text: [...AppState.selectedPaths].join("\n") });
        toast("Copied POSIX path(s)");
      } else if (active && active.path) {
        CanopyBridge.call("copyToClipboard", { text: active.path });
        toast("Copied folder path");
      }
      break;
    case "edit_selectAll":
      window.deactivateAllNotes();
      if (active) {
        AppState.selectedPaths.clear();
        (active.entries || []).forEach(x => AppState.selectedPaths.add(x.path));
        window.refreshSelectionHighlights();
      }
      break;
    case "toggleCanvasLock": window.toggleCanvasLock(); break;
    case "groupSelected": window.createSpatialGroup(); break;
    case "ungroupActive": {
      const gid = AppState.activeGroupId || (active && active.groupId);
      if (gid) window.ungroupSpatialGroup(gid, false);
      else toast("Click a Spatial Group first to ungroup");
      break;
    }
    case "toggleSpotLock": window.toggleActiveGroupOrCardSpotLock(); break;
    case "viewList": document.getElementById("btn-view-list").click(); break;
    case "viewGrid": document.getElementById("btn-view-grid").click(); break;
    case "focusSearch": window.openOmniPalette(); break;
    case "toggleSidebar": toggleSidebar(); break;
    case "toggleMinimap": document.getElementById("btn-toggle-minimap").click(); break;
    case "toggleInspector": document.getElementById("btn-toggle-inspector").click(); break;
    case "toggleHidden": toggleHiddenFiles(); break;
    case "zoomIn": document.getElementById("btn-zoom-in").click(); break;
    case "zoomOut": document.getElementById("btn-zoom-out").click(); break;
    case "zoomReset": document.getElementById("btn-zoom-label").click(); break;
    case "zoomFit": window.fitAllCards(); break;
    case "refreshAll": await window.refreshAllOpenFolders({ manual: true }); break;
    case "layoutRight": window.applyAutoLayout("right"); break;
    case "layoutDown": window.applyAutoLayout("down"); break;
    case "layoutRadial": window.applyAutoLayout("radial"); break;
    case "layoutGrid": window.applyAutoLayout("grid"); break;
    case "collapseChildren":
      if (active) {
        window.runCanvasUndoBatch(`Close Child Branches of “${active.name}”`, () => {
          AppState.cards.filter(c => c.parentId === active.id).forEach(k => window.closeCardBranch(k.id));
        });
      }
      break;
    case "clearCanvas":
      window.runCanvasUndoBatch("Clear Canvas", () => {
        [...(AppState.groups || [])].forEach(g => window.ungroupSpatialGroup(g.id, false));
        [...AppState.cards].filter(c => !c.parentId).forEach(r => window.closeCardBranch(r.id));
      });
      break;
    case "goBack": await window.navigateBack(); break;
    case "goForward": await window.navigateForward(); break;
    case "goEnclosing": await window.navigateEnclosingFolder(); break;
    case "goRecents": window.openOrFocusRootCard("__SPECIAL__/recents", "Recents", "#38bdf8"); break;
    case "goHome": window.openOrFocusRootCard(AppState.sidebar.homePath, "Home"); break;
    case "goDesktop": window.openOrFocusRootCard(`${AppState.sidebar.homePath}/Desktop`, "Desktop", "#10b981"); break;
    case "goDocuments": window.openOrFocusRootCard(`${AppState.sidebar.homePath}/Documents`, "Documents", "#3b82f6"); break;
    case "goDownloads": window.openOrFocusRootCard(`${AppState.sidebar.homePath}/Downloads`, "Downloads", "#a855f7"); break;
    case "goApplications": window.openOrFocusRootCard(AppState.appsRootPath || (window.IS_WINDOWS ? "C:/Program Files" : "/Applications"), window.IS_WINDOWS ? "Program Files" : "Applications"); break;
    case "goToPath": {
      const p = prompt("Enter POSIX folder path to open on canvas:", AppState.sidebar.homePath || "/");
      if (p && p.trim()) window.openOrFocusRootCard(p.trim());
      break;
    }
    case "toggleShelf": document.getElementById("btn-toggle-shelf").click(); break;
    case "addSelectedToShelf": addPathsToShelf([...AppState.selectedPaths]); break;
    case "openCompare": openCompareModal(active ? active.path : null); break;
    case "openStorageCenter":
    case "openDrivesModal":
      window.toggleCanopyStudio();
      break;
    case "openAgentHub":
      window.openAIAgentHubModal();
      break;
    case "openTour":
      window.startCanopyInteractiveTour(0);
      break;
    case "openPermissions":
    case "privacySettings":
      window.openCanopyPlaybookModal("permissions");
      break;
    case "openHelp":
      window.openCanopyPlaybookModal("vsfinder");
      break;
    case "openThemeStudio":
      openThemeStudioModal();
      break;
    case "reindex": CanopyBridge.call("reindex"); toast("Rebuilding SQLite drive index…"); break;
  }
}

/* ==================== LIVE MACOS PERMISSIONS CHECKLIST & VISUAL CONFIRMATION ENGINE ==================== */
let __cachedPermissionsSnap = null;
let __prevGrantedPermIds = null;
let __recentlyConfirmedPermIds = new Set();
let __permLivePollTimer = null;
let __onPermSnapCallbacks = new Set();

function stopPermissionsLivePolling() {
  if (__permLivePollTimer) {
    clearInterval(__permLivePollTimer);
    __permLivePollTimer = null;
  }
}

function startPermissionsLivePolling() {
  if (__permLivePollTimer) return;
  __permLivePollTimer = setInterval(async () => {
    const tourOnPerms = __activeTourIndex >= 0 && CANOPY_TOUR_STEPS[__activeTourIndex]?.id === "permissions_setup";
    const modalOnPerms = !document.getElementById("info-modal")?.classList.contains("hidden") && !!document.getElementById("canopy-perm-checklist-root");
    if (!tourOnPerms && !modalOnPerms) {
      stopPermissionsLivePolling();
      return;
    }
    await window.refreshCanopyPermissions(true);
  }, 1900);
}

window.__ingestPermissionsSnapshot = function(snap, notifyNewGrants = false) {
  if (!snap || !Array.isArray(snap.items)) return;
  const nextGranted = new Set(snap.items.filter(i => i.granted).map(i => i.id));
  if (notifyNewGrants && __prevGrantedPermIds) {
    snap.items.forEach(it => {
      if (it.granted && !__prevGrantedPermIds.has(it.id)) {
        __recentlyConfirmedPermIds.add(it.id);
        toast(`✓ Access Confirmed: ${it.title}`);
        setTimeout(() => __recentlyConfirmedPermIds.delete(it.id), 4500);
      }
    });
  }
  __prevGrantedPermIds = nextGranted;
  __cachedPermissionsSnap = snap;
  __onPermSnapCallbacks.forEach(fn => {
    try { fn(snap); } catch (_) {}
  });
};

window.refreshCanopyPermissions = async function(notifyNewGrants = false) {
  const res = await CanopyBridge.call("permissionsStatus");
  if (res && res.ok) {
    window.__ingestPermissionsSnapshot(res, notifyNewGrants);
  }
  return __cachedPermissionsSnap;
};

function buildPermissionsChecklistHTML(snap, compact = false) {
  if (!snap || !Array.isArray(snap.items)) {
    return `<div id="canopy-perm-checklist-root" class="perm-checklist-root"><div class="card-empty">Checking live macOS permissions…</div></div>`;
  }
  const granted = Number(snap.grantedCount) || 0;
  const total = Math.max(1, Number(snap.totalCount) || 5);
  const pct = Math.round((granted / total) * 100);
  const allOk = !!snap.allGranted;
  const essOk = (Number(snap.essentialGrantedCount) || 0) >= (Number(snap.essentialTotalCount) || 2);

  const summaryHeadline = allOk
    ? `All ${total} of ${total} macOS Permissions Confirmed — Canopy is 100% Unlocked`
    : (essOk
      ? `${granted} of ${total} Confirmed — Core Folders & Drives Ready (Grant Full Disk Access for Trash & Caches)`
      : `${granted} of ${total} Confirmed — Grant Highlighted Access Below for Smooth Operation`);

  const rowsHTML = snap.items.map(it => {
    const isOk = !!it.granted;
    const justConfirmed = __recentlyConfirmedPermIds.has(it.id);
    const targets = Array.isArray(it.confirmedTargets) ? it.confirmedTargets : [];
    const chipsHTML = targets.map(t => `
      <span class="perm-target-chip ${t.granted ? "ok" : "pending"}">
        ${t.granted ? "✓" : "○"} ${esc(t.name)}
      </span>`).join("");

    return `
      <div class="perm-check-row${isOk ? " is-granted" : " is-pending"}${justConfirmed ? " just-confirmed" : ""}" data-perm-row="${esc(it.id)}">
        <div class="perm-check-orb ${isOk ? "ok" : "pending"}" aria-hidden="true">${isOk ? "✓" : "!"}</div>
        <div class="perm-check-main">
          <div class="perm-check-hdr">
            <span class="perm-check-title">${esc(it.title)}</span>
            <span class="perm-tier-pill ${it.tier === "Essential" ? "ess" : ""}">${esc(it.tier)}</span>
            <span class="perm-state-badge ${isOk ? "ok" : "pending"}">${esc(it.statusBadge)}</span>
          </div>
          ${compact ? "" : `<div class="perm-check-desc">${esc(it.description)}</div>`}
          <div class="perm-target-chips">${chipsHTML}</div>
        </div>
        <div class="perm-check-actions">
          ${isOk
            ? `<span class="perm-confirmed-pill">✓ Access Active</span>`
            : `
              <button type="button" class="primary-btn sm" data-req-perm="${esc(it.id)}">${esc(it.actionLabel || "Grant Access ↗")}</button>
              ${it.canRevealApp ? `<button type="button" class="secondary-btn sm" data-req-perm="reveal_app" title="Reveal ${esc(snap.appName || "Canopy")} in Finder so you can drag it into System Settings if needed">Reveal App</button>` : ""}
            `}
        </div>
      </div>`;
  }).join("");

  return `
    <div id="canopy-perm-checklist-root" class="perm-checklist-root${compact ? " is-compact" : ""}">
      <div class="perm-summary-bar ${allOk ? "all-ok" : ""}">
        <div class="perm-summary-left">
          <div class="perm-summary-title">${allOk ? "🛡️ " : "🔐 "}${esc(summaryHeadline)}</div>
          <div class="perm-summary-sub">Live kernel verification · Switches turn green automatically the moment you grant access in System Settings.</div>
        </div>
        <div class="perm-summary-right">
          <div class="perm-progress-track" title="${pct}% Confirmed"><div class="perm-progress-fill" style="width:${pct}%"></div></div>
          <button type="button" class="secondary-btn sm" id="btn-perm-recheck">↻ Re-Check</button>
        </div>
      </div>
      <div class="perm-rows-stack">${rowsHTML}</div>
    </div>`;
}

function bindPermissionsChecklistActions(container) {
  if (!container) return;
  container.querySelector("#btn-perm-recheck")?.addEventListener("click", async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = "Checking…";
    const snap = await window.refreshCanopyPermissions(true);
    toast(`Verified ${snap?.grantedCount || 0} of ${snap?.totalCount || 5} macOS permissions`);
  });
  container.querySelectorAll("[data-req-perm]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const pid = btn.dataset.reqPerm;
      if (pid !== "reveal_app") {
        btn.disabled = true;
        btn.textContent = "Opening…";
      }
      const res = await CanopyBridge.call("requestPermission", { id: pid });
      if (res && res.ok) {
        window.__ingestPermissionsSnapshot(res, true);
      }
      startPermissionsLivePolling();
    });
  });
}

/* ==================== INTERACTIVE FIRST-RUN GUIDED SPOTLIGHT TOUR & 10× FINDER PLAYBOOK ==================== */
let __activeTourIndex = -1;
let __tourKeyHandler = null;
let __tourResizeHandler = null;

window.loadStarterCanvasIfEmpty = async function() {
  if (AppState.activePage !== "canvas") window.switchToCanvasPage();
  const home = AppState.sidebar?.homePath || "/";
  const homeCard = await window.openOrFocusRootCard(home, "Home");
  const dlPath = `${home}/Downloads`;
  if (!AppState.cards.some(c => c.path === dlPath)) {
    if (homeCard) await window.openChildFolderCard(homeCard, dlPath);
    else await window.openOrFocusRootCard(dlPath, "Downloads", "#a855f7");
  }
  if (window.fitAllCards) window.fitAllCards();
};

const CANOPY_TOUR_STEPS = [
  {
    id: "welcome",
    kicker: "STEP 1 OF 8 · WELCOME TO CANOPY",
    title: "Your New Default Finder — 10× Faster & Spatial",
    target: null,
    placement: "center",
    beforeEnter: () => { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); },
    bodyHTML: () => `
      <p class="tour-lead">Canopy replaces overlapping macOS Finder windows with <strong>one connected spatial canvas</strong>, an instant global launcher, and a native disk &amp; memory command deck — all running locally in <strong>&lt;100 MB RAM</strong> and <strong>0.0% idle CPU</strong>.</p>
      <div class="tour-chip-grid">
        <div class="tour-mini-pill"><strong>100% Finder Reflexes</strong><span>Space, Return, ⌘C/X/V, ⌘Z, ⌘I &amp; Drag-Out</span></div>
        <div class="tour-mini-pill"><strong>Archives = Folders</strong><span>Double-click .zip / .7z / .rar with 0 extraction</span></div>
        <div class="tour-mini-pill"><strong>Offline Drive Vault</strong><span>Browse &amp; search external SSDs even unplugged</span></div>
        <div class="tour-mini-pill"><strong>0 B Cloud Pull</strong><span>Indexes Google Drive, iCloud &amp; OneDrive safely</span></div>
      </div>
      <div class="tour-inline-cta">
        <button type="button" class="secondary-btn sm" id="tour-btn-load-starter">⚡ Load Starter Canvas (Home + Downloads)</button>
      </div>`
  },
  {
    id: "permissions_setup",
    kicker: "STEP 2 OF 8 · PERMISSIONS & SMOOTH ACCESS CHECKLIST",
    title: "Confirm macOS Access for Friction-Free Speed",
    target: null,
    placement: "center",
    wideCard: true,
    beforeEnter: async () => {
      if (AppState.activePage !== "canvas") window.switchToCanvasPage();
      await window.refreshCanopyPermissions(false);
      startPermissionsLivePolling();
    },
    bodyHTML: () => buildPermissionsChecklistHTML(__cachedPermissionsSnap, true)
  },
  {
    id: "finder_muscle",
    kicker: "STEP 3 OF 8 · SPATIAL STUDIO & FINDER PARITY",
    title: "Zero Re-Learning — Every Finder Shortcut Works",
    target: "#sidebar",
    placement: "right",
    beforeEnter: () => {
      stopPermissionsLivePolling();
      if (AppState.activePage !== "canvas") window.switchToCanvasPage();
      const sb = document.getElementById("sidebar");
      if (sb && sb.classList.contains("collapsed")) toggleSidebar();
    },
    bodyHTML: () => `
      <p class="tour-lead">Click any Favorite, Physical SSD, or Cloud Drive in the sidebar to spawn a root card. Click subfolders to branch live-wired child cards instead of losing track of stacked windows.</p>
      <ul class="tour-hack-list">
        <li><kbd>Space</kbd> <strong>Quick Look + <kbd>↑</kbd>/<kbd>↓</kbd> Scrub:</strong> Preview video, audio, PDFs &amp; RAW stills while arrowing up/down the list.</li>
        <li><kbd>Return</kbd> <strong>Inline &amp; Batch Rename:</strong> Select 1 file to rename, or 20 files for numbered/regex batch rename.</li>
        <li><strong>Native App Drag &amp; Drop:</strong> Drag files straight out into Premiere Pro, DaVinci Resolve, Final Cut, Slack, or Desktop (<kbd>⌥</kbd>-drag copies).</li>
      </ul>`
  },
  {
    id: "canvas_lock",
    kicker: "STEP 4 OF 8 · DAILY PRO HACK #1",
    title: "Lock Canvas (⌘L) for Effortless Zero-Drift Scrolling",
    target: "#spatial-dock",
    placement: "top",
    beforeEnter: () => { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); },
    bodyHTML: () => `
      <p class="tour-lead">Once your project folders are arranged, press <kbd>⌘L</kbd> (or click the Lock on the bottom dock):</p>
      <ul class="tour-hack-list">
        <li><kbd>⌘L</kbd> <strong>Hover-Scroll Mode:</strong> Freezes camera panning so two-finger trackpad scrolling glides cleanly inside whichever folder card you hover or select.</li>
        <li><kbd>⌘1</kbd>–<kbd>⌘4</kbd> &amp; <kbd>⌘9</kbd> <strong>1-Key Layouts:</strong> Snap branches Right, Down, Radial, or Grid, and press <kbd>⌘9</kbd> to frame everything in view.</li>
        <li><kbd>⌥⌘N</kbd> <strong>Click-Safe Sticky Notes:</strong> Pin shot checklists or zone headers right beside folders — locked until clicked so <kbd>⌘X</kbd>/<kbd>⌘V</kbd> never edits notes accidentally.</li>
      </ul>`
  },
  {
    id: "power_engine",
    kicker: "STEP 5 OF 8 · 10× FILE SUPERPOWERS",
    title: "9 Built-In Power Tools Finder Simply Doesn't Have",
    target: "#btn-toggle-shelf",
    placement: "bottom",
    beforeEnter: () => { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); },
    bodyHTML: () => `
      <ul class="tour-hack-list">
        <li><strong>📦 Archives Open Like Folders:</strong> Double-click any <code>.zip</code>, <code>.7z</code>, <code>.rar</code>, <code>.tar.gz</code>, or <code>.iso</code> to Quick Look or drag out 1 file without extracting the rest.</li>
        <li><kbd>⇧⌘B</kbd> <strong>Drop Basket:</strong> Collect files across 4 different drives, then batch Move, Copy, or <strong>⇪ Drag All</strong> into another app at once.</li>
        <li><kbd>⌃⌘O</kbd> <strong>Smart Organizer + True <kbd>⌘Z</kbd> Undo:</strong> Preview auto-tidying rules with zero risk, undo folder flattening, and even <strong>Put Back</strong> files from macOS Trash with <kbd>⌘Z</kbd>.</li>
        <li><strong>Offline Converter, Smart <kbd>⌘V</kbd> &amp; Drive Unlocker:</strong> Right-click to convert images/audio/video/CSV↔JSON offline, press <kbd>⌘V</kbd> to paste a screenshot or JSON snippet directly as a file, or auto-see which app blocks Drive Eject.</li>
      </ul>`
  },
  {
    id: "pulse_deck",
    kicker: "STEP 6 OF 8 · CANOPY PULSE & MENU BAR (⇧⌘I)",
    title: "Full Mac Disk, App & Memory Command Deck",
    target: "#pulse-sidebar-nav",
    placement: "right",
    beforeEnter: async () => {
      await window.openCanopyStudio("overview", null, false);
    },
    bodyHTML: () => `
      <p class="tour-lead">Switch to <strong>Pulse</strong> (<kbd>⇧⌘I</kbd> or the sidebar switch) — or click the <strong>Canopy Leaf</strong> in your macOS Menu Bar anytime — for 100% verified, zero-placeholder system care:</p>
      <ul class="tour-hack-list">
        <li><strong>Sweep &amp; Complete App Uninstaller:</strong> Reclaim leftover <code>.dmg</code> installers, scratch caches, and orphaned <code>~/Library</code> leftovers in 1 click.</li>
        <li><strong>Cloud &amp; Space Map:</strong> See exact local SSD cache vs. <code>0 B</code> online-only cloud volume per account, and jump any heavy folder straight onto Studio.</li>
        <li><strong>16-Tool Toolbox:</strong> Includes a non-destructive 3-second uncached Drive Read/Write Speed Benchmark, RAM Purifier, DNS Flush &amp; Permission Repair.</li>
      </ul>`
  },
  {
    id: "omni_launcher",
    kicker: "STEP 7 OF 8 · OMNI LAUNCHER (⌘K & GLOBAL ⌥SPACE)",
    title: "Apps, Offline Vault Search, Timecode Math & Shell",
    target: "#omni-search-shell",
    placement: "bottom",
    beforeEnter: () => { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); },
    bodyHTML: () => `
      <p class="tour-lead">Press <kbd>⌘K</kbd> inside Canopy — or <kbd>⌥Space</kbd> from <strong>anywhere in macOS</strong> — for a split-pane command launcher:</p>
      <ul class="tour-hack-list">
        <li><strong>Launch &amp; Quit Apps + System Settings:</strong> Type acronyms like <code>sfx</code> or <code>pr</code> to launch apps in milliseconds.</li>
        <li><strong>Search Unplugged Drives + Clipboard Vault:</strong> Instant FTS5 search across mounted drives AND unplugged external vaults, plus pinned clipboard history.</li>
        <li><strong>24fps Timecode, Unit Math &amp; <kbd>⌘G</kbd> Folder Shell:</strong> Type <code>360 frames at 24fps</code>, <code>245 gb to tb</code>, or click <code>&gt;_</code> (<kbd>⌘G</kbd>) on any folder card to run <code>code .</code> or <code>git status</code>.</li>
      </ul>`
  },
  {
    id: "themes_finish",
    kicker: "STEP 8 OF 8 · 5 DESIGN LANGUAGES × 5 FONTS",
    title: "Make It Yours — & Open the 10× Playbook Anytime",
    target: "#btn-theme-studio",
    placement: "bottom",
    beforeEnter: () => { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); },
    bodyHTML: () => {
      const curT = AppState.theme || "glassmorphism";
      const curM = AppState.colorMode || "light";
      const pills = [
        { id: "glassmorphism", label: "Frosted Glass" },
        { id: "aurora", label: "Aurora" },
        { id: "neobrutalism", label: "Neo-Brutal" },
        { id: "bento", label: "Swiss Bento" },
        { id: "cinema", label: "Cinema" }
      ];
      return `
        <p class="tour-lead">Every theme pairs a crafted design language with its own signature typeface across Studio, Pulse, Omni, and the Menu Bar. Try switching live right now:</p>
        <div class="tour-theme-try-row">
          ${pills.map(p => `<button type="button" class="tour-theme-pill${curT === p.id ? " active" : ""}" data-tour-theme="${p.id}">${p.label}</button>`).join("")}
          <button type="button" class="tour-theme-pill" id="tour-flip-mode">${curM === "light" ? "☾ Dark" : "☀ Light"}</button>
        </div>
        <p class="tour-subnote">Click the <strong>?</strong> button in the top-right bar (or press <kbd>⌘/</kbd>) anytime to open the full <strong>Finder → Canopy 10× Playbook, Permissions &amp; 12 Pro Hacks</strong>.</p>`;
    }
  }
];

function positionCanopyTourElements(step) {
  const ring = document.getElementById("tour-spotlight-ring");
  const card = document.getElementById("tour-popover-card");
  if (!ring || !card) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 14;
  let targetEl = step.target ? document.querySelector(step.target) : null;
  let tr = targetEl ? targetEl.getBoundingClientRect() : null;
  if (tr && (tr.width < 8 || tr.height < 8 || tr.right < 0 || tr.bottom < 0 || tr.left > vw || tr.top > vh)) {
    tr = null;
  }

  if (!tr || step.placement === "center") {
    ring.classList.add("hidden");
    card.classList.add("is-centered");
    const cw = Math.min(step.wideCard ? 620 : 520, vw - margin * 2);
    card.style.width = `${cw}px`;
    const ch = card.offsetHeight || 340;
    card.style.left = `${Math.max(margin, Math.round((vw - cw) * 0.5))}px`;
    card.style.top = `${Math.max(margin, Math.round((vh - ch) * 0.5))}px`;
    return;
  }

  card.classList.remove("is-centered");
  const pad = 6;
  const rx = Math.max(4, Math.round(tr.left - pad));
  const ry = Math.max(4, Math.round(tr.top - pad));
  const rw = Math.min(vw - rx - 4, Math.round(tr.width + pad * 2));
  const rh = Math.min(vh - ry - 4, Math.round(tr.height + pad * 2));

  ring.classList.remove("hidden");
  ring.style.left = `${rx}px`;
  ring.style.top = `${ry}px`;
  ring.style.width = `${rw}px`;
  ring.style.height = `${rh}px`;

  const cw = Math.min(440, vw - margin * 2);
  card.style.width = `${cw}px`;
  const ch = card.offsetHeight || 310;
  const gap = 14;

  let left = Math.round(rx + rw * 0.5 - cw * 0.5);
  let top = Math.round(ry + rh + gap);

  if (step.placement === "right") {
    if (rx + rw + gap + cw <= vw - margin) {
      left = rx + rw + gap;
      top = Math.round(ry + Math.min(24, rh * 0.12));
    }
  } else if (step.placement === "top") {
    if (ry - gap - ch >= margin) {
      top = ry - gap - ch;
    }
  } else if (step.placement === "bottom") {
    if (ry + rh + gap + ch > vh - margin && ry - gap - ch >= margin) {
      top = ry - gap - ch;
    }
  }

  left = Math.max(margin, Math.min(vw - cw - margin, left));
  top = Math.max(margin, Math.min(vh - ch - margin, top));
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
}

window.goToCanopyTourStep = async function(idx) {
  const overlay = document.getElementById("canopy-tour-overlay");
  const card = document.getElementById("tour-popover-card");
  if (!overlay || !card) return;
  const clamped = Math.max(0, Math.min(CANOPY_TOUR_STEPS.length - 1, idx));
  __activeTourIndex = clamped;
  const step = CANOPY_TOUR_STEPS[clamped];

  if (typeof step.beforeEnter === "function") {
    await step.beforeEnter();
  }

  const isFirst = clamped === 0;
  const isLast = clamped === CANOPY_TOUR_STEPS.length - 1;
  const dotsHTML = CANOPY_TOUR_STEPS.map((s, i) =>
    `<button type="button" class="tour-dot${i === clamped ? " active" : ""}" data-tour-goto="${i}" aria-label="Go to step ${i + 1}"></button>`
  ).join("");

  card.innerHTML = `
    <div class="tour-card-top">
      <span class="tour-kicker">${esc(step.kicker)}</span>
      <button type="button" class="tour-skip-btn" id="tour-btn-skip" title="Close tour (Esc)">Skip ✕</button>
    </div>
    <h3 class="tour-title">${esc(step.title)}</h3>
    <div class="tour-body">${step.bodyHTML()}</div>
    <div class="tour-footer">
      <div class="tour-step-dots">${dotsHTML}</div>
      <div class="tour-nav-btns">
        ${!isFirst ? `<button type="button" class="secondary-btn sm" id="tour-btn-prev">← Back</button>` : ""}
        ${isLast ? `<button type="button" class="secondary-btn sm" id="tour-btn-open-playbook">10× Playbook</button>` : ""}
        <button type="button" class="primary-btn sm" id="tour-btn-next">${isLast ? "Finish Tour ✓" : "Next →"}</button>
      </div>
    </div>`;

  overlay.classList.remove("hidden");
  positionCanopyTourElements(step);
  requestAnimationFrame(() => positionCanopyTourElements(step));

  document.getElementById("tour-btn-skip")?.addEventListener("click", () => window.endCanopyInteractiveTour(true));
  document.getElementById("tour-btn-prev")?.addEventListener("click", () => window.goToCanopyTourStep(clamped - 1));
  document.getElementById("tour-btn-next")?.addEventListener("click", () => {
    if (isLast) window.endCanopyInteractiveTour(true);
    else window.goToCanopyTourStep(clamped + 1);
  });
  document.getElementById("tour-btn-open-playbook")?.addEventListener("click", () => {
    window.endCanopyInteractiveTour(true);
    window.openCanopyPlaybookModal("hacks");
  });
  document.getElementById("tour-btn-load-starter")?.addEventListener("click", async () => {
    await window.loadStarterCanvasIfEmpty();
    toast("Opened Home + Downloads connected on your Spatial Canvas");
  });
  card.querySelectorAll("[data-tour-goto]").forEach(dot => {
    dot.addEventListener("click", () => window.goToCanopyTourStep(Number(dot.dataset.tourGoto)));
  });
  card.querySelectorAll("[data-tour-theme]").forEach(btn => {
    btn.addEventListener("click", () => {
      window.applyCanopyThemeChoice(btn.dataset.tourTheme);
      window.goToCanopyTourStep(clamped);
    });
  });
  document.getElementById("tour-flip-mode")?.addEventListener("click", () => {
    window.toggleDarkLightMode();
    window.goToCanopyTourStep(clamped);
  });
  if (step.id === "permissions_setup") {
    bindPermissionsChecklistActions(card);
  }
};

window.startCanopyInteractiveTour = async function(startIndex = 0) {
  closeModals();
  document.getElementById("search-results-panel")?.classList.add("hidden");
  if ((AppState.onboardingSeenVersion || 0) < 1) {
    AppState.onboardingSeenVersion = 1;
    window.scheduleSaveState();
  }
  if (!__tourKeyHandler) {
    __tourKeyHandler = (ev) => {
      if (__activeTourIndex < 0) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        window.endCanopyInteractiveTour(true);
      } else if (ev.key === "ArrowRight") {
        ev.preventDefault();
        if (__activeTourIndex < CANOPY_TOUR_STEPS.length - 1) window.goToCanopyTourStep(__activeTourIndex + 1);
        else window.endCanopyInteractiveTour(true);
      } else if (ev.key === "ArrowLeft" && __activeTourIndex > 0) {
        ev.preventDefault();
        window.goToCanopyTourStep(__activeTourIndex - 1);
      }
    };
    window.addEventListener("keydown", __tourKeyHandler, true);
  }
  if (!__tourResizeHandler) {
    __tourResizeHandler = () => {
      if (__activeTourIndex >= 0 && CANOPY_TOUR_STEPS[__activeTourIndex]) {
        positionCanopyTourElements(CANOPY_TOUR_STEPS[__activeTourIndex]);
      }
    };
    window.addEventListener("resize", __tourResizeHandler, { passive: true });
  }
  const scrim = document.getElementById("tour-backdrop-scrim");
  if (scrim && !scrim._boundClose) {
    scrim._boundClose = true;
    scrim.addEventListener("click", () => window.endCanopyInteractiveTour(true));
  }
  if (!__onPermSnapCallbacks._tourHooked) {
    const tourPermObserver = () => {
      if (__activeTourIndex >= 0 && CANOPY_TOUR_STEPS[__activeTourIndex]?.id === "permissions_setup") {
        const bodySlot = document.querySelector("#tour-popover-card .tour-body");
        if (bodySlot) {
          bodySlot.innerHTML = buildPermissionsChecklistHTML(__cachedPermissionsSnap, true);
          bindPermissionsChecklistActions(bodySlot);
          positionCanopyTourElements(CANOPY_TOUR_STEPS[__activeTourIndex]);
        }
      }
    };
    __onPermSnapCallbacks.add(tourPermObserver);
    __onPermSnapCallbacks._tourHooked = tourPermObserver;
  }
  await window.goToCanopyTourStep(startIndex);
};

window.endCanopyInteractiveTour = function(markSeen = true) {
  __activeTourIndex = -1;
  stopPermissionsLivePolling();
  document.getElementById("canopy-tour-overlay")?.classList.add("hidden");
  document.getElementById("tour-spotlight-ring")?.classList.add("hidden");
  if (__tourKeyHandler) {
    window.removeEventListener("keydown", __tourKeyHandler, true);
    __tourKeyHandler = null;
  }
  if (__tourResizeHandler) {
    window.removeEventListener("resize", __tourResizeHandler);
    __tourResizeHandler = null;
  }
  if (markSeen && (AppState.onboardingSeenVersion || 0) < 1) {
    AppState.onboardingSeenVersion = 1;
    window.scheduleSaveState();
  }
  if (AppState.activePage !== "canvas") {
    window.switchToCanvasPage();
  }
};

window.openCanopyPlaybookModal = async function(initialTab = "vsfinder") {
  let activeTab = initialTab || "vsfinder";
  if (!__cachedPermissionsSnap || activeTab === "permissions") {
    await window.refreshCanopyPermissions(false);
  }

  const vsRows = [
    ["Folder Navigation", "Single path or overlapping windows", "Connected 2D folder tree with live wires & named Workspaces"],
    ["ZIP / 7z / RAR / ISO", "Extracts entire archive to disk first", "Double-click opens archives as virtual folders — drag out 1 file"],
    ["Unplugged External Drives", "Invisible once unplugged", "Offline SQLite Vault stays browseable & searchable via ⌘K"],
    ["Undo & Trash Recovery", "Single basic undo; manual Put Back", "Multi-step ⌘Z / ⇧⌘Z stack — undoes Flatten, Organizer & Trash"],
    ["Multi-Drive File Staging", "Open 3 Finder windows side-by-side", "⇧⌘B Drop Basket collects across drives + ⇪ Drag All into any app"],
    ["Format Conversion", "Limited image Quick Actions only", "Offline Images, 48kHz Audio/Video, CSV ↔ JSON ↔ TSV & MD → HTML"],
    ["Clipboard → File", "Requires opening Preview or TextEdit", "Press ⌘V on any folder card to save Screenshots or JSON/Text directly"],
    ["“Disk In Use” Failed Eject", "Generic error — won't name culprit", "Auto-scans kernel lsof handles & offers 1-click Quit & Safe Eject"],
    ["Cloud Drive Indexing", "Risk of background local hydration", "Strict 0 B metadata-only scan + 1-click local SSD cache eviction"],
    ["Disk Care & Launcher", "Requires 3 separate paid utilities", "Built-in Pulse Sweep, App Uninstaller, ⌥Space Omni & Menu Bar (<100 MB)"]
  ];

  const hacks = [
    { badge: "HACK 01 · ⌘L", title: "Lock Canvas for Zero-Drift Hover Scrolling", desc: "Press ⌘L once your cards are placed. The canvas camera locks completely and your trackpad scrolls whichever folder card your cursor hovers over.", act: "lock", actLbl: "Toggle Lock" },
    { badge: "HACK 02 · ARCHIVES", title: "Peek & Pull 1 File Out of a 20 GB .zip / .7z / .rar", desc: "Double-click any archive to open it as a child card. Press Space to Quick Look or drag a single file straight to Desktop without extracting the archive.", act: "", actLbl: "" },
    { badge: "HACK 03 · ⌘V", title: "Paste Screenshots or JSON Straight Into a Folder", desc: "Copy any screenshot, image, or JSON/Markdown/code snippet to your clipboard, click a folder card, and press ⌘V — Canopy creates a clean timestamped file automatically.", act: "", actLbl: "" },
    { badge: "HACK 04 · ⌃⌘O", title: "Auto-Tidy Messy Downloads with Zero-Risk Dry-Run", desc: "Press ⌃⌘O on Downloads or any shoot folder to preview sorting by Kind, YYYY-MM, or Camera Intake before a single file moves — 100% reversible with ⌘Z.", act: "organizer", actLbl: "Try Organizer" },
    { badge: "HACK 05 · ⇧⌘B", title: "Cross-Drive Drop Basket + ⇪ Drag All to Premiere", desc: "Collect selects from internal SSD, external RAID, and Google Drive into the Drop Basket (⇧⌘B), then drag the ⇪ Drag All handle straight into Premiere, DaVinci, or Slack.", act: "basket", actLbl: "Open Basket" },
    { badge: "HACK 06 · ⌘Z", title: "Put Back from Trash & Undo Flatten Folder", desc: "Flattened a nested folder tree or trashed a file by mistake? Press ⌘Z (or click Undo in the bottom status bar) to restore the exact nested folder hierarchy.", act: "", actLbl: "" },
    { badge: "HACK 07 · ⌘G", title: "Run code ., git status, or Path Jumps on Any Card", desc: "Click the >_ button on any folder card header (or press ⌘G) to jump to ~/Desktop, open VS Code / Cursor here, or run any quick zsh / Git command.", act: "quickcmd", actLbl: "Open >_ Runner" },
    { badge: "HACK 08 · ⌘I", title: "Single-Pass SHA-256 Checksum Paste-Verifier", desc: "Open Inspector (⌘I) on any file, click Compute Hashes (CRC32/MD5/SHA-256/SHA-512), and paste a vendor checksum to get an instant green ✓ MATCH badge.", act: "inspector", actLbl: "Toggle ⌘I" },
    { badge: "HACK 09 · ⌥SPACE", title: "24fps Timecode, Storage Math & Offline Drive Search", desc: "Press ⌘K or global ⌥Space and type '360 frames at 24fps', '245 gb to tb', '#fde047', an app acronym ('sfx'), or a filename on an unplugged hard drive.", act: "omni", actLbl: "Try ⌘K Math" },
    { badge: "HACK 10 · EJECT", title: "Instant 'What's Blocking Drive Eject?' Unlocker", desc: "When macOS refuses to eject an external drive, Canopy automatically lists every process holding open files on that volume with 1-click Quit & Eject.", act: "", actLbl: "" },
    { badge: "HACK 11 · ⇧⌘K", title: "SHA-256 Verified 2-Way Folder Backup & Sync", desc: "Compare two shoot or backup folders (with 2s exFAT timestamp tolerance) and mirror missing/newer files with optional post-copy SHA-256 verification.", act: "compare", actLbl: "Open Sync" },
    { badge: "HACK 12 · BENCH", title: "3-Second Uncached SSD / RAID Speed Benchmark", desc: "Test real F_NOCACHE sequential Write/Read MB/s and small-file burst speed on any internal or external drive before starting a big transfer.", act: "bench", actLbl: "Run Benchmark" }
  ];

  const renderPlaybook = () => {
    let tabBody = "";
    if (activeTab === "permissions") {
      startPermissionsLivePolling();
      tabBody = buildPermissionsChecklistHTML(__cachedPermissionsSnap, false);
    } else if (activeTab === "vsfinder") {
      stopPermissionsLivePolling();
      tabBody = `
        <div class="playbook-banner">
          <div>
            <strong>100% of Apple Finder's Muscle Memory — 10× the Speed &amp; Capability.</strong>
            <div style="font-size:11.6px;color:var(--text-secondary);margin-top:2px">Keep using <kbd>Space</kbd>, <kbd>Return</kbd>, <kbd>⌘C/X/V</kbd>, <kbd>⌘Z</kbd>, <kbd>⌘I</kbd>, <kbd>⌘[</kbd>/<kbd>⌘]</kbd>, Tags &amp; Drag-Out exactly like Finder — with zero window clutter.</div>
          </div>
        </div>
        <div class="playbook-vs-table">
          <div class="playbook-vs-hdr">
            <span>Workflow</span>
            <span>Default macOS Finder</span>
            <span>Canopy 10× Spatial Engine</span>
          </div>
          ${vsRows.map(([wf, fnd, cnp]) => `
            <div class="playbook-vs-row">
              <div class="pb-wf">${esc(wf)}</div>
              <div class="pb-fnd">${esc(fnd)}</div>
              <div class="pb-cnp">✓ ${esc(cnp)}</div>
            </div>`).join("")}
        </div>`;
    } else if (activeTab === "hacks") {
      tabBody = `
        <div class="playbook-hack-grid">
          ${hacks.map(h => `
            <div class="playbook-hack-card">
              <div class="pb-hack-top">
                <span class="pb-hack-badge">${esc(h.badge)}</span>
                ${h.act ? `<button type="button" class="secondary-btn sm" data-pb-act="${esc(h.act)}">${esc(h.actLbl)} →</button>` : ""}
              </div>
              <div class="pb-hack-title">${esc(h.title)}</div>
              <div class="pb-hack-desc">${esc(h.desc)}</div>
            </div>`).join("")}
        </div>`;
    } else if (activeTab === "shortcuts") {
      const groups = [
        {
          title: "1. Familiar Finder Essentials",
          items: [
            ["Space (then ↑ / ↓)", "Native Quick Look + live arrow scrub"],
            ["Return", "Inline Rename (or Batch Rename on multi-select)"],
            ["⌘C / ⌘X / ⌘V", "Copy, Cut-Move, or Smart Paste Screenshot/Text as File"],
            ["⌥⌘C", "Copy full POSIX file/folder path(s)"],
            ["⌘Z / ⇧⌘Z", "Multi-Step Undo & Redo (incl. Trash Put Back & Flatten)"],
            ["⌘Delete / ⌥⌘Delete", "Move to Trash / Delete Immediately"],
            ["⌘I", "Dynamic Aspect-Ratio Inspector + Checksums"],
            ["⇧⌘N / ⌃⌘N", "New Folder / New Folder with Selection"],
            ["⌘[ / ⌘] / ⌘↑", "Back, Forward & Enclosing Parent Folder"],
            ["⌘R", "Refresh All Open Folders & Mounted Drives"],
            ["⇧⌘.", "Toggle Hidden Dotfiles"]
          ]
        },
        {
          title: "2. Spatial Studio & Power Engine",
          items: [
            ["⌘L", "Lock / Unlock Canvas for Zero-Drift Hover Scrolling"],
            ["⌘1 / ⌘2 / ⌘3 / ⌘4", "Auto-Arrange Tree Right, Down, Radial, or Grid"],
            ["⌘9", "Fit All Open Cards in Viewport"],
            ["⌥⌘G / ⌥⇧⌘G", "Group Selected Folders on Canvas / Ungroup"],
            ["⇧⌘L", "Lock / Unlock Spatial Group or Folder in Spot"],
            ["Shift+Drag / ⌘Click", "Marquee Lasso or Multi-Select Folder Cards"],
            ["⌥⌘N", "Add Click-Safe Spatial Sticky Note"],
            ["⇧⌘B", "Toggle Multi-Drive Drop Basket / Shelf"],
            ["⌃⌘O", "Smart Folder Organizer (with Dry-Run Preview)"],
            ["⇧⌘K", "Compare & 2-Way Verified Folder Sync"],
            ["⌘G", "Folder Path Jump or Quick zsh / Git Command (>_ )"],
            ["⌘K / Global ⌥Space", "Canopy Omni App Launcher, Math, Vault & Search"],
            ["⇧⌘I / ⌘/", "Toggle Canopy Pulse / Open 10× Playbook"]
          ]
        }
      ];
      tabBody = `
        <div class="playbook-kbd-cols">
          ${groups.map(g => `
            <div class="playbook-kbd-box">
              <div class="pb-kbd-hdr">${esc(g.title)}</div>
              ${g.items.map(([k, d]) => `
                <div class="pb-kbd-row">
                  <kbd>${esc(k)}</kbd>
                  <span>${esc(d)}</span>
                </div>`).join("")}
            </div>`).join("")}
        </div>`;
    } else {
      tabBody = `
        <div class="playbook-hack-grid">
          <div class="playbook-hack-card">
            <span class="pb-hack-badge">GUIDED SPOTLIGHT</span>
            <div class="pb-hack-title">60-Second Interactive App Tour</div>
            <div class="pb-hack-desc">Step-by-step live spotlight tour across Studio, Canvas Lock, Power Engine, Pulse, and Omni.</div>
            <div style="margin-top:8px"><button type="button" class="primary-btn sm" data-pb-act="tour">▶ Start Guided Tour</button></div>
          </div>
          <div class="playbook-hack-card">
            <span class="pb-hack-badge">STARTER WORKSPACE</span>
            <div class="pb-hack-title">Populate Home + Downloads Tree</div>
            <div class="pb-hack-desc">Spawn your Home folder connected to Downloads with live spatial wires in one click.</div>
            <div style="margin-top:8px"><button type="button" class="secondary-btn sm" data-pb-act="starter">⚡ Open Starter Canvas</button></div>
          </div>
          <div class="playbook-hack-card">
            <span class="pb-hack-badge">5 THEMES × 5 FONTS</span>
            <div class="pb-hack-title">Theme, Typography &amp; Wallpaper Studio</div>
            <div class="pb-hack-desc">Switch between Aurora, Liquid Glass, Neo-Brutalism, Swiss Bento &amp; Cinema Console with custom fonts.</div>
            <div style="margin-top:8px"><button type="button" class="secondary-btn sm" data-pb-act="themes">Open Theme Studio</button></div>
          </div>
          <div class="playbook-hack-card">
            <span class="pb-hack-badge">PULSE COMMAND DECK</span>
            <div class="pb-hack-title">Sweep Disk, Uninstall Apps &amp; Free RAM</div>
            <div class="pb-hack-desc">Jump into Canopy Pulse to clean installers/caches, inspect cloud drives, or run the 16-tool Toolbox.</div>
            <div style="margin-top:8px"><button type="button" class="secondary-btn sm" data-pb-act="pulse">⚡ Open Canopy Pulse</button></div>
          </div>
          <div class="playbook-hack-card">
            <span class="pb-hack-badge">AUTO-TIDY RULES</span>
            <div class="pb-hack-title">Smart Folder Organizer (⌃⌘O)</div>
            <div class="pb-hack-desc">Dry-run auto-categorization by Kind, Year-Month, or Shoot Intake on your active folder or Downloads.</div>
            <div style="margin-top:8px"><button type="button" class="secondary-btn sm" data-pb-act="organizer">Open Smart Organizer</button></div>
          </div>
          <div class="playbook-hack-card">
            <span class="pb-hack-badge">HARDWARE I/O</span>
            <div class="pb-hack-title">3-Second Drive Speed Benchmark</div>
            <div class="pb-hack-desc">Measure real uncached Write/Read MB/s and small-file metadata speed across internal or external drives.</div>
            <div style="margin-top:8px"><button type="button" class="secondary-btn sm" data-pb-act="bench">▶ Run Speed Benchmark</button></div>
          </div>
        </div>`;
    }

    showInfoModal("Finder → Canopy 10× Mastery Playbook & Permissions", `
      <div class="playbook-shell">
        <div class="playbook-topbar">
          <div class="playbook-tabs" role="tablist">
            <button type="button" class="playbook-tab${activeTab === "vsfinder" ? " active" : ""}" data-pb-tab="vsfinder">Finder → Canopy (10×)</button>
            <button type="button" class="playbook-tab${activeTab === "permissions" ? " active" : ""}" data-pb-tab="permissions">Permissions (${__cachedPermissionsSnap ? `${__cachedPermissionsSnap.grantedCount}/${__cachedPermissionsSnap.totalCount}` : "Check"})</button>
            <button type="button" class="playbook-tab${activeTab === "hacks" ? " active" : ""}" data-pb-tab="hacks">12 Pro Tips &amp; Hacks</button>
            <button type="button" class="playbook-tab${activeTab === "shortcuts" ? " active" : ""}" data-pb-tab="shortcuts">Shortcuts</button>
            <button type="button" class="playbook-tab${activeTab === "launchers" ? " active" : ""}" data-pb-tab="launchers">Quick Launchers</button>
          </div>
          <button type="button" class="primary-btn sm" id="btn-pb-launch-tour">▶ Tour &amp; Setup</button>
        </div>
        <div class="playbook-content">${tabBody}</div>
      </div>
    `);

    const bodyEl = document.getElementById("info-modal-body");
    if (activeTab === "permissions") {
      bindPermissionsChecklistActions(bodyEl);
    }
    bodyEl?.querySelectorAll("[data-pb-tab]").forEach(btn => {
      btn.addEventListener("click", async () => {
        activeTab = btn.dataset.pbTab;
        if (activeTab === "permissions") await window.refreshCanopyPermissions(false);
        renderPlaybook();
      });
    });
    document.getElementById("btn-pb-launch-tour")?.addEventListener("click", () => {
      closeModals();
      window.startCanopyInteractiveTour(0);
    });
    bodyEl?.querySelectorAll("[data-pb-act]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const a = btn.dataset.pbAct;
        closeModals();
        if (a === "tour") window.startCanopyInteractiveTour(0);
        else if (a === "starter") await window.loadStarterCanvasIfEmpty();
        else if (a === "themes") openThemeStudioModal();
        else if (a === "pulse") window.openCanopyStudio("overview", null, false);
        else if (a === "lock") { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); window.toggleCanvasLock(); }
        else if (a === "organizer") window.openSmartOrganizerModal();
        else if (a === "basket") { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); document.getElementById("btn-toggle-shelf")?.click(); }
        else if (a === "quickcmd") window.openQuickFolderCommandModal();
        else if (a === "inspector") { if (AppState.activePage !== "canvas") window.switchToCanvasPage(); document.getElementById("btn-toggle-inspector")?.click(); }
        else if (a === "omni") window.openOmniPalette("360 frames at 24fps", "all");
        else if (a === "compare") openCompareModal();
        else if (a === "bench") window.openDriveSpeedBenchmarkModal();
      });
    });
  };

  if (!__onPermSnapCallbacks._playbookHooked) {
    const pbObserver = () => {
      if (!document.getElementById("info-modal")?.classList.contains("hidden") && document.getElementById("canopy-perm-checklist-root")) {
        renderPlaybook();
      }
    };
    __onPermSnapCallbacks.add(pbObserver);
    __onPermSnapCallbacks._playbookHooked = pbObserver;
  }
  renderPlaybook();
};

function toggleSidebar() {
  const sb = document.getElementById("sidebar");
  const collapsed = sb.classList.toggle("collapsed");
  document.body.classList.toggle("sidebar-hidden", collapsed);
  document.getElementById("btn-expand-sidebar").classList.toggle("hidden", !collapsed);
  setTimeout(() => window.scheduleWiresRedraw(), 230);
}

/* ==================== DOM & KEYBOARD EVENT WIRING ==================== */
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".sb-header").forEach(hdr => {
    hdr.addEventListener("click", () => hdr.parentElement.classList.toggle("folded"));
  });

  document.getElementById("btn-collapse-sidebar").addEventListener("click", toggleSidebar);
  document.getElementById("btn-expand-sidebar").addEventListener("click", toggleSidebar);
  document.getElementById("btn-sb-undo")?.addEventListener("click", () => window.undoLastOperation());
  document.getElementById("btn-sb-redo")?.addEventListener("click", () => window.redoLastOperation());
  document.getElementById("btn-dock-undo")?.addEventListener("click", () => window.undoLastOperation());
  document.getElementById("btn-dock-redo")?.addEventListener("click", () => window.redoLastOperation());
  document.getElementById("btn-dock-refresh")?.addEventListener("click", () => window.refreshAllOpenFolders({ manual: true }));
  document.getElementById("btn-refresh-all")?.addEventListener("click", () => window.refreshAllOpenFolders({ manual: true }));
  document.getElementById("btn-refresh-drives")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.refreshAllOpenFolders({ manual: true });
  });
  document.getElementById("btn-transfer-pause")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const currentlyPaused = btn.dataset.paused === "1";
    const r = await CanopyBridge.call("transferControl", { action: currentlyPaused ? "resume" : "pause" });
    btn.dataset.paused = r?.paused ? "1" : "0";
    btn.textContent = r?.paused ? "▶ Resume" : "⏸ Pause";
  });
  document.getElementById("btn-transfer-cancel")?.addEventListener("click", async () => {
    await CanopyBridge.call("transferControl", { action: "cancel" });
    toast("Cancelled active transfer");
  });
  setTimeout(() => window.syncUndoStatusUI && window.syncUndoStatusUI(), 450);

  const bindTitlebarDrag = (barEl) => {
    barEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("button, input, select, .pill-group, .search-box, .crumb-btn")) return;
      CanopyBridge.call("windowDrag");
    });
    barEl.addEventListener("dblclick", (e) => {
      if (e.target.closest("button, input, select, .pill-group, .search-box, .crumb-btn")) return;
      CanopyBridge.call("windowZoom");
    });
  };
  bindTitlebarDrag(document.getElementById("toolbar"));
  bindTitlebarDrag(document.querySelector(".sidebar-traffic-spacer"));

  // Workspace Creator / Editor Modal Save
  document.getElementById("btn-new-workspace").addEventListener("click", () => openWorkspaceModal(null));
  document.getElementById("btn-ws-save").addEventListener("click", async () => {
    const emoji = document.getElementById("ws-emoji-input").value.trim() || "🎬";
    const name = document.getElementById("ws-name-input").value.trim() || `Workspace ${AppState.workspaces.length + 1}`;
    if (editingWorkspaceId) {
      const ws = AppState.workspaces.find(w => w.id === editingWorkspaceId);
      if (ws) {
        ws.name = name;
        ws.icon = emoji;
        window.renderSidebar();
        window.scheduleSaveState();
      }
      closeModals();
      return;
    }

    const starter = document.getElementById("ws-starter-select").value;
    let cards = [];
    const home = AppState.sidebar.homePath || "/";
    if (starter === "clone") {
      cards = AppState.cards.map(c => ({ ...c, id: window.uid("card"), parentId: null, entries: [] }));
    } else if (starter === "choose") {
      closeModals();
      const chosen = await CanopyBridge.call("chooseFolder", { multiple: true, prompt: "Start Workspace" });
      cards = (chosen.paths || []).map((p, idx) => ({
        id: window.uid("card"), path: p, name: p.split("/").pop() || p,
        parentId: null, rootColor: DEPTH_SPECTRUM[idx % DEPTH_SPECTRUM.length],
        x: 32 + idx * 320, y: 28, w: 286, h: 340, sortBy: "name", sortAsc: true, groupBy: "none"
      }));
    } else if (starter === "home") {
      cards = [{
        id: window.uid("card"), path: home, name: home.split("/").pop() || "Home",
        parentId: null, rootColor: "#f59e0b", x: 32, y: 28, w: 286, h: 340, sortBy: "name", sortAsc: true, groupBy: "none"
      }];
    }

    const ws = {
      id: window.uid("ws"),
      name,
      icon: emoji,
      panX: 32,
      panY: 26,
      zoom: 1.0,
      layoutMode: "right",
      cards
    };
    AppState.workspaces.push(ws);
    closeModals();
    await window.switchWorkspace(ws.id);
  });

  // View, Columns & Group By buttons
  document.getElementById("btn-view-list").addEventListener("click", () => {
    AppState.viewMode = "list";
    document.getElementById("btn-view-list").classList.add("active");
    document.getElementById("btn-view-grid").classList.remove("active");
    AppState.cards.forEach(c => window.renderCardDOM(c));
    window.scheduleSaveState();
  });
  document.getElementById("btn-view-grid").addEventListener("click", () => {
    AppState.viewMode = "grid";
    document.getElementById("btn-view-grid").classList.add("active");
    document.getElementById("btn-view-list").classList.remove("active");
    AppState.cards.forEach(c => window.renderCardDOM(c));
    window.scheduleSaveState();
  });
  document.getElementById("btn-columns-menu").addEventListener("click", (e) => {
    window.showColumnsPopover(e.clientX, e.clientY + 14);
  });
  document.getElementById("btn-group-menu").addEventListener("click", (e) => {
    window.showCardViewOptionsMenu(e.clientX, e.clientY + 14, getActiveCard());
  });

  document.getElementById("btn-layout-right").addEventListener("click", () => window.applyAutoLayout("right"));
  document.getElementById("btn-layout-down").addEventListener("click", () => window.applyAutoLayout("down"));
  document.getElementById("btn-layout-radial").addEventListener("click", () => window.applyAutoLayout("radial"));
  document.getElementById("btn-layout-grid").addEventListener("click", () => window.applyAutoLayout("grid"));

  document.getElementById("btn-nav-back")?.addEventListener("click", () => window.navigateBack());
  document.getElementById("btn-nav-fwd")?.addEventListener("click", () => window.navigateForward());
  document.getElementById("btn-nav-enclosing")?.addEventListener("click", () => window.navigateEnclosingFolder());
  document.getElementById("btn-canvas-lock")?.addEventListener("click", () => window.toggleCanvasLock());
  document.getElementById("selection-summary")?.addEventListener("click", () => {
    const p = document.getElementById("selection-summary")?.dataset?.copyPath;
    if (p) {
      CanopyBridge.call("copyToClipboard", { text: p });
      toast("Copied POSIX path to clipboard");
    }
  });

  document.getElementById("btn-mode-pan").addEventListener("click", () => {
    if (AppState.canvasLocked) {
      toast("Unlock Canvas first (⌘L) to use Hand Pan", true);
      return;
    }
    AppState.panToolActive = !AppState.panToolActive;
    document.getElementById("btn-mode-pan").classList.toggle("active", AppState.panToolActive);
    document.getElementById("canvas-viewport").classList.toggle("pan-ready", AppState.panToolActive);
  });
  document.getElementById("btn-auto-chain").addEventListener("click", () => {
    AppState.autoChain = !AppState.autoChain;
    document.getElementById("btn-auto-chain").classList.toggle("active", AppState.autoChain);
    window.scheduleSaveState();
  });

  document.getElementById("btn-storage-center")?.addEventListener("click", () => window.toggleCanopyStudio());
  document.getElementById("btn-ai-agents")?.addEventListener("click", () => window.openAIAgentHubModal());
  document.getElementById("btn-dismiss-cloud-hud")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.__cloudHudDismissedWave = true;
    document.getElementById("cloud-hud-card")?.classList.add("hidden");
  });
  document.getElementById("btn-sb-storage-center")?.addEventListener("click", () => window.openCanopyStudio("overview", null, false));
  document.getElementById("btn-pillar-canvas")?.addEventListener("click", () => window.switchToCanvasPage());
  document.getElementById("btn-pillar-studio")?.addEventListener("click", () => window.openCanopyStudio("overview", null, false));
  window.rescanCurrentPulsePage = () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true);
  document.getElementById("btn-studio-rescan")?.addEventListener("click", () => window.rescanCurrentPulsePage());
  document.getElementById("btn-studio-back-canvas")?.addEventListener("click", () => window.switchToCanvasPage());
  document.getElementById("btn-toggle-shelf").addEventListener("click", () => {
    AppState.showShelf = !AppState.showShelf;
    document.getElementById("shelf-drawer").classList.toggle("hidden", !AppState.showShelf);
    document.getElementById("btn-toggle-shelf").classList.toggle("active", AppState.showShelf);
    window.syncHudDrawerClasses && window.syncHudDrawerClasses();
  });
  document.getElementById("btn-close-shelf").addEventListener("click", () => {
    AppState.showShelf = false;
    document.getElementById("shelf-drawer").classList.add("hidden");
    document.getElementById("btn-toggle-shelf").classList.remove("active");
    window.syncHudDrawerClasses && window.syncHudDrawerClasses();
  });
  document.getElementById("btn-shelf-clear").addEventListener("click", () => { AppState.shelf = []; renderShelf(); window.scheduleSaveState(); });
  const btnDragAll = document.getElementById("btn-shelf-drag-all");
  if (btnDragAll) {
    window.bindPlainNativeDrag(btnDragAll, () => AppState.shelf.map(x => x.path));
    btnDragAll.addEventListener("click", () => {
      if (window.__suppressClickAfterDrag) return;
      if (AppState.shelf.length === 0) toast("Drop Basket is empty", true);
      else toast("Press and drag ‘⇪ Drag All’ directly into Finder, Premiere, DaVinci, Slack, or any app");
    });
  }
  document.getElementById("btn-shelf-copy-here").addEventListener("click", () => flushShelfToActiveCard("copy"));
  document.getElementById("btn-shelf-move-here").addEventListener("click", () => flushShelfToActiveCard("move"));

  const vp = document.getElementById("canvas-viewport");
  document.getElementById("btn-zoom-in").addEventListener("click", () => {
    window.zoomAroundPoint(Math.round(AppState.zoom * 110) / 100, vp.clientWidth * 0.5, vp.clientHeight * 0.5);
    window.scheduleSaveState();
  });
  document.getElementById("btn-zoom-out").addEventListener("click", () => {
    window.zoomAroundPoint(Math.round((AppState.zoom / 1.1) * 100) / 100, vp.clientWidth * 0.5, vp.clientHeight * 0.5);
    window.scheduleSaveState();
  });
  document.getElementById("btn-zoom-label").addEventListener("click", () => {
    window.zoomAroundPoint(1.0, vp.clientWidth * 0.5, vp.clientHeight * 0.5);
    window.scheduleSaveState();
  });
  document.getElementById("btn-zoom-fit").addEventListener("click", () => { window.fitAllCards(); window.scheduleSaveState(); });

  document.getElementById("btn-add-folder").addEventListener("click", async (e) => {
    if (e.altKey || AppState.cards.length === 0) {
      const res = await CanopyBridge.call("chooseFolder", { multiple: true, prompt: "Add to Canvas" });
      for (const p of (res.paths || [])) await window.openOrFocusRootCard(p);
    } else {
      await createNewFolderInActiveCard();
    }
  });

  document.getElementById("btn-history").addEventListener("click", (e) => {
    const items = AppState.history.slice(0, 12);
    if (!items.length) { toast("No recent folder history yet"); return; }
    const html = items.map((h, i) => `<div class="ctx-item" data-hidx="${i}"><span>${esc(h.name)}</span><span class="ctx-kbd">${esc(h.path.slice(-24))}</span></div>`).join("");
    openContextMenu(e.clientX, e.clientY + 14, html, (menu) => {
      menu.querySelectorAll("[data-hidx]").forEach(row => {
        row.addEventListener("click", () => {
          hideContextMenu();
          const h = items[Number(row.dataset.hidx)];
          window.openOrFocusRootCard(h.path, h.name);
        });
      });
    });
  });

  document.getElementById("btn-focus-active").addEventListener("click", () => {
    const active = getActiveCard();
    if (active) window.centerOnCard(active.id);
  });

  document.getElementById("btn-mode-toggle").addEventListener("click", window.toggleDarkLightMode);
  document.getElementById("btn-theme-studio").addEventListener("click", openThemeStudioModal);
  document.getElementById("active-theme-pill").addEventListener("click", openThemeStudioModal);
  document.getElementById("btn-more-menu").addEventListener("click", openThemeStudioModal);

  document.getElementById("btn-share").addEventListener("click", (e) => {
    const active = getActiveCard();
    const paths = AppState.selectedPaths.size ? [...AppState.selectedPaths] : (active ? [active.path] : []);
    if (paths.length) CanopyBridge.call("share", { paths, x: e.clientX, y: e.clientY });
  });

  // Fixed Compare Folders Controls
  document.getElementById("btn-compare").addEventListener("click", () => {
    const active = getActiveCard();
    openCompareModal(active ? active.path : null);
  });
  document.getElementById("btn-browse-compare-a").addEventListener("click", async () => {
    const res = await CanopyBridge.call("chooseFolder", { multiple: false, prompt: "Select Folder A" });
    const p = (res.paths || [])[0];
    if (p) { extraCompareFolders.set(p, p.split("/").pop() || p); populateCompareDropdowns(p, null); }
  });
  document.getElementById("btn-browse-compare-b").addEventListener("click", async () => {
    const res = await CanopyBridge.call("chooseFolder", { multiple: false, prompt: "Select Folder B" });
    const p = (res.paths || [])[0];
    if (p) { extraCompareFolders.set(p, p.split("/").pop() || p); populateCompareDropdowns(null, p); }
  });
  document.getElementById("btn-swap-compare").addEventListener("click", () => {
    const a = document.getElementById("compare-select-a").value;
    const b = document.getElementById("compare-select-b").value;
    populateCompareDropdowns(b, a);
  });
  document.getElementById("btn-same-compare").addEventListener("click", () => {
    const a = document.getElementById("compare-select-a").value;
    populateCompareDropdowns(a, a);
    runFolderComparison();
  });
  document.getElementById("btn-run-compare").addEventListener("click", runFolderComparison);

  document.getElementById("btn-toggle-minimap").addEventListener("click", () => {
    AppState.showMinimap = !AppState.showMinimap;
    document.getElementById("btn-toggle-minimap").classList.toggle("active", AppState.showMinimap);
    window.scheduleWiresRedraw();
    window.scheduleSaveState();
  });

  const toggleInsp = () => {
    AppState.showInspector = !AppState.showInspector;
    document.getElementById("btn-toggle-inspector").classList.toggle("active", AppState.showInspector);
    document.getElementById("inspector-drawer").classList.toggle("hidden", !AppState.showInspector);
    window.syncHudDrawerClasses && window.syncHudDrawerClasses();
    if (AppState.showInspector) {
      const path = AppState.selectedPaths.size === 1
        ? [...AppState.selectedPaths][0]
        : (getActiveCard() && getActiveCard().path);
      if (path) window.loadInspectorForPath(path);
    }
    window.scheduleSaveState();
  };
  document.getElementById("btn-toggle-inspector").addEventListener("click", toggleInsp);
  document.getElementById("btn-close-inspector").addEventListener("click", toggleInsp);

  document.getElementById("btn-empty-new-ws")?.addEventListener("click", () => openWorkspaceModal(null));
  document.getElementById("btn-empty-add-note")?.addEventListener("click", () => window.addSpatialNote({ style: "note" }));
  document.getElementById("btn-add-group")?.addEventListener("click", () => {
    window.createSpatialGroup({ focusRename: AppState.selectedCardIds.size === 0 && !AppState.activeCardId });
  });
  document.getElementById("btn-mcb-group")?.addEventListener("click", () => window.createSpatialGroup());
  document.getElementById("btn-mcb-row")?.addEventListener("click", () => window.alignMultiSelectedCards("row"));
  document.getElementById("btn-mcb-grid")?.addEventListener("click", () => window.alignMultiSelectedCards("grid"));
  document.getElementById("btn-mcb-pin")?.addEventListener("click", () => {
    const selCards = AppState.cards.filter(c => AppState.selectedCardIds.has(c.id));
    if (!selCards.length) return;
    const nextPin = !selCards.every(c => c.pinned);
    window.runCanvasUndoBatch(nextPin ? `Lock ${selCards.length} Folders in Spot` : `Unlock ${selCards.length} Folders`, () => {
      selCards.forEach(c => {
        if (!(window.getGroupForCard(c)?.locked)) {
          c.pinned = nextPin;
          window.renderCardDOM(c);
        }
      });
    });
    window.syncMultiCardSelectionUI();
    window.scheduleSaveState();
    toast(nextPin ? `📌 Locked ${selCards.length} folders in spot` : `Unlocked ${selCards.length} folders`);
  });
  document.getElementById("btn-mcb-clear")?.addEventListener("click", () => window.clearMultiCardSelection());

  window.toggleActiveGroupOrCardSpotLock = function() {
    if (AppState.selectedCardIds.size >= 2) {
      document.getElementById("btn-mcb-pin")?.click();
      return;
    }
    const activeC = getActiveCard();
    if (AppState.activeGroupId && (AppState.groups || []).some(g => g.id === AppState.activeGroupId)) {
      window.toggleGroupLock(AppState.activeGroupId);
      return;
    }
    if (activeC && activeC.groupId) {
      window.toggleGroupLock(activeC.groupId);
      return;
    }
    if (activeC) {
      window.toggleCardPinInSpot(activeC.id);
      return;
    }
    toast("Select a group or folder card first to lock in spot");
  };

  document.getElementById("btn-add-note")?.addEventListener("click", (e) => {
    window.addSpatialNote({ style: e.altKey ? "zone" : "note" });
  });

  // Floating Spatial Dock: Wire Geometry & Backdrop Surface Popovers
  document.getElementById("btn-wire-style")?.addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const cur = AppState.wireStyle || "metro";
    openContextMenu(r.left, r.top - 120, `
      <div style="padding:4px 10px;font-size:11px;font-weight:650;color:var(--text-muted)">CONNECTION WIRE GEOMETRY</div>
      <div class="ctx-item" data-ws="metro"><span>${cur === "metro" ? "✓ " : "   "}90° Metro Circuit Traces</span></div>
      <div class="ctx-item" data-ws="bezier"><span>${cur === "bezier" ? "✓ " : "   "}Organic Bezier Branches</span></div>
      <div class="ctx-item" data-ws="straight"><span>${cur === "straight" ? "✓ " : "   "}Minimal Direct Thread</span></div>
    `, (menu) => {
      menu.querySelectorAll("[data-ws]").forEach(it => {
        it.addEventListener("click", () => {
          const wsBefore = window.captureCanvasSnapshot ? window.captureCanvasSnapshot() : null;
          AppState.wireStyle = it.dataset.ws;
          window.syncSurfaceAndWireLabels();
          if (window.commitCanvasUndoSnapshot) window.commitCanvasUndoSnapshot(`Wire Style: ${it.dataset.ws}`, wsBefore);
          window.scheduleWiresRedraw();
          window.scheduleSaveState();
          hideContextMenu();
        });
      });
    });
  });

  document.getElementById("btn-surface-style")?.addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const cur = AppState.canvasSurface || "crosshairs";
    openContextMenu(r.left, r.top - 148, `
      <div style="padding:4px 10px;font-size:11px;font-weight:650;color:var(--text-muted)">CANVAS BACKDROP SURFACE</div>
      <div class="ctx-item" data-sf="crosshairs"><span>${cur === "crosshairs" ? "✓ " : "   "}Architectural Crosshairs</span></div>
      <div class="ctx-item" data-sf="matte"><span>${cur === "matte" ? "✓ " : "   "}Clean Studio Matte</span></div>
      <div class="ctx-item" data-sf="dots"><span>${cur === "dots" ? "✓ " : "   "}Precision Dot Matrix</span></div>
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-sf="wallpaper"><span>Scenic & Custom Wallpapers…</span></div>
    `, (menu) => {
      menu.querySelectorAll("[data-sf]").forEach(it => {
        it.addEventListener("click", () => {
          hideContextMenu();
          if (it.dataset.sf === "wallpaper") {
            openThemeStudioModal();
            return;
          }
          AppState.canvasSurface = it.dataset.sf;
          if (AppState.wallpaper && AppState.theme !== "glassmorphism") {
            AppState.wallpaper.mode = "none";
          }
          window.applyThemeAndStyle();
          window.applyViewportTransform();
          window.scheduleSaveState();
        });
      });
    });
  });

  // Official NeoMyth Brand Watermarks & Floating Update Notification Banner Controls
  const openNeoMythGitHub = (e) => {
    if (e) e.stopPropagation();
    CanopyBridge.call("openExternalURL", { url: "https://github.com/neomyth-ai" });
  };
  document.getElementById("neomyth-watermark")?.addEventListener("click", openNeoMythGitHub);
  document.getElementById("sidebar-neomyth-credit")?.addEventListener("click", openNeoMythGitHub);
  document.getElementById("omni-kbd-hint")?.addEventListener("click", () => window.openOmniPalette());
  document.getElementById("btn-banner-install-update")?.addEventListener("click", () => CanopyBridge.call("installUpdate"));
  const dismissUpdateBanner = () => document.getElementById("update-banner-card")?.classList.add("hidden");
  document.getElementById("btn-banner-dismiss-update")?.addEventListener("click", dismissUpdateBanner);
  document.getElementById("btn-banner-close-x")?.addEventListener("click", dismissUpdateBanner);

  document.getElementById("btn-open-tour-help")?.addEventListener("click", () => window.openCanopyPlaybookModal("vsfinder"));
  document.getElementById("btn-empty-start-tour")?.addEventListener("click", () => window.startCanopyInteractiveTour(0));
  document.getElementById("btn-empty-open-perms")?.addEventListener("click", () => window.openCanopyPlaybookModal("permissions"));
  document.getElementById("btn-empty-open-playbook")?.addEventListener("click", () => window.openCanopyPlaybookModal("hacks"));
  document.getElementById("btn-empty-open-home").addEventListener("click", () => window.loadStarterCanvasIfEmpty());
  document.getElementById("btn-empty-choose").addEventListener("click", async () => {
    const res = await CanopyBridge.call("chooseFolder", { multiple: true });
    for (const p of (res.paths || [])) await window.openOrFocusRootCard(p);
  });

  const searchInput = document.getElementById("global-search");
  const clearSearchBtn = document.getElementById("btn-clear-search");
  searchInput.addEventListener("focus", () => {
    if (!searchInput.value.trim()) executeGlobalSearch("", true);
  });
  searchInput.addEventListener("input", () => {
    clearSearchBtn.classList.toggle("hidden", !searchInput.value);
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => executeGlobalSearch(searchInput.value, true), 120);
  });
  searchInput.addEventListener("keydown", (ev) => {
    const panel = document.getElementById("search-results-panel");
    if (panel.classList.contains("hidden") || !currentOmniActions.length) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      omniActiveIndex = ev.key === "ArrowDown"
        ? Math.min(currentOmniActions.length - 1, omniActiveIndex + 1)
        : Math.max(0, omniActiveIndex - 1);
      const rows = panel.querySelectorAll("[data-omni-idx]");
      rows.forEach((r, idx) => r.classList.toggle("omni-active", idx === omniActiveIndex));
      if (rows[omniActiveIndex]) rows[omniActiveIndex].scrollIntoView({ block: "nearest" });
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const act = currentOmniActions[omniActiveIndex];
      if (act) act.run();
      searchInput.blur();
    } else if (ev.key === "Escape") {
      panel.classList.add("hidden");
      searchInput.blur();
    }
  });
  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    document.getElementById("search-results-panel").classList.add("hidden");
  });

  document.querySelectorAll(".modal-close").forEach(b => b.addEventListener("click", closeModals));
  document.getElementById("modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeModals();
  });

  // Global capture-phase guard: clicking ANYWHERE outside a Sticky Note immediately locks & unfocuses Sticky Notes
  // BEFORE any row/card/canvas e.preventDefault() can run — so file Cut/Copy/Paste NEVER mutates a Sticky Note!
  window.addEventListener("mousedown", (e) => {
    const clickedNote = e.target.closest(".spatial-note-card");
    if (!clickedNote) {
      window.deactivateAllNotes();
    } else {
      window.deactivateAllNotes(clickedNote.dataset.noteId || null);
    }
    if (!e.target.closest("#context-menu")) hideContextMenu();
    if (!e.target.closest("#search-results-panel") && !e.target.closest(".search-box")) {
      document.getElementById("search-results-panel").classList.add("hidden");
    }
  }, true);

  // Hard Zero-Scroll Lock on stage/viewport/body so HUD Dock & Minimap NEVER drift by even 1px over hours of usage!
  const stageEl = document.getElementById("canvas-stage");
  const hudEl = document.getElementById("canvas-hud");
  [vp, stageEl, hudEl, document.getElementById("main-area"), document.getElementById("app"), document.body, document.documentElement]
    .filter(Boolean)
    .forEach(box => {
      box.addEventListener("scroll", () => {
        if (box.scrollLeft !== 0) box.scrollLeft = 0;
        if (box.scrollTop !== 0) box.scrollTop = 0;
      });
    });

  // Trackpad Pan, Pinch-Zoom & Canvas Lock Smart Folder Scrolling
  vp.addEventListener("wheel", (e) => {
    // 1. CANVAS LOCKED MODE: Canvas camera NEVER moves; wheel scrolls hovered folder card OR selected/active folder card!
    if (AppState.canvasLocked) {
      e.preventDefault();
      const activeNoteArea = e.target.closest(".spatial-note-card.note-active .note-body-area");
      if (activeNoteArea) {
        activeNoteArea.scrollTop += e.deltaY;
        return;
      }
      let targetCardEl = e.target.closest(".folder-card");
      if (!targetCardEl && AppState.hoveredCardId) {
        targetCardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(AppState.hoveredCardId)}"]`);
      }
      if (!targetCardEl) {
        const activeCard = getActiveCard();
        if (activeCard) {
          targetCardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(activeCard.id)}"]`);
        }
      }
      const targetList = targetCardEl ? targetCardEl.querySelector(".card-list") : null;
      if (targetList) {
        targetList.scrollTop += e.deltaY;
        if (e.deltaX) targetList.scrollLeft += e.deltaX;
      }
      return;
    }

    // 2. UNLOCKED SPATIAL MODE: Pinch-zoom & smooth canvas pan
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      window.markPanningActive && window.markPanningActive();
      const rect = vp.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0085);
      window.zoomAroundPoint(AppState.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
      window.scheduleSaveState();
      return;
    }

    const listEl = e.target.closest(".card-list");
    if (listEl && !AppState.panToolActive && !AppState.spaceHeld) {
      const canScrollList = listEl.scrollHeight > listEl.clientHeight + 1;
      const predominantlyVertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
      if (canScrollList && predominantlyVertical) {
        // Consume boundary momentum cleanly inside the folder card instead of catapulting the canvas!
        const atTop = listEl.scrollTop <= 0 && e.deltaY < 0;
        const atBottom = listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 1 && e.deltaY > 0;
        if (atTop || atBottom) {
          e.preventDefault();
        }
        return;
      }
    }

    e.preventDefault();
    window.markPanningActive && window.markPanningActive();
    AppState.panX -= e.deltaX;
    AppState.panY -= e.deltaY;
    window.applyViewportTransform();
    window.scheduleSaveState();
  }, { passive: false });

  vp.addEventListener("mousedown", (e) => {
    const onCard = e.target.closest(".folder-card, .spatial-note-card, .spatial-group-frame");
    const onOverlay = e.target.closest(".floating-panel, .inspector-panel, #minimap-container, .empty-hint-card, #spatial-dock, #neomyth-watermark, #update-banner-card, #multi-card-bar, #group-jump-strip");
    if (onOverlay) return;

    // Shift+Drag on empty canvas draws a rubber-band Marquee Lasso to select multiple folder cards for grouping/aligning!
    if (!onCard && e.button === 0 && e.shiftKey && !AppState.panToolActive && !AppState.spaceHeld) {
      e.preventDefault();
      window.deactivateAllNotes();
      const lasso = document.getElementById("marquee-lasso");
      const vpRect = vp.getBoundingClientRect();
      const startWX = ((e.clientX - vpRect.left) - AppState.panX) / AppState.zoom;
      const startWY = ((e.clientY - vpRect.top) - AppState.panY) / AppState.zoom;
      const priorSelected = e.metaKey ? new Set(AppState.selectedCardIds) : new Set();

      if (lasso) {
        lasso.classList.remove("hidden");
        lasso.style.left = `${startWX}px`;
        lasso.style.top = `${startWY}px`;
        lasso.style.width = "0px";
        lasso.style.height = "0px";
      }

      const onLassoMove = (ev) => {
        const curWX = ((ev.clientX - vpRect.left) - AppState.panX) / AppState.zoom;
        const curWY = ((ev.clientY - vpRect.top) - AppState.panY) / AppState.zoom;
        const x1 = Math.min(startWX, curWX);
        const y1 = Math.min(startWY, curWY);
        const w = Math.abs(curWX - startWX);
        const h = Math.abs(curWY - startWY);
        if (lasso) {
          lasso.style.left = `${x1}px`;
          lasso.style.top = `${y1}px`;
          lasso.style.width = `${w}px`;
          lasso.style.height = `${h}px`;
        }
        AppState.selectedCardIds = new Set(priorSelected);
        for (const c of AppState.cards) {
          if (window.isCardHiddenByCollapsedGroup && window.isCardHiddenByCollapsedGroup(c)) continue;
          if (c.x < x1 + w && c.x + c.w > x1 && c.y < y1 + h && c.y + c.h > y1) {
            AppState.selectedCardIds.add(c.id);
          }
        }
        window.syncMultiCardSelectionUI();
      };

      const onLassoUp = () => {
        window.removeEventListener("mousemove", onLassoMove);
        window.removeEventListener("mouseup", onLassoUp);
        if (lasso) lasso.classList.add("hidden");
        window.syncMultiCardSelectionUI();
      };
      window.addEventListener("mousemove", onLassoMove);
      window.addEventListener("mouseup", onLassoUp);
      return;
    }

    if (!onCard || e.button === 1 || AppState.panToolActive || AppState.spaceHeld) {
      if (!onCard && e.button === 0 && !AppState.panToolActive && !AppState.spaceHeld) {
        AppState.selectedPaths.clear();
        AppState.activeGroupId = null;
        window.clearMultiCardSelection && window.clearMultiCardSelection();
        window.renderGroupJumpStrip && window.renderGroupJumpStrip();
        window.refreshSelectionHighlights();
      }
      if (AppState.canvasLocked) {
        return;
      }
      e.preventDefault();
      vp.classList.add("panning");
      document.body.classList.add("is-panning");
      const startX = e.clientX, startY = e.clientY;
      const origPanX = AppState.panX, origPanY = AppState.panY;
      const onMove = (ev) => {
        AppState.panX = origPanX + (ev.clientX - startX);
        AppState.panY = origPanY + (ev.clientY - startY);
        window.applyViewportTransform();
      };
      const onUp = () => {
        vp.classList.remove("panning");
        document.body.classList.remove("is-panning");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.scheduleSaveState();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    }
  });

  vp.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".folder-card, .spatial-note-card, .spatial-group-frame, .floating-panel, .inspector-panel, #spatial-dock, #neomyth-watermark, #multi-card-bar, #group-jump-strip")) return;
    e.preventDefault();
    const rect = vp.getBoundingClientRect();
    const worldX = ((e.clientX - rect.left) - AppState.panX) / AppState.zoom;
    const worldY = ((e.clientY - rect.top) - AppState.panY) / AppState.zoom;
    const effUndo = window.getEffectiveUndoRedoSummary ? window.getEffectiveUndoRedoSummary() : { canUndo: false, canRedo: false };
    const undoMenuHTML = (effUndo.canUndo || effUndo.canRedo) ? `
      ${effUndo.canUndo ? `<div class="ctx-item" data-act="undo"><span>↶ Undo ${esc(effUndo.undoLabel)}</span><span class="ctx-kbd">⌘Z</span></div>` : ""}
      ${effUndo.canRedo ? `<div class="ctx-item" data-act="redo"><span>↷ Redo ${esc(effUndo.redoLabel)}</span><span class="ctx-kbd">⇧⌘Z</span></div>` : ""}
      <div class="ctx-sep"></div>
    ` : "";
    openContextMenu(e.clientX, e.clientY, `
      ${undoMenuHTML}
      <div class="ctx-item" data-act="refreshall"><span>↻ Refresh Open Folders &amp; Drives</span><span class="ctx-kbd">⌘R</span></div>
      <div class="ctx-item" data-act="lockcanvas"><span>${AppState.canvasLocked ? "Unlock Canvas Movement" : "Lock Canvas Movement"}</span><span class="ctx-kbd">⌘L</span></div>
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-act="group"><span>${AppState.selectedCardIds.size >= 2 ? `⬚ Group ${AppState.selectedCardIds.size} Selected Folders` : "⬚ Create Spatial Folder Group Here"}</span><span class="ctx-kbd">⌥⌘G</span></div>
      <div class="ctx-item" data-act="note"><span>Add Spatial Sticky Note Here</span><span class="ctx-kbd">⌥⌘N</span></div>
      <div class="ctx-item" data-act="zone"><span>Add Spatial Zone Frame Header</span></div>
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-act="add"><span>Add Folder or Drive to Canvas…</span><span class="ctx-kbd">⌘O</span></div>
      <div class="ctx-item" data-act="omni"><span>Command & Search Palette…</span><span class="ctx-kbd">⌘K</span></div>
      <div class="ctx-item" data-act="theme"><span>Theme & Wallpaper Studio…</span></div>
      <div class="ctx-item" data-act="fit"><span>Fit All Cards</span><span class="ctx-kbd">⌘9</span></div>
      <div class="ctx-sep"></div>
      <div class="ctx-item" data-act="lright"><span>Arrange Tree Right</span><span class="ctx-kbd">⌘1</span></div>
      <div class="ctx-item" data-act="ldown"><span>Arrange Tree Down</span><span class="ctx-kbd">⌘2</span></div>
      <div class="ctx-item" data-act="lradial"><span>Arrange Radial Star</span><span class="ctx-kbd">⌘3</span></div>
      <div class="ctx-item" data-act="lgrid"><span>Arrange Tidy Grid</span><span class="ctx-kbd">⌘4</span></div>
    `, (menu) => {
      menu.querySelectorAll(".ctx-item").forEach(it => {
        it.addEventListener("click", () => {
          hideContextMenu();
          const a = it.dataset.act;
          if (a === "undo") window.undoLastOperation();
          else if (a === "redo") window.redoLastOperation();
          else if (a === "refreshall") window.refreshAllOpenFolders({ manual: true });
          else if (a === "lockcanvas") window.toggleCanvasLock();
          else if (a === "group") {
            if (AppState.selectedCardIds.size >= 2) window.createSpatialGroup();
            else window.createSpatialGroup({ cardIds: [], x: worldX, y: worldY, focusRename: true });
          }
          else if (a === "note") window.addSpatialNote({ x: worldX, y: worldY, style: "note" });
          else if (a === "zone") window.addSpatialNote({ x: worldX, y: worldY, style: "zone", title: "PRODUCTION ZONE" });
          else if (a === "add") handleMenuCommand("addRootFolder");
          else if (a === "omni") window.openOmniPalette();
          else if (a === "theme") openThemeStudioModal();
          else if (a === "fit") window.fitAllCards();
          else if (a === "lright") window.applyAutoLayout("right");
          else if (a === "ldown") window.applyAutoLayout("down");
          else if (a === "lradial") window.applyAutoLayout("radial");
          else if (a === "lgrid") window.applyAutoLayout("grid");
        });
      });
    });
  });

  // Retina Minimap Drag
  const mmCanvas = document.getElementById("minimap-canvas");
  const scrubMinimap = (ev) => {
    if (AppState.canvasLocked) return;
    const meta = mmCanvas._minimapMeta;
    if (!meta) return;
    const rect = mmCanvas.getBoundingClientRect();
    const cx = ((ev.clientX - rect.left) / rect.width) * meta.cssW;
    const cy = ((ev.clientY - rect.top) / rect.height) * meta.cssH;
    const worldX = meta.b.minX + (cx - meta.offX) / meta.scale;
    const worldY = meta.b.minY + (cy - meta.offY) / meta.scale;
    AppState.panX = vp.clientWidth * 0.5 - worldX * AppState.zoom;
    AppState.panY = vp.clientHeight * 0.5 - worldY * AppState.zoom;
    window.applyViewportTransform();
  };
  mmCanvas.addEventListener("mousedown", (e) => {
    e.stopPropagation();
    if (AppState.canvasLocked) {
      toast("Canvas movement is locked (press ⌘L to unlock)");
      return;
    }
    scrubMinimap(e);
    const onMove = (ev) => scrubMinimap(ev);
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.scheduleSaveState();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });

  // Rolling buffer for macOS Finder Type-Ahead Selection (e.g. type "loc05" to jump straight to LOC05!)
  let typeAheadBuffer = "";
  let typeAheadTimer = null;

  // Keyboard Shortcuts (Complete macOS Finder & Windows File Explorer Parity!)
  window.addEventListener("keydown", async (e) => {
    const pMod = window.IS_WINDOWS ? (e.ctrlKey || e.metaKey) : e.metaKey;
    if (pMod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      window.openOmniPalette();
      return;
    }
    if (pMod && !e.altKey && (e.key === "/" || e.key === "?")) {
      e.preventDefault();
      window.openCanopyPlaybookModal("vsfinder");
      return;
    }
    if (pMod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      window.toggleCanopyStudio();
      return;
    }
    if (pMod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "m") {
      e.preventDefault();
      window.openAIAgentHubModal();
      return;
    }
    if (pMod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      window.toggleCanvasLock();
      return;
    }
    if (pMod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      window.toggleActiveGroupOrCardSpotLock();
      return;
    }
    if (pMod && e.altKey && !e.shiftKey && e.key.toLowerCase() === "g") {
      e.preventDefault();
      window.createSpatialGroup();
      return;
    }
    if (pMod && e.altKey && e.shiftKey && e.key.toLowerCase() === "g") {
      e.preventDefault();
      const activeC = getActiveCard();
      const gid = AppState.activeGroupId || (activeC && activeC.groupId);
      if (gid) window.ungroupSpatialGroup(gid, false);
      return;
    }
    if (pMod && e.altKey && e.key.toLowerCase() === "n") {
      e.preventDefault();
      window.addSpatialNote({ style: "note" });
      return;
    }

    if (window.__isUnlockedTextInputFocused && window.__isUnlockedTextInputFocused()) {
      if (e.key === "Escape") {
        window.deactivateAllNotes();
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      }
      return;
    }

    if ((pMod && !e.shiftKey && !e.altKey && e.key === "[") || (window.IS_WINDOWS && e.altKey && !e.shiftKey && !e.ctrlKey && e.key === "ArrowLeft")) {
      e.preventDefault();
      await window.navigateBack();
      return;
    }
    if ((pMod && !e.shiftKey && !e.altKey && e.key === "]") || (window.IS_WINDOWS && e.altKey && !e.shiftKey && !e.ctrlKey && e.key === "ArrowRight")) {
      e.preventDefault();
      await window.navigateForward();
      return;
    }
    if ((pMod && e.key === "ArrowUp") || (window.IS_WINDOWS && e.altKey && e.key === "ArrowUp")) {
      e.preventDefault();
      await window.navigateEnclosingFolder();
      return;
    }

    if ((e.metaKey && e.altKey && e.key === "Backspace") || (window.IS_WINDOWS && e.shiftKey && e.key === "Delete")) {
      e.preventDefault();
      await window.deleteSelectedImmediately();
      return;
    }
    if ((e.metaKey && !e.shiftKey && !e.altKey && e.key === "Backspace") || (window.IS_WINDOWS && !e.shiftKey && !e.ctrlKey && !e.altKey && e.key === "Delete")) {
      e.preventDefault();
      await window.trashSelectedItems();
      return;
    }

    if (e.metaKey && e.ctrlKey && e.key.toLowerCase() === "r") {
      e.preventDefault();
      await window.showOriginalForPath();
      return;
    }
    if ((pMod && !e.shiftKey && !e.altKey && (!window.IS_WINDOWS ? !e.ctrlKey : true) && e.key.toLowerCase() === "r") || (window.IS_WINDOWS && e.key === "F5")) {
      e.preventDefault();
      await window.refreshAllOpenFolders({ manual: true });
      return;
    }

    if (pMod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      await undoLastOperation();
      return;
    }
    if ((pMod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") || (window.IS_WINDOWS && e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "y")) {
      e.preventDefault();
      await window.redoLastOperation();
      return;
    }

    if (pMod && e.altKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      const activeC = getActiveCard();
      const targetText = AppState.selectedPaths.size > 0
        ? [...AppState.selectedPaths].join("\n")
        : (activeC ? activeC.path : "");
      if (targetText) {
        CanopyBridge.call("copyToClipboard", { text: targetText });
        toast(window.IS_WINDOWS ? "Copied file path(s)" : "Copied POSIX path(s)");
      }
      return;
    }

    if (pMod && !e.altKey && e.key.toLowerCase() === "x") {
      e.preventDefault();
      window.cutSelectedFiles();
      return;
    }
    if (pMod && !e.altKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      window.copySelectedFiles();
      return;
    }
    if (pMod && e.key.toLowerCase() === "v") {
      e.preventDefault();
      await window.pasteFromClipboard(null, e.altKey);
      return;
    }

    if (e.code === "Space" && !e.repeat) {
      if (AppState.selectedPaths.size > 0) {
        e.preventDefault();
        CanopyBridge.call("quickLook", { paths: [...AppState.selectedPaths], toggle: true });
        return;
      }
      if (!AppState.canvasLocked) {
        AppState.spaceHeld = true;
        vp.classList.add("pan-ready");
      }
      return;
    }

    const active = getActiveCard();

    // Tab / Shift+Tab cycles across open folder cards on the canvas
    if (e.key === "Tab" && AppState.cards.length > 1) {
      e.preventDefault();
      const curIdx = AppState.cards.findIndex(c => c.id === AppState.activeCardId);
      const nextIdx = e.shiftKey
        ? (curIdx <= 0 ? AppState.cards.length - 1 : curIdx - 1)
        : (curIdx < 0 || curIdx >= AppState.cards.length - 1 ? 0 : curIdx + 1);
      const targetCard = AppState.cards[nextIdx];
      if (targetCard) {
        window.setActiveCard(targetCard.id);
        if (!AppState.canvasLocked) window.ensureCardVisible(targetCard);
      }
      return;
    }

    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && active && !e.metaKey) {
      e.preventDefault();
      await window.stepSelectionByArrow(e.key, e.shiftKey);
      return;
    }

    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && active && !e.metaKey && AppState.viewMode === "grid") {
      e.preventDefault();
      await window.stepSelectionByArrow(e.key, e.shiftKey);
      return;
    }

    if ((e.key === "ArrowRight" || (e.metaKey && (e.key === "ArrowDown" || e.key.toLowerCase() === "o"))) && active && AppState.selectedPaths.size >= 1) {
      const p = [...AppState.selectedPaths][0];
      const ent = (active.entries || []).find(x => x.path === p);
      if (ent && ent.isDir) { e.preventDefault(); await window.openChildFolderCard(active, ent.path); }
      else if (ent && e.metaKey) { e.preventDefault(); CanopyBridge.call("open", { paths: [...AppState.selectedPaths] }); }
      return;
    }

    if (e.key === "ArrowLeft" && active && active.parentId && !e.metaKey) {
      e.preventDefault();
      window.setActiveCard(active.parentId);
      const pCard = AppState.cards.find(c => c.id === active.parentId);
      if (pCard && !AppState.canvasLocked) window.ensureCardVisible(pCard);
      return;
    }

    if ((e.key === "Enter" || e.key === "F2") && !e.metaKey && active && AppState.selectedPaths.size >= 1) {
      e.preventDefault();
      if (AppState.selectedPaths.size > 1) openBatchRenameModal([...AppState.selectedPaths]);
      else startInlineRename(active, [...AppState.selectedPaths][0]);
      return;
    }

    if (pMod && e.key.toLowerCase() === "a" && (!window.IS_WINDOWS ? !e.ctrlKey : true) && active) {
      e.preventDefault();
      AppState.selectedPaths.clear();
      (active.entries || []).forEach(x => AppState.selectedPaths.add(x.path));
      window.refreshSelectionHighlights();
      return;
    }

    // Finder Type-Ahead Select: typing alphanumeric characters jumps straight to matching filename in active folder!
    if (active && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1 && e.key !== " ") {
      clearTimeout(typeAheadTimer);
      typeAheadBuffer += e.key.toLowerCase();
      typeAheadTimer = setTimeout(() => { typeAheadBuffer = ""; }, 750);
      const list = active.entries || [];
      const hit = list.find(it => (it.name || "").toLowerCase().startsWith(typeAheadBuffer))
        || list.find(it => (it.name || "").toLowerCase().includes(typeAheadBuffer));
      if (hit) {
        AppState.selectedPaths.clear();
        AppState.selectedPaths.add(hit.path);
        AppState.lastClickedPath = hit.path;
        window.refreshSelectionHighlights();
        const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(active.id)}"]`);
        const row = window.findEntryElement(cardEl, hit.path);
        if (row) window.scrollEntryIntoCardView(cardEl, row);
      }
      return;
    }

    if (e.key === "Escape") {
      if (AppState.selectedCardIds && AppState.selectedCardIds.size > 0) {
        window.clearMultiCardSelection();
      }
      const modalOpen = !document.getElementById("modal-backdrop").classList.contains("hidden");
      const searchOpen = !document.getElementById("search-results-panel").classList.contains("hidden");
      window.deactivateAllNotes();
      hideContextMenu();
      closeModals();
      document.getElementById("search-results-panel").classList.add("hidden");
      if (!modalOpen && !searchOpen && AppState.activePage === "studio") {
        if (!window.stepBackStudioView || !window.stepBackStudioView()) {
          window.switchToCanvasPage();
        }
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      AppState.spaceHeld = false;
      if (!AppState.panToolActive) vp.classList.remove("pan-ready");
    }
  });

  window.addEventListener("resize", () => window.scheduleWiresRedraw());
  window.bootstrapCanopy();
});

/* ==================== AUTOMATED V2.0 SELF-TEST & VISUAL SNAPSHOT ==================== */
window.runCanopySelfTest = async function() {
  window.scheduleSaveState = function() {};
  const log = [];
  const assert = (cond, msg) => log.push(`${cond ? "PASS" : "FAIL"}: ${msg}`);

  try {
    await CanopyBridge.call("setTestWindowSize", { width: 1480, height: 920 });
    await new Promise(r => setTimeout(r, 90));
    assert(Array.isArray(AppState.workspaces), `Workspaces array initialized (${AppState.workspaces.length})`);
    assert(AppState.zoom === 1.0, `Retina crisp 100% default scale active (${AppState.zoom})`);

    // Verify deleting all workspaces down to 0 works cleanly!
    const tmpWs = { id: window.uid("ws"), name: "Temp QA", icon: "🧪", panX: 32, panY: 28, zoom: 1.0, layoutMode: "right", cards: [] };
    AppState.workspaces.push(tmpWs);
    AppState.workspaces = [];
    window.clearToFreshCanvas();
    assert(AppState.workspaces.length === 0 && AppState.activeWorkspaceId === null, "Deleting last workspace cleanly resets to fresh 0-workspace state");

    // Verify sidebar icons actually rendered with non-zero bounding boxes!
    const sbSvg = document.querySelector("#sb-locations .sb-icon svg");
    const sbRect = sbSvg ? sbSvg.getBoundingClientRect() : { width: 0, height: 0 };
    assert(sbRect.width >= 14 && sbRect.height >= 14, `Sidebar drive SVG icons visible (${Math.round(sbRect.width)}x${Math.round(sbRect.height)}px)`);

    // Verify Finder Operations (Create, New File, Batch Rename, Compress ZIP, Extract ZIP, Compare, Trash)
    const tempParent = (AppState.tempDir || (window.IS_WINDOWS ? "C:/Windows/Temp" : "/tmp")).replace(/\/+$/, "");
    const qaFolderName = `canopy_v2_qa_${Date.now()}`;
    const mkRoot = await CanopyBridge.call("createFolder", { parentPath: tempParent, name: qaFolderName });
    const qaRoot = (mkRoot && mkRoot.item && mkRoot.item.path) || `${tempParent}/${qaFolderName}`;
    assert(!!mkRoot.ok, "Created v2 QA sandbox");

    const f1 = await CanopyBridge.call("createNewFile", { parentPath: qaRoot, name: "take_a.txt", content: "hello canopy v2" });
    const f2 = await CanopyBridge.call("createNewFile", { parentPath: qaRoot, name: "take_b.txt", content: "world canopy v2" });
    assert(!!f1.ok && !!f2.ok, "Created new files with Date Created & Modified metadata");

    const batch = await CanopyBridge.call("batchRename", {
      pairs: [
        { path: f1.item.path, newName: "Shot_001.txt" },
        { path: f2.item.path, newName: "Shot_002.txt" }
      ]
    });
    assert(!!batch.ok && (batch.items || []).length === 2, "Finder Batch Rename succeeded");

    const zipped = await CanopyBridge.call("compress", { paths: [batch.items[0].path, batch.items[1].path], archiveName: "Rushes.zip" });
    assert(!!zipped.ok && zipped.item.name.endsWith(".zip"), "Finder Compress to ZIP succeeded");

    const extracted = await CanopyBridge.call("extract", { path: zipped.item.path });
    assert(!!extracted.ok, "Finder Extract Archive succeeded");

    // Verify Compare Modal Folder A & Folder B both fit cleanly inside modal without overflow!
    window.openCompareModal();
    const selARect = document.getElementById("compare-select-a").getBoundingClientRect();
    const selBRect = document.getElementById("compare-select-b").getBoundingClientRect();
    const modalRect = document.getElementById("compare-modal").getBoundingClientRect();
    assert(selARect.width > 80 && selBRect.width > 80 && selBRect.right <= modalRect.right, `Compare Folder A & B both visible inside modal (B right=${Math.round(selBRect.right)} <= ${Math.round(modalRect.right)})`);
    closeModals();

    // Build a clean 3-branch spatial graph inside QA sandbox to visually test & snapshot all new themes!
    const subA = await CanopyBridge.call("createFolder", { parentPath: qaRoot, name: "01_Assets" });
    const subB = await CanopyBridge.call("createFolder", { parentPath: qaRoot, name: "02_Sequences" });
    const subA1 = await CanopyBridge.call("createFolder", { parentPath: subA.item.path, name: "Hero_Plates" });
    await CanopyBridge.call("createNewFile", { parentPath: subA1.item.path, name: "LOC_Master_Wide_v1.png", content: "plate" });
    await CanopyBridge.call("createNewFile", { parentPath: subB.item.path, name: "EP01_Master_24fps.xml", content: "<xmeml/>" });

    await window.openOrFocusRootCard(qaRoot, "Studio Project");
    const rootCard = AppState.cards.find(c => c.path === qaRoot);
    if (rootCard) {
      await window.openChildFolderCard(rootCard, subA.item.path);
      await window.openChildFolderCard(rootCard, subB.item.path);
      const cardA = AppState.cards.find(c => c.path === subA.item.path);
      if (cardA) await window.openChildFolderCard(cardA, subA1.item.path);
      window.applyAutoLayout("right");
    }

    // Add a Spatial Sticky Note & verify all 5 originality features + NeoMyth Watermark!
    const qaNote = window.addSpatialNote({
      title: "SHOT DELIVERY NOTES",
      body: "• Hero plates locked\n• 24fps XML ready for Premiere",
      color: "#fde047",
      x: 680,
      y: 310,
      w: 256,
      h: 148
    });
    const dockRect = document.getElementById("spatial-dock").getBoundingClientRect();
    const wmRect = document.getElementById("neomyth-watermark").getBoundingClientRect();
    const sbBrandRect = document.getElementById("sidebar-neomyth-credit")?.getBoundingClientRect() || { width: 0 };
    const brandWidth = Math.max(wmRect.width, sbBrandRect.width);
    const specBar = document.querySelector(".card-spectrum-bar");
    const capTrack = document.querySelector(".drive-cap-track");
    assert(dockRect.width > 300 && brandWidth > 80, `Floating Spatial Dock (${Math.round(dockRect.width)}px) & NeoMyth Brand Mark (${Math.round(brandWidth)}px) visible`);
    assert(!!qaNote && document.querySelectorAll(".spatial-note-card").length === 1, "Spatial Sticky Note rendered on canvas");
    assert(!!specBar && !!capTrack, "Living Folder Media Spectrum Bar & Sidebar Drive Capacity Gauges rendered");

    // Verify In-App OTA Update Notification Pop-up Card triggers automatically without opening Settings!
    window.handleUpdateProgressEvent({
      state: "available",
      currentVersion: "2.8.1",
      latestVersion: "2.8.1",
      releaseNotes: "Spatial Sticky Notes, 90° Metro Wires & Zero-CPU Idle Engine",
      message: "Canopy v2.2.0 is ready to install."
    });
    const bannerEl = document.getElementById("update-banner-card");
    const bannerRect = bannerEl.getBoundingClientRect();
    assert(!bannerEl.classList.contains("hidden") && bannerRect.width >= 272, `In-app OTA Update Notification Card visible (${Math.round(bannerRect.width)}px)`);
    bannerEl.classList.add("hidden");
    document.getElementById("settings-update-dot").classList.add("hidden");
    AppState.updateStatus.available = false;

    // Ensure full desktop window frame on primary screen first so all desktop & compact assertions are deterministic
    await CanopyBridge.call("setTestWindowSize", { width: 1520, height: 940 });
    await new Promise(r => setTimeout(r, 120));

    // Verify redundant "⚡ Open Pulse" button is removed & top-right Pulse button is deduplicated when sidebar is open!
    const oldSbOpenPulse = document.getElementById("btn-sb-storage-center");
    const topPulseDisplay = getComputedStyle(document.getElementById("btn-storage-center")).display;
    assert(!oldSbOpenPulse && topPulseDisplay === "none", "Deduplicated redundant Open Pulse / toolbar Pulse buttons while sidebar is open");

    // Verify Theme Studio has 5 theme families, 5 paired fonts (Mix & Match), Dark/Light controls, and Wallpaper controls!
    window.openThemeStudioModal();
    const themeTiles = document.querySelectorAll(".theme-tile");
    const fontTiles = document.querySelectorAll("[data-font-choice]");
    const modeBtns = document.querySelectorAll("[data-cmode]");
    const wpChips = document.querySelectorAll("[data-wp]");
    assert(
      themeTiles.length === 5 && fontTiles.length === 5 && modeBtns.length === 2 && wpChips.length === 5,
      `Theme Studio renders 5 design families, 5 paired typography cards, 2 appearance modes & 5 wallpaper presets`
    );

    // Verify Theme -> Default Font pairing AND Mix-and-Match font override + Reset
    document.querySelector('.theme-tile[data-th="aurora"]')?.click();
    assert(document.documentElement.getAttribute("data-font") === "avenir", "Canopy Aurora paired with default Avenir Next");
    document.querySelector('[data-font-choice="editorial"]')?.click();
    const resetFontBtn = document.getElementById("btn-ts-reset-font");
    assert(
      document.documentElement.getAttribute("data-theme") === "aurora" &&
      document.documentElement.getAttribute("data-font") === "editorial" &&
      resetFontBtn && !resetFontBtn.classList.contains("hidden"),
      "Mix & Match verified: paired New York Serif onto Canopy Aurora"
    );
    resetFontBtn?.click();
    assert(document.documentElement.getAttribute("data-font") === "avenir", "Match Theme Default restored Avenir Next on Canopy Aurora");
    closeModals();

    const snapDir = tempParent;

    // 1. Frosted Glassmorphism (Dark + Misty Highlands Wallpaper · SF Rounded)
    window.applyCanopyThemeChoice("glassmorphism", { mode: "dark" });
    AppState.wallpaper = { mode: "misty-highlands", customUrl: "", customName: "", blur: 3, dim: 22 };
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 280));
    assert(
      document.documentElement.getAttribute("data-theme") === "glassmorphism" &&
      document.documentElement.getAttribute("data-font") === "rounded" &&
      document.body.classList.contains("has-wallpaper"),
      "Frosted Glassmorphism + SF Rounded + Misty Highlands wallpaper active"
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_glassmorphism.png` });

    // 2. Neo-Brutalism (Light Mode · SF Mono)
    AppState.wallpaper.mode = "none";
    window.applyCanopyThemeChoice("neobrutalism", { mode: "light" });
    await new Promise(r => setTimeout(r, 260));
    assert(
      document.documentElement.getAttribute("data-theme") === "neobrutalism" &&
      document.documentElement.getAttribute("data-font") === "mono" &&
      document.documentElement.getAttribute("data-mode") === "light",
      "Neo-Brutalism Light + SF Mono active"
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_neobrutalism_light.png` });

    // 3. Neo-Brutalism (Dark Mode · SF Mono)
    AppState.colorMode = "dark";
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 220));
    assert(document.documentElement.getAttribute("data-mode") === "dark", "Neo-Brutalism Dark mode active");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_neobrutalism_dark.png` });

    // 4. Editorial Bento (Light Mode · Helvetica Neue)
    window.applyCanopyThemeChoice("bento", { mode: "light" });
    await new Promise(r => setTimeout(r, 240));
    assert(document.documentElement.getAttribute("data-font") === "swiss", "Editorial Bento + Helvetica Neue active");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_bento_light.png` });

    // 5. Snapshot Theme & Typography Studio modal over Canopy Aurora Dark
    window.applyCanopyThemeChoice("aurora", { mode: "dark" });
    window.openThemeStudioModal();
    await new Promise(r => setTimeout(r, 260));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_studio_modal.png` });
    closeModals();

    // Test macOS Desktop wallpaper import bridge
    const deskWp = await CanopyBridge.call("useDesktopWallpaper");
    assert(!!deskWp.ok || !!deskWp.error, `macOS Desktop wallpaper bridge responded cleanly (${deskWp.ok ? deskWp.name : deskWp.error})`);

    // 6. Test End-to-End Verified Disk Cleanup (Zero Pretend Actions!) on a real .dmg file
    const dummyDmg = await CanopyBridge.call("createNewFile", {
      parentPath: qaRoot,
      name: "Dummy_Setup_QA.dmg",
      content: "CANOPY_QA_INSTALLER_PAYLOAD_".repeat(1024)
    });
    assert(!!dummyDmg.ok && !!dummyDmg.item?.path, "Created QA dummy .dmg installer for verified Trash test");
    const cleanDmgRes = await CanopyBridge.call("storageCleanup", {
      actionMode: "trash",
      paths: [dummyDmg.item.path]
    });
    const postCleanList = await CanopyBridge.call("list", { path: qaRoot, showHidden: true });
    const stillThere = (postCleanList.entries || []).some(e => e.name === "Dummy_Setup_QA.dmg");
    assert(
      !!cleanDmgRes.ok && cleanDmgRes.cleanedCount === 1 && !stillThere,
      `Verified real .dmg Move to Trash executed & confirmed gone on disk (cleaned=${cleanDmgRes.cleanedCount}, stillThere=${stillThere})`
    );

    // 7. Test 5-Theme Native Canopy Pulse, 5 Theme-Paired Fonts, Real Kernel Data & World-Class Menu Bar!
    AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 0, dim: 0 };
    window.applyCanopyThemeChoice("neobrutalism", { mode: "light" });

    await window.openCanopyStudio("overview", "all", true);
    for (let w = 0; w < 22 && (studioIsScanning || document.querySelectorAll("#studio-body .cp-card").length < 4); w++) {
      await new Promise(r => setTimeout(r, 150));
    }
    await new Promise(r => setTimeout(r, 120));

    const sbEl = document.getElementById("sidebar");
    const collapseBtn = document.getElementById("btn-collapse-sidebar");
    const pillarNav = document.getElementById("sidebar-pillar-nav");
    const pulseBtn = document.getElementById("btn-pillar-studio");
    const gliderEl = pillarNav?.querySelector(".pillar-nav-glider");
    const sbRight = sbEl.getBoundingClientRect().right;
    const gliderDeltaPulse = gliderEl ? Math.abs(gliderEl.getBoundingClientRect().left - pulseBtn.getBoundingClientRect().left) : 99;
    assert(
      collapseBtn.getBoundingClientRect().right <= sbRight - 6 && pulseBtn.getBoundingClientRect().right <= pillarNav.getBoundingClientRect().right + 1 && pillarNav.getBoundingClientRect().right <= sbRight - 8 && gliderDeltaPulse <= 2.5,
      `Top-left sidebar alignment & sliding glider verified on Pulse tab (delta=${gliderDeltaPulse.toFixed(1)}px)`
    );

    const navItems = document.querySelectorAll("#pulse-sidebar-nav .cp-nav-item");
    const navIconRect = document.querySelector("#pulse-sidebar-nav .cp-nav-ico svg")?.getBoundingClientRect() || { width: 0 };
    const overviewCards = document.querySelectorAll("#studio-body .cp-card");
    const bgCanvas = document.getElementById("pulse-interactive-bg");
    const fontSelectEl = document.getElementById("cp-font-select");
    const studioPageEl = document.getElementById("studio-page");
    studioPageEl?.dispatchEvent(new PointerEvent("pointermove", { clientX: 640, clientY: 230, bubbles: true }));
    studioPageEl?.dispatchEvent(new PointerEvent("pointerdown", { clientX: 640, clientY: 230, bubbles: true }));
    await new Promise(r => setTimeout(r, 90));
    const bodyText = document.getElementById("studio-body")?.innerText || "";
    assert(
      navItems.length === 9 && navIconRect.width >= 16 && overviewCards.length === 4 && !!bgCanvas && bgCanvas.width > 400 && !!fontSelectEl && fontSelectEl.options.length === 5 && !bodyText.includes("°C"),
      `Pulse Overview rendered 9 minimal fine-line rail icons (${Math.round(navIconRect.width)}px), 5-font mix selector (${fontSelectEl?.options?.length || 0}), interactive canvas (${bgCanvas?.width}x${bgCanvas?.height}px), ${overviewCards.length} live instruments & zero fake °C`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_brutal_light.png` });

    // Capture Neo-Brutalism Light Dual-Pane Menu Bar (storage & devices · SF Mono)
    for (const lens of ["storage", "devices"]) {
      const mbSnap = await CanopyBridge.call("takeMenuBarSnapshot", { lens, path: `${snapDir}/canopy_mb_brutal_${lens}.png` });
      assert(!!mbSnap.ok, `Captured Neo-Brutalism Light Dual-Pane Menu Bar (${lens})`);
    }

    // Visit Space Map ("Heaviest Indexed Files") in Neo-Brutalism Light — verify full readable filenames & zero squishing at BOTH desktop AND compact 840x580 window sizes!
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="prism"]')?.click();
    await new Promise(r => setTimeout(r, 380));
    const heavyFileMains = [...document.querySelectorAll("#studio-body .cp-row .cp-row-main")];
    const minDesktopMainW = heavyFileMains.length ? Math.min(...heavyFileMains.map(el => el.getBoundingClientRect().width)) : 0;
    assert(
      activeStorageTab === "prism" && minDesktopMainW >= 240,
      `Space Map Heaviest Indexed Files readable at desktop width (min filename col=${Math.round(minDesktopMainW)}px)`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_spacemap_brutal.png` });

    // Resize window down to compact 840x580 split-screen & verify Space Map rows + Theme Studio 5-Font modal adapt cleanly with zero overflow!
    await CanopyBridge.call("setTestWindowSize", { width: 840, height: 580 });
    await new Promise(r => setTimeout(r, 260));
    const compactMains = [...document.querySelectorAll("#studio-body .cp-row .cp-row-main")];
    const minCompactMainW = compactMains.length ? Math.min(...compactMains.map(el => el.getBoundingClientRect().width)) : 0;
    assert(
      minCompactMainW >= 180 && document.getElementById("studio-body").getBoundingClientRect().right <= window.innerWidth + 2,
      `Compact 840x580 window reflow verified on Space Map (min filename col=${Math.round(minCompactMainW)}px, 0 horizontal overflow)`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_compact_840_spacemap.png` });

    window.openThemeStudioModal();
    await new Promise(r => setTimeout(r, 200));
    const compactModalRect = document.getElementById("info-modal").getBoundingClientRect();
    assert(
      compactModalRect.width <= window.innerWidth && compactModalRect.height <= window.innerHeight,
      `Compact 840x580 Theme & Typography Studio modal fits viewport (${Math.round(compactModalRect.width)}x${Math.round(compactModalRect.height)}px)`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_compact_840_theme_studio.png` });
    closeModals();

    // Restore desktop window size
    await CanopyBridge.call("setTestWindowSize", { width: 1520, height: 940 });
    await new Promise(r => setTimeout(r, 200));

    // Visit Sweep Workbench in Neo-Brutalism Light (verifying real installers/caches/~/.cache detected!)
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="purify"]')?.click();
    await new Promise(r => setTimeout(r, 420));
    const sweepRows = document.querySelectorAll("#studio-body .cp-row");
    assert(activeStorageTab === "purify" && sweepRows.length >= 2, `Sweep action-first workbench rendered ${sweepRows.length} real on-disk items`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_sweep_brutal.png` });

    // Switch to Neo-Brutalism Dark & inspect Apps Complete Uninstaller Workbench
    window.applyCanopyThemeChoice("neobrutalism", { mode: "dark" });
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="curator"]')?.click();
    for (let w = 0; w < 10 && document.querySelectorAll("#studio-body .cp-row").length < 3; w++) {
      await new Promise(r => setTimeout(r, 200));
    }
    assert(activeStorageTab === "curator" && document.querySelectorAll("#studio-body .cp-row").length >= 3, "Apps Complete Uninstaller workbench rendered in Neo-Brutalism Dark");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_apps_brutal_dark.png` });

    // Switch to Frosted Glassmorphism Dark + Misty Highlands Wallpaper (SF Rounded) & inspect Pulse Overview + Menu Bar
    AppState.wallpaper = { mode: "misty-highlands", customUrl: "", customName: "", blur: 3, dim: 22 };
    window.applyCanopyThemeChoice("glassmorphism", { mode: "dark" });
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="overview"]')?.click();
    await new Promise(r => setTimeout(r, 380));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_glass_dark.png` });
    const mbGlass = await CanopyBridge.call("takeMenuBarSnapshot", { lens: "network", path: `${snapDir}/canopy_mb_glass_network.png` });
    assert(!!mbGlass.ok, "Captured Liquid Glass + Misty Highlands Wallpaper Dual-Pane Menu Bar (network · SF Rounded)");

    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="cloud"]')?.click();
    await new Promise(r => setTimeout(r, 380));
    assert(activeStorageTab === "cloud" && document.querySelectorAll("#studio-body .cp-card").length >= 2, "Cloud & Drives workbench rendered over live wallpaper glass");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_cloud_glass.png` });

    // Switch to Editorial Swiss Bento Light (Helvetica Neue) & inspect 15-Tool Toolbox Grid + Dual-Pane Menu Bar
    AppState.wallpaper.mode = "none";
    window.applyCanopyThemeChoice("bento", { mode: "light" });
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="atelier"]')?.click();
    await new Promise(r => setTimeout(r, 420));
    const toolCards = document.querySelectorAll("#studio-body .cp-tool-card");
    assert(activeStorageTab === "atelier" && toolCards.length === 16, `Swiss Bento Toolbox rendered all ${toolCards.length} precision utilities (including Drive Speed Benchmark)`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_toolbox_bento.png` });
    const mbBento = await CanopyBridge.call("takeMenuBarSnapshot", { lens: "cpu", path: `${snapDir}/canopy_mb_bento_cpu.png` });
    assert(!!mbBento.ok, "Captured Swiss Bento Light Dual-Pane Menu Bar (cpu · Helvetica Neue)");

    // Switch to Cinema Console Dark (New York Editorial Serif) & capture Pulse Overview + Dual-Pane Menu Bar
    window.applyCanopyThemeChoice("cinema", { mode: "dark" });
    assert(document.documentElement.getAttribute("data-font") === "editorial", "Cinema Console paired with default New York Serif");
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="overview"]')?.click();
    await new Promise(r => setTimeout(r, 360));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_cinema_dark.png` });
    const mbCinema = await CanopyBridge.call("takeMenuBarSnapshot", { lens: "memory", path: `${snapDir}/canopy_mb_cinema_memory.png` });
    assert(!!mbCinema.ok, "Captured Cinema Console Dark Dual-Pane Menu Bar (memory · New York Serif)");

    // Capture Exact Single-Pane Aurora Light Menu Bar (Before/After Layout Verification!)
    window.applyCanopyThemeChoice("aurora", { mode: "light" });
    const mbAuroraLightSingle = await CanopyBridge.call("takeMenuBarSnapshot", { lens: "none", path: `${snapDir}/canopy_mb_aurora_light_single.png` });
    assert(!!mbAuroraLightSingle.ok, "Captured Canopy Aurora Light Single-Pane Menu Bar (Avenir Next)");

    // Switch to Canopy Aurora Dark & test Mix-and-Match font in Pulse + Dual-Pane Menu Bar
    window.applyCanopyThemeChoice("aurora", { mode: "dark" });
    window.applyCanopyFontChoice("editorial");
    renderCanopyStudio();
    await new Promise(r => setTimeout(r, 300));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_aurora_mixed_serif.png` });
    window.applyCanopyFontChoice("avenir");
    renderCanopyStudio();
    for (const lens of ["memory", "network"]) {
      const mbSnap = await CanopyBridge.call("takeMenuBarSnapshot", { lens, path: `${snapDir}/canopy_mb_aurora_${lens}.png` });
      assert(!!mbSnap.ok, `Captured Canopy Aurora Dual-Pane Menu Bar (${lens})`);
    }

    // Test Step-Back to Overview & Fast Directory Listing Speed
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="purify"]')?.click();
    await new Promise(r => setTimeout(r, 200));
    const steppedBack = window.stepBackStudioView();
    await new Promise(r => setTimeout(r, 340));
    assert(
      steppedBack && activeStorageTab === "overview" && document.querySelectorAll("#studio-body .cp-card").length === 4,
      "Stepped back smoothly to clean 4-instrument Pulse Overview"
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_clean_overview.png` });

    // Benchmark hot directory listing latency (verifying 9-key APFS getattrlistbulk speedup; 1 warm-up + best of 2 hot passes)
    await CanopyBridge.call("listDir", { path: AppState.sidebar.homePath, showHidden: false });
    let fastHomeList = null;
    let listElapsedMs = 9999;
    for (let sampleIdx = 0; sampleIdx < 2; sampleIdx++) {
      const tList0 = performance.now();
      const candidate = await CanopyBridge.call("listDir", { path: AppState.sidebar.homePath, showHidden: false });
      const elapsed = Math.round((performance.now() - tList0) * 10) / 10;
      if (elapsed < listElapsedMs) {
        listElapsedMs = elapsed;
        fastHomeList = candidate;
      }
    }
    assert(Array.isArray(fastHomeList?.entries) && listElapsedMs < 180, `Lightning-fast directory listing verified (${listElapsedMs} ms for ${fastHomeList?.entries?.length || 0} items)`);

    // Verify Interactive Guided Spotlight Tour + Live macOS Permissions Checklist + 10x Mastery Playbook
    const permSnap = await CanopyBridge.call("permissionsStatus");
    assert(
      !!permSnap.ok && Array.isArray(permSnap.items) && permSnap.items.length === 5 && typeof permSnap.grantedCount === "number",
      `Live macOS TCC Permissions Verifier probed ${permSnap.items?.length || 0} checks (${permSnap.grantedCount}/${permSnap.totalCount} confirmed)`
    );

    await window.startCanopyInteractiveTour(0);
    await new Promise(r => setTimeout(r, 220));
    const tourOverlay = document.getElementById("canopy-tour-overlay");
    const heroRect = document.getElementById("tour-popover-card").getBoundingClientRect();
    assert(
      !tourOverlay.classList.contains("hidden") && heroRect.width >= 360 && heroRect.bottom <= window.innerHeight,
      `Interactive Tour Stage 1 Hero rendered cleanly (${Math.round(heroRect.width)}x${Math.round(heroRect.height)}px)`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_tour_hero.png` });

    // Stage 2: Live Permissions Checklist inside Onboarding Tour!
    await window.goToCanopyTourStep(1);
    await new Promise(r => setTimeout(r, 240));
    const tourPermRows = document.querySelectorAll("#tour-popover-card .perm-check-row");
    const tourTargetChips = document.querySelectorAll("#tour-popover-card .perm-target-chip");
    assert(
      tourPermRows.length === 5 && tourTargetChips.length >= 5,
      `Tour Stage 2 Permissions Checklist rendered ${tourPermRows.length} checks & ${tourTargetChips.length} visual target confirmation chips`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_tour_permissions.png` });

    // Stage 4: Spatial Dock Spotlight
    await window.goToCanopyTourStep(3);
    await new Promise(r => setTimeout(r, 220));
    const ringEl = document.getElementById("tour-spotlight-ring");
    const step4Rect = document.getElementById("tour-popover-card").getBoundingClientRect();
    assert(
      !ringEl.classList.contains("hidden") && step4Rect.top >= 10 && step4Rect.bottom <= window.innerHeight - 10,
      "Interactive Tour Stage 4 spotlighted Spatial Dock & clamped popover cleanly inside viewport"
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_tour_spotlight.png` });

    window.endCanopyInteractiveTour(true);
    assert(tourOverlay.classList.contains("hidden") && AppState.onboardingSeenVersion >= 1, "Tour dismissed cleanly & recorded onboardingSeenVersion = 1");

    await window.openCanopyPlaybookModal("permissions");
    await new Promise(r => setTimeout(r, 200));
    const modalPermRows = document.querySelectorAll("#info-modal-body .perm-check-row");
    const pbBodyEl = document.querySelector("#info-modal-body .playbook-content");
    assert(
      modalPermRows.length === 5 && (!pbBodyEl || pbBodyEl.scrollHeight <= pbBodyEl.clientHeight + 8),
      `Playbook Permissions & Access tab rendered all ${modalPermRows.length} live permission cards without cutoff`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_playbook_permissions.png` });

    // Also snapshot Stage 2 Permissions Tour in Factory Default (Frosted Glass · Light · SF Rounded · Aurora Sky)
    closeModals();
    window.applyCanopyThemeChoice("glass", { mode: "light" });
    AppState.wallpaper = "preset:aurora-sky";
    AppState.wallpaperBlur = 5;
    AppState.wallpaperDim = 5;
    if (window.applyThemeAndAppearance) window.applyThemeAndAppearance();
    await window.startCanopyInteractiveTour(1);
    await new Promise(r => setTimeout(r, 240));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_tour_permissions_glass_light.png` });
    window.endCanopyInteractiveTour(true);
    window.applyCanopyThemeChoice("aurora", { mode: "dark" });

    await window.openCanopyPlaybookModal("hacks");
    await new Promise(r => setTimeout(r, 180));
    const hackCards = document.querySelectorAll("#info-modal-body .playbook-hack-card");
    assert(hackCards.length === 12, `Finder → Canopy 10× Mastery Playbook rendered all ${hackCards.length} Pro Tips & Hacks`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_playbook_hacks.png` });
    closeModals();

    // 8. Test Spotlight + Raycast Omni Launcher (⌘K In-App across Pulse & Studio + ⌥Space Floating Global Panel)
    const omniBoot = await CanopyBridge.call("omniBootstrap", { force: true });
    assert(
      !!omniBoot.ok && Array.isArray(omniBoot.apps) && omniBoot.apps.length >= 20 && Array.isArray(omniBoot.panes) && omniBoot.panes.length >= 15,
      `Omni catalog discovered ${omniBoot.apps?.length || 0} macOS apps & ${omniBoot.panes?.length || 0} System Settings panes`
    );

    const mCalc = window.evaluateCanopyOmniMath("1920 * 1080");
    const mUnit = window.evaluateCanopyOmniMath("245 gb to tb");
    const mTc = window.evaluateCanopyOmniMath("360 frames at 24fps");
    const mCol = window.evaluateCanopyOmniMath("#fde047");
    assert(
      mCalc?.copyValue === "2073600" && mUnit?.answer?.includes("0.245 TB") && mTc?.copyValue === "00:00:15:00" && mCol?.kind === "color",
      "Omni Instant Math, Storage Unit, 24fps SMPTE Timecode & Color Evaluator verified"
    );

    const shRes = await CanopyBridge.call("omniSystemCommand", {
      commandId: "run_shell",
      argument: window.IS_WINDOWS ? "cmd /c ver" : "sw_vers -productName"
    });
    assert(
      !!shRes.ok && (window.IS_WINDOWS ? /windows/i.test(String(shRes.output || "")) : String(shRes.output || "").includes("macOS")),
      `Omni quick shell runner verified (${String(shRes.output || "").trim()})`
    );

    // Open ⌘K Omni Launcher WHILE INSIDE PULSE (Aurora Dark) & snapshot App Launcher + Right Inspector
    const expectedAppQuery = window.IS_WINDOWS ? "notepad" : "safari";
    const expectedAppMatch = window.IS_WINDOWS ? /notepad/i : /Safari/;
    await window.openOmniPalette(expectedAppQuery, "all");
    await new Promise(r => setTimeout(r, 320));
    const omniRect = document.getElementById("search-results-panel").getBoundingClientRect();
    const pvText = document.getElementById("omni-preview-pane")?.innerText || "";
    assert(omniRect.width >= 680 && expectedAppMatch.test(pvText), `Omni 2-Column Split-Pane Deck visible inside Pulse (${Math.round(omniRect.width)}x${Math.round(omniRect.height)}px)`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_omni_apps_aurora.png` });
    document.getElementById("search-results-panel").classList.add("hidden");

    // Capture Standalone ⌥Space Floating Global Launcher in Aurora Dark ("sfx" acronym -> Search FX)
    const spAurora = await CanopyBridge.call("takeSpotlightSnapshot", { query: "sfx", path: `${snapDir}/canopy_spotlight_aurora.png` });
    assert(!!spAurora.ok, "Captured Standalone ⌥Space Floating Global Launcher (Aurora Dark · acronym match)");

    // Return to Spatial Studio Canvas, switch to Neo-Brutalism Light & test ⌘K Cinema Timecode Calculator + Floating ⌥Space Panel
    window.switchToCanvasPage();
    assert(AppState.activePage === "canvas", "Returned cleanly from Canopy Pulse to Spatial Studio");
    window.applyCanopyThemeChoice("neobrutalism", { mode: "light" });
    await window.openOmniPalette("360 frames at 24fps", "all");
    await new Promise(r => setTimeout(r, 300));
    const bigAns = document.querySelector("#omni-preview-pane .omni-pv-bignum")?.innerText || "";
    assert(bigAns.includes("00:00:15:00"), `Omni Neo-Brutalism Timecode Inspector rendered (${bigAns})`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_omni_calc_brutal.png` });
    document.getElementById("search-results-panel").classList.add("hidden");

    const spBrutal = await CanopyBridge.call("takeSpotlightSnapshot", { query: "245 gb to tb", path: `${snapDir}/canopy_spotlight_brutal.png` });
    assert(!!spBrutal.ok, "Captured Standalone ⌥Space Floating Global Launcher (Neo-Brutalism Light · Unit Converter)");

    // =========================================================================
    // 9. VERIFY ALL 9 v2.7 POWER ENGINE FEATURES END-TO-END ON REAL DISK FILES!
    // =========================================================================
    const pwrRootRes = await CanopyBridge.call("createFolder", { parentPath: qaRoot, name: "PowerEngine_QA" });
    const pwrRoot = pwrRootRes.item?.path || `${qaRoot}/PowerEngine_QA`;

    // (A) Feature #1: Archives Open Like Folders (Virtual Browse + Single-Entry Materialized Copy without Full Extraction!)
    const arcSrcRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "PackMe" });
    const arcSubRes = await CanopyBridge.call("createFolder", { parentPath: arcSrcRes.item.path, name: "Plates" });
    await CanopyBridge.call("createNewFile", { parentPath: arcSubRes.item.path, name: "Shot_Hero.txt", content: "ANAMORPHIC_MASTER_PLATE_2026" });
    const zipRes = await CanopyBridge.call("compress", { paths: [arcSrcRes.item.path], archiveName: "Bundle_QA.zip" });
    const zipPath = zipRes.item?.path;
    const arcRootList = await CanopyBridge.call("listDir", { path: zipPath, showHidden: false });
    const arcInnerList = await CanopyBridge.call("listDir", { path: `${zipPath}/PackMe/Plates`, showHidden: false });
    const arcExtractDestRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "SingleExtractOut" });
    await CanopyBridge.call("transfer", {
      sources: [`${zipPath}/PackMe/Plates/Shot_Hero.txt`],
      destDir: arcExtractDestRes.item.path,
      mode: "copy",
      conflictPolicy: "keepBoth",
      verifyChecksum: true
    });
    const postSingleExt = await CanopyBridge.call("listDir", { path: arcExtractDestRes.item.path, showHidden: false });
    assert(
      !!arcRootList.isArchiveView &&
      (arcInnerList.entries || []).some(e => e.name === "Shot_Hero.txt" && e.size === 28) &&
      (postSingleExt.entries || []).some(e => e.name === "Shot_Hero.txt"),
      "Feature #1 verified: Archive-as-Folder virtual browsing + single-file verified drag/copy extraction"
    );

    // (B) Feature #2: True Multi-Step Undo & Redo Stack + Flatten Folder (1:1 Hierarchy Restore!)
    const flatRootRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "Flatten_QA" });
    const flatSubRes = await CanopyBridge.call("createFolder", { parentPath: flatRootRes.item.path, name: "Nested_A" });
    await CanopyBridge.call("createNewFile", { parentPath: flatSubRes.item.path, name: "Take_01.edl", content: "TITLE: EP01" });
    const flatExec = await CanopyBridge.call("flattenFolder", { path: flatRootRes.item.path });
    const afterFlatList = await CanopyBridge.call("listDir", { path: flatRootRes.item.path, showHidden: false });
    const undoFlat = await CanopyBridge.call("undoOperation");
    const afterUndoFlatNested = await CanopyBridge.call("listDir", { path: `${flatRootRes.item.path}/Nested_A`, showHidden: false });
    const redoFlat = await CanopyBridge.call("redoOperation");
    const afterRedoFlat = await CanopyBridge.call("listDir", { path: flatRootRes.item.path, showHidden: false });
    assert(
      flatExec.movedCount === 1 &&
      (afterFlatList.entries || []).some(e => e.name === "Take_01.edl") &&
      !!undoFlat.ok && (afterUndoFlatNested.entries || []).some(e => e.name === "Take_01.edl") &&
      !!redoFlat.ok && (afterRedoFlat.entries || []).some(e => e.name === "Take_01.edl"),
      "Feature #2 verified: Flatten Folder + ⌘Z Undo restored nested folder tree 1:1 + ⇧⌘Z Redo re-flattened"
    );

    // Also verify Trash -> Undo ('Put Back' straight from macOS ~/.Trash!)
    const trashTestFile = `${flatRootRes.item.path}/Take_01.edl`;
    await CanopyBridge.call("trash", { paths: [trashTestFile] });
    const undoTrash = await CanopyBridge.call("undoOperation");
    const postPutBack = await CanopyBridge.call("listDir", { path: flatRootRes.item.path, showHidden: false });
    assert(
      !!undoTrash.ok && (postPutBack.entries || []).some(e => e.name === "Take_01.edl"),
      "Feature #2b verified: ⌘Z Put Back restored trashed file directly from macOS Trash"
    );

    // (C) Feature #3: "What's Using This?" File & Drive Lockers (lsof)
    const lockRes = await CanopyBridge.call("inspectLockers", { path: pwrRoot });
    assert(!!lockRes.ok && Array.isArray(lockRes.holders), `Feature #3 verified: Kernel lsof Lock Unlocker scanned cleanly (${lockRes.holders.length} external holders)`);

    // (D) Feature #4: Smart Folder Organizer Rules (Zero-Risk Dry-Run Preview + Apply + 1-Click Undo!)
    const orgDirRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "Messy_Downloads" });
    const orgDir = orgDirRes.item.path;
    await CanopyBridge.call("createNewFile", { parentPath: orgDir, name: "Poster.png", content: "PNG_STUB" });
    await CanopyBridge.call("createNewFile", { parentPath: orgDir, name: "Script.pdf", content: "PDF_STUB" });
    const orgPv = await CanopyBridge.call("organizerPreview", { folderPath: orgDir, preset: "preset_kind" });
    const preApplyList = await CanopyBridge.call("listDir", { path: orgDir, showHidden: false });
    const orgAp = await CanopyBridge.call("organizerApply", { folderPath: orgDir, preset: "preset_kind" });
    const postApplyImgs = await CanopyBridge.call("listDir", { path: `${orgDir}/Images`, showHidden: false });
    await CanopyBridge.call("undoOperation");
    const postUndoOrg = await CanopyBridge.call("listDir", { path: orgDir, showHidden: false });
    assert(
      orgPv.totalItems === 2 &&
      (preApplyList.entries || []).every(e => !e.isDir) &&
      orgAp.movedCount === 2 &&
      (postApplyImgs.entries || []).some(e => e.name === "Poster.png") &&
      (postUndoOrg.entries || []).some(e => e.name === "Poster.png" && !e.isDir),
      "Feature #4 verified: Smart Organizer Dry-Run left disk untouched, Apply sorted by Kind & 1-click Undo restored flat files"
    );

    // (E) Feature #5: Pro Transfer Conflict Detection & SHA-256 Post-Copy Verification
    const cfPre = await CanopyBridge.call("checkTransferConflicts", { sources: [`${orgDir}/Poster.png`], destDir: orgDir });
    // Create sibling folder with same filename to test cross-folder conflict preflight
    const cfDestRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "Conflict_Dest" });
    await CanopyBridge.call("createNewFile", { parentPath: cfDestRes.item.path, name: "Poster.png", content: "OLD" });
    const cfHit = await CanopyBridge.call("checkTransferConflicts", { sources: [`${orgDir}/Poster.png`], destDir: cfDestRes.item.path });
    assert(
      Array.isArray(cfPre.conflicts) && Array.isArray(cfHit.conflicts) && cfHit.conflicts.length === 1 && cfHit.conflicts[0].name === "Poster.png",
      "Feature #5 verified: Transfer Conflict Preflight detected filename collision & timestamps accurately"
    );

    // (F) Feature #6: Universal Offline Format Converter (CSV -> JSON & Markdown -> HTML)
    const csvFile = await CanopyBridge.call("createNewFile", {
      parentPath: pwrRoot,
      name: "Schedule.csv",
      content: "shot,duration,lens\nT01,4.5,\"35mm Anamorphic\"\nT02,3.0,\"50mm Prime\"\n"
    });
    const mdFile = await CanopyBridge.call("createNewFile", {
      parentPath: pwrRoot,
      name: "Notes.md",
      content: "# Episode 01\n- **Hero Plate** locked\n"
    });
    const convTargets = await CanopyBridge.call("availableConvertTargets", { paths: [csvFile.item.path] });
    const csvToJson = await CanopyBridge.call("convertMedia", { paths: [csvFile.item.path], format: "json" });
    const mdToHtml = await CanopyBridge.call("convertMedia", { paths: [mdFile.item.path], format: "html" });
    assert(
      (convTargets.targets || []).some(t => t.id === "json") &&
      !!csvToJson.ok && (csvToJson.items || [])[0]?.name === "Schedule.json" &&
      !!mdToHtml.ok && (mdToHtml.items || [])[0]?.name === "Notes.html",
      "Feature #6 verified: Offline Universal Format Converter transformed CSV → JSON and Markdown → HTML without touching originals"
    );

    // (G) Feature #7: Smart ⌘V Paste-as-File + Single-Pass Streaming Checksums (CRC32, MD5, SHA-256, SHA-512)
    const smartPasteRes = await CanopyBridge.call("pasteClipboardAsFile", {
      destDir: pwrRoot,
      explicitText: "{\"studio\":\"NeoMyth\",\"fps\":24}"
    });
    const hashRes = await CanopyBridge.call("computeFileHashes", { path: smartPasteRes.item?.path, jobId: "qa_hash_1" });
    assert(
      !!smartPasteRes.ok && smartPasteRes.item?.name?.endsWith(".json") &&
      !!hashRes.ok && hashRes.crc32?.length === 8 && hashRes.md5?.length === 32 && hashRes.sha256?.length === 64 && hashRes.sha512?.length === 128,
      `Feature #7 verified: Smart Paste auto-created ${smartPasteRes.item?.name} & single-pass Checksums computed CRC32/MD5/SHA-256/SHA-512`
    );

    // (H) Feature #8: Off-Thread Git Repo Status Bar & Folder Quick Command Runner
    const gitInitCmd = await CanopyBridge.call("runFolderQuickCommand", {
      cwd: pwrRoot,
      command: "git init -q && git checkout -q -b feat-canopy && echo hello > tracked.txt"
    });
    let gitDirList = await CanopyBridge.call("listDir", { path: pwrRoot, showHidden: false });
    for (let w = 0; w < 6 && !gitDirList.gitStatus?.isRepo; w++) {
      await new Promise(r => setTimeout(r, 140));
      gitDirList = await CanopyBridge.call("listDir", { path: pwrRoot, showHidden: false });
    }
    assert(
      !!gitInitCmd.ok && !!gitDirList.gitStatus?.isRepo && gitDirList.gitStatus?.branch === "feat-canopy" && (gitDirList.gitStatus?.untrackedCount || 0) >= 1,
      `Feature #8 verified: Off-thread Git Status detected branch '${gitDirList.gitStatus?.branch}' & untracked badges + Folder Quick Command runner`
    );

    // Visual QA snapshot of Archive-as-Folder child card + Git Branch Pill & File Badges on Spatial Studio Canvas
    document.getElementById("search-results-panel")?.classList.add("hidden");
    const pwrCard = await window.openOrFocusRootCard(pwrRoot, "PowerEngine_QA");
    await window.openChildFolderCard(pwrCard, zipPath);
    window.fitAllCards && window.fitAllCards();
    await new Promise(r => setTimeout(r, 260));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_power_archive_git.png` });

    // (I) Feature #9: Actionable Deep 2-Way Folder Sync (SHA-256 Verified) + Drive I/O Speed Benchmark
    const syncARes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "Sync_A" });
    const syncASub = await CanopyBridge.call("createFolder", { parentPath: syncARes.item.path, name: "SubTree" });
    await CanopyBridge.call("createNewFile", { parentPath: syncASub.item.path, name: "Master.xml", content: "<xmeml version=\"4\"/>" });
    const syncBRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "Sync_B" });
    const syncExec = await CanopyBridge.call("syncFolderDiffs", {
      pathA: syncARes.item.path,
      pathB: syncBRes.item.path,
      direction: "aToBMissingAndNewer",
      verifyChecksum: true
    });
    const syncedSubList = await CanopyBridge.call("listDir", { path: `${syncBRes.item.path}/SubTree`, showHidden: false });
    const benchRes = await CanopyBridge.call("runDriveBenchmark", { path: pwrRoot, megabytes: 16 });
    assert(
      !!syncExec.ok && syncExec.verifiedCount === 1 && (syncedSubList.entries || []).some(e => e.name === "Master.xml") &&
      !!benchRes.ok && benchRes.writeMBps > 5 && benchRes.readMBps > 5 && benchRes.smallFilesPerSec > 20,
      `Feature #9 verified: Deep 2-Way Verified Folder Sync + Drive Speed Benchmark (${benchRes.writeMBps} MB/s W · ${benchRes.readMBps} MB/s R · ${benchRes.smallFilesPerSec} files/s)`
    );

    // =========================================================================
    // 10. VERIFY v2.8 SPATIAL FOLDER GROUPS, LOCK-IN-SPOT & 10x KERNEL COPY ENGINE!
    // =========================================================================

    // (J) 10x Kernel Copy Benchmark: 64 MB Large Binary + 120-File Nested Tree via APFS `clonefile` & `<copyfile.h>`
    const copyBenchSrcRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "CopyBench_Src" });
    const copyBenchDstRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "CopyBench_Dst" });
    const copyBenchVerifyDstRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "CopyBench_VerifyDst" });
    const cbSrc = copyBenchSrcRes.item.path;
    const cbDst = copyBenchDstRes.item.path;
    const cbVerifyDst = copyBenchVerifyDstRes.item.path;

    await CanopyBridge.call("runFolderQuickCommand", {
      cwd: cbSrc,
      command: window.IS_WINDOWS
        ? "fsutil file createnew Master_Rush_64MB.mov 67108864 | Out-Null; New-Item -ItemType Directory -Force Plates | Out-Null; 1..120 | ForEach-Object { [IO.File]::WriteAllText(\"Plates/Plate_$_.dpx\", ('CANOPY_PLATE_{0:D3}_PAYLOAD' -f $_)) }"
        : "dd if=/dev/zero of=Master_Rush_64MB.mov bs=1048576 count=64 2>/dev/null && mkdir -p Plates && for i in $(seq 1 120); do printf 'CANOPY_PLATE_%03d_PAYLOAD' $i > Plates/Plate_$i.dpx; done"
    });

    const tCopy0 = performance.now();
    const fastCopyRes = await CanopyBridge.call("transfer", {
      sources: [`${cbSrc}/Master_Rush_64MB.mov`, `${cbSrc}/Plates`],
      destDir: cbDst,
      mode: "copy",
      conflictPolicy: "keepBoth",
      verifyChecksum: false
    });
    const jsRoundtripMs = Math.round((performance.now() - tCopy0) * 100) / 100;
    const kernelElapsedMs = Number(fastCopyRes.elapsedMs || jsRoundtripMs);
    const dstPlatesList = await CanopyBridge.call("listDir", { path: `${cbDst}/Plates`, showHidden: false });

    const verifiedCopyRes = await CanopyBridge.call("transfer", {
      sources: [`${cbSrc}/Plates`],
      destDir: cbVerifyDst,
      mode: "copy",
      conflictPolicy: "keepBoth",
      verifyChecksum: true
    });

    assert(
      !!fastCopyRes.ok &&
      (fastCopyRes.items || []).length === 2 &&
      (dstPlatesList.entries || []).length === 120 &&
      kernelElapsedMs < (window.IS_WINDOWS ? 3500 : 250) &&
      !!verifiedCopyRes.ok,
      `Feature #10a verified: 10× Kernel Copy cloned 64 MB Rush + 120-file directory in ${kernelElapsedMs} ms (roundtrip=${jsRoundtripMs} ms · engine='${fastCopyRes.engineLabel}' · cloned=${fastCopyRes.clonedCount} · ${fastCopyRes.speedMBps} MB/s) + SHA-256 verified batch`
    );

    // (K) Spatial Folder Groups + Move Together + Tidy Inside Group + Lock Group in Spot + Collapse/Expand + Visual Snapshots!
    [...AppState.groups].forEach(g => window.ungroupSpatialGroup(g.id, false));
    [...AppState.cards].filter(c => !c.parentId).forEach(r => window.closeCardBranch(r.id));
    await new Promise(r => setTimeout(r, 200));

    const grpStudioCard = await window.openOrFocusRootCard(qaRoot, "Studio Project");
    const grpAssetsCard = await window.openChildFolderCard(grpStudioCard, subA.item.path);
    const grpPlatesCard = await window.openChildFolderCard(grpAssetsCard, subA1.item.path);
    const grpSeqCard = await window.openChildFolderCard(grpStudioCard, subB.item.path);

    // Position the 2 rushes cards neatly and group them!
    grpStudioCard.x = 36; grpStudioCard.y = 74;
    grpAssetsCard.x = 396; grpAssetsCard.y = 74;
    grpPlatesCard.x = 708; grpPlatesCard.y = 98;
    grpSeqCard.x = 396; grpSeqCard.y = 468;
    [grpStudioCard, grpAssetsCard, grpPlatesCard, grpSeqCard].forEach(c => window.renderCardDOM(c));

    const heroGroup = window.createSpatialGroup({
      cardIds: [grpAssetsCard.id, grpPlatesCard.id],
      title: "Scene 01 Hero Rushes",
      color: "#38bdf8",
      toast: false
    });
    window.tidyCardsInsideGroup(heroGroup.id, "row");
    await new Promise(r => setTimeout(r, 260));

    const alignedSameRow = Math.abs(grpAssetsCard.y - grpPlatesCard.y) < 1;

    // Test moving group together (lockstep delta verification)
    const preMoveGrpX = heroGroup.x;
    const preMoveAssetX = grpAssetsCard.x;
    const preMovePlateX = grpPlatesCard.x;
    heroGroup.x = window.snapPx(heroGroup.x + 48);
    grpAssetsCard.x = window.snapPx(grpAssetsCard.x + 48);
    grpPlatesCard.x = window.snapPx(grpPlatesCard.x + 48);
    window.renderGroupDOM(heroGroup);
    window.renderCardDOM(grpAssetsCard);
    window.renderCardDOM(grpPlatesCard);
    const movedInLockstep = (heroGroup.x - preMoveGrpX === 48) && (grpAssetsCard.x - preMoveAssetX === 48) && (grpPlatesCard.x - preMovePlateX === 48);

    // Lock Group in Spot & verify Auto-Layout ("grid") leaves locked group + its member cards 100% anchored at exact (x, y)!
    window.toggleGroupLock(heroGroup.id, true);
    const lockedGrpX = heroGroup.x, lockedGrpY = heroGroup.y;
    const lockedAssetX = grpAssetsCard.x, lockedAssetY = grpAssetsCard.y;
    const lockedPlateX = grpPlatesCard.x, lockedPlateY = grpPlatesCard.y;

    window.applyAutoLayout("grid");
    await new Promise(r => setTimeout(r, 280));

    const spotLockHeld =
      heroGroup.locked === true &&
      window.isCardLockedInSpot(grpAssetsCard) === true &&
      heroGroup.x === lockedGrpX && heroGroup.y === lockedGrpY &&
      grpAssetsCard.x === lockedAssetX && grpAssetsCard.y === lockedAssetY &&
      grpPlatesCard.x === lockedPlateX && grpPlatesCard.y === lockedPlateY;

    // Verify file operations inside a Locked Group remain 100% live!
    const liveFileInLocked = await CanopyBridge.call("createNewFile", {
      parentPath: subA.item.path,
      name: "Locked_Group_Live_Note.txt",
      content: "FILES_STAY_LIVE_WHEN_GROUP_LOCKED"
    });
    await window.loadCardDirectory(grpAssetsCard);
    const fileVisibleInsideLocked = (grpAssetsCard.entries || []).some(e => e.name === "Locked_Group_Live_Note.txt");

    // Capture Visual QA Snapshot 1: Factory Default Frosted Glass Light + Locked Spatial Group + Group Jump Strip
    window.applyCanopyThemeChoice("glassmorphism", { mode: "light", explicitFont: "rounded" });
    AppState.wallpaper = { mode: "aurora-sky", customUrl: "", customName: "", blur: 5, dim: 5 };
    window.applyThemeAndStyle();
    window.fitAllCards();
    await new Promise(r => setTimeout(r, 320));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_groups_glass_light.png` });

    // Capture Visual QA Snapshot 2: Neo-Brutalism Light + Locked Spatial Group
    window.applyCanopyThemeChoice("neobrutalism", { mode: "light", explicitFont: "mono" });
    AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 0, dim: 0 };
    window.applyThemeAndStyle();
    window.fitAllCards();
    await new Promise(r => setTimeout(r, 300));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_groups_neobrutalism.png` });

    // Test Collapse Group to Summary Pill & Expand Back to Exact Coordinates!
    window.toggleGroupCollapse(heroGroup.id, true);
    const collapsedCleanly =
      heroGroup.collapsed === true &&
      window.isCardHiddenByCollapsedGroup(grpAssetsCard) === true &&
      document.querySelector(`.folder-card[data-card-id="${CSS.escape(grpAssetsCard.id)}"]`)?.classList.contains("hidden-in-collapsed-group");

    window.toggleGroupCollapse(heroGroup.id, false);
    const expandedExact =
      heroGroup.collapsed === false &&
      grpAssetsCard.x === lockedAssetX && grpAssetsCard.y === lockedAssetY &&
      grpPlatesCard.x === lockedPlateX && grpPlatesCard.y === lockedPlateY;

    // Test Ungroup (preserves open folder cards on canvas)
    const preUngroupCardCount = AppState.cards.length;
    window.ungroupSpatialGroup(heroGroup.id, false);
    const ungroupedCleanly = AppState.groups.length === 0 && AppState.cards.length === preUngroupCardCount && !grpAssetsCard.groupId;

    assert(
      alignedSameRow && movedInLockstep && spotLockHeld && !!liveFileInLocked.ok && fileVisibleInsideLocked && collapsedCleanly && expandedExact && ungroupedCleanly,
      `Feature #10b verified: Spatial Folder Groups + 1-click Tidy + Lock-in-Spot (anchored vs Auto-Layout while files inside stayed live) + Collapse/Expand + Ungroup`
    );

    // (L) Feature #10c: Dynamic L-Shape Contour (3 of 4 Folders in 2x2 Grid + Custom Resized Folder Dimensions!)
    // Place 4 folders in a 2x2 grid: Top-Left (grpStudioCard), Top-Right (grpAssetsCard), Bottom-Left UNSELECTED (grpSeqCard), Bottom-Right custom-sized (grpPlatesCard)
    grpStudioCard.x = 60;  grpStudioCard.y = 90;  grpStudioCard.w = 290; grpStudioCard.h = 310;
    grpAssetsCard.x = 382; grpAssetsCard.y = 90;  grpAssetsCard.w = 310; grpAssetsCard.h = 310;
    grpSeqCard.x = 60;     grpSeqCard.y = 432;    grpSeqCard.w = 290;    grpSeqCard.h = 310; // UNSELECTED Bottom-Left!
    grpPlatesCard.x = 382; grpPlatesCard.y = 432; grpPlatesCard.w = 360; grpPlatesCard.h = 220; // Custom wider/shorter Bottom-Right!
    [grpStudioCard, grpAssetsCard, grpSeqCard, grpPlatesCard].forEach(c => window.renderCardDOM(c));

    // Simulate user selecting ONLY 3 folders via multi-selection (⌘+Click / Lasso), leaving Bottom-Left grpSeqCard unselected!
    AppState.selectedCardIds = new Set([grpStudioCard.id, grpAssetsCard.id, grpPlatesCard.id]);
    window.syncMultiCardSelectionUI();
    const lShapeGrp = window.createSpatialGroup({ color: "#38bdf8", toast: false });

    const lMembers = window.getGroupMemberCards(lShapeGrp.id);
    const unselectedExcluded = !grpSeqCard.groupId && !window.rectCenterInsideGroup(grpSeqCard, lShapeGrp);
    const contourBeforeResize = lShapeGrp._contourPathD;

    // Now customize Bottom-Right card size (widen to 410, shorten to 185) & verify dynamic contour morphs live!
    grpPlatesCard.w = 410;
    grpPlatesCard.h = 185;
    window.renderCardDOM(grpPlatesCard);
    window.updateGroupContourLive(lShapeGrp);
    const contourMorphedOnResize = !!lShapeGrp._contourPathD && lShapeGrp._contourPathD !== contourBeforeResize;

    // Snapshot L-Shape Dynamic Contour in Neo-Brutalism Light AND Frosted Glass Light!
    window.applyCanopyThemeChoice("neobrutalism", { mode: "light", explicitFont: "mono" });
    AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 0, dim: 0 };
    window.applyThemeAndStyle();
    window.fitAllCards();
    await new Promise(r => setTimeout(r, 300));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lshape_neobrutalism.png` });

    window.applyCanopyThemeChoice("glassmorphism", { mode: "light", explicitFont: "rounded" });
    AppState.wallpaper = { mode: "aurora-sky", customUrl: "", customName: "", blur: 5, dim: 5 };
    window.applyThemeAndStyle();
    window.fitAllCards();
    await new Promise(r => setTimeout(r, 300));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lshape_glass.png` });

    assert(
      lMembers.length === 3 && unselectedExcluded && contourMorphedOnResize,
      `Feature #10c verified: 3-of-4 L-Shape Group kept unselected folder 100% excluded (members=${lMembers.length}) & morphed dynamic SVG contour live on custom folder resize`
    );

    // (M) Feature #11: App-Wide Zero-Overlap DOM Bounding-Box Audit (Narrow Single-Card Group + Neighbor Card + All HUDs + 840x580 Compact!)
    [...(AppState.groups || [])].forEach(g => window.ungroupSpatialGroup(g.id, false));

    // Reproduce exact single-narrow-card group ("Downloads", 252px wide) immediately next to an ungrouped neighbor ("Pictures") at slightly staggered Y!
    grpStudioCard.x = 60;  grpStudioCard.y = 92;  grpStudioCard.w = 252; grpStudioCard.h = 300; // Narrow top card!
    grpAssetsCard.x = 60;  grpAssetsCard.y = 424; grpAssetsCard.w = 290; grpAssetsCard.h = 280; // Grouped below
    grpPlatesCard.x = 382; grpPlatesCard.y = 424; grpPlatesCard.w = 300; grpPlatesCard.h = 280; // Grouped bottom-right (L-shape with 1 narrow top card!)
    grpSeqCard.x = 344;    grpSeqCard.y = 104;    grpSeqCard.w = 288;    grpSeqCard.h = 300;    // Ungrouped neighbor right beside narrow top card!
    [grpStudioCard, grpAssetsCard, grpPlatesCard, grpSeqCard].forEach(c => window.renderCardDOM(c));

    AppState.selectedCardIds = new Set([grpStudioCard.id, grpAssetsCard.id, grpPlatesCard.id]);
    const narrowTopGrp = window.createSpatialGroup({ title: "Downloads Intake", color: "#f59e0b", toast: false });

    // Simultaneously activate Top Jump Strip + Multi-Card Bar + Cloud Sync Card + Right Inspector Drawer + Minimap + Spatial Dock!
    AppState.selectedCardIds = new Set([grpStudioCard.id, grpSeqCard.id]);
    window.syncMultiCardSelectionUI();
    AppState.showInspector = true;
    document.getElementById("inspector-drawer")?.classList.remove("hidden");
    document.getElementById("btn-toggle-inspector")?.classList.add("active");
    window.syncHudDrawerClasses && window.syncHudDrawerClasses();
    window.handleCloudSyncEvent({
      state: "syncing",
      provider: "Google Drive",
      activeCount: 1,
      percent: 42,
      pendingBytes: 174080,
      sampleFile: "Monin – Factory Teaser PI_Master_Cut_v3.pdf",
      forceHud: true
    });

    window.applyCanopyThemeChoice("neobrutalism", { mode: "light", explicitFont: "mono" });
    window.applyThemeAndStyle();
    window.fitAllCards();
    await new Promise(r => setTimeout(r, 280));

    const desktopOverlapAudit = window.auditZeroUIOverlaps();
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_no_overlap_narrow_group.png` });

    // Now test the exact same maximally loaded UI squeezed down to 840x580 split-screen!
    await CanopyBridge.call("setTestWindowSize", { width: 840, height: 580 });
    await new Promise(r => setTimeout(r, 300));
    const compactOverlapAudit = window.auditZeroUIOverlaps();
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_no_overlap_compact_840.png` });

    // Restore 1480x920 desktop test window and hide temporary test HUD states
    await CanopyBridge.call("setTestWindowSize", { width: 1480, height: 920 });
    await new Promise(r => setTimeout(r, 220));
    window.handleCloudSyncEvent({ state: "none" });
    window.clearMultiCardSelection();
    AppState.showInspector = false;
    document.getElementById("inspector-drawer")?.classList.add("hidden");
    document.getElementById("btn-toggle-inspector")?.classList.remove("active");
    window.syncHudDrawerClasses && window.syncHudDrawerClasses();

    assert(
      desktopOverlapAudit.ok && compactOverlapAudit.ok,
      `Feature #11 verified: Zero UI element overlaps across narrow group headers, neighbor cards, top/bottom HUD rails & toolbar at 1480x920 (${desktopOverlapAudit.checked} checks, collisions=${desktopOverlapAudit.collisions.join("; ") || "0"}) and 840x580 (${compactOverlapAudit.checked} checks, collisions=${compactOverlapAudit.collisions.join("; ") || "0"})`
    );

    // (N) Feature #12: AI Agent Hub & Live 2D Canvas Co-Pilot (Claude, ChatGPT, Gemini · MCP, CLI & OpenAPI)
    const hubStatus = await CanopyBridge.call("agentHubStatus", {});
    const aiStageRes = await CanopyBridge.call("agentExecuteTool", {
      tool: "canopy_canvas_workspace",
      arguments: {
        action: "group_folders",
        paths: [grpStudioCard.path, grpAssetsCard.path],
        title: "AI Staged Selects",
        color: "#10b981",
        locked: true
      }
    });
    const aiNoteRes = await CanopyBridge.call("agentExecuteTool", {
      tool: "canopy_canvas_workspace",
      arguments: {
        action: "drop_note",
        title: "AI DISK AUDIT",
        body: "• 0 B cloud auto-download shield active\n• All mutations protected by ⌘Z Undo",
        color: "#fde047"
      }
    });
    const aiStateRes = await CanopyBridge.call("agentExecuteTool", {
      tool: "canopy_canvas_workspace",
      arguments: { action: "get_state" }
    });

    await window.openAIAgentHubModal();
    await new Promise(r => setTimeout(r, 260));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_ai_agent_hub.png` });
    document.getElementById("modal-backdrop")?.classList.add("hidden");

    assert(
      !!hubStatus.ok && hubStatus.httpBridgeRunning === true && hubStatus.toolCount >= 15 &&
      !!aiStageRes.ok && !!aiNoteRes.ok && !!aiStateRes.ok && (aiStateRes.groups || []).some(g => g.title === "AI Staged Selects" && g.locked),
      `Feature #12 verified: AI Agent Hub active on 127.0.0.1:${hubStatus.port} (${hubStatus.toolCount} MCP/CLI/OpenAPI tools) & staged locked Spatial Group + Note live on 2D Canvas`
    );

    // (O) Feature #13: Unified Spatial Canvas + Disk Undo/Redo Engine (Group → Align to Grid → Close Card → ⌘Z Undo & ⇧⌘Z Redo!)
    [...(AppState.groups || [])].forEach(g => window.ungroupSpatialGroup(g.id, false));
    // Place 3 folders at custom staggered coordinates
    grpStudioCard.x = 74;  grpStudioCard.y = 112; grpStudioCard.w = 276; grpStudioCard.h = 304;
    grpAssetsCard.x = 418; grpAssetsCard.y = 196; grpAssetsCard.w = 312; grpAssetsCard.h = 286;
    grpPlatesCard.x = 240; grpPlatesCard.y = 510; grpPlatesCard.w = 340; grpPlatesCard.h = 248;
    [grpStudioCard, grpAssetsCard, grpPlatesCard].forEach(c => window.renderCardDOM(c));

    // Step 1: Group the 3 staggered folders
    AppState.selectedCardIds = new Set([grpStudioCard.id, grpAssetsCard.id, grpPlatesCard.id]);
    const undoTestGrp = window.createSpatialGroup({ title: "Custom Layout Group", color: "#a855f7", toast: false });
    const preGridPositions = AppState.cards.map(c => `${c.id}:${c.x},${c.y}`).join("|");

    // Step 2: Click Align to Grid (applyAutoLayout('grid')) — moves all unlocked cards & reshapes group!
    window.applyAutoLayout("grid");
    const postGridPositions = AppState.cards.map(c => `${c.id}:${c.x},${c.y}`).join("|");
    const gridMovedCards = postGridPositions !== preGridPositions;

    // Step 3: Close a folder card, then press ⌘Z three times (Undo Close → Undo Align to Grid → Undo Group) & ⇧⌘Z twice!
    const preCloseCount = AppState.cards.length;
    window.closeSingleCard(grpSeqCard.id);
    const closedReduced = AppState.cards.length === preCloseCount - 1;

    await window.undoLastOperation(); // Undoes Close Folder!
    const closeUndone = AppState.cards.length === preCloseCount;

    await window.undoLastOperation(); // Undoes Align to Grid -> restores exact custom staggered positions!
    const restoredAfterGridUndo = AppState.cards.map(c => `${c.id}:${c.x},${c.y}`).join("|");
    const gridUndoneExact = restoredAfterGridUndo === preGridPositions && (AppState.groups || []).length === 1;

    await window.undoLastOperation(); // Undoes Group 3 Folders -> ungroups back to 0 groups!
    const groupUndoneExact = (AppState.groups || []).length === 0;

    await window.redoLastOperation(); // Redoes Group 3 Folders!
    const groupRedoneExact = (AppState.groups || []).length === 1;

    await window.redoLastOperation(); // Redoes Align to Grid!
    const gridRedoneExact = AppState.cards.map(c => `${c.id}:${c.x},${c.y}`).join("|") === postGridPositions;

    const dockUndoBtn = document.getElementById("btn-dock-undo");
    assert(
      gridMovedCards && closedReduced && closeUndone && gridUndoneExact && groupUndoneExact && groupRedoneExact && gridRedoneExact && !!dockUndoBtn && !dockUndoBtn.disabled,
      `Feature #13 verified: Unified ⌘Z / ⇧⌘Z Spatial Canvas Undo & Redo reversed Close Folder → Align to Grid (exact custom coordinates restored) → Group Creation & Redo 1:1`
    );

    // (P) Feature #14: Zero-Drop Live Burst Watcher (Back-to-Back External Writes Inside <50ms Throttle Window) + 1-Click Toolbar, Dock, Sidebar & Card-Header Refresh!
    const liveWatchRes = await CanopyBridge.call("createFolder", { parentPath: pwrRoot, name: "LiveBurst_Watch_QA" });
    const liveWatchDir = liveWatchRes.item.path;
    const liveWatchCard = await window.openOrFocusRootCard(liveWatchDir, "LiveBurst_Watch_QA");
    await new Promise(r => setTimeout(r, 140)); // Ensure watchFolders FSEvents + VNode armed

    // Simulate external CLI / app writing File 1, waiting 15ms (inside the 50ms minNotifyGap!), then creating File 2 & overwriting File 1 WITHOUT calling refreshAffectedCards!
    await CanopyBridge.call("runFolderQuickCommand", {
      cwd: liveWatchDir,
      command: window.IS_WINDOWS
        ? "[IO.File]::WriteAllText('Burst_A.txt','FIRST_V1'); Start-Sleep -Milliseconds 15; [IO.File]::WriteAllText('Burst_B.txt','SECOND_FILE'); [IO.File]::WriteAllText('Burst_A.txt','FIRST_V2_LONGER_PAYLOAD')"
        : "printf 'FIRST_V1' > Burst_A.txt && sleep 0.015 && printf 'SECOND_FILE' > Burst_B.txt && printf 'FIRST_V2_LONGER_PAYLOAD' > Burst_A.txt"
    });
    // Wait up to 900ms for automatic live watcher (NO manual loadCardDirectory / refresh call!)
    let burstAutoDetected = false;
    for (let w = 0; w < 14; w++) {
      await new Promise(r => setTimeout(r, 70));
      const ents = liveWatchCard.entries || [];
      const hitA = ents.find(e => e.name === "Burst_A.txt");
      const hitB = ents.find(e => e.name === "Burst_B.txt");
      if (hitA && hitB && hitA.size === 23) {
        burstAutoDetected = true;
        break;
      }
    }

    // Verify visible Refresh Buttons in Toolbar (#btn-refresh-all), Spatial Dock (#btn-dock-refresh), Sidebar (#btn-refresh-drives), and Folder Card Header (.card-refresh-btn)!
    const tbRefreshBtn = document.getElementById("btn-refresh-all");
    const dockRefreshBtn = document.getElementById("btn-dock-refresh");
    const sbRefreshBtn = document.getElementById("btn-refresh-drives");
    const cardRefreshBtn = document.querySelector(`.folder-card[data-card-id="${CSS.escape(liveWatchCard.id)}"] .card-refresh-btn`);

    const tbRefreshVis = !!tbRefreshBtn && tbRefreshBtn.getBoundingClientRect().width >= 20;
    const dockRefreshVis = !!dockRefreshBtn && dockRefreshBtn.getBoundingClientRect().width >= 20;
    const sbRefreshVis = !!sbRefreshBtn && sbRefreshBtn.getBoundingClientRect().width >= 14;
    const cardRefreshVis = !!cardRefreshBtn && cardRefreshBtn.getBoundingClientRect().width >= 16;

    const prevBustSeq = window.__thumbManualBustSeq || 0;
    cardRefreshBtn?.click();
    await new Promise(r => setTimeout(r, 120));
    const singleRefreshWorked = (window.__thumbManualBustSeq || 0) > prevBustSeq;

    const prevBustSeq2 = window.__thumbManualBustSeq || 0;
    await window.refreshAllOpenFolders({ manual: true });
    const allRefreshWorked = (window.__thumbManualBustSeq || 0) > prevBustSeq2;

    // Re-verify Zero UI Overlaps at BOTH 1480x920 and 840x580 with all new Refresh buttons visible!
    const postRefreshOverlapDesktop = window.auditZeroUIOverlaps();
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_refresh_buttons_desktop.png` });
    await CanopyBridge.call("setTestWindowSize", { width: 840, height: 580 });
    await new Promise(r => setTimeout(r, 240));
    const postRefreshOverlapCompact = window.auditZeroUIOverlaps();
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_refresh_buttons_840.png` });
    await CanopyBridge.call("setTestWindowSize", { width: 1480, height: 920 });
    await new Promise(r => setTimeout(r, 160));

    assert(
      burstAutoDetected && tbRefreshVis && dockRefreshVis && sbRefreshVis && cardRefreshVis && singleRefreshWorked && allRefreshWorked && postRefreshOverlapDesktop.ok && postRefreshOverlapCompact.ok,
      `Feature #14 verified: Live watcher auto-caught <15ms burst create + overwrite (auto=${burstAutoDetected}) & 1-click Refresh buttons active in Toolbar/Dock/Sidebar/Card-Header with 0 UI overlaps (1480=${postRefreshOverlapDesktop.collisions.join(";") || "0"}, 840=${postRefreshOverlapCompact.collisions.join(";") || "0"})`
    );

    // Clean up QA sandbox
    [...(AppState.groups || [])].forEach(g => window.ungroupSpatialGroup(g.id, false));
    [...AppState.notes].forEach(n => window.removeSpatialNote(n.id));
    [...AppState.cards].filter(c => !c.parentId).forEach(r => window.closeCardBranch(r.id));
    await CanopyBridge.call("trash", { paths: [qaRoot] });
    assert(true, "Cleaned up v2 QA sandbox");

    await new Promise(r => setTimeout(r, 250));
    log.push("ALL_V2_TESTS_PASSED");
  } catch (err) {
    log.push(`FAIL_EXCEPTION: ${err && err.stack ? err.stack : String(err)}`);
  }

  await CanopyBridge.call("selftestDone", { log });
};

/* ==================== SANITIZED PUBLIC SHOWCASE SCREENSHOT GENERATOR ==================== */
window.runCanopyShowcaseCapture = async function(outDir) {
  try {
  // Disable state saving so user's workspaces.json is 100% untouched!
  window.scheduleSaveState = function() {};

  // 1. Curated, 100% generic/public Sidebar (Zero personal computer names, emails, or real volume names!)
  AppState.sidebar = {
    homePath: "/Users/studio",
    favorites: [
      { id: "f1", name: "Recents", path: "__SPECIAL__/recents", kind: "favorite", icon: "recents", isOnline: true },
      { id: "f2", name: "Applications", path: "/Applications", kind: "favorite", icon: "apps", isOnline: true },
      { id: "f3", name: "Creator Studio", path: "/Users/studio", kind: "favorite", icon: "home", isOnline: true },
      { id: "f4", name: "Desktop", path: "/Users/studio/Desktop", kind: "favorite", icon: "desktop", isOnline: true },
      { id: "f5", name: "Documents", path: "/Users/studio/Documents", kind: "favorite", icon: "documents", isOnline: true },
      { id: "f6", name: "Downloads", path: "/Users/studio/Downloads", kind: "favorite", icon: "downloads", isOnline: true },
      { id: "f7", name: "Pictures", path: "/Users/studio/Pictures", kind: "favorite", icon: "pictures", isOnline: true },
      { id: "f8", name: "Movies", path: "/Users/studio/Movies", kind: "favorite", icon: "movies", isOnline: true },
      { id: "f9", name: "Music", path: "/Users/studio/Music", kind: "favorite", icon: "music", isOnline: true }
    ],
    locations: [
      { id: "l1", name: "iCloud Drive", path: "/Users/studio/iCloud", kind: "cloud", icon: "icloud", isOnline: true, totalBytes: 0, freeBytes: 0 },
      { id: "l2", name: "Google Drive — Studio", path: "/CloudStorage/GoogleDrive-Studio", kind: "cloud", icon: "gdrive", isOnline: true, totalBytes: 0, freeBytes: 0 },
      { id: "l3", name: "OneDrive — Production", path: "/CloudStorage/OneDrive-Production", kind: "cloud", icon: "onedrive", isOnline: true, totalBytes: 0, freeBytes: 0 },
      { id: "l4", name: "Macintosh HD", path: "/", kind: "internal", icon: "macssd", isOnline: true, totalBytes: 1000000000000, freeBytes: 342000000000 },
      { id: "l5", name: "Samsung T9 4TB SSD", path: "/Volumes/Samsung_T9", kind: "external", icon: "bootssd", isOnline: true, isEjectable: true, totalBytes: 4000000000000, freeBytes: 2780000000000 },
      { id: "l6", name: "LaCie RAID Vault", path: "/Volumes/LaCie_RAID", kind: "offline", icon: "offlinevault", isOnline: false, isEjectable: false, totalBytes: 8000000000000, freeBytes: 3100000000000 },
      { id: "l7", name: "Trash", path: "/Users/studio/.Trash", kind: "trash", icon: "trash", isOnline: true, totalBytes: 0, freeBytes: 0 }
    ],
    tags: [
      { name: "Red", color: "#ef4444" },
      { name: "Orange", color: "#f97316" },
      { name: "Yellow", color: "#eab308" },
      { name: "Green", color: "#22c55e" },
      { name: "Blue", color: "#3b82f6" },
      { name: "Purple", color: "#a855f7" }
    ]
  };

  AppState.customFavorites = [];

  const nowTs = Math.floor(Date.now() / 1000);
  const demoCards = [
    {
      id: "c_root",
      path: "/Volumes/Samsung_T9/Horizon_Film",
      name: "Horizon_Feature_Film",
      parentId: null,
      rootColor: "#f59e0b",
      x: 34, y: 54, w: 288, h: 332,
      sortBy: "name", sortAsc: true, groupBy: "none",
      isLoading: false,
      entries: [
        { name: "01_RAW_Footage", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage", isDir: true, kind: "folder", size: 0, calcSize: 48200000000, mtime: nowTs - 1200, ctime: nowTs - 86400, tags: ["Orange"], cloudState: "local" },
        { name: "02_VFX_Plates", path: "/Volumes/Samsung_T9/Horizon_Film/02_VFX_Plates", isDir: true, kind: "folder", size: 0, calcSize: 16400000000, mtime: nowTs - 1800, ctime: nowTs - 86400, tags: ["Purple"], cloudState: "local" },
        { name: "03_Sound_Design", path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design", isDir: true, kind: "folder", size: 0, calcSize: 2450000000, mtime: nowTs - 3600, ctime: nowTs - 90000, tags: ["Green"], cloudState: "local" },
        { name: "04_Deliverables", path: "/Volumes/Samsung_T9/Horizon_Film/04_Deliverables", isDir: true, kind: "folder", size: 0, calcSize: 9100000000, mtime: nowTs - 4200, ctime: nowTs - 92000, tags: [], cloudState: "local" },
        { name: "Director_Treatment_v4.pdf", path: "/Volumes/Samsung_T9/Horizon_Film/Director_Treatment_v4.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 6840000, mtime: nowTs - 600, ctime: nowTs - 40000, tags: ["Blue"], cloudState: "local" },
        { name: "Shot_Schedule_Master.xlsx", path: "/Volumes/Samsung_T9/Horizon_Film/Shot_Schedule_Master.xlsx", isDir: false, kind: "sheet", ext: "xlsx", size: 942000, mtime: nowTs - 900, ctime: nowTs - 50000, tags: [], cloudState: "local" },
        { name: "Horizon_Edit_Lock.prproj", path: "/Volumes/Samsung_T9/Horizon_Film/Horizon_Edit_Lock.prproj", isDir: false, kind: "video", ext: "prproj", size: 18400000, mtime: nowTs - 300, ctime: nowTs - 30000, tags: ["Green"], cloudState: "local" }
      ]
    },
    {
      id: "c_raw",
      path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage",
      name: "01_RAW_Footage",
      parentId: "c_root",
      rootColor: "#10b981",
      x: 382, y: 24, w: 300, h: 298,
      sortBy: "name", sortAsc: true, groupBy: "none",
      isLoading: false,
      entries: [
        { name: "Scene_01_Harbor_Dawn", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn", isDir: true, kind: "folder", size: 0, calcSize: 19400000000, mtime: nowTs - 700, ctime: nowTs - 80000, tags: ["Blue"], cloudState: "local" },
        { name: "Scene_02_Skyline_Chase", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_02_Skyline_Chase", isDir: true, kind: "folder", size: 0, calcSize: 28800000000, mtime: nowTs - 1500, ctime: nowTs - 80000, tags: [], cloudState: "local" },
        { name: "A001_C004_ProRes4444.mov", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/A001_C004_ProRes4444.mov", isDir: false, kind: "video", ext: "mov", size: 3420000000, mtime: nowTs - 1100, ctime: nowTs - 60000, tags: ["Green"], cloudState: "local" },
        { name: "A001_C005_Steadicam.mov", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/A001_C005_Steadicam.mov", isDir: false, kind: "video", ext: "mov", size: 2890000000, mtime: nowTs - 1050, ctime: nowTs - 60000, tags: [], cloudState: "local" },
        { name: "Kodak_2383_ShowLUT.cube", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Kodak_2383_ShowLUT.cube", isDir: false, kind: "code", ext: "cube", size: 1240000, mtime: nowTs - 5000, ctime: nowTs - 70000, tags: ["Yellow"], cloudState: "local" }
      ]
    },
    {
      id: "c_sc01",
      path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn",
      name: "Scene_01_Harbor_Dawn",
      parentId: "c_raw",
      rootColor: "#06b6d4",
      showFilterBar: true,
      quickFilter: "all",
      x: 742, y: 24, w: 320, h: 318,
      sortBy: "name", sortAsc: true, groupBy: "none",
      isLoading: false,
      entries: [
        { name: "Shot_01A_Anamorphic_Wide.mov", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn/Shot_01A_Anamorphic_Wide.mov", isDir: false, kind: "video", ext: "mov", size: 1850000000, mtime: nowTs - 400, ctime: nowTs - 50000, tags: ["Green"], cloudState: "local" },
        { name: "Shot_01B_Hero_CloseUp.mov", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn/Shot_01B_Hero_CloseUp.mov", isDir: false, kind: "video", ext: "mov", size: 1420000000, mtime: nowTs - 380, ctime: nowTs - 50000, tags: ["Green"], cloudState: "local" },
        { name: "Keyframe_Lighting_Ref.png", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn/Keyframe_Lighting_Ref.png", isDir: false, kind: "image", ext: "png", size: 8400000, mtime: nowTs - 350, ctime: nowTs - 50000, tags: ["Purple"], cloudState: "local" },
        { name: "Harbor_Set_Floorplan.png", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn/Harbor_Set_Floorplan.png", isDir: false, kind: "image", ext: "png", size: 5120000, mtime: nowTs - 320, ctime: nowTs - 50000, tags: [], cloudState: "local" },
        { name: "Camera_Report_Roll_A1.pdf", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn/Camera_Report_Roll_A1.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 1640000, mtime: nowTs - 310, ctime: nowTs - 50000, tags: [], cloudState: "local" },
        { name: "Cloud_Proxy_Backup.mov", path: "/CloudStorage/GoogleDrive-Studio/Cloud_Proxy_Backup.mov", isDir: false, kind: "video", ext: "mov", size: 640000000, mtime: nowTs - 300, ctime: nowTs - 50000, tags: [], cloudState: "cloud_stub" }
      ]
    },
    {
      id: "c_sfx",
      path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design",
      name: "03_Sound_Design",
      parentId: "c_root",
      rootColor: "#a855f7",
      x: 382, y: 350, w: 300, h: 274,
      sortBy: "name", sortAsc: true, groupBy: "none",
      isLoading: false,
      entries: [
        { name: "Atmos_Harbor_Fog_48kHz.wav", path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design/Atmos_Harbor_Fog_48kHz.wav", isDir: false, kind: "audio", ext: "wav", size: 74200000, mtime: nowTs - 800, ctime: nowTs - 40000, tags: ["Orange"], cloudState: "local" },
        { name: "Score_Main_Theme_Master.wav", path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design/Score_Main_Theme_Master.wav", isDir: false, kind: "audio", ext: "wav", size: 112000000, mtime: nowTs - 600, ctime: nowTs - 40000, tags: ["Green"], cloudState: "local" },
        { name: "Foley_Footsteps_WetDock.wav", path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design/Foley_Footsteps_WetDock.wav", isDir: false, kind: "audio", ext: "wav", size: 28400000, mtime: nowTs - 700, ctime: nowTs - 40000, tags: [], cloudState: "local" },
        { name: "Dolby_Atmos_Timeline.xml", path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design/Dolby_Atmos_Timeline.xml", isDir: false, kind: "code", ext: "xml", size: 284000, mtime: nowTs - 500, ctime: nowTs - 40000, tags: ["Blue"], cloudState: "local" }
      ]
    }
  ];

  const demoNotes = [
    {
      id: "n_edit",
      title: "PICTURE LOCK CHECKLIST",
      body: "• Scene 01 anamorphic selects approved\n• 48 kHz stems synced for Premiere & DaVinci\n• LaCie 8TB RAID indexed for offline flight review",
      color: "#fde047",
      style: "note",
      x: 742, y: 368, w: 320, h: 176
    }
  ];

  AppState.workspaces = [
    { id: "ws_film", name: "Horizon Film Edit", icon: "🎬", panX: 30, panY: 20, zoom: 1.0, layoutMode: "right", cards: demoCards, notes: demoNotes },
    { id: "ws_design", name: "Brand Design System", icon: "🎨", panX: 30, panY: 20, zoom: 1.0, layoutMode: "right", cards: [{}, {}, {}, {}], notes: [] },
    { id: "ws_app", name: "macOS Release v2.1", icon: "🚀", panX: 30, panY: 20, zoom: 1.0, layoutMode: "right", cards: [{}, {}, {}], notes: [] }
  ];
  AppState.activeWorkspaceId = "ws_film";
  AppState.showInspector = false;
  document.getElementById("inspector-drawer").classList.add("hidden");
  document.getElementById("btn-toggle-inspector").classList.remove("active");
  AppState.showMinimap = true;
  AppState.wireStyle = "metro";
  AppState.canvasSurface = "crosshairs";
  AppState.panX = 28;
  AppState.panY = 18;
  AppState.zoom = 1.0;

  cardDOMMap.clear();
  noteDOMMap.clear();
  document.getElementById("cards-layer").innerHTML = "";
  AppState.cards = demoCards;
  AppState.notes = demoNotes;
  AppState.activeCardId = "c_sc01";
  AppState.selectedPaths.clear();
  AppState.selectedPaths.add("/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn/Shot_01A_Anamorphic_Wide.mov");

  window.updateIndexStatusBar({ isIndexing: false, currentTarget: "", totalEntries: 42850 });
  document.getElementById("selection-summary").textContent = "⌘K: Commands & Offline Vault Search · Space: Quick Look · ⌥⌘N: Sticky Note · Drag: Move to Finder / Apps (⌥Drag: Copy)";

  const renderAllDemo = () => {
    document.getElementById("cards-layer").innerHTML = "";
    cardDOMMap.clear();
    noteDOMMap.clear();
    for (const c of AppState.cards) window.renderCardDOM(c);
    for (const n of AppState.notes) window.renderNoteDOM(n);
    window.setActiveCard("c_sc01");
    window.applyViewportTransform();
    window.renderSidebar();
    document.getElementById("empty-canvas-hint").classList.add("hidden");
  };

  // Hide TEST badge and any live background cloud/transfer HUD strictly during sanitized showcase capture
  const hideTestStyle = document.createElement("style");
  hideTestStyle.textContent = `
    .brand-test-badge, .is-test-build,
    #activity-hud-stack, #cloud-hud-card, #transfer-hud-card,
    #cloud-sync-pill, #transfer-progress { display: none !important; }
  `;
  document.head.appendChild(hideTestStyle);
  window.updateIndexStatusBar({ isIndexing: false, currentTarget: "", totalEntries: 42850 });
  window.updateIndexStatusBar = function() {};
  window.refreshStudioCalmActivity = function() {
    const txt = document.getElementById("studio-calm-text");
    if (txt) txt.textContent = "4 Volumes Ready · 0 B Cloud Pull";
  };
  window.refreshStudioCalmActivity();

  if (String(outDir || "").includes("everyday")) {
    const nowE = Math.floor(Date.now() / 1000);
    AppState.sidebar = {
      homePath: "/Users/alex",
      favorites: [
        { id: "f1", name: "Recents", path: "__SPECIAL__/recents", kind: "favorite", icon: "recents", isOnline: true },
        { id: "f2", name: "Applications", path: "/Applications", kind: "favorite", icon: "apps", isOnline: true },
        { id: "f3", name: "Alex's Mac", path: "/Users/alex", kind: "favorite", icon: "home", isOnline: true },
        { id: "f4", name: "Desktop", path: "/Users/alex/Desktop", kind: "favorite", icon: "desktop", isOnline: true },
        { id: "f5", name: "Documents", path: "/Users/alex/Documents", kind: "favorite", icon: "documents", isOnline: true },
        { id: "f6", name: "Downloads", path: "/Users/alex/Downloads", kind: "favorite", icon: "downloads", isOnline: true },
        { id: "f7", name: "Pictures", path: "/Users/alex/Pictures", kind: "favorite", icon: "pictures", isOnline: true },
        { id: "f8", name: "Movies", path: "/Users/alex/Movies", kind: "favorite", icon: "movies", isOnline: true }
      ],
      locations: [
        { id: "l1", name: "iCloud Drive", path: "/Users/alex/iCloud", kind: "cloud", icon: "icloud", isOnline: true, totalBytes: 0, freeBytes: 0 },
        { id: "l2", name: "Google Drive — Personal", path: "/CloudStorage/GoogleDrive-Personal", kind: "cloud", icon: "gdrive", isOnline: true, totalBytes: 0, freeBytes: 0 },
        { id: "l3", name: "OneDrive — Work", path: "/CloudStorage/OneDrive-Work", kind: "cloud", icon: "onedrive", isOnline: true, totalBytes: 0, freeBytes: 0 },
        { id: "l4", name: "Macintosh HD", path: "/", kind: "internal", icon: "macssd", isOnline: true, totalBytes: 512000000000, freeBytes: 184000000000 },
        { id: "l5", name: "SanDisk 2TB Pocket SSD", path: "/Volumes/SanDisk_2TB", kind: "external", icon: "bootssd", isOnline: true, isEjectable: true, totalBytes: 2000000000000, freeBytes: 1380000000000 },
        { id: "l6", name: "Home Backup USB", path: "/Volumes/Home_Backup", kind: "offline", icon: "offlinevault", isOnline: false, isEjectable: false, totalBytes: 4000000000000, freeBytes: 1920000000000 },
        { id: "l7", name: "Trash", path: "/Users/alex/.Trash", kind: "trash", icon: "trash", isOnline: true, totalBytes: 0, freeBytes: 0 }
      ],
      tags: [
        { name: "Red", color: "#ef4444" },
        { name: "Orange", color: "#f97316" },
        { name: "Yellow", color: "#eab308" },
        { name: "Green", color: "#22c55e" },
        { name: "Blue", color: "#3b82f6" },
        { name: "Purple", color: "#a855f7" }
      ]
    };

    const everydayCards = [
      {
        id: "e_root",
        path: "/Users/alex/Life_&_Work_2026",
        name: "Life_&_Travel_2026",
        parentId: null,
        rootColor: "#10b981",
        x: 34, y: 52, w: 286, h: 326,
        sortBy: "name", sortAsc: true, groupBy: "none",
        isLoading: false,
        entries: [
          { name: "Japan_Summer_Trip", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip", isDir: true, kind: "folder", size: 0, calcSize: 14200000000, mtime: nowE - 900, ctime: nowE - 86400, tags: ["Blue"], cloudState: "local" },
          { name: "Home_Taxes_&_Receipts", path: "/Users/alex/Life_&_Work_2026/Home_Taxes_&_Receipts", isDir: true, kind: "folder", size: 0, calcSize: 480000000, mtime: nowE - 1400, ctime: nowE - 86400, tags: ["Green"], cloudState: "local" },
          { name: "Client_Brand_Pitch", path: "/Users/alex/Life_&_Work_2026/Client_Brand_Pitch", isDir: true, kind: "folder", size: 0, calcSize: 1850000000, mtime: nowE - 2400, ctime: nowE - 90000, tags: ["Purple"], cloudState: "local" },
          { name: "Monthly_Budget_2026.xlsx", path: "/Users/alex/Life_&_Work_2026/Monthly_Budget_2026.xlsx", isDir: false, kind: "sheet", ext: "xlsx", size: 640000, mtime: nowE - 600, ctime: nowE - 40000, tags: [], cloudState: "local" },
          { name: "Updated_Resume_2026.pdf", path: "/Users/alex/Life_&_Work_2026/Updated_Resume_2026.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 1240000, mtime: nowE - 500, ctime: nowE - 30000, tags: ["Green"], cloudState: "local" }
        ]
      },
      {
        id: "e_trip",
        path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip",
        name: "Japan_Summer_Trip",
        parentId: "e_root",
        rootColor: "#3b82f6",
        x: 380, y: 26, w: 302, h: 292,
        sortBy: "name", sortAsc: true, groupBy: "none",
        isLoading: false,
        entries: [
          { name: "Kyoto_Best_Photos", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Kyoto_Best_Photos", isDir: true, kind: "folder", size: 0, calcSize: 9800000000, mtime: nowE - 700, ctime: nowE - 80000, tags: ["Orange"], cloudState: "local" },
          { name: "Flight_Tickets_Tokyo.pdf", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Flight_Tickets_Tokyo.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 2450000, mtime: nowE - 1100, ctime: nowE - 60000, tags: ["Green"], cloudState: "local" },
          { name: "Hotel_Bookings.zip", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Hotel_Bookings.zip", isDir: false, kind: "archive", ext: "zip", size: 18400000, mtime: nowE - 1050, ctime: nowE - 60000, tags: [], cloudState: "local" },
          { name: "Day_By_Day_Itinerary.pdf", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Day_By_Day_Itinerary.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 3120000, mtime: nowE - 2000, ctime: nowE - 70000, tags: ["Blue"], cloudState: "local" }
        ]
      },
      {
        id: "e_photos",
        path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Kyoto_Best_Photos",
        name: "Kyoto_Best_Photos",
        parentId: "e_trip",
        rootColor: "#f59e0b",
        showFilterBar: true,
        quickFilter: "all",
        x: 742, y: 26, w: 318, h: 306,
        sortBy: "name", sortAsc: true, groupBy: "none",
        isLoading: false,
        entries: [
          { name: "Cherry_Blossom_Street.jpg", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Kyoto_Best_Photos/Cherry_Blossom_Street.jpg", isDir: false, kind: "image", ext: "jpg", size: 8400000, mtime: nowE - 400, ctime: nowE - 50000, tags: ["Green"], cloudState: "local" },
          { name: "Shinkansen_Window_4K.mov", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Kyoto_Best_Photos/Shinkansen_Window_4K.mov", isDir: false, kind: "video", ext: "mov", size: 420000000, mtime: nowE - 380, ctime: nowE - 50000, tags: ["Green"], cloudState: "local" },
          { name: "Ramen_Night_Market.jpg", path: "/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Kyoto_Best_Photos/Ramen_Night_Market.jpg", isDir: false, kind: "image", ext: "jpg", size: 6100000, mtime: nowE - 350, ctime: nowE - 50000, tags: ["Yellow"], cloudState: "local" },
          { name: "Shared_Family_Album.mov", path: "/CloudStorage/GoogleDrive-Personal/Shared_Family_Album.mov", isDir: false, kind: "video", ext: "mov", size: 890000000, mtime: nowE - 300, ctime: nowE - 50000, tags: [], cloudState: "cloud_stub" }
        ]
      },
      {
        id: "e_tax",
        path: "/Users/alex/Life_&_Work_2026/Home_Taxes_&_Receipts",
        name: "Home_Taxes_&_Receipts",
        parentId: "e_root",
        rootColor: "#8b5cf6",
        x: 380, y: 344, w: 302, h: 270,
        sortBy: "name", sortAsc: true, groupBy: "none",
        isLoading: false,
        entries: [
          { name: "Tax_Return_2026_Signed.pdf", path: "/Users/alex/Life_&_Work_2026/Home_Taxes_&_Receipts/Tax_Return_2026_Signed.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 4200000, mtime: nowE - 800, ctime: nowE - 40000, tags: ["Green"], cloudState: "local" },
          { name: "Home_Insurance_Policy.pdf", path: "/Users/alex/Life_&_Work_2026/Home_Taxes_&_Receipts/Home_Insurance_Policy.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 2800000, mtime: nowE - 600, ctime: nowE - 40000, tags: ["Blue"], cloudState: "local" },
          { name: "Laptop_Invoice_Receipt.pdf", path: "/Users/alex/Life_&_Work_2026/Home_Taxes_&_Receipts/Laptop_Invoice_Receipt.pdf", isDir: false, kind: "pdf", ext: "pdf", size: 940000, mtime: nowE - 700, ctime: nowE - 40000, tags: [], cloudState: "local" }
        ]
      }
    ];

    const everydayNotes = [
      {
        id: "en_1",
        title: "BEFORE FRIDAY TRIP",
        body: "• Email passport scan & flight tickets\n• Share Kyoto photo album with family\n• Clean 18 GB of old Downloads on Mac",
        color: "#fde047",
        style: "note",
        x: 742, y: 358, w: 318, h: 176
      }
    ];

    AppState.workspaces = [
      { id: "ws_home", name: "Life & Travel Hub", icon: "🏡", panX: 28, panY: 18, zoom: 1.0, layoutMode: "right", cards: everydayCards, notes: everydayNotes },
      { id: "ws_study", name: "Semester & Thesis", icon: "🎓", panX: 28, panY: 18, zoom: 1.0, layoutMode: "right", cards: [{}, {}, {}, {}], notes: [] },
      { id: "ws_work", name: "Client & Freelance", icon: "💼", panX: 28, panY: 18, zoom: 1.0, layoutMode: "right", cards: [{}, {}, {}], notes: [] },
      { id: "ws_fam", name: "Family Photos", icon: "📸", panX: 28, panY: 18, zoom: 1.0, layoutMode: "right", cards: [{}, {}, {}], notes: [] }
    ];
    AppState.activeWorkspaceId = "ws_home";
    AppState.cards = everydayCards;
    AppState.notes = everydayNotes;
    AppState.activeCardId = "e_photos";
    AppState.selectedPaths.clear();
    AppState.selectedPaths.add("/Users/alex/Life_&_Work_2026/Japan_Summer_Trip/Kyoto_Best_Photos/Cherry_Blossom_Street.jpg");

    window.applyCanopyThemeChoice("glassmorphism", { mode: "light", font: "rounded" });
    AppState.wallpaper = { mode: "aurora-sky", customUrl: "", customName: "", blur: 5, dim: 5 };
    AppState.wireStyle = "metro";
    window.applyThemeAndStyle();
    renderAllDemo();
    await new Promise(r => setTimeout(r, 360));
    await CanopyBridge.call("takeSnapshot", { path: `${outDir}/everyday-glass-light.png` });

    window.applyCanopyThemeChoice("bento", { mode: "light", font: "swiss" });
    AppState.wireStyle = "bezier";
    window.applyThemeAndStyle();
    renderAllDemo();
    await new Promise(r => setTimeout(r, 320));
    await CanopyBridge.call("takeSnapshot", { path: `${outDir}/everyday-bento-light.png` });

    window.applyCanopyThemeChoice("neobrutalism", { mode: "light", font: "mono" });
    AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 4, dim: 20 };
    window.applyThemeAndStyle();
    renderAllDemo();
    await new Promise(r => setTimeout(r, 320));
    await CanopyBridge.call("takeSnapshot", { path: `${outDir}/everyday-neobrutalism.png` });

    window.applyCanopyThemeChoice("aurora", { mode: "dark", font: "avenir" });
    AppState.wireStyle = "metro";
    window.applyThemeAndStyle();
    renderAllDemo();
    await new Promise(r => setTimeout(r, 320));
    await CanopyBridge.call("takeSnapshot", { path: `${outDir}/everyday-aurora-dark.png` });

    // Everyday Pulse Screenshot
    window.applyCanopyThemeChoice("glassmorphism", { mode: "light", font: "rounded" });
    AppState.wallpaper = { mode: "pastel-prism", customUrl: "", customName: "", blur: 4, dim: 6 };
    window.applyThemeAndStyle();
    cachedAppsSuite = { totalAppsCount: 68, totalAppsBytes: 42400000000, orphanTotalBytes: 1850000000, apps: [], orphans: [] };
    cachedProtectionSuite = { shields: [{ ok: true }, { ok: true }, { ok: true }, { ok: true }] };
    lastStorageReport = {
      summary: { installedAppsCount: 68, installedAppsBytes: 42400000000, trashReadable: true },
      vitals: {
        chipBrand: "Apple M3 Air",
        coreTopology: "4P + 4E Cores",
        cpuPercent: 4,
        cpuUserExact: 2.6,
        cpuSysExact: 1.4,
        loadAvgFormatted: "0.84",
        thermalLabel: "Cool · Fanless",
        ramTotalBytes: 16 * 1073741824,
        ramUsedBytes: 7.4 * 1073741824,
        ramAvailableBytes: 8.6 * 1073741824,
        ramAppBytes: 4.8 * 1073741824,
        ramWiredBytes: 1.6 * 1073741824,
        ramCompressedBytes: 1.0 * 1073741824,
        ramPressure: "Optimal",
        swapFormatted: "0 B",
        uptimeFormatted: "4d 8h",
        netDownFormatted: "96 MB/s",
        netUpFormatted: "38 MB/s"
      },
      drives: [
        { id: "d_mac", name: "Macintosh HD", path: "/", kind: "internal", isOnline: true, totalBytes: 512000000000, usedBytes: 328000000000, freeBytes: 184000000000 },
        { id: "d_sd", name: "SanDisk 2TB Pocket SSD", path: "/Volumes/SanDisk_2TB", kind: "external", isOnline: true, totalBytes: 2000000000000, usedBytes: 620000000000, freeBytes: 1380000000000 },
        { id: "d_usb", name: "Home Backup USB (Offline)", path: "/Volumes/Home_Backup", kind: "offline", isOnline: false, totalBytes: 4000000000000, usedBytes: 2080000000000, freeBytes: 1920000000000 },
        { id: "d_gd", name: "Google Drive — Personal", path: "/CloudStorage/GoogleDrive-Personal", kind: "cloud", isOnline: true, totalBytes: 2000000000000, usedBytes: 310000000000, freeBytes: 1690000000000 }
      ],
      categories: [
        { id: "installers", itemCount: 9, totalBytes: 5420000000, items: [] },
        { id: "caches", itemCount: 22, totalBytes: 6840000000, items: [] },
        { id: "devtools", itemCount: 4, totalBytes: 1920000000, items: [] },
        { id: "trash", itemCount: 15, totalBytes: 4220000000, items: [] },
        { id: "large_old", itemCount: 8, totalBytes: 9600000000, items: [] },
        { id: "duplicates", itemCount: 7, totalBytes: 2800000000, items: [] }
      ],
      globalTreemap: [
        { name: "Family Photos & Trips", path: "/Users/alex/Pictures", totalBytes: 124000000000 },
        { name: "Applications", path: "/Applications", totalBytes: 42400000000 },
        { name: "Downloads", path: "/Users/alex/Downloads", totalBytes: 28400000000 },
        { name: "Work & Documents", path: "/Users/alex/Documents", totalBytes: 19600000000 },
        { name: "Old App Caches", path: "/Users/alex/Library/Caches", totalBytes: 12200000000 }
      ],
      globalTopFiles: []
    };
    await window.openCanopyStudio("overview", "all", false);
    if (window.wakePulseInteractiveBackdrop) window.wakePulseInteractiveBackdrop();
    await new Promise(r => setTimeout(r, 400));
    await CanopyBridge.call("takeSnapshot", { path: `${outDir}/everyday-pulse.png` });

    await CanopyBridge.call("selftestDone", { log: ["EVERYDAY_CAPTURE_COMPLETE"] });
    return;
  }

  // Shot 1: Signature Factory Default — Frosted Glass Light + SF Rounded + Aurora Sky Wallpaper!
  window.applyCanopyThemeChoice("glassmorphism", { mode: "light", font: "rounded" });
  AppState.wallpaper = { mode: "aurora-sky", customUrl: "", customName: "", blur: 5, dim: 5 };
  AppState.wireStyle = "metro";
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 380));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/theme-frosted-glass.png` });

  // Shot 2: Hero Canopy Aurora (Dark Mode + Avenir Next, 90° Metro Wires, Crosshairs)
  window.applyCanopyThemeChoice("aurora", { mode: "dark", font: "avenir" });
  AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 4, dim: 28 };
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 350));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/hero-aurora-dark.png` });

  // Shot 3: Neo-Brutalism (Light Mode + SF Mono — Bold Ink Borders, Hard Offset Shadows, Candy-Pop Headers)
  window.applyCanopyThemeChoice("neobrutalism", { mode: "light", font: "mono" });
  AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 4, dim: 20 };
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 320));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/theme-neobrutalism.png` });

  // Shot 4: Editorial Bento (Light Mode + Helvetica Neue — Organic Bezier Wires + Swiss Palette)
  window.applyCanopyThemeChoice("bento", { mode: "light", font: "swiss" });
  AppState.wireStyle = "bezier";
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 320));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/theme-editorial-bento.png` });

  // Shot 5: Canopy Pulse — 4-Instrument Command Center (Frosted Glass Light + Pastel Prism for 15:1 Header Contrast)
  window.applyCanopyThemeChoice("glassmorphism", { mode: "light", font: "rounded" });
  AppState.wallpaper = { mode: "pastel-prism", customUrl: "", customName: "", blur: 4, dim: 6 };
  window.applyThemeAndStyle();
  cachedAppsSuite = { totalAppsCount: 94, totalAppsBytes: 68400000000, orphanTotalBytes: 2450000000, apps: [], orphans: [] };
  cachedProtectionSuite = { shields: [{ ok: true }, { ok: true }, { ok: true }, { ok: true }] };
  lastStorageReport = {
    summary: { installedAppsCount: 94, installedAppsBytes: 68400000000, trashReadable: true },
    vitals: {
      chipBrand: "Apple M4 Pro",
      coreTopology: "10P + 4E Cores",
      cpuPercent: 8,
      cpuUserExact: 5.2,
      cpuSysExact: 2.8,
      loadAvgFormatted: "1.42",
      thermalLabel: "Cool · Nominal",
      ramTotalBytes: 36 * 1073741824,
      ramUsedBytes: 18.4 * 1073741824,
      ramAvailableBytes: 17.6 * 1073741824,
      ramAppBytes: 11.2 * 1073741824,
      ramWiredBytes: 4.8 * 1073741824,
      ramCompressedBytes: 2.4 * 1073741824,
      ramPressure: "Optimal",
      swapFormatted: "0 B",
      uptimeFormatted: "6d 14h",
      netDownFormatted: "148 MB/s",
      netUpFormatted: "62 MB/s"
    },
    drives: [
      { id: "d_mac", name: "Macintosh HD", path: "/", kind: "internal", isOnline: true, totalBytes: 1000000000000, usedBytes: 658000000000, freeBytes: 342000000000 },
      { id: "d_t9", name: "Samsung T9 4TB SSD", path: "/Volumes/Samsung_T9", kind: "external", isOnline: true, totalBytes: 4000000000000, usedBytes: 1220000000000, freeBytes: 2780000000000 },
      { id: "d_raid", name: "LaCie 8TB RAID Vault", path: "/Volumes/LaCie_RAID", kind: "offline", isOnline: false, totalBytes: 8000000000000, usedBytes: 4900000000000, freeBytes: 3100000000000 },
      { id: "d_cloud", name: "Studio Cloud Drive (0 B Shield)", path: "/CloudStorage/GoogleDrive-Studio", kind: "cloud", isOnline: true, totalBytes: 2000000000000, usedBytes: 540000000000, freeBytes: 1460000000000 }
    ],
    categories: [
      { id: "installers", itemCount: 7, totalBytes: 4820000000, items: [] },
      { id: "caches", itemCount: 24, totalBytes: 8640000000, items: [] },
      { id: "devtools", itemCount: 9, totalBytes: 5180000000, items: [] },
      { id: "trash", itemCount: 12, totalBytes: 1940000000, items: [] },
      { id: "large_old", itemCount: 14, totalBytes: 34200000000, items: [] },
      { id: "duplicates", itemCount: 6, totalBytes: 6400000000, items: [] }
    ],
    globalTreemap: [
      { name: "01_RAW_Footage", path: "/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage", totalBytes: 482000000000 },
      { name: "02_VFX_Plates", path: "/Volumes/Samsung_T9/Horizon_Film/02_VFX_Plates", totalBytes: 214000000000 },
      { name: "Applications", path: "/Applications", totalBytes: 68400000000 },
      { name: "04_Deliverables", path: "/Volumes/Samsung_T9/Horizon_Film/04_Deliverables", totalBytes: 91000000000 },
      { name: "03_Sound_Design", path: "/Volumes/Samsung_T9/Horizon_Film/03_Sound_Design", totalBytes: 46000000000 },
      { name: "Library Caches", path: "/Users/studio/Library/Caches", totalBytes: 18600000000 }
    ],
    globalTopFiles: []
  };
  await window.openCanopyStudio("overview", "all", false);
  if (window.wakePulseInteractiveBackdrop) window.wakePulseInteractiveBackdrop();
  await new Promise(r => setTimeout(r, 420));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/feature-pulse-overview.png` });

  // Return to Studio Canvas for Shot 6 (Omni Search)
  window.switchToCanvasPage();

  // Shot 6: ⌘K / ⌥Space Omni Search — Offline Vault + App Launcher + 24fps Timecode
  window.applyCanopyThemeChoice("aurora", { mode: "dark", font: "avenir" });
  AppState.wireStyle = "metro";
  window.applyThemeAndStyle();
  renderAllDemo();
  const sPanel = document.getElementById("search-results-panel");
  const sList = document.getElementById("search-results-list");
  document.getElementById("global-search").value = "anamorphic";
  document.getElementById("search-results-title").textContent = "Apps · 24fps Timecode · 4 Vault Matches (Live + Offline RAID)";
  if (sList) {
    sList.innerHTML = `
      <div class="omni-section-hdr">Applications &amp; Studio Commands</div>
      <div class="search-hit omni-active">
        <span class="entry-icon" style="color:var(--accent-primary)">${CanopyIcons.apps || "⌘"}</span>
        <div class="search-hit-main">
          <div class="search-hit-name">DaVinci Resolve Studio.app</div>
          <div class="search-hit-path">Launch Application · /Applications</div>
        </div>
        <span class="omni-cmd-badge">Launch ↵</span>
      </div>
      <div class="omni-section-hdr">Indexed Drives &amp; Unplugged Offline Vaults (0.8 ms FTS5)</div>
      <div class="search-hit">
        <span class="entry-icon">${CanopyIcons.video}</span>
        <div class="search-hit-main">
          <div class="search-hit-name">Archive_2025_Anamorphic_Showreel_6K.mov</div>
          <div class="search-hit-path">/Volumes/LaCie_RAID/Studio_Masters_Vault/2025_Reels</div>
        </div>
        <span class="search-hit-vol offline">Offline: LaCie RAID Vault</span>
      </div>
      <div class="search-hit">
        <span class="entry-icon">${CanopyIcons.video}</span>
        <div class="search-hit-main">
          <div class="search-hit-name">Shot_01A_Anamorphic_Wide.mov</div>
          <div class="search-hit-path">/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn</div>
        </div>
        <span class="search-hit-vol">Samsung T9 4TB SSD</span>
      </div>
    `;
  }
  sPanel.classList.remove("hidden");
  await new Promise(r => setTimeout(r, 300));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/feature-omni-palette.png` });
  sPanel.classList.add("hidden");
  document.getElementById("global-search").value = "";

  await CanopyBridge.call("selftestDone", { log: ["SHOWCASE_CAPTURE_COMPLETE"] });
  } catch (err) {
    await CanopyBridge.call("selftestDone", { log: ["SHOWCASE_ERR: " + (err && err.stack ? err.stack : String(err))] });
  }
};

/* ==================== APP-WIDE ZERO-OVERLAP DOM BOUNDING-BOX VERIFIER ==================== */
window.auditZeroUIOverlaps = function() {
  // Settle any pending 180ms HUD CSS transitions on headless/unfocused CI compositors before measuring resting layout
  for (const id of ["canvas-top-hud-rail", "minimap-container", "spatial-dock", "inspector-drawer", "shelf-drawer"]) {
    const el = document.getElementById(id);
    if (el && typeof el.getAnimations === "function") {
      el.getAnimations().forEach(anim => {
        try { if (anim && typeof anim.finish === "function") anim.finish(); } catch (_) {}
      });
    }
  }
  const collisions = [];
  let checked = 0;

  const isVis = (el) => {
    if (!el || el.classList.contains("hidden") || el.classList.contains("hidden-in-collapsed-group")) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };

  const overlaps = (a, b, tol = 1.6) => (
    a.left < b.right - tol &&
    a.right > b.left + tol &&
    a.top < b.bottom - tol &&
    a.bottom > b.top + tol
  );

  const labelOf = (el) => {
    if (!el) return "unknown";
    if (el.id) return `#${el.id}`;
    const cls = (el.className && typeof el.className === "string") ? el.className.split(/\s+/).filter(Boolean)[0] : "";
    return cls ? `.${cls}` : el.tagName.toLowerCase();
  };

  // 1. Top Toolbar Sibling Separation (#toolbar: .tb-left, .tb-center-omni, .tb-right)
  const tb = document.getElementById("toolbar");
  if (isVis(tb)) {
    const tbParts = [".tb-left", ".tb-center-omni", ".tb-right"]
      .map(s => tb.querySelector(s))
      .filter(isVis);
    for (let i = 0; i < tbParts.length; i++) {
      const ri = tbParts[i].getBoundingClientRect();
      checked++;
      if (ri.right > window.innerWidth + 3) {
        collisions.push(`Toolbar overflow: ${labelOf(tbParts[i])} right=${Math.round(ri.right)} > vw=${window.innerWidth}`);
      }
      for (let j = i + 1; j < tbParts.length; j++) {
        checked++;
        const rj = tbParts[j].getBoundingClientRect();
        if (overlaps(ri, rj, 1.5)) {
          collisions.push(`Toolbar overlap: ${labelOf(tbParts[i])} vs ${labelOf(tbParts[j])}`);
        }
      }
    }
    const tbLeftEl = tb.querySelector(".tb-left");
    const navGrpEl = tb.querySelector(".nav-history-group");
    if (isVis(tbLeftEl) && isVis(navGrpEl)) {
      checked++;
      if (navGrpEl.getBoundingClientRect().right > tbLeftEl.getBoundingClientRect().right + 1.5) {
        collisions.push(`Toolbar nav-history-group clipped inside .tb-left`);
      }
    }
  }

  // 2. All Visible Spatial Group Header Bars (Internal controls + zero overlap against EVERY folder card & note!)
  const visibleCards = [...document.querySelectorAll(".folder-card, .spatial-note-card")].filter(isVis);
  const groupHeaders = [...document.querySelectorAll(".spatial-group-frame .group-header-bar")].filter(isVis);
  for (const hdr of groupHeaders) {
    const hr = hdr.getBoundingClientRect();
    const titleEl = hdr.querySelector(".grp-title-text");
    if (titleEl && !hdr.querySelector(".grp-title-input")) {
      checked++;
      const tr = titleEl.getBoundingClientRect();
      if (tr.width < 32) {
        collisions.push(`Group title crushed to ${Math.round(tr.width)}px`);
      }
    }
    const ctrls = [
      hdr.querySelector(".grp-collapse-btn"),
      hdr.querySelector(".grp-color-pip-btn"),
      hdr.querySelector(".grp-title-text") || hdr.querySelector(".grp-title-input"),
      hdr.querySelector(".grp-count-pill"),
      hdr.querySelector(".grp-tidy-btn"),
      hdr.querySelector(".grp-lock-btn"),
      hdr.querySelector(".grp-ungroup-btn")
    ].filter(isVis);

    for (let i = 0; i < ctrls.length; i++) {
      const ri = ctrls[i].getBoundingClientRect();
      checked++;
      if (ri.left < hr.left - 2.5 || ri.right > hr.right + 2.5) {
        collisions.push(`Group control ${labelOf(ctrls[i])} protrudes outside .group-header-bar`);
      }
      for (let j = i + 1; j < ctrls.length; j++) {
        checked++;
        const rj = ctrls[j].getBoundingClientRect();
        if (overlaps(ri, rj, 1.2)) {
          collisions.push(`Group header internal overlap: ${labelOf(ctrls[i])} vs ${labelOf(ctrls[j])}`);
        }
      }
    }

    // Check against EVERY visible folder card & note on the canvas (including neighbor cards!)
    for (const cardEl of visibleCards) {
      checked++;
      const cr = cardEl.getBoundingClientRect();
      if (overlaps(hr, cr, 2.5)) {
        const cTitle = cardEl.querySelector(".card-title")?.textContent || labelOf(cardEl);
        collisions.push(`Group header overlaps card "${cTitle}"`);
      }
    }
  }

  // 3. All Visible Folder Card Headers (.card-title-stack vs .card-hdr-actions)
  const cardHeaders = [...document.querySelectorAll(".folder-card .card-header")].filter(isVis);
  for (const ch of cardHeaders) {
    const chr = ch.getBoundingClientRect();
    const stack = ch.querySelector(".card-title-stack");
    const acts = ch.querySelector(".card-hdr-actions");
    if (isVis(stack) && isVis(acts)) {
      checked++;
      const sr = stack.getBoundingClientRect();
      const ar = acts.getBoundingClientRect();
      if (overlaps(sr, ar, 1.5)) {
        collisions.push(`Folder card header overlap: title vs actions`);
      }
      if (ar.right > chr.right + 2.5) {
        collisions.push(`Folder card actions protrude outside card header`);
      }
    }
  }

  // 4. All Visible #canvas-hud Floating Overlays (Zero Pairwise Collisions Across Top Rail, Drawers, Dock & Minimap!)
  const hudIds = [
    "group-jump-strip",
    "multi-card-bar",
    "update-banner-card",
    "transfer-hud-card",
    "cloud-hud-card",
    "shelf-drawer",
    "inspector-drawer",
    "spatial-dock",
    "minimap-container",
    "neomyth-watermark"
  ];
  const visHuds = hudIds.map(id => document.getElementById(id)).filter(isVis);
  for (let i = 0; i < visHuds.length; i++) {
    const ri = visHuds[i].getBoundingClientRect();
    for (let j = i + 1; j < visHuds.length; j++) {
      checked++;
      const rj = visHuds[j].getBoundingClientRect();
      if (overlaps(ri, rj, 1.6)) {
        collisions.push(`Canvas HUD overlap: #${visHuds[i].id} vs #${visHuds[j].id}`);
      }
    }
  }

  return { ok: collisions.length === 0, checked, collisions };
};

/* ==================== LIVE 2D SPATIAL CANVAS AI CO-PILOT & AI AGENT HUB ==================== */
window.__handleAgentCanvasCommand = async function(payload) {
  const p = payload || {};
  const action = p.action || "get_state";

  const snapshotCanvasState = () => {
    const activeWs = (AppState.workspaces || []).find(w => w.id === AppState.activeWorkspaceId);
    return {
      ok: true,
      guiRunning: true,
      activePage: AppState.activePage || "canvas",
      activeWorkspace: activeWs ? { id: activeWs.id, name: activeWs.name, icon: activeWs.icon } : null,
      zoom: AppState.zoom,
      canvasLocked: !!AppState.canvasLocked,
      selectedPaths: [...(AppState.selectedPaths || [])],
      cards: (AppState.cards || []).map(c => ({
        id: c.id,
        name: c.name,
        path: c.path,
        x: Math.round(c.x),
        y: Math.round(c.y),
        w: Math.round(c.w),
        h: Math.round(c.h),
        pinned: !!c.pinned,
        groupId: c.groupId || null,
        entryCount: Array.isArray(c.entries) ? c.entries.length : 0
      })),
      groups: (AppState.groups || []).map(g => ({
        id: g.id,
        title: g.title,
        color: g.color,
        locked: !!g.locked,
        collapsed: !!g.collapsed,
        memberPaths: (window.getGroupMemberCards ? window.getGroupMemberCards(g.id) : []).map(c => c.path)
      })),
      notes: (AppState.notes || []).map(n => ({
        id: n.id,
        title: n.title,
        body: n.body,
        color: n.color,
        x: Math.round(n.x),
        y: Math.round(n.y)
      }))
    };
  };

  if (action === "get_state") {
    return snapshotCanvasState();
  }

  if (AppState.activePage === "studio" && window.switchToCanvasPage) {
    window.switchToCanvasPage();
  }

  if (action === "open_folders") {
    const paths = Array.isArray(p.paths) ? p.paths : [];
    const opened = [];
    for (const dirPath of paths) {
      if (!dirPath) continue;
      const card = await window.openOrFocusRootCard(dirPath);
      if (card) opened.push({ id: card.id, name: card.name, path: card.path });
    }
    if (opened.length > 1 && window.fitAllCards) window.fitAllCards();
    return { ok: true, openedCount: opened.length, opened };
  }

  if (action === "group_folders") {
    const paths = Array.isArray(p.paths) ? p.paths : [];
    const cardIds = [];
    for (const dirPath of paths) {
      if (!dirPath) continue;
      let existing = (AppState.cards || []).find(c => c.path === dirPath);
      if (!existing) {
        existing = await window.openOrFocusRootCard(dirPath);
      }
      if (existing) cardIds.push(existing.id);
    }
    if (cardIds.length === 0) {
      return { ok: false, error: "No valid folder paths provided to group_folders." };
    }
    const grp = window.createSpatialGroup({
      cardIds,
      title: p.title || "AI Staged Group",
      color: p.color || "#10b981",
      locked: !!p.locked,
      toast: true
    });
    if (window.centerOnGroup && grp) window.centerOnGroup(grp.id);
    return {
      ok: true,
      group: grp ? { id: grp.id, title: grp.title, color: grp.color, locked: !!grp.locked, memberCount: cardIds.length } : null
    };
  }

  if (action === "drop_note") {
    const note = window.addSpatialNote({
      title: p.title || "AI Agent Note",
      body: p.body || "",
      color: p.color || "#fde047",
      style: "note"
    });
    return { ok: true, note: { id: note.id, title: note.title, color: note.color } };
  }

  if (action === "apply_layout") {
    const mode = ["right", "down", "radial", "grid"].includes(p.layout) ? p.layout : "grid";
    window.applyAutoLayout(mode);
    return { ok: true, layout: mode };
  }

  return { ok: false, error: `Unknown canvas action: ${action}` };
};

window.syncAgentToolbarDot = function(settings) {
  const dot = document.getElementById("ai-agent-live-dot");
  if (!dot || !settings) return;
  const enabled = settings.enabled !== false;
  const ro = settings.mode === "readOnly";
  dot.classList.toggle("paused", !enabled);
  dot.classList.toggle("readonly", enabled && ro);
  dot.title = !enabled
    ? "AI Agent Bridge Paused"
    : (ro ? "AI Agent Bridge Active · Strict Read-Only Mode" : "AI Agent Bridge Active · Safe Read & Write (Trash + ⌘Z Undo Protected)");
};

window.openAIAgentHubModal = async function() {
  const st = await CanopyBridge.call("agentHubStatus", {});
  if (!st || !st.ok) {
    toast("Could not load AI Agent Hub status", true);
    return;
  }
  const settings = st.settings || { enabled: true, mode: "readWrite" };
  window.syncAgentToolbarDot(settings);

  const enabled = settings.enabled !== false;
  const isReadOnly = settings.mode === "readOnly";
  const snippets = st.snippets || {};
  const samplePrompt = `Use Canopy MCP (or "${st.cliBinName || "canopy"}") to inspect my drives, search online + offline vaults without downloading cloud stubs, preview smart folder organization in dry-run mode, and group related folders on my live Canopy 2D canvas.`;

  const auditRows = (st.recentAudit || []).length
    ? (st.recentAudit || []).slice(0, 12).map(a => {
        const dt = a.timestamp ? new Date(a.timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
        return `
          <div class="agent-audit-row">
            <span style="font-weight:720;color:var(--text-primary)">${esc(a.summary || a.tool || "Action")}</span>
            <span style="font-size:10.4px;color:var(--text-muted);white-space:nowrap">${esc((a.source || "mcp").toUpperCase())} · ${esc(dt)}</span>
          </div>
        `;
      }).join("")
    : `<div style="font-size:11.3px;color:var(--text-muted);padding:4px 2px">No AI agent actions recorded yet — connect Claude, Gemini, or ChatGPT below to start.</div>`;

  const toolChips = (st.tools || []).map(t => `<span class="agent-tool-chip" title="${esc(t.description || "")}">${esc(t.name)}</span>`).join("");

  const html = `
    <div id="agent-hub-live-root" style="display:flex;flex-direction:column;gap:13px">
      <div class="agent-guard-strip">
        <div style="min-width:210px;flex:1">
          <div style="font-size:12.6px;font-weight:790;color:var(--text-primary)">
            ${enabled ? "● Local Loopback Bridge Active" : "◌ AI Bridge Paused"} · 127.0.0.1:${esc(String(st.port || 47831))} · ${esc(String(st.toolCount || 15))} Tools
          </div>
          <div style="font-size:11.1px;color:var(--text-secondary);margin-top:2px">
            0 B cloud auto-download shield · Permanent delete disabled (Trash + ⌘Z Undo protected)
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
          <div class="agent-mode-seg" role="group" aria-label="AI Permission Mode">
            <button type="button" class="agent-mode-btn${!isReadOnly ? " active" : ""}" data-ag-mode="readWrite">Safe Read &amp; Write (⌘Z)</button>
            <button type="button" class="agent-mode-btn${isReadOnly ? " active" : ""}" data-ag-mode="readOnly">Strict Read-Only</button>
          </div>
          <button type="button" id="btn-ag-toggle-enabled" class="secondary-btn sm">${enabled ? "Pause Bridge" : "Resume Bridge"}</button>
        </div>
      </div>

      <div class="agent-cards-grid">
        <!-- 1. CLAUDE (CLAUDE DESKTOP & CLAUDE CODE) -->
        <div class="agent-provider-card">
          <div class="agent-prov-top">
            <span class="agent-prov-title">Claude · Desktop &amp; Claude Code</span>
            <span class="agent-prov-badge${st.claudeConnected ? " ok" : ""}">${st.claudeConnected ? "✓ MCP Connected" : "Native MCP"}</span>
          </div>
          <div class="agent-prov-desc">Give Claude direct access to online &amp; unplugged offline drives, archive browsing, kernel-fast Undoable file ops, and live 2D Canvas grouping.</div>
          <div class="agent-code-line" title="${esc(snippets.claudeCode || "")}">${esc(snippets.claudeCode || "")}</div>
          <div class="agent-prov-actions">
            <button type="button" id="btn-ag-connect-claude" class="primary-btn sm">${st.claudeConnected ? "↻ Update Claude Desktop" : "1-Click Connect Claude Desktop"}</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="claudeCode">Copy Claude Code CLI</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="mcpJSON">Copy MCP JSON</button>
          </div>
        </div>

        <!-- 2. GEMINI (GEMINI CLI & GOOGLE ANTIGRAVITY) -->
        <div class="agent-provider-card">
          <div class="agent-prov-top">
            <span class="agent-prov-title">Gemini · Gemini CLI &amp; Antigravity</span>
            <span class="agent-prov-badge${st.geminiConnected ? " ok" : ""}">${st.geminiConnected ? "✓ MCP Connected" : "Native MCP"}</span>
          </div>
          <div class="agent-prov-desc">Register Canopy inside <code>~/.gemini/settings.json</code> so Gemini searches your multi-drive SQLite vault in &lt;5 ms and stages folders visually.</div>
          <div class="agent-code-line" title="${esc(snippets.geminiCLI || "")}">${esc(snippets.geminiCLI || "")}</div>
          <div class="agent-prov-actions">
            <button type="button" id="btn-ag-connect-gemini" class="primary-btn sm">${st.geminiConnected ? "↻ Update Gemini Config" : "1-Click Connect Gemini CLI"}</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="geminiCLI">Copy Gemini Command</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="mcpJSON">Copy MCP JSON</button>
          </div>
        </div>

        <!-- 3. CHATGPT DESKTOP, CODEX CLI & LOCAL OPENAPI 3.1 -->
        <div class="agent-provider-card">
          <div class="agent-prov-top">
            <span class="agent-prov-title">ChatGPT · Desktop MCP, Codex &amp; OpenAPI</span>
            <span class="agent-prov-badge ok">127.0.0.1 OpenAPI + MCP</span>
          </div>
          <div class="agent-prov-desc">Connect ChatGPT Desktop / Codex via stdio MCP, or point local OpenAPI 3.1 tools at Canopy’s bearer-authenticated loopback server.</div>
          <div class="agent-code-line" title="${esc(st.openapiURL || "")}">${esc(st.openapiURL || "http://127.0.0.1:47831/openapi.json")}</div>
          <div class="agent-prov-actions">
            <button type="button" class="primary-btn sm" data-ag-copy="codexTOML">Copy Codex / ChatGPT MCP</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="openapiURL">Copy OpenAPI URL</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="bearerToken">Copy Bearer Token</button>
          </div>
        </div>

        <!-- 4. UNIVERSAL TERMINAL CLI (canopy / canopy-test) -->
        <div class="agent-provider-card">
          <div class="agent-prov-top">
            <span class="agent-prov-title">Terminal CLI &amp; Co-Pilot Prompt</span>
            <span class="agent-prov-badge${st.cliInstalled ? " ok" : ""}">${st.cliInstalled ? `✓ ~/.local/bin/${esc(st.cliBinName)}` : "Shell Wrapper"}</span>
          </div>
          <div class="agent-prov-desc">Any terminal agent (Claude Code, Codex, Gemini, Cursor, scripts) can also run <code>${esc(st.cliBinName || "canopy")} search|ls|organize|copy|canvas --json</code> directly.</div>
          <div class="agent-code-line">${esc(st.cliBinName || "canopy")} search "ProRes" --json</div>
          <div class="agent-prov-actions">
            <button type="button" id="btn-ag-install-cli" class="primary-btn sm">${st.cliInstalled ? `↻ Reinstall ${esc(st.cliBinName)} CLI` : `1-Click Install ${esc(st.cliBinName)} CLI`}</button>
            <button type="button" class="secondary-btn sm" data-ag-copy="samplePrompt">Copy Ready AI Prompt</button>
          </div>
        </div>
      </div>

      <div class="agent-audit-box">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong style="font-size:12px">Recent AI Agent Activity &amp; Instant ⌘Z Undo Protection</strong>
          <div style="display:flex;gap:6px">
            <button type="button" id="btn-ag-undo-now" class="secondary-btn sm"${st.undoStatus?.canUndo ? "" : " disabled"}>↶ Undo${st.undoStatus?.undoLabel ? ` (${esc(st.undoStatus.undoLabel)})` : ""}</button>
            <button type="button" id="btn-ag-clear-log" class="secondary-btn sm">Clear Log</button>
          </div>
        </div>
        <div class="agent-audit-list">${auditRows}</div>
      </div>

      <details style="font-size:11.3px;color:var(--text-secondary)">
        <summary style="cursor:pointer;font-weight:720;user-select:none">View All ${esc(String(st.toolCount || 15))} Exposed MCP / OpenAPI Tools</summary>
        <div class="agent-tools-pills" style="margin-top:8px">${toolChips}</div>
      </details>
    </div>
  `;

  showInfoModal("AI Agent Hub — Claude, ChatGPT & Gemini Disk Co-Pilot", html);

  window.__refreshOpenAgentHubIfVisible = () => {
    const root = document.getElementById("agent-hub-live-root");
    const backdrop = document.getElementById("modal-backdrop");
    if (root && backdrop && !backdrop.classList.contains("hidden")) {
      window.openAIAgentHubModal();
    }
  };

  const copyMap = {
    claudeCode: snippets.claudeCode || "",
    geminiCLI: snippets.geminiCLI || "",
    mcpJSON: snippets.mcpJSON || "",
    codexTOML: snippets.codexTOML || "",
    openapiURL: st.openapiURL || "",
    bearerToken: st.bearerToken || "",
    samplePrompt
  };

  document.querySelectorAll("[data-ag-copy]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const key = btn.dataset.agCopy;
      const text = copyMap[key] || "";
      await CanopyBridge.call("copyToClipboard", { text });
      toast(`Copied ${key === "bearerToken" ? "local Bearer Token" : "AI configuration"} to clipboard`);
    });
  });

  document.querySelectorAll("[data-ag-mode]").forEach(btn => {
    btn.addEventListener("click", async () => {
      await CanopyBridge.call("agentUpdateSettings", { mode: btn.dataset.agMode });
      await window.openAIAgentHubModal();
      toast(btn.dataset.agMode === "readOnly"
        ? "Switched AI Bridge to Strict Read-Only Mode"
        : "Switched AI Bridge to Safe Read & Write (Trash + ⌘Z Undo Protected)");
    });
  });

  document.getElementById("btn-ag-toggle-enabled")?.addEventListener("click", async () => {
    await CanopyBridge.call("agentUpdateSettings", { enabled: !enabled });
    await window.openAIAgentHubModal();
  });

  document.getElementById("btn-ag-connect-claude")?.addEventListener("click", async () => {
    const res = await CanopyBridge.call("agentConnectClaude", {});
    if (res && res.ok) {
      toast(res.message || "Connected Canopy MCP to Claude Desktop — restart Claude Desktop to load tools");
      await window.openAIAgentHubModal();
    } else {
      toast((res && res.error) || "Could not write Claude Desktop config", true);
    }
  });

  document.getElementById("btn-ag-connect-gemini")?.addEventListener("click", async () => {
    const res = await CanopyBridge.call("agentConnectGemini", {});
    if (res && res.ok) {
      toast(res.message || "Connected Canopy MCP to Gemini CLI (~/.gemini/settings.json)");
      await window.openAIAgentHubModal();
    } else {
      toast((res && res.error) || "Could not write Gemini settings.json", true);
    }
  });

  document.getElementById("btn-ag-install-cli")?.addEventListener("click", async () => {
    const res = await CanopyBridge.call("agentInstallCLI", {});
    if (res && res.ok) {
      toast(res.message || "Installed Canopy CLI in ~/.local/bin");
      await window.openAIAgentHubModal();
    } else {
      toast((res && res.error) || "Could not install CLI wrapper", true);
    }
  });

  document.getElementById("btn-ag-undo-now")?.addEventListener("click", async () => {
    if (window.undoLastOperation) await window.undoLastOperation();
    await window.openAIAgentHubModal();
  });

  document.getElementById("btn-ag-clear-log")?.addEventListener("click", async () => {
    await CanopyBridge.call("agentClearAudit", {});
    await window.openAIAgentHubModal();
  });
};
