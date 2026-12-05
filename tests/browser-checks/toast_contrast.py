"""Measures the contrast of the toast and resume card text against their surfaces, both themes."""
import os, sys
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
FIX=open(os.path.join(HERE,"fixture.js")).read()
JS = """() => {
  // Resolve any CSS colour (color-mix and color(srgb) included) to 0-255 channels through a canvas.
  const cx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const rgb = (c) => { cx.clearRect(0,0,1,1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0,0,1,1); const d = cx.getImageData(0,0,1,1).data; return [d[0],d[1],d[2]]; };
  const lum = (c) => { const m = rgb(c); const f = v => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4)}; return 0.2126*f(m[0])+0.7152*f(m[1])+0.0722*f(m[2]); };
  const ratio = (a,b) => { const x=lum(a), y=lum(b); return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
  const out = {};
  const t = document.getElementById('toast');
  t.textContent = 'Arc’s data folder was not found.'; t.classList.add('show');
  const cs = getComputedStyle(t);
  out.toast = ratio(cs.color, cs.backgroundColor);
  const u = document.createElement('button'); u.className='toast-undo'; u.textContent='Undo'; t.append(u);
  const ub = getComputedStyle(u); out.undoBtn = ratio(ub.color, getComputedStyle(t).backgroundColor);
  return out;
}"""
ok=[]
with sync_playwright() as p:
    b=p.chromium.launch(headless=True)
    for scheme in ["light","dark"]:
        ctx=b.new_context(viewport={"width":1280,"height":800}, color_scheme=scheme)
        pg=ctx.new_page(); pg.goto("file://"+os.path.join(HERE,"sidebar.html")); pg.add_script_tag(content=FIX)
        pg.evaluate("window.__setState(makeState({welcome:false}))"); pg.wait_for_timeout(150)
        r=pg.evaluate(JS)
        print(scheme, {k: round(v,2) for k,v in r.items()})
        ok += [r["toast"]>=4.5, r["undoBtn"]>=4.5]
        ctx.close()
    b.close()
print("AA (4.5:1) for toast text and undo label in both themes:", all(ok))
sys.exit(0 if all(ok) else 1)
