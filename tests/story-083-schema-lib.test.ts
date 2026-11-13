import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { build, buildFindings, check, ENTITY_TYPES, faqIssues, scriptTag, type EntityType } from "@/lib/tools/schema";

// STORY-083 (decisions 78a, 82): Build and Check are pure and run in the browser; the rules are keyed to the served contract's rule codes.
const types = Object.keys(ENTITY_TYPES) as EntityType[];
const filled = (type: EntityType) => Object.fromEntries(ENTITY_TYPES[type].map((f: { key: string; list?: boolean }) => [f.key, f.key === "mainEntity" ? "What is it? | A thing" : f.list ? "one\ntwo" : "v"]));

describe("STORY-083 Schema Builder lib", () => {
  it("STORY-083 scenario 1 (AC1): every documented entity type builds valid, parseable markup with no unknown-type finding", () => {
    expect(types).toEqual(["Organization", "LocalBusiness", "Product", "SoftwareApplication", "Service", "Article", "FAQPage", "HowTo", "Event"]);
    for (const t of types) {
      const out = build(t, filled(t));
      expect(JSON.parse(JSON.stringify(out))["@type"]).toBe(t);
      expect(check(JSON.stringify(out)).filter((f) => ["AUX-R-008", "AUX-R-009", "AUX-R-016"].includes(f.rule_code))).toEqual([]);
    }
  });

  it("STORY-083 scenario 2 (AC2): with every field empty only the context and type remain, and one filled field adds exactly that key", () => {
    for (const t of types) {
      expect(build(t, {})).toEqual({ "@context": "https://schema.org", "@type": t });
      const first = ENTITY_TYPES[t]![0]!;
      const out = build(t, { [first.key]: first.key === "mainEntity" ? "Q? | A" : "x", "~blank": "   " });
      expect(Object.keys(out)).toHaveLength(3);
    }
  });

  it("STORY-083 scenario 2 (AC2): an FAQ line without an answer is left out, not filled with empty text, and an answer containing a pipe is kept whole", () => {
    const out = build("FAQPage", { mainEntity: "Only a question?\nWhy | Because a | b\n | orphan answer" });
    expect(JSON.stringify(out)).not.toContain('"text":""');
    expect(out.mainEntity).toEqual([{ "@type": "Question", name: "Why", acceptedAnswer: { "@type": "Answer", text: "Because a | b" } }]);
    expect(faqIssues("Only a question?\nWhy | Because\n | orphan")).toEqual({ unanswered: 1, unasked: 1 });
    expect(build("FAQPage", { mainEntity: "Only a question?" })).toEqual({ "@context": "https://schema.org", "@type": "FAQPage" });
  });

  it("STORY-083 scenario 3 (AC3): the same input builds byte-identical markup whatever order the values were entered in", () => {
    const a = filled("Product");
    const b = Object.fromEntries(Object.entries(a).reverse());
    expect(JSON.stringify(build("Product", a))).toBe(JSON.stringify(build("Product", b)));
    expect(JSON.stringify(build("Product", a))).toBe(JSON.stringify(build("Product", a)));
  });

  it("STORY-083 scenario 4 (AC4): the findings on a composed output are exactly what Check says about that output", () => {
    for (const t of types) {
      for (const values of [{}, filled(t), { name: "Acme" }]) {
        expect(buildFindings(t, values)).toEqual(check(JSON.stringify(build(t, values))));
      }
    }
    expect(buildFindings("Product", { name: "Acme" }).map((f) => f.rule_code)).toContain("AUX-R-012");
  });

  it("STORY-083 scenario 5 (AC5): findings carry the served contract's rule code, a field path and no position unless the text failed to parse", () => {
    const f = check(JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: "A", offers: { price: "9" } }));
    const price = f.find((x) => x.rule_code === "AUX-R-012")!;
    expect(price.field).toBe("offers.priceCurrency");
    expect(check(JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: "A" })).find((x) => x.rule_code === "AUX-R-012")!.field).toBe("offers.price");
    expect(price.position).toBeNull();
    expect(price.severity).toBe("high");
  });

  it("STORY-083 scenario 7 (AC7): malformed markup is a parse finding that names the line and column, never a throw", () => {
    const f = check('{\n  "@type": "Product",\n  "name": }');
    // The engine reads a paste with no parseable block as a page with no entity, so AUX-R-010 follows the parse finding (the drift corpus, decision 85c).
    expect(f.map((x) => x.rule_code)).toEqual(["AUX-R-008", "AUX-R-010"]);
    expect(f[0]!.rule_code).toBe("AUX-R-008");
    expect(f[0]!.position).toEqual({ line: 3, column: expect.any(Number) });
    expect(f[0]!.position!.column).toBeGreaterThanOrEqual(1);
    expect(f[0]!.detail).toMatch(/line 3/);
    expect(check('{"a": ')[0]!.position).not.toBeNull();
    expect(() => check("")).not.toThrow();
  });

  it("STORY-083 scenario 4 (AC4): what Build's Copy writes, pasted into Check, gets the same findings as the bare JSON and no parse finding", () => {
    for (const t of types) {
      for (const values of [{}, filled(t), { name: "Acme" }]) {
        const json = JSON.stringify(build(t, values), null, 2);
        const pasted = check(scriptTag(json));
        expect(pasted.map((f) => f.rule_code)).not.toContain("AUX-R-008");
        expect(pasted).toEqual(check(json));
      }
    }
  });

  it("STORY-083 scenario 7 (AC7): a script tag from a live page is read for its contents, several blocks are judged together, and a broken block is placed in the paste", () => {
    const org = { "@context": "https://schema.org", "@type": "Organization", name: "Acme", url: "https://a.test", logo: "l", sameAs: ["s"], description: "d" };
    const page = `<html><head>\n<script async src="x.js"></script>\n<script type='application/ld+json' id="a">${JSON.stringify(org)}</script>\n<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Other"}</script>\n</head></html>`;
    const f = check(page);
    expect(f.map((x) => x.rule_code)).toContain("AUX-R-018");
    expect(f.map((x) => x.rule_code)).not.toContain("AUX-R-008");
    const broken = check('<p>hi</p>\n<script type="application/ld+json">\n{\n  "name": }\n</script>');
    expect(broken.map((x) => x.rule_code)).toEqual(["AUX-R-008", "AUX-R-010"]);
    expect(broken[0]!.rule_code).toBe("AUX-R-008");
    expect(broken[0]!.position!.line).toBe(4);
  });

  it("STORY-083 scenario 8 (AC8): every finding leads with a rendering consequence, never the rule code or a property name", () => {
    const bad = JSON.stringify([
      { "@context": "https://schema.org", "@type": "Organization", name: "Acme" },
      { "@type": "Widget" },
      { "@context": "https://schema.org", "@type": "Product", name: "A", aggregateRating: { ratingValue: "4" } },
      { "@context": "https://schema.org", "@type": "Organization", name: "Other" },
    ]);
    const all = [...check(bad), ...check("{"), ...check("[]")];
    expect(new Set(all.map((f) => f.rule_code)).size).toBeGreaterThanOrEqual(7);
    for (const f of all) {
      expect(f.consequence).toMatch(/^Engines? /);
      expect(f.consequence).not.toMatch(/AUX-R|offers\.|aggregateRating|@type|featureList/);
    }
  });

  it("STORY-083 scenarios 6, 9 (AC6, AC9): the lib imports nothing at runtime, so it has no path to the network or a model", () => {
    const src = readFileSync(join(process.cwd(), "lib/tools/schema.ts"), "utf8");
    const imports = [...src.matchAll(/^import\s+(type\s+)?.*$/gm)].filter((m) => !m[1]);
    expect(imports.map((m) => m[0])).toEqual([]);
    expect(src).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/);
  });
});

