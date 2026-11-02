import { expect, test, type Page } from "@playwright/test";
import { DEMO_NOW } from "./demo-clock";

async function signInDemo(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

// The demo workspace is shared by every spec: start with no grant and leave none behind.
test.beforeEach(async ({ page }) => {
  // The grant's expiry is issued by the demo server (clock pinned to DEMO_NOW) and the banner compares it with the browser's clock.
  await page.clock.setFixedTime(new Date(DEMO_NOW));
  await signInDemo(page);
  expect((await page.request.delete("/api/demo/support-grant")).status()).toBe(204);
});
test.afterEach(async ({ page }) => {
  await page.request.delete("/api/demo/support-grant");
});

test("STORY-096 scenario 8 / NEW-D-5: an active support grant appears in the top-bar banner AND the trust panel", async ({ page }) => {
  await page.goto("/settings/trust");
  await expect(page.getByText("Support access: none")).toBeVisible();

  // The demo-only stand-in for the ops CLI (the product has no route that creates a grant).
  const granted = await page.request.post("/api/demo/support-grant", { data: { scope: "findings", ticket_ref: "SUP-4821", justification: "Customer asked us to look at a failed crawl", ttl_minutes: 120 } });
  expect(granted.status()).toBe(204);

  await page.goto("/settings/trust");
  const banner = page.getByRole("status").filter({ hasText: /support access is active/i });
  await expect(banner).toBeVisible({ timeout: 30_000 });
  await expect(banner).toContainText(/findings/i);
  await expect(banner).toContainText(/read-only/i);

  const panel = page.getByRole("region", { name: "Support access" }).or(page.locator("section", { has: page.getByRole("heading", { name: "Support access" }) }));
  await expect(panel.getByText("SUP-4821")).toBeVisible();
  await expect(panel.getByText(/failed crawl/i)).toBeVisible();
});
