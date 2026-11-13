/**
 * STORY-148 — `check:forwarded-for`. Every server-side call site that reaches nominara-api must relay the caller's
 * X-Forwarded-For chain (lib/api/forwarded-for.ts), or the API sees this app's address for every caller.
 *
 * An AST walk, not a text grep: a comment naming the helper must not satisfy it, and a relay that appears only
 * AFTER the call does not count. Browser code ("use client") and same-origin relative fetches are not call sites.
 * An empty scan is a failure (a detector that stopped matching reports success forever), and the site count is
 * pinned so a new caller is a deliberate, reviewed change.
 *
 * Self-contained on purpose: run by `node` (type stripping) from scripts/check-forwarded-for.mjs, so it imports
 * nothing from the app and no path alias.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/** Calls that put a request on the wire to the API (or hand one to the transport). */
const SENDERS = new Set(["upstream", "upstreamWithRefresh", "refreshSession", "createNominaraClient", "fetch"]);
/** An identifier from this list in the enclosing function, before the call ends, is the relay. */
const RELAYS = new Set(["forwardedHeaders", "arrivedForwardedFor", "relayForwardedFor"]);

/**
 * Pinned: 9 server-side call sites at STORY-148's port, +2 in app/api/auth/[...path]/route.ts (STORY-125: the refresh
 * and the one retry of a switch/logout whose access cookie expired; both relay), +1 in app/api/exports/[id]/download/route.ts (STORY-180: the report download; it relays), +1 in app/v1/integrations/gsc/oauth/callback/route.ts (STORY-115: the Search Console consent callback; forwardedHeaders carries the chain), +1 in app/v1/themes/[id]/assets/[slot]/route.ts (STORY-097: the app-origin door to a stored theme image; forwardedHeaders carries the chain), +1 in app/api/retention-export/[id]/download/route.ts (STORY-185: the retention export download; it relays). Change this only by adding a caller that relays.
 */
export const EXPECTED_SITES = 15;

export type Site = { path: string; line: number; callee: string };
export type ScanResult = { sites: Site[]; problems: string[] };

const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
  ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);

function enclosing(n: ts.Node): ts.Node {
  for (let p = n.parent; p; p = p.parent) if (isFn(p)) return p;
  return n.getSourceFile();
}

function hasRelayBefore(scope: ts.Node, end: number): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isIdentifier(n) && RELAYS.has(n.text) && n.getStart() < end) found = true;
    ts.forEachChild(n, visit);
  };
  visit(scope);
  return found;
}

function isRelativeFetch(call: ts.CallExpression): boolean {
  const a = call.arguments[0];
  if (!a) return false;
  if (ts.isStringLiteralLike(a)) return a.text.startsWith("/");
  if (ts.isTemplateExpression(a)) return a.head.text.startsWith("/");
  return false;
}

function isParamPassThrough(call: ts.CallExpression): boolean {
  const a = call.arguments[0];
  if (!a || !ts.isIdentifier(a)) return false;
  const fn = enclosing(call);
  return isFn(fn) && fn.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === a.text);
}

export function scanForwardedFor(files: { path: string; text: string }[]): ScanResult {
  const sites: Site[] = [];
  const problems: string[] = [];
  for (const f of files) {
    const sf = ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, true, f.path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const first = sf.statements[0];
    if (first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client") continue;
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && SENDERS.has(n.expression.text)) {
        const callee = n.expression.text;
        const exempt = (callee === "fetch" && isRelativeFetch(n)) || (callee !== "createNominaraClient" && callee !== "refreshSession" && isParamPassThrough(n));
        if (!exempt) {
          const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
          sites.push({ path: f.path, line, callee });
          if (!hasRelayBefore(enclosing(n), n.getEnd())) problems.push(`${f.path}:${line} ${callee}() reaches the API without relaying X-Forwarded-For (lib/api/forwarded-for.ts)`);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  if (sites.length === 0) problems.push("scanned zero server-side call sites: the detector is vacuous, not the repo clean");
  return { sites, problems };
}

const ROOTS = ["app", "lib", "components", "proxy.ts", "proxy.portal.ts"];
const SKIP = [/(^|\/)lib\/demo\//, /(^|\/)lib\/build\//, /\.test\.tsx?$/, /\.d\.ts$/];

function walk(abs: string, out: string[]) {
  const st = statSync(abs, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isDirectory()) for (const e of readdirSync(abs)) walk(join(abs, e), out);
  else if (/\.tsx?$/.test(abs)) out.push(abs);
}

export function scanRepo(root = process.cwd()): ScanResult {
  const abs: string[] = [];
  for (const r of ROOTS) walk(join(root, r), abs);
  const files = abs.map((a) => ({ path: relative(root, a), text: readFileSync(a, "utf8") })).filter((f) => !SKIP.some((s) => s.test(f.path)));
  const result = scanForwardedFor(files);
  if (result.sites.length !== EXPECTED_SITES) result.problems.push(`found ${result.sites.length} call sites, pinned ${EXPECTED_SITES}: a caller was added or removed; confirm it relays, then update EXPECTED_SITES`);
  return result;
}
