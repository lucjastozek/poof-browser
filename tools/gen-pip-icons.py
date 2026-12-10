#!/usr/bin/env python3
"""Writes src/pip/card-icons.js: the MingCute icons the picture-in-picture card draws, as their markup.

Inputs (npm, @mingcute/svg): core-regular (outline, the browser's default) and core-filled.
Run from the repository root after `npm install @mingcute/svg` in a folder set in MINGCUTE below.
"""
import json, pathlib, re, sys

MINGCUTE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/home/claude/data/node_modules/@mingcute/svg")
# the card's name -> the MingCute icon (filled sets are checked first)
ICONS = {
    "play": "play",
    "pause": "pause",
    "back10": "rewind-backward-10",
    "fwd10": "rewind-forward-10",
    "volume": "volume",
    "mute": "volume-mute",
    "close": "close",
    "back": "external-link",
    "grip": "image-upscale",
}

def elements(name):
    """The icon as [tag, attributes] pairs. Built with element calls on the page, never parsed from a
    string: sites that enforce Trusted Types refuse string markup."""
    out = []
    for m in re.finditer(r"<([a-zA-Z]+)([^>]*?)/?>", markup(name)):
        tag, attrs = m.group(1), m.group(2)
        pairs = {k: v for k, v in re.findall(r'([\w:-]+)="([^"]*)"', attrs)}
        out.append([tag, pairs])
    return out

def markup(name):
    for folder in ("core-regular", "core-filled"):  # the browser draws outline icons by default
        path = MINGCUTE / folder / f"{name}.svg"
        if path.exists():
            svg = path.read_text(encoding="utf-8")
            start = svg.find("<svg")
            open_end = start + svg[start:].find(">") + 1
            return svg[open_end:svg.rfind("</svg>")].strip()
    raise SystemExit(f"MingCute has no icon named {name}")

# Assigned to window, not declared: the card script runs as a page script, and a top-level const
# would already exist the second time the card starts in the same page.
lines = [
    "/* MingCute icons (Apache-2.0, https://www.mingcute.com) for the picture-in-picture card, as",
    "   [element, attributes] lists (see tools/gen-pip-icons.py). */",
    "window.__poofCardIcons = {",
]
for card, icon in ICONS.items():
    lines.append(f"  {json.dumps(card)}: {json.dumps(elements(icon), ensure_ascii=False)},")
lines.append("};")
pathlib.Path("src/pip/card-icons.js").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("wrote", len(ICONS), "icons")
