"""Assembles the sidebar page the way src/browser/sidebar_page.rs does, for browser tests.

Reads the STYLES / SCRIPTS include lists from sidebar_page.rs so the order can never drift, and
generates the icon bundle the way tools/icons.rs does (all names referenced by the UI sources).
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
# The project root is two folders up from tests/browser-checks/. Pass another root as the first argument.
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.normpath(os.path.join(HERE, "..", ".."))
ICON_PKG = os.environ.get("MINGCUTE_SVG", os.path.join(ROOT, "node_modules", "@mingcute", "svg"))
OUT = os.path.join(HERE, "sidebar.html")

rs = open(os.path.join(ROOT, "src/browser/sidebar_page.rs")).read()

def list_of(name):
    body = re.search(rf"const {name}: &\[&str\] = &\[(.*?)\];", rs, re.S).group(1)
    return re.findall(r'include_str!\(\s*"([^"]+)"\s*\)', body)

def read_rel(rel):
    return open(os.path.normpath(os.path.join(ROOT, "src/browser", rel))).read()

def load_icons(suffix, folder):
    out = {}
    for f in os.listdir(folder):
        if not f.endswith(".svg"):
            continue
        svg = open(os.path.join(folder, f)).read()
        start = svg.find("<svg")
        open_ = start + svg[start:].find(">") + 1
        close = svg.rfind("</svg>")
        out[f[:-4] + suffix] = svg[open_:close].strip()
    return out

def ui_script_paths():
    paths = []
    for dp, _, fs in os.walk(os.path.join(ROOT, "ui/scripts")):
        for f in fs:
            if f.endswith(".js") and f != "icon-aliases.js":
                paths.append(os.path.join(dp, f))
    return paths + [os.path.join(ROOT, "src/browser/js/devtools-chrome.js")]

def icon_bundle(all_icons):
    names = set()
    for path in ui_script_paths():
        names.update(re.findall(r"[\"'`]([a-z0-9-]+)[\"'`]", open(path).read()))
    embedded = {n: all_icons[n] for n in sorted(names) if n in all_icons}
    js = "const ICONS = " + json.dumps(embedded) + ";\nconst ICONS_PACKED = null;\n"
    return js, len(embedded)

all_icons = load_icons("", f"{ICON_PKG}/core-regular")
all_icons.update(load_icons("-fill", f"{ICON_PKG}/core-filled"))
icons_js, icon_count = icon_bundle(all_icons)

styles = "".join(read_rel(p) for p in list_of("STYLES"))
# The first SCRIPTS entry is the generated icon bundle (concat!(env!("OUT_DIR"), ...)), not a file.
assert 'OUT_DIR' in rs.split('const SCRIPTS')[1][:200], "icon bundle must stay the first script"
scripts = [icons_js] + [read_rel(p) for p in list_of("SCRIPTS")]

page = open(os.path.join(ROOT, "ui/sidebar.html")).read()
stub = "<script>window.__sent=[];window.ipc={postMessage(m){window.__sent.push(JSON.parse(m));}};</script>"
html = (page.replace("/*STYLES*/", "<style>" + styles + "</style>")
            .replace("/*SCRIPTS*/", stub + "".join(f"<script>{s}</script>" for s in scripts)))
with open(OUT, "w") as out:
    out.write(html)
print("wrote", OUT, len(html), "bytes;", icon_count, "icons;", len(scripts), "scripts")
