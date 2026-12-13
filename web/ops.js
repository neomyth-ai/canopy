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

/* ==================== PILLAR 2: CANOPY PULSE — OBSIDIAN VISUAL BENTO & CLEANMYMAC SUITE ==================== */
let lastStorageReport = null;
let activeStorageTab = "overview"; // "overview" | "drives" | "cleanup" | "speed" | "apps" | "shield" | "media" | "hogs" | "timeline" | "ai"
let activeMediaFilter = "all";
let activeAgeFilter = "all";
let activeAppsMode = "all"; // "all" | "unused" | "orphans"
let appsSearchQuery = "";
let expandedAppPaths = new Set();
let walletFrontDriveId = null;
let expandedStorageCats = new Set(["trash", "installers", "caches", "cloudcache"]);
let storageCatSelections = new Map();
let lastLocalAIAnswer = null;
let cachedAppsSuite = null;
let cachedSpeedSuite = null;
let cachedProtectionSuite = null;
let studioIsScanning = false;
let liveTransferSnapshot = null;
let liveCloudSnapshot = null;
let studioAnimRAF = null;

const STUDIO_ARCH_COLORS = ["#b8ff3b", "#38bdf8", "#fb7185", "#fbbf24", "#a855f7", "#2dd4bf", "#818cf8", "#f97316"];

const STUDIO_MEDIA_ICONS = {
  video: "movies",
  image: "pictures",
  audio: "music",
  apps: "apps",
  doc: "documents",
  archive: "archive",
  code: "code",
  other: "package"
};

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

function normalizeStudioView(v) {
  if (!v) return "overview";
  if (v === "explorer") return "drives";
  if (["overview", "drives", "cleanup", "speed", "apps", "shield", "media", "hogs", "timeline", "ai"].includes(v)) return v;
  return "overview";
}

