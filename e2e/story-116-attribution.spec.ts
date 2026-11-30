import { expect, test, type Page } from "@playwright/test";

async function signInDemo(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

test("STORY-116 #1/#3/#10/#12: a connected project shows the floor, the flagged substitution first and insufficient rows stating their need", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/attribution");
  const table = page.getByRole("region", { name: "Outcome attribution" }).getByRole("table", { name: /by page/i });
  await expect(page.getByRole("region", { name: "AI-referred sessions" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("region", { name: "Unattributed sessions" })).toContainText(/not added to the AI figures/i);
  await expect(table).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("[data-measured-floor]")).toContainText("A measured floor");
  await expect(table.getByRole("row").nth(1)).toContainText("AI substitution candidate");
  await expect(table.getByText(/Needs at least 30 AI sessions/).first()).toBeVisible();
  await expect(page.getByText(/Search Console: connected/)).toBeVisible();
});

test("STORY-116 #1: with nothing connected the section is usable and sets up from the page", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/attribution");
  await expect(page.getByText(/what this shows once it/i)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /get the snippet/i }).click();
  await expect(page.locator("pre")).toContainText("data-site", { timeout: 20_000 });
  await expect(page.getByText(/No event has arrived yet/)).toBeVisible();
});
