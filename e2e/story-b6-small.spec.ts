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

test("STORY-083a: the delete dialog states that billing ends at the close of the paid period with no refund, and stays shut until the slug is typed", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/workspace");
  await page.getByRole("button", { name: /delete workspace…/i }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByText(/billing ends at the close of the current paid period, with no refund/i)).toBeVisible();
  await expect(dlg.getByRole("button", { name: /^delete workspace$/i })).toBeDisabled();
});

test("STORY-B6-ENGINES: a project's engine change is saved and the effective set is shown", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/workspace");
  const region = page.getByRole("listitem", { name: /^Engines for / }).first();
  await expect(region).toBeVisible({ timeout: 60_000 });
  await expect(region.getByRole("button", { name: /^show engines for /i })).toHaveAttribute("aria-expanded", "false");
  await region.getByRole("button", { name: /^show engines for /i }).click();
  await expect(region.getByRole("list", { name: /^Effective engines for / }).getByText(/: on, weight 1, 1 sample · default/).first()).toBeVisible({ timeout: 20_000 });
  await region.getByLabel(/status$/i).first().selectOption("off");
  await region.getByRole("button", { name: /save engines for/i }).click();
  await expect(page.getByRole("list", { name: /^Effective engines for / }).getByText(/: off, weight 1, 1 sample/).first()).toBeVisible({ timeout: 20_000 });
});

test("STORY-B6-FINDING-TASK: a finding becomes a task from the AUX page", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/aux");
  const create = page.getByRole("button", { name: /^create task$/i }).first();
  await expect(create).toBeVisible({ timeout: 60_000 });
  await expect(create).toBeEnabled();
  await create.click();
  await expect(page.getByText("Task created").first()).toBeVisible({ timeout: 20_000 });
});
