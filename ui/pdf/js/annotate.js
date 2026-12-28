/*
 * Editing layer: text, highlights, drawings, shapes, images and signatures placed on pages.
 * Items live in page units (the page at 100%, top-left origin) so they survive zooming, and are
 * written into the PDF by annotate-export.js.
 */
"use strict";

const SVGNS = "http://www.w3.org/2000/svg";
const TEXT_BASELINE = 0.95; // first baseline, in font sizes below the top of a text box
const LINE_HEIGHT = 1.2;
const HANDLE = 5; // px of the resize handles
const REDACT_RED = "#e0342b";
const UNDO_LIMIT = 100;
const SWATCHES = [
  "#111111",
  "#e0342b",
  "#f08a24",
  "#f5c518",
  "#2f9e44",
  "#1c7ed6",
  "#7048e8",
  "#ffffff",
];
/* Google Fonts offered in the editor (loaded in index.html) and the standard PDF font each is written with. */
const FONTS = [
  ["Arimo", "sans"],
  ["Inter", "sans"],
  ["Roboto", "sans"],
  ["Open Sans", "sans"],
  ["Lato", "sans"],
  ["Montserrat", "sans"],
  ["Source Sans 3", "sans"],
  ["Noto Sans", "sans"],
  ["Fira Sans", "sans"],
  ["Jost", "sans"],
  ["Carlito", "sans"],
  ["Tinos", "serif"],
  ["Source Serif 4", "serif"],
  ["Gelasio", "serif"],
  ["Caladea", "serif"],
  ["EB Garamond", "serif"],
  ["Libre Baskerville", "serif"],
  ["Crimson Pro", "serif"],
  ["Cousine", "mono"],
  ["Courier Prime", "mono"],
  ["Roboto Mono", "mono"],
  ["Inconsolata", "mono"],
];
const GENERIC = Object.fromEntries(FONTS);
const GENERIC_CSS = {
  sans: "Arial, Helvetica, sans-serif",
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};
/* PDF font name -> closest Google font. Arimo, Tinos and Cousine are metric-compatible with Arial, Times and Courier New. */
const FONT_RULES = [
  [/courier ?new|cousine|liberation ?mono/, "Cousine"],
  [/courier|nimbus ?mon/, "Courier Prime"],
  [/consolas|inconsolata/, "Inconsolata"],
  [
    /menlo|monaco|lucida ?console|sf ?mono|roboto ?mono|dejavu ?sans ?mono/,
    "Roboto Mono",
  ],
  [/arial|helvetica|liberation ?sans|arimo|nimbus ?sans/, "Arimo"],
  [/times|liberation ?serif|tinos|nimbus ?rom/, "Tinos"],
  [/calibri|carlito/, "Carlito"],
  [/cambria|caladea/, "Caladea"],
  [/georgia/, "Gelasio"],
  [/garamond/, "EB Garamond"],
  [/baskerville/, "Libre Baskerville"],
  [/palatino|book ?antiqua|minion|crimson/, "Crimson Pro"],
  [/century|charter|utopia|bookman|source ?serif/, "Source Serif 4"],
  [/futura|jost/, "Jost"],
  [/montserrat|gotham|proxima/, "Montserrat"],
  [/roboto/, "Roboto"],
  [/lato/, "Lato"],
  [/source ?sans/, "Source Sans 3"],
  [/fira|trebuchet|gill/, "Fira Sans"],
  [/inter|sf ?pro|san ?francisco/, "Inter"],
  [/segoe|open ?sans|myriad|frutiger|univers|optima/, "Open Sans"],
  [/verdana|tahoma|noto|dejavu/, "Noto Sans"],
];
const EDITOR_FONT_STYLESHEETS = [
  "https://fonts.googleapis.com/css2?family=Arimo:ital,wght@0,400;0,700;1,400;1,700&family=Tinos:ital,wght@0,400;0,700;1,400;1,700&family=Courier+Prime:ital,wght@0,400;0,700;1,400;1,700&family=Carlito:ital,wght@0,400;0,700;1,400;1,700&family=Caladea:ital,wght@0,400;0,700;1,400;1,700&family=Gelasio:ital,wght@0,400;0,700;1,400;1,700&display=swap",
  "https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,700;1,400;1,700&family=Roboto:ital,wght@0,400;0,700;1,400;1,700&family=Open+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Lato:ital,wght@0,400;0,700;1,400;1,700&family=Montserrat:ital,wght@0,400;0,700;1,400;1,700&family=Source+Sans+3:ital,wght@0,400;0,700;1,400;1,700&family=Noto+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Fira+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Jost:ital,wght@0,400;0,700;1,400;1,700&display=swap",
  "https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,wght@0,400;0,700;1,400;1,700&family=EB+Garamond:ital,wght@0,400;0,700;1,400;1,700&family=Libre+Baskerville:ital,wght@0,400;0,700;1,400;1,700&family=Crimson+Pro:ital,wght@0,400;0,700;1,400;1,700&family=Roboto+Mono:ital,wght@0,400;0,700;1,400;1,700&family=Cousine:ital,wght@0,400;0,700;1,400;1,700&family=Inconsolata:wght@400;700&display=swap",
];
let editorFontsRequested = false;
function loadEditorFonts() {
  if (editorFontsRequested) return;
  editorFontsRequested = true;
  EDITOR_FONT_STYLESHEETS.forEach((href) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.append(link);
  });
}
const cssFont = (i) =>
  `"${i.font || "Arimo"}", ${GENERIC_CSS[GENERIC[i.font] || "sans"]}`;
