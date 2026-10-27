/* global console, process */
// STORY-004 AC3 — `pnpm dev:stack`: one command from clean clones to a running API AND app
// (owner decision 2026-10-27 item 4). nominara-api must be cloned next to this repo, as
// `@nominara/client` already requires (file:../nominara-api/client).
//
//   1. `pnpm --dir ../nominara-api dev:up`   install, .env with generated secrets, docker compose up, seed
//   2. build @nominara/client                `pnpm client:generate` + `pnpm --dir client build` in nominara-api
//   3. install here                          `pnpm install --frozen-lockfile` when node_modules is absent; when the
//                                            installed client copy differs from the fresh build, `--force` re-copies it
//                                            (a file: dependency is copied at install time, never linked; skipped when
//                                            NOMINARA_API_DIR is not ../nominara-api, the directory pnpm copies from)
//   4. .env.local for api mode               NEXT_PUBLIC_NOMINARA_DATA=api + the API and gateway URLs; other lines kept
//   5. `next dev`                            http://localhost:3000
//
// Ports follow the API stack: API_PORT / GATEWAY_HOST_PORT from the shell, else nominara-api's .env, else 4000 / 3001.
// Flags passed through to dev:up: --no-build, --reset. NOMINARA_API_DIR overrides ../nominara-api.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hashClientFiles, readInstalledClient } from "../lib/build/check-client-pin.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = resolve(root, process.env.NOMINARA_API_DIR ?? "../nominara-api");
const passThrough = process.argv.slice(2).filter((arg) => arg !== "--");
const unknown = passThrough.filter((arg) => arg !== "--no-build" && arg !== "--reset");
if (unknown.length > 0) {
  console.error(`dev:stack: unknown argument(s): ${unknown.join(" ")} (accepted: --no-build, --reset)`);
  process.exit(2);
}

function step(title) {
  console.log(`\n==> ${title}`);
}

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, env: process.env, stdio: "inherit" });
  if (result.error !== undefined) {
    console.error(`dev:stack: could not run ${command}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`dev:stack: \`${command} ${args.join(" ")}\` exited ${String(result.status)}`);
    process.exit(result.status ?? 1);
  }
}

/** KEY=VALUE lines; comments skipped. Enough for reading two ports out of nominara-api's .env. */
function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$/u.exec(line);
    if (match !== null && !line.trim().startsWith("#")) out[match[1]] = match[2].trim();
  }
  return out;
}

function readDist(dir, base = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) readDist(path, base, out);
    else out[relative(base, path)] = readFileSync(path, "utf8");
  }
  return out;
}

if (!existsSync(join(apiDir, "package.json"))) {
  console.error(
    `dev:stack: no nominara-api checkout at ${apiDir}. Clone it next to this repository (git clone <nominara-api> ../nominara-api), ` +
      "or point NOMINARA_API_DIR at one.",
  );
  process.exit(1);
}

step(`nominara-api: pnpm dev:up (${apiDir})`);
run("pnpm", ["dev:up", ...passThrough], apiDir);

step("@nominara/client: generate and build");
run("pnpm", ["client:generate"], apiDir);
run("pnpm", ["--dir", "client", "build"], apiDir);

step("dependencies");
const builtHash = hashClientFiles(readDist(join(apiDir, "client", "dist")));
if (!existsSync(join(root, "node_modules"))) {
  run("pnpm", ["install", "--frozen-lockfile"]);
} else {
  const installed = readInstalledClient(root);
  const installSource = resolve(root, "../nominara-api");
  if (apiDir !== installSource) {
    // The file: dependency always copies from ../nominara-api, so re-installing cannot pick up a build made elsewhere.
    console.log(
      `note: NOMINARA_API_DIR (${apiDir}) is not ../nominara-api, which is where pnpm copies @nominara/client from; ` +
        "leaving node_modules as it is.",
    );
  } else if (installed === null || hashClientFiles(installed.files) !== builtHash) {
    console.log("the installed @nominara/client copy differs from the fresh build: re-copying it (pnpm install --force)");
    run("pnpm", ["install", "--frozen-lockfile", "--force"]);
  } else {
    console.log("node_modules present and @nominara/client current - skipping install");
  }
}
const pinned = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).nominara?.clientDistSha256;
if (pinned !== undefined && pinned !== builtHash) {
  console.log(
    `note: this API's client (dist ${builtHash.slice(0, 12)}) is not the one package.json pins (${String(pinned).slice(0, 12)}). ` +
      "That is expected on an API branch; `pnpm check:client-pin` will say so until the pin is updated in a reviewed change.",
  );
}

step(".env.local (api mode)");
const apiEnvPath = join(apiDir, ".env");
const apiEnv = existsSync(apiEnvPath) ? parseEnv(readFileSync(apiEnvPath, "utf8")) : {};
const portOf = (name, fallback) => process.env[name] ?? apiEnv[name] ?? fallback;
const wanted = {
  NEXT_PUBLIC_NOMINARA_DATA: "api",
  NOMINARA_API_URL: `http://localhost:${portOf("API_PORT", "4000")}`,
  NEXT_PUBLIC_NOMINARA_GATEWAY_URL: `http://localhost:${portOf("GATEWAY_HOST_PORT", "3001")}`,
};
const envLocalPath = join(root, ".env.local");
const existing = existsSync(envLocalPath) ? readFileSync(envLocalPath, "utf8").split(/\r?\n/u) : [];
const seen = new Set();
const lines = existing.map((line) => {
  const match = /^\s*([A-Z][A-Z0-9_]*)\s*=/u.exec(line);
  if (match === null || line.trim().startsWith("#") || !(match[1] in wanted)) return line;
  seen.add(match[1]);
  return `${match[1]}=${wanted[match[1]]}`;
});
for (const [name, value] of Object.entries(wanted)) if (!seen.has(name)) lines.push(`${name}=${value}`);
writeFileSync(envLocalPath, `${lines.join("\n").replace(/\n+$/u, "")}\n`);
console.log(`${existing.length > 0 ? "updated" : "wrote"} ${envLocalPath}: ${Object.entries(wanted).map(([k, v]) => `${k}=${v}`).join(" ")}`);

const appPort = process.env.PORT ?? "3000";
if (appPort !== "3000") {
  console.log(`note: PORT=${appPort}. The API's WebAuthn origin and realtime allow-list default to http://localhost:3000.`);
}
step(`next dev on http://localhost:${appPort} (sign in as owner-starter@ / owner-growth@ / owner-business@nominara.test)`);
run("pnpm", ["dev"]);
