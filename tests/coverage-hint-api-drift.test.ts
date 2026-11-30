// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fixture from "./fixtures/api-archetype-surfaces.json";
import { NEEDS, type Need } from "@/lib/prompts/coverage-hint";

/**
 * Decision 112(b): the client's archetype -> needed-inputs map is a hand copy of the API's template grammar
 * (nominara-api src/lib/promptgen/archetypes.ts). @nominara/client exports types only, not the template list, so this pins
 * the map against a fixture of the API's surfaces: a template change there that is not carried here fails loudly.
 */
const SLOT_NEED: Record<string, Need[][]> = {
  category: [["category"]],
  competitor: [["competitors"]],
  persona: [["personas"]],
  vertical: [["verticals"]],
  size_band: [["size"]],
  headcount: [["size"]],
  integration: [["integrations"]],
  compliance_term: [["compliance"]],
  capability: [["capabilities"]],
  use_case: [["capabilities"]],
  brand: [[]],
  // Derived from a vertical, a size band or a persona (the API's slots.ts): any one fills it, and the category is known.
  segment: [["category", "verticals"], ["category", "size"], ["category", "personas"]],
};

const key = (set: string[]) => [...new Set(set)].sort().join("+");
/** Alternative input sets that fill one surface: the cross product of its slots' alternatives. */
function surfaceSets(surface: string): string[][] {
  const slots = [...new Set([...surface.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!))];
  return slots.reduce<string[][]>((acc, slot) => {
    const alts = SLOT_NEED[slot];
    if (!alts) throw new Error(`unknown slot {${slot}}: teach SLOT_NEED how it is filled`);
    return acc.flatMap((a) => alts.map((b) => [...new Set([...a, ...b])]));
  }, [[]]);
}
/** Drop any set that another set already satisfies (a superset is never the cheapest way in). */
function minimal(sets: string[][]): string[] {
  const keys = [...new Set(sets.map(key))];
  const parts = keys.map((k) => (k ? k.split("+") : []));
  return keys.filter((_, i) => !parts.some((o, j) => j !== i && o.length < parts[i]!.length && o.every((x) => parts[i]!.includes(x)))).sort();
}
const derive = (surfaces: string[]) => minimal(surfaces.flatMap(surfaceSets));
const clientSets = (a: string) => minimal(NEEDS[a]!.map((s) => [...s]));

describe("coverage-hint archetype map vs the API template grammar (decision 112b)", () => {
  const archetypes = fixture.archetypes as Record<string, string[]>;

  it("covers exactly the API's archetypes", () => {
    expect(Object.keys(NEEDS).sort()).toEqual(Object.keys(archetypes).sort());
  });

  for (const [a, surfaces] of Object.entries(archetypes)) {
    it(`${a}: the needed inputs match what its API templates require`, () => {
      expect(clientSets(a)).toEqual(derive(surfaces));
    });
  }

  it("control: a changed template is reported", () => {
    expect(derive(["Best {category} for {capability}?"])).not.toEqual(clientSets("support_quality"));
  });

  const api = join(__dirname, "../../api/src/lib/promptgen/archetypes.ts");
  it.skipIf(!existsSync(api))("the fixture still matches the API source (same grammar version and surfaces)", () => {
    const src = readFileSync(api, "utf8");
    expect(src).toContain('GRAMMAR_VERSION = "g1"');
    for (const surfaces of Object.values(archetypes)) for (const s of surfaces) expect(src).toContain(JSON.stringify(s).slice(1, -1));
  });
});
