/* Chrome Web Store detail pages: the "Add to Chrome" button becomes "Add to poof", and a click installs
   the extension into poof instead. Runs in every main-frame page before the page's own scripts, and only
   acts on the store's detail pages.

   The store re-renders its buttons, resets their text, and moves between its pages without a reload, so the
   label is checked again after every change of the page (including buttons inside shadow roots), not only
   once. A click is judged by the button as it is at that moment, and taken in the window's capture phase, so
   the store's own click handlers never see it (they would start the install and its download). The request
   goes to the browser as `store_install`: the browser takes the extension from the tab's own address. The
   result comes back through `window.__poofExtDone` (see events.rs). */
(() => {
  // The store is one application: moving from its list to an extension changes the address without a
  // reload. So the address is checked each time the page changes, not only when the script starts.
  const host = location.hostname;
  if (host !== "chromewebstore.google.com" && host !== "chrome.google.com")
    return;
  const onDetail = () => location.pathname.includes("/detail/");

  // The store's label in the languages it is shown in. Matched on the whole label, ignoring case.
  // Written from memory, so a language missing here is still caught by the attribute fallback below.
  const ADD_LABELS = [
    "Add to Chrome",
    "Add to Edge",
    "Dodaj do Chrome",
    "Přidat do Chromu",
    "Toevoegen aan Chrome",
    "Lägg till i Chrome",
    "Legg til i Chrome",
    "Føj til Chrome",
    "Lisää Chromeen",
    "Zu Chrome hinzufügen",
    "Ajouter à Chrome",
    "Añadir a Chrome",
    "Afegeix a Chrome",
    "Aggiungi a Chrome",
    "Adicionar ao Chrome",
    "Adăugați în Chrome",
    "Hozzáadás a Chrome-hoz",
    "Προσθήκη στο Chrome",
    "Chrome'a ekle",
    "Добавить в Chrome",
    "Додати до Chrome",
    "Добавяне към Chrome",
    "הוספה ל-Chrome",
    "إضافة إلى Chrome",
    "Chrome में जोड़ें",
    "เพิ่มลงใน Chrome",
    "Thêm vào Chrome",
    "Tambahkan ke Chrome",
    "Chromeに追加",
    "Chrome에 추가",
    "添加至 Chrome",
    "加到 Chrome",
  ].map((s) => s.toLowerCase());

  // The install button's own hooks in Google's markup (its jsname and data-idom-class). Used when the
  // label is in a language the list above does not have. Never used on a button that says "remove".
  const INSTALL_JSNAME = "wQO0od";
  const INSTALL_CLASS = "Bd8P3";
  const REMOVE_WORDS =
    /remov|usu|entfern|supprim|elimin|rimuov|verwijder|odebr|fjern|poista|kald|удал|видал|削除|삭제|移除|刪除|הסר|إزالة|ลบ|xóa|hapus/i;

  const TEXT = "Add to poof";
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const isAddLabel = (s) => ADD_LABELS.includes(norm(s));
  const isInstallHook = (b) =>
    (b.getAttribute("jsname") === INSTALL_JSNAME ||
      b.dataset.idomClass === INSTALL_CLASS) &&
    !REMOVE_WORDS.test(b.textContent);
  // Whether this button is the store's add-to-Chrome button as it is right now.
  const isInstallButton = (b) =>
    !!b &&
    (b.dataset.poofAdd === "1" ||
      isAddLabel(b.textContent) ||
      isAddLabel(b.getAttribute("aria-label")) ||
      isInstallHook(b));

  let busy = null; // the button waiting for the install result
  const finished = new WeakSet(); // buttons whose install succeeded: they keep "Added to poof"
  // The label a button should show: "Adding…" while it waits, "Added" once its install succeeded.
  const labelFor = (button) => (finished.has(button) ? "Added to poof" : TEXT);

  // The text node that holds the label. Looked up again whenever the store has replaced it.
  const labelNode = new WeakMap();

  function labelIsSet(button) {
    const node = labelNode.get(button);
    return (
      !!node && button.contains(node) && node.textContent === labelFor(button)
    );
  }

  // Replaces the label text, leaving the button's own markup (icons, spacing) as it is.
  function setLabel(button, text) {
    let node = labelNode.get(button);
    if (!node || !button.contains(node)) {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      node = walker.nextNode();
      while (node && !node.textContent.trim()) node = walker.nextNode();
      if (node) labelNode.set(button, node);
    }
    if (node && button.contains(node)) node.textContent = text;
    else button.textContent = text;
    if (button.hasAttribute("aria-label"))
      button.setAttribute("aria-label", text);
  }

  // Every button on the page, including those inside open shadow roots. Shadow roots found on the way are
  // watched for changes too.
  const observer = new MutationObserver(() => schedule());
  const WATCH = {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["aria-label", "jsname", "data-idom-class"],
  };
  const watched = new WeakSet();
  function watch(root) {
    if (watched.has(root)) return;
    watched.add(root);
    observer.observe(root, WATCH);
  }
  function buttonsIn(root, out) {
    root.querySelectorAll("button, [role=button]").forEach((b) => out.push(b));
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) {
        watch(el.shadowRoot);
        buttonsIn(el.shadowRoot, out);
      }
    });
    return out;
  }

  // Marks every add button and makes sure its label says "Add to poof" (unless it is waiting).
  function syncButtons() {
    if (!onDetail()) return;
    buttonsIn(document, []).forEach((b) => {
      if (!isInstallButton(b)) return;
      b.dataset.poofAdd = "1";
      if (b === busy || labelIsSet(b)) return;
      setLabel(b, labelFor(b));
    });
  }

  // The page changes in bursts: check once, shortly after the burst, not once per change.
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      syncButtons();
    }, 30);
  }

  // Moving between the store's pages does not reload the page: the address changes instead.
  for (const name of ["pushState", "replaceState"]) {
    const original = history[name];
    history[name] = function (...args) {
      const result = original.apply(this, args);
      schedule();
      return result;
    };
  }
  window.addEventListener("popstate", schedule);

  // Window, capture phase: runs before the page's own click handlers. The button is the first button in the
  // click's path, so a button inside a shadow root counts too.
  window.addEventListener(
    "click",
    (e) => {
      if (!onDetail()) return;
      const b = e
        .composedPath()
        .find(
          (n) =>
            n.nodeType === 1 && n.matches && n.matches("button, [role=button]"),
        );
      if (!isInstallButton(b)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (busy) return;
      busy = b;
      b.dataset.poofAdd = "1";
      b.setAttribute("aria-busy", "true");
      setLabel(b, "Adding to poof…");
      window.__poofPost(JSON.stringify({ t: "store_install" }));
    },
    true,
  );

  // The result of the install (Installed NAME, or why it failed).
  window.__poofExtDone = (ok, message) => {
    if (!busy) return;
    const b = busy;
    busy = null;
    b.removeAttribute("aria-busy");
    if (ok) {
      finished.add(b);
      setLabel(b, labelFor(b));
      b.disabled = true;
    } else {
      setLabel(b, TEXT);
      b.title = message;
    }
  };

  // Set up once the document exists: this script runs before the page is parsed.
  const start = () => {
    watch(document.documentElement);
    syncButtons();
  };
  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
