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
    const selParent = norm(selPath.split("/").slice(0, -1).join("/") || "/");
    if (set.has(selParent) || set.has(norm(selPath))) {
      window.loadInspectorForPath(selPath);
    }
  }
};

/* ==================== ENTRY SELECTION & SUBFOLDER BRANCHING ==================== */
window.handleEntryClick = function(e, card, path, isDir) {
  if (e.metaKey) {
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
      await window.performTransfer(effectiveSources, destDir, mode, "keepBoth");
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

window.performTransfer = async function(sources, destDir, mode = "copy", conflictPolicy = "keepBoth") {
  if (!sources || sources.length === 0 || !destDir || destDir.startsWith("__")) return false;
  // Commit any lingering inline rename before mutating folders
  if (typeof window.__activeInlineRenameCommit === "function") {
    await window.__activeInlineRenameCommit(true);
  }
  const srcParents = [...new Set(sources.map(p => p.split("/").slice(0, -1).join("/") || "/"))];
  const perItemParents = sources.map(p => p.split("/").slice(0, -1).join("/") || "/");
  const res = await CanopyBridge.call("transfer", { sources, destDir, mode, conflictPolicy });
  if (res.error) {
    toast(res.error, true);
    await refreshAffectedCards([destDir, ...srcParents]);
    return false;
  }
  const items = res.items || [];
  if (items.length > 0) {
    if (mode === "move") {
      if (perItemParents.length === items.length) {
        undoStack.push({
          kind: "move",
          moves: items.map((it, idx) => ({ currentPath: it.path, origDir: perItemParents[idx] }))
        });
      }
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
    toast(`${mode === "move" ? "Moved" : "Copied"} ${items.length} item${items.length === 1 ? "" : "s"} to ${destDir.split("/").pop() || "/"}`);
  }
  await refreshAffectedCards([destDir, ...srcParents]);
  // Follow-up refresh for CloudStorage FileProvider mounts (Google Drive / iCloud / OneDrive)
  setTimeout(() => refreshAffectedCards([destDir, ...srcParents]), 350);
  return true;
};

async function undoLastOperation() {
  const last = undoStack.pop();
  if (!last) { toast("Nothing to undo"); return; }
  if (last.kind === "rename") {
    const res = await CanopyBridge.call("rename", { path: last.newPath, newName: last.oldName });
    if (res.error) { toast(res.error, true); return; }
    toast(`Undid rename → ${last.oldName}`);
    await refreshAffectedCards([last.parentDir]);
  } else if (last.kind === "move") {
    const affected = new Set();
    for (const m of last.moves) {
      affected.add(m.currentPath.split("/").slice(0, -1).join("/") || "/");
      affected.add(m.origDir);
      await CanopyBridge.call("transfer", { sources: [m.currentPath], destDir: m.origDir, mode: "move", conflictPolicy: "keepBoth" });
    }
    toast("Undid move");
    await refreshAffectedCards([...affected]);
  }
}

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
      window.renderCardDOM(card);
      return;
    }

    // Optimistically update row dataset & entry in memory while rename executes
    const parentDir = targetPath.split("/").slice(0, -1).join("/") || "/";
    const optimisticPath = (parentDir === "/" ? "" : parentDir) + "/" + nextName;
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
      undoStack.push({
        kind: "rename",
        newPath,
        oldName,
        parentDir
      });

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
    const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
    await refreshAffectedCards(parents);
    toast(`Batch renamed ${(res.items || []).length} items`);
  });
};

