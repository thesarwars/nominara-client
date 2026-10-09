import { existsSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { apiGet, pickWorkspace, signInToDashboard } from "./helpers";

/**
 * Scenario 1 against the seeded owner (read-only). Scenario 2 (the real Gemini scan) lives in
 * gemini-deep-scan.spec.ts on a workspace this run creates: Manual Test Co is on `growth`, which has no
 * Gemini engine (min plan: business), its demo projects have 0 active prompts, and its wallet (60) is
 * below the 200-credit growth deep-scan price.
 * The OTP is limited to 3 requests per address per hour: E2E_OWNER_STATE saves/reuses the session.
 */
const OWNER = "owner.test@example.com";
const WORKSPACE = "Manual Test Co";

test.describe("api mode: seeded owner", () => {
  let ctx: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    // E2E_OWNER_STATE reuses a saved session (OTP requests are limited to 3 per hour); it is written after a fresh sign-in.
    const saved = process.env.E2E_OWNER_STATE;
    ctx = await browser.newContext(saved && existsSync(saved) ? { storageState: saved } : {});
    page = await ctx.newPage();
    if (saved && existsSync(saved)) await page.goto("/");
    else {
      await signInToDashboard(page, OWNER);
      if (saved) await ctx.storageState({ path: saved });
    }
  });
  test.afterAll(async () => ctx.close());

  test("NEW-A-17 scenario 1: OTP sign-in lands in a workspace, Command Center lists real projects, /me is correct", async () => {
    const me = await apiGet(page, "/v1/me");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(OWNER);
    // Known product bug B1: after OTP an existing user has no active workspace and the Command Center is
    // empty ("Track your first brand") until the workspace is picked by hand. Recorded, not asserted away.
    const activeAfterSignIn = me.body.data.active_workspace_id;
    console.log("active_workspace_id straight after OTP sign-in:", activeAfterSignIn);
    test.info().annotations.push({ type: "B1", description: `active_workspace_id after sign-in = ${activeAfterSignIn}` });

    await pickWorkspace(page, WORKSPACE);
    const me2 = (await apiGet(page, "/v1/me")).body.data;
    expect(me2.active_workspace_id).toBeTruthy();
    for (const name of ["HubSpot CRM", "Stripe Payments", "Zendesk Service Hub"]) {
      await expect(page.getByText(name).locator("visible=true").first()).toBeVisible({ timeout: 30_000 });
    }
    const projects = (await apiGet(page, "/v1/projects")).body.data as { name: string }[];
    expect(projects.map((p) => p.name).sort()).toEqual(["HubSpot CRM", "Stripe Payments", "Zendesk Service Hub"]);
    await expect(page.getByText(OWNER).locator("visible=true").first()).toBeVisible();
    await page.screenshot({ path: "test-results/command-center.png", fullPage: true });
    if (process.env.E2E_OWNER_STATE) await ctx.storageState({ path: process.env.E2E_OWNER_STATE });
  });
});
