/* global console, process */
import { scanRepo } from "../lib/build/check-forwarded-for.ts";

const { sites, problems } = scanRepo();
if (problems.length) {
  console.error(`check:forwarded-for FAILED\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`check:forwarded-for ok (${sites.length} server-side call sites relay X-Forwarded-For)`);
