import { expect, test, type Page, type WebSocket } from "@playwright/test";
import { apiGet, createFreeWorkspace, createProjectViaUi, refreshEntitlements, upgradeWorkspaceBySql, uniqueEmail, type ApiBody } from "./helpers";

/**
 * STORY-086 Query AC4 (scenarios 12 and 13), the interface half of tenant isolation: one user, two workspaces with
 * DIFFERENT projects. After a switch no row, link, request or room of tenant A may be visible from tenant B, and the switch
 * (cache reset + socket re-subscribe) fits the 300 ms budget. A stale row from another workspace is treated like an RLS defect.
 *
 * Runs against the owner's :4100 test stack (playwright.api-mode.config.ts). NOT run in the F-shell wave: the stack was not up.
 * STATUS: Query AC4 and the scenario 13 real round trip are PENDING, not Met, until this spec has run green against that stack
 * (needs the owner's OK to bring it up). The 300 ms unit test (tests/shell-switch-budget.test.tsx) covers only the client share.
 */
const BUDGET_MS = 300;

async function createSecondWorkspace(page: Page, name: string): Promise<string> {
  await page.goto("/onboarding/workspace");
  await page.fill("#ws-name", name);
  await page.getByRole("radio", { name: /^Free/ }).check();
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await page.waitForURL(/\/tools/, { timeout: 30_000 });
  const ws = await apiGet(page, "/v1/workspaces");
  return ws.body.data.find((w: { name: string; workspace_id: string }) => w.name === name).workspace_id as string;
}

test("STORY-086 scenario 12/13: switching between two tenants with different projects leaves no row of the first, inside the budget", async ({ page }) => {
  const sockets: { ws: WebSocket; sent: string[] }[] = [];
  page.on("websocket", (ws) => {
    const rec = { ws, sent: [] as string[] };
    ws.on("framesent", (f) => rec.sent.push(typeof f.payload === "string" ? f.payload : "[binary]"));
    sockets.push(rec);
  });
  const requestsAfterSwitch: string[] = [];

  // Tenant A
  const idA = await createFreeWorkspace(page, uniqueEmail("iso"), "Iso Tenant A");
  upgradeWorkspaceBySql(idA);
  await refreshEntitlements(page, idA);
  const slugA = await createProjectViaUi(page, "https://tenant-a.example.com", "Tenant A Project");
  const projectsA: ApiBody = (await apiGet(page, "/v1/projects")).body.data;
  const idProjectA = projectsA.find((p: { slug: string }) => p.slug === slugA).id as string;

  // Tenant B (same user, different workspace, different project)
  const idB = await createSecondWorkspace(page, "Iso Tenant B");
  upgradeWorkspaceBySql(idB);
  await refreshEntitlements(page, idB);
  const slugB = await createProjectViaUi(page, "https://tenant-b.example.com", "Tenant B Project");
  expect(slugB).not.toBe(slugA);

  // Back to A: its project is on screen, B's is not.
  await page.goto("/");
  await page.getByRole("button", { name: /Iso Tenant B/ }).first().click();
  await page.getByRole("menuitem", { name: /Iso Tenant A/ }).click();
  const nav = page.getByRole("navigation", { name: "Workspace" });
  await expect(nav.getByRole("link", { name: /Tenant A Project/ })).toBeVisible({ timeout: 20_000 });
  await expect(nav.getByRole("link", { name: /Tenant B Project/ })).toHaveCount(0);
  await page.goto(`/p/${slugA}/overview`); // warm A's cache: scorecards, tasks, summary
  await expect(page.getByRole("heading", { name: "Tenant A Project" })).toBeVisible({ timeout: 30_000 });
  const socketsBefore = sockets.length;
  const oldSockets = sockets.filter((r) => !r.ws.isClosed());
  expect(oldSockets.length, "A's page holds a live socket before the switch").toBeGreaterThan(0);

  // Switch A -> B, measured from the click to B's project being on screen, with A's project gone.
  page.on("request", (r) => requestsAfterSwitch.push(`${r.method()} ${r.url()} ${r.postData() ?? ""}`));
  await page.getByRole("button", { name: /Iso Tenant A/ }).first().click();
  const t0 = Date.now();
  await page.getByRole("menuitem", { name: /Iso Tenant B/ }).click();
  await expect(nav.getByRole("link", { name: /Tenant B Project/ })).toBeVisible({ timeout: 20_000 });
  const elapsed = Date.now() - t0;
  console.info(`[STORY-086 scenario 13] switch A->B visible in ${elapsed} ms (budget ${BUDGET_MS} ms)`);
  expect(elapsed).toBeLessThanOrEqual(BUDGET_MS);

  // The switch itself re-subscribed (asserted BEFORE any goto/reload, which would open a socket regardless): a NEW socket
  // joined B's room and only B's, and every socket that was live for A closed.
  await expect.poll(() => sockets.length, { timeout: 5_000 }).toBeGreaterThan(socketsBefore);
  const fresh = sockets.slice(socketsBefore);
  await expect.poll(() => fresh.some((r) => r.sent.some((f) => f.includes("join:workspace"))), { timeout: 5_000 }).toBe(true);
  const freshJoins = fresh.flatMap((r) => r.sent).filter((f) => f.includes("join:workspace"));
  expect(freshJoins.every((f) => f.includes(idB) && !f.includes(idA))).toBe(true);
  await expect.poll(() => oldSockets.every((r) => r.ws.isClosed()), { timeout: 5_000 }).toBe(true);

  // Zero stale rows: nothing of tenant A is anywhere in the page.
  await expect(page.locator("body")).not.toContainText("Tenant A Project");
  await expect(nav.getByRole("link", { name: /Tenant A Project/ })).toHaveCount(0);
  // ...and the old project is not asked for again under the new workspace.
  expect(requestsAfterSwitch.filter((r) => r.includes(idProjectA))).toEqual([]);
  // The old project's URL is not a window into tenant A: B's session cannot resolve it.
  await page.goto(`/p/${slugA}/overview`);
  await expect(page.getByText(/doesn.t exist in this workspace/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("body")).not.toContainText("Tenant A Project");

  // After a full reload the page connects afresh and still joins only B's room (separate from the in-app switch check above).
  await page.goto("/");
  await expect.poll(() => sockets.length, { timeout: 15_000 }).toBeGreaterThan(socketsBefore + fresh.length);
  await expect.poll(() => sockets.at(-1)!.sent.some((f) => f.includes("join:workspace")), { timeout: 15_000 }).toBe(true);
  const joins = sockets.at(-1)!.sent.filter((f) => f.includes("join:workspace"));
  expect(joins.every((f) => f.includes(idB) && !f.includes(idA))).toBe(true);
});
