/* global console, process */
// STORY-099: run after `next build` for the portal target; a non-zero exit fails the build.
import { join } from "node:path";
import { scanPortalBundle, scanPortalSources } from "../lib/build/check-portal-bundle.ts";

const args = process.argv.slice(2);
const root = args.includes("--root") ? args[args.indexOf("--root") + 1] : process.cwd();
const sources = scanPortalSources(root);
const bundle = args.includes("--sources-only") ? { files: [], problems: [] } : scanPortalBundle(join(root, ".next-portal"));
const problems = [...sources.problems, ...bundle.problems];
if (problems.length) {
  console.error(`check:portal-bundle FAILED — the portal must be read-only and self-contained\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`check:portal-bundle ok (${sources.files.length} portal modules, ${bundle.files.length} bundle files scanned; no non-read client method, no product route/store/mutation helper)`);
