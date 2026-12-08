/* The keys that move between the rows of a menu. `key` is the key pressed, `count` the rows that can take focus,
   and `at` the index of the row that has focus (-1 for none). Returns the row to focus, or -1 when the key does
   not move the focus. Shared by the sidebar's float menu and the native page tools menu. */
function menuKeyTarget(key, count, at) {
  if (count === 0) return -1;
  const last = count - 1;
  if (key === "ArrowDown") return at < last ? at + 1 : 0;
  if (key === "ArrowUp") return at > 0 ? at - 1 : last;
  if (key === "Home") return 0;
  if (key === "End") return last;
  return -1;
}
