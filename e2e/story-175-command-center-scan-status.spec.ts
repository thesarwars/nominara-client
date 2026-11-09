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

const LINE = /^(Not scanned yet|Scanning · \d+ of \d+ answers|Processing results|Last scan .+|Last scan failed)$/;

test("STORY-175 AC4/AC7: every project card carries exactly one scan status line, and the list view repeats it in a Last scan column", async ({ page }) => {
  await signInDemo(page);
  const cards = page.locator("article");
  await expect(cards.first()).toBeVisible();
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const lines = await cards.nth(i).getByText(/Not scanned yet|Scanning ·|Processing results|Last scan/).allInnerTexts();
    expect(lines, `card ${i}`).toHaveLength(1);
    expect(lines[0]!.trim()).toMatch(LINE);
  }
  await page.getByRole("button", { name: /list/i }).first().click();
  await expect(page.getByRole("columnheader", { name: "Last scan" })).toBeVisible();
});
