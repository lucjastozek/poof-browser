/* DevTools panel: the colours the inspected page defines as CSS variables, offered as swatches in the
   Design tab's colour pickers. The page is read with one script; nothing is written to it. */
"use strict";

const PageColors = (() => {
  const LIMIT = 64;
  const NAME = /^--[a-z\d_-]{1,60}$/i;
  const QUERY = `(()=>{
    const root=document.documentElement;
    if(!root)return [];
    const styles=getComputedStyle(root);
    const probe=document.createElement("span");
    probe.style.cssText="position:fixed;left:-10000px;top:-10000px;visibility:hidden;pointer-events:none";
    root.appendChild(probe);
    const colors=[];
    const seen=new Set();
    let checked=0;
    try {
      for(let i=0;i<Math.min(styles.length,2048)&&colors.length<${LIMIT}&&checked<512;i++){
        const name=styles.item(i);
        if(!name||name.slice(0,2)!=="--")continue;
        checked++;
        if(!/^--[a-z\\d_-]{1,60}$/i.test(name))continue;
        const value=styles.getPropertyValue(name).trim();
        if(!value||value.length>160||!CSS.supports("color",value))continue;
        probe.style.color="var("+name+")";
        const color=getComputedStyle(probe).color;
        if(!color||(value.includes("var(")&&color===styles.color)||seen.has(color))continue;
        seen.add(color);
        colors.push({name,color});
      }
    } finally {
      probe.remove();
    }
    return colors;
  })()`;
  let variables = [];
  let state = "idle";
  let ticket = 0;

  /** The usable colours of the reply (one per colour, without repeats), or an error. */
  function parse(value) {
    if (!Array.isArray(value))
      throw new Error("The inspected page returned an invalid color list.");
    const found = [];
    const seen = new Set();
    for (const entry of value.slice(0, LIMIT)) {
      if (
        !entry ||
        typeof entry.name !== "string" ||
        !NAME.test(entry.name) ||
        typeof entry.color !== "string" ||
        entry.color.length > 128
      )
        continue;
      const color = DesignModel.parseColor(entry.color);
      if (!color || color[3] !== 1) continue;
      const hex = DesignModel.toHex(color);
      if (seen.has(hex)) continue;
      seen.add(hex);
      found.push({ name: entry.name, color: hex });
    }
    return found;
  }

  const same = (a, b) =>
    a.length === b.length &&
    a.every(
      (entry, i) => entry.name === b[i].name && entry.color === b[i].color,
    );

  /** Reads the page's colours; `onChange` runs when they changed, or when reading failed. */
  async function refresh(onChange) {
    const mine = ++ticket;
    try {
      const reply = await cdp.send("Runtime.evaluate", {
        expression: QUERY,
        returnByValue: true,
      });
      if (mine !== ticket) return;
      if (reply.exceptionDetails)
        throw new Error(reply.exceptionDetails.text || "Evaluation failed.");
      const next = parse(reply.result && reply.result.value);
      const changed = state !== "ready" || !same(variables, next);
      variables = next;
      state = "ready";
      if (changed) onChange();
    } catch (error) {
      if (mine !== ticket) return;
      state = "error";
      Console.add({
        level: "warning",
        text: "Could not load website color variables: " + errorText(error),
      });
      onChange();
    }
  }

  /** Forgets the colours and any reading still on its way. */
  function reset() {
    ticket += 1;
    variables = [];
    state = "idle";
  }

  return {
    refresh,
    reset,
    list: () => variables,
    state: () => state,
  };
})();
