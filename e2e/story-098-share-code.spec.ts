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

test("STORY-098 s7: a link with allowed email domains asks for the emailed code before the report opens", async ({ page, browser }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/reports");
  await page.getByRole("button", { name: "Share link" }).click();
  await page.getByPlaceholder("8+ characters").fill("correct-horse");
  await page.getByPlaceholder("client.com (optional)").fill("client.com");
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText("Share link created")).toBeVisible();
  const url = await page.getByRole("textbox", { name: "Share link", exact: true }).inputValue();
  const client = await (await browser.newContext()).newPage();
  await client.goto(new URL(url).pathname);
  await client.getByLabel("Password").fill("correct-horse");
  await client.getByRole("button", { name: "View report" }).click();
  await client.getByLabel("Work email").fill("me@client.com");
  await client.getByRole("button", { name: "View report" }).click();
  await expect(client.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(client.getByText("read-only view")).toHaveCount(0);
  await client.getByLabel("Code").fill("000000");
  await client.getByRole("button", { name: "Verify code" }).click();
  await expect(client.locator("form [role=alert]")).toContainText(/code is not valid/i);
  await client.getByLabel("Code").fill("123456");
  await client.getByRole("button", { name: "Verify code" }).click();
  await expect(client.getByText("read-only view")).toBeVisible();
});
