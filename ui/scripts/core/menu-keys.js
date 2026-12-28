/* Row to focus for a menu key (-1 when the key does not move focus). Shared with the native tools menu. */
function menuKeyTarget(key, count, at) {
  if (count === 0) return -1;
  const last = count - 1;
  if (key === "ArrowDown") return at < last ? at + 1 : 0;
  if (key === "ArrowUp") return at > 0 ? at - 1 : last;
  if (key === "Home") return 0;
  if (key === "End") return last;
  return -1;
}
