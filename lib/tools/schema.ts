/**
 * Schema Builder vocabulary and checks (FR-TL-04a…e). Deterministic and client-side: composing or
 * checking pasted markup makes no network request, and no value is ever invented.
 */
import type { SchemaBuilderBody } from "@/lib/api/contract";

export const VOCAB_VERSION = "schema-vocab@2026.08";

/** The served contract's own types (saveSchemaBuilderRun): a rule code, an entity type or a severity the API does not accept is a type error here. */
export type EntityType = NonNullable<SchemaBuilderBody["entity_type"]>;
export type RuleCode = SchemaBuilderBody["findings"][number]["rule_code"];
export type SchemaSeverity = SchemaBuilderBody["findings"][number]["severity"];
export type SchemaPosition = NonNullable<SchemaBuilderBody["findings"][number]["position"]>;

/**
 * A finding as the browser holds it. The save sends only `rule_code`, `severity`, `position` and `field`; the consequence and detail are shown here, and the
 * stored run's consequence is written by the API from its rule catalog.
 */
export interface SchemaFinding {
  rule_code: RuleCode;
  severity: SchemaSeverity;
  /** The rendering consequence leads (FR-TL-04c); the rule is secondary text. */
  consequence: string;
  detail: string;
  /** Where a parse finding sits (1-based line and column); null for every other rule. */
  position: SchemaPosition | null;
  /** The property the finding is about (`offers.price`): a path, never a value. */
  field: string | null;
}

/** Customer-language consequences, keyed by rule. Never a property name or a rule code (FR-TL-04c). */
export const CONSEQUENCE: Record<Exclude<RuleCode, "AUX-R-017">, string> = {
  "AUX-R-008": "Engines ignore this block entirely — it does not parse",
  "AUX-R-009": "Engines can't tell what this block describes",
  "AUX-R-010": "Engines have no entity to attach your name, price or rating to",
  "AUX-R-011": "Engines may not connect your site to your profiles elsewhere",
  "AUX-R-012": "Engines can name you but cannot show your price",
  "AUX-R-014": "Engines cannot list your features from your markup",
  "AUX-R-015": "Engines may drop your rating — nothing shows how many reviews stand behind it",
  "AUX-R-016": "Engines may not recognise this type",
  "AUX-R-018": "Engines see two different names for the same thing",
};

export type FieldDef = { key: string; label: string; required: boolean; hint?: string; list?: boolean };

export const ENTITY_TYPES: Record<EntityType, FieldDef[]> = {
  Organization: [
    { key: "name", label: "Name", required: true },
    { key: "url", label: "Website", required: true },
    { key: "logo", label: "Logo URL", required: false },
    { key: "description", label: "Description", required: false },
    { key: "sameAs", label: "Profiles (sameAs)", required: false, list: true, hint: "One URL per line: Wikidata, LinkedIn, G2…" },
  ],
  LocalBusiness: [
    { key: "name", label: "Name", required: true },
    { key: "address", label: "Street address", required: true },
    { key: "telephone", label: "Phone", required: false },
    { key: "openingHours", label: "Opening hours", required: false, hint: "Mo-Fr 09:00-17:00" },
    { key: "priceRange", label: "Price range", required: false },
  ],
  Product: [
    { key: "name", label: "Name", required: true },
    { key: "description", label: "Description", required: false },
    { key: "image", label: "Image URL", required: false },
    { key: "brand", label: "Brand", required: false },
    { key: "offers.price", label: "Price", required: false, hint: "Exactly as your page shows it" },
    { key: "offers.priceCurrency", label: "Currency", required: false, hint: "USD" },
    { key: "aggregateRating.ratingValue", label: "Rating", required: false },
    { key: "aggregateRating.reviewCount", label: "Review count", required: false },
  ],
  SoftwareApplication: [
    { key: "name", label: "Name", required: true },
    { key: "applicationCategory", label: "Category", required: true, hint: "BusinessApplication" },
    { key: "operatingSystem", label: "Platforms", required: false },
    { key: "featureList", label: "Features", required: false, list: true, hint: "One per line — your page's own capability headings" },
    { key: "offers.price", label: "Price", required: false },
    { key: "offers.priceCurrency", label: "Currency", required: false },
    { key: "aggregateRating.ratingValue", label: "Rating", required: false },
    { key: "aggregateRating.reviewCount", label: "Review count", required: false },
  ],
  Service: [
    { key: "name", label: "Name", required: true },
    { key: "provider", label: "Provider", required: true },
    { key: "serviceType", label: "Service type", required: false },
    { key: "areaServed", label: "Area served", required: false },
    { key: "offers.price", label: "Price", required: false },
  ],
  Article: [
    { key: "headline", label: "Headline", required: true },
    { key: "author", label: "Author", required: true },
    { key: "datePublished", label: "Published", required: true, hint: "2026-10-07" },
    { key: "dateModified", label: "Modified", required: false },
    { key: "image", label: "Image URL", required: false },
  ],
  FAQPage: [{ key: "mainEntity", label: "Questions and answers", required: true, list: true, hint: "One per line: Question? | Answer" }],
  HowTo: [
    { key: "name", label: "Name", required: true },
    { key: "step", label: "Steps", required: true, list: true, hint: "One step per line" },
    { key: "totalTime", label: "Total time", required: false, hint: "PT30M" },
  ],
  Event: [
    { key: "name", label: "Name", required: true },
    { key: "startDate", label: "Start", required: true },
    { key: "location", label: "Location", required: true },
    { key: "endDate", label: "End", required: false },
    { key: "offers.price", label: "Ticket price", required: false },
  ],
};