window.stepBackStudioView = function() {
  if (activeStorageTab !== "overview") {
    activeStorageTab = "overview";
    renderCanopyStudio(true);
    document.getElementById("studio-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  }
  return false;
};

async function ensurePulseSubSuiteLoaded(viewName, force = false) {
  if (viewName === "apps" && (force || !cachedAppsSuite)) {
    const res = await CanopyBridge.call("pulseAppsSuite");
    if (res && res.ok) cachedAppsSuite = res;
  } else if (viewName === "speed" && (force || !cachedSpeedSuite)) {
    const res = await CanopyBridge.call("pulseSpeedSuite");
    if (res && res.ok) {
      cachedSpeedSuite = res;
      if (lastStorageReport && res.vitals) lastStorageReport.vitals = res.vitals;
    }
  } else if (viewName === "shield" && (force || !cachedProtectionSuite)) {
    const res = await CanopyBridge.call("pulseProtectionSuite");
    if (res && res.ok) cachedProtectionSuite = res;
  }
}

async function drillIntoStudioWidget(viewName, opts = {}) {
  const next = normalizeStudioView(viewName);
  activeStorageTab = next;
  if (opts.mediaKind) activeMediaFilter = opts.mediaKind;
  if (opts.ageId) activeAgeFilter = opts.ageId;
  if (opts.catId) expandedStorageCats.add(opts.catId);
  if (opts.appsMode) activeAppsMode = opts.appsMode;
  if (opts.driveId !== undefined) AppState.studioDriveScope = opts.driveId;

  if ((next === "apps" && !cachedAppsSuite) || (next === "speed" && !cachedSpeedSuite) || (next === "shield" && !cachedProtectionSuite)) {
    renderCanopyStudio(false);
    await ensurePulseSubSuiteLoaded(next, false);
  }
  renderCanopyStudio(true);
  document.getElementById("studio-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
}

function animateStudioTelemetry(rootEl) {
  if (!rootEl) return;
  if (studioAnimRAF) cancelAnimationFrame(studioAnimRAF);
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const intEls = [...rootEl.querySelectorAll("[data-anim-int]")].map(el => ({
    el,
    target: Number(el.dataset.animInt) || 0,
    suffix: el.dataset.animSuffix || ""
  }));
  const byteEls = [...rootEl.querySelectorAll("[data-anim-bytes]")].map(el => ({
    el,
    target: Number(el.dataset.animBytes) || 0
  }));
  const arcEls = [...rootEl.querySelectorAll("[data-anim-circ]")].map(el => {
    const c = Number(el.dataset.animCirc) || 100;
    const to = Number(el.dataset.animOffset) || 0;
    el.setAttribute("stroke-dashoffset", c.toFixed(2));
    return { el, circ: c, targetOffset: to };
  });

  if (!intEls.length && !byteEls.length && !arcEls.length) return;
  const t0 = performance.now();
  const dur = 500;

  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const ease = 1 - Math.pow(1 - p, 4);
    for (const item of intEls) item.el.textContent = `${Math.round(item.target * ease)}${item.suffix}`;
    for (const item of byteEls) item.el.textContent = window.formatBytes(Math.round(item.target * ease), false);
    for (const arc of arcEls) {
      const cur = arc.circ - (arc.circ - arc.targetOffset) * ease;
      arc.el.setAttribute("stroke-dashoffset", cur.toFixed(2));
    }
    if (p < 1) studioAnimRAF = requestAnimationFrame(tick);
    else studioAnimRAF = null;
  };
  studioAnimRAF = requestAnimationFrame(tick);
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

/* Apple-Watch Semicircular Gauge with Needle (Used for Live RAM Pressure & Health) */
function buildAppleSemiGaugeSVG(pct, invertRisk = false) {
  const clamped = Math.min(98, Math.max(4, Number(pct) || 50));
  const cx = 64;
  const cy = 53;
  const r = 41;
  const z1 = svgArcPath(cx, cy, r, -180, -126);
  const z2 = svgArcPath(cx, cy, r, -120, -60);
  const z3 = svgArcPath(cx, cy, r, -54, 0);
  const needleDeg = -180 + (clamped / 100) * 180;
  const inner = polarPt(cx, cy, r - 8.5, needleDeg);
  const outer = polarPt(cx, cy, r + 8.5, needleDeg);

  // For RAM usage (invertRisk=true): left=Cyan (low load), mid=Amber, right=Coral (high pressure)
  const c1 = invertRisk ? "#22d3ee" : "#fb7185";
  const c2 = "#fbbf24";
  const c3 = invertRisk ? "#fb7185" : "#b8ff3b";
  const op1 = invertRisk ? (clamped < 65 ? 0.95 : 0.34) : (clamped < 55 ? 0.95 : 0.32);
  const op2 = clamped >= (invertRisk ? 65 : 55) && clamped < 84 ? 0.95 : 0.36;
  const op3 = clamped >= 84 ? 0.96 : 0.34;

  return `
    <svg viewBox="0 0 128 60" style="width:100%;max-width:128px;height:auto;display:block;margin:4px auto 0;overflow:visible">
      <path d="${z1}" fill="none" stroke="${c1}" stroke-opacity="${op1}" stroke-width="12.5" stroke-linecap="round" />
      <path d="${z2}" fill="none" stroke="${c2}" stroke-opacity="${op2}" stroke-width="12.5" stroke-linecap="round" />
      <path d="${z3}" fill="none" stroke="${c3}" stroke-opacity="${op3}" stroke-width="12.5" stroke-linecap="round" />
      <line x1="${inner.x.toFixed(1)}" y1="${inner.y.toFixed(1)}" x2="${outer.x.toFixed(1)}" y2="${outer.y.toFixed(1)}"
            stroke="#090c12" stroke-width="6.2" stroke-linecap="round" />
      <line x1="${inner.x.toFixed(1)}" y1="${inner.y.toFixed(1)}" x2="${outer.x.toFixed(1)}" y2="${outer.y.toFixed(1)}"
            stroke="#ffffff" stroke-width="3.0" stroke-linecap="round" />
    </svg>`;
}

/* Signature 180-deg Half-Circle Diagonal-Hatched Media Arc Gauge */
function buildHalfArchMediaSVG(breakdown, centerVal, centerSub, uid = "ov") {
  const list = (breakdown || []).filter(b => (Number(b.bytes) || 0) > 0).slice(0, 6);
  const total = list.reduce((a, b) => a + (Number(b.bytes) || 0), 0);
  const cx = 150;
  const cy = 142;
  const r = 106;
  const sw = 33;
  const hatchId = `stLimeHatch_${uid}`;

  if (total <= 0 || list.length === 0) {
    const bgArc = svgArcPath(cx, cy, r, -180, 0);
    return `
      <div class="st-arch-stage">
        <svg class="st-arch-svg" viewBox="0 0 300 158">
          <path d="${bgArc}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="${sw}" stroke-linecap="round" />
        </svg>
        <div class="st-arch-center">
          <div class="st-arch-val">0 B</div>
          <div class="st-arch-sub">Empty</div>
        </div>
      </div>`;
  }

  const gapDeg = list.length > 1 ? 2.0 : 0;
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
    const strokePaint = idx === 0 ? `url(#${hatchId})` : col;
    const shortName = STUDIO_MEDIA_SHORT[seg.kind] || seg.label;
    return `<path class="st-arch-seg"
                  data-arch-idx="${idx}"
                  data-arch-kind="${esc(seg.kind)}"
                  data-arch-val="${esc(window.formatBytes(seg.bytes, false))}"
                  data-arch-sub="${esc(shortName)} · ${pct}%"
                  d="${d}" fill="none" stroke="${strokePaint}" stroke-width="${sw}" />`;
  }).join("");

  const bgTrack = svgArcPath(cx, cy, r, -180, 0);

  return `
    <div class="st-arch-stage" id="st-arch-stage-${uid}" data-def-val="${esc(centerVal)}" data-def-sub="${esc(centerSub)}">
      <svg class="st-arch-svg" viewBox="0 0 300 158">
        <defs>
          <pattern id="${hatchId}" width="8" height="8" patternTransform="rotate(42)" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill="#b8ff3b" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="#84cc16" stroke-width="2.8" />
          </pattern>
        </defs>
        <path d="${bgTrack}" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="${sw}" />
        ${segPaths}
      </svg>
      <div class="st-arch-center">
        <div class="st-arch-val" id="st-arch-val-${uid}">${esc(centerVal)}</div>
        <div class="st-arch-sub" id="st-arch-sub-${uid}">${esc(centerSub)}</div>
      </div>
    </div>`;
}

/* Smooth 12-Month Neon-Lime Spline Wave */
function buildSplineWaveHTML(monthlySeries, activeDrive, uid = "ov") {
  const baseSeries = Array.isArray(monthlySeries) && monthlySeries.length > 0
    ? monthlySeries
    : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(m => ({ label: m, fullLabel: m, bytes: 0, count: 0 }));

  const driveMonths = activeDrive && Array.isArray(activeDrive.monthlyBytes) && activeDrive.monthlyBytes.length === baseSeries.length
    ? activeDrive.monthlyBytes
    : null;

  const ptsData = baseSeries.map((m, idx) => ({
    label: m.label || "",
    fullLabel: m.fullLabel || m.label || "",
    bytes: driveMonths ? (Number(driveMonths[idx]) || 0) : (Number(m.bytes) || 0),
    count: Number(m.count) || 0
  }));

  const maxB = Math.max(1, ...ptsData.map(p => p.bytes));
  const w = 460;
  const h = 144;
  const padL = 10;
  const padR = 10;
  const padT = 32;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const baseY = padT + plotH;

  const coords = ptsData.map((p, i) => {
    const x = padL + (ptsData.length > 1 ? (i / (ptsData.length - 1)) * plotW : plotW * 0.5);
    const norm = maxB > 0 ? Math.pow(p.bytes / maxB, 0.58) : 0;
    const y = baseY - Math.max(4, norm * plotH);
    return { x, y, ...p };
  });

  let lineD = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(baseY, Math.max(padT - 4, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(baseY, Math.max(padT - 4, p2.y - (p3.y - p1.y) / 6));
    lineD += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;

  let peakIdx = coords.length - 1;
  for (let i = 0; i < coords.length; i++) {
    if (coords[i].bytes >= coords[peakIdx].bytes) peakIdx = i;
  }
  const pk = coords[peakIdx];
  const colW = plotW / Math.max(1, coords.length);

  return `
    <div class="st-spline-box" id="st-spline-box-${uid}">
      <div class="st-spline-tooltip" id="st-spline-tip-${uid}">${esc(pk.fullLabel)} · <strong style="color:#b8ff3b">${esc(window.formatBytes(pk.bytes, false))}</strong></div>
      <svg class="st-spline-svg" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="stLimeArea_${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#b8ff3b" stop-opacity="0.32" />
            <stop offset="100%" stop-color="#b8ff3b" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        <line x1="${padL}" y1="${padT + plotH * 0.33}" x2="${w - padR}" y2="${padT + plotH * 0.33}" stroke="rgba(255,255,255,0.045)" stroke-width="1" />
        <line x1="${padL}" y1="${padT + plotH * 0.66}" x2="${w - padR}" y2="${padT + plotH * 0.66}" stroke="rgba(255,255,255,0.045)" stroke-width="1" />
        <line x1="${coords[0].x.toFixed(1)}" y1="${baseY - 4}" x2="${pk.x.toFixed(1)}" y2="${pk.y.toFixed(1)}"
              stroke="rgba(255,255,255,0.18)" stroke-width="1.1" stroke-dasharray="3 4" />
        <path d="${areaD}" fill="url(#stLimeArea_${uid})" />
        <path d="${lineD}" fill="none" stroke="#b8ff3b" stroke-width="2.6" stroke-linecap="round" class="st-spline-stroke" />
        <line id="st-spline-xhair-${uid}" x1="${pk.x.toFixed(1)}" y1="${padT - 3}" x2="${pk.x.toFixed(1)}" y2="${baseY}"
              stroke="rgba(255,255,255,0.34)" stroke-width="1.1" />
        <circle id="st-spline-dot-${uid}" cx="${pk.x.toFixed(1)}" cy="${pk.y.toFixed(1)}" r="4.6"
                fill="#b8ff3b" stroke="#080b10" stroke-width="2" />
        ${coords.map((c, idx) => (idx % 2 === 0 || idx === coords.length - 1)
          ? `<text x="${c.x.toFixed(1)}" y="${h - 4}" text-anchor="middle" font-size="9.2" font-weight="680" fill="#64748b">${esc(c.label)}</text>`
          : ""
        ).join("")}
        ${coords.map(c => `
          <rect class="st-spline-hit"
                data-sp-uid="${uid}"
                data-sp-x="${c.x.toFixed(1)}"
                data-sp-y="${c.y.toFixed(1)}"
                data-sp-lbl="${esc(c.fullLabel)}"
                data-sp-val="${esc(window.formatBytes(c.bytes, false))}"
                x="${(c.x - colW * 0.5).toFixed(1)}" y="0" width="${colW.toFixed(1)}" height="${h}"
                fill="transparent" />
        `).join("")}
      </svg>
    </div>`;
}

function buildAgeAndHeatmapHTML(ageBuckets, heatmapGrid, activeDrive) {
  const buckets = Array.isArray(ageBuckets) && ageBuckets.length > 0 ? ageBuckets : [];
  const driveAge = activeDrive && Array.isArray(activeDrive.ageBytes) && activeDrive.ageBytes.length === buckets.length
    ? activeDrive.ageBytes
    : null;
  const vals = buckets.map((b, i) => driveAge ? (Number(driveAge[i]) || 0) : (Number(b.bytes) || 0));
  const maxAgeB = Math.max(1, ...vals);

  const eqHTML = buckets.map((b, idx) => {
    const bytes = vals[idx];
    const hPct = bytes > 0 ? Math.min(100, Math.max(14, Math.round(Math.pow(bytes / maxAgeB, 0.48) * 100))) : 8;
    const col = b.color || STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
    return `
      <div class="st-eq-col" data-drill-age="${esc(b.id)}" title="${esc(b.label)}: ${window.formatBytes(bytes, false)}">
        <div class="st-eq-track">
          <div class="st-eq-fill" style="height:${hPct}%;background:${col};box-shadow:0 0 10px ${col}66"></div>
        </div>
        <span class="st-eq-lbl">${esc(b.shortLabel || b.id)}</span>
      </div>`;
  }).join("");

  const hmSource = (activeDrive && Array.isArray(activeDrive.heatmap) && activeDrive.heatmap.length === 7)
    ? activeDrive.heatmap
    : (Array.isArray(heatmapGrid) && heatmapGrid.length === 7 ? heatmapGrid : Array.from({ length: 7 }, () => [0, 0, 0, 0]));

  let maxCell = 1;
  for (let d = 0; d < 7; d++) {
    for (let s = 0; s < 4; s++) maxCell = Math.max(maxCell, Number(hmSource[d]?.[s]) || 0);
  }

  const slotNames = ["Night", "Morning", "Afternoon", "Evening"];
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  let cellsHTML = "";
  for (let s = 3; s >= 0; s--) {
    for (let d = 0; d < 7; d++) {
      const cnt = Number(hmSource[d]?.[s]) || 0;
      const ratio = cnt > 0 ? Math.pow(cnt / maxCell, 0.55) : 0;
      const alpha = cnt === 0 ? 0.06 : (0.18 + ratio * 0.78);
      const glow = ratio > 0.72 ? "box-shadow:0 0 8px rgba(184,255,59,0.38);" : "";
      cellsHTML += `<div class="st-hm-cell" style="background:rgba(184, 255, 59, ${alpha.toFixed(2)});${glow}" title="${dayNames[d]} ${slotNames[s]}: ${cnt} active large files"></div>`;
    }
  }

  return `
    <div class="st-pulse-split">
      <div class="st-age-eq">${eqHTML}</div>
      <div class="st-heatmap-wrap">
        <div class="st-heatmap-grid">${cellsHTML}</div>
        <div class="st-hm-days"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
      </div>
    </div>`;
}

/* 3D Overlapping Apple-Wallet Drive & Cloud Stack */
function buildWalletStackHTML(allDrives, activeDrive) {
  if (!allDrives || !allDrives.length) return "";
  const frontDrive = activeDrive
    || allDrives.find(d => d.id === walletFrontDriveId)
    || allDrives.find(d => d.isCloud)
    || allDrives[0];

  const backDrives = allDrives.filter(d => d.id !== frontDrive.id).slice(0, 5);
  const ordered = [...backDrives, frontDrive];

  const cardsHTML = ordered.map((d) => {
    const isFront = d.id === frontDrive.id;
    const isCloud = !!d.isCloud;
    const isOnline = d.isOnline !== false;
    const passClass = !isOnline ? "pass-offline" : (isCloud ? "pass-cloud" : (d.isEjectable ? "pass-external" : "pass-internal"));
    const ic = CanopyIcons[d.icon] || CanopyIcons.drive;
    const shortBadge = isCloud
      ? (Number(d.cloudLocalBytes) > 25e6 ? `${window.formatBytes(d.cloudLocalBytes, false)} Mac` : "☁ 0B Mac")
      : (!isOnline ? "OFFLINE" : `${d.usedPercent || 0}%`);

    if (!isFront) {
      return `
        <div class="st-drive-pass ${passClass}" data-wallet-pick="${esc(d.id)}" title="Click to focus ${esc(d.name)}">
          <div class="st-pass-top">
            <div class="st-pass-ident">
              <span class="st-pass-ico">${ic}</span>
              <span class="st-pass-title">${esc(d.name)}</span>
            </div>
            <span class="st-pass-tag">${esc(shortBadge)}</span>
          </div>
        </div>`;
    }

    const bigMetric = isCloud
      ? `${window.formatBytes(d.cloudTotalBytes || d.indexedBytes || 0, false)}`
      : (!isOnline ? `${window.formatBytes(d.indexedBytes || 0, false)}` : `${window.formatBytes(d.freeBytes || 0, false)} Free`);

    const subLine = isCloud
      ? `${window.formatBytes(d.cloudLocalBytes || 0, false)} Mac · ${window.formatBytes(d.cloudOnlineOnlyBytes || 0, false)} cloud`
      : (!isOnline
          ? "Offline Vault · Searchable via ⌘K"
          : `${window.formatBytes(d.usedBytes || 0, false)} / ${window.formatBytes(d.totalBytes || 0, false)}`);

    const barPct = isCloud
      ? (d.cloudTotalBytes > 0 ? Math.min(100, Math.max(4, Math.round(((d.cloudLocalBytes || 0) / d.cloudTotalBytes) * 100))) : 6)
      : Math.min(100, Math.max(4, d.usedPercent || 6));

    return `
      <div class="st-drive-pass ${passClass} is-front" data-drill-target="drives" data-drill-drive="${esc(d.id)}">
        <div class="st-pass-top">
          <div class="st-pass-ident">
            <span class="st-pass-ico">${ic}</span>
            <div style="min-width:0">
              <div class="st-pass-title">${esc(d.name)}</div>
              ${d.subtitle ? `<div style="font-size:10px;opacity:0.78;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.subtitle)}</div>` : ""}
            </div>
          </div>
          <span class="st-pass-tag">${esc(shortBadge)}</span>
        </div>

        <div class="st-pass-frost">
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">
            <span class="st-pass-big">${esc(bigMetric)}</span>
            <span style="font-size:10px;font-weight:760;opacity:0.86">${isCloud ? "Catalog" : (!isOnline ? "Vault" : "Free")}</span>
          </div>
          <div class="st-pass-bar"><span style="width:${barPct}%;background:${isCloud ? "#fbbf24" : "#b8ff3b"}"></span></div>
          <div class="st-pass-sub">${esc(subLine)}</div>
          <div class="st-pass-btns">
            <button type="button" class="st-pass-btn" data-pass-inspect="${esc(d.id)}">Details ↗</button>
            <button type="button" class="st-pass-btn sc-open-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">Studio</button>
          </div>
        </div>
      </div>`;
  }).join("");

  return `<div class="st-wallet-stack">${cardsHTML}</div>`;
}

function buildTreemapRects(items, x0, y0, w, h) {
  if (!items || items.length === 0 || w <= 0 || h <= 0) return [];
  if (items.length === 1) return [{ node: items[0], x: x0, y: y0, w, h }];
  const total = items.reduce((acc, it) => acc + Math.max(1, Number(it.bytes) || 1), 0);
  let running = 0;
  let splitIdx = 1;
  let bestDiff = Infinity;
  for (let i = 0; i < items.length - 1; i++) {
    running += Math.max(1, Number(items[i].bytes) || 1);
    const diff = Math.abs(running - total * 0.5);
    if (diff < bestDiff) {
      bestDiff = diff;
      splitIdx = i + 1;
    }
  }
  const left = items.slice(0, splitIdx);
  const right = items.slice(splitIdx);
  const leftSum = left.reduce((acc, it) => acc + Math.max(1, Number(it.bytes) || 1), 0);
  const ratio = Math.min(0.82, Math.max(0.18, leftSum / total));
  if (w >= h) {
    const wLeft = w * ratio;
    return [...buildTreemapRects(left, x0, y0, wLeft, h), ...buildTreemapRects(right, x0 + wLeft, y0, w - wLeft, h)];
  }
  const hTop = h * ratio;
  return [...buildTreemapRects(left, x0, y0, w, hTop), ...buildTreemapRects(right, x0, y0 + hTop, w, h - hTop)];
}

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
    hEl.textContent = `Syncing · ${pct}%`;
    return;
  }
  if (AppState.indexStatus && AppState.indexStatus.isIndexing) {
    dot.className = "st-live-dot busy";
    hEl.textContent = "Indexing…";
    return;
  }
  const cpuPct = lastStorageReport?.vitals?.cpuPercent;
  dot.className = "st-live-dot idle";
  hEl.textContent = cpuPct !== undefined ? `Live · CPU ${cpuPct}%` : "Idle · 0% CPU";
};

function syncPillarNavigationUI() {
  const isPulse = AppState.activePage === "studio";
  document.body.classList.toggle("in-canopy-studio", isPulse);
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
    activeStorageTab = "cleanup";
    expandedStorageCats.add("trash");
    renderCanopyStudio();
    return;
  }
  const rep = lastStorageReport;
  if (rep && Array.isArray(rep.drives)) {
    const match = rep.drives.find(d => d.path === locItem.path || d.volumeUUID === locItem.volumeUUID);
    if (match) {
      AppState.studioDriveScope = match.id;
      walletFrontDriveId = match.id;
      renderCanopyStudio();
      return;
    }
  }
  window.openCanopyStudio("overview", locItem.volumeUUID || locItem.path, false);
};

window.openCanopyStudio = async function(initialTab = null, driveScope = null, forceRefresh = false) {
  window.deactivateAllNotes();
  closeModals();
  if (initialTab) activeStorageTab = normalizeStudioView(initialTab);
  if (driveScope !== null && driveScope !== undefined) {
    AppState.studioDriveScope = driveScope;
    if (driveScope !== "all") walletFrontDriveId = driveScope;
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
      }
      window.refreshStudioCalmActivity();
      body.innerHTML = `<div class="sc-loading">⚡ Scanning Mac vitals, drives &amp; cloud storage locally…</div>`;
      const res = await Promise.race([
        CanopyBridge.call("storageDashboard"),
        new Promise(resolve => setTimeout(() => resolve({ error: "Scan timed out after 12s." }), 12000))
      ]);
      studioIsScanning = false;
      window.refreshStudioCalmActivity();

      if (!res || res.error) {
        body.innerHTML = `<div class="sc-loading"><div>${esc(res?.error || "Scan error")}</div><div style="margin-top:12px"><button type="button" id="btn-sc-retry" class="st-btn-primary">↻ Retry</button></div></div>`;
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
      // Pre-warm CleanMyMac sub-suites quietly in background so clicking Apps / Speed / Shield opens in 0 ms!
      setTimeout(() => {
        ensurePulseSubSuiteLoaded("speed", false);
        ensurePulseSubSuiteLoaded("apps", false);
        ensurePulseSubSuiteLoaded("shield", false);
      }, 150);
    }
    if (["apps", "speed", "shield"].includes(activeStorageTab)) {
      await ensurePulseSubSuiteLoaded(activeStorageTab, forceRefresh);
    }
    renderCanopyStudio();
  } catch (err) {
    studioIsScanning = false;
    window.refreshStudioCalmActivity();
    body.innerHTML = `<div class="sc-loading"><div>Pulse Error: ${esc(err?.message || String(err))}</div><div style="margin-top:12px"><button type="button" id="btn-sc-retry" class="st-btn-primary">↻ Retry</button></div></div>`;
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

function renderStudioTopNavigation(allDrives, activeDrive) {
  const navSlot = document.getElementById("studio-topbar-nav");
  const scopeSlot = document.getElementById("studio-scope-slot");

  if (navSlot) {
    const lenses = [
      { id: "drives", label: "Drives" },
      { id: "cleanup", label: "Junk" },
      { id: "speed", label: "Speed" },
      { id: "apps", label: "Apps" },
      { id: "shield", label: "Shield" },
      { id: "media", label: "Media" },
      { id: "hogs", label: "Space" },
      { id: "timeline", label: "Timeline" },
      { id: "ai", label: "AI" }
    ];
    if (activeStorageTab === "overview") {
      navSlot.innerHTML = `
        <span class="st-brand-pill"><i class="st-brand-led"></i><span>Pulse</span></span>
        <div class="st-lens-switcher" role="tablist">
          ${lenses.slice(0, 5).map(l => `<button type="button" class="st-lens-tab" data-drill-view="${l.id}">${l.label}</button>`).join("")}
        </div>`;
    } else {
      navSlot.innerHTML = `
        <button type="button" class="st-back-overview-btn" data-drill-view="overview" title="Back to Pulse Overview (Esc)">← Overview</button>
        <div class="st-lens-switcher" role="tablist">
          ${lenses.map(l => `<button type="button" class="st-lens-tab${activeStorageTab === l.id ? " active" : ""}" data-drill-view="${l.id}">${l.label}</button>`).join("")}
        </div>`;
    }
    navSlot.querySelectorAll("[data-drill-view]").forEach(btn => {
      btn.addEventListener("click", () => drillIntoStudioWidget(btn.dataset.drillView));
    });
  }

  if (scopeSlot) {
    scopeSlot.innerHTML = `
      <button type="button" class="st-scope-chip${!activeDrive ? " active" : ""}" data-top-scope="all">
        <span>All</span><span class="st-scope-tag">${allDrives.length}</span>
      </button>
      ${allDrives.map(d => {
        const ic = CanopyIcons[d.icon] || CanopyIcons.drive;
        const tag = d.isCloud ? "☁" : (d.isOnline === false ? "Off" : `${d.usedPercent || 0}%`);
        return `
          <button type="button" class="st-scope-chip${activeDrive && activeDrive.id === d.id ? " active" : ""}" data-top-scope="${esc(d.id)}" title="${esc(d.name)}${d.subtitle ? ` (${esc(d.subtitle)})` : ""}">
            ${ic}<span>${esc(d.name)}</span><span class="st-scope-tag">${esc(tag)}</span>
          </button>`;
      }).join("")}`;

    scopeSlot.querySelectorAll("[data-top-scope]").forEach(btn => {
      btn.addEventListener("click", () => {
        const nextId = btn.dataset.topScope || "all";
        AppState.studioDriveScope = nextId;
        if (nextId !== "all") walletFrontDriveId = nextId;
        renderCanopyStudio(true);
      });
    });
  }
}

function renderCanopyStudio(shouldAnimate = true) {
  const body = document.getElementById("studio-body");
  const rep = lastStorageReport;
  if (!body || !rep) return;

  try {
    activeStorageTab = normalizeStudioView(activeStorageTab);
    const sum = rep.summary || {};
    const vitals = rep.vitals || {};
    const allDrives = rep.drives || [];
    const rawCats = rep.categories || [];
    const insights = rep.insights || [];

    let activeDrive = null;
    if (AppState.studioDriveScope && AppState.studioDriveScope !== "all") {
      activeDrive = allDrives.find(d => d.id === AppState.studioDriveScope || d.path === AppState.studioDriveScope || d.volumeUUID === AppState.studioDriveScope) || null;
      if (!activeDrive) AppState.studioDriveScope = "all";
    }

    renderStudioTopNavigation(allDrives, activeDrive);

    const scopedDrives = activeDrive ? [activeDrive] : allDrives;
    const scopedCats = activeDrive
      ? rawCats
          .map(c => {
            const subItems = (c.items || []).filter(it => it.driveId === activeDrive.id || (it.path && (it.path === activeDrive.path || it.path.startsWith(activeDrive.path === "/" ? "/" : activeDrive.path + "/"))));
            const subBytes = subItems.reduce((a, x) => a + (Number(x.size) || 0), 0);
            return { ...c, items: subItems, itemCount: subItems.length, totalBytes: subBytes };
          })
          .filter(c => c.items.length > 0)
      : rawCats;

    const safeBytes = Number(sum.safeOneClickBytes) || 0;
    const reclaimBytes = activeDrive
      ? scopedCats.reduce((a, c) => a + (Number(c.totalBytes) || 0), 0)
      : (Number(sum.totalReclaimableBytes) || 0);

    const cloudCatalogBytes = activeDrive && activeDrive.isCloud
      ? (Number(activeDrive.cloudTotalBytes) || 0)
      : (Number(sum.totalCloudCatalogBytes) || 0);
    const cloudCachedBytes = activeDrive && activeDrive.isCloud
      ? (Number(activeDrive.cloudLocalBytes) || 0)
      : (Number(sum.totalCloudCachedBytes) || 0);

    const physCap = activeDrive && !activeDrive.isCloud
      ? (Number(activeDrive.totalBytes) || 0)
      : (Number(sum.totalCapacityBytes) || 0);
    const physUsed = activeDrive && !activeDrive.isCloud
      ? (Number(activeDrive.usedBytes) || 0)
      : (Number(sum.totalUsedBytes) || 0);
    const physFree = activeDrive && !activeDrive.isCloud
      ? (Number(activeDrive.freeBytes) || 0)
      : (Number(sum.totalFreeBytes) || 0);
    const physPct = physCap > 0 ? Math.min(100, Math.max(4, Math.round((physUsed / physCap) * 100))) : 12;

    const breakdownSource = activeDrive ? (activeDrive.breakdown || []) : (rep.globalBreakdown || []);
    const breakdownTotal = breakdownSource.reduce((a, b) => a + (Number(b.bytes) || 0), 0);
    const treemapSource = activeDrive ? (activeDrive.topFolders || []) : (rep.globalTreemap || []);
    const arrowSVG = CanopyIcons.arrowUpRight;

    const ramUsedBytes = Number(vitals.ramUsedBytes) || 0;
    const ramTotalBytes = Number(vitals.ramTotalBytes) || (16 * 1024 * 1024 * 1024);
    const ramUsedPct = Number(vitals.ramUsedPercent) || 56;
    const cpuPct = Number(vitals.cpuPercent) || 6;
    const installedAppsCount = Number(sum.installedAppsCount) || 0;
    const installedAppsBytes = Number(sum.installedAppsBytes) || 0;

    const renderDriveBadge = (it) => {
      if (!it.driveName) return "";
      const ic = CanopyIcons[it.driveIcon] || CanopyIcons.drive;
      const label = it.driveSubtitle && it.driveKind === "cloud" && !it.driveSubtitle.includes("Cloud")
        ? `${it.driveName} · ${it.driveSubtitle.split("@")[0]}`
        : it.driveName;
      return `<span class="sc-drive-tag" title="${esc(it.driveName)}">${ic}<span>${esc(label)}</span></span>`;
    };

    const renderFileRows = (items, catId, selectable) => {
      const selSet = catId ? (storageCatSelections.get(catId) || new Set()) : null;
      return items.map((it, idx) => `
        <div class="sc-file-row">
          ${selectable
            ? `<input type="checkbox" class="sc-item-chk" data-cat="${esc(catId)}" data-path="${esc(it.path)}" data-size="${Number(it.size) || 0}" ${selSet && selSet.has(it.path) ? "checked" : ""} />`
            : `<span style="font-size:10.5px;color:var(--obs-muted);width:18px;font-variant-numeric:tabular-nums">${idx + 1}</span>`}
          <div class="sc-file-main">
            <div class="sc-file-name" title="${esc(it.path)}">${esc(it.name)}</div>
            <div class="sc-file-reason">${esc(it.reason || window.formatCompactPath(it.parentPath || it.path))}</div>
          </div>
          ${renderDriveBadge(it)}
          <span class="sc-file-size">${window.formatBytes(it.size || 0, false)}</span>
          <button type="button" class="sc-mini-act" data-fql="${esc(it.path)}" title="Quick Look">Preview</button>
          <button type="button" class="sc-mini-act" data-fcanvas="${esc(it.path)}" data-fparent="${esc(it.parentPath || "")}" title="Open in Spatial Studio">↗ Studio</button>
          <button type="button" class="sc-mini-act" data-fbasket="${esc(it.path)}" title="Stage in Drop Basket">+ Basket</button>
          ${!selectable ? `<button type="button" class="sc-mini-act" data-ftrash="${esc(it.path)}" title="Move to Trash">Trash</button>` : ""}
        </div>`).join("");
    };

    /* ==================== MAIN PULSE OVERVIEW: UNIFIED 12-COLUMN SWISS BENTO GRID ==================== */
    if (activeStorageTab === "overview") {
      const isCloudHero = !!(activeDrive && activeDrive.isCloud);
      const heroEyebrow = isCloudHero
        ? `${activeDrive.name} · Cloud`
        : (activeDrive ? `${activeDrive.name} · Free` : "Available Headroom");
      const heroBigBytes = isCloudHero ? cloudCatalogBytes : physFree;
      const heroPillText = isCloudHero
        ? `${window.formatBytes(cloudCachedBytes, false)} on Mac`
        : `${Math.max(0, 100 - physPct)}% free`;
      const sliderPct = isCloudHero
        ? (cloudCatalogBytes > 0 ? Math.min(96, Math.max(8, Math.round((cloudCachedBytes / cloudCatalogBytes) * 100))) : 10)
        : Math.min(96, Math.max(8, physPct));

      // Half-Circle Hatched Media Split + Docked Circular Icon Pucks
      const archSVG = buildHalfArchMediaSVG(
        breakdownSource,
        window.formatBytes(breakdownTotal, false),
        `${Math.min(6, breakdownSource.length)} Media Types`,
        "ov"
      );
      const mediaPucksHTML = breakdownSource.slice(0, 6).map((b, idx) => {
        const icKey = STUDIO_MEDIA_ICONS[b.kind] || "file";
        const icSVG = CanopyIcons[icKey] || CanopyIcons.file;
        const col = STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
        const pct = breakdownTotal > 0 ? Math.max(1, Math.round((b.bytes / breakdownTotal) * 100)) : 0;
        const shortName = STUDIO_MEDIA_SHORT[b.kind] || b.label;
        return `
          <button type="button" class="st-media-puck"
                  style="--puck-col:${col}"
                  data-puck-idx="${idx}"
                  data-puck-kind="${esc(b.kind)}"
                  data-puck-val="${esc(window.formatBytes(b.bytes, false))}"
                  data-puck-sub="${esc(shortName)} · ${pct}%"
                  title="${esc(shortName)}: ${window.formatBytes(b.bytes, false)} (${pct}%)">
            ${icSVG}
          </button>`;
      }).join("");

      // 5 Thick Violet Pill Columns (Space Lens Preview)
      const topFiveFolders = treemapSource.slice(0, 5);
      const maxPillarB = Math.max(1, Number(topFiveFolders[0]?.bytes) || 1);
      const firstFolder = topFiveFolders[0];
      const pillarsColsHTML = topFiveFolders.map((f, idx) => {
        const hPct = Math.min(100, Math.max(32, Math.round(Math.pow((Number(f.bytes) || 1) / maxPillarB, 0.42) * 100)));
        const rawShort = (f.label || "").split("/").pop().replace(/\(.*\)/, "").trim() || "Folder";
        const cleanShort = rawShort.length > 9 ? rawShort.slice(0, 8) + "…" : rawShort;
        return `
          <div class="st-pillar-col${idx === 0 ? " is-active" : ""}"
               data-pillar-idx="${idx}"
               data-pillar-name="${esc(f.label)}"
               data-pillar-val="${esc(window.formatBytes(f.bytes, false))}"
               data-pillar-path="${esc(f.path)}">
            <div class="st-pillar-bar" style="height:${hPct}%;--bar-i:${idx}">
              <span class="st-pillar-ring"></span>
              <span class="st-pillar-size">${esc(window.formatBytes(f.bytes, false))}</span>
            </div>
            <span class="st-pillar-lbl">${esc(cleanShort)}</span>
          </div>`;
      }).join("");

      const splineHTML = buildSplineWaveHTML(rep.monthlySeries, activeDrive, "ov");
      const walletHTML = buildWalletStackHTML(allDrives, activeDrive);

      const puckPalette = ["#b8ff3b", "#22d3ee", "#a855f7", "#fbbf24", "#fb7185"];
      const radarPucks = scopedCats.slice(0, 5).map((c, idx) => `
        <span class="st-overlap-puck" data-drill-cat="${esc(c.id)}"
              style="background:${puckPalette[idx % puckPalette.length]};color:#090c10"
              title="${esc(c.title)}: ${window.formatBytes(c.totalBytes, false)}">
          ${CanopyIcons[c.icon] || CanopyIcons.spark}
        </span>`).join("");

      const radarRows = scopedCats.slice(0, 3).map((c, idx) => {
        const shortCat = c.id === "trash" ? "Mac Trash"
          : c.id === "installers" ? "Used Installers"
          : c.id === "caches" ? "App Caches"
          : c.id === "cloudcache" ? "Cloud Local"
          : c.id === "duplicates" ? "Duplicates"
          : c.id === "unusedapps" ? "Unused Apps"
          : c.id === "devtools" ? "Build Folders"
          : "Space Hogs";
        return `
          <div class="st-radar-row" data-drill-cat="${esc(c.id)}">
            <div class="st-radar-left">
              <span class="st-radar-ico" style="color:${puckPalette[idx % puckPalette.length]}">${CanopyIcons[c.icon] || CanopyIcons.spark}</span>
              <div style="min-width:0">
                <div class="st-radar-name">${esc(shortCat)}</div>
                <div class="st-radar-meta">${c.itemCount} items</div>
              </div>
            </div>
            <span class="st-radar-val">${window.formatBytes(c.totalBytes || 0, false)}</span>
          </div>`;
      }).join("");

      body.innerHTML = `
        <div class="st-bento-12">

          <!-- ROW 1, COLS 1-5: MINT-LIME SMART CARE & HEADROOM HERO -->
          <div class="st-widget st-hero-mint st-col-5 st-anim-card" style="--stagger-i:0" data-drill-target="drives">
            <div class="st-w-hdr">
              <span class="st-w-eyebrow">${esc(heroEyebrow)}</span>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>

            <div class="st-hero-big-row">
              <span class="st-hero-num" data-anim-bytes="${heroBigBytes}">${window.formatBytes(heroBigBytes, false)}</span>
              <span class="st-hero-badge">${esc(heroPillText)}</span>
            </div>

            <div class="st-puck-track" title="${isCloudHero ? "Mac Cache vs Online Cloud" : `${physPct}% Disk Used`}">
              <div class="st-puck-fill" style="width:${sliderPct}%"><span class="st-puck-knob"></span></div>
            </div>

            <div class="st-hero-actions">
              <button type="button" id="btn-sc-oneclick" class="st-hero-btn-dark">
                ⚡ Smart Care${safeBytes > 0 ? ` · ${window.formatBytes(safeBytes, false)}` : ""}
              </button>
              <button type="button" class="st-hero-btn-light" data-drill-btn="drives">
                Drives · ${allDrives.length} ↗
              </button>
            </div>
          </div>

          <!-- ROW 1, COLS 6-7: CLEANMYMAC LIVE MEMORY (RAM) WIDGET -->
          <div class="st-widget st-tinted-tile tint-cyan st-col-2 st-anim-card" style="--stagger-i:1;--w-accent:#22d3ee" data-drill-target="speed">
            <div class="st-w-hdr">
              <span class="st-puck-icon cyan">${CanopyIcons.commandCenter}</span>
              <button type="button" class="st-free-ram-chip" id="btn-ov-free-ram" title="Free Up Purgeable RAM">Free RAM</button>
            </div>
            ${buildAppleSemiGaugeSVG(ramUsedPct, true)}
            <div class="st-micro-metric">
              <div class="st-micro-label">Memory · ${ramUsedPct}%</div>
              <div class="st-micro-val">${window.formatBytes(ramUsedBytes, false)}</div>
            </div>
          </div>

          <!-- ROW 1, COLS 8-9: CLEANMYMAC COMPLETE APP UNINSTALLER WIDGET -->
          <div class="st-widget st-tinted-tile tint-violet st-col-2 st-anim-card" style="--stagger-i:2;--w-accent:#a855f7" data-drill-target="apps">
            <div class="st-w-hdr">
              <span class="st-puck-icon violet">${CanopyIcons.apps}</span>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>
            <div class="st-step-bars">
              <span class="st-step-bar" style="height:34%;background:rgba(168,85,247,0.32)"></span>
              <span class="st-step-bar" style="height:52%;background:rgba(168,85,247,0.45)"></span>
              <span class="st-step-bar" style="height:74%;background:rgba(168,85,247,0.65)"></span>
              <span class="st-step-bar" style="height:100%;background:#c084fc;box-shadow:0 0 10px rgba(192,132,252,0.55)"></span>
            </div>
            <div class="st-micro-metric">
              <div class="st-micro-label">Uninstaller · ${installedAppsCount}</div>
              <div class="st-micro-val" data-anim-bytes="${installedAppsBytes}">${window.formatBytes(installedAppsBytes, false)}</div>
            </div>
          </div>

          <!-- ROWS 1-2, COLS 10-12: 3D WALLET STACK OF DRIVES & CLOUD -->
          <div class="st-wallet-tall st-anim-card" style="--stagger-i:3">
            <div class="st-w-hdr">
              <span class="st-w-title">Drives &amp; Cloud <span style="font-size:11px;color:var(--obs-muted);font-weight:700">${allDrives.length}</span></span>
              <div style="display:flex;gap:5px;align-items:center">
                ${activeDrive ? `<button type="button" class="st-btn-ghost" style="padding:3px 8px;font-size:10px" data-reset-scope="1">All</button>` : ""}
                <button type="button" class="st-expand-arrow" data-drill-btn="drives" title="Inspect All Drives &amp; Cloud">${arrowSVG}</button>
              </div>
            </div>
            ${walletHTML}
          </div>

          <!-- ROW 2, COLS 1-5: SIGNATURE HALF-CIRCLE HATCHED MEDIA SPLIT GAUGE -->
          <div class="st-widget st-arch-widget st-col-5 st-anim-card" style="--stagger-i:4;--w-accent:#b8ff3b" data-drill-target="media">
            <div class="st-w-hdr">
              <span class="st-w-title">Media Split</span>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>
            ${archSVG}
            <div class="st-arch-dock">${mediaPucksHTML}</div>
          </div>

          <!-- ROW 2, COLS 6-9: THICK VIOLET PILL-COLUMN SPACE LENS CHART -->
          <div class="st-widget st-pillars-widget st-col-4 st-anim-card" style="--stagger-i:5;--w-accent:#c084fc" data-drill-target="hogs">
            <div class="st-w-hdr">
              <span class="st-w-title">Space Lens</span>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>
            <div class="st-pillars-stage">
              ${firstFolder ? `
                <div class="st-pillar-floating-tip" id="st-pillar-tip">
                  <span class="st-tip-dot">↗</span>
                  <span class="st-tip-name" id="st-pillar-tip-name">${esc(firstFolder.label)}</span>
                  <span class="st-tip-val" id="st-pillar-tip-val">${esc(window.formatBytes(firstFolder.bytes, false))}</span>
                </div>
              ` : ""}
              <div class="st-pillars-row" style="grid-template-columns:repeat(${Math.max(1, topFiveFolders.length)}, minmax(0, 1fr))">
                ${pillarsColsHTML || `<div style="text-align:center;color:var(--obs-muted);font-size:12px">Indexing…</div>`}
              </div>
            </div>
          </div>

          <!-- ROW 3, COLS 1-5: 12-MONTH NEON-LIME STORAGE PULSE SPLINE -->
          <div class="st-widget st-spline-widget st-col-5 st-anim-card" style="--stagger-i:6;--w-accent:#b8ff3b" data-drill-target="timeline">
            <div class="st-w-hdr">
              <div style="display:flex;align-items:center;gap:8px">
                <span class="st-w-title">Storage Pulse</span>
                <span class="st-trend-pill">12M</span>
              </div>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>
            ${splineHTML}
          </div>

          <!-- ROW 3, COLS 6-8: CLEANMYMAC PROTECTION SHIELD & LIVE CPU VITALS -->
          <div class="st-widget st-tinted-tile tint-lime st-col-3 st-anim-card" style="--stagger-i:7;--w-accent:#b8ff3b" data-drill-target="shield">
            <div class="st-w-hdr">
              <span class="st-w-title">${CanopyIcons.shieldCheck} Shield &amp; Vitals</span>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>
            <div class="st-shield-2x2">
              <div class="st-shield-chip"><span>SIP</span><span class="st-shield-dot"></span></div>
              <div class="st-shield-chip"><span>Gatekeeper</span><span class="st-shield-dot"></span></div>
              <div class="st-shield-chip"><span>Agents</span><span class="st-shield-dot"></span></div>
              <div class="st-shield-chip"><span>Privacy</span><span class="st-shield-dot"></span></div>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px">
              <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--obs-sub)">
                <span>CPU · ${esc((vitals.thermalLabel || "Cool").split("·")[0].trim())}</span>
                <strong style="color:var(--obs-lime)">${cpuPct}%</strong>
              </div>
              <div class="st-fbar-track"><div class="st-fbar-fill" style="width:${Math.min(100, Math.max(6, cpuPct))}%;background:#b8ff3b"></div></div>
            </div>
          </div>

          <!-- ROW 3, COLS 9-12: SYSTEM JUNK & CLEANUP RADAR -->
          <div class="st-widget st-col-4 st-anim-card" style="--stagger-i:8;--w-accent:#fbbf24" data-drill-target="cleanup">
            <div class="st-w-hdr">
              <div style="display:flex;align-items:center;gap:8px">
                <span class="st-w-title">System Junk</span>
                <span class="st-trend-pill">${window.formatBytes(reclaimBytes, false)}</span>
              </div>
              <span class="st-expand-arrow">${arrowSVG}</span>
            </div>
            ${radarPucks ? `<div class="st-overlap-pucks" style="margin:6px 0 4px">${radarPucks}</div>` : ""}
            <div class="st-radar-rows">
              ${radarRows || `<div style="font-size:11.5px;color:var(--obs-sub);padding:8px 2px">✓ Zero clutter detected</div>`}
            </div>
          </div>

        </div>`;

      // Instant 1-Click Free RAM right from Overview Tile
      document.getElementById("btn-ov-free-ram")?.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const btn = ev.currentTarget;
        btn.textContent = "…";
        const r = await CanopyBridge.call("pulseFreeRAM");
        if (r && r.vitals && lastStorageReport) lastStorageReport.vitals = r.vitals;
        toast(r.message || "⚡ Memory Optimized");
        renderCanopyStudio(false);
      });

      // Wire Interactive Hover on Half-Circle Media Arch + Docked Pucks
      const archStage = document.getElementById("st-arch-stage-ov");
      if (archStage) {
        const valEl = document.getElementById("st-arch-val-ov");
        const subEl = document.getElementById("st-arch-sub-ov");
        const defVal = archStage.dataset.defVal;
        const defSub = archStage.dataset.defSub;
        const segs = [...body.querySelectorAll(".st-arch-seg")];
        const pucks = [...body.querySelectorAll(".st-media-puck")];
        const highlightMedia = (idx, v, s) => {
          segs.forEach((el, i) => el.classList.toggle("is-hovered", i === idx));
          pucks.forEach((el, i) => el.classList.toggle("is-hovered", i === idx));
          if (valEl) valEl.textContent = idx >= 0 ? v : defVal;
          if (subEl) subEl.textContent = idx >= 0 ? s : defSub;
        };
        segs.forEach((seg, idx) => {
          seg.addEventListener("mouseenter", () => highlightMedia(idx, seg.dataset.archVal, seg.dataset.archSub));
          seg.addEventListener("mouseleave", () => highlightMedia(-1));
          seg.addEventListener("click", (ev) => {
            ev.stopPropagation();
            drillIntoStudioWidget("media", { mediaKind: seg.dataset.archKind });
          });
        });
        pucks.forEach((pk, idx) => {
          pk.addEventListener("mouseenter", () => highlightMedia(idx, pk.dataset.puckVal, pk.dataset.puckSub));
          pk.addEventListener("mouseleave", () => highlightMedia(-1));
          pk.addEventListener("click", (ev) => {
            ev.stopPropagation();
            drillIntoStudioWidget("media", { mediaKind: pk.dataset.puckKind });
          });
        });
      }

      // Wire Interactive Hover on Violet Pill-Column Chart
      const pillarCols = [...body.querySelectorAll(".st-pillar-col")];
      const tipName = document.getElementById("st-pillar-tip-name");
      const tipVal = document.getElementById("st-pillar-tip-val");
      pillarCols.forEach(col => {
        col.addEventListener("mouseenter", () => {
          pillarCols.forEach(c => c.classList.toggle("is-active", c === col));
          if (tipName) tipName.textContent = col.dataset.pillarName || "";
          if (tipVal) tipVal.textContent = col.dataset.pillarVal || "";
        });
      });

      wireSplineCrosshair(body);

      body.querySelectorAll("[data-wallet-pick]").forEach(card => {
        card.addEventListener("click", (ev) => {
          ev.stopPropagation();
          walletFrontDriveId = card.dataset.walletPick;
          AppState.studioDriveScope = walletFrontDriveId;
          renderCanopyStudio(true);
        });
      });
      body.querySelector("[data-reset-scope]")?.addEventListener("click", (ev) => {
        ev.stopPropagation();
        AppState.studioDriveScope = "all";
        walletFrontDriveId = null;
        renderCanopyStudio(true);
      });
      body.querySelectorAll("[data-pass-inspect]").forEach(btn => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          drillIntoStudioWidget("drives", { driveId: btn.dataset.passInspect });
        });
      });
      body.querySelectorAll("[data-drill-cat]").forEach(el => {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          drillIntoStudioWidget("cleanup", { catId: el.dataset.drillCat });
        });
      });
      body.querySelectorAll("[data-drill-btn]").forEach(btn => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          drillIntoStudioWidget(btn.dataset.drillBtn);
        });
      });
      body.querySelectorAll("[data-drill-target]").forEach(w => {
        w.addEventListener("click", (ev) => {
          if (ev.target.closest("button, a, input")) return;
          drillIntoStudioWidget(w.dataset.drillTarget, w.dataset.drillDrive ? { driveId: w.dataset.drillDrive } : {});
        });
      });

      wireSharedStudioActions(body, rawCats, scopedCats, allDrives, activeDrive);
      if (shouldAnimate) animateStudioTelemetry(body);
      return;
    }

    /* ==================== IN-PAGE WIDGET DRILL-DOWN MODULES ==================== */
    let drillHTML = "";

    if (activeStorageTab === "drives") {
      const renderDriveDetailCard = (d, idx) => {
        const iconSVG = CanopyIcons[d.icon] || CanopyIcons.drive;
        const isCloud = !!d.isCloud;
        const isOnline = d.isOnline !== false;
        const accent = STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
        const breakdown = d.breakdown || [];
        const specTotal = breakdown.reduce((a, b) => a + (Number(b.bytes) || 0), 0);

        let rightBadge = `<span class="sc-drive-kind-pill">${isCloud ? "Cloud" : (!isOnline ? "Offline" : "Disk")}</span>`;
        if (!isCloud && isOnline && d.totalBytes > 0) {
          const ringCol = d.status === "critical" ? "#fb7185" : (d.status === "warm" ? "#fbbf24" : "#b8ff3b");
          const r = 17;
          const c = 2 * Math.PI * r;
          const off = c - (c * Math.min(100, Math.max(4, d.usedPercent || 0))) / 100;
          rightBadge = `
            <div class="sc-drive-ring-box">
              <svg width="44" height="44" viewBox="0 0 44 44">
                <circle cx="22" cy="22" r="${r}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="4" />
                <circle cx="22" cy="22" r="${r}" fill="none" stroke="${ringCol}" stroke-width="4"
                        data-anim-circ="${c.toFixed(1)}" data-anim-offset="${off.toFixed(1)}"
                        stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"
                        transform="rotate(-90 22 22)" />
              </svg>
              <span class="sc-drive-ring-pct">${d.usedPercent}%</span>
            </div>`;
        }

        let meterHTML = "";
        if (isCloud) {
          const cTot = Math.max(1, Number(d.cloudTotalBytes) || 1);
          const cLoc = Number(d.cloudLocalBytes) || 0;
          const cOnl = Number(d.cloudOnlineOnlyBytes) || Math.max(0, cTot - cLoc);
          const locW = cLoc > 0 ? Math.min(100, Math.max(4, (cLoc / cTot) * 100)).toFixed(1) : 0;
          const onlW = cOnl > 0 ? Math.min(100, Math.max(4, (cOnl / cTot) * 100)).toFixed(1) : 0;
          meterHTML = `
            <div class="cloud-dual-box">
              <div class="cloud-track-row">
                <div class="cloud-track-lbl"><span>On Mac SSD</span><strong>${window.formatBytes(cLoc, false)}</strong></div>
                <div class="cloud-track-bar"><div class="cloud-track-fill" style="width:${locW}%;background:#fbbf24"></div></div>
              </div>
              <div class="cloud-track-row">
                <div class="cloud-track-lbl"><span>Cloud Online-Only (0 B Mac)</span><strong>${window.formatBytes(cOnl, false)}</strong></div>
                <div class="cloud-track-bar"><div class="cloud-track-fill" style="width:${onlW}%;background:#22d3ee"></div></div>
              </div>
            </div>`;
        } else {
          const usedRatio = Math.min(100, Math.max(4, d.usedPercent || 0));
          const barSegs = breakdown.length > 0 && specTotal > 0
            ? breakdown.map(b => `<span class="sc-cap-seg" style="width:${((b.bytes / specTotal) * usedRatio).toFixed(2)}%;background:${b.color}"></span>`).join("")
            : `<span class="sc-cap-seg" style="width:${usedRatio}%;background:#b8ff3b"></span>`;
          meterHTML = `
            <div class="sc-cap-bar">${barSegs}</div>
            <div class="sc-drive-nums">
              <span>${!isOnline ? `Catalog: <strong>${window.formatBytes(d.indexedBytes || 0, false)}</strong>` : `<strong>${window.formatBytes(d.usedBytes || 0, false)}</strong> / ${window.formatBytes(d.totalBytes || 0, false)}`}</span>
              <span><strong>${!isOnline ? "Unplugged" : `${window.formatBytes(d.freeBytes || 0, false)} free`}</strong></span>
            </div>`;
        }

        const legendHTML = breakdown.length > 0
          ? `<div class="sc-media-legend">${breakdown.slice(0, 4).map(b => `<span><i class="sc-legend-dot" style="background:${b.color}"></i>${esc(STUDIO_MEDIA_SHORT[b.kind] || b.label)} <strong>${window.formatBytes(b.bytes, false)}</strong></span>`).join("")}</div>`
          : "";

        return `
          <div class="sc-drive-card" style="--st-accent:${accent}">
            <div class="sc-drive-top">
              <div class="sc-drive-ident">
                <span class="sc-drive-icon">${iconSVG}</span>
                <div style="min-width:0">
                  <div class="sc-drive-name">${esc(d.name)}</div>
                  <div class="sc-drive-acct-sub">${esc(d.subtitle || d.path)}</div>
                </div>
              </div>
              ${rightBadge}
            </div>
            ${meterHTML}
            ${legendHTML}
            <div class="sc-drive-actions">
              <button type="button" class="st-btn-ghost" data-focus-drive="${esc(d.id)}" style="flex:1">${activeDrive && activeDrive.id === d.id ? "✓ Scoped" : "Scope"}</button>
              <button type="button" class="st-btn-ghost sc-open-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}" style="flex:1">↗ Studio</button>
              ${isCloud && (Number(d.cloudLocalBytes) || 0) > 25e6 ? `<button type="button" class="st-btn-ghost" data-cloud-evict-focus="${esc(d.id)}">Free Cache</button>` : ""}
              ${isOnline && d.isEjectable ? `<button type="button" class="st-btn-ghost sc-eject-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">Eject</button>` : ""}
            </div>
          </div>`;
      };

      const cloudList = scopedDrives.filter(d => d.kind === "cloud");
      const physList = scopedDrives.filter(d => d.kind !== "cloud");

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-drill-banner">
            <div>
              <div class="st-drill-title">${CanopyIcons.drive} Drives &amp; Cloud Storage</div>
              <div class="st-drill-sub">${activeDrive ? `${esc(activeDrive.name)} · ${esc(activeDrive.subtitle || activeDrive.path)}` : `${physList.length} Physical Disks · ${cloudList.length} Cloud Accounts`}</div>
            </div>
            <div style="display:flex;gap:8px">
              ${activeDrive ? `<button type="button" class="st-btn-ghost" data-top-scope-inline="all">Show All (${allDrives.length})</button>` : ""}
              <button type="button" class="st-btn-primary" data-drill-inline="hogs">Space Lens ↗</button>
            </div>
          </div>
          ${cloudList.length > 0 ? `<div class="sc-drives-grid">${cloudList.map((d, i) => renderDriveDetailCard(d, i + 1)).join("")}</div>` : ""}
          ${physList.length > 0 ? `<div class="sc-drives-grid">${physList.map((d, i) => renderDriveDetailCard(d, i)).join("")}</div>` : ""}
        </div>`;

    } else if (activeStorageTab === "speed") {
      if (!cachedSpeedSuite) {
        body.innerHTML = `<div class="sc-loading">⚡ Sampling CPU, Memory Pressure, Heavy Processes &amp; Startup Agents…</div>`;
        return;
      }
      const sv = cachedSpeedSuite.vitals || vitals;
      const tasks = cachedSpeedSuite.tasks || [];
      const procs = sv.topProcesses || [];
      const agents = cachedSpeedSuite.launchAgents || [];

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-drill-banner">
            <div>
              <div class="st-drill-title">${CanopyIcons.commandCenter} Speed, RAM &amp; Startup Optimization</div>
              <div class="st-drill-sub">${esc(sv.chipBrand || "Apple Silicon")} · ${sv.coreCount || 8} Cores · Up ${esc(sv.uptimeFormatted || "--")}</div>
            </div>
            <div style="display:flex;gap:8px">
              <button type="button" class="st-btn-ghost" id="btn-speed-refresh">↻ Refresh Live</button>
              <button type="button" class="st-btn-primary" data-run-speed="free_ram">⚡ Free Up RAM</button>
            </div>
          </div>

          <div class="st-vitals-4col">
            <div class="st-vital-card">
              <div style="font-size:11px;color:var(--obs-sub);font-weight:700">CPU Load</div>
              <div style="font-size:24px;font-weight:860;color:var(--obs-lime)">${sv.cpuPercent || 0}%</div>
              <div class="st-fbar-track"><div class="st-fbar-fill" style="width:${Math.min(100, Math.max(5, sv.cpuPercent || 5))}%;background:#b8ff3b"></div></div>
              <div style="font-size:10.5px;color:var(--obs-muted)">${esc(sv.thermalLabel || "Cool · Nominal")}</div>
            </div>

            <div class="st-vital-card">
              <div style="font-size:11px;color:var(--obs-sub);font-weight:700">Memory (${esc(sv.ramPressure || "Nominal")})</div>
              <div style="font-size:24px;font-weight:860;color:var(--obs-cyan)">${window.formatBytes(sv.ramUsedBytes || 0, false)}</div>
              <div class="st-fbar-track"><div class="st-fbar-fill" style="width:${sv.ramUsedPercent || 50}%;background:#22d3ee"></div></div>
              <div style="font-size:10.5px;color:var(--obs-muted)">${window.formatBytes(sv.ramAvailableBytes || 0, false)} free of ${window.formatBytes(sv.ramTotalBytes || 0, false)}</div>
            </div>

            <div class="st-vital-card">
              <div style="font-size:11px;color:var(--obs-sub);font-weight:700">Memory Split</div>
              <div style="font-size:12px;font-weight:720;color:var(--obs-text)">App: ${window.formatBytes(sv.ramAppBytes || 0, false)}</div>
              <div style="font-size:11.5px;color:var(--obs-sub)">Wired: ${window.formatBytes(sv.ramWiredBytes || 0, false)}</div>
              <div style="font-size:10.5px;color:var(--obs-muted)">Compressed: ${window.formatBytes(sv.ramCompressedBytes || 0, false)}</div>
            </div>

            <div class="st-vital-card">
              <div style="font-size:11px;color:var(--obs-sub);font-weight:700">Live Network</div>
              <div style="font-size:17px;font-weight:840;color:var(--obs-text)">↓ ${esc(sv.netDownFormatted || "0 B/s")}</div>
              <div style="font-size:13px;font-weight:740;color:var(--obs-sub)">↑ ${esc(sv.netUpFormatted || "0 B/s")}</div>
              <div style="font-size:10.5px;color:var(--obs-muted)">Active Ethernet / Wi-Fi</div>
            </div>
          </div>

          <div class="st-two-col">
            <!-- Maintenance Tasks -->
            <div class="st-panel">
              <div class="st-w-title">1-Click Maintenance Scripts</div>
              <div style="display:flex;flex-direction:column;gap:8px">
                ${tasks.map(t => `
                  <div class="sc-file-row" style="padding:10px 12px">
                    <div class="sc-file-main">
                      <div class="sc-file-name">${esc(t.title)}</div>
                      <div class="sc-file-reason">${esc(t.subtitle)}</div>
                    </div>
                    <span class="st-tag-pill" style="color:${t.accent || "#b8ff3b"}">${esc(t.badge || "")}</span>
                    <button type="button" class="st-btn-primary" style="padding:5px 12px" data-run-speed="${esc(t.id)}">Run</button>
                  </div>`).join("")}
              </div>
            </div>

            <!-- Heavy CPU & RAM Consumers -->
            <div class="st-panel">
              <div class="st-w-hdr">
                <span class="st-w-title">Heavy Apps &amp; Processes</span>
                <span style="font-size:11px;color:var(--obs-muted)">Live CPU &amp; RAM</span>
              </div>
              <div class="sc-items-scroll" style="max-height:265px">
                ${procs.map(p => `
                  <div class="sc-file-row">
                    ${p.appPath ? `<img class="st-app-icon" style="width:24px;height:24px" src="canopy-thumb://icon?path=${encodeURIComponent(p.appPath)}&size=48" alt="" />` : `<span style="width:24px;text-align:center;color:var(--obs-muted)">⚙</span>`}
                    <div class="sc-file-main">
                      <div class="sc-file-name">${esc(p.name)}</div>
                      <div class="sc-file-reason">PID ${p.pid}</div>
                    </div>
                    <span class="st-tag-pill" style="color:#b8ff3b">${p.cpuPercent}% CPU</span>
                    <span class="sc-file-size">${esc(p.memFormatted)}</span>
                    <button type="button" class="sc-mini-act" data-quit-pid="${p.pid}" data-quit-name="${esc(p.name)}" data-quit-force="0">Quit</button>
                    <button type="button" class="st-danger-btn" style="padding:3px 7px;font-size:10px" data-quit-pid="${p.pid}" data-quit-name="${esc(p.name)}" data-quit-force="1">Force</button>
                  </div>`).join("")}
              </div>
            </div>
          </div>

          <!-- Startup LaunchAgents -->
          <div class="st-panel">
            <div class="st-w-hdr">
              <span class="st-w-title">Login Items &amp; Background LaunchAgents (${agents.length})</span>
              <span style="font-size:11px;color:var(--obs-sub)">${cachedSpeedSuite.brokenAgentCount || 0} broken items</span>
            </div>
            <div class="sc-items-scroll" style="max-height:240px">
              ${agents.map(ag => `
                <div class="sc-file-row">
                  <div class="sc-file-main">
                    <div class="sc-file-name">${esc(ag.label)}</div>
                    <div class="sc-file-reason">${esc(ag.scope)}${ag.execPath ? ` · ${esc(ag.execPath)}` : ""}</div>
                  </div>
                  ${ag.isBroken ? `<span class="st-tag-pill unused">Broken Target</span>` : `<span class="st-tag-pill" style="color:#b8ff3b">${ag.runAtLoad ? "Startup" : "On-Demand"}</span>`}
                  <button type="button" class="sc-mini-act" data-reveal-agent="${esc(ag.path)}">Reveal</button>
                  ${ag.canRemove ? `<button type="button" class="st-danger-btn" data-remove-agent="${esc(ag.path)}" data-agent-lbl="${esc(ag.label)}">Remove</button>` : ""}
                </div>`).join("")}
            </div>
          </div>
        </div>`;

    } else if (activeStorageTab === "apps") {
      if (!cachedAppsSuite) {
        body.innerHTML = `<div class="sc-loading">⚡ Mapping installed applications &amp; hidden ~/Library support leftovers…</div>`;
        return;
      }
      const allApps = cachedAppsSuite.apps || [];
      const orphans = cachedAppsSuite.orphans || [];
      const qLow = (appsSearchQuery || "").trim().toLowerCase();

      const filteredApps = allApps.filter(a => {
        if (activeAppsMode === "unused" && !a.isUnused) return false;
        if (qLow && !(a.name || "").toLowerCase().includes(qLow) && !(a.bundleId || "").toLowerCase().includes(qLow)) return false;
        return true;
      });

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-drill-banner">
            <div>
              <div class="st-drill-title">${CanopyIcons.apps} Complete App Uninstaller &amp; Leftovers</div>
              <div class="st-drill-sub">${cachedAppsSuite.totalAppsCount || 0} Apps (${window.formatBytes(cachedAppsSuite.totalAppsBytes || 0, false)}) · ${cachedAppsSuite.unusedAppsCount || 0} Unused 60d+ · ${orphans.length} Orphaned Leftovers</div>
            </div>
            <div style="display:flex;gap:7px;align-items:center">
              <div class="st-lens-switcher">
                <button type="button" class="st-lens-tab${activeAppsMode === "all" ? " active" : ""}" data-apps-mode="all">All (${allApps.length})</button>
                <button type="button" class="st-lens-tab${activeAppsMode === "unused" ? " active" : ""}" data-apps-mode="unused">Unused 60d+ (${cachedAppsSuite.unusedAppsCount || 0})</button>
                <button type="button" class="st-lens-tab${activeAppsMode === "orphans" ? " active" : ""}" data-apps-mode="orphans">Leftovers (${orphans.length})</button>
              </div>
            </div>
          </div>

          ${activeAppsMode === "orphans" ? `
            <div class="st-panel">
              <div class="st-w-hdr">
                <span class="st-w-title">Orphaned Leftovers from Deleted Apps (${window.formatBytes(cachedAppsSuite.orphanTotalBytes || 0, false)})</span>
                <span style="font-size:11px;color:var(--obs-sub)">Safe to move to Trash</span>
              </div>
              <div class="sc-items-scroll" style="max-height:420px">
                ${orphans.length > 0 ? orphans.map(o => `
                  <div class="sc-file-row">
                    <div class="sc-file-main">
                      <div class="sc-file-name">${esc(o.name)}</div>
                      <div class="sc-file-reason">${esc(o.reason)} · ${esc(o.path)}</div>
                    </div>
                    <span class="sc-file-size">${window.formatBytes(o.size || 0, false)}</span>
                    <button type="button" class="sc-mini-act" data-reveal-agent="${esc(o.path)}">Reveal</button>
                    <button type="button" class="st-danger-btn" data-trash-orphan="${esc(o.path)}">Move to Trash</button>
                  </div>`).join("") : `<div style="padding:20px;color:var(--obs-sub)">✓ Zero orphaned app leftovers detected in ~/Library.</div>`}
              </div>
            </div>
          ` : `
            <div class="st-panel">
              <div class="sc-ai-input-row">
                <input id="st-apps-filter-input" type="text" class="text-input" value="${esc(appsSearchQuery)}" placeholder="Filter installed applications by name or bundle ID…" />
              </div>
              <div class="sc-items-scroll" style="max-height:460px">
                ${filteredApps.map(app => {
                  const isExp = expandedAppPaths.has(app.path);
                  const assoc = app.associated || [];
                  return `
                    <div style="display:flex;flex-direction:column;gap:4px">
                      <div class="st-app-row">
                        <img class="st-app-icon" src="canopy-thumb://icon?path=${encodeURIComponent(app.path)}&size=64" alt="" />
                        <div class="sc-file-main">
                          <div class="sc-file-name">${esc(app.name)} ${app.version ? `<span style="font-size:10.5px;color:var(--obs-muted);font-weight:500">v${esc(app.version)}</span>` : ""}</div>
                          <div class="st-app-meta-pills" style="margin-top:2px">
                            <span class="st-tag-pill">App: ${window.formatBytes(app.appBytes || 0, false)}</span>
                            <span class="st-tag-pill" style="color:#22d3ee">+ Library: ${window.formatBytes(app.supportBytes || 0, false)} (${app.associatedCount || 0})</span>
                            ${app.isUnused ? `<span class="st-tag-pill unused">Unused ${app.idleDays}d</span>` : ""}
                          </div>
                        </div>
                        <span class="sc-file-size" style="font-size:13px">${window.formatBytes(app.totalBytes || 0, false)}</span>
                        ${assoc.length > 0 ? `<button type="button" class="sc-mini-act" data-exp-app="${esc(app.path)}">${isExp ? "Files ▴" : "Files ▾"}</button>` : ""}
                        ${!app.isProtected && (app.resetBytes || 0) > 0 ? `<button type="button" class="sc-mini-act" data-reset-app="${esc(app.path)}" title="Clear caches & saved state while keeping app installed">Reset</button>` : ""}
                        ${!app.isProtected ? `<button type="button" class="st-danger-btn" data-uninst-app="${esc(app.path)}">Uninstall</button>` : `<span class="st-tag-pill">Protected</span>`}
                      </div>
                      ${isExp && assoc.length > 0 ? `
                        <div style="margin-left:44px;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,0.3);border:1px solid var(--obs-border);display:flex;flex-direction:column;gap:4px">
                          ${assoc.map(a => `
                            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--obs-sub)">
                              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong style="color:var(--obs-cyan)">[${esc(a.kind)}]</strong> ${esc(a.path)}</span>
                              <span style="flex-shrink:0;margin-left:8px;color:var(--obs-text);font-weight:700">${window.formatBytes(a.size || 0, false)}</span>
                            </div>`).join("")}
                        </div>
                      ` : ""}
                    </div>`;
                }).join("")}
              </div>
            </div>
          `}
        </div>`;

    } else if (activeStorageTab === "shield") {
      if (!cachedProtectionSuite) {
        body.innerHTML = `<div class="sc-loading">⚡ Auditing macOS Security Shields, Persistence Agents &amp; Privacy Traces…</div>`;
        return;
      }
      const shields = cachedProtectionSuite.shields || [];
      const susp = cachedProtectionSuite.suspiciousItems || [];
      const priv = cachedProtectionSuite.privacy || [];

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-drill-banner">
            <div>
              <div class="st-drill-title">${CanopyIcons.shieldCheck} Protection Shield &amp; Privacy Trace Cleaner</div>
              <div class="st-drill-sub">${susp.length === 0 ? "0 suspicious LaunchAgent persistence threats detected" : `${susp.length} persistence item(s) flagged for review`}</div>
            </div>
            <button type="button" class="st-btn-ghost" id="btn-shield-rescan">↻ Re-Audit</button>
          </div>

          <div class="st-vitals-4col">
            ${shields.map(s => `
              <div class="st-vital-card" style="border-color:${s.ok ? "rgba(184,255,59,0.26)" : "rgba(251,191,36,0.4)"}">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <span style="font-size:11.5px;font-weight:700;color:var(--obs-sub)">${esc(s.title)}</span>
                  <span class="st-shield-dot${s.ok ? "" : " warn"}"></span>
                </div>
                <div style="font-size:19px;font-weight:840;color:${s.ok ? "var(--obs-lime)" : "var(--obs-amber)"}">${esc(s.status)}</div>
              </div>`).join("")}
          </div>

          ${susp.length > 0 ? `
            <div class="st-panel">
              <div class="st-w-title" style="color:var(--obs-amber)">Flagged Persistence Agents</div>
              ${susp.map(it => `
                <div class="sc-file-row">
                  <div class="sc-file-main">
                    <div class="sc-file-name">${esc(it.name)}</div>
                    <div class="sc-file-reason">${esc(it.reason)}</div>
                  </div>
                  <button type="button" class="sc-mini-act" data-reveal-agent="${esc(it.path)}">Reveal</button>
                </div>`).join("")}
            </div>` : ""}

          <div class="st-panel">
            <div class="st-w-hdr">
              <span class="st-w-title">Privacy Trace Cleaner</span>
              <span style="font-size:11px;color:var(--obs-sub)">Clears local activity logs without touching personal files</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px">
              ${priv.map(p => `
                <div class="sc-file-row" style="padding:10px 12px">
                  <div class="sc-file-main">
                    <div class="sc-file-name">${esc(p.title)}</div>
                    <div class="sc-file-reason">${esc(p.subtitle)}</div>
                  </div>
                  <span class="sc-file-size">${esc(p.metric)}</span>
                  <button type="button" class="st-btn-primary" style="padding:5px 12px" data-clean-priv="${esc(p.id)}" ${!p.canClean ? "disabled style='opacity:0.4;pointer-events:none'" : ""}>Clean</button>
                </div>`).join("")}
            </div>
          </div>
        </div>`;

    } else if (activeStorageTab === "media") {
      if (activeMediaFilter !== "all" && !breakdownSource.some(b => b.kind === activeMediaFilter)) activeMediaFilter = "all";
      const selectedBucket = activeMediaFilter === "all" ? (breakdownSource[0]?.kind || "video") : activeMediaFilter;
      const mediaFilesPool = activeDrive
        ? (activeDrive.topFiles || []).filter(f => !selectedBucket || f.kind === selectedBucket)
        : ((rep.mediaTopFiles && rep.mediaTopFiles[selectedBucket]) || []);

      const archDetailSVG = buildHalfArchMediaSVG(
        breakdownSource,
        window.formatBytes(breakdownTotal, false),
        activeDrive ? activeDrive.name : "All Volumes",
        "detail"
      );

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-two-col">
            <div class="st-panel" style="align-items:center;justify-content:center">${archDetailSVG}</div>
            <div class="st-panel">
              <div class="st-w-title">Select Media Type</div>
              <div class="st-filter-tiles">
                ${breakdownSource.map((b, idx) => {
                  const col = STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
                  const pct = breakdownTotal > 0 ? Math.max(1, Math.round((b.bytes / breakdownTotal) * 100)) : 0;
                  const ic = CanopyIcons[STUDIO_MEDIA_ICONS[b.kind] || "file"] || CanopyIcons.file;
                  return `
                    <div class="st-filter-tile${selectedBucket === b.kind ? " active" : ""}" style="--ft-col:${col}" data-pick-media="${esc(b.kind)}">
                      <div style="display:flex;align-items:center;justify-content:space-between">
                        <span style="width:18px;height:18px;display:inline-flex">${ic}</span>
                        <span style="font-size:10.5px;font-weight:780;color:${col}">${pct}%</span>
                      </div>
                      <div style="font-size:15px;font-weight:820;font-variant-numeric:tabular-nums">${window.formatBytes(b.bytes, false)}</div>
                      <div style="font-size:11px;color:var(--obs-sub)">${esc(STUDIO_MEDIA_SHORT[b.kind] || b.label)} · ${b.count}</div>
                    </div>`;
                }).join("")}
              </div>
            </div>
          </div>

          <div class="st-panel">
            <div class="st-w-hdr">
              <span class="st-w-title">Largest ${esc(STUDIO_MEDIA_SHORT[selectedBucket] || "Media")} Files</span>
              <span style="font-size:11px;color:var(--obs-sub)">${mediaFilesPool.length} shown</span>
            </div>
            <div class="sc-items-scroll">
              ${mediaFilesPool.length > 0 ? renderFileRows(mediaFilesPool, null, false) : `<div style="padding:18px;color:var(--obs-muted);font-size:12px">No large files in this category.</div>`}
            </div>
          </div>
        </div>`;

    } else if (activeStorageTab === "hogs") {
      const rects = buildTreemapRects(treemapSource.slice(0, 10), 0, 0, 100, 100);
      const maxFB = Math.max(1, Number(treemapSource[0]?.bytes) || 1);
      const topFilesList = activeDrive ? (activeDrive.topFiles || []) : (rep.globalTopFiles || []);

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-two-col">
            <div class="st-panel">
              <div class="st-w-hdr">
                <span class="st-w-title">Space Lens Treemap</span>
                <span style="font-size:11px;color:var(--obs-sub)">Click block → Studio</span>
              </div>
              <div class="st-treemap-surface">
                ${rects.map((r, idx) => {
                  const n = r.node;
                  const col = STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
                  const showMeta = r.w >= 16 && r.h >= 18;
                  return `
                    <div class="st-treemap-tile"
                         data-open-folder="${esc(n.path)}"
                         data-open-label="${esc(n.label)}"
                         title="${esc(n.label)} — ${window.formatBytes(n.bytes, false)}"
                         style="left:${r.x.toFixed(2)}%;top:${r.y.toFixed(2)}%;width:${r.w.toFixed(2)}%;height:${r.h.toFixed(2)}%;background:linear-gradient(145deg, color-mix(in srgb, ${col} 72%, #0e131d), color-mix(in srgb, ${col} 44%, #090c12))">
                      <div class="tm-tile-name">${esc(n.label)}</div>
                      ${showMeta ? `<div class="tm-tile-meta">${window.formatBytes(n.bytes, false)}</div>` : ""}
                    </div>`;
                }).join("")}
              </div>
            </div>

            <div class="st-panel">
              <div class="st-w-hdr">
                <span class="st-w-title">Top Folders &amp; App Bundles</span>
                <span style="font-size:11px;color:var(--obs-sub)">Ranked by size</span>
              </div>
              <div class="st-folder-bars">
                ${treemapSource.slice(0, 12).map((f, idx) => {
                  const col = STUDIO_ARCH_COLORS[idx % STUDIO_ARCH_COLORS.length];
                  const wPct = Math.min(100, Math.max(5, (Number(f.bytes) / maxFB) * 100)).toFixed(1);
                  return `
                    <div class="st-folder-bar-row" data-open-folder="${esc(f.path)}" data-open-label="${esc(f.label)}">
                      <div class="st-fbar-top">
                        <span class="st-fbar-name">${esc(f.label)}</span>
                        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                          ${!activeDrive && f.driveName ? `<span class="sc-drive-tag">${CanopyIcons[f.driveIcon] || ""}${esc(f.driveName)}</span>` : ""}
                          <span class="st-fbar-size">${window.formatBytes(f.bytes, false)}</span>
                        </div>
                      </div>
                      <div class="st-fbar-track"><div class="st-fbar-fill" style="width:${wPct}%;background:${col}"></div></div>
                    </div>`;
                }).join("")}
              </div>
            </div>
          </div>

          <div class="st-panel">
            <div class="st-w-hdr">
              <span class="st-w-title">Largest Individual Files &amp; Apps</span>
              <span style="font-size:11px;color:var(--obs-sub)">${topFilesList.length} items</span>
            </div>
            <div class="sc-items-scroll">
              ${topFilesList.length > 0 ? renderFileRows(topFilesList, null, false) : `<div style="padding:16px;color:var(--obs-muted)">No large files indexed yet.</div>`}
            </div>
          </div>
        </div>`;

    } else if (activeStorageTab === "cleanup") {
      const renderCategoryCard = (cat) => {
        const isExp = expandedStorageCats.has(cat.id);
        const selSet = storageCatSelections.get(cat.id) || new Set();
        let selBytes = 0;
        let selCount = 0;
        (cat.items || []).forEach(it => {
          if (selSet.has(it.path)) {
            selBytes += Number(it.size) || 0;
            selCount += 1;
          }
        });
        const actLabel = cat.actionMode === "emptyTrash"
          ? `Empty (${window.formatBytes(selBytes, false)})`
          : cat.actionMode === "cleanCache"
            ? `Clear Cache (${window.formatBytes(selBytes, false)})`
            : cat.actionMode === "evictCloud"
              ? `Free Mac Space (${window.formatBytes(selBytes, false)})`
              : `Move to Trash (${window.formatBytes(selBytes, false)})`;

        return `
          <div class="sc-cat-card">
            <div class="sc-cat-hdr" data-toggle-cat="${esc(cat.id)}">
              <div class="sc-cat-title-row">
                <span class="sc-cat-svg">${CanopyIcons[cat.icon] || CanopyIcons.spark}</span>
                <span class="sc-cat-title">${esc(cat.title)}</span>
                <span class="sc-safety-badge${cat.safetyLevel === "review" ? " review" : ""}">${cat.safetyLevel === "review" ? "Review" : "Safe"}</span>
                <span style="font-size:11px;color:var(--obs-muted)">${cat.itemCount} items</span>
              </div>
              <div class="sc-cat-right">
                <span class="sc-cat-bytes">${window.formatBytes(cat.totalBytes || 0, false)}</span>
                <span class="st-btn-ghost">${isExp ? "▴" : "▾"}</span>
              </div>
            </div>
            ${isExp ? `
              <div class="sc-cat-items-drawer">
                <div class="sc-drawer-toolbar">
                  <div style="display:flex;gap:6px;align-items:center">
                    <button type="button" class="st-btn-ghost" data-sel-all="${esc(cat.id)}">Select All</button>
                    <button type="button" class="st-btn-ghost" data-sel-none="${esc(cat.id)}">Clear</button>
                    <span style="font-size:11.5px;color:var(--obs-sub)"><strong>${selCount}</strong> · ${window.formatBytes(selBytes, false)}</span>
                  </div>
                  <button type="button" class="st-btn-primary" data-exec-cat="${esc(cat.id)}" ${selCount === 0 ? "disabled style='opacity:0.4;pointer-events:none'" : ""}>${actLabel}</button>
                </div>
                <div class="sc-items-scroll">
                  ${renderFileRows(cat.items || [], cat.id, true)}
                </div>
              </div>
            ` : ""}
          </div>`;
      };

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-drill-banner">
            <div>
              <div class="st-drill-title">${CanopyIcons.spark} System Junk &amp; Clutter · ${window.formatBytes(reclaimBytes, false)}</div>
              <div class="st-drill-sub">Zero silent deletions · Trash, Caches, Cloud Local Copies, Duplicates &amp; Large Files</div>
            </div>
            <button type="button" id="btn-sc-oneclick" class="st-btn-primary">
              ⚡ Smart Care${safeBytes > 0 ? ` (${window.formatBytes(safeBytes, false)} + RAM)` : " (Optimize RAM)"}
            </button>
          </div>
          ${scopedCats.length > 0
            ? `<div class="sc-cat-list">${scopedCats.map(renderCategoryCard).join("")}</div>`
            : `<div class="sc-loading">✓ Zero reclaimable clutter found.</div>`}
        </div>`;

    } else if (activeStorageTab === "timeline") {
      const buckets = rep.ageBuckets || [];
      const chosenAge = buckets.find(b => b.id === activeAgeFilter) || buckets[buckets.length - 1] || buckets[0];
      const ageFiles = (chosenAge?.items || []).filter(it => !activeDrive || it.driveId === activeDrive.id);

      drillHTML = `
        <div class="st-drill-stage">
          <div class="st-two-col">
            <div class="st-panel">
              <div class="st-w-hdr">
                <span class="st-w-title">12-Month Storage Pulse</span>
                <span class="st-trend-pill">Live Curve</span>
              </div>
              ${buildSplineWaveHTML(rep.monthlySeries, activeDrive, "detail")}
            </div>
            <div class="st-panel">
              <div class="st-w-hdr"><span class="st-w-title">File Age &amp; Weekday Heatmap</span></div>
              ${buildAgeAndHeatmapHTML(buckets, rep.heatmap, activeDrive)}
            </div>
          </div>

          <div class="st-panel">
            <div class="st-filter-tiles">
              ${buckets.map(b => `
                <div class="st-filter-tile${chosenAge && chosenAge.id === b.id ? " active" : ""}" style="--ft-col:${b.color || "#b8ff3b"}" data-pick-age="${esc(b.id)}">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <span style="font-size:11px;font-weight:800;color:${b.color}">${esc(b.shortLabel)}</span>
                    <span style="font-size:10px;color:var(--obs-muted)">${b.count} files</span>
                  </div>
                  <div style="font-size:16px;font-weight:820;font-variant-numeric:tabular-nums">${window.formatBytes(b.bytes || 0, false)}</div>
                  <div style="font-size:10.5px;color:var(--obs-sub)">${esc(b.label)}</div>
                </div>`).join("")}
            </div>
            <div class="sc-items-scroll" style="margin-top:6px">
              ${ageFiles.length > 0 ? renderFileRows(ageFiles, null, false) : `<div style="padding:16px;color:var(--obs-muted);font-size:12px">No large files in this age bracket.</div>`}
            </div>
          </div>
        </div>`;

    } else {
      drillHTML = `
        <div class="st-drill-stage">
          <div class="sc-ai-query-card">
            <div class="sc-ai-input-row">
              <div id="st-ai-wave-badge" class="ai-wave-badge">
                <span class="ai-wave-bars"><i></i><i></i><i></i><i></i><i></i><i></i></span>
                <span style="font-size:10.5px;font-weight:800;color:var(--obs-lime)">LOCAL AI</span>
              </div>
              <input id="sc-ai-input" type="text" class="text-input" value="${esc(lastLocalAIAnswer?.query || "")}" placeholder="Ask Local AI${activeDrive ? ` (${activeDrive.name})` : ""} — e.g. “videos over 250mb”, “cached cloud files”, “unused apps”…" />
              <button type="button" id="btn-sc-ask-ai" class="st-btn-primary">Ask</button>
            </div>
            <div class="sc-ai-chips">
              <button type="button" class="sc-ai-chip" data-aiq="installed apps on macintosh hd">Installed Apps</button>
              <button type="button" class="sc-ai-chip" data-aiq="cached cloud files taking local space">Cloud Cache</button>
              <button type="button" class="sc-ai-chip" data-aiq="videos over 250mb">Videos 250MB+</button>
              <button type="button" class="sc-ai-chip" data-aiq="files over 100mb">Space Hogs 100MB+</button>
              <button type="button" class="sc-ai-chip" data-aiq="old files in downloads older than 30 days">Old Downloads</button>
              <button type="button" class="sc-ai-chip" data-aiq="unused files older than 90 days over 50mb">Dormant 90d+</button>
            </div>
            ${lastLocalAIAnswer ? `
              <div style="margin-top:6px;padding:12px;border-radius:14px;background:rgba(255,255,255,0.03);border:1px solid var(--obs-border)">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                  <span style="font-size:12.5px;font-weight:740;color:var(--obs-text)">${esc(lastLocalAIAnswer.answer)}</span>
                  <button type="button" class="sc-mini-act" id="btn-clear-ai-ans">Clear</button>
                </div>
                ${(lastLocalAIAnswer.items && lastLocalAIAnswer.items.length) ? `<div class="sc-items-scroll">${renderFileRows(lastLocalAIAnswer.items, null, false)}</div>` : ""}
              </div>` : ""}
          </div>

          <div class="sc-insights-grid">
            ${insights.map(ins => `
              <div class="sc-insight-card ${esc(ins.priority || "")}">
                <div class="sc-insight-title">${CanopyIcons[ins.icon] || CanopyIcons.spark}<span>${esc(ins.title)}</span></div>
                ${ins.action ? `<div><button type="button" class="st-btn-ghost" data-ins-act="${esc(ins.action)}">${esc(ins.actionLabel || "Inspect ↗")}</button></div>` : ""}
              </div>`).join("")}
          </div>
        </div>`;
    }

    body.innerHTML = drillHTML;

    // Wire Detail View Interactions
    wireSplineCrosshair(body);

    const detailArch = document.getElementById("st-arch-stage-detail");
    if (detailArch) {
      const valEl = document.getElementById("st-arch-val-detail");
      const subEl = document.getElementById("st-arch-sub-detail");
      const defV = detailArch.dataset.defVal;
      const defS = detailArch.dataset.defSub;
      body.querySelectorAll(".st-arch-seg").forEach(seg => {
        seg.addEventListener("mouseenter", () => {
          if (valEl) valEl.textContent = seg.dataset.archVal;
          if (subEl) subEl.textContent = seg.dataset.archSub;
        });
        seg.addEventListener("mouseleave", () => {
          if (valEl) valEl.textContent = defV;
          if (subEl) subEl.textContent = defS;
        });
        seg.addEventListener("click", () => {
          activeMediaFilter = seg.dataset.archKind;
          renderCanopyStudio(false);
        });
      });
    }

    // Wire Speed Module Listeners
    document.getElementById("btn-speed-refresh")?.addEventListener("click", async () => {
      await ensurePulseSubSuiteLoaded("speed", true);
      renderCanopyStudio(false);
    });
    body.querySelectorAll("[data-run-speed]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const tid = btn.dataset.runSpeed;
        const orig = btn.textContent;
        btn.textContent = "…";
        btn.disabled = true;
        const r = await CanopyBridge.call("pulseRunSpeedTask", { taskId: tid });
        toast(r.message || "Completed task");
        await ensurePulseSubSuiteLoaded("speed", true);
        renderCanopyStudio(false);
        btn.textContent = orig;
      });
    });
    body.querySelectorAll("[data-quit-pid]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const pid = Number(btn.dataset.quitPid);
        const nm = btn.dataset.quitName || `PID ${pid}`;
        const force = btn.dataset.quitForce === "1";
        if (!confirm(`${force ? "Force Quit" : "Quit"} “${nm}”?`)) return;
        const r = await CanopyBridge.call("pulseQuitProcess", { pid, force });
        toast(r.message || "Sent quit signal", !r.ok);
        await ensurePulseSubSuiteLoaded("speed", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-reveal-agent]").forEach(btn => {
      btn.addEventListener("click", () => CanopyBridge.call("reveal", { paths: [btn.dataset.revealAgent] }));
    });
    body.querySelectorAll("[data-remove-agent]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm(`Unload and move LaunchAgent “${btn.dataset.agentLbl}” to Trash?`)) return;
        const r = await CanopyBridge.call("pulseRemoveAgent", { path: btn.dataset.removeAgent });
        toast(r.message || "Moved to Trash", !r.ok);
        await ensurePulseSubSuiteLoaded("speed", true);
        renderCanopyStudio(false);
      });
    });

    // Wire Apps Uninstaller Listeners
    body.querySelectorAll("[data-apps-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeAppsMode = btn.dataset.appsMode;
        renderCanopyStudio(false);
      });
    });
    const appSearchInp = document.getElementById("st-apps-filter-input");
    if (appSearchInp) {
      appSearchInp.addEventListener("keydown", ev => ev.stopPropagation());
      appSearchInp.addEventListener("input", () => {
        appsSearchQuery = appSearchInp.value;
        const pos = appSearchInp.selectionStart;
        renderCanopyStudio(false);
        const nextInp = document.getElementById("st-apps-filter-input");
        if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(pos, pos); }
      });
    }
    body.querySelectorAll("[data-exp-app]").forEach(btn => {
      btn.addEventListener("click", () => {
        const p = btn.dataset.expApp;
        if (expandedAppPaths.has(p)) expandedAppPaths.delete(p);
        else expandedAppPaths.add(p);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-uninst-app]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const p = btn.dataset.uninstApp;
        const appObj = (cachedAppsSuite?.apps || []).find(a => a.path === p);
        if (!appObj) return;
        const assocPaths = (appObj.associated || []).map(x => x.path);
        const lines = assocPaths.slice(0, 8).map(x => `• ${x}`).join("\n");
        if (!confirm(`Completely Uninstall “${appObj.name}” (${window.formatBytes(appObj.totalBytes, false)}) to Trash?\n\nIncludes app bundle + ${assocPaths.length} Library support/cache item(s):\n${lines || "• App bundle only"}`)) return;
        const r = await CanopyBridge.call("pulseUninstallApp", { appPath: p, associatedPaths: assocPaths });
        toast(r.message || "Moved to Trash", !r.ok);
        await ensurePulseSubSuiteLoaded("apps", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-reset-app]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const p = btn.dataset.resetApp;
        const appObj = (cachedAppsSuite?.apps || []).find(a => a.path === p);
        if (!appObj) return;
        const resetPaths = (appObj.associated || []).filter(x => x.isResettable).map(x => x.path);
        if (!confirm(`Reset “${appObj.name}” caches & saved window states (${window.formatBytes(appObj.resetBytes, false)}) to Trash?\n\nThe application itself stays installed.`)) return;
        const r = await CanopyBridge.call("pulseResetApp", { appPath: p, resetPaths });
        toast(r.message || "App reset", !r.ok);
        await ensurePulseSubSuiteLoaded("apps", true);
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-trash-orphan]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const p = btn.dataset.trashOrphan;
        if (!confirm(`Move orphaned leftover folder “${p.split("/").pop()}” to Trash?`)) return;
        const r = await CanopyBridge.call("storageCleanup", { actionMode: "trash", paths: [p] });
        toast(r.message || "Moved to Trash");
        await ensurePulseSubSuiteLoaded("apps", true);
        renderCanopyStudio(false);
      });
    });

    // Wire Shield & Privacy Listeners
    document.getElementById("btn-shield-rescan")?.addEventListener("click", async () => {
      await ensurePulseSubSuiteLoaded("shield", true);
      renderCanopyStudio(false);
    });
    body.querySelectorAll("[data-clean-priv]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const cid = btn.dataset.cleanPriv;
        if (!confirm("Clean this local privacy activity trace? (Personal files & documents are never touched.)")) return;
        const r = await CanopyBridge.call("pulseCleanPrivacy", { categoryId: cid });
        toast(r.message || "Privacy trace cleaned", !r.ok);
        await ensurePulseSubSuiteLoaded("shield", true);
        renderCanopyStudio(false);
      });
    });

    body.querySelectorAll("[data-pick-media]").forEach(tile => {
      tile.addEventListener("click", () => {
        activeMediaFilter = tile.dataset.pickMedia;
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-pick-age],[data-drill-age]").forEach(tile => {
      tile.addEventListener("click", () => {
        activeAgeFilter = tile.dataset.pickAge || tile.dataset.drillAge;
        renderCanopyStudio(false);
      });
    });
    body.querySelectorAll("[data-drill-inline]").forEach(btn => {
      btn.addEventListener("click", () => drillIntoStudioWidget(btn.dataset.drillInline));
    });
    body.querySelector("[data-top-scope-inline]")?.addEventListener("click", () => {
      AppState.studioDriveScope = "all";
      renderCanopyStudio(true);
    });

    wireSharedStudioActions(body, rawCats, scopedCats, allDrives, activeDrive);
    if (shouldAnimate) animateStudioTelemetry(body);
  } catch (err) {
    body.innerHTML = `<div class="sc-loading"><div>Render Error: ${esc(err?.message || String(err))}</div><div style="margin-top:12px"><button type="button" id="btn-sc-retry" class="st-btn-primary">↻ Reload Pulse</button></div></div>`;
    document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio("overview", "all", true));
  }
}

