/**
 * Schema Builder vocabulary and checks (FR-TL-04a…e). Deterministic and client-side: composing or
 * checking pasted markup makes no network request, and no value is ever invented.
 */
import type { SchemaFinding } from "@/lib/api/pending";

export const VOCAB_VERSION = "schema-vocab@2026.08";

export type FieldDef = { key: string; label: string; required: boolean; hint?: string; list?: boolean };

export const ENTITY_TYPES: Record<string, FieldDef[]> = {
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

/** Builds JSON-LD from the filled fields only — an empty field is omitted, never guessed. */
export function build(type: string, values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = { "@context": "https://schema.org", "@type": type };
  for (const f of ENTITY_TYPES[type] ?? []) {
    const raw = (values[f.key] ?? "").trim();
    if (!raw) continue;
    let v: unknown = f.list ? raw.split("\n").map((x) => x.trim()).filter(Boolean) : raw;
    if (type === "FAQPage" && f.key === "mainEntity")
      v = (v as string[]).map((line) => {
        const [q, a] = line.split("|").map((x) => x.trim());
        return { "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a ?? "" } };
      });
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

export function missingRequired(type: string, values: Record<string, string>): string[] {
  return (ENTITY_TYPES[type] ?? []).filter((f) => f.required && !(values[f.key] ?? "").trim()).map((f) => f.label);
}

const PRIMARY = ["Organization", "Product", "SoftwareApplication", "Service", "Article", "LocalBusiness"];

/** The structured_data rules that run on markup alone (the contradiction check needs page text). */
export function check(text: string): SchemaFinding[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return [{ rule_code: "AUX-R-008", severity: "critical", consequence: "Engines ignore this block entirely — it does not parse", detail: (e as Error).message }];
  }
  const blocks = (Array.isArray(parsed) ? parsed : [parsed]).filter((b): b is Record<string, unknown> => !!b && typeof b === "object");
  const out: SchemaFinding[] = [];
  const types = blocks.map((b) => String(b["@type"] ?? ""));
  for (const b of blocks) {
    const t = String(b["@type"] ?? "");
    if (!b["@context"] || !b["@type"]) out.push({ rule_code: "AUX-R-009", severity: "high", consequence: "Engines can't tell what this block describes", detail: "Missing @context or @type." });
    if (t && !Object.keys(ENTITY_TYPES).includes(t) && !["Offer", "AggregateRating", "WebPage", "BreadcrumbList", "Question", "Answer"].includes(t)) out.push({ rule_code: "AUX-R-016", severity: "medium", consequence: "Engines may not recognise this type", detail: `@type “${t}” is not in ${VOCAB_VERSION}.` });
    if (t === "Organization") {
      const missing = ["name", "url", "logo", "sameAs", "description"].filter((k) => !b[k]);
      if (missing.length >= 2) out.push({ rule_code: "AUX-R-011", severity: "medium", consequence: "Engines may not connect your site to your profiles elsewhere", detail: `Missing ${missing.join(", ")}.` });
    }
    if (t === "Product" || t === "SoftwareApplication") {
      const offers = b.offers as Record<string, unknown> | undefined;
      if (!offers || !offers.price || !offers.priceCurrency) out.push({ rule_code: "AUX-R-012", severity: "high", consequence: "Engines can name you but cannot show your price", detail: "offers.price and offers.priceCurrency are missing." });
      if (!b.featureList) out.push({ rule_code: "AUX-R-014", severity: "high", consequence: "Engines cannot list your features from your markup", detail: "No featureList." });
      const rating = b.aggregateRating as Record<string, unknown> | undefined;
      if (rating && !rating.reviewCount && !rating.ratingCount) out.push({ rule_code: "AUX-R-015", severity: "medium", consequence: "Engines may drop your rating — nothing shows how many reviews stand behind it", detail: "aggregateRating has no reviewCount." });
    }
  }
  if (!types.some((t) => PRIMARY.includes(t))) out.push({ rule_code: "AUX-R-010", severity: "high", consequence: "Engines have no entity to attach your name, price or rating to", detail: `None of ${PRIMARY.join(", ")}.` });
  const seen = new Map<string, string>();
  for (const b of blocks) {
    const t = String(b["@type"] ?? "");
    const name = String(b.name ?? "");
    if (seen.has(t) && seen.get(t) !== name) out.push({ rule_code: "AUX-R-018", severity: "medium", consequence: "Engines see two different names for the same thing", detail: `Two ${t} blocks: “${seen.get(t)}” and “${name}”.` });
    seen.set(t, name);
  }
  return out;
}