/** Splits a FAQ line on its first pipe only, so an answer that contains "|" stays whole. */
function faqPair(line: string): [string, string] {
  const i = line.indexOf("|");
  return i < 0 ? [line.trim(), ""] : [line.slice(0, i).trim(), line.slice(i + 1).trim()];
}

/** FAQ lines that cannot be written whole: a question with no answer, an answer with no question. They are left out of the markup, never completed. */
export function faqIssues(raw: string): { unanswered: number; unasked: number } {
  const pairs = raw.split("\n").map((x) => x.trim()).filter(Boolean).map(faqPair);
  return { unanswered: pairs.filter(([q, a]) => q && !a).length, unasked: pairs.filter(([q, a]) => !q && a).length };
}

/** Builds JSON-LD from the filled fields only — an empty field is omitted, never guessed. Key order is the order of the field list, whatever order the values were entered in. */
export function build(type: string, values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = { "@context": "https://schema.org", "@type": type };
  for (const f of ENTITY_TYPES[type as EntityType] ?? []) {
    const raw = (values[f.key] ?? "").trim();
    if (!raw) continue;
    let v: unknown = f.list ? raw.split("\n").map((x) => x.trim()).filter(Boolean) : raw;
    if (type === "FAQPage" && f.key === "mainEntity") {
      const pairs = (v as string[]).map(faqPair).filter(([q, a]) => q && a);
      if (pairs.length === 0) continue;
      v = pairs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }));
    }
    if (type === "HowTo" && f.key === "step") v = (v as string[]).map((text) => ({ "@type": "HowToStep", text }));
    const [head, sub] = f.key.split(".");
    if (sub) {
      const obj = (out[head!] as Record<string, unknown>) ?? { "@type": head === "offers" ? "Offer" : "AggregateRating" };
      obj[sub] = v;
      out[head!] = obj;
    } else out[head!] = v;
  }
  return out;
}

/** The findings on a composed output: exactly what Check says about the markup Build wrote, so the two cannot disagree. */
export function buildFindings(type: string, values: Record<string, string>): SchemaFinding[] {
  return check(JSON.stringify(build(type, values)));
}

export function missingRequired(type: string, values: Record<string, string>): string[] {
  return (ENTITY_TYPES[type as EntityType] ?? []).filter((f) => f.required && !(values[f.key] ?? "").trim()).map((f) => f.label);
}

const PRIMARY = ["Organization", "Product", "SoftwareApplication", "Service", "Article", "LocalBusiness"];

/** Offset of the first character a JSON parser cannot accept (the end of the text when it stops early); null when the text is valid. Browser messages differ, this does not. */
function jsonErrorOffset(text: string): number | null {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const lit = (w: string) => {
    if (!text.startsWith(w, i)) return false;
    i += w.length;
    return true;
  };
  const str = (): boolean => {
    if (text[i] !== '"') return false;
    i++;
    while (i < text.length) {
      const c = text[i]!;
      if (c === '"') return i++, true;
      if (c < " ") return false;
      if (c === "\\") {
        const n = text[i + 1];
        if (n === "u") {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) return (i += 2), false;
          i += 6;
          continue;
        }
        if (!n || !'"\\/bfnrt'.includes(n)) return i++, false;
        i += 2;
        continue;
      }
      i++;
    }
    return false;
  };
  const val = (): boolean => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      ws();
      if (text[i] === "}") return i++, true;
      for (;;) {
        ws();
        if (!str()) return false;
        ws();
        if (text[i] !== ":") return false;
        i++;
        if (!val()) return false;
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") return i++, true;
        return false;
      }
    }
    if (c === "[") {
      i++;
      ws();
      if (text[i] === "]") return i++, true;
      for (;;) {
        if (!val()) return false;
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") return i++, true;
        return false;
      }
    }
    if (c === '"') return str();
    if (c === "-" || (c !== undefined && c >= "0" && c <= "9")) {
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
      if (!m) return (i += 1), false;
      i += m[0].length;
      return true;
    }
    return lit("true") || lit("false") || lit("null");
  };
  const ok = val();
  ws();
  return ok && i === text.length ? null : Math.min(i, text.length);
}

function positionOf(text: string, offset: number): SchemaPosition {
  const before = text.slice(0, offset).split("\n");
  return { line: before.length, column: before[before.length - 1]!.length + 1 };
}

