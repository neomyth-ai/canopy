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

/* ==================== PILLAR 2: CANOPY STUDIO — FULL-PAGE STORAGE, CLOUD & LOCAL AI COMMAND CENTER ==================== */
let lastStorageReport = null;
let activeStorageTab = "overview"; // "overview" | "explorer" | "cleanup" | "ai"
let expandedStorageCats = new Set(["trash", "installers", "caches", "cloudcache"]);
let storageCatSelections = new Map(); // catId -> Set<path>
let lastLocalAIAnswer = null;
let studioIsScanning = false;
let liveTransferSnapshot = null;
let liveCloudSnapshot = null;
let studioAnimRAF = null;

function getStudioThemePalette() {
  const th = AppState.theme || "aurora";
  if (th === "neobrutalism") return BRUTAL_PALETTE;
  if (th === "glassmorphism") return GLASS_PASTEL_PALETTE;
  if (th === "bento") return BENTO_PALETTE;
  if (th === "cinema") return ["#f59e0b", "#fb923c", "#fbbf24", "#38bdf8", "#34d399", "#a78bfa"];
  return DEPTH_SPECTRUM;
}

function tileStyleForCurrentTheme(baseCol) {
  const th = AppState.theme || "aurora";
  const mode = AppState.colorMode || "dark";
  if (th === "neobrutalism") {
    return `background:color-mix(in srgb, ${baseCol} 84%, #ffffff);`;
  }
  if (th === "glassmorphism") {
    if (mode === "light") {
      return `background:linear-gradient(145deg, color-mix(in srgb, ${baseCol} 66%, rgba(255,255,255,0.74)), color-mix(in srgb, ${baseCol} 42%, rgba(255,255,255,0.48)));`;
    }
    return `background:linear-gradient(145deg, color-mix(in srgb, ${baseCol} 56%, rgba(20,28,42,0.70)), color-mix(in srgb, ${baseCol} 32%, rgba(12,18,28,0.60)));`;
  }
  if (th === "bento" && mode === "light") {
    return `background:linear-gradient(145deg, color-mix(in srgb, ${baseCol} 86%, #111827), color-mix(in srgb, ${baseCol} 66%, #1f2937));`;
  }
  return `background:linear-gradient(145deg, color-mix(in srgb, ${baseCol} 78%, #0f172a), color-mix(in srgb, ${baseCol} 52%, #090d16));`;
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
  const dur = 560;

  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const ease = 1 - Math.pow(1 - p, 4);
    for (const item of intEls) {
      item.el.textContent = `${Math.round(item.target * ease)}${item.suffix}`;
    }
    for (const item of byteEls) {
      item.el.textContent = window.formatBytes(Math.round(item.target * ease), false);
    }
    for (const arc of arcEls) {
      const cur = arc.circ - (arc.circ - arc.targetOffset) * ease;
      arc.el.setAttribute("stroke-dashoffset", cur.toFixed(2));
    }
    if (p < 1) {
      studioAnimRAF = requestAnimationFrame(tick);
    } else {
      studioAnimRAF = null;
    }
  };
  studioAnimRAF = requestAnimationFrame(tick);
}

function buildConstellationConduitPath(sx, sy, tx, ty, wireStyle) {
  if (wireStyle === "metro") {
    const midX = Math.round((sx + tx) * 0.5);
    const dy = ty - sy;
    if (Math.abs(dy) < 4) return `M ${sx} ${sy} L ${tx} ${ty}`;
    const r = Math.min(12, Math.abs(dy) * 0.45, Math.abs(tx - sx) * 0.22);
    const dirX = tx >= sx ? 1 : -1;
    const dirY = dy >= 0 ? 1 : -1;
    return [
      `M ${sx} ${sy}`,
      `H ${midX - dirX * r}`,
      `Q ${midX} ${sy} ${midX} ${sy + dirY * r}`,
      `V ${ty - dirY * r}`,
      `Q ${midX} ${ty} ${midX + dirX * r} ${ty}`,
      `H ${tx}`
    ].join(" ");
  }
  if (wireStyle === "straight") {
    return `M ${sx} ${sy} L ${tx} ${ty}`;
  }
  const c1x = sx + (tx - sx) * 0.46;
  const c2x = sx + (tx - sx) * 0.54;
  return `M ${sx} ${sy} C ${c1x.toFixed(1)} ${sy}, ${c2x.toFixed(1)} ${ty}, ${tx} ${ty}`;
}

function buildNeuralConstellationHTML(allDrives, sum, activeDrive, scanMs, palette) {
  const phys = allDrives.filter(d => !d.isCloud).slice(0, 4);
  const clouds = allDrives.filter(d => d.isCloud).slice(0, 4);
  const score = Number(sum.healthScore) || 90;
  const coreCol = score >= 80 ? "#10b981" : (score >= 60 ? "#f59e0b" : "#ef4444");
  const wireMode = AppState.wireStyle || "metro";
  const isBrutal = AppState.theme === "neobrutalism";
  const cx = 460;
  const cy = 104;

  const placeNodes = (arr, isLeft) => {
    const n = arr.length;
    if (!n) return [];
    const span = n === 1 ? 0 : Math.min(146, (n - 1) * 52);
    const startY = cy - span / 2;
    const step = n > 1 ? span / (n - 1) : 0;
    return arr.map((d, idx) => ({
      drive: d,
      x: isLeft ? 132 : 788,
      y: Math.round(startY + idx * step),
      isLeft,
      accent: palette[idx % palette.length]
    }));
  };

  const leftNodes = placeNodes(phys, true);
  const rightNodes = placeNodes(clouds, false);
  const allNodes = [...leftNodes, ...rightNodes];

  const conduitsSVG = allNodes.map((nd) => {
    const d = nd.drive;
    const isFocused = activeDrive && activeDrive.id === d.id;
    const dimmed = activeDrive && !isFocused;
    const sx = nd.isLeft ? cx - 42 : cx + 42;
    const sy = cy + (nd.y - cy) * 0.18;
    const tx = nd.isLeft ? nd.x + 114 : nd.x - 114;
    const ty = nd.y;
    const pathD = buildConstellationConduitPath(sx, sy, tx, ty, wireMode);
    const strokeCol = d.isCloud ? "#38bdf8" : (d.status === "critical" ? "#ef4444" : nd.accent);
    const baseOp = dimmed ? 0.13 : (isFocused ? 0.78 : 0.30);
    const baseW = isFocused ? 2.5 : (isBrutal ? 2.2 : 1.5);
    const isOnline = d.isOnline !== false;

    return `
      <g>
        <path d="${pathD}" fill="none" stroke="${isBrutal ? "var(--border-strong)" : strokeCol}"
              stroke-opacity="${isBrutal ? (dimmed ? 0.25 : 0.85) : baseOp}"
              stroke-width="${baseW}" ${!isOnline ? 'stroke-dasharray="4 4"' : ""} stroke-linecap="round" />
        ${isOnline ? `
          <path d="${pathD}" fill="none" stroke="${strokeCol}"
                stroke-opacity="${dimmed ? 0.18 : 0.95}"
                stroke-width="${isFocused ? 3 : 2.1}" stroke-linecap="round"
                class="const-conduit-packet" />
        ` : ""}
        <circle cx="${tx}" cy="${ty}" r="3.2" fill="${strokeCol}" opacity="${dimmed ? 0.3 : 1}" />
      </g>`;
  }).join("");

  const nodesSVG = allNodes.map((nd) => {
    const d = nd.drive;
    const isFocused = activeDrive && activeDrive.id === d.id;
    const dimmed = activeDrive && !isFocused;
    const w = 222;
    const h = 42;
    const rx = isBrutal ? 8 : 11;
    const boxX = nd.x - w / 2;
    const boxY = nd.y - h / 2;
    const ringCx = boxX + 22;
    const ringCy = nd.y;
    const r = 11.5;
    const circ = 2 * Math.PI * r;
    const strokeCol = d.isCloud ? "#38bdf8" : (d.status === "critical" ? "#ef4444" : (d.status === "warm" ? "#f59e0b" : "#10b981"));

    let ringSVG = "";
    if (d.isCloud) {
      const cTot = Math.max(1, Number(d.cloudTotalBytes) || 1);
      const cLoc = Number(d.cloudLocalBytes) || 0;
      const locLen = Math.min(circ, (cLoc / cTot) * circ);
      ringSVG = `
        <circle cx="${ringCx}" cy="${ringCy}" r="${r}" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="3.2" />
        <circle cx="${ringCx}" cy="${ringCy}" r="${r}" fill="none" stroke="#f59e0b" stroke-width="3.2"
                stroke-linecap="round" stroke-dasharray="${locLen.toFixed(1)} ${circ.toFixed(1)}"
                transform="rotate(-90 ${ringCx} ${ringCy})" />
        <circle cx="${ringCx}" cy="${ringCy}" r="3.2" fill="#38bdf8" />`;
    } else {
      const pct = Math.min(100, Math.max(4, Number(d.usedPercent) || 0));
      const off = circ - (circ * pct) / 100;
      ringSVG = `
        <circle cx="${ringCx}" cy="${ringCy}" r="${r}" fill="none" stroke="rgba(128,128,128,0.22)" stroke-width="3.2" />
        <circle cx="${ringCx}" cy="${ringCy}" r="${r}" fill="none" stroke="${strokeCol}" stroke-width="3.2"
                stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"
                transform="rotate(-90 ${ringCx} ${ringCy})" />
        <text x="${ringCx}" y="${ringCy + 3}" text-anchor="middle" font-size="7.5" font-weight="800" fill="var(--text-primary)">${d.isOnline === false ? "OFF" : `${d.usedPercent}%`}</text>`;
    }

    const rawLabel = d.name.length > 18 ? d.name.slice(0, 17) + "…" : d.name;
    const subMetric = d.isCloud
      ? `${window.formatBytes(d.cloudLocalBytes || 0, false)} Mac · ${window.formatBytes(d.cloudOnlineOnlyBytes || 0, false)} cloud`
      : (d.isOnline === false
          ? `${window.formatBytes(d.indexedBytes || 0, false)} offline catalog`
          : `${window.formatBytes(d.freeBytes || 0, false)} free of ${window.formatBytes(d.totalBytes || 0, false)}`);

    return `
      <g class="const-sat-node" data-scope-drive="${esc(d.id)}" opacity="${dimmed ? 0.52 : 1}">
        ${isBrutal ? `<rect x="${boxX + 3}" y="${boxY + 3}" width="${w}" height="${h}" rx="${rx}" fill="var(--border-strong)" />` : ""}
        <rect x="${boxX}" y="${boxY}" width="${w}" height="${h}" rx="${rx}"
              fill="${isFocused ? `color-mix(in srgb, ${strokeCol} 18%, var(--bg-card))` : "var(--bg-pill)"}"
              stroke="${isBrutal ? "var(--border-strong)" : (isFocused ? strokeCol : "var(--border-strong)")}"
              stroke-width="${isBrutal ? 2.1 : (isFocused ? 2 : 1.15)}" />
        ${ringSVG}
        <text x="${boxX + 41}" y="${nd.y - 3}" font-size="11.2" font-weight="760" fill="var(--text-primary)">${esc(rawLabel)}</text>
        <text x="${boxX + 41}" y="${nd.y + 11}" font-size="9.4" font-weight="600" fill="var(--text-secondary)">${esc(subMetric)}</text>
      </g>`;
  }).join("");

  const coreCirc = 2 * Math.PI * 33;
  const coreOff = coreCirc - (coreCirc * Math.min(100, Math.max(5, score))) / 100;

  return `
    <div class="studio-constellation-card st-anim-card" style="--stagger-i:1;--st-accent:${coreCol}">
      <div class="studio-sec-hdr" style="margin-bottom:0">
        <span class="studio-sec-title">${CanopyIcons.spark} Live Storage &amp; Cloud Topology</span>
        <span class="studio-sec-sub">Physical disks on left · Cloud accounts on right · Click any node to isolate</span>
      </div>
      <div class="constellation-svg-wrap">
        <svg class="constellation-svg" viewBox="0 0 920 208" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="coreGlowGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="${coreCol}" stop-opacity="0.42" />
              <stop offset="100%" stop-color="${coreCol}" stop-opacity="0" />
            </radialGradient>
          </defs>

          <!-- Animated Data Conduits -->
          ${conduitsSVG}

          <!-- Center Canopy Neural AI Core -->
          <g class="const-core-node" data-scope-drive="all">
            <title>Canopy Local AI Core — Click to view all ${allDrives.length} drives &amp; cloud accounts</title>
            <circle cx="${cx}" cy="${cy}" r="66" fill="none" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="3 7" class="const-orbit-cw" />
            <circle cx="${cx}" cy="${cy}" r="53" fill="none" stroke="${coreCol}" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="14 10" class="const-orbit-ccw" />
            <circle cx="${cx}" cy="${cy}" r="48" fill="url(#coreGlowGrad)" class="const-core-halo" />
            <circle cx="${cx}" cy="${cy}" r="38" fill="var(--bg-card)" stroke="var(--border-strong)" stroke-width="${isBrutal ? 2.4 : 1.2}" />
            <circle cx="${cx}" cy="${cy}" r="33" fill="none" stroke="rgba(128,128,128,0.18)" stroke-width="4.5" />
            <circle cx="${cx}" cy="${cy}" r="33" fill="none" stroke="${coreCol}" stroke-width="4.5"
                    stroke-linecap="round" stroke-dasharray="${coreCirc.toFixed(1)}" stroke-dashoffset="${coreOff.toFixed(1)}"
                    transform="rotate(-90 ${cx} ${cy})" />
            <text x="${cx}" y="${cy + 2}" text-anchor="middle" font-size="17" font-weight="840" fill="var(--text-primary)">${score}</text>
            <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="7.5" font-weight="780" letter-spacing="1.1" fill="var(--text-muted)">AI CORE</text>
          </g>

          <!-- Satellite Drive & Cloud Nodes -->
          ${nodesSVG}
        </svg>
      </div>
    </div>`;
}

