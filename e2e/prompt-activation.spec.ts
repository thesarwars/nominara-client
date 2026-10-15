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

test("STORY-046: the exact activation price and the free/charged split are on the control before the click", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/prompts");
  await page.getByRole("button", { name: /Generate prompts/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Generate 15 prompts/ }).click();
  const split = dialog.getByTestId("activation-split");
  await expect(split).toBeVisible({ timeout: 30_000 });
  // Narrow to exactly one prompt: one credit, quoted on the button itself.
  const boxes = dialog.getByRole("checkbox");
  const n = await boxes.count();
  for (let i = 1; i < n; i++) if (await boxes.nth(i).isChecked()) await boxes.nth(i).uncheck();
  await expect(boxes.nth(0)).toBeChecked();
  await expect(split).toContainText("0 free · 1 charged");
  await expect(dialog.getByRole("button", { name: /Activate 1 — 1 credit/ })).toBeEnabled();
  // Read-only on purpose: the demo workspace is shared and activating would use up its slots for the next run.
  // The charged click, the header and the 409/402 paths are covered by the unit and demo-backend tests.
  await dialog.getByRole("button", { name: "Close" }).click();
});

test("STORY-018: Sign out other sessions asks before it does anything", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/security");
  await page.getByRole("button", { name: "Sign out other sessions" }).click();
  const dialog = page.getByRole("dialog", { name: /Sign out other sessions\?/ });
  await expect(dialog.getByText(/This browser stays signed in/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toHaveCount(0);
});
