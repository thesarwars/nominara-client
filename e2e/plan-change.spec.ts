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

test("STORY-184: a downgrade over the target's limits lists the excess and offers no confirm", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/plan");
  await page.getByRole("button", { name: "Downgrade to Starter" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/your usage is over what starter allows/i)).toBeVisible();
  await expect(dialog.getByText(/reduce your usage to the limits above first/i)).toBeVisible();
  await expect(dialog.getByRole("button", { name: /schedule downgrade/i })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Downgrade to Starter" })).toBeFocused();
});

test("STORY-184: schedule a downgrade, see the banner and the add-on lock, then cancel it", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/plan");
  await page.getByRole("button", { name: "Downgrade to Growth" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/purchased credits are never clawed back/i)).toBeVisible();
  await dialog.getByRole("button", { name: /schedule downgrade to growth/i }).click();
  await expect(dialog.getByText("Change requested. It applies once billing confirms it.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  const banner = page.getByText(/^Changes to Growth on /);
  await expect(banner).toBeVisible();
  // Nothing claims the plan changed: the page still says Business.
  await expect(page.getByText("You're on Business")).toBeVisible();
  await expect(page.getByRole("button", { name: /add one extra seat/i })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Downgrade to/ }).first()).toBeDisabled();

  await page.getByRole("button", { name: "Cancel scheduled change" }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Downgrade to Growth" })).toBeEnabled();
});