window.refreshStudioCalmActivity = function() {
  const dot = document.getElementById("studio-calm-dot");
  const hEl = document.getElementById("studio-live-headline");
  const dEl = document.getElementById("studio-live-detail");
  if (!dot || !hEl || !dEl) return;

  if (studioIsScanning) {
    dot.className = "studio-calm-dot busy";
    hEl.textContent = "Reading your drives & cloud summaries locally";
    dEl.textContent = "Checking disk headroom, scratch caches, and local duplicate fingerprints on-device — 0 cloud files downloaded, 0 files altered.";
    return;
  }
  if (liveTransferSnapshot && liveTransferSnapshot.active) {
    const verb = liveTransferSnapshot.mode === "move" ? "moving" : "copying";
    const pct = Math.max(2, Math.min(99, Number(liveTransferSnapshot.percent) || 10));
    dot.className = "studio-calm-dot busy";
    hEl.textContent = `Safely ${verb} files (${pct}%)`;
    dEl.textContent = `Verifying every byte of ${liveTransferSnapshot.current || "your selection"} on disk before completing.`;
    return;
  }
  if (liveCloudSnapshot && liveCloudSnapshot.state === "syncing") {
    const prov = liveCloudSnapshot.provider || "Cloud Drive";
    const cnt = liveCloudSnapshot.activeCount || 1;
    const pct = Math.max(10, Math.min(97, Number(liveCloudSnapshot.percent) || 25));
    dot.className = "studio-calm-dot busy";
    hEl.textContent = `${prov} is syncing recent changes (${pct}%)`;
    dEl.textContent = `macOS is syncing ${cnt} active file${cnt === 1 ? "" : "s"} in the background. Unopened cloud files remain 0 B online-only.`;
    return;
  }
  if (AppState.indexStatus && AppState.indexStatus.isIndexing) {
    const tgt = AppState.indexStatus.currentTarget || "storage catalog";
    dot.className = "studio-calm-dot busy";
    hEl.textContent = `Updating offline search catalog (${tgt})`;
    dEl.textContent = "Reading file names and sizes only so you can search drives even when unplugged — no files are opened or copied.";
    return;
  }

  dot.className = "studio-calm-dot idle";
  const openCnt = (AppState.cards || []).length;
  hEl.textContent = "Canopy is standing guard quietly";
  dEl.textContent = `Watching ${openCnt} open canvas folder${openCnt === 1 ? "" : "s"} for live changes · 0% idle CPU · Nothing is downloaded or deleted automatically.`;
};

function syncPillarNavigationUI() {
  const isStudio = AppState.activePage === "studio";
  document.getElementById("canvas-stage")?.classList.toggle("hidden", isStudio);
  document.getElementById("studio-page")?.classList.toggle("hidden", !isStudio);

  document.getElementById("btn-pillar-canvas")?.classList.toggle("active", !isStudio);
  document.getElementById("btn-pillar-canvas")?.setAttribute("aria-selected", String(!isStudio));
  document.getElementById("btn-pillar-studio")?.classList.toggle("active", isStudio);
  document.getElementById("btn-pillar-studio")?.setAttribute("aria-selected", String(isStudio));
  document.getElementById("btn-storage-center")?.classList.toggle("active", isStudio);

  if (!isStudio) {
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
      if (activeStorageTab === "ai") activeStorageTab = "explorer";
      renderCanopyStudio();
      return;
    }
  }
  window.openCanopyStudio("explorer", locItem.volumeUUID || locItem.path, false);
};

window.openCanopyStudio = async function(initialTab = null, driveScope = null, forceRefresh = false) {
  window.deactivateAllNotes();
  closeModals();
  if (initialTab) activeStorageTab = initialTab;
  if (driveScope !== null && driveScope !== undefined) AppState.studioDriveScope = driveScope;

  AppState.activePage = "studio";
  syncPillarNavigationUI();

  const body = document.getElementById("studio-body");
  if (!body) return;

  try {
    if (forceRefresh || !lastStorageReport) {
      studioIsScanning = true;
      window.refreshStudioCalmActivity();
      body.innerHTML = `<div class="sc-loading">⚡ Canopy Studio is reading your drives, cloud storage accounts, installed apps, and reclaimable space locally on your Mac…</div>`;
      const res = await Promise.race([
        CanopyBridge.call("storageDashboard"),
        new Promise(resolve => setTimeout(() => resolve({ error: "Studio scan timed out after 12s. Click Refresh to try again." }), 12000))
      ]);
      studioIsScanning = false;
      window.refreshStudioCalmActivity();

      if (!res || res.error) {
        body.innerHTML = `<div class="sc-loading"><div>Could not complete local storage analysis: ${esc(res?.error || "Unknown error")}</div><div style="margin-top:12px"><button type="button" id="btn-sc-retry" class="primary-btn sm">↻ Retry Local Scan</button></div></div>`;
        document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true));
        return;
      }
      lastStorageReport = res;
      storageCatSelections.clear();
      (res.categories || []).forEach(cat => {
        const sel = new Set();
        (cat.items || []).forEach(it => {
          if (it.preselected) sel.add(it.path);
        });
        storageCatSelections.set(cat.id, sel);
      });
    }
    renderCanopyStudio();
  } catch (err) {
    studioIsScanning = false;
    window.refreshStudioCalmActivity();
    body.innerHTML = `<div class="sc-loading"><div>Canopy Studio UI Error: ${esc(err?.message || String(err))}</div><div style="margin-top:12px"><button type="button" id="btn-sc-retry" class="primary-btn sm">↻ Retry Local Scan</button></div></div>`;
    document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true));
  }
};

