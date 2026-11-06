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

test("STORY-097 s6/s9: a failing colour is rejected with the measured ratio; an oversize logo is refused naming 256 KB", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/whitelabel");
  const hex = page.getByLabel("Text hex");
  await hex.fill("#eeeeee");
  await page.getByRole("button", { name: "Save theme" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Measured" })).toContainText(/\d\.\d\d:1/);
  await page.getByRole("button", { name: /^Use #/ }).click();
  await expect(hex).toHaveValue("#0f172a");
  await page.getByLabel("Logo file").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(256 * 1024 + 1) });
  await expect(page.getByRole("alert").filter({ hasText: "256 KB" })).toBeVisible();
});
