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

test("STORY-077 scenario 1: a downgrade with more projects than the target allows is accepted for the period end and names exactly what it pauses", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/plan");
  await page.getByRole("button", { name: "Downgrade to Starter" }).click();
  const dialog = page.getByRole("dialog");
  // Accepted, effective at the period end, nothing charged now.
  await expect(dialog.getByText(/takes effect on .+, the end of this billing period\. until then you keep business\. nothing is charged now\./i)).toBeVisible();
  // The excess is named exactly: which projects, how many over, least recently active first.
  const paused = dialog.getByRole("region", { name: "Paused at the end of the period" });
  await expect(paused).toBeVisible();
  await expect(paused.getByRole("listitem")).toHaveCount(1);
  await expect(paused.getByRole("listitem")).toHaveText(
    /^Tracked projects: 3 in use, the Starter limit is 1 \(2 over\)\.\s*Paused first, least recently active first: Zendesk Service Hub, Stripe Payments$/,
  );
  await expect(paused.getByText(/are paused/i)).toBeVisible();
  // Projects no longer block (the STORY-184 temporary refusal is gone): no refusal copy, and the confirm is offered.
  await expect(dialog.getByText(/your usage is over what starter allows/i)).toHaveCount(0);
  await expect(dialog.getByText(/reduce your usage to the limits above first/i)).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Schedule downgrade to Starter" })).toBeEnabled();
  await expect(dialog.getByText(/purchased credits are never clawed back/i)).toBeVisible();
  // Read-only: closing schedules nothing.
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

test("STORY-077 D2 scenario 2: with a downgrade scheduled, choose what to keep from the banner, within the target's limits", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/plan");
  await page.getByRole("button", { name: "Downgrade to Starter" }).click();
  const confirm = page.getByRole("dialog");
  await confirm.getByRole("button", { name: /schedule downgrade to starter/i }).click();
  await confirm.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Choose what to keep" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose what to keep" });
  await expect(dialog.getByText(/showing the default/i)).toBeVisible();
  // Starter keeps one project: the default keeps one, and no second can be ticked.
  await expect(dialog.getByText(/^1 of 1 project/)).toBeVisible();
  const boxes = dialog.getByRole("checkbox", { name: "Stripe Payments", exact: true });
  await expect(boxes).toBeDisabled();
  // Swap: untick the kept project, tick another, save.
  const kept = dialog.locator("li > div input[type=checkbox]:checked").first();
  await kept.uncheck();
  await boxes.check();
  await dialog.getByRole("button", { name: "Save choice" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Choose what to keep" }).click();
  await expect(page.getByRole("dialog", { name: "Choose what to keep" }).getByText(/showing your saved choice/i)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Choose what to keep" }).getByRole("checkbox", { name: "Stripe Payments", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cancel scheduled change" }).click();
});
