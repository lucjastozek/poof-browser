/* DevTools panel: the Lens. While the Design tab is open, holding Alt over the page aims at
   elements: hover shows what is under the pointer, the wheel climbs to a parent (Shift+wheel moves
   between siblings), a click pins the element in the Elements tree.

   A small script runs inside the inspected page only while the Design tab is showing. It adds no
   element to the page; Alt can come from the page or the DevTools panel, and mouse listeners run
   only while aiming. It reports through console.debug with a marker the Console tab hides. The
   page can forge those messages, so they only request safe selection or display updates; native
   keyboard events control the inspector overlay. */
"use strict";

const Lens = (() => {
  const MARK = "__poof_lens__";
  const GROUP = "poof-lens";
  let wanted = false;
  let panelHeld = false;
  let ticket = 0;
  let onPeek = () => {};

  /** Runs inside the inspected page. Written as a function so it is checked like other code. */
  function inPage(mark) {
    if (window.__poofLens) return;
    let chain = [];
    let depth = 0;
    let held = false;
    const say = (kind) => console.debug(mark, kind);
    const pick = (el) => {
      chain = [];
      for (let e = el; e && e.nodeType === 1; e = e.parentElement)
        chain.push(e);
      depth = 0;
    };
    const stop = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const move = (event) => {
      if (!held) return;
      const el = document.elementFromPoint(event.clientX, event.clientY);
      if (el && el !== chain[0]) {
        pick(el);
        say("hover");
      }
    };
    const wheel = (event) => {
      if (!held || !chain.length) return;
      stop(event);
      const delta = event.deltaY || event.deltaX;
      if (event.shiftKey) {
        const here = chain[depth];
        const next =
          delta > 0 ? here.nextElementSibling : here.previousElementSibling;
        if (next) {
          chain = [next, ...chain.slice(depth + 1)];
          depth = 0;
        }
      } else {
        depth = Math.max(
          0,
          Math.min(chain.length - 1, depth + (delta < 0 ? 1 : -1)),
        );
      }
      say("hover");
    };
    const click = (event) => {
      if (!held) return;
      stop(event);
      say("pin");
    };
    const listen = (on) => {
      const call = on ? addEventListener : removeEventListener;
      call("mousemove", move, true);
      call("wheel", wheel, { capture: true, passive: false });
      call("click", click, true);
      call("mousedown", click, true);
    };
    const release = () => {
      const wasHeld = held;
      held = false;
      listen(false);
      if (wasHeld) say("end");
      chain = [];
    };
    const start = () => {
      if (held) return;
      held = true;
      listen(true);
      say("start");
    };
    const keydown = (event) => {
      if (event.key === "Alt") start();
    };
    const keyup = (event) => {
      if (event.key === "Alt") release();
    };
    addEventListener("keydown", keydown, true);
    addEventListener("keyup", keyup, true);
    addEventListener("blur", release);

    const background = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const color = getComputedStyle(e).backgroundColor;
        if (color && !/rgba\(.*,\s*0\)$|transparent/.test(color)) return color;
      }
      return "rgb(255, 255, 255)";
    };
    const api = {
      current: () => chain[depth] || null,
      start,
      stop: release,
      info() {
        const el = chain[depth];
        if (!el) return null;
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        const name =
          el.localName +
          (el.id ? "#" + el.id : "") +
          [...el.classList]
            .slice(0, 3)
            .map((c) => "." + c)
            .join("");
        return {
          name,
          w: Math.round(box.width),
          h: Math.round(box.height),
          up: chain.length - 1 - depth,
          padding: style.padding,
          font:
            style.fontFamily.split(",")[0].replace(/["']/g, "") +
            " " +
            style.fontWeight +
            " " +
            style.fontSize +
            "/" +
            style.lineHeight,
          color: style.color,
          bg: background(el),
        };
      },
      destroy() {
        release();
        removeEventListener("keydown", keydown, true);
        removeEventListener("keyup", keyup, true);
        removeEventListener("blur", release);
        delete window.__poofLens;
      },
    };
    Object.defineProperty(window, "__poofLens", {
      value: api,
      configurable: true,
    });
  }

  const evaluate = (expression, byValue) =>
    cdp.send("Runtime.evaluate", {
      expression,
      objectGroup: GROUP,
      returnByValue: !!byValue,
    });

  function setPageAiming(on) {
    if (!wanted) return;
    const action = on ? "start" : "stop";
    return cdp
      .send("Runtime.evaluate", {
        expression: "window.__poofLens&&window.__poofLens." + action + "()",
      })
      .catch((error) =>
        Console.add({
          level: "warning",
          text:
            "Cannot " +
            (on ? "start" : "stop") +
            " Alt aiming: " +
            errorText(error),
        }),
      );
  }

  function onPanelKeyDown(event) {
    if (event.key !== "Alt" || panelHeld) return;
    panelHeld = true;
    setAiming(true);
    setPageAiming(true);
  }

  function onPanelKeyUp(event) {
    if (event.key !== "Alt" || !panelHeld) return;
    panelHeld = false;
    setAiming(false);
  }

  function setAiming(on) {
    const active = Boolean(on) && wanted;
    ElementsTools.setAiming(active);
    if (!active && wanted) setPageAiming(false);
  }

  /** Puts the script in the page (again after a navigation). */
  function install() {
    wanted = true;
    ticket += 1;
    onPeek(null);
    ElementsTools.setAiming(false);
    return cdp
      .send("Runtime.evaluate", {
        expression: "(" + inPage.toString() + ")(" + JSON.stringify(MARK) + ")",
      })
      .then(() => {
        if (panelHeld) setPageAiming(true);
      })
      .catch(() => {});
  }

  /** Takes it out and clears what it drew. */
  function destroy() {
    wanted = false;
    panelHeld = false;
    ticket += 1;
    onPeek(null);
    ElementsTools.setAiming(false);
    Elements.clearHighlight();
    cdp
      .send("Runtime.evaluate", {
        expression: "window.__poofLens&&window.__poofLens.destroy()",
      })
      .catch(() => {});
    cdp
      .send("Runtime.releaseObjectGroup", { objectGroup: GROUP })
      .catch(() => {});
  }

  const isMessage = (event) => {
    const args = (event && event.args) || [];
    return args.length >= 2 && args[0].value === MARK;
  };

  async function hover(mine) {
    const info = await evaluate(
      "window.__poofLens&&window.__poofLens.info()",
      true,
    );
    if (mine === ticket && info.result) onPeek(info.result.value || null);
  }

  async function pin(mine) {
    const current = await evaluate(
      "window.__poofLens&&window.__poofLens.current()",
    );
    const objectId = current.result && current.result.objectId;
    if (mine !== ticket || !objectId) return;
    const reply = await cdp.send("DOM.requestNode", { objectId });
    if (mine === ticket) Elements.reveal(reply.nodeId);
  }

  function onConsole(event) {
    if (!wanted || !isMessage(event)) return;
    const kind = event.args[1].value;
    ticket += 1;
    const mine = ticket;
    if (kind === "end") {
      ElementsTools.setAiming(false);
      Elements.clearHighlight();
      onPeek(null);
    } else if (kind === "hover") {
      hover(mine).catch((error) => {
        if (mine === ticket)
          Console.add({
            level: "warning",
            text: "Cannot inspect the aimed element: " + errorText(error),
          });
      });
    } else if (kind === "pin") {
      pin(mine).catch((error) => {
        if (mine === ticket)
          Console.add({
            level: "warning",
            text: "Cannot pin the aimed element: " + errorText(error),
          });
      });
    }
  }

  function init(peekHandler) {
    onPeek = peekHandler;
    document.addEventListener("keydown", onPanelKeyDown, true);
    document.addEventListener("keyup", onPanelKeyUp, true);
    cdp.on("Runtime.consoleAPICalled", onConsole);
    // A new document has no script in it yet.
    cdp.on("DOM.documentUpdated", () => wanted && install());
  }

  return { init, install, destroy, isMessage, setAiming };
})();