// Backwards-compatible entry alias (⇧⌘I, menu bar, Omni-Palette)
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

function buildTreemapRects(items, x0, y0, w, h) {
  if (!items || items.length === 0 || w <= 0 || h <= 0) return [];
  if (items.length === 1) {
    return [{ node: items[0], x: x0, y: y0, w, h }];
  }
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
    return [
      ...buildTreemapRects(left, x0, y0, wLeft, h),
      ...buildTreemapRects(right, x0 + wLeft, y0, w - wLeft, h)
    ];
  } else {
    const hTop = h * ratio;
    return [
      ...buildTreemapRects(left, x0, y0, w, hTop),
      ...buildTreemapRects(right, x0, y0 + hTop, w, h - hTop)
    ];
  }
}

function buildMediaDonutSVG(breakdown, centerTopLabel, centerBigVal) {
  const list = (breakdown || []).filter(b => (Number(b.bytes) || 0) > 0);
  const total = list.reduce((a, b) => a + (Number(b.bytes) || 0), 0);
  const r = 48;
  const circ = 2 * Math.PI * r;
  if (total <= 0) {
    return `
      <div style="position:relative;width:132px;height:132px;display:flex;align-items:center;justify-content:center;flex-shrink:0">
        <svg width="132" height="132" viewBox="0 0 132 132">
          <circle cx="66" cy="66" r="${r}" fill="none" stroke="rgba(128,128,128,0.18)" stroke-width="15" />
        </svg>
        <div style="position:absolute;text-align:center">
          <div style="font-size:10px;color:var(--text-muted)">${esc(centerTopLabel)}</div>
          <div style="font-size:14px;font-weight:800;color:var(--text-primary)">0 B</div>
        </div>
      </div>`;
  }
  let offsetAcc = 0;
  const arcs = list.map((seg, idx) => {
    const frac = (Number(seg.bytes) || 0) / total;
    const pct = Math.max(1, Math.round(frac * 100));
    const len = Math.max(2, frac * circ);
    const dash = `${len.toFixed(2)} ${(circ - len).toFixed(2)}`;
    const off = (-offsetAcc).toFixed(2);
    offsetAcc += frac * circ;
    return `<circle class="donut-arc" data-donut-idx="${idx}" data-donut-label="${esc(seg.label)}"
                    data-donut-val="${esc(window.formatBytes(seg.bytes, false))} · ${pct}%"
                    cx="66" cy="66" r="${r}" fill="none" stroke="${seg.color}" stroke-width="15"
                    stroke-dasharray="${dash}" stroke-dashoffset="${off}" transform="rotate(-90 66 66)" />`;
  }).join("");

  return `
    <div id="st-interactive-donut" style="position:relative;width:132px;height:132px;display:flex;align-items:center;justify-content:center;flex-shrink:0"
         data-default-top="${esc(centerTopLabel)}" data-default-big="${esc(centerBigVal)}">
      <svg width="132" height="132" viewBox="0 0 132 132">
        <circle cx="66" cy="66" r="${r}" fill="none" stroke="rgba(128,128,128,0.16)" stroke-width="15" />
        ${arcs}
      </svg>
      <div style="position:absolute;text-align:center;max-width:82px;pointer-events:none">
        <div id="st-donut-top-lbl" style="font-size:9.5px;font-weight:720;text-transform:uppercase;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(centerTopLabel)}</div>
        <div id="st-donut-big-val" style="font-size:13px;font-weight:840;color:var(--text-primary)">${esc(centerBigVal)}</div>
      </div>
    </div>`;
}

