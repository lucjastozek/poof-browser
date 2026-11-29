/* ---------- state ---------- */
let S = null,
  prevIdx = -1,
  ov = null,
  EXTS = [],
  lastKey = "",
  pending = null,
  drag = null,
  renaming = null, // the tab-name field being edited: the list is held until it closes
  noClick = false;
const curSpace = () => S.spaces.find((x) => x.id === S.current);