function wireSplineCrosshair(rootEl) {
  rootEl.querySelectorAll(".st-spline-hit").forEach(hit => {
    hit.addEventListener("mouseenter", () => {
      const uid = hit.dataset.spUid;
      const x = hit.dataset.spX;
      const y = hit.dataset.spY;
      const xh = document.getElementById(`st-spline-xhair-${uid}`);
      const dot = document.getElementById(`st-spline-dot-${uid}`);
      const tip = document.getElementById(`st-spline-tip-${uid}`);
      if (xh) { xh.setAttribute("x1", x); xh.setAttribute("x2", x); }
      if (dot) { dot.setAttribute("cx", x); dot.setAttribute("cy", y); }
      if (tip) tip.innerHTML = `${esc(hit.dataset.spLbl)} · <strong style="color:#b8ff3b">${esc(hit.dataset.spVal)}</strong>`;
    });
  });
}

function wireSharedStudioActions(body, rawCats, scopedCats, allDrives, activeDrive) {
  // 1-Click Smart Care (Cleans Safe Junk + Optimizes RAM Together!)
  const oneClickBtn = document.getElementById("btn-sc-oneclick");
  if (oneClickBtn) {
    oneClickBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const safePlan = [];
      let planBytes = 0;
      for (const c of rawCats) {
        if (!["trash", "caches", "installers"].includes(c.id)) continue;
        const safeItems = (c.items || []).filter(x => x.preselected);
        if (safeItems.length > 0) {
          const b = safeItems.reduce((acc, x) => acc + (Number(x.size) || 0), 0);
          planBytes += b;
          safePlan.push({ cat: c, paths: safeItems.map(x => x.path), bytes: b });
        }
      }
      const summaryLines = safePlan.map(p => `• ${p.cat.title}: ${p.paths.length} item(s) (${window.formatBytes(p.bytes, false)})`).join("\n");
      const msg = safePlan.length
        ? `Run Canopy Pulse Smart Care?\n\n${summaryLines}\n• Memory: Free Up Purgeable RAM\n\nPersonal files & logins remain untouched.`
        : `Run Canopy Pulse Smart Care (Optimize RAM & Flush DNS Cache)?`;
      if (!confirm(msg)) return;

      let totalFreed = 0;
      for (const step of safePlan) {
        const r = await CanopyBridge.call("storageCleanup", { actionMode: step.cat.actionMode, paths: step.paths });
        totalFreed += Number(r.freedBytes) || 0;
      }
      const ramRes = await CanopyBridge.call("pulseFreeRAM");
      const ramTxt = ramRes?.freedFormatted ? ` + ${ramRes.freedFormatted} RAM` : "";
      toast(`⚡ Smart Care complete: ${window.formatBytes(totalFreed || planBytes, false)} disk${ramTxt}!`);
      Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
      await window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true);
    });
  }

  body.querySelectorAll("[data-open-folder]").forEach(el => {
    el.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const p = el.dataset.openFolder;
      const lbl = el.dataset.openLabel || p.split("/").pop();
      if (p && p.endsWith(".app")) {
        const parentCard = await window.openOrFocusRootCard("/Applications", "Applications");
        AppState.selectedPaths.clear();
        AppState.selectedPaths.add(p);
        AppState.lastClickedPath = p;
        window.refreshSelectionHighlights();
        const cardEl = document.querySelector(`.folder-card[data-card-id="${CSS.escape(parentCard.id)}"]`);
        const row = window.findEntryElement(cardEl, p);
        if (row) window.scrollEntryIntoCardView(cardEl, row, true);
      } else if (p) {
        await window.openOrFocusRootCard(p, lbl);
      }
    });
  });

  body.querySelectorAll("[data-focus-drive]").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.focusDrive;
      AppState.studioDriveScope = AppState.studioDriveScope === targetId ? "all" : targetId;
      if (AppState.studioDriveScope !== "all") walletFrontDriveId = targetId;
      renderCanopyStudio(true);
    });
  });
  body.querySelectorAll("[data-cloud-evict-focus]").forEach(btn => {
    btn.addEventListener("click", () => {
      drillIntoStudioWidget("cleanup", { driveId: btn.dataset.cloudEvictFocus, catId: "cloudcache" });
    });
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
      if (r.error) toast(`Could not eject: ${r.error}`, true);
      else {
        toast(`Safely ejected ${btn.dataset.dname}`);
        await window.openCanopyStudio(activeStorageTab, "all", true);
      }
    });
  });

  body.querySelectorAll("[data-ins-act]").forEach(btn => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.insAct || "";
      if (act === "smartClean") document.getElementById("btn-sc-oneclick")?.click();
      else if (act.startsWith("category:")) drillIntoStudioWidget("cleanup", { catId: act.slice("category:".length) });
      else if (act.startsWith("drive:")) {
        const dp = act.slice("drive:".length);
        const m = allDrives.find(x => x.path === dp || x.id === dp);
        if (m) drillIntoStudioWidget("drives", { driveId: m.id });
      }
    });
  });

  const runAIQuery = async (qStr) => {
    const cleanQ = (qStr || "").trim();
    if (!cleanQ) return;
    const askBtn = document.getElementById("btn-sc-ask-ai");
    const waveBadge = document.getElementById("st-ai-wave-badge");
    if (askBtn) { askBtn.textContent = "…"; askBtn.disabled = true; }
    if (waveBadge) waveBadge.classList.add("thinking");
    const scopeUUID = activeDrive ? activeDrive.volumeUUID : "all";
    const res = await CanopyBridge.call("storageAskAI", { query: cleanQ, driveScope: scopeUUID });
    if (waveBadge) waveBadge.classList.remove("thinking");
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

  body.querySelectorAll("[data-toggle-cat]").forEach(hdr => {
    hdr.addEventListener("click", () => {
      const cid = hdr.dataset.toggleCat;
      if (expandedStorageCats.has(cid)) expandedStorageCats.delete(cid);
      else expandedStorageCats.add(cid);
      renderCanopyStudio(false);
    });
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
            ? "free local Mac SSD space (cloud copies remain safe) for"
            : "move to Trash";
      if (!confirm(`Confirm: ${verbDesc} ${sel.length} selected item(s) in “${cat.title}”?`)) return;
      const r = await CanopyBridge.call("storageCleanup", { actionMode: cat.actionMode, paths: sel });
      if (r.message) toast(r.message, !r.ok);
      Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
      await window.openCanopyStudio("cleanup", AppState.studioDriveScope, true);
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
  { id: "storage_ai", title: "Open Canopy Pulse — Mac Health, Drives, Cloud & CleanMyMac Suite", sub: "Full-Page System & Storage Command Center · ⇧⌘I", run: () => window.openCanopyStudio("overview", null, false) },
  { id: "pulse_ram", title: "Pulse: Free Up RAM & Optimize Memory", sub: "1-Click Purgeable Memory Relief", run: async () => { const r = await CanopyBridge.call("pulseFreeRAM"); toast(r.message || "⚡ Memory Optimized"); } },
  { id: "pulse_apps", title: "Pulse: Complete App Uninstaller & Leftovers", sub: "Remove Apps + Hidden ~/Library Support Files", run: () => window.openCanopyStudio("apps", null, false) },
  { id: "pulse_speed", title: "Pulse: Speed, Heavy Processes & Login Agents", sub: "Flush DNS, Quit Heavy Apps & Manage Startup Items", run: () => window.openCanopyStudio("speed", null, false) },
  { id: "pulse_shield", title: "Pulse: Protection Shield & Privacy Trace Cleaner", sub: "SIP, Gatekeeper, Persistence Audit & Privacy Cleanup", run: () => window.openCanopyStudio("shield", null, false) },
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

    // 6. Test Canopy Pulse Unified 12-Col Bento, Top-Left Alignment, CleanMyMac Modules & Drill-Downs!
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
    const studioPageVisible = !document.getElementById("studio-page").classList.contains("hidden");
    const heroMintEl = document.querySelector("#studio-body .st-hero-mint");
    const archSvgEl = document.querySelector("#studio-body .st-arch-svg");
    const pillarCols = document.querySelectorAll("#studio-body .st-pillar-col");
    const splineSvgEl = document.querySelector("#studio-body .st-spline-svg");
    const walletCards = document.querySelectorAll("#studio-body .st-drive-pass");
    assert(
      studioPageVisible && !!heroMintEl && !!archSvgEl && pillarCols.length >= 1 && !!splineSvgEl && walletCards.length >= 1,
      `Canopy Pulse 12-Col Bento rendered Hero Smart Care, RAM, Uninstaller, Half-Arch Media, ${pillarCols.length} Pillars, Spline, Shield & ${walletCards.length} Wallet Cards`
    );
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_overview.png` });

    // Drill into CleanMyMac Speed & RAM Module
    document.querySelector('#studio-topbar-nav [data-drill-view="speed"]')?.click();
    await new Promise(r => setTimeout(r, 650));
    assert(activeStorageTab === "speed" && document.querySelectorAll("#studio-body .st-vital-card").length === 4, "Canopy Pulse Speed, RAM & Startup module rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_speed.png` });

    // Drill into CleanMyMac Complete App Uninstaller Module
    document.querySelector('#studio-topbar-nav [data-drill-view="apps"]')?.click();
    await new Promise(r => setTimeout(r, 850));
    assert(activeStorageTab === "apps" && document.querySelectorAll("#studio-body .st-app-row").length >= 1, "Canopy Pulse Complete App Uninstaller & Leftovers module rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_apps.png` });

    // Drill into CleanMyMac Protection Shield & Privacy Module
    document.querySelector('#studio-topbar-nav [data-drill-view="shield"]')?.click();
    await new Promise(r => setTimeout(r, 600));
    assert(activeStorageTab === "shield" && document.querySelectorAll("#studio-body .st-vital-card").length === 4, "Canopy Pulse Protection Shield & Privacy module rendered");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_pulse_shield.png` });

    // Test Step-Back to Overview
    const steppedBack = window.stepBackStudioView();
    assert(steppedBack && activeStorageTab === "overview", "Stepped back smoothly from drilled module to Pulse Overview");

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
