/* Fills the overlay stage with the named view. */
function buildView(name) {
  const v = $("stage");
  if (name === "palette") buildPalette(v);
  else if (name === "blank") buildBlank(v);
  else if (name === "floatmenu") buildFloatMenuView(v);
  else if (name === "ext") buildExt(v);
  else if (name === "settings") buildSettings(v);
  else if (name.startsWith("space")) buildSpace(v, name.split(":")[1]);
  else if (name === "welcome") buildWelcome(v);
  else if (name.startsWith("livefolder"))
    buildLiveFolder(v, name.split(":")[1]);
}
