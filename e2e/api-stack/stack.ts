import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type BrowserContext, type Page } from "@playwright/test";

/**
 * Helpers for the specs that run against a nominara-api stack this run started (STORY-004 `pnpm dev:up`).
 * Nothing here is a backdoor: the sign-in code is read from the api container's log (`OTP_DEV_LOG_CODES`, which `dev:up` sets),
 * and the plan is changed by the operator CLI `pnpm plan:set`, the same path the synthetic seed uses.
 *
 * Environment (docs/runbooks/local-and-demo.md §3a):
 *   E2E_API_DIR   the nominara-api checkout that owns the stack (its docker-compose.yml, .env and scripts/)
 *   E2E_API_URL   the stack's API origin, e.g. http://localhost:4310
 * plus the same shell overrides `dev:up` ran with (COMPOSE_PROJECT_NAME, POSTGRES_PORT, PGBOUNCER_PORT, VALKEY_PORT, VALKEY_QUEUE_PORT).
 */
function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is not set. These specs need a running nominara-api stack: see docs/runbooks/local-and-demo.md section 3a.`);
  }
  return value.trim();
}

export const API_DIR = (): string => required("E2E_API_DIR");
export const API = (): string => required("E2E_API_URL").replace(/\/$/u, "");

/** Every sign-in code the api container has printed, oldest first. */
function otpCodes(): string[] {
  const out = execFileSync("docker", ["compose", "logs", "--no-color", "--no-log-prefix", "api"], { cwd: API_DIR(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return [...out.matchAll(/code is (\d+)/gu)].map((m) => m[1]!);
}

/** Sign in through the real email-OTP form; the code is the next one the api container logs. */
export async function signInWithOtp(page: Page, email: string): Promise<void> {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", email);
  const seen = otpCodes().length;
  await page.click("text=Email me a sign-in code");
  const codeField = page.locator("#otp-code");
  const throttled = page.getByText(/too many attempts/iu);
  await codeField.or(throttled).first().waitFor({ timeout: 30_000 });
  if (await throttled.isVisible()) {
    throw new Error("the API's sign-in rate limit refused the code request (a few per window per email). Flush the stack's caches: pnpm dev:up --reset in the API checkout, then rerun.");
  }
  await expect.poll(() => otpCodes().length, { message: "the api container logs a sign-in code", timeout: 20_000 }).toBeGreaterThan(seen);
  await page.fill("#otp-code", otpCodes().at(-1)!);
  await page.click("button:has-text('Continue')");
  await expect(page).not.toHaveURL(/onboarding\/auth/u, { timeout: 30_000 });
}

export interface WorkspaceRow {
  readonly workspace_id: string;
  readonly name: string;
  readonly plan_key: string;
}

/** The `ent_v` claim of the session's access token (null when the token carries none). */
export async function accessTokenEntV(context: BrowserContext): Promise<number | null> {
  const cookie = (await context.cookies()).find((c) => c.name === "__Host-nominara-access");
  expect(cookie, "the browser holds an access cookie").toBeDefined();
  const payload = JSON.parse(Buffer.from(cookie!.value.split(".")[1]!, "base64url").toString("utf8")) as { ent_v?: number | null };
  return payload.ent_v ?? null;
}

interface DevEnv {
  parseEnvText(text: string): Record<string, string>;
  hostSideEnv(input: { dotenv: Record<string, string>; shell: NodeJS.ProcessEnv; composeText: string }): { env: Record<string, string> };
  composeHostUrls(env: Record<string, string>): { databaseUrl: string; databaseUrlPooled: string; valkeyCacheUrl: string; queueRedisUrl: string };
}

/** The environment `dev:up` gave its host-side steps (the seed ran `plan:set` under it), rebuilt from the stack's own `.env` and compose file. */
async function hostSideEnvOfStack(): Promise<NodeJS.ProcessEnv> {
  const dir = API_DIR();
  const devEnv = (await import(pathToFileURL(join(dir, "scripts", "dev-env.mjs")).href)) as DevEnv;
  const { env } = devEnv.hostSideEnv({
    dotenv: devEnv.parseEnvText(readFileSync(join(dir, ".env"), "utf8")),
    shell: process.env,
    composeText: readFileSync(join(dir, "docker-compose.yml"), "utf8"),
  });
  const urls = devEnv.composeHostUrls(env);
  return {
    ...env,
    NODE_ENV: "development",
    DATABASE_URL: urls.databaseUrl,
    DATABASE_URL_POOLED: urls.databaseUrlPooled,
    VALKEY_CACHE_URL: urls.valkeyCacheUrl,
    QUEUE_REDIS_URL: urls.queueRedisUrl,
  };
}

/** The real operator path (`pnpm plan:set`, audited as workspace.plan_changed). It bumps `workspaces.entitlement_version`. */
export async function planSet(workspaceId: string, plan: string, ticket: string): Promise<string> {
  const result = spawnSync(
    "pnpm",
    ["--silent", "plan:set", "--workspace", workspaceId, "--plan", plan, "--operator", "e2e-story-153", "--ticket", ticket, "--reason", "STORY-153 AC7 browser e2e: a mid-session plan change"],
    { cwd: API_DIR(), env: await hostSideEnvOfStack(), encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`pnpm plan:set exited ${String(result.status)}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** The tier above `plan` on the ladder `plan:set` grants (it refuses a downgrade), or null at the top. */
export function nextPlanUp(plan: string): string | null {
  const ladder = ["starter", "growth", "business"];
  const at = ladder.indexOf(plan);
  return at >= 0 && at < ladder.length - 1 ? ladder[at + 1]! : null;
}
