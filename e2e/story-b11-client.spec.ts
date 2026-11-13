import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signInDemo } from "./helpers";

// Batch 11 client: STORY-096 (sessions, retention purge list), STORY-185 (export before purge), STORY-077 R2 (expired answers).
const AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const NORTHWIND = "northwind@nominara.test";

async function signInAs(page: Page, email: string) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", email);
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

test("STORY-096 AC4/AC7: Settings > Security lists the sessions with the current one marked, a single revoke removes just that row, and revoking this one goes to sign-in", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/security");
  const list = page.getByRole("list", { name: "Your sessions" });
  await expect(list).toBeVisible({ timeout: 60_000 });
  await expect(list.getByText("This session")).toHaveCount(1);
  // The demo server keeps its state between runs: revoke whichever other session is left, not a named one.
  const rows = list.getByRole("listitem");
  const before = await rows.count();
  expect(before).toBeGreaterThanOrEqual(2);
  await expect(list).not.toContainText(/Mozilla|\b\d{1,3}(\.\d{1,3}){3}\b/); // no raw user agent, no IP
  const { violations } = await new AxeBuilder({ page }).include("[aria-label='Your sessions']").withTags(AXE).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

  await rows.filter({ hasNotText: "This session" }).first().getByRole("button", { name: /^Sign out/ }).click();
  await page.getByRole("dialog", { name: /sign out this session\?/i }).getByRole("button", { name: "Sign out session" }).click();
  await expect(rows).toHaveCount(before - 1);
  await expect(list.getByText("This session")).toHaveCount(1);

  await list.getByRole("button", { name: /\(this session\)/ }).click();
  await page.getByRole("dialog", { name: /sign out this browser\?/i }).getByRole("button", { name: "Sign out and go to sign-in" }).click();
  await expect(page).toHaveURL(/mode=sign_in/, { timeout: 30_000 });
});

test("STORY-096 AC3 + STORY-185: a pending purge shows the date and per-project list; the export is free, builds, and downloads", async ({ page }) => {
  await signInAs(page, NORTHWIND);
  await page.goto("/settings/workspace");
  await expect(page.getByRole("status").filter({ hasText: /retention is being shortened/i })).toBeVisible({ timeout: 60_000 });
  const raw = page.locator("[data-purge-section=raw]");
  await expect(raw).toContainText("395 days → 90 days");
  await expect(raw).toContainText("Retired blog (deleted project)");
  await expect(raw).toContainText("captures");
  await expect(page.locator("[data-purge-section=rollups]")).toContainText("days of rollups");

  const panel = page.getByTestId("retention-export");
  const request = panel.getByRole("button", { name: /request export/i });
  await expect(request).toContainText("Free · 0 credits");
  const { violations } = await new AxeBuilder({ page }).include("[data-testid=retention-export]").withTags(AXE).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await request.click();
  await expect(panel.locator("[data-export-status]")).toHaveText(/Requested|Building|Ready/);
  await expect(panel.getByRole("button", { name: "Download export" })).toBeVisible({ timeout: 45_000 });
  await expect(panel).toContainText("Northwind Analytics");

  const [download] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: "Download export" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^retention-export/);
});

test("STORY-185: a workspace with no pending deferral shows neither the purge banner nor the export", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/workspace");
  await expect(page.getByRole("heading", { name: "Retention" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/being shortened/i)).toHaveCount(0);
  await expect(page.getByTestId("retention-export")).toHaveCount(0);
});

test("STORY-077 R2: an answer past retention opens with the note and the kept excerpt, no highlights, and Raw / Re-parse disabled with the reason", async ({ page }) => {
  await signInAs(page, NORTHWIND);
  await page.goto("/p/northwind-archive/prompts");
  const cell = page.getByRole("button", { name: /Open the answer/ }).first();
  await cell.click({ timeout: 60_000 });
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("note").filter({ hasText: /answer text expired under your plan’s retention/i })).toBeVisible({ timeout: 30_000 });
  await expect(drawer.getByText("Kept excerpt")).toBeVisible();
  await expect(drawer.locator("mark")).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: /Raw — free/ })).toBeDisabled();
  await expect(drawer.getByRole("button", { name: /Re-parse — free/ })).toBeDisabled();
  await expect(drawer.getByText(/Not available: the answer text expired/)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include("[role=dialog]").withTags(AXE).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});

test("shared Drawer: a live answer drawer passes axe, including the scrollable region being keyboard focusable", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/prompts");
  await page.getByRole("button", { name: /Open the answer/ }).first().click({ timeout: 60_000 });
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("Verbatim answer")).toBeVisible({ timeout: 30_000 });
  const { violations } = await new AxeBuilder({ page }).include("[role=dialog]").withTags(AXE).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
});
