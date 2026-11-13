/**
 * STORY-099 — `build:portal` asserts, at BUILD time, that the portal ships nothing that can write (FR-POR-03, FR-AGY-01p).
 * A test can be skipped, quarantined or made green by mocking; a build that fails when a write method enters the portal
 * stops the change where it was made, and the message names exactly what was done.
 *
 * Three independent checks, because no single one is load-bearing:
 *   1. SOURCES   — everything reachable (by import) from a `*.portal.ts(x)` entry: no non-GET client call, no `pending()` write,
 *                  and no product module (store, realtime client, product route, a lib/api module outside the read allow-list).
 *   2. BUNDLE    — the compiled `.next-portal` output: no non-GET client call site in any chunk.
 *   3. ROUTES    — the build's route manifest: only the portal's own routes exist.
 *
 * Self-contained on purpose (run by `node` type stripping from scripts/check-portal-bundle.mjs): imports nothing from the app.
 * A scan that finds nothing is a failure — a detector that stopped matching reports success forever.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";

export type CheckResult = { files: string[]; problems: string[] };

/**
 * A non-read call on the generated client: `.POST("/v1/…")`. Anchored on the path literal so the openapi-fetch library's own
 * method table (`{GET(){},POST(){}}`, which every build contains) is not a call site. The optional `)` covers the minified
 * `(0,a.POST)("/v1/…")` shape.
 */
const MUTATING_CALL = /\.(POST|PUT|PATCH|DELETE)\)?\s*\(\s*["'`](\/v1\/[^"'`]*)["'`]/g;
/** A write sent through the transport's escape hatch for endpoints not yet in the client. */
const PENDING_WRITE = /\bpending\s*(?:<[^>(]*>)?\s*\(\s*["'`](POST|PUT|PATCH|DELETE)["'`]\s*,\s*["'`]([^"'`]*)["'`]/g;

export function mutatingCalls(text: string): { method: string; path: string; via: "client" | "pending" }[] {
  const out: { method: string; path: string; via: "client" | "pending" }[] = [];
  for (const m of text.matchAll(MUTATING_CALL)) out.push({ method: m[1]!, path: m[2]!, via: "client" });
  for (const m of text.matchAll(PENDING_WRITE)) out.push({ method: m[1]!, path: m[2]!, via: "pending" });
  return out;
}

/** lib/api modules a portal may reach: reads and the shared plumbing under them. Anything else there is a product mutation helper. */
const PORTAL_API_ALLOW = new Set(["portal", "errors", "contract", "transport", "availability", "forwarded-for", "demo-served", "safe-url", "portal-relay"]);
/** Module prefixes that are product state or product transport. */
const FORBIDDEN_PREFIXES: [string, string][] = [
  ["lib/stores/", "a product store"],
  ["lib/realtime/", "the realtime client"],
  ["lib/query/", "the product query keys"],
  ["components/shell/", "the product shell"],
  ["app/(dashboard)/", "a product route"],
  ["app/(onboarding)/", "a product route"],
  ["app/settings/", "a product route"],
  ["app/sign-in/", "a product route"],
  ["app/sign-up/", "a product route"],
  ["app/demo-visual/", "a product route"],
];

const SKIP_DIRS = new Set(["node_modules", ".next", ".next-portal", ".git", "tests", "e2e", "test-results", "playwright-report", "docs"]);
const EXTS = [".ts", ".tsx", ".js", ".mjs", ".css"];

function walk(root: string, dir = root, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(root, full, out);
    else out.push(relative(root, full));
  }
  return out;
}

function resolveImport(root: string, from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(root, dirname(from), spec);
  else return null; // a package
  for (const cand of [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => join(base, "index" + e))]) {
    if (existsSync(cand) && statSync(cand).isFile()) return relative(root, cand);
  }
  return null;
}

function importsOf(text: string, file: string): string[] {
  if (!/\.(ts|tsx)$/.test(file)) return [];
  const info = ts.preProcessFile(text, true, true);
  return info.importedFiles.map((f) => f.fileName);
}