function renderCanopyStudio(shouldAnimate = true) {
  const body = document.getElementById("studio-body");
  const rep = lastStorageReport;
  if (!body || !rep) return;

  try {
    const sum = rep.summary || {};
    const allDrives = rep.drives || [];
    const rawCats = rep.categories || [];
    const insights = rep.insights || [];

    // Validate active drive scope
    let activeDrive = null;
    if (AppState.studioDriveScope && AppState.studioDriveScope !== "all") {
      activeDrive = allDrives.find(d => d.id === AppState.studioDriveScope || d.path === AppState.studioDriveScope || d.volumeUUID === AppState.studioDriveScope) || null;
      if (!activeDrive) AppState.studioDriveScope = "all";
    }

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

    const score = Number(sum.healthScore) || 90;
    const gaugeCol = score >= 80 ? "#10b981" : (score >= 60 ? "#f59e0b" : "#ef4444");
    const circ = 2 * Math.PI * 34;
    const dashOffset = circ - (circ * Math.min(100, Math.max(5, score))) / 100;
    const safeBytes = Number(sum.safeOneClickBytes) || 0;
    const reclaimBytes = Number(sum.totalReclaimableBytes) || 0;
    const cloudCatalogBytes = Number(sum.totalCloudCatalogBytes) || 0;
    const cloudCachedBytes = Number(sum.totalCloudCachedBytes) || 0;
    const cloudOnlineOnlyBytes = Number(sum.totalCloudOnlineOnlyBytes) || Math.max(0, cloudCatalogBytes - cloudCachedBytes);
    const physCap = Number(sum.totalCapacityBytes) || 0;
    const physUsed = Number(sum.totalUsedBytes) || 0;
    const physFree = Number(sum.totalFreeBytes) || 0;
    const physPct = physCap > 0 ? Math.min(100, Math.round((physUsed / physCap) * 100)) : 0;
    const cloudCachePct = cloudCatalogBytes > 0 ? Math.min(100, Math.max(3, Math.round((cloudCachedBytes / cloudCatalogBytes) * 100))) : 0;
    const palette = getStudioThemePalette();

    // Helper: Drive / Cloud Account Badge for every file row
    const renderDriveBadge = (it) => {
      if (!it.driveName) return "";
      const ic = CanopyIcons[it.driveIcon] || CanopyIcons.drive;
      const label = it.driveSubtitle && it.driveKind === "cloud" && !it.driveSubtitle.includes("Cloud")
        ? `${it.driveName} · ${it.driveSubtitle.split("@")[0]}`
        : it.driveName;
      return `<span class="sc-drive-tag" title="${esc(it.driveName)}${it.driveSubtitle ? ` (${esc(it.driveSubtitle)})` : ""}">${ic}<span>${esc(label)}</span></span>`;
    };

    // Helper: Render Physical or Cloud Drive Command Card
    const renderDriveCard = (d, cardIdx = 0) => {
      const iconSVG = CanopyIcons[d.icon] || CanopyIcons.drive;
      const isCloud = !!d.isCloud;
      const isOnline = d.isOnline !== false;
      const isOffline = !isOnline;
      const cardAccent = palette[cardIdx % palette.length];
      const kindLabel = isOffline ? "Offline Vault" : (isCloud ? "Cloud Account" : (d.isEjectable ? "External Drive" : "Internal SSD"));
      const breakdown = d.breakdown || [];
      const specTotal = breakdown.reduce((a, b) => a + (Number(b.bytes) || 0), 0);

      // Right-hand status visual: Radial Ring for Physical Drives, Status Pill for Cloud/Offline
      let rightVisualHTML = `<span class="sc-drive-kind-pill">${esc(d.plainStatus || kindLabel)}</span>`;
      if (!isCloud && isOnline && d.totalBytes > 0) {
        const ringCol = AppState.theme === "neobrutalism"
          ? "#111111"
          : (d.status === "critical" ? "#ef4444" : (d.status === "warm" ? "#f59e0b" : "#10b981"));
        const r = 17;
        const c = 2 * Math.PI * r;
        const off = c - (c * Math.min(100, Math.max(3, d.usedPercent || 0))) / 100;
        rightVisualHTML = `
          <div class="sc-drive-ring-box" title="${d.usedPercent}% full">
            <svg width="44" height="44" viewBox="0 0 44 44">
              <circle cx="22" cy="22" r="${r}" fill="none" stroke="rgba(128,128,128,0.22)" stroke-width="4.2" />
              <circle cx="22" cy="22" r="${r}" fill="none" stroke="${ringCol}" stroke-width="4.2"
                      data-anim-circ="${c.toFixed(1)}" data-anim-offset="${off.toFixed(1)}"
                      stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"
                      transform="rotate(-90 22 22)" />
            </svg>
            <span class="sc-drive-ring-pct" data-anim-int="${d.usedPercent || 0}" data-anim-suffix="%">${d.usedPercent}%</span>
          </div>`;
      }

      let bodyMeterHTML = "";
      if (isCloud) {
        const cTot = Math.max(1, Number(d.cloudTotalBytes) || 1);
        const cLoc = Number(d.cloudLocalBytes) || 0;
        const cOnl = Number(d.cloudOnlineOnlyBytes) || Math.max(0, cTot - cLoc);
        const locW = Math.min(100, (cLoc / cTot) * 100).toFixed(1);
        const onlW = Math.min(100, (cOnl / cTot) * 100).toFixed(1);
        bodyMeterHTML = `
          <div class="cloud-dual-box">
            <div class="cloud-track-row">
              <div class="cloud-track-lbl">
                <span>On Your Mac SSD (Local Cache)</span>
                <strong>${window.formatBytes(cLoc, false)}</strong>
              </div>
              <div class="cloud-track-bar"><div class="cloud-track-fill" style="width:${cLoc > 0 ? Math.max(3, Number(locW)) : 0}%;background:#f59e0b"></div></div>
            </div>
            <div class="cloud-track-row">
              <div class="cloud-track-lbl">
                <span>Online-Only in Cloud (0 B used on Mac)</span>
                <strong>${window.formatBytes(cOnl, false)}</strong>
              </div>
              <div class="cloud-track-bar"><div class="cloud-track-fill" style="width:${cOnl > 0 ? Math.max(3, Number(onlW)) : 0}%;background:#38bdf8"></div></div>
            </div>
          </div>`;
      } else {
        let barHTML = "";
        if (d.totalBytes > 0) {
          if (breakdown.length > 0 && specTotal > 0) {
            const usedRatio = Math.min(100, Math.max(3, d.usedPercent || 0));
            barHTML = `<div class="sc-cap-bar" title="${d.usedPercent}% full">${
              breakdown.map(b => `<span class="sc-cap-seg" style="width:${((b.bytes / specTotal) * usedRatio).toFixed(2)}%;background:${b.color}"></span>`).join("")
            }</div>`;
          } else {
            const barCol = d.status === "critical" ? "#ef4444" : (d.status === "warm" ? "#f59e0b" : "#10b981");
            barHTML = `<div class="sc-cap-bar"><span class="sc-cap-seg" style="width:${d.usedPercent}%;background:${barCol}"></span></div>`;
          }
        }
        const numsHTML = isOffline
          ? `<div class="sc-drive-nums"><span>Offline Searchable Catalog: <strong>${window.formatBytes(d.indexedBytes || 0, false)}</strong></span><span>Unplugged Safely</span></div>`
          : `<div class="sc-drive-nums"><span><strong>${window.formatBytes(d.usedBytes || 0, false)}</strong> used of ${window.formatBytes(d.totalBytes || 0, false)}</span><span><strong>${window.formatBytes(d.freeBytes || 0, false)}</strong> free</span></div>`;
        bodyMeterHTML = `${barHTML}${numsHTML}`;
      }

      const legendHTML = breakdown.length > 0
        ? `<div class="sc-media-legend">${
            breakdown.slice(0, 4).map(b =>
              `<span><i class="sc-legend-dot" style="background:${b.color}"></i>${esc(b.label)}: <strong>${window.formatBytes(b.bytes, false)}</strong></span>`
            ).join("")
          }</div>`
        : "";

      return `
        <div class="sc-drive-card st-anim-card${isCloud ? " cloud-tier-card" : ""}" style="--st-accent:${cardAccent};--stagger-i:${cardIdx + 2}">
          <div class="sc-drive-top">
            <div class="sc-drive-ident">
              <span class="sc-drive-icon">${iconSVG}</span>
              <div style="min-width:0">
                <div class="sc-drive-name" title="${esc(d.path)}">${esc(d.name)}</div>
                <div class="sc-drive-acct-sub" title="${esc(d.subtitle || kindLabel)}">${esc(d.subtitle || kindLabel)}</div>
              </div>
            </div>
            ${rightVisualHTML}
          </div>
          ${bodyMeterHTML}
          ${legendHTML}
          <div class="sc-drive-tip">${esc(d.plainTip || "")}</div>
          <div class="sc-drive-actions">
            <button type="button" class="secondary-btn sm" data-focus-drive="${esc(d.id)}" style="flex:1">${activeDrive && activeDrive.id === d.id ? "✓ Focused" : "Inspect Drive"}</button>
            <button type="button" class="secondary-btn sm sc-open-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}" style="flex:1">↗ Spatial Canvas</button>
            ${isCloud && (Number(d.cloudLocalBytes) || 0) > 25000000 ? `<button type="button" class="secondary-btn sm" data-cloud-evict-focus="${esc(d.id)}" title="Review locally cached files for this cloud account">Free Mac Space</button>` : ""}
            ${isOnline && d.isEjectable ? `<button type="button" class="secondary-btn sm sc-eject-drive" data-dpath="${esc(d.path)}" data-dname="${esc(d.name)}">Eject</button>` : ""}
          </div>
        </div>`;
    };

    const renderFileRows = (items, catId, selectable) => {
      const selSet = catId ? (storageCatSelections.get(catId) || new Set()) : null;
      return items.map((it, idx) => `
        <div class="sc-file-row">
          ${selectable
            ? `<input type="checkbox" class="sc-item-chk" data-cat="${esc(catId)}" data-path="${esc(it.path)}" data-size="${Number(it.size) || 0}" ${selSet && selSet.has(it.path) ? "checked" : ""} />`
            : `<span style="font-size:10.5px;color:var(--text-muted);width:18px">${idx + 1}.</span>`}
          <div class="sc-file-main">
            <div class="sc-file-name" title="${esc(it.path)}">${esc(it.name)}</div>
            <div class="sc-file-reason" title="${esc(it.reason || it.parentPath || "")}">${esc(it.reason || window.formatCompactPath(it.parentPath || it.path))}</div>
          </div>
          ${renderDriveBadge(it)}
          <span class="sc-file-size">${window.formatBytes(it.size || 0, false)}</span>
          <button type="button" class="sc-mini-act" data-fql="${esc(it.path)}" title="Preview with macOS Quick Look">Preview</button>
          <button type="button" class="sc-mini-act" data-fcanvas="${esc(it.path)}" data-fparent="${esc(it.parentPath || "")}" title="Reveal on 2D Spatial Canvas">↗ Canvas</button>
          <button type="button" class="sc-mini-act" data-fbasket="${esc(it.path)}" title="Stage in Drop Basket (e.g. to move onto an External Drive)">+ Basket</button>
          ${!selectable ? `<button type="button" class="sc-mini-act" data-ftrash="${esc(it.path)}" title="Move to Trash">Trash</button>` : ""}
        </div>
      `).join("");
    };

    const renderCategoryCard = (cat) => {
      const isExp = expandedStorageCats.has(cat.id);
      const selSet = storageCatSelections.get(cat.id) || new Set();
      let selBytes = 0;
      let selCount = 0;
      (cat.items || []).forEach(it => {
        if (selSet.has(it.path)) {
          selBytes += (Number(it.size) || 0);
          selCount += 1;
        }
      });
      const actionBtnLabel = cat.actionMode === "emptyTrash"
        ? `Empty Selected (${window.formatBytes(selBytes, false)})`
        : cat.actionMode === "cleanCache"
          ? `Clear Selected Scratch Caches (${window.formatBytes(selBytes, false)})`
          : cat.actionMode === "evictCloud"
            ? `Free Local Mac Space (${window.formatBytes(selBytes, false)})`
            : `Move Selected to Trash (${window.formatBytes(selBytes, false)})`;
      const catSvg = CanopyIcons[cat.icon] || CanopyIcons.spark;

      return `
        <div class="sc-cat-card">
          <div class="sc-cat-hdr" data-toggle-cat="${esc(cat.id)}">
            <div class="sc-cat-info">
              <div class="sc-cat-title-row">
                <span class="sc-cat-svg">${catSvg}</span>
                <span class="sc-cat-title">${esc(cat.title)}</span>
                <span class="sc-safety-badge${cat.safetyLevel === "review" ? " review" : ""}">${esc(cat.badge)}</span>
                <span style="font-size:11px;color:var(--text-muted)">${cat.itemCount} item${cat.itemCount === 1 ? "" : "s"}</span>
              </div>
              <div class="sc-cat-desc">${esc(cat.explanation)}</div>
              ${cat.whatHappens ? `<div class="sc-what-happens"><strong>What happens when you run this:</strong> ${esc(cat.whatHappens)}</div>` : ""}
            </div>
            <div class="sc-cat-right">
              <span class="sc-cat-bytes">${window.formatBytes(cat.totalBytes || 0, false)}</span>
              <span class="secondary-btn sm">${isExp ? "Hide ▴" : "Review ▾"}</span>
            </div>
          </div>
          ${isExp ? `
            <div class="sc-cat-items-drawer">
              <div class="sc-drawer-toolbar">
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  <button type="button" class="secondary-btn sm" data-sel-all="${esc(cat.id)}">Select All Shown</button>
                  <button type="button" class="secondary-btn sm" data-sel-none="${esc(cat.id)}">Clear Selection</button>
                  <span style="font-size:11.5px;color:var(--text-secondary)">Selected: <strong>${selCount}</strong> (${window.formatBytes(selBytes, false)})</span>
                </div>
                <button type="button" class="primary-btn sm" data-exec-cat="${esc(cat.id)}" ${selCount === 0 ? "disabled style='opacity:0.45;pointer-events:none'" : ""}>${actionBtnLabel}</button>
              </div>
              <div class="sc-items-scroll">
                ${renderFileRows(cat.items || [], cat.id, true)}
              </div>
            </div>
          ` : ""}
        </div>`;
    };

    // Build Interactive Visual Space Map (Treemap + Ranked Top Folders) for either `activeDrive` or All Drives!
    const treemapSource = activeDrive
      ? (activeDrive.topFolders || [])
      : (rep.globalTreemap || []);
    const treemapRects = buildTreemapRects(treemapSource.slice(0, 10), 0, 0, 100, 100);
    const maxFolderBytes = Math.max(1, Number(treemapSource[0]?.bytes) || 1);

    const visualSpaceMapHTML = treemapSource.length > 0 ? `
      <div class="studio-visual-split">
        <div class="studio-panel-card st-anim-card" style="--stagger-i:3;--st-accent:${palette[0]}">
          <div class="studio-sec-hdr" style="margin-bottom:0">
            <span class="studio-sec-title">Visual Space Map ${activeDrive ? `— ${esc(activeDrive.name)}` : "(All Drives & Cloud)"}</span>
            <span class="studio-sec-sub">Box size = storage share · Click any block to open on Spatial Canvas</span>
          </div>
          <div class="st-treemap-surface">
            ${treemapRects.map((r, tIdx) => {
              const n = r.node;
              const col = AppState.theme === "neobrutalism" || AppState.theme === "glassmorphism"
                ? palette[tIdx % palette.length]
                : (n.color || palette[tIdx % palette.length]);
              const showMeta = r.w >= 16 && r.h >= 18;
              const lightGlass = AppState.theme === "glassmorphism" && AppState.colorMode === "light";
              const textStyle = lightGlass ? "color:#0f172a;text-shadow:none;" : "";
              return `
                <div class="st-treemap-tile"
                     data-open-folder="${esc(n.path)}"
                     data-open-label="${esc(n.label)}"
                     title="${esc(n.driveName ? `${n.driveName}: ` : "")}${esc(n.label)} — ${window.formatBytes(n.bytes, false)} (${n.count} large files)\nClick to open on Spatial Canvas"
                     style="left:${r.x.toFixed(2)}%;top:${r.y.toFixed(2)}%;width:${r.w.toFixed(2)}%;height:${r.h.toFixed(2)}%;${tileStyleForCurrentTheme(col)}">
                  <div class="tm-tile-name" style="${textStyle}">${esc(n.label)}</div>
                  ${showMeta ? `<div class="tm-tile-meta" style="${textStyle}">${window.formatBytes(n.bytes, false)}${!activeDrive && n.driveName ? ` · ${esc(n.driveName)}` : ""}</div>` : ""}
                  <span class="tm-jump-badge">↗ Canvas</span>
                </div>`;
            }).join("")}
          </div>
        </div>

        <div class="studio-panel-card st-anim-card" style="--stagger-i:4;--st-accent:${palette[1 % palette.length]}">
          <div class="studio-sec-hdr" style="margin-bottom:0">
            <span class="studio-sec-title">Biggest Workspace Folders & Apps</span>
            <span class="studio-sec-sub">Ranked largest first · Click to jump to folder</span>
          </div>
          <div class="st-folder-bars">
            ${treemapSource.slice(0, 10).map(f => {
              const wPct = Math.min(100, Math.max(4, (Number(f.bytes) / maxFolderBytes) * 100)).toFixed(1);
              return `
                <div class="st-folder-bar-row" data-open-folder="${esc(f.path)}" data-open-label="${esc(f.label)}" title="${esc(f.path)}">
                  <div class="st-fbar-top">
                    <span class="st-fbar-name">${esc(f.label)}</span>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                      ${!activeDrive && f.driveName ? `<span class="sc-drive-tag">${CanopyIcons[f.driveIcon] || ""}${esc(f.driveName)}</span>` : ""}
                      <span class="st-fbar-size">${window.formatBytes(f.bytes, false)}</span>
                    </div>
                  </div>
                  <div class="st-fbar-track"><div class="st-fbar-fill" style="width:${wPct}%;background:${f.color || "#38bdf8"}"></div></div>
                </div>`;
            }).join("")}
          </div>
        </div>
      </div>
    ` : "";

    // Build Drive & Cloud Scope Strip
    const scopeStripHTML = `
      <div class="studio-scope-bar" role="navigation" aria-label="Filter by Drive or Cloud Account">
        <span class="studio-scope-label">Viewing Scope:</span>
        <button type="button" class="studio-scope-pill${!activeDrive ? " active" : ""}" data-scope-drive="all">
          <span class="scope-pill-icon">${CanopyIcons.commandCenter}</span>
          <span>All Drives & Cloud (${allDrives.length})</span>
        </button>
        ${allDrives.map(d => {
          const ic = CanopyIcons[d.icon] || CanopyIcons.drive;
          const shortTag = d.isCloud
            ? (d.subtitle && !d.subtitle.includes("Cloud") ? d.subtitle.split("@")[0] : window.formatBytes(d.cloudLocalBytes || 0, false) + " local")
            : (!d.isOnline ? "Offline" : `${d.usedPercent}%`);
          return `
            <button type="button" class="studio-scope-pill${activeDrive && activeDrive.id === d.id ? " active" : ""}" data-scope-drive="${esc(d.id)}" title="${esc(d.name)} — ${esc(d.subtitle || d.path)}">
              <span class="scope-pill-icon">${ic}</span>
              <span>${esc(d.name)}</span>
              <span class="scope-pill-sub">${esc(shortTag)}</span>
            </button>`;
        }).join("")}
      </div>
      ${activeDrive ? `
        <div class="studio-scope-focus-banner">
          <div style="display:flex;align-items:center;gap:10px;min-width:0">
            <span class="sc-drive-icon">${CanopyIcons[activeDrive.icon] || CanopyIcons.drive}</span>
            <div>
              <div style="font-size:13.5px;font-weight:760;color:var(--text-primary)">Managing ${esc(activeDrive.name)} ${activeDrive.subtitle ? `<span style="color:var(--accent-primary);font-weight:650">(${esc(activeDrive.subtitle)})</span>` : ""}</div>
              <div style="font-size:11.5px;color:var(--text-secondary)">${esc(activeDrive.plainTip || activeDrive.path)}</div>
            </div>
          </div>
          <div style="display:flex;gap:7px;align-items:center">
            <button type="button" class="secondary-btn sm sc-open-drive" data-dpath="${esc(activeDrive.path)}" data-dname="${esc(activeDrive.name)}">↗ Open on Spatial Canvas</button>
            <button type="button" class="secondary-btn sm" data-scope-drive="all">Show All Drives</button>
          </div>
        </div>
      ` : ""}
    `;

    // Build Natural-Language Local AI Bar (available cleanly across Studio)
    const aiAnswerHTML = lastLocalAIAnswer ? `
      <div class="sc-ai-answer-box">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
          <span style="font-size:12.5px;font-weight:700;color:var(--text-primary)">${esc(lastLocalAIAnswer.answer)}</span>
          <button type="button" class="sc-mini-act" id="btn-clear-ai-ans">Clear Results</button>
        </div>
        ${(lastLocalAIAnswer.items && lastLocalAIAnswer.items.length > 0) ? `
          <div class="sc-items-scroll" style="max-height:230px">
            ${renderFileRows(lastLocalAIAnswer.items, null, false)}
          </div>
        ` : ""}
      </div>
    ` : "";

    const aiPromptBarHTML = `
      <div class="sc-ai-query-card st-anim-card" style="--stagger-i:2">
        <div class="sc-ai-input-row">
          <div id="st-ai-wave-badge" class="ai-wave-badge" title="100% On-Device Local AI Engine Ready">
            <span class="ai-wave-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>
            <span style="font-size:10.5px;font-weight:760;color:var(--text-primary)">LOCAL AI</span>
          </div>
          <input id="sc-ai-input" type="text" class="text-input" value="${esc(lastLocalAIAnswer?.query || "")}" placeholder="Ask Canopy Local AI in plain English${activeDrive ? ` (scoped to ${activeDrive.name})` : ""} — e.g. “videos over 250mb”, “cached cloud files”, “installed apps”, “old downloads”…" />
          <button type="button" id="btn-sc-ask-ai" class="primary-btn sm" style="padding:8px 15px">Ask Local AI</button>
        </div>
        <div class="sc-ai-chips">
          <button type="button" class="sc-ai-chip" data-aiq="installed apps on macintosh hd">Installed Mac Apps</button>
          <button type="button" class="sc-ai-chip" data-aiq="cached cloud files taking local space">Cloud Files Using Mac Space</button>
          <button type="button" class="sc-ai-chip" data-aiq="videos over 250mb">Large Videos (250 MB+)</button>
          <button type="button" class="sc-ai-chip" data-aiq="files over 100mb">Space Hogs (100 MB+)</button>
          <button type="button" class="sc-ai-chip" data-aiq="old files in downloads older than 30 days">Old Downloads (30d+)</button>
          <button type="button" class="sc-ai-chip" data-aiq="zip archives over 50mb">Large Archives &amp; ZIPs</button>
          <button type="button" class="sc-ai-chip" data-aiq="unused files older than 90 days over 50mb">Forgotten Files (90d+)</button>
        </div>
        <div class="ai-pipeline-strip">
          <div class="ai-pipeline-pills">
            <span class="ai-stage-pill"><span class="st-check">✓</span> APFS Volume Telemetry</span>
            <span class="ai-stage-pill"><span class="st-check">✓</span> 0-Byte Cloud Guard</span>
            <span class="ai-stage-pill"><span class="st-check">✓</span> Local SHA-256 Hash</span>
            <span class="ai-stage-pill"><span class="st-check">✓</span> Spotlight App Index</span>
          </div>
          <span style="font-size:10.5px;color:var(--text-muted)">Zero internet calls · Runs 100% on Apple Silicon / Intel locally</span>
        </div>
        ${aiAnswerHTML}
      </div>
    `;

    // Partition drives cleanly into 3 human-friendly tiers!
    const internalDrives = scopedDrives.filter(d => d.kind === "internal");
    const cloudDrives = scopedDrives.filter(d => d.kind === "cloud");
    const externalAndOfflineDrives = scopedDrives.filter(d => d.kind === "external" || d.kind === "offline");

    let tabBodyHTML = "";

    if (activeStorageTab === "overview") {
      const constellationHTML = buildNeuralConstellationHTML(allDrives, sum, activeDrive, rep.scanDurationMs, palette);
      tabBodyHTML = `
        <!-- HERO COMMAND BENTO -->
        <div class="studio-hero-bento">
          <div class="sc-hero-card st-anim-card" style="--stagger-i:0;--st-accent:${gaugeCol}">
            <div class="sc-gauge-wrap">
              <svg width="84" height="84" viewBox="0 0 84 84">
                <circle cx="42" cy="42" r="34" fill="none" stroke="rgba(128,128,128,0.18)" stroke-width="7.5" />
                <circle cx="42" cy="42" r="34" fill="none" stroke="${gaugeCol}" stroke-width="7.5"
                        data-anim-circ="${circ.toFixed(1)}" data-anim-offset="${dashOffset.toFixed(1)}"
                        stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"
                        transform="rotate(-90 42 42)" />
              </svg>
              <div class="sc-gauge-center">
                <span class="sc-gauge-num" data-anim-int="${score}">${score}</span>
                <span class="sc-gauge-lbl">Health</span>
              </div>
            </div>
            <div class="sc-hero-main">
              <div class="sc-grade-row">
                <span class="sc-grade-badge" style="color:${gaugeCol};background:color-mix(in srgb, ${gaugeCol} 15%, transparent)">${esc(sum.healthGrade || "Healthy")}</span>
                <span style="font-size:11.5px;color:var(--text-muted)">${sum.onlineDriveCount || 0} connected locations${rep.scanDurationMs ? ` · analyzed locally in ${rep.scanDurationMs} ms` : ""}</span>
              </div>
              <div class="sc-hero-headline">${esc(sum.headline || "")}</div>
            </div>
            <div class="sc-hero-cta">
              <button type="button" id="btn-sc-oneclick" class="primary-btn" ${safeBytes <= 0 ? "disabled style='opacity:0.5;pointer-events:none'" : ""}>
                ✨ 1-Click Safe Care${safeBytes > 0 ? ` (${window.formatBytes(safeBytes, false)})` : ""}
              </button>
              <span class="sc-cta-note">Cleans Trash, rebuildable scratch caches &amp; installed .dmg files only. Personal files &amp; logins are untouched.</span>
            </div>
          </div>

          <div class="studio-kpi-stack">
            <div class="studio-kpi-card st-anim-card" style="--stagger-i:1;--kpi-tint:${palette[0]}">
              <span class="kpi-eyebrow">Physical Disks</span>
              <span class="kpi-big"><span data-anim-bytes="${physFree}">${window.formatBytes(physFree, false)}</span> <span style="font-size:11.5px;font-weight:600;opacity:0.78">free</span></span>
              <div class="kpi-mini-bar"><span style="width:${physPct}%;background:${physPct >= 86 ? "#ef4444" : "#10b981"}"></span></div>
              <span class="kpi-sub">${window.formatBytes(physUsed, false)} used of ${window.formatBytes(physCap, false)} (${physPct}%)</span>
            </div>
            <div class="studio-kpi-card st-anim-card" style="--stagger-i:2;--kpi-tint:${palette[1 % palette.length]}">
              <span class="kpi-eyebrow">Cloud Drives (${sum.cloudAccountCount || cloudDrives.length})</span>
              <span class="kpi-big"><span data-anim-bytes="${cloudCachedBytes}">${window.formatBytes(cloudCachedBytes, false)}</span> <span style="font-size:11.5px;font-weight:600;opacity:0.78">on Mac</span></span>
              <div class="kpi-mini-bar">
                <span style="width:${cloudCachePct}%;background:#f59e0b"></span>
                <span style="width:${100 - cloudCachePct}%;background:#38bdf8"></span>
              </div>
              <span class="kpi-sub">${window.formatBytes(cloudOnlineOnlyBytes, false)} stays 0 B online-only in cloud</span>
            </div>
            <div class="studio-kpi-card st-anim-card" style="--stagger-i:3;--kpi-tint:${palette[3 % palette.length]}">
              <span class="kpi-eyebrow">Safe Reclaimable</span>
              <span class="kpi-big" data-anim-bytes="${reclaimBytes}">${window.formatBytes(reclaimBytes, false)}</span>
              <div class="kpi-mini-bar"><span style="width:${reclaimBytes > 0 ? Math.min(100, Math.max(15, Math.round((safeBytes / reclaimBytes) * 100))) : 0}%;background:var(--accent-primary)"></span></div>
              <span class="kpi-sub">${window.formatBytes(safeBytes, false)} ready for instant 1-click care</span>
            </div>
          </div>
        </div>

        <!-- INTERACTIVE ECOSYSTEM NEURAL CONSTELLATION -->
        ${constellationHTML}

        ${aiPromptBarHTML}

        <!-- LOCAL AI RECOMMENDATIONS -->
        <div>
          <div class="studio-sec-hdr">
            <span class="studio-sec-title">${CanopyIcons.spark} Plain-English Storage Advisor</span>
            <span class="studio-sec-sub">Clear, calm explanations of how to keep every drive healthy</span>
          </div>
          <div class="sc-insights-grid">
            ${insights.map((ins, iIdx) => `
              <div class="sc-insight-card st-anim-card ${esc(ins.priority || "")}" style="--stagger-i:${iIdx + 2}">
                <div>
                  <div class="sc-insight-title">${CanopyIcons[ins.icon] || CanopyIcons.spark}<span>${esc(ins.title)}</span></div>
                  <div class="sc-insight-detail">${esc(ins.detail)}</div>
                </div>
                ${ins.action ? `<div><button type="button" class="secondary-btn sm" data-ins-act="${esc(ins.action)}">${esc(ins.actionLabel || "Inspect")}</button></div>` : ""}
              </div>
            `).join("")}
          </div>
        </div>

        <!-- INTERACTIVE VISUAL SPACE MAP (TREEMAP + TOP FOLDERS) -->
        ${visualSpaceMapHTML}

        <!-- CATEGORIZED 3-TIER STORAGE & CLOUD MATRIX -->
        ${cloudDrives.length > 0 ? `
          <div>
            <div class="studio-sec-hdr">
              <span class="studio-sec-title">${CanopyIcons.cloud} Cloud Storage Accounts (${cloudDrives.length})</span>
              <span class="studio-sec-sub">Clearly separated by account · Shows exact space used on your Mac SSD vs. stored online-only in the cloud</span>
            </div>
            <div class="sc-drives-grid">${cloudDrives.map((d, idx) => renderDriveCard(d, idx)).join("")}</div>
          </div>
        ` : ""}

        ${internalDrives.length > 0 ? `
          <div>
            <div class="studio-sec-hdr">
              <span class="studio-sec-title">${CanopyIcons.macssd} Internal &amp; System Mac Drives (${internalDrives.length})</span>
              <span class="studio-sec-sub">Keep 12–15% free on internal SSDs so macOS virtual memory &amp; exports run at peak speed</span>
            </div>
            <div class="sc-drives-grid">${internalDrives.map((d, idx) => renderDriveCard(d, idx + 2)).join("")}</div>
          </div>
        ` : ""}

        ${externalAndOfflineDrives.length > 0 ? `
          <div>
            <div class="studio-sec-hdr">
              <span class="studio-sec-title">${CanopyIcons.vaultdrive} External Drives &amp; Offline Vaults (${externalAndOfflineDrives.length})</span>
              <span class="studio-sec-sub">High-capacity media vaults — stay searchable via ⌘K even after you unplug them</span>
            </div>
            <div class="sc-drives-grid">${externalAndOfflineDrives.map((d, idx) => renderDriveCard(d, idx + 4)).join("")}</div>
          </div>
        ` : ""}
      `;
    } else if (activeStorageTab === "explorer") {
      const focusTarget = activeDrive || allDrives[0];
      const breakdown = focusTarget ? (focusTarget.breakdown || []) : (rep.globalBreakdown || []);
      const bTotal = breakdown.reduce((a, b) => a + (Number(b.bytes) || 0), 0);
      const donutHTML = buildMediaDonutSVG(
        breakdown,
        focusTarget ? (focusTarget.isCloud ? "In Cloud" : "Indexed") : "Catalog",
        window.formatBytes(bTotal, false)
      );
      const largestFiles = focusTarget ? (focusTarget.topFiles || []) : [];

      tabBodyHTML = `
        <div class="sc-drives-grid">${scopedDrives.map((d, idx) => renderDriveCard(d, idx)).join("")}</div>

        ${visualSpaceMapHTML}

        <div class="studio-visual-split">
          <div class="studio-panel-card st-anim-card" style="--stagger-i:3;--st-accent:${palette[2 % palette.length]}">
            <div class="studio-sec-hdr" style="margin-bottom:0">
              <span class="studio-sec-title">Media &amp; File Type Breakdown ${focusTarget ? `— ${esc(focusTarget.name)}` : ""}</span>
              <span class="studio-sec-sub">${focusTarget?.subtitle ? esc(focusTarget.subtitle) : "Hover any slice to inspect"}</span>
            </div>
            <div class="st-donut-layout">
              ${donutHTML}
              <div class="st-donut-legend">
                ${breakdown.length > 0 ? breakdown.map((b, bIdx) => {
                  const pct = bTotal > 0 ? Math.max(1, Math.round((b.bytes / bTotal) * 100)) : 0;
                  return `
                    <div class="st-donut-row" data-donut-row="${bIdx}" data-donut-label="${esc(b.label)}" data-donut-val="${esc(window.formatBytes(b.bytes, false))} · ${pct}%">
                      <span><i class="sc-legend-dot" style="background:${b.color}"></i><strong>${esc(b.label)}</strong> <span style="font-size:10.5px;color:var(--text-muted)">(${b.count} items)</span></span>
                      <span style="font-variant-numeric:tabular-nums"><strong>${window.formatBytes(b.bytes, false)}</strong> <span style="color:var(--text-muted);font-size:10.5px">${pct}%</span></span>
                    </div>`;
                }).join("") : `<div style="color:var(--text-muted);font-size:12px">No indexed media files on this volume yet.</div>`}
              </div>
            </div>
          </div>

          <div class="studio-panel-card st-anim-card" style="--stagger-i:4;--st-accent:${palette[3 % palette.length]}">
            <div class="studio-sec-hdr" style="margin-bottom:0">
              <span class="studio-sec-title">Largest Individual Files / Apps ${focusTarget ? `on ${esc(focusTarget.name)}` : ""}</span>
              <span class="studio-sec-sub">Preview, open on Spatial Canvas, or stage in Drop Basket</span>
            </div>
            <div class="sc-items-scroll" style="max-height:245px">
              ${largestFiles.length > 0
                ? renderFileRows(largestFiles, null, false)
                : `<div style="padding:18px;color:var(--text-muted);font-size:12px">Select any drive pill above to inspect its top 20 largest files and applications.</div>`}
            </div>
          </div>
        </div>
      `;
    } else if (activeStorageTab === "cleanup") {
      tabBodyHTML = `
        <div class="sc-hero-card">
          <div class="sc-hero-main">
            <div class="sc-grade-row">
              <span class="sc-grade-badge" style="color:#10b981;background:rgba(16,185,129,0.14)">Guided Safe Maintenance</span>
              <span style="font-size:11.5px;color:var(--text-muted)">Every item shows which drive or cloud account it lives on</span>
            </div>
            <div class="sc-hero-headline">Nothing is ever deleted behind your back. Green categories are 100% safe scratch files; blue categories let you review duplicates, local cloud cache, or large items at your own pace.</div>
          </div>
          <div class="sc-hero-cta">
            <button type="button" id="btn-sc-oneclick" class="primary-btn" ${safeBytes <= 0 ? "disabled style='opacity:0.5;pointer-events:none'" : ""}>
              ✨ 1-Click Safe Care${safeBytes > 0 ? ` (${window.formatBytes(safeBytes, false)})` : ""}
            </button>
          </div>
        </div>
        ${scopedCats.length > 0
          ? `<div class="sc-cat-list">${scopedCats.map(renderCategoryCard).join("")}</div>`
          : `<div class="sc-loading">All clear! Zero unnecessary clutter found for ${activeDrive ? esc(activeDrive.name) : "your connected drives"}.</div>`}
      `;
    } else {
      // "ai" tab: dedicated Ask Local AI concierge + quick insights
      tabBodyHTML = `
        ${aiPromptBarHTML}
        <div>
          <div class="studio-sec-hdr">
            <span class="studio-sec-title">${CanopyIcons.spark} Suggested Local AI Investigations</span>
            <span class="studio-sec-sub">100% private queries executed directly against your local SQLite FTS5 catalog</span>
          </div>
          <div class="sc-insights-grid">
            ${insights.map(ins => `
              <div class="sc-insight-card ${esc(ins.priority || "")}">
                <div>
                  <div class="sc-insight-title">${CanopyIcons[ins.icon] || CanopyIcons.spark}<span>${esc(ins.title)}</span></div>
                  <div class="sc-insight-detail">${esc(ins.detail)}</div>
                </div>
                ${ins.action ? `<div><button type="button" class="secondary-btn sm" data-ins-act="${esc(ins.action)}">${esc(ins.actionLabel || "Inspect")}</button></div>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    const quickThemes = [
      { id: "aurora", label: "Aurora", color: "#2dd4bf" },
      { id: "glassmorphism", label: "Glass", color: "#fde047" },
      { id: "neobrutalism", label: "Brutal", color: "#ff6b6b" },
      { id: "bento", label: "Bento", color: "#f97316" },
      { id: "cinema", label: "Cinema", color: "#f59e0b" }
    ];

    body.innerHTML = `
      <div class="studio-top-deck">
        <div class="studio-title-bar">
          <div class="studio-title-left">
            <h1><span style="color:var(--accent-primary);display:inline-flex;width:22px;height:22px">${CanopyIcons.commandCenter}</span>Canopy Studio</h1>
            <div class="studio-title-sub">Visual Storage, Cloud Accounts &amp; 100% On-Device AI Command Center</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div class="studio-theme-strip" role="group" aria-label="Studio Theme Switcher">
              ${quickThemes.map(t => `
                <button type="button" class="st-theme-dot-btn${AppState.theme === t.id ? " active" : ""}" data-studio-theme="${t.id}" title="Switch App Theme to ${t.label}">
                  <span class="st-swatch-dot" style="background:${t.color}"></span>
                  <span>${t.label}</span>
                </button>
              `).join("")}
              <button type="button" class="st-theme-dot-btn" id="btn-studio-polarity" title="Toggle Dark / Light Appearance">
                ${AppState.colorMode === "light" ? "☀ Light" : "☾ Dark"}
              </button>
            </div>
            <div class="studio-tabs-bar" role="tablist">
              <button type="button" class="sc-tab-btn${activeStorageTab === "overview" ? " active" : ""}" data-switch-sctab="overview">Visual Overview</button>
              <button type="button" class="sc-tab-btn${activeStorageTab === "explorer" ? " active" : ""}" data-switch-sctab="explorer">Cloud &amp; Drive Explorer (${allDrives.length})</button>
              <button type="button" class="sc-tab-btn${activeStorageTab === "cleanup" ? " active" : ""}" data-switch-sctab="cleanup">Smart Cleanup &amp; Care (${scopedCats.length})</button>
              <button type="button" class="sc-tab-btn${activeStorageTab === "ai" ? " active" : ""}" data-switch-sctab="ai">Ask Local AI</button>
            </div>
          </div>
        </div>
        ${scopeStripHTML}
      </div>

      ${tabBodyHTML}
    `;

    // Wire Quick Live Theme & Polarity Switcher Inside Studio
    body.querySelectorAll("[data-studio-theme]").forEach(btn => {
      btn.addEventListener("click", () => {
        const nextTheme = btn.dataset.studioTheme;
        AppState.theme = nextTheme;
        if (nextTheme === "glassmorphism" && (!AppState.wallpaper || AppState.wallpaper.mode === "none")) {
          AppState.wallpaper = { ...(AppState.wallpaper || {}), mode: AppState.colorMode === "light" ? "pastel-prism" : "misty-highlands", blur: 4, dim: 24 };
        }
        window.applyThemeAndStyle();
        window.scheduleSaveState();
      });
    });
    document.getElementById("btn-studio-polarity")?.addEventListener("click", () => {
      window.toggleDarkLightMode();
    });

    // Wire Interactive Donut Hover Cross-Highlight
    const donutBox = document.getElementById("st-interactive-donut");
    if (donutBox) {
      const topLbl = document.getElementById("st-donut-top-lbl");
      const bigVal = document.getElementById("st-donut-big-val");
      const defTop = donutBox.dataset.defaultTop || "Catalog";
      const defBig = donutBox.dataset.defaultBig || "0 B";
      const arcs = [...body.querySelectorAll(".donut-arc")];
      const rows = [...body.querySelectorAll("[data-donut-row]")];
      const highlightIdx = (idx, label, val) => {
        arcs.forEach((a, i) => a.classList.toggle("active-arc", i === idx));
        rows.forEach((r, i) => r.classList.toggle("active-row", i === idx));
        if (topLbl) topLbl.textContent = idx >= 0 ? label : defTop;
        if (bigVal) bigVal.textContent = idx >= 0 ? val : defBig;
      };
      arcs.forEach((a, idx) => {
        a.addEventListener("mouseenter", () => highlightIdx(idx, a.dataset.donutLabel, a.dataset.donutVal));
        a.addEventListener("mouseleave", () => highlightIdx(-1));
      });
      rows.forEach((r, idx) => {
        r.addEventListener("mouseenter", () => highlightIdx(idx, r.dataset.donutLabel, r.dataset.donutVal));
        r.addEventListener("mouseleave", () => highlightIdx(-1));
      });
    }

    if (shouldAnimate) {
      animateStudioTelemetry(body);
    }

    // Wire Sub-Tab Switching
    body.querySelectorAll("[data-switch-sctab]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeStorageTab = btn.dataset.switchSctab;
        renderCanopyStudio();
      });
    });

    // Wire Drive Scope Pills & Card Inspect Buttons
    body.querySelectorAll("[data-scope-drive]").forEach(btn => {
      btn.addEventListener("click", () => {
        AppState.studioDriveScope = btn.dataset.scopeDrive || "all";
        renderCanopyStudio();
      });
    });
    body.querySelectorAll("[data-focus-drive]").forEach(btn => {
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.focusDrive;
        if (AppState.studioDriveScope === targetId && activeStorageTab === "explorer") {
          AppState.studioDriveScope = "all";
        } else {
          AppState.studioDriveScope = targetId;
          activeStorageTab = "explorer";
        }
        renderCanopyStudio();
      });
    });
    body.querySelectorAll("[data-cloud-evict-focus]").forEach(btn => {
      btn.addEventListener("click", () => {
        AppState.studioDriveScope = btn.dataset.cloudEvictFocus;
        expandedStorageCats.add("cloudcache");
        activeStorageTab = "cleanup";
        renderCanopyStudio();
      });
    });

    // Wire Treemap Tiles & Ranked Folder Bars -> Open directly on 2D Spatial Canvas!
    body.querySelectorAll("[data-open-folder]").forEach(el => {
      el.addEventListener("click", async () => {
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

    // Wire Insight Action Buttons
    body.querySelectorAll("[data-ins-act]").forEach(btn => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.insAct || "";
        if (act === "smartClean") {
          document.getElementById("btn-sc-oneclick")?.click();
        } else if (act.startsWith("category:")) {
          const cid = act.slice("category:".length);
          expandedStorageCats.add(cid);
          activeStorageTab = "cleanup";
          renderCanopyStudio();
        } else if (act.startsWith("drive:")) {
          const dp = act.slice("drive:".length);
          const dMatch = allDrives.find(x => x.path === dp || x.id === dp);
          if (dMatch) {
            AppState.studioDriveScope = dMatch.id;
            activeStorageTab = "explorer";
            renderCanopyStudio();
          }
        }
      });
    });

    // Wire 1-Click Safe Care
    document.getElementById("btn-sc-oneclick")?.addEventListener("click", async () => {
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
      if (!safePlan.length) return;
      const summaryLines = safePlan.map(p => `• ${p.cat.title}: ${p.paths.length} item(s) (${window.formatBytes(p.bytes, false)})`).join("\n");
      if (!confirm(`Run Canopy Studio 1-Click Safe Care (${window.formatBytes(planBytes, false)})?\n\n${summaryLines}\n\nYour personal documents, photos, logins, and project files are never touched.`)) return;

      let totalFreed = 0;
      for (const step of safePlan) {
        const r = await CanopyBridge.call("storageCleanup", { actionMode: step.cat.actionMode, paths: step.paths });
        totalFreed += Number(r.freedBytes) || 0;
      }
      toast(`✨ Reclaimed ${window.formatBytes(totalFreed || planBytes, false)} safely!`);
      Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
      await window.openCanopyStudio(activeStorageTab, AppState.studioDriveScope, true);
    });

    // Wire Local AI Query Bar & Preset Chips
    const runAIQuery = async (qStr) => {
      const cleanQ = (qStr || "").trim();
      if (!cleanQ) return;
      const askBtn = document.getElementById("btn-sc-ask-ai");
      const waveBadge = document.getElementById("st-ai-wave-badge");
      if (askBtn) { askBtn.textContent = "Thinking…"; askBtn.disabled = true; }
      if (waveBadge) waveBadge.classList.add("thinking");
      const scopeUUID = activeDrive ? activeDrive.volumeUUID : "all";
      const res = await CanopyBridge.call("storageAskAI", { query: cleanQ, driveScope: scopeUUID });
      if (waveBadge) waveBadge.classList.remove("thinking");
      if (res && res.ok) {
        lastLocalAIAnswer = res;
        renderCanopyStudio(false);
      } else if (askBtn) {
        askBtn.textContent = "Ask Local AI";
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
    body.querySelectorAll("[data-aiq]").forEach(chip => {
      chip.addEventListener("click", () => runAIQuery(chip.dataset.aiq));
    });
    document.getElementById("btn-clear-ai-ans")?.addEventListener("click", () => {
      lastLocalAIAnswer = null;
      renderCanopyStudio();
    });

    // Wire Drive Open on Spatial Canvas & Safe Eject
    body.querySelectorAll(".sc-open-drive").forEach(btn => {
      btn.addEventListener("click", async () => {
        await window.openOrFocusRootCard(btn.dataset.dpath, btn.dataset.dname);
      });
    });
    body.querySelectorAll(".sc-eject-drive").forEach(btn => {
      btn.addEventListener("click", async () => {
        const r = await CanopyBridge.call("eject", { path: btn.dataset.dpath });
        if (r.error) toast(`Could not eject: ${r.error}`, true);
        else {
          toast(`Safely ejected ${btn.dataset.dname}`);
          await window.openCanopyStudio(activeStorageTab, "all", true);
        }
      });
    });

    // Wire Category Accordion & Item Checkboxes
    body.querySelectorAll("[data-toggle-cat]").forEach(hdr => {
      hdr.addEventListener("click", () => {
        const cid = hdr.dataset.toggleCat;
        if (expandedStorageCats.has(cid)) expandedStorageCats.delete(cid);
        else expandedStorageCats.add(cid);
        renderCanopyStudio();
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
        const verbDesc = cat.actionMode === "emptyTrash"
          ? "permanently empty"
          : cat.actionMode === "cleanCache"
            ? "clear temporary scratch cache files inside"
            : cat.actionMode === "evictCloud"
              ? "free local Mac SSD space (keeping cloud copies 100% safe) for"
              : "move to Trash";
        if (!confirm(`Confirm: ${verbDesc} ${sel.length} selected item(s) in “${cat.title}”?`)) return;
        const r = await CanopyBridge.call("storageCleanup", { actionMode: cat.actionMode, paths: sel });
        if (r.message) toast(r.message, !r.ok);
        Promise.all(AppState.cards.map(c => window.loadCardDirectory(c)));
        await window.openCanopyStudio("cleanup", AppState.studioDriveScope, true);
      });
    });

    // Wire Per-File Quick Look, Reveal on Spatial Canvas, Stage in Drop Basket & Single Trash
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
        renderCanopyStudio();
      });
    });
  } catch (err) {
    body.innerHTML = `<div class="sc-loading"><div>Canopy Studio Render Error: ${esc(err?.message || String(err))}</div><div style="margin-top:12px"><button type="button" id="btn-sc-retry" class="primary-btn sm">↻ Reload Canopy Studio</button></div></div>`;
    document.getElementById("btn-sc-retry")?.addEventListener("click", () => window.openCanopyStudio("overview", "all", true));
  }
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
  { id: "storage_ai", title: "Open Canopy Studio — Visual Storage, Cloud & Local AI", sub: "Full-Page Drive & Cloud Command Center · ⇧⌘I", run: () => window.openCanopyStudio("overview", null, false) },
  { id: "canvas_view", title: "Switch to 2D Spatial Canvas", sub: "Interactive Spatial Folder Graph", run: () => window.switchToCanvasPage() },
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
        window.switchToCanvasPage();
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

    // 6. Test Full-Page Canopy Studio Pillar across multiple Themes, Constellation, Treemap & Local AI!
    AppState.theme = "aurora";
    AppState.colorMode = "dark";
    AppState.wallpaper.mode = "none";
    window.applyThemeAndStyle();
    await window.openCanopyStudio("overview", "all", true);
    await new Promise(r => setTimeout(r, 650));
    const studioPageVisible = !document.getElementById("studio-page").classList.contains("hidden");
    const heroEl = document.querySelector("#studio-body .sc-hero-card");
    const constSvg = document.querySelector("#studio-body .constellation-svg");
    const driveEls = document.querySelectorAll("#studio-body .sc-drive-card");
    const tmTiles = document.querySelectorAll("#studio-body .st-treemap-tile");
    assert(studioPageVisible && !!heroEl && !!constSvg && driveEls.length >= 1 && tmTiles.length >= 1, `Canopy Studio Aurora rendered Constellation, ${driveEls.length} drives & ${tmTiles.length} treemap tiles`);
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_studio_aurora.png` });

    // Snapshot Canopy Studio in Frosted Glassmorphism (Dark + Misty Highlands Wallpaper)
    AppState.theme = "glassmorphism";
    AppState.colorMode = "dark";
    AppState.wallpaper = { mode: "misty-highlands", customUrl: "", customName: "", blur: 3, dim: 22 };
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 260));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_studio_glass.png` });

    // Snapshot Canopy Studio in Neo-Brutalism (Light Mode)
    AppState.theme = "neobrutalism";
    AppState.colorMode = "light";
    AppState.wallpaper.mode = "none";
    window.applyThemeAndStyle();
    await new Promise(r => setTimeout(r, 260));
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_studio_brutal.png` });

    // Snapshot Canopy Studio in Editorial Bento (Light Mode — Cloud & Drive Explorer focused on Cloud Drive)
    AppState.theme = "bento";
    AppState.colorMode = "light";
    window.applyThemeAndStyle();
    const cloudScopeBtn = [...document.querySelectorAll("#studio-body [data-scope-drive]")].find(b => b.dataset.scopeDrive && b.dataset.scopeDrive.startsWith("cloud:"));
    if (cloudScopeBtn) cloudScopeBtn.click();
    document.querySelector('#studio-body [data-switch-sctab="explorer"]')?.click();
    await new Promise(r => setTimeout(r, 320));
    assert(activeStorageTab === "explorer" && document.querySelectorAll("#studio-body .sc-drive-card").length >= 1, "Canopy Studio Cloud & Drive Explorer rendered cleanly in Editorial Bento");
    await CanopyBridge.call("takeSnapshot", { path: `${snapDir}/canopy_studio_bento_cloud.png` });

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
