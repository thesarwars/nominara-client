/* global console, process */
import { scanRepo } from "../lib/build/check-client-pin.ts";

const { problems, hash } = scanRepo();
if (problems.length) {
  console.error(`check:client-pin FAILED\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`check:client-pin ok (@nominara/client pinned, dist ${hash?.slice(0, 12)})`);
