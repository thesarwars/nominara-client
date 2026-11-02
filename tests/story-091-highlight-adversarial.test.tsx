import { cleanup, render } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HighlightedText } from "@/components/prompts/HighlightedText";

/**
 * STORY-091 scenarios 14 and 15: the adversarial fixture suite for the Live Answer text. Engine responses are untrusted
 * third-party text. The only elements this component may emit are the root <div> and <mark class data-entity-id title>;
 * the text a customer reads is the engine's text, byte for byte, whatever the offset map says.
 */
afterEach(cleanup);
type H = Parameters<typeof HighlightedText>[0]["highlights"][number];
const hl = (char_start: number, char_end: number, over: Partial<H> = {}): H => ({ char_start, char_end, class: "brand-neutral", entity_id: null, ...over });

const PAYLOADS = [
  "<script>window.__xss = true</script>",
  '<img src=x onerror="window.__xss=true">',
  '<svg onload="window.__xss=true"><circle/></svg>',
  '<iframe src="javascript:window.__xss=true"></iframe>',
  '<a href="javascript:window.__xss=true">click</a>',
  "[click](javascript:alert(1)) and ![x](http://evil.test/p.png)",
  "</mark><script>1</script><mark>",
  "<style>body{display:none}</style>",
  '" onmouseover="window.__xss=true" x="',
  "&lt;b&gt;&amp;&#60;script&#62;",
  "<!-- comment --><![CDATA[x]]>",
  "‮\u0000<b>bidi and nul</b>",
];

const ALLOWED_ATTRS = new Set(["class", "data-entity-id", "title"]);

function structure(container: HTMLElement) {
  const bad: string[] = [];
  const root = container.firstElementChild;
  if (container.children.length !== 1 || root?.tagName !== "DIV") bad.push("the root is not a single <div>");
  for (const el of Array.from(container.querySelectorAll("*"))) {
    if (el === root) continue;
    if (el.tagName !== "MARK") bad.push(`element <${el.tagName.toLowerCase()}>`);
    for (const a of Array.from(el.attributes)) if (!ALLOWED_ATTRS.has(a.name)) bad.push(`attribute ${a.name}`);
  }
  return bad;
}

describe("STORY-091 s14: no engine markup is ever rendered", () => {
  for (const payload of PAYLOADS) {
    it(`STORY-091 s14: ${JSON.stringify(payload).slice(0, 48)} renders as text only, and the text is verbatim`, () => {
      const text = `Intro ${payload} Acme CRM is good ${payload} end`;
      const at = text.indexOf("Acme CRM");
      const { container } = render(<HighlightedText text={text} highlights={[hl(at, at + 8, { entity_id: "e1" })]} />);
      expect(structure(container)).toEqual([]);
      expect(container.querySelectorAll("mark")).toHaveLength(1);
      expect(container.textContent).toBe(text);
      expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
    });
  }

  it("STORY-091 s14: a hostile entity_id stays inside one data attribute and adds no attribute or element", () => {
    const id = '"><img src=x onerror=alert(1)> x="';
    const { container } = render(<HighlightedText text="Acme CRM wins" highlights={[hl(0, 8, { entity_id: id })]} />);
    expect(structure(container)).toEqual([]);
    expect(container.querySelector("mark")!.getAttribute("data-entity-id")).toBe(id);
  });

  it("STORY-091 s14: a class outside the closed set is not echoed into the DOM; the mark falls back to the neutral treatment", () => {
    const evil = 'brand-positive" onmouseover="alert(1)';
    const { container } = render(<HighlightedText text="Acme CRM wins" highlights={[hl(0, 8, { class: evil as H["class"] })]} />);
    const mark = container.querySelector("mark")!;
    expect(structure(container)).toEqual([]);
    expect(mark.outerHTML).not.toContain("onmouseover");
    expect(mark.getAttribute("title") ?? "").not.toContain("alert");
  });
});

describe("STORY-091 s15: offsets that do not fit the text are rejected safely", () => {
  const text = "Acme CRM is first, HubSpot second.";
  const cases: [string, H[]][] = [
    ["end past the text length", [hl(0, text.length + 1)]],
    ["end far past the text length", [hl(5, 99_999)]],
    ["a negative start (slice would count from the end)", [hl(-5, 8)]],
    ["a negative start and end", [hl(-9, -2)]],
    ["start after end", [hl(10, 4)]],
    ["an empty span", [hl(6, 6)]],
    ["NaN offsets", [hl(Number.NaN, 8), hl(0, Number.NaN)]],
    ["Infinity", [hl(0, Number.POSITIVE_INFINITY)]],
    ["fractional offsets", [hl(0.5, 8.5)]],
  ];
  for (const [name, highlights] of cases) {
    it(`STORY-091 s15: ${name} -> no mark, the text unchanged, nothing thrown`, () => {
      const { container } = render(<HighlightedText text={text} highlights={highlights} />);
      expect(container.querySelectorAll("mark")).toHaveLength(0);
      expect(container.textContent).toBe(text);
    });
  }

  it("STORY-091 s15: one bad span does not suppress the good ones, and overlapping spans keep the first", () => {
    const { container } = render(<HighlightedText text={text} highlights={[hl(-3, 4), hl(0, 8), hl(4, 12), hl(19, 26), hl(0, 9999)]} />);
    expect(Array.from(container.querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["Acme CRM", "HubSpot"]);
    expect(container.textContent).toBe(text);
  });

  it("STORY-091 s15: a thousand spans and an empty answer neither throw nor change the text", () => {
    const long = "x".repeat(2000);
    const many = Array.from({ length: 1000 }, (_, i) => hl(i, i + 1));
    expect(render(<HighlightedText text={long} highlights={many} />).container.textContent).toBe(long);
    cleanup();
    expect(render(<HighlightedText text="" highlights={[hl(0, 1)]} />).container.textContent).toBe("");
  });
});

describe("STORY-091 s14: the structural guarantee is held in source, not by review", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(f)) files.push(p);
    }
  };
  for (const d of ["app", "components", "lib", "portal"]) {
    try {
      walk(join(process.cwd(), d));
    } catch {
      /* the directory may not exist in this build target */
    }
  }

  it("STORY-091 s14: nothing in the application sets raw HTML (dangerouslySetInnerHTML, innerHTML, outerHTML, insertAdjacentHTML, document.write)", () => {
    expect(files.length).toBeGreaterThan(50);
    const hits = files.filter((f) => /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(readFileSync(f, "utf8")));
    expect(hits.map((f) => f.replace(process.cwd(), ""))).toEqual([]);
  });

  it("STORY-091 s14: HighlightedText creates no element but <mark> and the root <div>", () => {
    const src = readFileSync(join(process.cwd(), "components/prompts/HighlightedText.tsx"), "utf8");
    const tags = new Set(Array.from(src.matchAll(/<([a-z][a-z0-9]*)[\s>]/g)).map((m) => m[1]));
    expect([...tags].sort()).toEqual(["div", "mark"]);
    expect(src).not.toMatch(/href|src=|dangerously|createElement|innerHTML/);
  });
});