export function scanPortalSources(root: string): CheckResult {
  const entries = walk(root).filter((f) => /\.portal\.tsx?$/.test(f));
  const problems: string[] = [];
  if (!entries.length) return { files: [], problems: ["no portal entry found (no *.portal.ts(x) file): nothing to scan, so nothing is proven"] };
  const parent = new Map<string, string | null>(entries.map((e) => [e, null]));
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift()!;
    // lib/demo is the in-memory stand-in for the API, reached only through the transport (and dead code against a real API). It is
    // scanned itself but not walked into: its helpers are not portal-reachable modules, and it calls no client.
    if (file.startsWith("lib/demo/")) continue;
    for (const spec of importsOf(readFileSync(join(root, file), "utf8"), file)) {
      const target = resolveImport(root, file, spec);
      if (target && !parent.has(target)) {
        parent.set(target, file);
        queue.push(target);
      }
    }
  }
  const chain = (f: string) => {
    const path: string[] = [];
    for (let c: string | null | undefined = f; c; c = parent.get(c)) path.unshift(c);
    return path.join(" -> ");
  };
  for (const file of parent.keys()) {
    const forbidden = FORBIDDEN_PREFIXES.find(([prefix]) => file.startsWith(prefix));
    if (forbidden) problems.push(`${file}: ${forbidden[1]} is reachable from the portal (${chain(file)}). The portal shares only the design system with the product.`);
    else if (file.startsWith("app/") && !/\.portal\.tsx?$/.test(file) && !file.endsWith(".css") && !file.startsWith("app/api/auth/portal-"))
      problems.push(`${file}: a product module under app/ is reachable from the portal (${chain(file)}).`);
    const api = /^lib\/api\/([^/]+)\.ts$/.exec(file);
    if (api && !PORTAL_API_ALLOW.has(api[1]!)) problems.push(`${file}: a product API module (a possible mutation helper) is reachable from the portal (${chain(file)}). Allowed: ${[...PORTAL_API_ALLOW].join(", ")}.`);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    for (const c of mutatingCalls(readFileSync(join(root, file), "utf8"))) {
      problems.push(`${file}: a non-read client call is reachable from the portal — ${c.via === "pending" ? `pending("${c.method}", "${c.path}")` : `.${c.method}("${c.path}")`} (${chain(file)}). The portal is read-only: remove the write, or move it out of the portal's import graph.`);
    }
  }
  return { files: [...parent.keys()], problems };
}

/** Route keys the portal build may contain (Next app-paths manifest). Anything else is a product route that has leaked in. `/robots.txt` is the static GET that tells crawlers to stay out (STORY-098). */
const PORTAL_ROUTES = [/^\/(\(portal\)\/)?r\/\[token\]\/page$/, /^\/api\/auth\/portal-session\/route$/, /^\/api\/auth\/portal-telemetry\/route$/, /^\/robots\.txt\/route$/, /^\/_not-found\/page$/, /^\/_global-error\/page$/];

export function scanPortalBundle(dir: string): CheckResult {
  const problems: string[] = [];
  const files = existsSync(dir) ? walk(dir).filter((f) => /\.(js|mjs|json)$/.test(f)) : [];
  if (!files.length) return { files, problems: [`no portal bundle found in ${dir}: nothing to scan. Run the portal build first.`] };
  for (const f of files) {
    if (f.endsWith(".json")) continue;
    for (const c of mutatingCalls(readFileSync(join(dir, f), "utf8"))) problems.push(`${f}: the portal bundle contains a non-read client call — .${c.method}("${c.path}"). The portal ships GET methods only.`);
  }
  const manifest = join(dir, "server/app-paths-manifest.json");
  if (!existsSync(manifest)) problems.push(`${relative(process.cwd(), manifest)}: no route manifest, so the routes in this build are unknown`);
  else
    for (const key of Object.keys(JSON.parse(readFileSync(manifest, "utf8")) as Record<string, string>)) {
      if (!PORTAL_ROUTES.some((r) => r.test(key))) problems.push(`${key}: a route that is not the portal's exists in the portal build.`);
    }
  return { files, problems };
}