const fontShorthand = (i, px) =>
  `${i.italic ? "italic " : ""}${i.bold ? 700 : 400} ${px}px ${cssFont(i)}`;
const TEXT_KINDS = ["text", "replace"];
const ADD_TOOLS = [
  ["text", "textbox", "Text", "Add text: click the page and type"],
  ["highlight", "mark-pen", "Highlight", "Highlight an area"],
  ["draw", "pen", "Draw", "Draw freehand"],
];
const SHAPE_TOOLS = [
  ["rect", "square", "Rectangle"],
  ["ellipse", "ellipse", "Ellipse"],
  ["line", "line", "Line"],
  ["arrow", "arrow-right-up", "Arrow"],
];
const HINTS = {
  select: "Click an item you added to move, resize or restyle it.",
  edittext: "Click any text in the page to change its words, font or color.",
  editimage: "Click an image in the page, then replace or remove it.",
  text: "Click the page where the text should go.",
  highlight: "Drag over the area to highlight.",
  draw: "Draw freehand on the page.",
  rect: "Drag to draw a rectangle.",
  ellipse: "Drag to draw an ellipse.",
  line: "Drag to draw a line (Shift snaps the angle).",
  arrow: "Drag to draw an arrow.",
  redact: "Drag over what to remove for good. Nothing changes until you save.",
};

const Ann = {
  active: false,
  tool: "select",
  color: SWATCHES[0],
  redactColor: REDACT_RED,
  width: 3,
  size: 16,
  font: "Arimo",
  bold: false,
  italic: false,
  pickImg: null, // an image of the page chosen with “Edit image”: {page, box}
  items: [],
  imgs: new Map(), // key -> dataURL
  sel: null,
  past: [],
  future: [],
  nextId: 1,
};
let drag = null;
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(SVGNS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
};
const measureCtx = document.createElement("canvas").getContext("2d");

function textLines(item) {
  return String(item.text).split("\n");
}
function textBox(item) {
  measureCtx.font = fontShorthand(item, item.size);
  const w = Math.max(
    ...textLines(item).map((l) => measureCtx.measureText(l || " ").width),
  );
  return {
    x: item.x,
    y: item.y,
    w,
    h: textLines(item).length * item.size * LINE_HEIGHT,
  };
}
function bbox(item) {
  switch (item.type) {
    case "text":
      return textBox(item);
    case "line":
      return {
        x: Math.min(item.x1, item.x2),
        y: Math.min(item.y1, item.y2),
        w: Math.abs(item.x2 - item.x1),
        h: Math.abs(item.y2 - item.y1),
      };
    case "draw": {
      const xs = item.pts.map((p) => p[0]);
      const ys = item.pts.map((p) => p[1]);
      return {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
    }
    default:
      return { x: item.x, y: item.y, w: item.w, h: item.h };
  }
}
function snapshot() {
  Ann.past.push(JSON.stringify(Ann.items));
  if (Ann.past.length > UNDO_LIMIT) Ann.past.shift();
  Ann.future = [];
}
function restore(json) {
  Ann.items = JSON.parse(json);
  if (!Ann.items.some((i) => i.id === Ann.sel)) Ann.sel = null;
  drawAll();
  refreshBar();
}
function undo() {
  if (!Ann.past.length) return;
  Ann.future.push(JSON.stringify(Ann.items));
  restore(Ann.past.pop());
}
function redo() {
  if (!Ann.future.length) return;
  Ann.past.push(JSON.stringify(Ann.items));
  restore(Ann.future.pop());
}
function addItem(item) {
  snapshot();
  item.id = Ann.nextId++;
  Ann.items.push(item);
  return item;
}
function removeSelected() {
  if (Ann.sel == null) return;
  snapshot();
  const item = Ann.items.find((i) => i.id === Ann.sel);
  Ann.items = Ann.items.filter((i) => i.id !== Ann.sel);
  Ann.sel = null;
  if (item) draw(item.page);
  refreshBar();
}
const selected = () => Ann.items.find((i) => i.id === Ann.sel);