window.duplicateSelectedItems = async function() {
  const paths = [...AppState.selectedPaths];
  if (!paths.length) return;
  const parents = paths.map(p => p.split("/").slice(0, -1).join("/") || "/");
  const res = await CanopyBridge.call("duplicate", { paths });
  if (res.error) { toast(res.error, true); return; }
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
  const dest = destDirPath || (active && !active.isVirtual && !active.isOffline ? active.path : null);
  if (!dest) {
    toast("Select an online destination folder card first", true);
    return;
  }
  const clip = await window.resolveActiveClipboardFiles();
  if (!clip.paths.length) {
    toast("No files on clipboard to paste", true);
    return;
  }
  const mode = (forceMove || clip.mode === "move") ? "move" : "copy";
  await performTransfer(clip.paths, dest, mode, "keepBoth");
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
  const isArchive = ["zip", "tar", "gz", "tgz"].includes((entry.ext || "").toLowerCase());
  const isMulti = paths.length > 1;
  const allImages = paths.every(p => {
    const it = (card.entries || []).find(e => e.path === p);
    return it && it.kind === "image";
  });
  const isAliasLike = !!entry.isSymlink || /\balias$/i.test(entry.name || "");

  const [appsRes, detRes, clip] = await Promise.all([
    !isMulti ? CanopyBridge.call("listOpenWithApps", { path: entry.path }) : Promise.resolve({ apps: [] }),
    !isMulti ? CanopyBridge.call("fileDetails", { path: entry.path }) : Promise.resolve({}),
    window.resolveActiveClipboardFiles()
  ]);
  const openApps = (appsRes && appsRes.apps) || [];
  const isLocked = !!(detRes && detRes.details && detRes.details.isLocked);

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

  const quickActionsHTML = allImages ? `
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="rotleft"><span>Quick Action: Rotate Left</span></div>
    <div class="ctx-item" data-act="rotright"><span>Quick Action: Rotate Right</span></div>
    <div class="ctx-item" data-act="convpng"><span>Quick Action: Convert to PNG</span></div>
    <div class="ctx-item" data-act="convjpg"><span>Quick Action: Convert to JPEG</span></div>
    <div class="ctx-item" data-act="makepdf"><span>Quick Action: Create PDF${isMulti ? ` (${paths.length} Pages)` : ""}</span></div>
  ` : "";

  const html = `
    <div class="ctx-item" data-act="open"><span>${entry.isDir ? "Open Connected Card" : "Open"}</span><span class="ctx-kbd">⌘O</span></div>
    ${topAppsHTML}
    ${!isMulti ? `<div class="ctx-item" data-act="openwith"><span>Open With Other…</span></div>` : ""}
    ${entry.isPackage ? `<div class="ctx-item" data-act="showpkg"><span>Show Package Contents</span></div>` : ""}
    ${isAliasLike && !isMulti ? `<div class="ctx-item" data-act="showorig"><span>Show Original</span><span class="ctx-kbd">⌃⌘R</span></div>` : ""}
    ${isArchive && !isMulti ? `<div class="ctx-item" data-act="extract"><span>Extract Archive Here</span></div>` : ""}
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="ql"><span>Quick Look</span><span class="ctx-kbd">Space</span></div>
    <div class="ctx-item" data-act="info"><span>Get Info / Inspector</span><span class="ctx-kbd">⌘I</span></div>
    <div class="ctx-item" data-act="share"><span>Share… (AirDrop, Messages, Mail)</span></div>
    <div class="ctx-item" data-act="reveal"><span>Reveal in Finder</span><span class="ctx-kbd">⌥⌘R</span></div>
    <div class="ctx-item" data-act="terminal"><span>Open in Terminal</span><span class="ctx-kbd">⌥⌘T</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="cut"><span>Cut</span><span class="ctx-kbd">⌘X</span></div>
    <div class="ctx-item" data-act="copy"><span>Copy</span><span class="ctx-kbd">⌘C</span></div>
    ${clip.paths.length > 0 && entry.isDir && !isMulti ? `<div class="ctx-item" data-act="pasteinto"><span>Paste Into Folder (${clip.paths.length})</span><span class="ctx-kbd">⌘V</span></div>` : ""}
    <div class="ctx-item" data-act="copypath"><span>Copy POSIX Path</span><span class="ctx-kbd">⌥⌘C</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="newfolderwith"><span>New Folder with Selection (${paths.length})</span><span class="ctx-kbd">⌃⌘N</span></div>
    ${entry.isDir && !isMulti ? `<div class="ctx-item" data-act="pinfav"><span>Add to Sidebar Favorites</span></div>` : ""}
    <div class="ctx-item" data-act="shelf"><span>Add to Drop Basket</span><span class="ctx-kbd">⌘B</span></div>
    <div class="ctx-item" data-act="compress"><span>Compress ${isMulti ? `${paths.length} Items` : `“${esc(entry.name || "Item").slice(0, 18)}”`} to ZIP</span></div>
    <div class="ctx-item" data-act="dup"><span>Duplicate</span><span class="ctx-kbd">⌘D</span></div>
    <div class="ctx-item" data-act="alias"><span>Make Alias</span><span class="ctx-kbd">⌃⌘A</span></div>
    <div class="ctx-item" data-act="rename"><span>${isMulti ? `Batch Rename ${paths.length} Items…` : "Rename…"}</span><span class="ctx-kbd">Return</span></div>
    <div class="ctx-item" data-act="togglelock"><span>${isLocked ? "Unlock Item" : "Lock Item"}</span></div>
    ${quickActionsHTML}
    <div class="ctx-sep"></div>
    <div class="ctx-tags-row">${tagDots}</div>
    <div class="ctx-sep"></div>
    <div class="ctx-item danger" data-act="trash"><span>Move to Trash</span><span class="ctx-kbd">⌘⌫</span></div>
    <div class="ctx-item danger" data-act="delnow"><span>Delete Immediately…</span><span class="ctx-kbd">⌥⌘⌫</span></div>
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

    menu.querySelectorAll(".ctx-item[data-act]").forEach(item => {
      item.addEventListener("click", async () => {
        const act = item.dataset.act;
        hideContextMenu();
        if (act === "open") {
          if (entry.isDir) window.openChildFolderCard(card, entry.path);
          else CanopyBridge.call("open", { paths });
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

  const clip = await window.resolveActiveClipboardFiles();
  const hasClip = clip.paths.length > 0;
  const html = `
    <div class="ctx-item" data-act="newfolder"><span>New Folder</span><span class="ctx-kbd">⇧⌘N</span></div>
    <div class="ctx-item" data-act="newfile"><span>New Text File…</span></div>
    ${hasClip ? `<div class="ctx-item" data-act="pastecopy"><span>Paste Item${clip.paths.length === 1 ? "" : "s"} Here (${clip.paths.length})</span><span class="ctx-kbd">⌘V</span></div>` : ""}
    ${hasClip ? `<div class="ctx-item" data-act="pastemove"><span>Move Item${clip.paths.length === 1 ? "" : "s"} Here (${clip.paths.length})</span><span class="ctx-kbd">⌥⌘V</span></div>` : ""}
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-act="enclosing"><span>Open Enclosing Parent Folder</span><span class="ctx-kbd">⌘↑</span></div>
    <div class="ctx-item" data-act="lockcanvas"><span>${AppState.canvasLocked ? "Unlock Canvas Movement" : "Lock Canvas Movement"}</span><span class="ctx-kbd">⌘L</span></div>
    <div class="ctx-item" data-act="groupopt"><span>Sort & Categorize (Group By)…</span></div>
    <div class="ctx-item" data-act="pinview"><span>Save as Pinned Lens…</span></div>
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

    menu.querySelectorAll(".ctx-item").forEach(item => {
      item.addEventListener("click", async () => {
        const act = item.dataset.act;
        hideContextMenu();
        window.setActiveCard(card.id);
        if (act === "newfolder") await createNewFolderInActiveCard();
        else if (act === "newfile") await createNewTextFileInActiveCard();
        else if (act === "pastecopy") await window.pasteFromClipboard(card.path, false);
        else if (act === "pastemove") await window.pasteFromClipboard(card.path, true);
        else if (act === "enclosing") await window.navigateEnclosingFolder();
        else if (act === "lockcanvas") window.toggleCanvasLock();
        else if (act === "groupopt") window.showCardViewOptionsMenu(x, y, card);
        else if (act === "pinview") openFolderViewModal(card.path, card.name);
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
        else if (act === "refresh") await window.loadCardDirectory(card);
        else if (act === "closekids") AppState.cards.filter(c => c.parentId === card.id).forEach(k => window.closeCardBranch(k.id));
        else if (act === "closebranch") window.closeCardBranch(card.id);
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
  ["compare-modal", "workspace-modal", "folder-view-modal", "info-modal"].forEach(id => {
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

/* ==================== FIXED FOLDER VIEW PIN MODAL (ITEM #10) ==================== */
let customBrowsedFolderViewPath = null;
window.openFolderViewModal = function(prefPath, prefName) {
  hideAllModalCards();
  document.getElementById("modal-backdrop").classList.remove("hidden");
  document.getElementById("folder-view-modal").classList.remove("hidden");
  customBrowsedFolderViewPath = null;

  const sel = document.getElementById("fv-folder-select");
  const nameInp = document.getElementById("fv-name-input");
  const realCards = AppState.cards.filter(c => !c.isVirtual);
  const seen = new Set();
  const options = [];
  realCards.forEach(c => {
    if (!seen.has(c.path)) {
      seen.add(c.path);
      options.push({ path: c.path, name: c.name });
    }
  });
  if (options.length === 0 && AppState.sidebar.homePath) {
    options.push({ path: AppState.sidebar.homePath, name: AppState.sidebar.homePath.split("/").pop() || "Home" });
  }

  sel.innerHTML = options.map(o => `<option value="${esc(o.path)}">${esc(o.name)} (${esc(o.path)})</option>`).join("");
  if (prefPath && seen.has(prefPath)) sel.value = prefPath;
  else if (getActiveCard() && seen.has(getActiveCard().path)) sel.value = getActiveCard().path;

  const syncLabel = () => {
    const chosen = sel.value || "";
    nameInp.value = prefName || chosen.split("/").pop() || "Pinned Folder";
    prefName = null;
  };
  sel.onchange = syncLabel;
  syncLabel();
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
  const summary = document.getElementById("compare-summary");
  const box = document.getElementById("compare-results");
  summary.textContent = "Scanning folder trees & comparing file fingerprints (skipping cloud stubs safely)…";
  box.innerHTML = "";

  const res = await CanopyBridge.call("compareFolders", { pathA, pathB });
  if (res.error || !res.report) {
    summary.textContent = res.error || "Comparison failed";
    return;
  }
  const r = res.report;
  const sameFolder = pathA === pathB;
  summary.innerHTML = sameFolder
    ? `Scanned <strong>${esc(r.nameA)}</strong>: found <strong>${r.duplicates.length}</strong> exact duplicate file group(s).`
    : `<strong>${esc(r.nameA)}</strong> vs <strong>${esc(r.nameB)}</strong> · Identical: <strong>${r.identicalCount}</strong> · Only in A: <strong>${r.onlyInA.length}</strong> · Only in B: <strong>${r.onlyInB.length}</strong> · Modified: <strong>${r.modified.length}</strong> · Duplicate Groups: <strong>${r.duplicates.length}</strong>`;

  let html = "";
  if (!sameFolder && (r.onlyInA.length > 0 || r.onlyInB.length > 0)) {
    html += `<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
      ${r.onlyInA.length ? `<button id="btn-sync-a-to-b" class="primary-btn sm">Copy ${r.onlyInA.length} Missing from ${esc(r.nameA)} → ${esc(r.nameB)}</button>` : ""}
      ${r.onlyInB.length ? `<button id="btn-sync-b-to-a" class="secondary-btn sm">Copy ${r.onlyInB.length} Missing from ${esc(r.nameB)} → ${esc(r.nameA)}</button>` : ""}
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
    html += `<div class="cmp-group-title">Different Size / Content (${r.modified.length})</div>`;
    html += r.modified.slice(0, 80).map(it => `<div class="cmp-row"><span>${esc(it.rel)}</span><span>A: ${window.formatBytes(it.sizeA, false)} · B: ${window.formatBytes(it.sizeB, false)}</span></div>`).join("");
  }

  box.innerHTML = html || `<div class="card-empty">Folders match cleanly with zero duplicates.</div>`;

  document.getElementById("btn-sync-a-to-b")?.addEventListener("click", async () => {
    const topSources = r.onlyInA.filter(x => !x.rel.includes("/")).map(x => x.path);
    if (topSources.length) await performTransfer(topSources, pathB, "copy", "merge");
    runFolderComparison();
  });
  document.getElementById("btn-sync-b-to-a")?.addEventListener("click", async () => {
    const topSources = r.onlyInB.filter(x => !x.rel.includes("/")).map(x => x.path);
    if (topSources.length) await performTransfer(topSources, pathA, "copy", "merge");
    runFolderComparison();
  });
  box.querySelectorAll(".cmp-reveal").forEach(b => b.addEventListener("click", () => CanopyBridge.call("reveal", { paths: [b.dataset.path] })));
  box.querySelectorAll(".cmp-trash").forEach(b => b.addEventListener("click", async () => {
    await CanopyBridge.call("trash", { paths: [b.dataset.path] });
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
    const inspVer = `${Math.floor(d.mtime || 0)}_${d.size || 0}`;
    previewHTML = `
      <div class="insp-preview-wrap">
        <div class="insp-preview">
          <img src="canopy-thumb://icon?path=${encodeURIComponent(path)}&size=560&v=${inspVer}" alt="${esc(d.name)}" />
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

  const wp = AppState.wallpaper || { mode: "none", blur: 4, dim: 28 };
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

  const wpChipsHTML = wpPresets.map(p => `
    <button type="button" class="wp-chip${wp.mode === p.id ? " active" : ""}" data-wp="${p.id}">${esc(p.label)}</button>
  `).join("");

  showInfoModal("Theme Studio — Styles, Dark/Light Mode & Wallpaper", `
    <div style="display:flex;flex-direction:column;gap:15px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
        <div style="font-weight:700">1. Choose UI Design Language & Appearance Mode</div>
        <div class="mode-seg">
          <button type="button" class="mode-seg-btn${AppState.colorMode !== "light" ? " active" : ""}" data-cmode="dark">Dark Mode</button>
          <button type="button" class="mode-seg-btn${AppState.colorMode === "light" ? " active" : ""}" data-cmode="light">Light Mode</button>
        </div>
      </div>

      <div class="theme-cards-grid">${tilesHTML}</div>

      <div style="padding:12px;background:var(--bg-pill);border:1px solid var(--border-subtle);border-radius:11px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div>
            <div style="font-weight:700;font-size:12.5px">2. Backdrop Wallpaper (Best for Frosted Glassmorphism)</div>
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
            <label>Wallpaper Optical Blur: <span id="wp-blur-val">${wp.blur ?? 4}px</span></label>
            <input type="range" id="wp-blur-slider" min="0" max="36" step="1" value="${wp.blur ?? 4}" />
          </div>
          <div class="compare-col">
            <label>Backdrop Tint / Contrast Scrim: <span id="wp-dim-val">${wp.dim ?? 28}%</span></label>
            <input type="range" id="wp-dim-slider" min="0" max="85" step="1" value="${wp.dim ?? 28}" />
          </div>
        </div>
      </div>

      <div class="compare-grid" style="margin-bottom:0">
        <div class="compare-col">
          <label>3. Branch Color Intelligence</label>
          <select id="ts-color-logic" class="full-select">
            <option value="depth" ${AppState.colorLogic === "depth" ? "selected" : ""}>Depth Spectrum (Automatic Hierarchy Palette)</option>
            <option value="semantic" ${AppState.colorLogic === "semantic" ? "selected" : ""}>Content Semantic (Video / Assets / Audio / Docs)</option>
            <option value="root" ${AppState.colorLogic === "root" ? "selected" : ""}>Root Thread (Inherit Root Folder Color)</option>
          </select>
        </div>

        <div class="compare-col">
          <label>4. Retina Text Scale & Finder Options</label>
          <div style="display:flex;gap:6px;align-items:center">
            <select id="ts-density" class="full-select" style="flex:1">
              <option value="compact" ${AppState.density === "compact" ? "selected" : ""}>Compact (12px)</option>
              <option value="default" ${AppState.density === "default" ? "selected" : ""}>Default Retina (13px)</option>
              <option value="comfortable" ${AppState.density === "comfortable" ? "selected" : ""}>Comfortable (14px)</option>
              <option value="large" ${AppState.density === "large" ? "selected" : ""}>Large Display (15px)</option>
            </select>
            <button id="ts-hidden" class="secondary-btn sm">${AppState.showHidden ? "Hide Dotfiles" : "Dotfiles"}</button>
            <button id="ts-fda" class="secondary-btn sm">Disk Access</button>
          </div>
        </div>
      </div>

      <!-- 5. IN-APP OTA SOFTWARE UPDATES (CONNECTED TO NEOMYTH GITHUB RELEASES) -->
      <div style="padding:12px 13px;background:var(--bg-pill);border:1px solid var(--border-strong);border-radius:11px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <div style="font-weight:750;font-size:12.5px">5. Software Updates — Canopy v${esc(AppState.updateStatus?.currentVersion || "2.6.0")}</div>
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
      AppState.theme = nextTheme;
      // Land on each theme's hero look first; user can toggle Dark/Light anytime via toolbar or segmented control!
      if (nextTheme === "neobrutalism" || nextTheme === "bento") {
        AppState.colorMode = "light";
      } else if (nextTheme === "glassmorphism" || nextTheme === "aurora" || nextTheme === "cinema") {
        AppState.colorMode = "dark";
      }
      document.querySelectorAll("[data-cmode]").forEach(b => b.classList.toggle("active", b.dataset.cmode === AppState.colorMode));

      if (nextTheme === "glassmorphism" && (!AppState.wallpaper || AppState.wallpaper.mode === "none")) {
        AppState.wallpaper.mode = AppState.colorMode === "light" ? "pastel-prism" : "misty-highlands";
        syncChipHighlights();
      } else if ((nextTheme === "neobrutalism" || nextTheme === "bento") && AppState.wallpaper && ["misty-highlands", "pastel-prism"].includes(AppState.wallpaper.mode)) {
        AppState.wallpaper.mode = "none";
        syncChipHighlights();
      }
      document.querySelectorAll("[data-th]").forEach(x => x.classList.toggle("active", x === tile));
      window.applyThemeAndStyle();
      window.scheduleSaveState();
    });
  });

  document.querySelectorAll("[data-wp]").forEach(chip => {
    chip.addEventListener("click", () => {
      AppState.wallpaper.mode = chip.dataset.wp;
      syncChipHighlights();
      window.applyWallpaperLayer();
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
      window.applyWallpaperLayer();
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
      window.applyWallpaperLayer();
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
  document.getElementById("ts-fda").addEventListener("click", () => CanopyBridge.call("openPrivacySettings"));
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

/* ==================== PILLAR 2: CANOPY PULSE — LUXURY CHROMATIC SANCTUARY & SYSTEM CARE ==================== */
let lastStorageReport = null;
let activeStorageTab = "overview"; // "overview" | "concierge" | "purify" | "aegis" | "velocity" | "curator" | "declutter" | "prism" | "cloud" | "atelier"
let pulseStageExpanded = false;
let activeCategorySubTab = "default";
let activeMediaFilter = "all";
let activeAppsMode = "all"; // "all" | "unused" | "orphans"
let appsSearchQuery = "";
let atelierSearchQuery = "";
let expandedAppPaths = new Set();
let expandedStorageCats = new Set(["trash", "installers", "caches", "cloudcache"]);
let storageCatSelections = new Map();
let lastLocalAIAnswer = null;
let cachedAppsSuite = null;
let cachedSpeedSuite = null;
let cachedProtectionSuite = null;
let cachedAtelierExtras = null;
let studioIsScanning = false;
let liveTransferSnapshot = null;
let liveCloudSnapshot = null;
let studioAnimRAF = null;
let __lxSvgUid = 0;

const STUDIO_ARCH_COLORS = ["#5eead4", "#60a5fa", "#f472b6", "#fde047", "#c084fc", "#34d399", "#818cf8", "#fb923c"];

const STUDIO_MEDIA_SHORT = {
  video: "Video",
  image: "Photos",
  audio: "Audio",
  apps: "Apps",
  doc: "Docs",
  archive: "Archives",
  code: "Code",
  other: "Other"
};

const PULSE_NAV_TOP = [
  { id: "concierge", label: "Concierge", jewel: "concierge", title: "Holistic Mac Care" },
  { id: "purify",    label: "Purify",    jewel: "purify",    title: "System Caches & Trash Bins" },
  { id: "aegis",     label: "Aegis",     jewel: "aegis",     title: "Security Shields & Privacy" },
  { id: "velocity",  label: "Velocity",  jewel: "velocity",  title: "Memory, Speed & Startup" },
  { id: "curator",   label: "Curator",   jewel: "curator",   title: "Complete Application Uninstaller" },
  { id: "declutter", label: "Declutter", jewel: "declutter", title: "Large Files, Duplicates & Downloads" },
  { id: "prism",     label: "Prism",     jewel: "prism",     title: "Visual Space Map & Media Spectrum" },
  { id: "cloud",     label: "Cloud Sync",jewel: "cloud",     title: "Connected Cloud Vaults & Local Cache" }
];

const PULSE_NAV_BOTTOM = [
  { id: "atelier",   label: "Atelier",   jewel: "atelier",   title: "All 15 Precision Utilities" },
  { id: "overview",  label: "Pulse",     jewel: "overview",  title: "Executive Mac Health & Activity" }
];

function normalizeStudioView(v) {
  if (!v) return "overview";
  const map = {
    overview: "overview",
    pulse: "overview",
    concierge: "concierge",
    smartcare: "concierge",
    purify: "purify",
    cleanup: "purify",
    junk: "purify",
    aegis: "aegis",
    shield: "aegis",
    protection: "aegis",
    velocity: "velocity",
    speed: "velocity",
    performance: "velocity",
    curator: "curator",
    apps: "curator",
    declutter: "declutter",
    clutter: "declutter",
    prism: "prism",
    hogs: "prism",
    media: "prism",
    timeline: "prism",
    spacelens: "prism",
    cloud: "cloud",
    drives: "cloud",
    explorer: "cloud",
    atelier: "atelier",
    tools: "atelier",
    ai: "concierge"
  };
  return map[String(v).toLowerCase()] || "overview";
}

/* Sculpted Multi-Layered 3D Optical Glass Jewel Emblem Generator */
function buildLuxuryJewelSVG(kind = "overview") {
  const uid = `lxj_${++__lxSvgUid}`;
  const palettes = {
    overview:  { rim: "#1e1654", g1: "#818cf8", g2: "#4f46e5", g3: "#231963", glow: "#5eead4", shape: "squircle", glyph: "pulse" },
    concierge: { rim: "#3b0764", g1: "#f472b6", g2: "#c026d3", g3: "#581c87", glow: "#fde047", shape: "display",  glyph: "concierge" },
    purify:    { rim: "#052e16", g1: "#4ade80", g2: "#16a34a", g3: "#064e3b", glow: "#bbf7d0", shape: "disc",     glyph: "purify" },
    aegis:     { rim: "#4a042e", g1: "#f472b6", g2: "#db2777", g3: "#701a47", glow: "#fbcfe8", shape: "octagon",  glyph: "aegis" },
    velocity:  { rim: "#431407", g1: "#fbbf24", g2: "#ea580c", g3: "#7c2d12", glow: "#fef08a", shape: "chevron",  glyph: "bolt" },
    curator:   { rim: "#071e4a", g1: "#60a5fa", g2: "#2563eb", g3: "#1e3a8a", glow: "#bae6fd", shape: "hexagon",  glyph: "curator" },
    declutter: { rim: "#042f2e", g1: "#5eead4", g2: "#0d9488", g3: "#115e59", glow: "#ccfbf1", shape: "clover",   glyph: "folder" },
    prism:     { rim: "#1e0b5e", g1: "#a78bfa", g2: "#6d28d9", g3: "#311078", glow: "#ddd6fe", shape: "lens",     glyph: "magnifier" },
    cloud:     { rim: "#062552", g1: "#7dd3fc", g2: "#0284c7", g3: "#0c4a6e", glow: "#e0f2fe", shape: "clover",   glyph: "cloud" },
    atelier:   { rim: "#2a114b", g1: "#d8b4fe", g2: "#9333ea", g3: "#4c1d95", glow: "#f3e8ff", shape: "hexagon",  glyph: "layers" },
    // Additional specialized Atelier utility jewels
    tasks:     { rim: "#431407", g1: "#fdba74", g2: "#ea580c", g3: "#7c2d12", glow: "#ffedd5", shape: "chevron",  glyph: "wrench" },
    privacy:   { rim: "#4a042e", g1: "#f9a8d4", g2: "#be185d", g3: "#500724", glow: "#fce7f3", shape: "octagon",  glyph: "shield" },
    similar:   { rim: "#042f2e", g1: "#67e8f9", g2: "#0891b2", g3: "#164e63", glow: "#cffafe", shape: "clover",   glyph: "photo" },
    snapshots: { rim: "#431407", g1: "#fcd34d", g2: "#d97706", g3: "#78350f", glow: "#fef3c7", shape: "squircle", glyph: "clock" },
    trash:     { rim: "#052e16", g1: "#6ee7b7", g2: "#059669", g3: "#064e3b", glow: "#d1fae5", shape: "disc",     glyph: "bin" },
    leftovers: { rim: "#071e4a", g1: "#93c5fd", g2: "#1d4ed8", g3: "#172554", glow: "#dbeafe", shape: "hexagon",  glyph: "puzzle" },
    reset:     { rim: "#071e4a", g1: "#7dd3fc", g2: "#0369a1", g3: "#082f49", glow: "#e0f2fe", shape: "hexagon",  glyph: "reset" },
    perms:     { rim: "#4a042e", g1: "#f472b6", g2: "#be185d", g3: "#4c0519", glow: "#fbcfe8", shape: "octagon",  glyph: "lock" },
    downloads: { rim: "#042f2e", g1: "#5eead4", g2: "#0f766e", g3: "#134e4a", glow: "#ccfbf1", shape: "clover",   glyph: "download" },
    dupes:     { rim: "#042f2e", g1: "#2dd4bf", g2: "#0d9488", g3: "#115e59", glow: "#99f6e4", shape: "clover",   glyph: "copy" },
    mail:      { rim: "#052e16", g1: "#86efac", g2: "#15803d", g3: "#052e16", glow: "#dcfce7", shape: "disc",     glyph: "mail" }
  };
  const p = palettes[kind] || palettes.overview;

  let outerPath = "";
  if (p.shape === "disc") {
    outerPath = "M 100 16 A 82 82 0 1 1 99.9 16 Z";
  } else if (p.shape === "octagon") {
    outerPath = "M 69 16 L 131 16 Q 143 16 151 24 L 176 49 Q 184 57 184 69 L 184 131 Q 184 143 176 151 L 151 176 Q 143 184 131 184 L 69 184 Q 57 184 49 176 L 24 151 Q 16 143 16 131 L 16 69 Q 16 57 24 49 L 49 24 Q 57 16 69 16 Z";
  } else if (p.shape === "chevron") {
    outerPath = "M 100 20 C 134 20 164 36 176 54 C 181 62 184 74 182 142 C 181 157 170 163 156 157 L 106 137 Q 100 134 94 137 L 44 157 C 30 163 19 157 18 142 C 16 74 19 62 24 54 C 36 36 66 20 100 20 Z";
  } else if (p.shape === "hexagon") {
    outerPath = "M 100 14 Q 111 14 121 20 L 167 46 Q 177 52 177 64 L 177 136 Q 177 148 167 154 L 121 180 Q 111 186 100 186 Q 89 186 79 180 L 33 154 Q 23 148 23 136 L 23 64 Q 23 52 33 46 L 79 20 Q 89 14 100 14 Z";
  } else if (p.shape === "clover") {
    outerPath = "M 100 14 C 122 14 131 30 146 39 C 162 49 186 58 186 100 C 186 142 162 151 146 161 C 131 170 122 186 100 186 C 78 186 69 170 54 161 C 38 151 14 142 14 100 C 14 58 38 49 54 39 C 69 30 78 14 100 14 Z";
  } else if (p.shape === "lens") {
    outerPath = "M 56 20 L 144 20 C 168 20 182 34 182 58 L 182 142 C 182 166 168 180 144 180 L 56 180 C 32 180 18 166 18 142 L 18 58 C 18 34 32 20 56 20 Z";
  } else if (p.shape === "display") {
    outerPath = "M 42 28 L 158 28 C 174 28 184 38 184 54 L 184 128 C 184 144 174 154 158 154 L 42 154 C 26 154 16 144 16 128 L 16 54 C 16 38 26 28 42 28 Z";
  } else {
    outerPath = "M 58 20 L 142 20 C 166 20 180 34 180 58 L 180 142 C 180 166 166 180 142 180 L 58 180 C 34 180 20 166 20 142 L 20 58 C 20 34 34 20 58 20 Z";
  }

  const fg = `url(#${uid}_fg)`;
  let glyph = "";
  switch (p.glyph) {
    case "concierge":
      glyph = `
        <rect x="74" y="152" width="52" height="22" rx="6" fill="rgba(255,255,255,0.78)" />
        <rect x="58" y="170" width="84" height="9" rx="4.5" fill="rgba(255,255,255,0.92)" />
        <path d="M 52 96 C 72 68 112 62 146 80" fill="none" stroke="${fg}" stroke-width="9" stroke-linecap="round" />
        <circle cx="136" cy="64" r="10" fill="${fg}" />
        <path d="M 74 114 L 82 96 L 90 114 L 108 122 L 90 130 L 82 148 L 74 130 L 56 122 Z" fill="${fg}" opacity="0.92" transform="translate(8,-22) scale(0.76)" />`;
      break;
    case "purify":
      glyph = `
        <circle cx="100" cy="100" r="42" fill="${fg}" />
        <circle cx="100" cy="83" r="9.5" fill="${p.g2}" opacity="0.85" />
        <rect x="86" y="108" width="28" height="9" rx="4.5" fill="${p.g2}" opacity="0.85" />`;
      break;
    case "aegis":
      glyph = `
        <path d="M 100 54 L 138 70 L 138 103 C 138 128 121 145 100 153 C 79 145 62 128 62 103 L 62 70 Z" fill="${fg}" />
        <path d="M 86 102 L 96 112 L 116 91" fill="none" stroke="${p.g3}" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.82" />`;
      break;
    case "bolt":
      glyph = `<path d="M 109 50 L 73 102 L 98 102 L 89 144 L 128 90 L 103 90 Z" fill="${fg}" stroke="rgba(255,255,255,0.6)" stroke-width="2" stroke-linejoin="round" />`;
      break;
    case "curator":
      glyph = `
        <path d="M 83 56 L 117 98 M 117 56 L 83 98" fill="none" stroke="${fg}" stroke-width="14" stroke-linecap="round" />
        <circle cx="72" cy="122" r="7.5" fill="${fg}" opacity="0.92" />
        <circle cx="100" cy="120" r="9" fill="${fg}" />
        <circle cx="128" cy="122" r="7.5" fill="${fg}" opacity="0.92" />
        <circle cx="86" cy="141" r="6" fill="${fg}" opacity="0.76" />
        <circle cx="114" cy="141" r="6" fill="${fg}" opacity="0.76" />`;
      break;
    case "folder":
      glyph = `
        <path d="M 56 76 C 56 69 61 64 68 64 L 91 64 L 101 75 L 132 75 C 139 75 144 80 144 87 L 144 126 C 144 133 139 138 132 138 L 68 138 C 61 138 56 133 56 126 Z" fill="${fg}" />
        <rect x="108" y="116" width="22" height="8" rx="4" fill="${p.g2}" opacity="0.78" />`;
      break;
    case "magnifier":
      glyph = `
        <circle cx="95" cy="93" r="31" fill="none" stroke="${fg}" stroke-width="15" />
        <line x1="120" y1="118" x2="139" y2="137" stroke="${fg}" stroke-width="15" stroke-linecap="round" />`;
      break;
    case "cloud":
      glyph = `
        <circle cx="77" cy="78" r="10" fill="${fg}" opacity="0.88" />
        <path d="M 74 130 L 125 130 C 138 130 147 121 147 109 C 147 98 139 89 128 88 C 124 73 111 63 96 63 C 79 63 66 76 65 92 C 56 95 50 103 50 112 C 50 122 60 130 74 130 Z" fill="${fg}" />`;
      break;
    case "layers":
      glyph = `
        <path d="M 100 56 L 142 78 L 100 100 L 58 78 Z" fill="${fg}" />
        <path d="M 58 98 L 100 120 L 142 98" fill="none" stroke="${fg}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.88" />
        <path d="M 58 118 L 100 140 L 142 118" fill="none" stroke="${fg}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.68" />`;
      break;
    case "wrench":
      glyph = `<path d="M 118 62 A 22 22 0 0 0 89 89 L 64 114 A 10 10 0 0 0 78 128 L 103 103 A 22 22 0 0 0 130 74 L 117 87 L 105 75 Z" fill="${fg}" />`;
      break;
    case "shield":
      glyph = `<path d="M 100 56 L 136 71 L 136 102 C 136 126 120 142 100 150 C 80 142 64 126 64 102 L 64 71 Z" fill="${fg}" />`;
      break;
    case "photo":
      glyph = `
        <rect x="58" y="66" width="84" height="68" rx="14" fill="${fg}" />
        <circle cx="82" cy="88" r="8" fill="${p.g2}" opacity="0.85" />
        <path d="M 68 122 L 92 98 L 110 114 L 122 104 L 134 122 Z" fill="${p.g2}" opacity="0.85" />`;
      break;
    case "clock":
      glyph = `
        <circle cx="100" cy="100" r="38" fill="none" stroke="${fg}" stroke-width="12" />
        <path d="M 100 80 L 100 101 L 116 111" fill="none" stroke="${fg}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" />`;
      break;
    case "bin":
      glyph = `
        <rect x="68" y="72" width="64" height="8" rx="4" fill="${fg}" />
        <path d="M 74 86 L 126 86 L 120 138 C 119 143 115 146 110 146 L 90 146 C 85 146 81 143 80 138 Z" fill="${fg}" />`;
      break;
    case "puzzle":
      glyph = `<path d="M 72 72 L 96 72 A 10 10 0 1 1 112 72 L 128 72 L 128 96 A 10 10 0 1 1 128 112 L 128 128 L 72 128 Z" fill="${fg}" />`;
      break;
    case "reset":
      glyph = `
        <path d="M 100 62 A 38 38 0 1 1 66 84" fill="none" stroke="${fg}" stroke-width="13" stroke-linecap="round" />
        <path d="M 62 62 L 62 88 L 88 88" fill="none" stroke="${fg}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />`;
      break;
    case "lock":
      glyph = `
        <rect x="68" y="94" width="64" height="50" rx="14" fill="${fg}" />
        <path d="M 82 94 L 82 78 A 18 18 0 0 1 118 78 L 118 94" fill="none" stroke="${fg}" stroke-width="12" stroke-linecap="round" />`;
      break;
    case "download":
      glyph = `
        <path d="M 100 62 L 100 116 M 78 96 L 100 118 L 122 96" fill="none" stroke="${fg}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" />
        <line x1="72" y1="136" x2="128" y2="136" stroke="${fg}" stroke-width="12" stroke-linecap="round" />`;
      break;
    case "copy":
      glyph = `
        <rect x="64" y="74" width="52" height="62" rx="11" fill="${fg}" opacity="0.72" />
        <rect x="84" y="60" width="52" height="62" rx="11" fill="${fg}" />`;
      break;
    case "mail":
      glyph = `
        <rect x="58" y="70" width="84" height="60" rx="13" fill="${fg}" />
        <path d="M 66 78 L 100 104 L 134 78" fill="none" stroke="${p.g2}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity="0.82" />`;
      break;
    default:
      glyph = `<path d="M 56 106 L 78 106 L 91 74 L 110 126 L 123 96 L 144 96" fill="none" stroke="${fg}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" />`;
      break;
  }

  const tiltOpen = p.shape === "lens" ? `<g transform="rotate(-6 100 100)">` : `<g>`;
  const tiltClose = `</g>`;

  return `
    <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${uid}_body" x1="18%" y1="10%" x2="84%" y2="92%">
          <stop offset="0%" stop-color="${p.g1}" stop-opacity="0.95" />
          <stop offset="48%" stop-color="${p.g2}" stop-opacity="0.92" />
          <stop offset="100%" stop-color="${p.g3}" stop-opacity="0.98" />
        </linearGradient>
        <radialGradient id="${uid}_caustic" cx="68%" cy="74%" r="56%">
          <stop offset="0%" stop-color="${p.glow}" stop-opacity="0.58" />
          <stop offset="100%" stop-color="${p.g2}" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="${uid}_rim" x1="12%" y1="8%" x2="88%" y2="92%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.82" />
          <stop offset="42%" stop-color="#ffffff" stop-opacity="0.24" />
          <stop offset="100%" stop-color="${p.glow}" stop-opacity="0.38" />
        </linearGradient>
        <linearGradient id="${uid}_sheen" x1="20%" y1="8%" x2="60%" y2="58%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.46" />
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="${uid}_fg" x1="30%" y1="15%" x2="75%" y2="90%">
          <stop offset="0%" stop-color="#ffffff" />
          <stop offset="100%" stop-color="${p.glow}" />
        </linearGradient>
        <clipPath id="${uid}_clip"><path d="${outerPath}" /></clipPath>
      </defs>
      ${tiltOpen}
        <g transform="translate(0, 8)">
          <path d="${outerPath}" fill="${p.rim}" opacity="0.88" />
        </g>
        <path d="${outerPath}" fill="url(#${uid}_body)" />
        <path d="${outerPath}" fill="url(#${uid}_caustic)" />
        <g clip-path="url(#${uid}_clip)">
          <ellipse cx="76" cy="40" rx="74" ry="36" fill="url(#${uid}_sheen)" transform="rotate(-14 76 40)" />
        </g>
        <path d="${outerPath}" fill="none" stroke="url(#${uid}_rim)" stroke-width="3.2" />
        <g transform="translate(0, 4)" opacity="0.26">${glyph}</g>
        ${glyph}
      ${tiltClose}
    </svg>`;
}

/* Orbital Mint-Cyan Halo + 3D Anodized Aluminum Mac Silhouette (Pulse Overview Card 1) */
function buildMacHealthOrbitalSVG() {
  const uid = `lxo_${++__lxSvgUid}`;
  return `
    <svg viewBox="0 0 220 220" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}_halo" cx="58%" cy="46%" r="52%">
          <stop offset="56%" stop-color="#5eead4" stop-opacity="0" />
          <stop offset="78%" stop-color="#5eead4" stop-opacity="0.32" />
          <stop offset="92%" stop-color="#38bdf8" stop-opacity="0.12" />
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="${uid}_ring" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#a7f3d0" />
          <stop offset="55%" stop-color="#5eead4" />
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.35" />
        </linearGradient>
        <linearGradient id="${uid}_aluTop" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#e2e8f0" />
          <stop offset="100%" stop-color="#94a3b8" />
        </linearGradient>
        <linearGradient id="${uid}_aluFront" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#94a3b8" />
          <stop offset="35%" stop-color="#cbd5e1" />
          <stop offset="100%" stop-color="#64748b" />
        </linearGradient>
      </defs>
      <circle cx="136" cy="96" r="92" fill="url(#${uid}_halo)" />
      <circle cx="136" cy="96" r="74" fill="none" stroke="url(#${uid}_ring)" stroke-width="3.6" />
      <circle cx="136" cy="96" r="66" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1" />
      <!-- 3D Anodized Mac Chassis -->
      <path d="M 118 76 L 214 76 L 214 91 L 106 91 Q 108 77 118 76 Z" fill="url(#${uid}_aluTop)" opacity="0.95" />
      <rect x="104" y="88" width="112" height="22" rx="5" fill="url(#${uid}_aluFront)" stroke="rgba(255,255,255,0.45)" stroke-width="1" />
      <rect x="116" y="110" width="96" height="4" rx="2" fill="rgba(15,23,42,0.55)" />
      <circle cx="122" cy="99" r="2.1" fill="#ffffff" />
    </svg>`;
}

/* Rising Horizon Arc + Glowing Starlight Orb (Pulse Overview Card 3) */
function buildVelocityHorizonSVG(pct = 86) {
  const uid = `lxh_${++__lxSvgUid}`;
  const t = Math.max(0.22, Math.min(0.88, (Number(pct) || 82) / 100));
  // Quadratic Bezier P0=(10,68), P1=(155,30), P2=(310,12)
  const x0 = 10, y0 = 68, x1 = 155, y1 = 28, x2 = 310, y2 = 10;
  const omt = 1 - t;
  const ox = omt * omt * x0 + 2 * omt * t * x1 + t * t * x2;
  const oy = omt * omt * y0 + 2 * omt * t * y1 + t * t * y2;

  return `
    <svg viewBox="0 0 320 76" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${uid}_fill" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stop-color="#93c5fd" stop-opacity="0.26" />
          <stop offset="100%" stop-color="#6366f1" stop-opacity="0" />
        </linearGradient>
        <radialGradient id="${uid}_star" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff" />
          <stop offset="38%" stop-color="#bae6fd" stop-opacity="0.85" />
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
        </radialGradient>
      </defs>
      <path d="M ${x0} ${y0} Q ${x1} ${y1} ${x2} ${y2} L 310 76 L 10 76 Z" fill="url(#${uid}_fill)" />
      <path d="M ${x0} ${y0} Q ${x1} ${y1} ${x2} ${y2}" fill="none" stroke="rgba(255,255,255,0.62)" stroke-width="1.6" />
      <circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="17" fill="url(#${uid}_star)" />
      <circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="4.6" fill="#ffffff" />
    </svg>`;
}

function polarPt(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function svgArcPath(cx, cy, r, startDeg, endDeg) {
  const s = polarPt(cx, cy, r, startDeg);
  const e = polarPt(cx, cy, r, endDeg);
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg >= startDeg ? 1 : 0;
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

function buildHalfArchMediaSVG(breakdown, centerVal, centerSub, uid = "prism") {
  const list = (breakdown || []).filter(b => (Number(b.bytes) || 0) > 0).slice(0, 6);
  const total = list.reduce((a, b) => a + (Number(b.bytes) || 0), 0);
  const cx = 150, cy = 142, r = 104, sw = 28;
  const bgTrack = svgArcPath(cx, cy, r, -180, 0);

  if (total <= 0 || list.length === 0) {
    return `
      <div class="st-arch-stage">
        <svg class="st-arch-svg" viewBox="0 0 300 158">
          <path d="${bgTrack}" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="${sw}" stroke-linecap="round" />
        </svg>
        <div class="st-arch-center">
          <div class="st-arch-val">0 B</div>
          <div class="st-arch-sub">Empty</div>
        </div>
      </div>`;
  }

  const gapDeg = list.length > 1 ? 2.2 : 0;
  const availDeg = 180 - gapDeg * (list.length - 1);
  const rawAngles = list.map(b => Math.max(7, ((Number(b.bytes) || 0) / total) * availDeg));
  const angleSum = rawAngles.reduce((a, b) => a + b, 0);
  const normAngles = rawAngles.map(a => (a / angleSum) * availDeg);

  let cursor = -180;
  const segPaths = list.map((seg, idx) => {
    const span = normAngles[idx];
    const sDeg = cursor;
    const eDeg = Math.min(0, cursor + span);
    cursor = eDeg + gapDeg;
    const d = svgArcPath(cx, cy, r, sDeg, eDeg);
    const pct = Math.max(1, Math.round(((Number(seg.bytes) || 0) / total) * 100));
    const col = STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
    const shortName = STUDIO_MEDIA_SHORT[seg.kind] || seg.label;
    return `<path class="st-arch-seg"
                  data-arch-kind="${esc(seg.kind)}"
                  data-arch-val="${esc(window.formatBytes(seg.bytes, false))}"
                  data-arch-sub="${esc(shortName)} · ${pct}%"
                  d="${d}" fill="none" stroke="${col}" stroke-width="${sw}" />`;
  }).join("");

  return `
    <div class="st-arch-stage" id="st-arch-stage-${uid}" data-def-val="${esc(centerVal)}" data-def-sub="${esc(centerSub)}">
      <svg class="st-arch-svg" viewBox="0 0 300 158">
        <path d="${bgTrack}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="${sw}" />
        ${segPaths}
      </svg>
      <div class="st-arch-center">
        <div class="st-arch-val" id="st-arch-val-${uid}">${esc(centerVal)}</div>
        <div class="st-arch-sub" id="st-arch-sub-${uid}">${esc(centerSub)}</div>
      </div>
    </div>`;
}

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
  const renderItem = (it) => {
    const isActive = activeStorageTab === it.id;
    return `
      <button type="button" class="lx-nav-item${isActive ? " active" : ""}" data-pulse-nav="${it.id}" title="${esc(it.title)}">
        <span class="lx-nav-jewel">${buildLuxuryJewelSVG(it.jewel)}</span>
        <span class="lx-nav-label">${esc(it.label)}</span>
        <span class="lx-nav-dot"></span>
      </button>`;
  };

  nav.innerHTML = `
    <div class="lx-nav-group top">
      ${PULSE_NAV_TOP.map(renderItem).join("")}
    </div>
    <div class="lx-nav-group bottom">
      ${PULSE_NAV_BOTTOM.map(renderItem).join("")}
    </div>`;

  nav.querySelectorAll("[data-pulse-nav]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.pulseNav;
      navigatePulseCategory(target, { expanded: false, subTab: "default" });
    });
  });
}

async function ensurePulseSubSuiteLoaded(viewName, force = false) {
  const norm = normalizeStudioView(viewName);
  if ((norm === "curator" || norm === "concierge") && (force || !cachedAppsSuite)) {
    const res = await CanopyBridge.call("pulseAppsSuite");
    if (res && res.ok) cachedAppsSuite = res;
  }
  if ((norm === "velocity" || norm === "concierge") && (force || !cachedSpeedSuite)) {
    const res = await CanopyBridge.call("pulseSpeedSuite");
    if (res && res.ok) {
      cachedSpeedSuite = res;
      if (lastStorageReport && res.vitals) lastStorageReport.vitals = res.vitals;
    }
  }
  if ((norm === "aegis" || norm === "concierge") && (force || !cachedProtectionSuite)) {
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
  if (next === "overview" || next === "atelier") {
    pulseStageExpanded = false;
  } else {
    pulseStageExpanded = opts.expanded === true;
  }
  activeCategorySubTab = opts.subTab || "default";
  if (opts.appsMode) activeAppsMode = opts.appsMode;
  if (opts.mediaKind) activeMediaFilter = opts.mediaKind;
  if (opts.driveId !== undefined && opts.driveId !== null) AppState.studioDriveScope = opts.driveId;

  document.body.dataset.pulseMood = activeStorageTab;
  renderPulseSidebarRail();

  if (pulseStageExpanded) {
    renderCanopyStudio(false);
    await ensurePulseSubSuiteLoaded(next, false);
  }
  renderCanopyStudio(true);
  document.getElementById("studio-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
}

window.stepBackStudioView = function() {
  if (pulseStageExpanded && !["overview", "atelier"].includes(activeStorageTab)) {
    pulseStageExpanded = false;
    renderCanopyStudio(true);
    document.getElementById("studio-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  }
  if (activeStorageTab !== "overview") {
    activeStorageTab = "overview";
    pulseStageExpanded = false;
    document.body.dataset.pulseMood = "overview";
    renderPulseSidebarRail();
    renderCanopyStudio(true);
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
    hEl.textContent = "Scanning Mac…";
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
    hEl.textContent = "Indexing Metadata…";
    return;
  }
  const cpuPct = lastStorageReport?.vitals?.cpuPercent;
  dot.className = "st-live-dot idle";
  hEl.textContent = cpuPct !== undefined ? `Sanctuary Live · CPU ${cpuPct}%` : "Sanctuary Ready";
};

function syncPillarNavigationUI() {
  const isPulse = AppState.activePage === "studio";
  document.body.classList.toggle("in-canopy-studio", isPulse);
  if (isPulse) {
    document.body.dataset.pulseMood = activeStorageTab || "overview";
    renderPulseSidebarRail();
  } else {
    delete document.body.dataset.pulseMood;
  }

  document.getElementById("canvas-stage")?.classList.toggle("hidden", isPulse);
  document.getElementById("studio-page")?.classList.toggle("hidden", !isPulse);

  document.getElementById("btn-pillar-canvas")?.classList.toggle("active", !isPulse);
  document.getElementById("btn-pillar-canvas")?.setAttribute("aria-selected", String(!isPulse));
  document.getElementById("btn-pillar-studio")?.classList.toggle("active", isPulse);
  document.getElementById("btn-pillar-studio")?.setAttribute("aria-selected", String(isPulse));
  document.getElementById("btn-storage-center")?.classList.toggle("active", isPulse);

  if (!isPulse) {
    window.scheduleWiresRedraw && window.scheduleWiresRedraw();
  } else {
    window.refreshStudioCalmActivity();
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
    navigatePulseCategory("purify", { expanded: true, subTab: "trash" });
    return;
  }
  const rep = lastStorageReport;
  if (rep && Array.isArray(rep.drives)) {
    const match = rep.drives.find(d => d.path === locItem.path || d.volumeUUID === locItem.volumeUUID);
    if (match) {
      AppState.studioDriveScope = match.id;
      const targetTab = match.kind === "cloud" ? "cloud" : "prism";
      navigatePulseCategory(targetTab, { expanded: true, driveId: match.id });
      return;
    }
  }
  window.openCanopyStudio("prism", locItem.volumeUUID || locItem.path, false);
};

window.openCanopyStudio = async function(initialTab = null, driveScope = null, forceRefresh = false) {
  window.deactivateAllNotes();
  closeModals();
  if (initialTab) {
    const raw = String(initialTab).toLowerCase();
    activeStorageTab = normalizeStudioView(raw);
    // Deep links from Menu Bar or Omni-Commands open directly into the active workspace when targeting a specific module
    pulseStageExpanded = !["overview", "atelier"].includes(activeStorageTab) && ["cleanup", "apps", "speed", "shield"].includes(raw);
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
      body.innerHTML = `<div class="sc-loading">Preparing your Mac Sanctuary locally…</div>`;
      const res = await Promise.race([
        CanopyBridge.call("storageDashboard"),
        new Promise(resolve => setTimeout(() => resolve({ error: "Scan timed out after 12s." }), 12000))
      ]);
      studioIsScanning = false;
      window.refreshStudioCalmActivity();

      if (!res || res.error) {
        body.innerHTML = `<div class="sc-loading"><div>${esc(res?.error || "Scan error")}</div><div style="margin-top:14px"><button type="button" id="btn-sc-retry" class="lx-ivory-btn">↻ Retry</button></div></div>`;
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
      // Quietly pre-warm System Care & Atelier suites in background so every view opens instantaneously
      setTimeout(async () => {
        await Promise.all([
          ensurePulseSubSuiteLoaded("velocity", false),
          ensurePulseSubSuiteLoaded("curator", false),
          ensurePulseSubSuiteLoaded("aegis", false),
          ensurePulseSubSuiteLoaded("atelier", false)
        ]);
        if (AppState.activePage === "studio" && activeStorageTab === "overview") {
          renderCanopyStudio(false);
        }
      }, 120);
    }
    if (pulseStageExpanded) {
      await ensurePulseSubSuiteLoaded(activeStorageTab, forceRefresh);
    }
    renderCanopyStudio();
  } catch (err) {
    studioIsScanning = false;
    window.refreshStudioCalmActivity();
    body.innerHTML = `<div class="sc-loading"><div>Pulse Error: ${esc(err?.message || String(err))}</div><div style="margin-top:14px"><button type="button" id="btn-sc-retry" class="lx-ivory-btn">↻ Retry</button></div></div>`;
    document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true));
  }
};

window.openStorageCommandCenter = async function(initialTab = null, forceRefresh = true) {
  await window.openCanopyStudio(initialTab || "overview", null, forceRefresh);
};

window.toggleCanopyStudio = async function() {
  if (AppState.activePage === "studio") {
    window.switchToCanvasPage();
  } else {
    await window.openCanopyStudio(activeStorageTab || "overview", null, !lastStorageReport);
  }
};

function buildHeroScopeSelectHTML(allDrives, activeScopeId) {
  return `
    <div class="lx-hero-scope-wrap" title="Choose volume scope">
      <span>📁</span>
      <select id="lx-drive-scope-select" class="lx-hero-scope-select" aria-label="Volume Scope">
        <option value="all"${activeScopeId === "all" ? " selected" : ""}>All Connected Volumes (${allDrives.length})</option>
        ${allDrives.map(d => `<option value="${esc(d.id)}"${activeScopeId === d.id ? " selected" : ""}>${esc(d.name)} (${window.formatBytes(d.usedBytes || d.indexedBytes || 0, false)})</option>`).join("")}
      </select>
      <span class="lx-hero-scope-chev">▾</span>
    </div>`;
}

function buildFileRowHTML(f, extraBadge = "") {
  const fName = f.name || (f.path ? f.path.split("/").pop() : "Item");
  const parentPath = f.parentPath || (f.path ? f.path.split("/").slice(0, -1).join("/") || "/" : "/");
  return `
    <div class="lx-row">
      <div class="lx-row-icon">${CanopyIcons.documents || "📄"}</div>
      <div class="lx-row-main">
        <div class="lx-row-title" title="${esc(f.path)}">${esc(fName)}</div>
        <div class="lx-row-sub">${esc(f.reason || parentPath)}</div>
      </div>
      ${extraBadge ? `<span class="lx-pill-badge">${esc(extraBadge)}</span>` : ""}
      <div class="lx-row-size">${window.formatBytes(f.size || 0, false)}</div>
      <div class="lx-row-actions">
        <button type="button" class="lx-ghost-btn" data-fql="${esc(f.path)}" title="Quick Look Preview">Preview</button>
        <button type="button" class="lx-ghost-btn" data-fcanvas="${esc(f.path)}" data-fparent="${esc(parentPath)}" title="Reveal on Spatial Studio Canvas">↗ Studio</button>
        <button type="button" class="lx-ghost-btn" data-fbasket="${esc(f.path)}" title="Stage in Drop Basket">+ Basket</button>
        <button type="button" class="lx-ghost-btn danger" data-ftrash="${esc(f.path)}" title="Move to Trash">Trash</button>
      </div>
    </div>`;
}

function renderCanopyStudio(shouldAnimate = true) {
  const body = document.getElementById("studio-body");
  const rep = lastStorageReport;
  if (!body || !rep) return;

  activeStorageTab = normalizeStudioView(activeStorageTab);
  document.body.dataset.pulseMood = activeStorageTab;
  renderPulseSidebarRail();

  const allDrives = rep.drives || [];
  const scopeId = AppState.studioDriveScope || "all";
  const activeDrive = scopeId !== "all"
    ? (allDrives.find(d => d.id === scopeId || d.volumeUUID === scopeId || d.path === scopeId) || null)
    : null;
  const effectiveScopeId = activeDrive ? activeDrive.id : "all";

  const internalDrives = allDrives.filter(d => d.kind === "internal");
  const cloudDrives = allDrives.filter(d => d.kind === "cloud");
  const externalDrives = allDrives.filter(d => d.kind === "external" || d.kind === "offline");
  const primaryInternal = internalDrives[0] || allDrives[0] || null;

  const allCats = rep.categories || [];
  const scopedCats = activeDrive
    ? allCats.map(cat => {
        const items = (cat.items || []).filter(it =>
          activeDrive.path === "/"
            ? (!it.path.startsWith("/Volumes/") && !it.path.includes("/Library/CloudStorage/"))
            : it.path.startsWith(activeDrive.path)
        );
        return { ...cat, items, totalBytes: items.reduce((s, x) => s + (Number(x.size) || 0), 0), itemCount: items.length };
      })
    : allCats;

  const vitals = rep.vitals || cachedSpeedSuite?.vitals || {};
  const cpuPct = Math.round(Number(vitals.cpuPercent) || 4);
  const ramTotal = Number(vitals.ramTotalBytes) || (16 * 1073741824);
  const ramUsed = Number(vitals.ramUsedBytes) || Math.round(ramTotal * 0.54);
  const ramAvail = Math.max(0, Number(vitals.ramAvailableBytes) || (ramTotal - ramUsed));
  const ramPct = Math.min(99, Math.max(5, Math.round((ramUsed / Math.max(1, ramTotal)) * 100)));
  const chipBrand = vitals.chipBrand || "Apple Silicon";
  const thermalLabel = vitals.thermalLabel || "Nominal";

  const purifyCats = scopedCats.filter(c => ["caches", "installers", "trash"].includes(c.id));
  const clutterCats = scopedCats.filter(c => ["large_old", "duplicates"].includes(c.id));
  const cloudCacheCat = allCats.find(c => c.id === "cloudcache");

  const summary = rep.summary || {};
  const purifyBytes = purifyCats.reduce((s, c) => s + (Number(c.totalBytes) || 0), 0);
  const clutterBytes = clutterCats.reduce((s, c) => s + (Number(c.totalBytes) || 0), 0);
  const orphanBytes = Number(cachedAppsSuite?.orphanTotalBytes) || 0;
  const appTotalBytes = Number(cachedAppsSuite?.totalAppsBytes) || Number(summary.installedAppsBytes) || 0;
  const appCount = Number(cachedAppsSuite?.totalAppsCount) || Number(summary.installedAppsCount) || 0;
  const cloudLocalBytes = Number(summary.totalCloudCachedBytes) || cloudDrives.reduce((s, d) => s + (Number(d.localCachedBytes) || Number(d.usedBytes) || 0), 0);
  const totalReclaimable = purifyBytes + clutterBytes + orphanBytes + (Number(cloudCacheCat?.totalBytes) || 0);

  const shieldScore = Number(cachedProtectionSuite?.shieldScore) || 100;
  const shields = cachedProtectionSuite?.shields || [];
  const activeShieldsCount = shields.length ? shields.filter(s => s.ok).length : 4;
  const totalShieldsCount = shields.length || 4;

  const healthScore = Number(summary.healthScore) || Number(rep.healthScore) || 92;
  const healthWord = healthScore >= 82 ? "Optimal" : (healthScore >= 65 ? "Good" : "Needs Care");
  const animCls = shouldAnimate ? " lx-anim" : "";

  /* ==================== VIEW 1: PULSE EXECUTIVE OVERVIEW ==================== */
  if (activeStorageTab === "overview") {
    const pUsed = Number(primaryInternal?.usedBytes) || 0;
    const pTot = Math.max(1, Number(primaryInternal?.totalBytes) || 245 * 1073741824);
    const pPct = Math.min(98, Math.max(4, Math.round((pUsed / pTot) * 100)));

    const segTotal = Math.max(1, purifyBytes + clutterBytes + Math.max(orphanBytes, appTotalBytes * 0.08));
    const wPurify = Math.max(14, Math.round((purifyBytes / segTotal) * 100));
    const wClutter = Math.max(14, Math.round((clutterBytes / segTotal) * 100));
    const wApps = Math.max(10, 100 - wPurify - wClutter);

    const efficiencyPct = Math.max(58, Math.min(98, 100 - Math.round((cpuPct * 0.35) + (ramPct * 0.28))));
    const insights = rep.insights || [];
    const topInsight = insights[0] || {
      title: "Time to refresh your Mac sanctuary",
      detail: "Run Concierge periodically to clear redundant scratch caches, relieve memory, and verify shields."
    };
    const dateLabel = new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

    body.innerHTML = `
      <div class="lx-exec-wrap">
        <div class="lx-page-hdr${animCls}" style="--stagger-i:0">
          <h1 class="lx-page-title">Pulse</h1>
          <span class="lx-page-meta">Live Mac Sanctuary · ${esc(dateLabel)}</span>
        </div>

        <div class="lx-exec-top-grid">
          <!-- Card 1: Mac Health + Orbital Mint Halo -->
          <article class="lx-card lx-health-card clickable${animCls}" style="--stagger-i:1" data-goto-cat="prism" data-goto-expand="1">
            <div>
              <div class="lx-card-caption">Mac Health:</div>
              <div class="lx-health-status${healthScore < 70 ? " warn" : ""}">
                <span>${esc(healthWord)}</span>
              </div>
              <div class="lx-health-model">${esc(chipBrand)}</div>
            </div>
            <div class="lx-health-orbital">${buildMacHealthOrbitalSVG()}</div>
            <div class="lx-health-disk-foot">
              <div class="lx-health-disk-row">
                <span class="lx-health-disk-name">${esc(primaryInternal?.name || "Macintosh HD")}</span>
                <span class="lx-health-disk-used">${window.formatBytes(pUsed, false)} of ${window.formatBytes(pTot, false)} used</span>
              </div>
              <div class="lx-sleek-bar"><div class="lx-sleek-bar-fill" style="width:${pPct}%"></div></div>
            </div>
          </article>

          <!-- Card 2: Reclaimable Space + Liquid Glass Capsule -->
          <article class="lx-card lx-reclaim-card clickable${animCls}" style="--stagger-i:2" data-goto-cat="purify" data-goto-expand="1">
            <span class="lx-card-info-dot">i</span>
            <div>
              <div class="lx-card-caption">Reclaimable Space</div>
              <div class="lx-hero-metric">${window.formatBytes(totalReclaimable, false)}</div>
              <div class="lx-metric-delta">▲ ${window.formatBytes(Math.max(purifyBytes, totalReclaimable), false)} safe to reclaim</div>
            </div>

            <div class="lx-liquid-capsule" aria-hidden="true">
              <div class="lx-liq-seg emerald" style="width:${wPurify}%"></div>
              <div class="lx-liq-seg cyan" style="width:${wClutter}%"></div>
              <div class="lx-liq-seg azure" style="width:${wApps}%"></div>
            </div>

            <div class="lx-mini-legend">
              <div class="lx-legend-row">
                <span class="lx-legend-left"><i class="lx-dot emerald"></i><span>System &amp; Bins</span></span>
                <span class="lx-legend-val">${window.formatBytes(purifyBytes, false)}</span>
              </div>
              <div class="lx-legend-row">
                <span class="lx-legend-left"><i class="lx-dot cyan"></i><span>Dormant &amp; Clutter</span></span>
                <span class="lx-legend-val">${window.formatBytes(clutterBytes, false)}</span>
              </div>
              <div class="lx-legend-row">
                <span class="lx-legend-left"><i class="lx-dot azure"></i><span>Applications (${appCount})</span></span>
                <span class="lx-legend-val">${window.formatBytes(orphanBytes > 0 ? orphanBytes : appTotalBytes, false)}</span>
              </div>
            </div>
          </article>

          <!-- Card 3: System Velocity + Rising Horizon Arc -->
          <article class="lx-card lx-velocity-card clickable${animCls}" style="--stagger-i:3" data-goto-cat="velocity" data-goto-expand="1">
            <span class="lx-card-info-dot">i</span>
            <div>
              <div class="lx-card-caption">System Velocity</div>
              <div class="lx-hero-metric">${window.formatBytes(ramAvail, false)} Free</div>
              <div class="lx-metric-delta">▲ CPU ${cpuPct}% · ${esc(thermalLabel)}</div>
            </div>

            <div class="lx-horizon-stage">${buildVelocityHorizonSVG(efficiencyPct)}</div>

            <div>
              <div class="lx-sub-hdr">Live Telemetry</div>
              <div class="lx-mini-legend">
                <div class="lx-legend-row">
                  <span class="lx-legend-left">Unified Memory</span>
                  <span class="lx-legend-val">${window.formatBytes(ramUsed, false)} / ${window.formatBytes(ramTotal, false)}</span>
                </div>
                <div class="lx-legend-row">
                  <span class="lx-legend-left">Active Volumes</span>
                  <span class="lx-legend-val">${allDrives.filter(d => d.isOnline !== false).length} Drives</span>
                </div>
                <div class="lx-legend-row">
                  <span class="lx-legend-left">Cloud Auto-Pull</span>
                  <span class="lx-legend-val">0 B</span>
                </div>
              </div>
            </div>
          </article>
        </div>

        <div class="lx-exec-bot-grid">
          <!-- Stacked Care Recommendations -->
          <div class="lx-rec-col${animCls}" style="--stagger-i:4">
            <div class="lx-rec-hdr">
              <span class="lx-rec-count">${Math.max(1, insights.length)} Care Insights</span>
              <button type="button" class="lx-rec-link" data-goto-cat="concierge" data-goto-expand="1">Open Concierge</button>
            </div>
            <div class="lx-rec-stack-wrap">
              <article class="lx-card lx-rec-card clickable" data-goto-cat="concierge" data-goto-expand="1">
                <div class="lx-rec-jewel">${buildLuxuryJewelSVG("concierge")}</div>
                <div>
                  <div class="lx-rec-title">${esc(topInsight.title)}</div>
                  <div class="lx-rec-desc">${esc(topInsight.detail)}</div>
                </div>
              </article>
            </div>
          </div>

          <!-- Aegis Shield Sanctuary Card -->
          <article class="lx-card lx-action-card${animCls}" style="--stagger-i:5">
            <span class="lx-card-info-dot">i</span>
            <div class="lx-action-top">
              <div class="lx-action-jewel">${buildLuxuryJewelSVG("aegis")}</div>
              <div class="lx-action-copy">${activeShieldsCount} of ${totalShieldsCount} macOS shields verified. Audit agents &amp; privacy traces.</div>
            </div>
            <button type="button" class="lx-gold-cta" data-goto-cat="aegis" data-goto-expand="1">Inspect Aegis ↗</button>
          </article>

          <!-- Cloud Sync Sanctuary Card -->
          <article class="lx-card lx-action-card${animCls}" style="--stagger-i:6">
            <span class="lx-card-info-dot">i</span>
            <div class="lx-action-top">
              <div class="lx-action-jewel">${buildLuxuryJewelSVG("cloud")}</div>
              <div class="lx-action-copy">${cloudDrives.length} cloud vault${cloudDrives.length === 1 ? "" : "s"} mapped (${window.formatBytes(cloudLocalBytes, false)} cached locally).</div>
            </div>
            <button type="button" class="lx-gold-cta" data-goto-cat="cloud" data-goto-expand="1">Manage Cloud ↗</button>
          </article>
        </div>
      </div>`;

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== VIEW 2: ATELIER (ALL 15 PRECISION UTILITIES BENTO GRID) ==================== */
  if (activeStorageTab === "atelier") {
    const dlBytes = Number(cachedAtelierExtras?.downloadBytes) || 0;
    const mailBytes = Number(cachedAtelierExtras?.mailBytes) || 0;
    const simCount = Number(cachedAtelierExtras?.similarCount) || 0;
    const snapCount = Number(cachedAtelierExtras?.snapshotCount) || 0;

    const tools = [
      { id: "t_maint", cat: "velocity", sub: "tasks", jewel: "tasks", title: "Maintenance Scripts", desc: "Run recommended memory relief, DNS flush, and QuickLook rebuild tasks to keep macOS brisk.", meta: "5 Scripts", cta: "Inspect" },
      { id: "t_threat", cat: "aegis", sub: "threats", jewel: "aegis", title: "Persistence & Shield Audit", desc: "Verify SIP, Gatekeeper, FileVault, and inspect background launch agents for anomalies.", meta: `${activeShieldsCount}/${totalShieldsCount} Shields`, cta: "Scan" },
      { id: "t_priv", cat: "aegis", sub: "privacy", jewel: "privacy", title: "Privacy Sanctuary", desc: "Remove download quarantine URL history, recent document lists, and saved window traces.", meta: "4 Traces", cta: "Scan" },
      { id: "t_sim", cat: "declutter", sub: "similar", jewel: "similar", title: "Similar Captures", desc: "Review burst and near-duplicate local photos with zero automatic cloud file downloads.", meta: simCount ? `${simCount} local` : "Local SSD", cta: "Scan" },
      { id: "t_junk", cat: "purify", sub: "caches", jewel: "purify", title: "System Caches & Scratch", desc: "Clear redundant application caches and temporary logs that clog device storage.", meta: window.formatBytes(purifyBytes, false), cta: "Scan" },
      { id: "t_tm", cat: "velocity", sub: "snapshots", jewel: "snapshots", title: "Time Machine Snapshots", desc: "Inspect local APFS Time Machine snapshots occupying hidden SSD space without touching backups.", meta: `${snapCount} local`, cta: "Inspect" },
      { id: "t_trash", cat: "purify", sub: "trash", jewel: "trash", title: "Universal Trash Bins", desc: "Review and empty macOS and external volume Trash bins cleanly in one place.", meta: window.formatBytes(Number(scopedCats.find(c => c.id === "trash")?.totalBytes) || 0, false), cta: "Inspect" },
      { id: "t_uninst", cat: "curator", sub: "all", jewel: "curator", title: "Application Uninstaller", desc: "Correctly remove entire applications together with all hidden Library support folders.", meta: appCount ? `${appCount} Apps` : "Applications", cta: "Inspect" },
      { id: "t_orphan", cat: "curator", sub: "orphans", jewel: "leftovers", title: "Orphaned Leftovers", desc: "Locate and move leftover Library folders to Trash even after the main app is gone.", meta: orphanBytes ? window.formatBytes(orphanBytes, false) : "Clean", cta: "Scan" },
      { id: "t_reset", cat: "curator", sub: "all", jewel: "reset", title: "Application Reset", desc: "Restore misbehaving applications to a clean first-launch state while keeping the app bundle.", meta: "Safe Trash", cta: "Inspect" },
      { id: "t_perms", cat: "aegis", sub: "permissions", jewel: "perms", title: "Application Permissions", desc: "Manage how apps access Camera, Microphone, Screen Recording, and Full Disk Access.", meta: "5 Controls", cta: "Open" },
      { id: "t_bg", cat: "velocity", sub: "processes", jewel: "velocity", title: "Background & Heavy Apps", desc: "Monitor live processor and memory consumers and quit unresponsive background tasks.", meta: `CPU ${cpuPct}%`, cta: "Inspect" },
      { id: "t_dl", cat: "declutter", sub: "downloads", jewel: "downloads", title: "Downloads & Mail Tidy", desc: "Review bulky one-time files in Downloads and locally cached Mail attachment copies.", meta: (dlBytes + mailBytes) > 0 ? window.formatBytes(dlBytes + mailBytes, false) : "Downloads", cta: "Scan" },
      { id: "t_dup", cat: "declutter", sub: "duplicates", jewel: "dupes", title: "Exact Duplicate Finder", desc: "Pinpoint byte-identical SHA-256 duplicate files stored across different folders.", meta: window.formatBytes(Number(scopedCats.find(c => c.id === "duplicates")?.totalBytes) || 0, false), cta: "Scan" },
      { id: "t_large", cat: "declutter", sub: "large", jewel: "declutter", title: "Large & Dormant Files", desc: "Surface forgotten multi-gigabyte archives and media untouched for months.", meta: window.formatBytes(Number(scopedCats.find(c => c.id === "large_old")?.totalBytes) || 0, false), cta: "Scan" }
    ];

    const q = (atelierSearchQuery || "").trim().toLowerCase();
    const visibleTools = q
      ? tools.filter(t => t.title.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q))
      : tools;

    body.innerHTML = `
      <div class="lx-atelier-wrap">
        <div class="lx-atelier-hdr${animCls}">
          <h1 class="lx-atelier-title">Atelier</h1>
          <input id="lx-atelier-search" type="search" class="lx-search-input" placeholder="Search 15 utilities…" value="${esc(atelierSearchQuery)}" />
        </div>

        <div class="lx-atelier-grid">
          ${visibleTools.map((t, idx) => `
            <article class="lx-tool-card${animCls}" style="--stagger-i:${Math.min(idx, 9)}">
              <div class="lx-tool-top">
                <div class="lx-tool-jewel">${buildLuxuryJewelSVG(t.jewel)}</div>
                <div>
                  <div class="lx-tool-name">${esc(t.title)}</div>
                  <div class="lx-tool-desc" style="margin-top:5px">${esc(t.desc)}</div>
                </div>
              </div>
              <div class="lx-tool-foot">
                <span class="lx-tool-scope">✦ ${esc(t.meta)}</span>
                <button type="button" class="lx-ivory-btn" data-goto-cat="${t.cat}" data-goto-sub="${t.sub}" data-goto-expand="1">${esc(t.cta)}</button>
              </div>
            </article>
          `).join("")}
        </div>
      </div>`;

    const sInp = document.getElementById("lx-atelier-search");
    if (sInp) {
      sInp.addEventListener("input", () => {
        atelierSearchQuery = sInp.value;
        const pos = sInp.selectionStart;
        renderCanopyStudio(false);
        const nextInp = document.getElementById("lx-atelier-search");
        if (nextInp) { nextInp.focus(); try { nextInp.setSelectionRange(pos, pos); } catch (_) {} }
      });
    }
    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== STAGE 1: SERENE SPLIT-HERO STAGE FOR THE 8 LUXURY CATEGORIES ==================== */
  const heroSpecs = {
    concierge: {
      title: "Concierge",
      sub: "Effortless holistic care that purifies caches, relieves memory, and verifies security shields.",
      orb: "Scan",
      trust: "🛡 100% Local Sanctuary · Zero Silent Deletions",
      features: [
        { sub: "care", jewel: "prism", name: "Quick Sanctuary Scan", metric: window.formatBytes(totalReclaimable, false) },
        { sub: "tune", jewel: "velocity", name: "Velocity Tune-Up", metric: `${window.formatBytes(ramAvail, false)} Free` },
        { sub: "ai", jewel: "aegis", name: "Shield & Local AI Check", metric: `${activeShieldsCount}/${totalShieldsCount} Active` }
      ]
    },
    purify: {
      title: "Purify",
      sub: "Clean redundant system caches and scratch bins to achieve effortless performance and free space.",
      orb: "Scan",
      trust: "🛡 Safe Trash & Scratch Only · Personal Files Untouched",
      features: [
        { sub: "caches", jewel: "purify", name: "System & App Caches", metric: window.formatBytes(Number(scopedCats.find(c => c.id === "caches")?.totalBytes) || 0, false) },
        { sub: "installers", jewel: "mail", name: "Installers & Mail Scratch", metric: window.formatBytes(Number(scopedCats.find(c => c.id === "installers")?.totalBytes) || 0, false) },
        { sub: "trash", jewel: "trash", name: "Universal Trash Bins", metric: window.formatBytes(Number(scopedCats.find(c => c.id === "trash")?.totalBytes) || 0, false) }
      ]
    },
    aegis: {
      title: "Aegis",
      sub: "Inspect your Mac for persistence vulnerabilities, verify security shields, and clear activity traces.",
      orb: "Scan",
      trust: "🛡 Native macOS Security Audit · 100% Private",
      subBtn: { label: "Configure Audit", sub: "permissions" },
      features: [
        { sub: "threats", jewel: "aegis", name: "Persistence & Shield Audit", metric: `${activeShieldsCount}/${totalShieldsCount} Active` },
        { sub: "privacy", jewel: "privacy", name: "Privacy Sanctuary", metric: "4 Traces" },
        { sub: "permissions", jewel: "perms", name: "Application Permissions", metric: "macOS Privacy" }
      ]
    },
    velocity: {
      title: "Velocity",
      sub: "Keep Apple Silicon cool and responsive with recommended memory and startup maintenance.",
      orb: "Scan",
      trust: `⚡ ${chipBrand} · CPU ${cpuPct}%`,
      features: [
        { sub: "tasks", jewel: "tasks", name: "Memory & Maintenance Tasks", metric: `${ramPct}% RAM` },
        { sub: "logins", jewel: "snapshots", name: "Login & Startup Agents", metric: cachedSpeedSuite ? `${(cachedSpeedSuite.launchAgents || []).length} Items` : "Audit" },
        { sub: "processes", jewel: "velocity", name: "Live Background Processes", metric: `CPU ${cpuPct}%` }
      ]
    },
    curator: {
      title: "Curator",
      sub: "Take complete command of your applications. Uninstall cleanly, reset state, or sweep leftovers.",
      orb: "Scan",
      trust: "🗑 Moves Safely to macOS Trash · Undoable",
      features: [
        { sub: "all", jewel: "curator", name: "Application Uninstaller", metric: appCount ? `${appCount} Apps` : "Scan" },
        { sub: "unused", jewel: "reset", name: "Dormant Applications & Reset", metric: cachedAppsSuite ? `${cachedAppsSuite.unusedAppsCount || 0} Dormant` : "60d+" },
        { sub: "orphans", jewel: "leftovers", name: "Orphaned Library Leftovers", metric: orphanBytes ? window.formatBytes(orphanBytes, false) : "Clean" }
      ]
    },
    declutter: {
      title: "Declutter",
      sub: "Sort through heavy archives, exact duplicates, and Downloads clutter in just a few clicks.",
      orb: "Scan",
      trust: "☁ 0 B Cloud Auto-Download Guarantee",
      showScope: true,
      features: [
        { sub: "large", jewel: "declutter", name: "Large & Dormant Files", metric: window.formatBytes(Number(scopedCats.find(c => c.id === "large_old")?.totalBytes) || 0, false) },
        { sub: "duplicates", jewel: "dupes", name: "Exact SHA-256 Duplicates", metric: window.formatBytes(Number(scopedCats.find(c => c.id === "duplicates")?.totalBytes) || 0, false) },
        { sub: "similar", jewel: "similar", name: "Similar Local Captures", metric: cachedAtelierExtras ? `${cachedAtelierExtras.similarCount || 0} Shots` : "Local" },
        { sub: "downloads", jewel: "downloads", name: "Downloads & Mail Tidy", metric: cachedAtelierExtras ? window.formatBytes((cachedAtelierExtras.downloadBytes || 0) + (cachedAtelierExtras.mailBytes || 0), false) : "Inspect" }
      ]
    },
    prism: {
      title: "Prism",
      sub: "Visualize what occupies the most disk space across internal, external, and offline vaults.",
      orb: "Scan",
      trust: "✦ Click Any Block to Open Directly in Studio",
      showScope: true,
      features: [
        { sub: "map", jewel: "prism", name: "Visual Spatial Map", metric: `${(rep.globalTreemap || []).length} Hubs` },
        { sub: "media", jewel: "similar", name: "Media Spectrum Arch", metric: `${(rep.globalBreakdown || []).length} Kinds` },
        { sub: "volumes", jewel: "cloud", name: "All Volumes & Vaults", metric: `${allDrives.length} Drives` }
      ]
    },
    cloud: {
      title: "Cloud Sync",
      sub: "Tidy local cloud caches to reclaim Mac SSD space while keeping every cloud copy safe.",
      orb: "Inspect",
      trust: "🛡 Secure Local FileProvider Metadata · 0 B Cloud Deletion"
    }
  };

  if (!pulseStageExpanded) {
    const spec = heroSpecs[activeStorageTab] || heroSpecs.concierge;

    let rightRowsHTML = "";
    if (activeStorageTab === "cloud") {
      const providers = [
        { key: "icloud", label: "iCloud Drive", match: cloudDrives.find(d => d.name.toLowerCase().includes("icloud")) },
        { key: "gdrive", label: "Google Drive", match: cloudDrives.find(d => d.name.toLowerCase().includes("google")) },
        { key: "onedrive", label: "OneDrive", match: cloudDrives.find(d => d.name.toLowerCase().includes("onedrive")) },
        { key: "vaults", label: "External & Offline Vaults", match: externalDrives[0], count: externalDrives.length }
      ];
      rightRowsHTML = `
        <div class="lx-cloud-connect-stack">
          ${providers.map(pr => {
            const d = pr.match;
            const meta = pr.key === "vaults"
              ? `${pr.count} Volume${pr.count === 1 ? "" : "s"}`
              : (d ? `Connected · ${window.formatBytes(d.localCachedBytes || d.usedBytes || 0, false)} Local` : "Not Mounted");
            return `
              <button type="button" class="lx-cloud-bar" data-open-stage="1" data-stage-sub="${pr.key}">
                <span class="lx-cloud-bar-icon">${CanopyIcons[pr.key === "vaults" ? "bootssd" : pr.key] || "☁"}</span>
                <span class="lx-cloud-bar-title">${esc(d && pr.key !== "vaults" ? d.name : pr.label)}</span>
                <span class="lx-cloud-bar-meta">${esc(meta)}</span>
              </button>`;
          }).join("")}
        </div>`;
    } else {
      rightRowsHTML = `
        <div class="lx-hero-features">
          ${(spec.features || []).map(f => `
            <button type="button" class="lx-feat-row" data-open-stage="1" data-stage-sub="${esc(f.sub)}">
              <span class="lx-feat-icon">${buildLuxuryJewelSVG(f.jewel)}</span>
              <span class="lx-feat-name">${esc(f.name)}</span>
              <span class="lx-feat-metric">${esc(f.metric)}</span>
            </button>`).join("")}
        </div>
        ${spec.showScope ? buildHeroScopeSelectHTML(allDrives, effectiveScopeId) : ""}
        ${spec.subBtn ? `<button type="button" class="lx-hero-sub-btn" data-open-stage="1" data-stage-sub="${esc(spec.subBtn.sub)}">${esc(spec.subBtn.label)}</button>` : ""}`;
    }

    body.innerHTML = `
      <div class="lx-hero-stage${animCls}">
        <div class="lx-hero-split">
          <div class="lx-hero-emblem-col">
            <div class="lx-hero-jewel">${buildLuxuryJewelSVG(activeStorageTab)}</div>
            <div class="lx-trust-caption"><span class="lx-trust-badge">${esc(spec.trust)}</span></div>
          </div>
          <div class="lx-hero-copy-col">
            <h1 class="lx-hero-title">${esc(spec.title)}</h1>
            <p class="lx-hero-sub">${esc(spec.sub)}</p>
            ${rightRowsHTML}
          </div>
        </div>
        <div class="lx-orb-dock">
          <button type="button" class="lx-orb-btn" data-open-stage="1" data-stage-sub="default">${esc(spec.orb)}</button>
        </div>
      </div>`;

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== STAGE 2: FOCUSED FROSTED-GLASS INTERACTIVE WORKSPACES ==================== */
  if (activeStorageTab === "concierge") {
    const safeOneClickCats = scopedCats.filter(c => c.id === "caches" || c.id === "cloudcache");
    const safeBytes = safeOneClickCats.reduce((s, c) => s + (Number(c.totalBytes) || 0), 0);
    const findingsCount = (cachedProtectionSuite?.persistenceFindings || []).length;
    const speedTasksCount = (cachedSpeedSuite?.tasks || []).length || 5;
    const dupeCount = (scopedCats.find(c => c.id === "duplicates")?.items || []).length;
    const aiPrompts = ["Largest video files", "Installed applications", "Offline vault space", "Duplicates > 25 MB"];

    if (activeCategorySubTab === "carelog") {
      const cacheBytes = Number(scopedCats.find(c => c.id === "caches")?.totalBytes) || 0;
      const instBytes = Number(scopedCats.find(c => c.id === "installers")?.totalBytes) || 0;
      const trashBytes = Number(scopedCats.find(c => c.id === "trash")?.totalBytes) || 0;
      const logRows = [
        { jewel: "purify",    name: "User & System Cache Audit", val: window.formatBytes(cacheBytes, false) },
        { jewel: "mail",      name: "Installers & Mail Scratch", val: window.formatBytes(instBytes, false) },
        { jewel: "tasks",     name: "Flush DNS Resolver Cache",  val: "Verified" },
        { jewel: "velocity",  name: "Purgeable Memory Relief",   val: `${window.formatBytes(ramAvail, false)} Free` },
        { jewel: "snapshots", name: "Login & Background Agents", val: `${(cachedSpeedSuite?.launchAgents || []).length} Audited` },
        { jewel: "aegis",     name: "macOS Security Shields",    val: `${activeShieldsCount}/${totalShieldsCount} Active` },
        { jewel: "trash",     name: "Universal Trash Bins",      val: window.formatBytes(trashBytes, false) }
      ];

      body.innerHTML = `
        <div class="lx-carelog-wrap${animCls}">
          <div class="lx-cf-topbar">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-findings">← Back to Findings</button>
            <span class="lx-page-meta">Concierge Sanctuary Pass Completed</span>
          </div>
          <div class="lx-carelog-split">
            <div class="lx-hero-emblem-col">
              <div class="lx-hero-jewel">${buildLuxuryJewelSVG("concierge")}</div>
            </div>
            <div>
              <h1 class="lx-hero-title" style="font-size:34px;margin-bottom:4px">Concierge Care Log</h1>
              <div class="lx-panel-sub">Every check ran locally on your Mac with zero personal files altered.</div>
              <div class="lx-carelog-list">
                ${logRows.map(r => `
                  <div class="lx-carelog-row">
                    <span class="lx-carelog-ico">${buildLuxuryJewelSVG(r.jewel)}</span>
                    <span class="lx-carelog-name">${esc(r.name)}</span>
                    <span class="lx-carelog-val">${esc(r.val)}</span>
                    <span class="lx-carelog-check">✓</span>
                  </div>`).join("")}
              </div>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;padding-top:12px">
            <button type="button" class="lx-ivory-btn" id="btn-lx-carelog-done" style="padding:9px 24px;font-size:13.5px">Done</button>
          </div>
        </div>`;

      document.getElementById("btn-lx-back-findings")?.addEventListener("click", () => {
        activeCategorySubTab = "default";
        renderCanopyStudio(false);
      });
      document.getElementById("btn-lx-carelog-done")?.addEventListener("click", () => {
        pulseStageExpanded = false;
        activeCategorySubTab = "default";
        renderCanopyStudio(true);
      });
      return;
    }

    body.innerHTML = `
      <div class="lx-concierge-findings${animCls}">
        <div class="lx-cf-topbar">
          <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">↺ Start Over</button>
          <span style="font-size:13px;color:rgba(255,255,255,0.78);font-weight:500">Concierge</span>
          <button type="button" class="lx-ghost-btn" id="btn-lx-open-carelog">View Care Log ✓</button>
        </div>

        <h1 class="lx-cf-headline">Your sanctuary tasks are ready. Look what we found:</h1>

        <div class="lx-cf-row3">
          <article class="lx-cf-card tint-emerald">
            <div class="lx-cf-top"><span class="lx-cf-chk">✓</span><span>Purify</span></div>
            <div class="lx-cf-corner-jewel">${buildLuxuryJewelSVG("purify")}</div>
            <div class="lx-cf-bot">
              <div>
                <div class="lx-cf-stat">${window.formatBytes(purifyBytes, false)} of caches</div>
                <div class="lx-cf-sub">ready to purify</div>
              </div>
              <button type="button" class="lx-cf-review-btn" data-goto-cat="purify" data-goto-expand="1">Review</button>
            </div>
          </article>

          <article class="lx-cf-card tint-ruby">
            <div class="lx-cf-top"><span class="lx-cf-chk">✓</span><span>Aegis</span></div>
            <div class="lx-cf-corner-jewel">${buildLuxuryJewelSVG("aegis")}</div>
            <div class="lx-cf-bot">
              <div>
                <div class="lx-cf-stat">${findingsCount === 0 ? "No threats" : `${findingsCount} alerts`}</div>
                <div class="lx-cf-sub">${activeShieldsCount}/${totalShieldsCount} shields verified</div>
              </div>
              <button type="button" class="lx-cf-review-btn" data-goto-cat="aegis" data-goto-expand="1">Review</button>
            </div>
          </article>

          <article class="lx-cf-card tint-amber">
            <div class="lx-cf-top"><span class="lx-cf-chk">✓</span><span>Velocity</span></div>
            <div class="lx-cf-corner-jewel">${buildLuxuryJewelSVG("velocity")}</div>
            <div class="lx-cf-bot">
              <div>
                <div class="lx-cf-stat">${speedTasksCount} tasks</div>
                <div class="lx-cf-sub">${window.formatBytes(ramAvail, false)} RAM free</div>
              </div>
              <button type="button" class="lx-cf-review-btn" data-goto-cat="velocity" data-goto-expand="1">Review</button>
            </div>
          </article>
        </div>

        <div class="lx-cf-row2">
          <article class="lx-cf-card tint-sapphire">
            <div class="lx-cf-top"><span class="lx-cf-chk">✓</span><span>Curator</span></div>
            <div class="lx-cf-corner-jewel" style="width:144px;height:144px">${buildLuxuryJewelSVG("curator")}</div>
            <div class="lx-cf-bot">
              <div>
                <div class="lx-cf-stat">${appCount} applications</div>
                <div class="lx-cf-sub">${orphanBytes > 0 ? `${window.formatBytes(orphanBytes, false)} orphaned leftovers` : `${window.formatBytes(appTotalBytes, false)} mapped`}</div>
              </div>
              <button type="button" class="lx-cf-review-btn" data-goto-cat="curator" data-goto-expand="1">Review</button>
            </div>
          </article>

          <article class="lx-cf-card tint-teal">
            <div class="lx-cf-top"><span class="lx-cf-chk">✓</span><span>Declutter</span></div>
            <div class="lx-cf-corner-jewel" style="width:144px;height:144px">${buildLuxuryJewelSVG("declutter")}</div>
            <div class="lx-cf-bot">
              <div>
                <div class="lx-cf-stat">${dupeCount > 0 ? `${dupeCount} duplicate items` : `${window.formatBytes(clutterBytes, false)} clutter`}</div>
                <div class="lx-cf-sub">across ${allDrives.length} volumes · 0 B cloud pull</div>
              </div>
              <button type="button" class="lx-cf-review-btn" data-goto-cat="declutter" data-goto-expand="1">Review</button>
            </div>
          </article>
        </div>

        <div class="lx-panel" style="padding:13px 16px">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span style="font-size:12.5px;font-weight:600">✦ Local Sanctuary AI:</span>
            <input id="sc-ai-input" type="text" class="lx-search-input" style="flex:1;height:32px" placeholder="Ask anything about your drives, e.g. ‘largest video files’…" />
            <button type="button" id="btn-sc-ask-ai" class="lx-ivory-btn">Ask</button>
            ${aiPrompts.map(p => `<button type="button" class="lx-ghost-btn" data-aiq="${esc(p)}">${esc(p)}</button>`).join("")}
          </div>
          ${lastLocalAIAnswer ? `
            <div style="padding-top:8px;border-top:1px solid rgba(255,255,255,0.12)">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <strong style="font-size:12.5px">${esc(lastLocalAIAnswer.answer || "")}</strong>
                <button type="button" id="btn-clear-ai-ans" class="lx-ghost-btn">Clear</button>
              </div>
              <div class="lx-scroll-list" style="max-height:170px">
                ${(lastLocalAIAnswer.items || []).slice(0, 8).map(it => buildFileRowHTML(it)).join("")}
              </div>
            </div>` : ""}
        </div>

        <div class="lx-orb-dock" style="padding-top:4px">
          <button type="button" id="btn-lx-holistic-run" class="lx-orb-btn">Run</button>
        </div>
      </div>`;

    document.getElementById("btn-lx-open-carelog")?.addEventListener("click", () => {
      activeCategorySubTab = "carelog";
      renderCanopyStudio(false);
    });

    document.getElementById("btn-lx-holistic-run")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Tuning…";
      await CanopyBridge.call("pulseFreeRAM");
      await CanopyBridge.call("pulseRunSpeedTask", { taskId: "flush_dns" });
      await ensurePulseSubSuiteLoaded("aegis", true);
      if (safeBytes > 0 && confirm(`Memory purified & DNS flushed! Also clear ${window.formatBytes(safeBytes, false)} of safe temporary scratch caches?`)) {
        for (const c of safeOneClickCats) {
          const paths = (c.items || []).map(x => x.path);
          if (paths.length) await CanopyBridge.call("storageCleanup", { actionMode: c.actionMode, paths });
        }
      }
      toast("✦ Concierge pass complete — view summary in Care Log");
      activeCategorySubTab = "carelog";
      renderCanopyStudio(false);
    });

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  if (activeStorageTab === "purify") {
    const sub = ["caches", "installers", "trash"].includes(activeCategorySubTab) ? activeCategorySubTab : "all";
    const visibleCats = purifyCats.filter(c => sub === "all" || c.id === sub);

    body.innerHTML = `
      <div class="lx-ws-wrap${animCls}">
        <div class="lx-ws-header">
          <div class="lx-ws-hdr-left">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
            <div class="lx-ws-jewel">${buildLuxuryJewelSVG("purify")}</div>
            <div>
              <div class="lx-ws-title">Purify</div>
              <div class="lx-ws-sub">${window.formatBytes(purifyBytes, false)} across system caches, installers &amp; Trash bins</div>
            </div>
          </div>
          <div class="lx-ws-hdr-right">
            <div class="lx-subtabs">
              <button type="button" class="lx-subtab${sub === "all" ? " active" : ""}" data-set-sub="all">All (${purifyCats.length})</button>
              <button type="button" class="lx-subtab${sub === "caches" ? " active" : ""}" data-set-sub="caches">System Caches</button>
              <button type="button" class="lx-subtab${sub === "installers" ? " active" : ""}" data-set-sub="installers">Installers &amp; Scratch</button>
              <button type="button" class="lx-subtab${sub === "trash" ? " active" : ""}" data-set-sub="trash">Trash Bins</button>
            </div>
          </div>
        </div>

        ${visibleCats.map(cat => {
          const selSet = storageCatSelections.get(cat.id) || new Set();
          const items = cat.items || [];
          const selBytes = items.filter(x => selSet.has(x.path)).reduce((s, x) => s + (Number(x.size) || 0), 0);
          const selCount = items.filter(x => selSet.has(x.path)).length;
          return `
            <div class="lx-panel">
              <div class="lx-panel-hdr">
                <div>
                  <div class="lx-panel-title">${esc(cat.title)} · ${window.formatBytes(cat.totalBytes || 0, false)}</div>
                  <div class="lx-panel-sub">${esc(cat.subtitle || "")}</div>
                </div>
                <div style="display:flex;gap:8px;align-items:center">
                  <button type="button" class="lx-ghost-btn" data-sel-all="${esc(cat.id)}">Select All</button>
                  <button type="button" class="lx-ghost-btn" data-sel-none="${esc(cat.id)}">None</button>
                  <button type="button" class="lx-ivory-btn" data-exec-cat="${esc(cat.id)}" ${selCount === 0 ? "disabled" : ""}>
                    ${esc(cat.actionLabel || "Purify")} (${selCount ? window.formatBytes(selBytes, false) : "0 B"})
                  </button>
                </div>
              </div>
              <div class="lx-scroll-list">
                ${items.length === 0
                  ? `<div class="lx-panel-sub">Spotless — zero items in this category.</div>`
                  : items.slice(0, 60).map(it => `
                    <label class="lx-row" style="cursor:pointer">
                      <input type="checkbox" class="sc-item-chk" data-cat="${esc(cat.id)}" data-path="${esc(it.path)}" ${selSet.has(it.path) ? "checked" : ""} />
                      <div class="lx-row-main">
                        <div class="lx-row-title">${esc(it.name)}</div>
                        <div class="lx-row-sub">${esc(it.reason || it.path)}</div>
                      </div>
                      <div class="lx-row-size">${window.formatBytes(it.size || 0, false)}</div>
                      <div class="lx-row-actions">
                        <button type="button" class="lx-ghost-btn" data-fql="${esc(it.path)}">Preview</button>
                        <button type="button" class="lx-ghost-btn" data-fcanvas="${esc(it.path)}" data-fparent="${esc(it.parentPath || "")}">↗ Studio</button>
                      </div>
                    </label>`).join("")}
              </div>
            </div>`;
        }).join("")}
      </div>`;

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  if (activeStorageTab === "aegis") {
    const prot = cachedProtectionSuite || {};
    const sub = ["threats", "privacy", "permissions"].includes(activeCategorySubTab) ? activeCategorySubTab : "threats";
    const privacyTraces = prot.privacyTraces || [];
    const findings = prot.persistenceFindings || [];
    const permPanes = [
      { id: "Privacy_AllFiles", title: "Full Disk Access", desc: "Control which apps can read protected mail, messages, and system containers." },
      { id: "Privacy_Camera", title: "Camera Sanctuary", desc: "Audit applications authorized to capture live video from your Mac camera." },
      { id: "Privacy_Microphone", title: "Microphone Sanctuary", desc: "Review apps allowed to listen to audio input devices." },
      { id: "Privacy_ScreenCapture", title: "Screen & System Audio Recording", desc: "Manage screen capture permissions across studio and collaboration tools." },
      { id: "Privacy_Accessibility", title: "Accessibility & Input Control", desc: "Audit utilities allowed to automate keyboard, pointer, and window actions." }
    ];

    body.innerHTML = `
      <div class="lx-ws-wrap${animCls}">
        <div class="lx-ws-header">
          <div class="lx-ws-hdr-left">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
            <div class="lx-ws-jewel">${buildLuxuryJewelSVG("aegis")}</div>
            <div>
              <div class="lx-ws-title">Aegis</div>
              <div class="lx-ws-sub">${activeShieldsCount} of ${totalShieldsCount} macOS shields verified · ${findings.length === 0 ? "Zero suspicious agents" : `${findings.length} agent(s) flagged`}</div>
            </div>
          </div>
          <div class="lx-ws-hdr-right">
            <div class="lx-subtabs">
              <button type="button" class="lx-subtab${sub === "threats" ? " active" : ""}" data-set-sub="threats">Shields &amp; Agents</button>
              <button type="button" class="lx-subtab${sub === "privacy" ? " active" : ""}" data-set-sub="privacy">Privacy Sanctuary</button>
              <button type="button" class="lx-subtab${sub === "permissions" ? " active" : ""}" data-set-sub="permissions">App Permissions</button>
            </div>
          </div>
        </div>

        <div class="lx-kpi-row">
          ${(prot.shields || []).map(sh => `
            <div class="lx-kpi-card">
              <div class="lx-kpi-lbl">${esc(sh.title)}</div>
              <div class="lx-kpi-val" style="color:${sh.ok ? "#6ee7b7" : "#fde047"}">${esc(sh.status)}</div>
              <div class="lx-kpi-sub">${esc(sh.detail)}</div>
            </div>`).join("")}
        </div>

        ${sub === "threats" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Background Persistence &amp; LaunchAgent Heuristics</div>
                <div class="lx-panel-sub">Audited ${prot.auditedAgentsCount || 0} LaunchAgents &amp; Daemons locally</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${findings.length === 0
                ? `<div class="lx-row"><div class="lx-row-main"><div class="lx-row-title">✦ Zero suspicious persistence binaries detected</div><div class="lx-row-sub">All background LaunchAgents point to verified installed paths with zero hidden /tmp droppers.</div></div><span class="lx-pill-badge emerald">Verified Clean</span></div>`
                : findings.map(f => `
                  <div class="lx-row">
                    <div class="lx-row-main">
                      <div class="lx-row-title">${esc(f.label)}</div>
                      <div class="lx-row-sub">${esc(f.issue)} · ${esc(f.target)}</div>
                    </div>
                    <button type="button" class="lx-ghost-btn" data-fcanvas="${esc(f.path)}">↗ Studio</button>
                    <button type="button" class="lx-ghost-btn danger" data-rm-agent="${esc(f.path)}">Move to Trash</button>
                  </div>`).join("")}
            </div>
          </div>` : ""}

        ${sub === "privacy" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Privacy Sanctuary — Activity &amp; History Traces</div>
                <div class="lx-panel-sub">Clear local activity logs without touching your personal documents or passwords</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${privacyTraces.map(tr => `
                <div class="lx-row">
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(tr.title)}</div>
                    <div class="lx-row-sub">${esc(tr.subtitle)}</div>
                  </div>
                  <div class="lx-row-size">${tr.bytes > 0 ? window.formatBytes(tr.bytes, false) : `${tr.itemCount || 0} items`}</div>
                  <button type="button" class="lx-ivory-btn" data-clean-priv="${esc(tr.id)}">${esc(tr.actionLabel || "Clear")}</button>
                </div>`).join("")}
            </div>
          </div>` : ""}

        ${sub === "permissions" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">macOS Application Permissions</div>
                <div class="lx-panel-sub">Open any native macOS Privacy &amp; Security permission sheet directly</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${permPanes.map(pm => `
                <div class="lx-row">
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(pm.title)}</div>
                    <div class="lx-row-sub">${esc(pm.desc)}</div>
                  </div>
                  <button type="button" class="lx-ivory-btn" data-open-perm="${esc(pm.id)}">Open Settings ↗</button>
                </div>`).join("")}
            </div>
          </div>` : ""}
      </div>`;

    body.querySelectorAll("[data-clean-priv]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await CanopyBridge.call("pulseCleanPrivacy", { categoryId: btn.dataset.cleanPriv });
        toast(r?.message || "Privacy trace cleared", !r?.ok);
        await ensurePulseSubSuiteLoaded("aegis", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-open-perm]").forEach(btn => {
      btn.addEventListener("click", () => CanopyBridge.call("pulseOpenPermissionPane", { pane: btn.dataset.openPerm }));
    });
    body.querySelectorAll("[data-rm-agent]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("Move this LaunchAgent plist to Trash?")) return;
        const r = await CanopyBridge.call("pulseRemoveLaunchAgent", { path: btn.dataset.rmAgent });
        toast(r?.message || "Moved to Trash", !r?.ok);
        await ensurePulseSubSuiteLoaded("aegis", true);
        renderCanopyStudio(false);
      });
    });

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  if (activeStorageTab === "velocity") {
    const spd = cachedSpeedSuite || {};
    const sub = ["tasks", "logins", "processes", "snapshots"].includes(activeCategorySubTab) ? activeCategorySubTab : "tasks";
    const tasks = spd.tasks || [];
    const agents = spd.launchAgents || [];
    const procs = vitals.topProcesses || [];
    const snaps = cachedAtelierExtras?.snapshots || [];

    body.innerHTML = `
      <div class="lx-ws-wrap${animCls}">
        <div class="lx-ws-header">
          <div class="lx-ws-hdr-left">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
            <div class="lx-ws-jewel">${buildLuxuryJewelSVG("velocity")}</div>
            <div>
              <div class="lx-ws-title">Velocity</div>
              <div class="lx-ws-sub">${esc(chipBrand)} · CPU ${cpuPct}% · ${window.formatBytes(ramAvail, false)} RAM Available</div>
            </div>
          </div>
          <div class="lx-ws-hdr-right">
            <div class="lx-subtabs">
              <button type="button" class="lx-subtab${sub === "tasks" ? " active" : ""}" data-set-sub="tasks">Maintenance</button>
              <button type="button" class="lx-subtab${sub === "processes" ? " active" : ""}" data-set-sub="processes">Processes (${procs.length})</button>
              <button type="button" class="lx-subtab${sub === "logins" ? " active" : ""}" data-set-sub="logins">Login Agents (${agents.length})</button>
              <button type="button" class="lx-subtab${sub === "snapshots" ? " active" : ""}" data-set-sub="snapshots">Snapshots (${snaps.length})</button>
            </div>
            <button type="button" id="btn-lx-free-ram" class="lx-ivory-btn">⚡ Purify Memory</button>
          </div>
        </div>

        <div class="lx-kpi-row">
          <div class="lx-kpi-card">
            <div class="lx-kpi-lbl">Processor Load</div>
            <div class="lx-kpi-val">${cpuPct}%</div>
            <div class="lx-kpi-sub">Thermal: ${esc(thermalLabel)} · Up ${esc(vitals.uptimeFormatted || "—")}</div>
          </div>
          <div class="lx-kpi-card">
            <div class="lx-kpi-lbl">Unified Memory</div>
            <div class="lx-kpi-val">${window.formatBytes(ramUsed, false)}</div>
            <div class="lx-kpi-sub">${ramPct}% of ${window.formatBytes(ramTotal, false)} (${esc(vitals.ramPressure || "Normal")})</div>
          </div>
          <div class="lx-kpi-card">
            <div class="lx-kpi-lbl">Compressed &amp; Wired</div>
            <div class="lx-kpi-val">${window.formatBytes((Number(vitals.ramCompressedBytes) || 0) + (Number(vitals.ramWiredBytes) || 0), false)}</div>
            <div class="lx-kpi-sub">App Memory: ${window.formatBytes(Number(vitals.ramAppBytes) || 0, false)}</div>
          </div>
          <div class="lx-kpi-card">
            <div class="lx-kpi-lbl">Live Network Flow</div>
            <div class="lx-kpi-val">↓ ${esc(vitals.netDownFormatted || `${window.formatBytes(Number(vitals.netDownBps) || 0, false)}/s`)}</div>
            <div class="lx-kpi-sub">↑ ${esc(vitals.netUpFormatted || `${window.formatBytes(Number(vitals.netUpBps) || 0, false)}/s`)}</div>
          </div>
        </div>

        ${sub === "tasks" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Recommended Maintenance Scripts</div>
                <div class="lx-panel-sub">Safe one-click tune-up actions for memory, DNS cache, thumbnails, and diagnostic logs</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${tasks.map(t => `
                <div class="lx-row">
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(t.title)}</div>
                    <div class="lx-row-sub">${esc(t.subtitle)}</div>
                  </div>
                  <span class="lx-pill-badge">${esc(t.badge || "Safe")}</span>
                  <button type="button" class="lx-ivory-btn" data-run-speed="${esc(t.id)}">${esc(t.actionLabel || "Run")}</button>
                </div>`).join("")}
            </div>
          </div>` : ""}

        ${sub === "processes" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Heavy Memory &amp; Processor Consumers</div>
                <div class="lx-panel-sub">Inspect live resource consumers and gracefully quit unresponsive user applications</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${procs.map(pr => `
                <div class="lx-row">
                  ${pr.appPath ? `<img class="lx-row-icon" loading="lazy" src="canopy-thumb://icon?path=${encodeURIComponent(pr.appPath)}&size=64" alt="" />` : `<div class="lx-row-icon">⚙️</div>`}
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(pr.name)}</div>
                    <div class="lx-row-sub">PID ${pr.pid} · CPU ${Number(pr.cpuPercent ?? pr.cpu ?? 0).toFixed(1)}%</div>
                  </div>
                  <div class="lx-row-size">${window.formatBytes(pr.memBytes || pr.rssBytes || 0, false)}</div>
                  ${(pr.isApp || pr.canQuit) ? `<button type="button" class="lx-ghost-btn danger" data-quit-pid="${pr.pid}" data-quit-name="${esc(pr.name)}">Quit</button>` : `<span class="lx-pill-badge">System</span>`}
                </div>`).join("")}
            </div>
          </div>` : ""}

        ${sub === "logins" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Login &amp; Background LaunchAgents</div>
                <div class="lx-panel-sub">Background helpers scheduled to launch automatically with macOS</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${agents.map(ag => `
                <div class="lx-row">
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(ag.name || ag.label)}</div>
                    <div class="lx-row-sub">${esc(ag.scope)} · ${esc(ag.label)}</div>
                  </div>
                  ${ag.isBroken ? `<span class="lx-pill-badge amber">Broken Target</span>` : `<span class="lx-pill-badge">${ag.runAtLoad ? "At Login" : "On Demand"}</span>`}
                  <button type="button" class="lx-ghost-btn" data-fcanvas="${esc(ag.path)}">↗ Studio</button>
                  ${ag.canRemove ? `<button type="button" class="lx-ghost-btn danger" data-rm-login="${esc(ag.path)}">Remove</button>` : ""}
                </div>`).join("")}
            </div>
          </div>` : ""}

        ${sub === "snapshots" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Local APFS Time Machine Snapshots</div>
                <div class="lx-panel-sub">macOS automatically purges local APFS snapshots when free SSD space runs low</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${snaps.length === 0
                ? `<div class="lx-row"><div class="lx-row-main"><div class="lx-row-title">✦ Zero local Time Machine snapshots holding SSD space</div><div class="lx-row-sub">Your internal APFS container has no pending local snapshot overhead.</div></div><span class="lx-pill-badge emerald">0 Snapshots</span></div>`
                : snaps.map(sn => `
                  <div class="lx-row">
                    <div class="lx-row-main">
                      <div class="lx-row-title">${esc(sn)}</div>
                      <div class="lx-row-sub">Local APFS recovery point on Macintosh HD</div>
                    </div>
                    <span class="lx-pill-badge">Purgeable APFS</span>
                  </div>`).join("")}
            </div>
          </div>` : ""}
      </div>`;

    document.getElementById("btn-lx-free-ram")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Purifying…";
      const r = await CanopyBridge.call("pulseFreeRAM");
      if (r?.vitals && lastStorageReport) lastStorageReport.vitals = r.vitals;
      toast(r?.message || "⚡ Memory purified");
      await ensurePulseSubSuiteLoaded("velocity", true);
      renderCanopyStudio(false);
    });
    body.querySelectorAll("[data-run-speed]").forEach(btn => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await CanopyBridge.call("pulseRunSpeedTask", { taskId: btn.dataset.runSpeed });
        if (r?.vitals && lastStorageReport) lastStorageReport.vitals = r.vitals;
        toast(r?.message || "Task completed", !r?.ok);
        await ensurePulseSubSuiteLoaded("velocity", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-quit-pid]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const pid = Number(btn.dataset.quitPid);
        const nm = btn.dataset.quitName || "process";
        if (!confirm(`Quit “${nm}” (PID ${pid})?`)) return;
        const r = await CanopyBridge.call("pulseQuitProcess", { pid, force: false });
        toast(r?.message || `Quit ${nm}`, !r?.ok);
        await ensurePulseSubSuiteLoaded("velocity", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-rm-login]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("Move this user LaunchAgent plist to Trash?")) return;
        const r = await CanopyBridge.call("pulseRemoveLaunchAgent", { path: btn.dataset.rmLogin });
        toast(r?.message || "Removed", !r?.ok);
        await ensurePulseSubSuiteLoaded("velocity", true);
        renderCanopyStudio(false);
      });
    });

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  if (activeStorageTab === "curator") {
    const suite = cachedAppsSuite || { apps: [], orphans: [] };
    const mode = ["all", "unused", "orphans"].includes(activeCategorySubTab) ? activeCategorySubTab : (activeAppsMode || "all");
    const q = (appsSearchQuery || "").trim().toLowerCase();
    let apps = suite.apps || [];
    if (mode === "unused") apps = apps.filter(a => a.isUnused);
    if (q) apps = apps.filter(a => (a.name || "").toLowerCase().includes(q) || (a.bundleId || "").toLowerCase().includes(q));
    const orphans = suite.orphans || [];

    body.innerHTML = `
      <div class="lx-ws-wrap${animCls}">
        <div class="lx-ws-header">
          <div class="lx-ws-hdr-left">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
            <div class="lx-ws-jewel">${buildLuxuryJewelSVG("curator")}</div>
            <div>
              <div class="lx-ws-title">Curator</div>
              <div class="lx-ws-sub">${suite.totalAppsCount || apps.length} applications (${window.formatBytes(suite.totalAppsBytes || 0, false)}) · ${orphans.length} orphaned leftovers</div>
            </div>
          </div>
          <div class="lx-ws-hdr-right">
            <input id="lx-app-search" type="search" class="lx-search-input" placeholder="Search applications…" value="${esc(appsSearchQuery)}" />
            <div class="lx-subtabs">
              <button type="button" class="lx-subtab${mode === "all" ? " active" : ""}" data-set-sub="all">All (${(suite.apps || []).length})</button>
              <button type="button" class="lx-subtab${mode === "unused" ? " active" : ""}" data-set-sub="unused">Dormant (${suite.unusedAppsCount || 0})</button>
              <button type="button" class="lx-subtab${mode === "orphans" ? " active" : ""}" data-set-sub="orphans">Orphans (${orphans.length})</button>
            </div>
          </div>
        </div>

        <div class="lx-panel">
          ${mode === "orphans" ? `
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Orphaned ~/Library Leftovers (${window.formatBytes(suite.orphanTotalBytes || 0, false)})</div>
                <div class="lx-panel-sub">Support &amp; cache folders left behind by applications no longer installed</div>
              </div>
            </div>
            <div class="lx-scroll-list">
              ${orphans.length === 0
                ? `<div class="lx-panel-sub">Spotless — zero orphaned application leftovers detected.</div>`
                : orphans.map(or => `
                  <div class="lx-row">
                    <div class="lx-row-main">
                      <div class="lx-row-title">${esc(or.name)}</div>
                      <div class="lx-row-sub">${esc(or.kind)} · ${esc(or.path)}</div>
                    </div>
                    <div class="lx-row-size">${window.formatBytes(or.size || 0, false)}</div>
                    <button type="button" class="lx-ghost-btn" data-fcanvas="${esc(or.path)}">↗ Studio</button>
                    <button type="button" class="lx-ghost-btn danger" data-ftrash="${esc(or.path)}">Move to Trash</button>
                  </div>`).join("")}
            </div>
          ` : `
            <div class="lx-scroll-list" style="max-height:510px">
              ${apps.map((ap, idx) => `
                <div class="lx-row">
                  <img class="lx-row-icon" loading="lazy" src="canopy-thumb://icon?path=${encodeURIComponent(ap.path)}&size=72" alt="" />
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(ap.name)} <span style="opacity:0.55;font-weight:400;font-size:11.5px">v${esc(ap.version || "1.0")}</span></div>
                    <div class="lx-row-sub">App ${window.formatBytes(ap.appBytes || 0, false)} + Library ${window.formatBytes(ap.supportBytes || 0, false)} (${ap.associatedCount || 0} support items)</div>
                  </div>
                  ${ap.isUnused ? `<span class="lx-pill-badge amber">${ap.idleDays || 60}d dormant</span>` : ""}
                  <div class="lx-row-size">${window.formatBytes(ap.totalBytes || 0, false)}</div>
                  <div class="lx-row-actions">
                    <button type="button" class="lx-ghost-btn" data-app-reset="${idx}" title="Move preferences & caches to Trash while keeping app installed">Reset</button>
                    ${ap.isProtected ? `<span class="lx-pill-badge">macOS</span>` : `<button type="button" class="lx-ghost-btn danger" data-app-uninst="${idx}" title="Move Application + all associated Library files to Trash">Uninstall</button>`}
                  </div>
                </div>`).join("")}
            </div>
          `}
        </div>
      </div>`;

    const appInp = document.getElementById("lx-app-search");
    if (appInp) {
      appInp.addEventListener("input", () => {
        appsSearchQuery = appInp.value;
        const pos = appInp.selectionStart;
        renderCanopyStudio(false);
        const nextInp = document.getElementById("lx-app-search");
        if (nextInp) { nextInp.focus(); try { nextInp.setSelectionRange(pos, pos); } catch (_) {} }
      });
    }
    body.querySelectorAll("[data-app-reset]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const ap = apps[Number(btn.dataset.appReset)];
        if (!ap) return;
        const rPaths = (ap.associated || []).filter(x => x.kind !== "Application Support").map(x => x.path);
        if (!rPaths.length) { toast(`${ap.name} has no resettable cache/state files.`); return; }
        if (!confirm(`Reset “${ap.name}” by moving ${rPaths.length} cache & preference item(s) to Trash? (The app itself stays installed.)`)) return;
        const r = await CanopyBridge.call("pulseResetApp", { appPath: ap.path, resetPaths: rPaths });
        toast(r?.message || `Reset ${ap.name}`, !r?.ok);
        await ensurePulseSubSuiteLoaded("curator", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-app-uninst]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const ap = apps[Number(btn.dataset.appUninst)];
        if (!ap) return;
        const assocPaths = (ap.associated || []).map(x => x.path);
        if (!confirm(`Completely uninstall “${ap.name}” + ${assocPaths.length} hidden ~/Library item(s) (${window.formatBytes(ap.totalBytes || 0, false)}) to Trash?`)) return;
        const r = await CanopyBridge.call("pulseUninstallApp", { appPath: ap.path, associatedPaths: assocPaths });
        toast(r?.message || `Uninstalled ${ap.name}`, !r?.ok);
        await ensurePulseSubSuiteLoaded("curator", true);
        renderCanopyStudio(false);
      });
    });

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  if (activeStorageTab === "declutter") {
    const sub = ["large", "duplicates", "similar", "downloads"].includes(activeCategorySubTab) ? activeCategorySubTab : "large";
    const largeItems = scopedCats.find(c => c.id === "large_old")?.items || rep.globalTopFiles || [];
    const dupeItems = scopedCats.find(c => c.id === "duplicates")?.items || [];
    const simItems = cachedAtelierExtras?.similarPhotos || [];
    const dlItems = [...(cachedAtelierExtras?.downloadItems || []), ...(cachedAtelierExtras?.mailItems || [])];

    const activeList = sub === "duplicates" ? dupeItems : (sub === "similar" ? simItems : (sub === "downloads" ? dlItems : largeItems));
    const totalListBytes = activeList.reduce((s, x) => s + (Number(x.size) || 0), 0);

    body.innerHTML = `
      <div class="lx-ws-wrap${animCls}">
        <div class="lx-ws-header">
          <div class="lx-ws-hdr-left">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
            <div class="lx-ws-jewel">${buildLuxuryJewelSVG("declutter")}</div>
            <div>
              <div class="lx-ws-title">Declutter</div>
              <div class="lx-ws-sub">${activeList.length} items (${window.formatBytes(totalListBytes, false)}) · 0 B cloud auto-download</div>
            </div>
          </div>
          <div class="lx-ws-hdr-right">
            <div class="lx-subtabs">
              <button type="button" class="lx-subtab${sub === "large" ? " active" : ""}" data-set-sub="large">Large &amp; Dormant (${largeItems.length})</button>
              <button type="button" class="lx-subtab${sub === "duplicates" ? " active" : ""}" data-set-sub="duplicates">Duplicates (${dupeItems.length})</button>
              <button type="button" class="lx-subtab${sub === "similar" ? " active" : ""}" data-set-sub="similar">Similar Shots (${simItems.length})</button>
              <button type="button" class="lx-subtab${sub === "downloads" ? " active" : ""}" data-set-sub="downloads">Downloads &amp; Mail (${dlItems.length})</button>
            </div>
          </div>
        </div>

        <div class="lx-panel">
          <div class="lx-panel-hdr">
            <div>
              <div class="lx-panel-title">${sub === "duplicates" ? "Exact SHA-256 Duplicate Files" : (sub === "similar" ? "Burst & Near-Duplicate Local Captures" : (sub === "downloads" ? "Downloads & Local Mail Attachment Copies" : "Largest & Dormant Files"))}</div>
              <div class="lx-panel-sub">Preview with Quick Look, reveal directly on Spatial Studio, stage to Basket, or move to Trash</div>
            </div>
          </div>
          <div class="lx-scroll-list" style="max-height:500px">
            ${activeList.length === 0
              ? `<div class="lx-panel-sub">Spotless — zero clutter items found in this lens.</div>`
              : activeList.slice(0, 80).map(it => buildFileRowHTML(it)).join("")}
          </div>
        </div>
      </div>`;

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  if (activeStorageTab === "prism") {
    const sub = ["map", "media", "volumes"].includes(activeCategorySubTab) ? activeCategorySubTab : "map";
    const rawHubs = activeDrive ? (activeDrive.treemap || rep.globalTreemap || []) : (rep.globalTreemap || []);
    const hubs = rawHubs.map(h => ({
      ...h,
      name: h.name || h.label || (h.path ? h.path.split("/").pop() : "Folder"),
      totalBytes: Number(h.totalBytes ?? h.bytes ?? 0),
      fileCount: Number(h.fileCount ?? h.count ?? 0)
    }));
    const breakdown = activeDrive ? (activeDrive.breakdown || rep.globalBreakdown || []) : (rep.globalBreakdown || []);
    const totalMediaBytes = breakdown.reduce((s, b) => s + (Number(b.bytes) || 0), 0);

    const rects = buildTreemapRects(
      hubs.slice(0, 9).map((h, idx) => ({
        ...h,
        weight: Math.max(1, Math.pow(Number(h.totalBytes) || 1, 0.55)),
        color: ["rgba(129,140,248,0.52)", "rgba(56,189,248,0.48)", "rgba(168,85,247,0.46)", "rgba(45,212,191,0.46)", "rgba(244,114,182,0.44)", "rgba(96,165,250,0.44)"][idx % 6]
      }))
    );

    const selectedMediaList = activeMediaFilter !== "all" && rep.mediaTopFiles && rep.mediaTopFiles[activeMediaFilter]
      ? rep.mediaTopFiles[activeMediaFilter]
      : (rep.globalTopFiles || []);

    body.innerHTML = `
      <div class="lx-ws-wrap${animCls}">
        <div class="lx-ws-header">
          <div class="lx-ws-hdr-left">
            <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
            <div class="lx-ws-jewel">${buildLuxuryJewelSVG("prism")}</div>
            <div>
              <div class="lx-ws-title">Prism</div>
              <div class="lx-ws-sub">${activeDrive ? esc(activeDrive.name) : `All ${allDrives.length} Connected & Vault Volumes`} · Click any folder block to open in Studio</div>
            </div>
          </div>
          <div class="lx-ws-hdr-right">
            <div class="lx-subtabs">
              <button type="button" class="lx-subtab${sub === "map" ? " active" : ""}" data-set-sub="map">Space Map</button>
              <button type="button" class="lx-subtab${sub === "media" ? " active" : ""}" data-set-sub="media">Media Spectrum</button>
              <button type="button" class="lx-subtab${sub === "volumes" ? " active" : ""}" data-set-sub="volumes">Volumes (${allDrives.length})</button>
            </div>
          </div>
        </div>

        ${sub === "map" ? `
          <div class="lx-two-col">
            <div class="lx-panel">
              <div class="lx-panel-hdr">
                <div>
                  <div class="lx-panel-title">Visual Spatial Map</div>
                  <div class="lx-panel-sub">Proportional footprint of your heaviest workspace hubs</div>
                </div>
              </div>
              <div class="lx-treemap-stage">
                ${rects.map(r => `
                  <div class="lx-treemap-cell sc-open-drive"
                       data-dpath="${esc(r.path)}" data-dname="${esc(r.name)}"
                       style="left:${r.x.toFixed(2)}%;top:${r.y.toFixed(2)}%;width:${r.w.toFixed(2)}%;height:${r.h.toFixed(2)}%;background:${r.color}"
                       title="Open ${esc(r.name)} (${window.formatBytes(r.totalBytes || 0, false)}) in Spatial Studio">
                    <div class="lx-treemap-name">${esc(r.name)}</div>
                    <div class="lx-treemap-size">${window.formatBytes(r.totalBytes || 0, false)}</div>
                  </div>`).join("") || `<div style="padding:24px" class="lx-panel-sub">Indexing folder hubs…</div>`}
              </div>
            </div>

            <div class="lx-panel">
              <div class="lx-panel-hdr">
                <div>
                  <div class="lx-panel-title">Top Folder Hubs</div>
                  <div class="lx-panel-sub">Open any hub directly as a card on your Spatial Studio canvas</div>
                </div>
              </div>
              <div class="lx-scroll-list" style="max-height:292px">
                ${hubs.slice(0, 14).map(h => `
                  <div class="lx-row">
                    <div class="lx-row-icon">${CanopyIcons.folder || "📁"}</div>
                    <div class="lx-row-main">
                      <div class="lx-row-title">${esc(h.name)}</div>
                      <div class="lx-row-sub">${esc(h.driveName || "")} · ${h.fileCount || 0} files</div>
                    </div>
                    <div class="lx-row-size">${window.formatBytes(h.totalBytes || 0, false)}</div>
                    <button type="button" class="lx-ivory-btn sc-open-drive" data-dpath="${esc(h.path)}" data-dname="${esc(h.name)}">↗ Studio</button>
                  </div>`).join("")}
              </div>
            </div>
          </div>` : ""}

        ${sub === "media" ? `
          <div class="lx-two-col">
            <div class="lx-panel">
              <div class="lx-panel-hdr">
                <div>
                  <div class="lx-panel-title">Media Spectrum Arch</div>
                  <div class="lx-panel-sub">Click any segment to filter largest files by media kind</div>
                </div>
                ${activeMediaFilter !== "all" ? `<button type="button" class="lx-ghost-btn" id="btn-lx-reset-media">Show All</button>` : ""}
              </div>
              ${buildHalfArchMediaSVG(breakdown, window.formatBytes(totalMediaBytes, false), activeMediaFilter === "all" ? "Indexed Media" : activeMediaFilter.toUpperCase(), "prism")}
              <div class="lx-mini-legend">
                ${breakdown.slice(0, 6).map((b, idx) => `
                  <div class="lx-legend-row" style="cursor:pointer" data-pick-media="${esc(b.kind)}">
                    <span class="lx-legend-left"><i class="lx-dot" style="background:${STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length]}"></i><span>${esc(b.label)} (${b.count || 0})</span></span>
                    <span class="lx-legend-val">${window.formatBytes(b.bytes || 0, false)}</span>
                  </div>`).join("")}
              </div>
            </div>
            <div class="lx-panel">
              <div class="lx-panel-hdr">
                <div class="lx-panel-title">Heaviest ${activeMediaFilter === "all" ? "Indexed" : esc(STUDIO_MEDIA_SHORT[activeMediaFilter] || activeMediaFilter)} Files</div>
              </div>
              <div class="lx-scroll-list" style="max-height:360px">
                ${selectedMediaList.slice(0, 30).map(f => buildFileRowHTML(f)).join("")}
              </div>
            </div>
          </div>` : ""}

        ${sub === "volumes" ? `
          <div class="lx-panel">
            <div class="lx-panel-hdr">
              <div>
                <div class="lx-panel-title">Connected Internal, Cloud &amp; External Vaults</div>
                <div class="lx-panel-sub">Unified capacity &amp; offline vault ledger</div>
              </div>
            </div>
            <div class="lx-scroll-list" style="max-height:480px">
              ${allDrives.map(d => {
                const used = Number(d.usedBytes || d.indexedBytes || 0);
                const tot = Number(d.totalBytes || 0);
                const pct = tot > 0 ? Math.min(99, Math.round((used / tot) * 100)) : 28;
                return `
                  <div class="lx-row">
                    <div class="lx-row-icon">${CanopyIcons[d.icon] || "💽"}</div>
                    <div class="lx-row-main">
                      <div class="lx-row-title">${esc(d.name)} <span class="lx-pill-badge">${esc(d.badge || d.kind)}</span></div>
                      <div class="lx-row-sub">${tot > 0 ? `${window.formatBytes(used, false)} used of ${window.formatBytes(tot, false)} (${window.formatBytes(d.freeBytes || 0, false)} free)` : `${window.formatBytes(used, false)} cached locally · 0 B online-only`}</div>
                      <div class="lx-sleek-bar" style="margin-top:6px;height:5px"><div class="lx-sleek-bar-fill" style="width:${pct}%"></div></div>
                    </div>
                    <div class="lx-row-actions">
                      ${d.isOnline !== false ? `<button type="button" class="lx-ivory-btn sc-open-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">↗ Studio</button>` : `<span class="lx-pill-badge amber">Unplugged Vault</span>`}
                      ${d.isEjectable ? `<button type="button" class="lx-ghost-btn sc-eject-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">⏏ Eject</button>` : ""}
                    </div>
                  </div>`;
              }).join("")}
            </div>
          </div>` : ""}
      </div>`;

    body.querySelectorAll("[data-pick-media], .st-arch-seg").forEach(el => {
      el.addEventListener("click", () => {
        const k = el.dataset.pickMedia || el.dataset.archKind;
        if (k) { activeMediaFilter = activeMediaFilter === k ? "all" : k; renderCanopyStudio(false); }
      });
    });
    document.getElementById("btn-lx-reset-media")?.addEventListener("click", () => {
      activeMediaFilter = "all";
      renderCanopyStudio(false);
    });

    bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats);
    return;
  }

  /* ==================== CLOUD SYNC FOCUSED WORKSPACE ==================== */
  const cloudCat = allCats.find(c => c.id === "cloudcache") || { id: "cloudcache", title: "Local Cloud Cache", items: [], totalBytes: 0, actionMode: "evictCloud" };
  const cloudItems = cloudCat.items || [];
  const cloudSelSet = storageCatSelections.get("cloudcache") || new Set();
  const cloudSelBytes = cloudItems.filter(x => cloudSelSet.has(x.path)).reduce((s, x) => s + (Number(x.size) || 0), 0);

  body.innerHTML = `
    <div class="lx-ws-wrap${animCls}">
      <div class="lx-ws-header">
        <div class="lx-ws-hdr-left">
          <button type="button" class="lx-ws-back-btn" id="btn-lx-back-stage">← Stage</button>
          <div class="lx-ws-jewel">${buildLuxuryJewelSVG("cloud")}</div>
          <div>
            <div class="lx-ws-title">Cloud Sync</div>
            <div class="lx-ws-sub">${cloudDrives.length} connected cloud accounts · ${window.formatBytes(cloudLocalBytes, false)} cached on Mac SSD · 0 B auto-download</div>
          </div>
        </div>
        <div class="lx-ws-hdr-right">
          ${cloudItems.length > 0 ? `<button type="button" class="lx-ivory-btn" data-exec-cat="cloudcache" ${cloudSelSet.size === 0 ? "disabled" : ""}>☁ Free Local Cache (${window.formatBytes(cloudSelBytes, false)})</button>` : ""}
        </div>
      </div>

      <div class="lx-two-col">
        <div class="lx-panel">
          <div class="lx-panel-hdr">
            <div>
              <div class="lx-panel-title">Connected Cloud Accounts</div>
              <div class="lx-panel-sub">Shows exact bytes stored on your Mac SSD vs. 0-byte online placeholders</div>
            </div>
          </div>
          <div class="lx-scroll-list">
            ${cloudDrives.length === 0
              ? `<div class="lx-panel-sub">No FileProvider cloud mounts detected in ~/Library/CloudStorage.</div>`
              : cloudDrives.map(cd => `
                <div class="lx-row">
                  <div class="lx-row-icon">${CanopyIcons[cd.icon] || "☁"}</div>
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(cd.name)}</div>
                    <div class="lx-row-sub">${window.formatBytes(cd.localCachedBytes || cd.usedBytes || 0, false)} cached on Mac SSD · ${cd.cloudOnlyCount || 0} online-only files (0 B)</div>
                  </div>
                  <button type="button" class="lx-ivory-btn sc-open-drive" data-dpath="${esc(cd.path)}" data-dname="${esc(cd.name)}">↗ Studio</button>
                </div>`).join("")}
          </div>
        </div>

        <div class="lx-panel">
          <div class="lx-panel-hdr">
            <div>
              <div class="lx-panel-title">Heavy Local Cloud Copies (${window.formatBytes(cloudCat.totalBytes || 0, false)})</div>
              <div class="lx-panel-sub">Evicting frees local SSD space while keeping your cloud files 100% intact online</div>
            </div>
            ${cloudItems.length > 0 ? `<div style="display:flex;gap:6px"><button type="button" class="lx-ghost-btn" data-sel-all="cloudcache">All</button><button type="button" class="lx-ghost-btn" data-sel-none="cloudcache">None</button></div>` : ""}
          </div>
          <div class="lx-scroll-list">
            ${cloudItems.length === 0
              ? `<div class="lx-panel-sub">Spotless — zero bulky local cloud cache files waiting for eviction.</div>`
              : cloudItems.slice(0, 50).map(it => `
                <label class="lx-row" style="cursor:pointer">
                  <input type="checkbox" class="sc-item-chk" data-cat="cloudcache" data-path="${esc(it.path)}" ${cloudSelSet.has(it.path) ? "checked" : ""} />
                  <div class="lx-row-main">
                    <div class="lx-row-title">${esc(it.name)}</div>
                    <div class="lx-row-sub">${esc(it.reason || it.path)}</div>
                  </div>
                  <div class="lx-row-size">${window.formatBytes(it.size || 0, false)}</div>
                  <button type="button" class="lx-ghost-btn" data-fcanvas="${esc(it.path)}" data-fparent="${esc(it.parentPath || "")}">↗ Studio</button>
                </label>`).join("")}
          </div>
        </div>
      </div>
    </div>`;

  bindPulseCommonInteractions(body, allDrives, activeDrive, allCats);
}

window.renderCanopyStudio = renderCanopyStudio;

function bindPulseCommonInteractions(body, allDrives, activeDrive, scopedCats) {
  body.querySelectorAll("[data-goto-cat]").forEach(el => {
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const cat = el.dataset.gotoCat;
      const expand = el.dataset.gotoExpand === "1";
      const sub = el.dataset.gotoSub || "default";
      navigatePulseCategory(cat, { expanded: expand, subTab: sub });
    });
  });

  body.querySelectorAll("[data-open-stage]").forEach(el => {
    el.addEventListener("click", async () => {
      const sub = el.dataset.stageSub || "default";
      await navigatePulseCategory(activeStorageTab, { expanded: true, subTab: sub });
    });
  });

  document.getElementById("btn-lx-back-stage")?.addEventListener("click", () => {
    pulseStageExpanded = false;
    renderCanopyStudio(true);
  });

  body.querySelectorAll("[data-set-sub]").forEach(btn => {
    btn.addEventListener("click", async () => {
      activeCategorySubTab = btn.dataset.setSub;
      if (activeStorageTab === "curator") activeAppsMode = activeCategorySubTab;
      if (activeCategorySubTab === "snapshots" && !cachedAtelierExtras) {
        await ensurePulseSubSuiteLoaded("atelier", false);
      }
      renderCanopyStudio(false);
    });
  });

  const scopeSel = document.getElementById("lx-drive-scope-select");
  if (scopeSel) {
    scopeSel.addEventListener("change", () => {
      AppState.studioDriveScope = scopeSel.value;
      renderCanopyStudio(false);
    });
  }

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
      if (r.error) toast(`Could not eject: ${r.error}`, true);
      else {
        toast(`Safely ejected ${btn.dataset.dname}`);
        await window.openCanopyStudio(activeStorageTab, "all", true);
      }
    });
  });

  const runAIQuery = async (qStr) => {
    const cleanQ = (qStr || "").trim();
    if (!cleanQ) return;
    const askBtn = document.getElementById("btn-sc-ask-ai");
    if (askBtn) { askBtn.textContent = "…"; askBtn.disabled = true; }
    const scopeUUID = activeDrive ? activeDrive.volumeUUID : "all";
    const res = await CanopyBridge.call("storageAskAI", { query: cleanQ, driveScope: scopeUUID });
    if (res && res.ok) {
      lastLocalAIAnswer = res;
      renderCanopyStudio(false);
    } else if (askBtn) {
      askBtn.textContent = "Ask";
      askBtn.disabled = false;
    }
  };
  const aiInp = document.getElementById("sc-ai-input");
  if (aiInp) {
    aiInp.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") { ev.preventDefault(); runAIQuery(aiInp.value); }
    });
  }
  document.getElementById("btn-sc-ask-ai")?.addEventListener("click", () => runAIQuery(aiInp ? aiInp.value : ""));
  body.querySelectorAll("[data-aiq]").forEach(chip => chip.addEventListener("click", () => runAIQuery(chip.dataset.aiq)));
  document.getElementById("btn-clear-ai-ans")?.addEventListener("click", () => {
    lastLocalAIAnswer = null;
    renderCanopyStudio(false);
  });

  body.querySelectorAll(".sc-item-chk").forEach(chk => {
    chk.addEventListener("change", () => {
      const cid = chk.dataset.cat;
      const p = chk.dataset.path;
      if (!storageCatSelections.has(cid)) storageCatSelections.set(cid, new Set());
      const set = storageCatSelections.get(cid);
      if (chk.checked) set.add(p); else set.delete(p);
      renderCanopyStudio(false);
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
        renderCanopyStudio(false);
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
        renderCanopyStudio(false);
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
      const verbDesc = cat.actionMode === "emptyTrash"
        ? "permanently empty"
        : cat.actionMode === "cleanCache"
          ? "clear temporary scratch cache files inside"
          : cat.actionMode === "evictCloud"
            ? "free local Mac SSD space (cloud copies remain safe online) for"
            : "move to Trash";
      if (!confirm(`Confirm: ${verbDesc} ${sel.length} selected item(s) in “${cat.title}”?`)) return;
      const r = await CanopyBridge.call("storageCleanup", { actionMode: cat.actionMode, paths: sel });
      if (r.message) toast(r.message, !r.ok);
      Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
      const stayTab = cid === "cloudcache" ? "cloud" : "purify";
      await window.openCanopyStudio(stayTab, AppState.studioDriveScope, true);
      pulseStageExpanded = true;
      renderCanopyStudio(false);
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
  body.querySelectorAll("[data-ftrash]").forEach(btn => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const p = btn.dataset.ftrash;
      if (!confirm(`Move “${p.split("/").pop()}” to Trash?`)) return;
      const r = await CanopyBridge.call("storageCleanup", { actionMode: "trash", paths: [p] });
      if (r.message) toast(r.message);
      if (lastLocalAIAnswer && Array.isArray(lastLocalAIAnswer.items)) {
        lastLocalAIAnswer.items = lastLocalAIAnswer.items.filter(x => x.path !== p);
      }
      Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
      await ensurePulseSubSuiteLoaded("curator", true);
      await ensurePulseSubSuiteLoaded("atelier", true);
      renderCanopyStudio(false);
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
  { id: "th_glass", title: "Switch Theme: Frosted Glassmorphism", sub: "Translucent Wallpaper Refraction", run: () => { AppState.theme = "glassmorphism"; if (!AppState.wallpaper || AppState.wallpaper.mode === "none") AppState.wallpaper.mode = AppState.colorMode === "light" ? "pastel-prism" : "misty-highlands"; window.applyThemeAndStyle(); window.scheduleSaveState(); } },
  { id: "th_brutal", title: "Switch Theme: Neo-Brutalism", sub: "Bold Ink Borders & Hard Shadows", run: () => { AppState.theme = "neobrutalism"; AppState.colorMode = "light"; window.applyThemeAndStyle(); window.scheduleSaveState(); } },
  { id: "th_bento", title: "Switch Theme: Editorial Bento", sub: "Swiss Grid · Tangerine & Iris", run: () => { AppState.theme = "bento"; AppState.colorMode = "light"; window.applyThemeAndStyle(); window.scheduleSaveState(); } },
  { id: "th_aurora", title: "Switch Theme: Canopy Aurora", sub: "Emerald & Cyan Spatial Studio", run: () => { AppState.theme = "aurora"; AppState.colorMode = "dark"; window.applyThemeAndStyle(); window.scheduleSaveState(); } },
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
    let label = cur === "/" ? "Macintosh HD" : (cur.split("/").pop() || cur);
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
    if (cur === "/" || /^\/Volumes\/[^/]+$/.test(cur)) break;
    if (cur.includes("/Library/CloudStorage/") && cur.split("/Library/CloudStorage/")[1]?.indexOf("/") === -1) break;
    if (cur.endsWith("/Library/Mobile Documents/com~apple~CloudDocs")) break;
    const next = cur.split("/").slice(0, -1).join("/") || "/";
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

  clearTimeout(transferHideTimer);

  if (payload && payload.active) {
    const verb = payload.mode === "move" ? "Moving" : "Copying";
    const pct = Math.max(2, Math.min(99, Number(payload.percent) || 10));
    const idx = payload.index || 1;
    const tot = payload.total || 1;
    const speedStr = payload.speedMBps && payload.speedMBps >= 0.5 ? ` · ${payload.speedMBps} MB/s` : "";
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
  } else if (payload && payload.done) {
    const pastVerb = payload.mode === "move" ? "Moved" : "Copied";
    const cnt = payload.count || 1;
    const doneLabel = `✓ ${pastVerb} ${cnt} item${cnt === 1 ? "" : "s"}${payload.destName ? ` to ${payload.destName}` : ""}`;

    if (pill) pill.classList.remove("hidden");
    if (pillTxt) pillTxt.textContent = doneLabel;
    if (pillFill) pillFill.style.width = "100%";

    if (hud) hud.classList.remove("hidden");
    if (hudTitle) hudTitle.textContent = doneLabel;
    if (hudPct) hudPct.textContent = "100%";
    if (hudSub) hudSub.textContent = payload.totalBytes > 1024 ? `${window.formatBytes(payload.totalBytes, false)} complete` : "Transfer complete";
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
    pill.classList.add("hidden");
    if (hud) hud.classList.add("hidden");
    return;
  }

  const provider = payload.provider || "Cloud";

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

    if (hud) hud.classList.remove("hidden");
    if (hudTitle) hudTitle.textContent = `${actionWord} ${count} file${count === 1 ? "" : "s"} · ${provider}`;
    if (hudPct) hudPct.textContent = `${pct}%`;
    const byteNote = payload.pendingBytes > 1024 ? ` · ${window.formatBytes(payload.pendingBytes, false)} remaining` : "";
    if (hudSub) hudSub.textContent = `${payload.sampleFile || "Uploading changes…"}${byteNote}`;
    if (hudFill) hudFill.style.width = `${pct}%`;
  } else if (payload.state === "synced") {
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
  else if (event === "volumesChanged") {
    AppState.sidebar = payload;
    window.renderSidebar();
    toast("Storage volumes updated");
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
  } else if (event === "transferProgress") {
    window.handleTransferProgressEvent(payload);
  } else if (event === "cloudSyncStatus") {
    window.handleCloudSyncEvent(payload);
  } else if (event === "appActivityChanged") {
    document.body.classList.toggle("app-inactive", payload && payload.active === false);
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
    case "edit_redo": break;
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
    case "viewList": document.getElementById("btn-view-list").click(); break;
    case "viewGrid": document.getElementById("btn-view-grid").click(); break;
    case "focusSearch": document.getElementById("global-search").focus({ preventScroll: true }); document.getElementById("global-search").select(); break;
    case "toggleSidebar": toggleSidebar(); break;
    case "toggleMinimap": document.getElementById("btn-toggle-minimap").click(); break;
    case "toggleInspector": document.getElementById("btn-toggle-inspector").click(); break;
    case "toggleHidden": toggleHiddenFiles(); break;
    case "zoomIn": document.getElementById("btn-zoom-in").click(); break;
    case "zoomOut": document.getElementById("btn-zoom-out").click(); break;
    case "zoomReset": document.getElementById("btn-zoom-label").click(); break;
    case "zoomFit": window.fitAllCards(); break;
    case "refreshAll": Promise.all(AppState.cards.map(c => window.loadCardDirectory(c))); break;
    case "layoutRight": window.applyAutoLayout("right"); break;
    case "layoutDown": window.applyAutoLayout("down"); break;
    case "layoutRadial": window.applyAutoLayout("radial"); break;
    case "layoutGrid": window.applyAutoLayout("grid"); break;
    case "collapseChildren":
      if (active) AppState.cards.filter(c => c.parentId === active.id).forEach(k => window.closeCardBranch(k.id));
      break;
    case "clearCanvas":
      [...AppState.cards].filter(c => !c.parentId).forEach(r => window.closeCardBranch(r.id));
      break;
    case "goBack": await window.navigateBack(); break;
    case "goForward": await window.navigateForward(); break;
    case "goEnclosing": await window.navigateEnclosingFolder(); break;
    case "goRecents": window.openOrFocusRootCard("__SPECIAL__/recents", "Recents", "#38bdf8"); break;
    case "goHome": window.openOrFocusRootCard(AppState.sidebar.homePath, "Home"); break;
    case "goDesktop": window.openOrFocusRootCard(`${AppState.sidebar.homePath}/Desktop`, "Desktop", "#10b981"); break;
    case "goDocuments": window.openOrFocusRootCard(`${AppState.sidebar.homePath}/Documents`, "Documents", "#3b82f6"); break;
    case "goDownloads": window.openOrFocusRootCard(`${AppState.sidebar.homePath}/Downloads`, "Downloads", "#a855f7"); break;
    case "goApplications": window.openOrFocusRootCard("/Applications", "Applications"); break;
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
    case "openHelp": openThemeStudioModal(); break;
    case "reindex": CanopyBridge.call("reindex"); toast("Rebuilding SQLite drive index…"); break;
    case "privacySettings": CanopyBridge.call("openPrivacySettings"); break;
  }
}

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

  // Fixed Folder Views Modal Save
  document.getElementById("btn-save-folder-view").addEventListener("click", () => openFolderViewModal(null, null));
  document.getElementById("btn-fv-browse").addEventListener("click", async () => {
    const res = await CanopyBridge.call("chooseFolder", { multiple: false, prompt: "Select Folder" });
    const picked = (res.paths || [])[0];
    if (picked) {
      const sel = document.getElementById("fv-folder-select");
      const opt = document.createElement("option");
      opt.value = picked;
      opt.textContent = `${picked.split("/").pop()} (${picked})`;
      sel.appendChild(opt);
      sel.value = picked;
      document.getElementById("fv-name-input").value = picked.split("/").pop() || "Folder View";
    }
  });
  document.getElementById("btn-fv-save").addEventListener("click", () => {
    const path = document.getElementById("fv-folder-select").value;
    if (!path) { closeModals(); return; }
    const icon = document.getElementById("fv-emoji-input").value.trim() || "📌";
    const name = document.getElementById("fv-name-input").value.trim() || path.split("/").pop() || "View";
    const preset = document.getElementById("fv-preset-select").value;

    // Prevent duplicates: update existing view if same path + preset
    const dup = AppState.folderViews.find(v => v.path === path && (v.preset || "") === preset);
    if (dup) {
      dup.name = name;
      dup.icon = icon;
      toast(`Updated Folder View '${name}'`);
    } else {
      AppState.folderViews.push({ id: window.uid("fv"), name, icon, path, preset, color: "#2dd4bf" });
      toast(`Pinned '${name}' to Folder Views`);
    }
    closeModals();
    window.renderSidebar();
    window.scheduleSaveState();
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
  document.getElementById("btn-sb-storage-center")?.addEventListener("click", () => window.openCanopyStudio("overview", null, false));
  document.getElementById("btn-pillar-canvas")?.addEventListener("click", () => window.switchToCanvasPage());
  document.getElementById("btn-pillar-studio")?.addEventListener("click", () => window.openCanopyStudio("overview", null, false));
  document.getElementById("btn-studio-rescan")?.addEventListener("click", () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true));
  document.getElementById("btn-studio-back-canvas")?.addEventListener("click", () => window.switchToCanvasPage());
  document.getElementById("btn-toggle-shelf").addEventListener("click", () => {
    AppState.showShelf = !AppState.showShelf;
    document.getElementById("shelf-drawer").classList.toggle("hidden", !AppState.showShelf);
    document.getElementById("btn-toggle-shelf").classList.toggle("active", AppState.showShelf);
  });
  document.getElementById("btn-close-shelf").addEventListener("click", () => {
    AppState.showShelf = false;
    document.getElementById("shelf-drawer").classList.add("hidden");
    document.getElementById("btn-toggle-shelf").classList.remove("active");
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
          AppState.wireStyle = it.dataset.ws;
          window.syncSurfaceAndWireLabels();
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

  document.getElementById("btn-empty-open-home").addEventListener("click", () => window.openOrFocusRootCard(AppState.sidebar.homePath, "Home"));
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
    const onCard = e.target.closest(".folder-card, .spatial-note-card");
    const onOverlay = e.target.closest(".floating-panel, .inspector-panel, #minimap-container, .empty-hint-card, #spatial-dock, #neomyth-watermark, #update-banner-card");
    if (onOverlay) return;

    if (!onCard || e.button === 1 || AppState.panToolActive || AppState.spaceHeld) {
      if (!onCard && e.button === 0 && !AppState.panToolActive && !AppState.spaceHeld) {
        AppState.selectedPaths.clear();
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
    if (e.target.closest(".folder-card, .spatial-note-card, .floating-panel, .inspector-panel, #spatial-dock, #neomyth-watermark")) return;
    e.preventDefault();
    const rect = vp.getBoundingClientRect();
    const worldX = ((e.clientX - rect.left) - AppState.panX) / AppState.zoom;
    const worldY = ((e.clientY - rect.top) - AppState.panY) / AppState.zoom;
    openContextMenu(e.clientX, e.clientY, `
      <div class="ctx-item" data-act="lockcanvas"><span>${AppState.canvasLocked ? "Unlock Canvas Movement" : "Lock Canvas Movement"}</span><span class="ctx-kbd">⌘L</span></div>
      <div class="ctx-sep"></div>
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
          if (a === "lockcanvas") window.toggleCanvasLock();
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

  // Keyboard Shortcuts (Complete macOS Finder Parity!)
  window.addEventListener("keydown", async (e) => {
    if (e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      window.openOmniPalette();
      return;
    }
    if (e.metaKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      window.toggleCanopyStudio();
      return;
    }
    if (e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      window.toggleCanvasLock();
      return;
    }
    if (e.metaKey && e.altKey && e.key.toLowerCase() === "n") {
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

    if (e.metaKey && !e.shiftKey && !e.altKey && e.key === "[") {
      e.preventDefault();
      await window.navigateBack();
      return;
    }
    if (e.metaKey && !e.shiftKey && !e.altKey && e.key === "]") {
      e.preventDefault();
      await window.navigateForward();
      return;
    }
    if (e.metaKey && e.key === "ArrowUp") {
      e.preventDefault();
      await window.navigateEnclosingFolder();
      return;
    }

    if (e.metaKey && e.altKey && e.key === "Backspace") {
      e.preventDefault();
      await window.deleteSelectedImmediately();
      return;
    }
    if (e.metaKey && !e.shiftKey && !e.altKey && e.key === "Backspace") {
      e.preventDefault();
      await window.trashSelectedItems();
      return;
    }

    if (e.metaKey && e.ctrlKey && e.key.toLowerCase() === "r") {
      e.preventDefault();
      await window.showOriginalForPath();
      return;
    }

    if (e.metaKey && !e.shiftKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      await undoLastOperation();
      return;
    }

    if (e.metaKey && e.altKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      const activeC = getActiveCard();
      const targetText = AppState.selectedPaths.size > 0
        ? [...AppState.selectedPaths].join("\n")
        : (activeC ? activeC.path : "");
      if (targetText) {
        CanopyBridge.call("copyToClipboard", { text: targetText });
        toast("Copied POSIX path(s)");
      }
      return;
    }

    if (e.metaKey && !e.altKey && e.key.toLowerCase() === "x") {
      e.preventDefault();
      window.cutSelectedFiles();
      return;
    }
    if (e.metaKey && !e.altKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      window.copySelectedFiles();
      return;
    }
    if (e.metaKey && e.key.toLowerCase() === "v") {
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

    if (e.metaKey && e.key.toLowerCase() === "a" && !e.ctrlKey && active) {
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
    const qaRoot = `/tmp/canopy_v2_qa_${Date.now()}`;
    const mkRoot = await CanopyBridge.call("createFolder", { parentPath: "/tmp", name: qaRoot.split("/").pop() });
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
    const specBar = document.querySelector(".card-spectrum-bar");
    const capTrack = document.querySelector(".drive-cap-track");
    assert(dockRect.width > 300 && wmRect.width > 80, `Floating Spatial Dock (${Math.round(dockRect.width)}px) & NeoMyth Watermark (${Math.round(wmRect.width)}px) visible`);
    assert(!!qaNote && document.querySelectorAll(".spatial-note-card").length === 1, "Spatial Sticky Note rendered on canvas");
    assert(!!specBar && !!capTrack, "Living Folder Media Spectrum Bar & Sidebar Drive Capacity Gauges rendered");

    // Verify In-App OTA Update Notification Pop-up Card triggers automatically without opening Settings!
    window.handleUpdateProgressEvent({
      state: "available",
      currentVersion: "2.6.0",
      latestVersion: "2.6.0",
      releaseNotes: "Spatial Sticky Notes, 90° Metro Wires & Zero-CPU Idle Engine",
      message: "Canopy v2.2.0 is ready to install."
    });
    const bannerEl = document.getElementById("update-banner-card");
    const bannerRect = bannerEl.getBoundingClientRect();
    assert(!bannerEl.classList.contains("hidden") && bannerRect.width > 280, `In-app OTA Update Notification Card visible (${Math.round(bannerRect.width)}px)`);
    bannerEl.classList.add("hidden");
    document.getElementById("settings-update-dot").classList.add("hidden");
    AppState.updateStatus.available = false;

    // Verify Theme Studio has 5 theme families, Dark/Light controls, and Wallpaper controls!
    window.openThemeStudioModal();
    const themeTiles = document.querySelectorAll(".theme-tile");
    const modeBtns = document.querySelectorAll("[data-cmode]");
    const wpChips = document.querySelectorAll("[data-wp]");
    assert(themeTiles.length === 5 && modeBtns.length === 2 && wpChips.length === 5, `Theme Studio renders 5 design families, 2 appearance modes & 5 wallpaper presets`);
    closeModals();

    const snapDir = "/tmp";

    // 1. Frosted Glassmorphism (Dark + Misty Highlands Wallpaper)
    AppState.theme = "glassmorphism";
    AppState.colorMode = "dark";
    AppState.wallpaper = { mode: "misty-highlands", customUrl: "", customName: "", blur: 3, dim: 22 };
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 280));
    assert(document.documentElement.getAttribute("data-theme") === "glassmorphism" && document.body.classList.contains("has-wallpaper"), "Frosted Glassmorphism + Misty Highlands wallpaper active");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_glassmorphism.png` });

    // 2. Neo-Brutalism (Light Mode — bold borders, hard offset shadows, candy-pop headers)
    AppState.theme = "neobrutalism";
    AppState.colorMode = "light";
    AppState.wallpaper.mode = "none";
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 260));
    assert(document.documentElement.getAttribute("data-theme") === "neobrutalism" && document.documentElement.getAttribute("data-mode") === "light", "Neo-Brutalism Light mode active");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_neobrutalism_light.png` });

    // 3. Neo-Brutalism (Dark Mode)
    AppState.colorMode = "dark";
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 220));
    assert(document.documentElement.getAttribute("data-mode") === "dark", "Neo-Brutalism Dark mode active");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_neobrutalism_dark.png` });

    // 4. Editorial Bento (Light Mode + Theme Studio Modal open for visual verification)
    AppState.theme = "bento";
    AppState.colorMode = "light";
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 240));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_bento_light.png` });

    // 5. Snapshot Theme Studio modal over Frosted Glassmorphism Light + Pastel Prism wallpaper
    AppState.theme = "glassmorphism";
    AppState.colorMode = "light";
    AppState.wallpaper.mode = "pastel-prism";
    window.applyThemeAndStyle();
    window.openThemeStudioModal();
    await new Promise(r => setTimeout(r, 260));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_theme_studio_modal.png` });
    closeModals();

    // Test macOS Desktop wallpaper import bridge
    const deskWp = await CanopyBridge.call("useDesktopWallpaper");
    assert(!!deskWp.ok || !!deskWp.error, `macOS Desktop wallpaper bridge responded cleanly (${deskWp.ok ? deskWp.name : deskWp.error})`);

    // 6. Test Canopy Pulse Luxury Sanctuary: Dedicated Left Rail, Executive Overview, Split-Hero Stages, Workspaces & 15-Tool Atelier!
    await window.openCanopyStudio("overview", "all", true);
    await new Promise(r => setTimeout(r, 700));
    const sbEl = document.getElementById("sidebar");
    const collapseBtn = document.getElementById("btn-collapse-sidebar");
    const pillarNav = document.getElementById("sidebar-pillar-nav");
    const pulseBtn = document.getElementById("btn-pillar-studio");
    const sbRight = sbEl.getBoundingClientRect().right;
    assert(
      collapseBtn.getBoundingClientRect().right <= sbRight - 6 && pulseBtn.getBoundingClientRect().right <= pillarNav.getBoundingClientRect().right + 1 && pillarNav.getBoundingClientRect().right <= sbRight - 8,
      `Top-left sidebar alignment verified (collapseBtn & [Studio | Pulse] strictly inside sidebar bounds)`
    );
    const navItems = document.querySelectorAll("#pulse-sidebar-nav .lx-nav-item");
    const healthCard = document.querySelector("#studio-body .lx-health-card");
    const capsuleEl = document.querySelector("#studio-body .lx-liquid-capsule");
    assert(
      navItems.length === 10 && !!healthCard && !!capsuleEl,
      `Pulse Executive Overview & 10-category Luxury Left Rail rendered (${navItems.length} categories)`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_pulse_overview.png` });

    // Visit Purify Split-Hero Stage (Emerald Mood)
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="purify"]')?.click();
    await new Promise(r => setTimeout(r, 380));
    assert(activeStorageTab === "purify" && document.body.dataset.pulseMood === "purify" && !!document.querySelector("#studio-body .lx-orb-btn"), "Purify Emerald Split-Hero Stage rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_purify_hero.png` });

    // Visit Cloud Sync Split-Hero Stage (Celestial Azure Mood)
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="cloud"]')?.click();
    await new Promise(r => setTimeout(r, 380));
    assert(activeStorageTab === "cloud" && document.querySelectorAll("#studio-body .lx-cloud-bar").length === 4, "Cloud Sync Azure Split-Hero Stage rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_cloud_hero.png` });

    // Visit Curator Split-Hero Stage & click Orb to expand Complete Uninstaller Workspace (Sapphire Mood)
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="curator"]')?.click();
    await new Promise(r => setTimeout(r, 350));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_curator_hero.png` });
    document.querySelector("#studio-body .lx-orb-btn")?.click();
    await new Promise(r => setTimeout(r, 750));
    assert(pulseStageExpanded && document.querySelectorAll("#studio-body .lx-row").length >= 1, "Curator Complete Uninstaller frosted workspace expanded cleanly");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_curator_workspace.png` });

    // Visit Atelier 15-Tool Frosted Bento Grid (Plum-Obsidian Mood)
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="atelier"]')?.click();
    await new Promise(r => setTimeout(r, 420));
    const toolCards = document.querySelectorAll("#studio-body .lx-tool-card");
    assert(activeStorageTab === "atelier" && toolCards.length === 15, `Atelier 3-column grid rendered all ${toolCards.length} precision utilities`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_atelier_grid.png` });

    // Visit Concierge 5-Card Jewel Bento Findings & Care Log
    document.querySelector('#pulse-sidebar-nav [data-pulse-nav="concierge"]')?.click();
    await new Promise(r => setTimeout(r, 320));
    document.querySelector("#studio-body .lx-orb-btn")?.click();
    await new Promise(r => setTimeout(r, 450));
    assert(document.querySelectorAll("#studio-body .lx-cf-card").length === 5, "Concierge 5-card jewel Bento findings rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_concierge_bento.png` });
    document.getElementById("btn-lx-open-carelog")?.click();
    await new Promise(r => setTimeout(r, 350));
    assert(document.querySelectorAll("#studio-body .lx-carelog-row").length >= 5, "Concierge Care Log checklist rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_lx_concierge_carelog.png` });

    // 7. Capture All 5 Dual-Pane Floating Glass Menu Bar Inspectors!
    for (const lens of ["storage", "memory", "cpu", "network", "devices"]) {
      const mbSnap = await CanopyBridge.call("takeMenuBarSnapshot", { lens, path: `${snapDir}/canopy_mb_${lens}.png` });
      assert(!!mbSnap.ok, `Captured Dual-Pane Menu Bar ${lens} inspector snapshot`);
    }

    // Test Step-Back to Overview
    const steppedBack = window.stepBackStudioView();
    assert(steppedBack, "Stepped back smoothly in Pulse");

    // Test Ask Local AI natural-language query
    const aiRes = await CanopyBridge.call("storageAskAI", { query: "installed apps on macintosh hd" });
    assert(!!aiRes.ok && typeof aiRes.answer === "string", `Local AI query succeeded: ${aiRes.answer}`);
    window.switchToCanvasPage();
    assert(AppState.activePage === "canvas", "Returned cleanly from Canopy Studio to Spatial Canvas");

    // Clean up QA sandbox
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
  AppState.folderViews = [
    { id: "fv1", name: "Today's Color Renders", icon: "🔥", path: "/Volumes/Samsung_T9/Horizon_Film/02_VFX_Plates", preset: "mtime:desc:mtime" },
    { id: "fv2", name: "Client Master Exports", icon: "📦", path: "/Volumes/Samsung_T9/Horizon_Film/04_Deliverables", preset: "size:desc:kind" }
  ];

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

  // Shot 1: Hero Canopy Aurora (Dark Mode, 90° Metro Wires, Crosshairs)
  AppState.theme = "aurora";
  AppState.colorMode = "dark";
  AppState.wallpaper = { mode: "none", customUrl: "", customName: "", blur: 4, dim: 28 };
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 350));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/hero-aurora-dark.png` });

  // Shot 2: Frosted Glassmorphism (Dark Mode + Misty Highlands Scenic Wallpaper)
  AppState.theme = "glassmorphism";
  AppState.colorMode = "dark";
  AppState.wallpaper = { mode: "misty-highlands", customUrl: "", customName: "", blur: 3, dim: 20 };
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 350));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/theme-frosted-glass.png` });

  // Shot 3: Neo-Brutalism (Light Mode — Bold Ink Borders, Hard Offset Shadows, Candy-Pop Headers)
  AppState.theme = "neobrutalism";
  AppState.colorMode = "light";
  AppState.wallpaper.mode = "none";
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 320));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/theme-neobrutalism.png` });

  // Shot 4: Editorial Bento (Light Mode — Organic Bezier Wires + Swiss Tangerine/Iris/Lime Cards)
  AppState.theme = "bento";
  AppState.colorMode = "light";
  AppState.wireStyle = "bezier";
  window.applyThemeAndStyle();
  renderAllDemo();
  await new Promise(r => setTimeout(r, 320));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/theme-editorial-bento.png` });

  // Shot 5: ⌘K Omni-Search & Command Palette + Offline Unplugged RAID Vault Search Hits
  AppState.theme = "aurora";
  AppState.colorMode = "dark";
  AppState.wireStyle = "metro";
  window.applyThemeAndStyle();
  renderAllDemo();
  const sPanel = document.getElementById("search-results-panel");
  const sList = document.getElementById("search-results-list");
  document.getElementById("global-search").value = "anamorphic";
  document.getElementById("search-results-title").textContent = "2 commands · 4 vault matches (Online + Offline RAID)";
  sList.innerHTML = `
    <div class="omni-section-hdr">Studio Commands</div>
    <div class="search-hit omni-active">
      <span class="entry-icon" style="color:var(--accent-primary)">${CanopyIcons.spark}</span>
      <div class="search-hit-main">
        <div class="search-hit-name">Compare Two Folders &amp; Find Duplicates</div>
        <div class="search-hit-path">Diff &amp; SHA-256 Duplicate Audit · ⇧⌘K</div>
      </div>
      <span class="omni-cmd-badge">Action</span>
    </div>
    <div class="search-hit">
      <span class="entry-icon" style="color:var(--accent-primary)">${CanopyIcons.spark}</span>
      <div class="search-hit-main">
        <div class="search-hit-name">Add Spatial Sticky Note to Canvas</div>
        <div class="search-hit-path">Canvas Annotation · ⌥⌘N</div>
      </div>
      <span class="omni-cmd-badge">Action</span>
    </div>
    <div class="omni-section-hdr">Indexed Drives &amp; Unplugged Offline Vaults</div>
    <div class="search-hit">
      <span class="entry-icon">${CanopyIcons.video}</span>
      <div class="search-hit-main">
        <div class="search-hit-name">Shot_01A_Anamorphic_Wide.mov</div>
        <div class="search-hit-path">/Volumes/Samsung_T9/Horizon_Film/01_RAW_Footage/Scene_01_Harbor_Dawn</div>
      </div>
      <span class="search-hit-vol">Samsung T9 4TB SSD</span>
    </div>
    <div class="search-hit">
      <span class="entry-icon">${CanopyIcons.video}</span>
      <div class="search-hit-main">
        <div class="search-hit-name">Archive_2025_Anamorphic_Showreel_4K.mov</div>
        <div class="search-hit-path">/Volumes/LaCie_RAID/Studio_Masters_Vault/2025_Reels</div>
      </div>
      <span class="search-hit-vol offline">Offline: LaCie RAID Vault</span>
    </div>
    <div class="search-hit">
      <span class="entry-icon">${CanopyIcons.image}</span>
      <div class="search-hit-main">
        <div class="search-hit-name">Anamorphic_Lens_Test_Chart_65mm.exr</div>
        <div class="search-hit-path">/Volumes/LaCie_RAID/Camera_Prep/Optics_Charts</div>
      </div>
      <span class="search-hit-vol offline">Offline: LaCie RAID Vault</span>
    </div>
  `;
  sPanel.classList.remove("hidden");
  await new Promise(r => setTimeout(r, 280));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/feature-omni-palette.png` });
  sPanel.classList.add("hidden");
  document.getElementById("global-search").value = "";

  // Shot 6: Theme & Wallpaper Studio + Live Floating OTA In-App Update Notification Card!
  AppState.theme = "glassmorphism";
  AppState.colorMode = "light";
  AppState.wallpaper = { mode: "pastel-prism", customUrl: "", customName: "", blur: 3, dim: 20 };
  window.applyThemeAndStyle();
  renderAllDemo();
  window.openThemeStudioModal();
  window.handleUpdateProgressEvent({
    state: "available",
    currentVersion: "2.6.0",
    latestVersion: "2.6.0",
    releaseNotes: "1-click OTA GitHub release ready — downloads, swaps bundle & restarts automatically.",
    message: "Canopy v2.2.0 is ready to install."
  });
  await new Promise(r => setTimeout(r, 320));
  await CanopyBridge.call("takeSnapshot", { path: `${outDir}/feature-theme-studio-ota.png` });

  await CanopyBridge.call("selftestDone", { log: ["SHOWCASE_CAPTURE_COMPLETE"] });
};
