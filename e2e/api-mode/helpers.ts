import { execSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

export const API = process.env.E2E_API_URL ?? "http://localhost:4100";
const API_LOG = process.env.E2E_API_LOG ?? "/Users/sarwaralam/Desktop/Projects/ElegantTech/nominara/plans-7day/test-stack/logs/api.log";

export function lastOtp(): string {
  const out = execSync(`sed 's/\\x1b\\[[0-9;]*m//g' "${API_LOG}" | grep -o 'code is [0-9]*' | tail -1`).toString().trim();
  return out.replace("code is ", "");
}

export function logSince(offsetBytes: number): string {
  return execSync(`tail -c +${offsetBytes + 1} "${API_LOG}" | sed 's/\\x1b\\[[0-9;]*m//g'`, { maxBuffer: 64 * 1024 * 1024 }).toString();
}
export function logSize(): number {
  return Number(execSync(`wc -c < "${API_LOG}"`).toString().trim());
}

/** Sign in through the real OTP form; the code is read from the API log. */
export async function signIn(page: Page, email: string) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", email);
  const before = lastOtp();
  await page.click("text=Email me a sign-in code");
  await page.waitForSelector("#otp-code");
  let code = before;
  for (let i = 0; i < 40 && code === before; i++) {
    await page.waitForTimeout(250);
    code = lastOtp();
  }
  await page.fill("#otp-code", code);
  await page.click("button:has-text('Continue')");
}

export async function signInToDashboard(page: Page, email: string) {
  await signIn(page, email);
  await expect(page).not.toHaveURL(/onboarding\/auth/, { timeout: 30_000 });
}

/** Direct API call with the browser context's session cookies (for assertions on the wire truth). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies are asserted field by field in the specs
export type ApiBody = any;

export async function apiGet(page: Page, path: string) {
  const res = await page.context().request.get(`${API}${path}`);
  return { status: res.status(), body: (await res.json().catch(() => null)) as ApiBody };
}

/** After OTP the session has no active workspace (product bug B1); pick one through the sidebar switcher. */
export async function pickWorkspace(page: Page, name: string) {
  await page.getByRole("button", { name: /^(Workspace|.*plan)$|Workspace/ }).first().click({ timeout: 15_000 });
  await page.getByRole("menuitem", { name: new RegExp(name) }).click({ timeout: 15_000 });
  await expect.poll(async () => (await apiGet(page, "/v1/me")).body?.data?.active_workspace_id, { timeout: 20_000 }).toBeTruthy();
  await expect(page.locator(`text=${name}`).locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
}

const PG = `docker exec nominara-test-pg psql -U nominara -d nominara -v ON_ERROR_STOP=1 -tA`;
export function sql(statement: string): string {
  return execSync(`${PG} -c ${JSON.stringify(statement)}`, { env: { ...process.env, DOCKER_HOST: `unix://${process.env.HOME}/.colima/default/docker.sock` } }).toString().trim();
}

export const uniqueEmail = (tag: string) => `e2e-${tag}-${Date.now().toString(36)}@example.com`;

/** New user -> skip persona -> free workspace named `wsName`. Returns the workspace id. */
export async function createFreeWorkspace(page: Page, email: string, wsName: string): Promise<string> {
  await signIn(page, email);
  await page.waitForURL(/onboarding\/persona/, { timeout: 30_000 });
  await page.getByText("Skip — use mixed defaults").click();
  await page.waitForURL(/onboarding\/workspace/);
  await page.fill("#ws-name", wsName);
  await page.getByRole("radio", { name: /^Free/ }).check();
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await page.waitForURL(/\/tools/, { timeout: 30_000 });
  const ws = await apiGet(page, "/v1/workspaces");
  const id = ws.body.data.find((w: { name: string; workspace_id: string }) => w.name === wsName).workspace_id as string;
  return id;
}

/**
 * TEST-ONLY SHORTCUT, the same one the stack's seed used: free allows 0 projects, so a workspace the
 * test itself created is moved to `growth` by a direct UPDATE. It bypasses Stripe and is never used
 * for the billing scenario.
 */
export function upgradeWorkspaceBySql(workspaceId: string, plan = "growth") {
  sql(`update workspaces set plan_key='${plan}', entitlement_version=entitlement_version+1 where id='${workspaceId}'`);
}

/** After the SQL shortcut the token carries a stale entitlement version; a workspace switch re-issues it. */
export async function refreshEntitlements(page: Page, workspaceId: string) {
  const status = await page.evaluate(async (id) => (await fetch(`/api/auth/switch/${id}`, { method: "POST" })).status, workspaceId);
  expect(status).toBe(200);
}

export async function createProjectViaUi(page: Page, url: string, name: string) {
  await page.goto("/onboarding/project");
  await page.fill("#p-url", url);
  await page.fill("#p-name", name);
  await page.getByRole("button", { name: /^Create project/ }).click();
  await page.waitForURL(/\/p\/[^/]+\/overview/, { timeout: 60_000 });
  return page.url().match(/\/p\/([^/]+)\/overview/)?.[1] ?? "";
}
