/**
 * STORY-116 AC13: the measured-floor caveat cannot be omitted from any figure in the Attribution section.
 *
 * The section's figures all render inside one frame component, `MeasuredFloor`, which renders `ATTRIBUTION_COPY.floor` (the shared
 * constant in lib/copy/metrics.ts). This rule keeps that true, in the file that declares the frame:
 *   frameWithoutCaveat   `MeasuredFloor` must render ATTRIBUTION_COPY.floor (not a literal, not nothing).
 *   figureOutsideFrame   every `<table>` and every component imported from a sibling module must sit inside `<MeasuredFloor>`.
 *
 * The default is REPORT: a new figure component is a sibling import, so it is flagged until it is placed in the frame. There is no
 * allow-list to extend; the one deliberate exception (Search Console's own figures) is a reasoned `eslint-disable-next-line` at its use
 * site, where a reviewer sees it. A figure-bearing file that does not declare the frame is checked through its consumer: the consumer
 * must wrap it.
 */
const FRAME = "MeasuredFloor";

const isCaveat = (n) => n.type === "MemberExpression" && !n.computed && n.object.type === "Identifier" && n.object.name === "ATTRIBUTION_COPY" && n.property.type === "Identifier" && n.property.name === "floor";

function containsCaveat(node) {
  let found = false;
  (function walk(n) {
    if (!n || typeof n.type !== "string" || found) return;
    if (isCaveat(n)) return void (found = true);
    for (const key of Object.keys(n)) {
      if (key === "parent") continue;
      const v = n[key];
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") walk(v);
    }
  })(node);
  return found;
}

export const measuredFloor = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      frameWithoutCaveat: "{{frame}} must render ATTRIBUTION_COPY.floor from lib/copy/metrics.ts: the measured-floor caveat is permanent on every figure (STORY-116 AC13).",
      figureOutsideFrame: "{{name}} renders figures outside <{{frame}}>, so it would show them without the measured-floor caveat (STORY-116 AC13). Place it inside the frame.",
    },
  },
  create(context) {
    const siblings = new Set();
    let declaresFrame = false;
    const pending = [];
    const insideFrame = (node) => {
      for (let n = node.parent; n; n = n.parent) if (n.type === "JSXElement" && n.openingElement.name.type === "JSXIdentifier" && n.openingElement.name.name === FRAME) return true;
      return false;
    };
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type" || !String(node.source.value).startsWith("./")) return;
        for (const s of node.specifiers) if (s.importKind !== "type") siblings.add(s.local.name);
      },
      FunctionDeclaration(node) {
        if (node.id?.name !== FRAME) return;
        declaresFrame = true;
        if (!containsCaveat(node.body)) context.report({ node: node.id, messageId: "frameWithoutCaveat", data: { frame: FRAME } });
      },
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const name = node.name.name;
        if (name === "table" || siblings.has(name)) pending.push({ node, name });
      },
      "Program:exit"() {
        if (!declaresFrame) return;
        for (const { node, name } of pending) if (!insideFrame(node)) context.report({ node, messageId: "figureOutsideFrame", data: { name: `<${name}>`, frame: FRAME } });
      },
    };
  },
};

export default { rules: { "measured-floor": measuredFloor } };
