// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-087 scenario 2 / Tokens AC2: a hardcoded spacing value or font size in a component fails the guard.
 *
 * The repository still carries ~850 pre-existing arbitrary-pixel utilities (text-[13px], px-[...]). Sweeping them onto the token
 * scale is STORY-087b. Until then this is a RATCHET: a file may never gain a literal, and a file that has none today may never
 * get one. When 087b removes them the baseline shrinks with it (run `UPDATE_LITERAL_BASELINE=1 pnpm exec vitest run tests/design-literal-ratchet.test.ts`).
 */
const ROOT = join(__dirname, "..");
const BASELINE_FILE = join(__dirname, "design-literal-baseline.json");

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Tailwind utilities that take an arbitrary length: spacing, sizing, type size. */
const ARBITRARY = /(?<![\w-])(?:-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|max-w|min-h|max-h|top|left|right|bottom|inset|leading|tracking|text|basis|rounded)|(?:min-\[[^\]]+\]:)?)-\[-?\d*\.?\d+(?:px|rem|em)\]/g;
/** Inline style props that bypass the tokens. */
const INLINE = /\b(?:fontSize|padding|paddingTop|paddingBottom|paddingLeft|paddingRight|margin|marginTop|marginBottom|marginLeft|marginRight|gap)\s*:\s*(?:["'`]?-?\d+(?:\.\d+)?(?:px|rem|em)?["'`]?)\s*[,}]/g;

export function literalsIn(source: string): number {
  return (source.match(ARBITRARY) ?? []).length + (source.match(INLINE) ?? []).length;
}

const counts = Object.fromEntries(
  [...files("components"), ...files("app")]
    .map((f) => [f, literalsIn(readFileSync(join(ROOT, f), "utf8"))] as const)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b)),
);

