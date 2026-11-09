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

test("STORY-115 #4/#20: settings shows a connected project's health and frontier, never a credential, and Disconnect and Sync now are live", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/settings/integrations");
  const row = page.getByRole("listitem", { name: /Search Console for HubSpot/ });
  await expect(row.getByText(/healthy/)).toBeVisible({ timeout: 60_000 });
  await expect(row.getByText(/Data through/)).toBeVisible();
  await expect(row.getByRole("button", { name: "Disconnect" })).toBeEnabled();
  await expect(row.getByText(/aren't available from this page/)).toHaveCount(0);
  await row.getByRole("button", { name: /Sync now/ }).click();
  await expect(row.getByText(/Sync queued/)).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/access_token|refresh_token|client_secret/);
});

test("STORY-115 #2/#3: connecting a project sends the confirmed property and goes to Google's consent page; a foreign domain is refused", async ({ page }) => {
  await signInDemo(page);
  await page.route("https://accounts.google.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>consent</title>" }));
  await page.goto("/settings/integrations");
  const row = page.getByRole("listitem", { name: /Search Console for Stripe/ });
  const prop = row.getByRole("textbox", { name: /Search Console property/ });
  await expect(prop).toBeVisible({ timeout: 60_000 });
  await prop.fill("sc-domain:someone-else.com");
  await row.getByRole("button", { name: /Connect/ }).click();
  await expect(page.getByText(/does not belong to this project's domain/)).toBeVisible({ timeout: 20_000 });
  await prop.fill("sc-domain:stripe.com");
  const consent = page.waitForRequest((r) => r.url().startsWith("https://accounts.google.com/"));
  await row.getByRole("button", { name: /Connect/ }).click();
  await consent;
});

test("STORY-115 #18/#19/#20 + decision 84: the correlation view sits beside the attribution figures, AI-surface impressions are a dash with the reason, queries are labelled", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/attribution");
  const pages = page.getByRole("table", { name: "Pages" });
  await expect(pages).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("list", { name: "Signals" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText(/AI-surface impressions are unknown for now, not zero/)).toBeVisible();
  const first = pages.getByRole("row").nth(1).getByRole("cell");
  await expect(first.nth(2)).toHaveText("—");
  await expect(page.getByRole("table", { name: "Search queries" }).getByText("Search query, not an AI prompt").first()).toBeVisible();
  await expect(page.getByText("low-confidence match")).toBeVisible();
});