describe("STORY-083 decision 82: no URL path in the client", () => {
  it("STORY-083 (decision 82): the API wrapper no longer offers a URL check", () => {
    const src = readFileSync(join(process.cwd(), "lib/api/tools.ts"), "utf8");
    expect(src).not.toMatch(/checkSchemaUrl/);
    expect(src).toMatch(/saveSchemaFindings/);
  });
});

describe("STORY-083 decision 85(c): @graph is read the way the audit reads it", () => {
  const codes = (s: string) => check(s).map((f) => f.rule_code);
  const wrap = (graph: unknown[]) => JSON.stringify({ "@context": "https://schema.org", "@graph": graph });

  it("a typed Organization inside @graph is the primary entity and is judged for its own fields", () => {
    const found = check(wrap([{ "@type": "Organization", name: "Acme" }]));
    expect(found.map((f) => f.rule_code)).not.toContain("AUX-R-010");
    expect(found.map((f) => f.rule_code)).toContain("AUX-R-011");
  });

  it("a Product inside @graph is judged for price and features, like a top-level one", () => {
    expect(codes(wrap([{ "@type": "Product", name: "P" }]))).toEqual(expect.arrayContaining(["AUX-R-012", "AUX-R-014"]));
  });

  it("the bare {@context, @graph} wrapper is not itself an entity: no missing-type finding while every node has a type", () => {
    expect(codes(wrap([{ "@type": "Organization", name: "Acme", url: "https://a.com", logo: "l", sameAs: ["x"], description: "d" }]))).toEqual([]);
  });

  it("a @graph node with no @type is a missing-type finding (AUX-R-009)", () => {
    expect(codes(wrap([{ "@type": "Organization", name: "A" }, { name: "typeless" }]))).toContain("AUX-R-009");
  });

  it("a malformed type name inside @graph is flagged (AUX-R-016; the engine holds no class list, so a well-formed unfamiliar name is not), and two differently named Organizations across the graph are flagged (AUX-R-018)", () => {
    expect(codes(wrap([{ "@type": "Organization", name: "A" }, { "@type": "not a type!" }]))).toContain("AUX-R-016");
    expect(codes(wrap([{ "@type": "Organization", name: "A" }, { "@type": "Gizmo" }]))).not.toContain("AUX-R-016");
    expect(codes(wrap([{ "@type": "Organization", name: "A" }, { "@type": "Organization", name: "B" }]))).toContain("AUX-R-018");
  });
});
