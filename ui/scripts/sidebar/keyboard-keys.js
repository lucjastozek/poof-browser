/* Keys in the tab list: arrows, Home/End, Enter, Delete, F2, typing to jump, Escape. Focus is kept
   through redraws, Ctrl+Z undoes, and F6 moves between the address bar, the list and the page. */
(() => {
  let typed = "",
    typedTimer = 0;

  function focusItem(e, n) {
    if (!n) return;
    e.preventDefault();
    n.focus();
  }

  function toggleFolderFromKey(e, it, f) {
    e.preventDefault();
    toggleFolderNow(
      it.closest(".tab-folder"),
      it,
      it.querySelector(".folder-chevron"),
      it.querySelector(".folder-glyph"),
      f,
    );
  }

  function moveTileVertically(e, it, items, d) {
    const r = it.getBoundingClientRect();
    const tiles = items.filter((n) => n.classList.contains("tile"));
    const cand = tiles.filter((n) => {
      const b = n.getBoundingClientRect();
      return d > 0 ? b.top > r.bottom - 4 : b.bottom < r.top + 4;
    });
    if (cand.length) {
      const tops = cand.map((n) => n.getBoundingClientRect().top);
      const want = d > 0 ? Math.min(...tops) : Math.max(...tops);
      const sameRow = cand.filter(
        (n) => Math.abs(n.getBoundingClientRect().top - want) < 4,
      );
      const cx = (n) => n.getBoundingClientRect().left + n.offsetWidth / 2;
      return focusItem(
        e,
        sameRow.reduce((a, b) =>
          Math.abs(cx(b) - cx(it)) < Math.abs(cx(a) - cx(it)) ? b : a,
        ),
      );
    }
    if (d < 0) return e.preventDefault();
    return focusItem(
      e,
      items.find((n) => !n.classList.contains("tile")),
    );
  }

  function moveVertically(e, it, items, i, d) {
    if (it.classList.contains("tile"))
      return moveTileVertically(e, it, items, d);
    return focusItem(e, items[i + d]);
  }

  function folderHeadArrow(e, it, items, i, d) {
    const f = folderOf(it);
    if (!f) return;
    if (d > 0) {
      if (f.collapsed) return toggleFolderFromKey(e, it, f);
      const next = items[i + 1];
      return focusItem(
        e,
        next && next.closest(".tab-folder") === it.closest(".tab-folder")
          ? next
          : null,
      );
    }
    if (!f.collapsed) return toggleFolderFromKey(e, it, f);
  }

  function moveHorizontally(e, it, items, i, d) {
    if (it.classList.contains("tile")) {
      const next = items[i + d];
      return focusItem(
        e,
        next && next.classList.contains("tile") ? next : null,
      );
    }
    if (it.classList.contains("folder-head"))
      return folderHeadArrow(e, it, items, i, d);
    if (d < 0 && it.closest(".folder-contents"))
      return focusItem(
        e,
        it.closest(".tab-folder").querySelector(".folder-head"),
      );
  }

  function deleteItem(it) {
    if (it.classList.contains("tile"))
      send({ cmd: "unfav_tab", id: it.dataset.id });
    else if (it.dataset.fileId)
      send({ cmd: "remove_file", id: it.dataset.fileId });
    else if (it.dataset.id) window.__closeTab(it.dataset.id);
  }

  function typeToJump(e, items, i, k) {
    typed += k.toLowerCase();
    clearTimeout(typedTimer);
    typedTimer = setTimeout(() => (typed = ""), 700);
    const order = [
      ...items.slice(i + (typed.length > 1 ? 0 : 1)),
      ...items.slice(0, i + 1),
    ];
    const hit = order.find((n) => navNameOf(n).toLowerCase().startsWith(typed));
    if (hit) focusItem(e, hit);
  }

  function onListKeyDown(e) {
    const it = navItemOf(e.target);
    if (!it || it !== e.target || !notInSwipe(it)) return;
    const items = navItems();
    const i = items.indexOf(it);
    const k = e.key;
    const head = it.classList.contains("folder-head");
    const tile = it.classList.contains("tile");

    if (e.altKey && !e.ctrlKey && !e.metaKey && /^Arrow/.test(k)) {
      e.preventDefault();
      const horizontal = k === "ArrowLeft" || k === "ArrowRight";
      return reorderItem(
        it,
        k === "ArrowUp" || k === "ArrowLeft" ? -1 : 1,
        horizontal,
      );
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((k === "F10" && e.shiftKey) || k === "ContextMenu") {
      e.preventDefault();
      return openMenuFor(it);
    }
    if (e.shiftKey) return;

    if (k === "ArrowDown" || k === "ArrowUp")
      return moveVertically(e, it, items, i, k === "ArrowDown" ? 1 : -1);
    if (k === "ArrowRight" || k === "ArrowLeft")
      return moveHorizontally(e, it, items, i, k === "ArrowRight" ? 1 : -1);
    if (k === "Home") return focusItem(e, items[0]);
    if (k === "End") return focusItem(e, items[items.length - 1]);
    if (k === "Enter" || k === " ") {
      if (head) return; // the folder handles these itself
      e.preventDefault();
      return it.click();
    }
    if (k === "Delete") {
      e.preventDefault();
      return deleteItem(it);
    }
    if (k === "F2" && head) {
      e.preventDefault();
      const f = folderOf(it);
      const name = it.querySelector(".folder-name");
      if (f && !f.live && name) renameFolderInline(name, f);
      return;
    }
    if (k === "F2" && it.dataset.id && !tile) {
      e.preventDefault();
      return renameTabInline(it.dataset.id);
    }
    if (k === "Escape") {
      if (S && S.active) {
        e.preventDefault();
        send({ cmd: "focus_tab", id: S.active });
      }
      return;
    }
    if (k.length === 1 && /\S/.test(k)) typeToJump(e, items, i, k);
  }
  side.addEventListener("keydown", onListKeyDown);

  // Ctrl+Z undoes the last close, delete or removal (not while typing in a field).
  document.addEventListener("keydown", (e) => {
    if (
      e.key.toLowerCase() !== "z" ||
      !(e.ctrlKey || e.metaKey) ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const t = e.target;
    if (
      t &&
      (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    )
      return;
    e.preventDefault();
    send({ cmd: "undo" });
  });

  function focusTabOrUrl() {
    if (S && S.active) send({ cmd: "focus_tab", id: S.active });
    else $("url").focus();
  }
  function focusList() {
    (
      navItems().find((n) => n.tabIndex === 0) ||
      navItems()[0] ||
      $("hdr")
    ).focus();
  }
  function cycleFocusZone(e) {
    const inUrl = document.activeElement === $("url");
    const inList = !!navItemOf(document.activeElement);
    if (e.shiftKey) {
      if (inUrl) {
        if (S && S.active) send({ cmd: "focus_tab", id: S.active });
        else focusList();
      } else if (inList) $("url").focus();
      else focusList();
    } else if (inUrl) focusList();
    else if (inList) focusTabOrUrl();
    else $("url").focus();
  }
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "F6" || e.ctrlKey || e.altKey) return;
      if (document.querySelector(".tabsw:not([hidden])")) return;
      e.preventDefault();
      cycleFocusZone(e);
    },
    true,
  );

  function announcePosition(it, items) {
    const zone = it.closest("#favs,#pinned,#tabs");
    const inFolder = !!it.closest(".folder-contents");
    const group = items.filter(
      (n) =>
        n.closest("#favs,#pinned,#tabs") === zone &&
        !!n.closest(".folder-contents") === inFolder,
    );
    window.__announce(
      navNameOf(it) +
        ", position " +
        (group.indexOf(it) + 1) +
        " of " +
        group.length,
    );
  }

  function restoreFocusAfterRedraw(had) {
    const items = navItems();
    const it =
      items.find((n) => navKeyOf(n) === had.key) ||
      items[Math.min(Math.max(had.idx, 0), items.length - 1)];
    if (!it) return;
    it.focus({ preventScroll: true });
    setRoving(it);
    if (movedNote && navKeyOf(it) === had.key) {
      movedNote = false;
      announcePosition(it, items);
    }
  }

  const base = window.__setState;
  window.__setState = (s) => {
    const prev = S;
    const cur = navItemOf(document.activeElement);
    const had =
      cur && document.activeElement === cur
        ? { key: navKeyOf(cur), idx: navItems().indexOf(cur) }
        : null;
    base(s);
    decorate();
    if (had) restoreFocusAfterRedraw(had);
    if (prev && S && prev !== S) announceChanges(prev, S);
  };

  decorate();
})();