/** The refreshed baseline: each file's count can only fall (a file's entry is dropped when it reaches zero), never rise or appear. */
export function shrink(current: Record<string, number>, committed: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(committed)
      .map(([f, n]) => [f, Math.min(n, current[f] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
}

/** Baseline entries that exceed the count at the merge base: a baseline generated from this branch's own HEAD would let the branch's literals through. */
export function loosened(baselineEntries: Record<string, number>, atBase: Record<string, number>): string[] {
  return Object.entries(baselineEntries)
    .filter(([f, n]) => n > (atBase[f] ?? 0))
    .map(([f, n]) => `${f}: baseline ${n}, merge base ${atBase[f] ?? 0}${f in atBase ? "" : " (file absent or literal-free at the base)"}`);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}
/** The ref the branch is compared with: origin/main, or LITERAL_BASE_REF when a CI checkout names it differently. */
export function baseRef(env: Record<string, string | undefined> = process.env): string {
  return env.LITERAL_BASE_REF?.trim() || "origin/main";
}
/** The merge base with `ref`. An unresolvable ref THROWS, never skips: a silent skip would switch the anti-loosening check off exactly in the shallow CI clone where it matters. */
export function mergeBaseWith(ref: string, run: (...args: string[]) => string): string {
  try {
    return run("merge-base", "HEAD", ref).trim();
  } catch (e) {
    throw new Error(`The literal ratchet cannot resolve a merge base with ${ref} (${e instanceof Error ? e.message.split("\n")[0] : String(e)}). Fetch full history (actions/checkout fetch-depth: 0) or set LITERAL_BASE_REF to a ref that exists; this check is never skipped.`, { cause: e });
  }
}
/** The literal count of every baseline-eligible file at the merge base with origin/main, or null when HEAD is the base (nothing to compare on main itself). */
function countsAtMergeBase(): Record<string, number> | null {
  const base = mergeBaseWith(baseRef(), git);
  if (base === git("rev-parse", "HEAD").trim()) return null;
  const names = git("ls-tree", "-r", "--name-only", base, "components", "app").split("\n").filter((f) => /\.tsx?$/.test(f));
  // one `git cat-file --batch` for every file: a process per file takes long enough to flirt with the test timeout
  const raw = execFileSync("git", ["cat-file", "--batch"], { cwd: ROOT, input: names.map((f) => `${base}:${f}`).join("\n") + "\n", maxBuffer: 256 * 1024 * 1024 });
  const out: Record<string, number> = {};
  let at = 0;
  for (const f of names) {
    const eol = raw.indexOf(10, at);
    const size = Number(raw.subarray(at, eol).toString().split(" ")[2]);
    const n = literalsIn(raw.subarray(eol + 1, eol + 1 + size).toString("utf8"));
    if (n > 0) out[f] = n;
    at = eol + 1 + size + 1;
  }
  return out;
}

const committed: Record<string, number> = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
if (process.env.UPDATE_LITERAL_BASELINE) writeFileSync(BASELINE_FILE, JSON.stringify(shrink(counts, committed), null, 2) + "\n");
const baseline: Record<string, number> = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));

describe("STORY-087 scenario 2: no new hardcoded spacing or font size (ratchet until STORY-087b)", () => {
  it("STORY-087 scenario 2: no file has more literals than the recorded baseline, and no new file has any", () => {
    const worse = Object.entries(counts).filter(([f, n]) => n > (baseline[f] ?? 0)).map(([f, n]) => `${f}: ${n} (baseline ${baseline[f] ?? 0})`);
    expect(worse).toEqual([]);
  });

  it("STORY-087 scenario 2 (control): the detector flags a hardcoded spacing value, a hardcoded font size, and an inline style", () => {
    expect(literalsIn('<div className="px-[13px]" />')).toBe(1);
    expect(literalsIn('<p className="text-[13px] gap-[0.3rem]" />')).toBe(2);
    expect(literalsIn('<div style={{ fontSize: 14 }} />')).toBe(1);
    expect(literalsIn('<div className="min-[900px]:px-[24px]" />')).toBeGreaterThanOrEqual(1);
  });

  it("STORY-087 scenario 2 (control): token-scale utilities and non-spacing arbitraries are not flagged", () => {
    expect(literalsIn('<div className="px-4 text-sm gap-2 w-full grid-cols-[72px_1fr] bg-surface" />')).toBe(0);
  });

  it("STORY-087 scenario 2: the baseline is the 087b worklist, and it only ever shrinks (refreshing it can never raise a count or add a file)", () => {
    expect(shrink({ "a.tsx": 5, "b.tsx": 0, "new.tsx": 9 }, { "a.tsx": 8, "b.tsx": 2, "gone.tsx": 3 })).toEqual({ "a.tsx": 5 });
    expect(shrink({ "a.tsx": 12 }, { "a.tsx": 8 })).toEqual({ "a.tsx": 8 });
  });

  it("STORY-087 scenario 2: the current total never exceeds the baseline total, and reaching zero literals is allowed", () => {
    const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
    expect(total(counts)).toBeLessThanOrEqual(total(baseline));
  });

  it("STORY-087 scenario 2: no baseline entry exceeds the count at the merge base, and no file absent at the base has an entry", () => {
    const atBase = countsAtMergeBase();
    if (atBase === null) return; // HEAD is the base (main itself): the committed baseline is the reference
    expect(loosened(baseline, atBase)).toEqual([]);
  });

  it("STORY-087 scenario 2: an unresolvable base ref fails loudly instead of skipping the loosening check", () => {
    const shallow = () => { throw new Error("fatal: Not a valid object name origin/main"); };
    expect(() => mergeBaseWith("origin/main", shallow)).toThrow(/cannot resolve a merge base with origin\/main.*never skipped/s);
    expect(mergeBaseWith("origin/main", () => "abc123\n")).toBe("abc123");
    expect(baseRef({})).toBe("origin/main");
    expect(baseRef({ LITERAL_BASE_REF: "upstream/main" })).toBe("upstream/main");
  });

  it("STORY-087 scenario 2: the CI checkout of the app has the history the merge base needs", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/gates.yml"), "utf8");
    const app = wf.split("- name: Check out the app")[1]!.split("- name:")[0]!;
    expect(app).toMatch(/fetch-depth:\s*0\b/);
  });

  it("STORY-087 scenario 2 (control): a baseline above the merge-base count, or naming a file the base did not have, is flagged", () => {
    expect(loosened({ "a.tsx": 5, "new.tsx": 1, "ok.tsx": 2 }, { "a.tsx": 4, "ok.tsx": 2 })).toHaveLength(2);
    expect(loosened({ "a.tsx": 3 }, { "a.tsx": 4 })).toEqual([]);
  });
});
