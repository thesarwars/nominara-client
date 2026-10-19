/**
 * STORY-086 Query AC6 — `check:client-pin`. The generated `@nominara/client` is pinned exactly and a drift fails the build.
 *
 * Until STORY-023 AC6 publishes a real semver the client is `file:`-linked at 0.0.0, so a version number alone cannot
 * detect a changed contract. The pin is therefore `nominara.clientPin` (the version) PLUS `nominara.clientDistSha256`
 * (a hash of the built client's dist/, the artifact this app actually executes). A regenerated client with the same
 * version fails here until the hash is updated in the same change, so a contract change arrives as a reviewed diff.
 * When the client is published, the dependency becomes an exact version and the hash remains a second line of defence.
 *
 * Self-contained on purpose: run by `node` (type stripping) from scripts/check-client-pin.mjs, no path alias.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export type InstalledClient = { version: string; files: Record<string, string> };
type Pkg = { dependencies?: Record<string, string>; nominara?: { clientPin?: string; clientDistSha256?: string } };

/** Length-prefixed, sorted by name, so no two different file sets can concatenate to the same input. */
export function hashClientFiles(files: Record<string, string>): string {
  const h = createHash("sha256");
  for (const name of Object.keys(files).sort()) h.update(`${name.length}:${name}\n${files[name]!.length}:${files[name]}\n`);
  return h.digest("hex");
}

const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function checkClientPin(pkg: Pkg, installed: InstalledClient | null): string[] {
  const problems: string[] = [];
  const dep = pkg.dependencies?.["@nominara/client"];
  const pin = pkg.nominara?.clientPin;
  const recorded = pkg.nominara?.clientDistSha256;
  if (!dep) problems.push("package.json has no @nominara/client dependency");
  else if (!dep.startsWith("file:") && !EXACT.test(dep)) problems.push(`@nominara/client is "${dep}": a published client must be an exact version, never a range or tag`);
  if (!pin) problems.push('package.json "nominara.clientPin" is not set');
  if (!recorded) problems.push('package.json "nominara.clientDistSha256" is not set');
  if (!installed) {
    problems.push("@nominara/client is not installed (build it: pnpm --dir ../nominara-api/client build, then pnpm install)");
    return problems;
  }
  if (pin && installed.version !== pin) problems.push(`installed @nominara/client is ${installed.version} but the pin is ${pin}: update nominara.clientPin (and clientDistSha256) in the change that bumps the client`);
  const actual = hashClientFiles(installed.files);
  if (recorded && actual !== recorded) problems.push(`the installed client's dist hash ${actual} differs from nominara.clientDistSha256 ${recorded}: the contract drifted; review the diff, then update the hash`);
  return problems;
}

function readDist(dir: string, root = dir, out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) readDist(p, root, out);
    else out[relative(root, p)] = readFileSync(p, "utf8");
  }
  return out;
}

/** What `node_modules/@nominara/client` resolves to now: the copy this app executes (not the file: source). */
export function readInstalledClient(root = process.cwd()): InstalledClient | null {
  try {
    const dir = realpathSync(join(root, "node_modules", "@nominara", "client"));
    const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version: string };
    return { version, files: readDist(join(dir, "dist")) };
  } catch {
    return null;
  }
}

export function scanRepo(root = process.cwd()): { problems: string[]; hash: string | null } {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Pkg;
  const installed = readInstalledClient(root);
  return { problems: checkClientPin(pkg, installed), hash: installed ? hashClientFiles(installed.files) : null };
}
