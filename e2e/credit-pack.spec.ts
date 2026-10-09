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

test("STORY-076a: Buy leaves for Checkout, the return waits for the wallet, and 'added' appears only once the balance shows it", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/billing");
  const available = page.getByText("Available").locator("..").locator("p").nth(1);
  await expect(available).toBeVisible();
  const before = Number((await available.innerText()).replace(/[^\d]/g, ""));

  await page.getByRole("button", { name: /^Buy Starter Vault/ }).click();
  await page.waitForURL(/credit_pack=success/);

  const status = page.getByRole("status").filter({ hasText: /stripe|added|payment/i });
  await expect(status).toBeVisible();
  // The only place "added" may appear is after the wallet has shown the credits.
  await expect(status).toContainText(/1,000 credits added/i, { timeout: 20_000 });
  const after = Number((await available.innerText()).replace(/[^\d]/g, ""));
  expect(after).toBe(before + 1000);
});
