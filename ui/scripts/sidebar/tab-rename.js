/* Rename a tab in place, the way folders are renamed: its title becomes a field. Enter keeps the
   name, Escape drops the change, and an empty name goes back to the page's own title. */
function rowOfTab(id) {
  return (
    [...$("side").querySelectorAll(".row")].find((r) => r.dataset.id === id) ||
    null
  );
}

function renameTabInline(id) {
  const tab = [...S.pinned, ...S.tabs].find((t) => t.id === id);
  const row = rowOfTab(id);
  const label = row && row.querySelector(".ttl");
  if (!tab || !label || renaming) return;
  const shown = label.textContent;
  const input = el("input", "row-rename");
  input.value = shown;
  input.setAttribute("aria-label", "Tab name");
  renaming = input;
  label.replaceWith(input);
  input.focus();
  input.select();
  let cancel = false;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      input.blur();
    } else if (e.key === "Escape") {
      // Stops here so the sidebar's own Escape handling does not also act.
      e.preventDefault();
      e.stopPropagation();
      cancel = true;
      input.blur();
    }
  };
  input.onblur = () => {
    const name = input.value.trim();
    input.replaceWith(label);
    renaming = null;
    if (!cancel && name !== shown.trim()) send({ cmd: "rename_tab", id, name });
    // Redraws held while the field was open are applied now.
    if (pending) {
      const p = pending;
      pending = null;
      window.__setState(p);
    }
  };
}