const finding = (rule_code: Exclude<RuleCode, "AUX-R-017">, severity: SchemaSeverity, detail: string, field: string | null = null, position: SchemaPosition | null = null): SchemaFinding => ({
  rule_code, severity, consequence: CONSEQUENCE[rule_code], detail, position, field,
});

/** What Build's Copy button writes: the JSON-LD inside the script tag a page carries. Check reads this exact text back. */
export const scriptTag = (json: string) => `<script type="application/ld+json">\n${json}\n</script>`;

const LD_SCRIPT = /<script\b[^>]*\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script\s*>/gi;

/** The JSON texts a paste holds, each with where it starts in the paste: the contents of every ld+json script block, or the whole paste when it has none. */
function jsonTexts(paste: string): { text: string; at: number }[] {
  const found = [...paste.matchAll(LD_SCRIPT)].map((m) => ({ text: m[1]!, at: m.index! + m[0].indexOf(m[1]!, m[0].indexOf(">") + 1) }));
  return found.length > 0 ? found : [{ text: paste, at: 0 }];
}

/** The structured_data rules that run on markup alone (the contradiction check needs page text). Codes and severities are the served rule catalog's. A pasted <script type="application/ld+json"> is read for its contents; positions are in the paste. */
export function check(paste: string): SchemaFinding[] {
  const parsed: unknown[] = [];
  const broken: SchemaFinding[] = [];
  for (const { text, at } of jsonTexts(paste)) {
    try {
      parsed.push(JSON.parse(text));
    } catch (e) {
      const where = positionOf(paste, at + (jsonErrorOffset(text) ?? text.length));
      broken.push(finding("AUX-R-008", "critical", `Not valid JSON at line ${where.line}, column ${where.column}: ${(e as Error).message}`, null, where));
    }
  }
  if (parsed.length === 0) return broken;
  return [...broken, ...rules(parsed.flatMap((p) => (Array.isArray(p) ? p : [p])))];
}

function rules(all: unknown[]): SchemaFinding[] {
  const tops = all.filter((b): b is Record<string, unknown> => !!b && typeof b === "object" && !Array.isArray(b));
  const out: SchemaFinding[] = [];
  const graphOf = (b: Record<string, unknown>) => (Array.isArray(b["@graph"]) ? b["@graph"].filter((n): n is Record<string, unknown> => !!n && typeof n === "object" && !Array.isArray(n)) : null);
  // The audit's reading: a block with an @graph is a wrapper (its @context covers the nodes, and the nodes are the entities); a typed object with no @graph is an entity itself.
  for (const b of tops) {
    const nodes = graphOf(b) ?? [b];
    if (!b["@context"]) out.push(finding("AUX-R-009", "high", "Missing @context or @type.", "@context"));
    else if (nodes.some((n) => !n["@type"])) out.push(finding("AUX-R-009", "high", "Missing @context or @type.", "@type"));
  }
  const blocks = tops.flatMap((b) => {
    const g = graphOf(b);
    return b["@type"] || !g ? [b, ...(g ?? [])] : g;
  });
  const types = blocks.map((b) => String(b["@type"] ?? ""));
  for (const b of blocks) {
    const t = String(b["@type"] ?? "");
    if (t && !Object.keys(ENTITY_TYPES).includes(t) && !["Offer", "AggregateRating", "WebPage", "BreadcrumbList", "Question", "Answer"].includes(t)) out.push(finding("AUX-R-016", "medium", `@type “${t}” is not in ${VOCAB_VERSION}.`, "@type"));
    if (t === "Organization") {
      const missing = ["name", "url", "logo", "sameAs", "description"].filter((k) => !b[k]);
      if (missing.length >= 2) out.push(finding("AUX-R-011", "medium", `Missing ${missing.join(", ")}.`, "sameAs"));
    }
    if (t === "Product" || t === "SoftwareApplication") {
      const offers = b.offers as Record<string, unknown> | undefined;
      if (!offers || !offers.price || !offers.priceCurrency) out.push(finding("AUX-R-012", "high", "offers.price and offers.priceCurrency are missing.", !offers || !offers.price ? "offers.price" : "offers.priceCurrency"));
      if (!b.featureList) out.push(finding("AUX-R-014", "high", "No featureList.", "featureList"));
      const rating = b.aggregateRating as Record<string, unknown> | undefined;
      if (rating && !rating.reviewCount && !rating.ratingCount) out.push(finding("AUX-R-015", "medium", "aggregateRating has no reviewCount.", "aggregateRating.reviewCount"));
    }
  }
  if (!types.some((t) => PRIMARY.includes(t))) out.push(finding("AUX-R-010", "high", `None of ${PRIMARY.join(", ")}.`));
  const seen = new Map<string, string>();
  for (const b of blocks) {
    const t = String(b["@type"] ?? "");
    const name = String(b.name ?? "");
    if (seen.has(t) && seen.get(t) !== name) out.push(finding("AUX-R-018", "medium", `Two ${t} blocks: “${seen.get(t)}” and “${name}”.`, "name"));
    seen.set(t, name);
  }
  return out;
}
