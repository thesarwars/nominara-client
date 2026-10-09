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

test("Command Center: health strip, one summary request for the matrix, free tools say free", async ({ page }) => {
  await signInDemo(page);
  await expect(page.getByText("Workspace health")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByText("Schema Builder").locator("..").getByText("free")).toBeVisible();
  // FR-DASH-03: controls mirror to the URL and survive a reload.
  await page.getByLabel("list view").click();
  await expect(page).toHaveURL(/view=list/);
  await page.reload();
  await expect(page.getByRole("table")).toBeVisible();
});

test("Overview: per-engine scores beside the blend, deep scan shows the flat price before anything is spent", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/overview");
  await expect(page.getByText("Blended")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("table", { name: /per engine/i })).toBeVisible();
  await page.getByRole("button", { name: /Run deep scan now — 500 credits/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("500 credits — flat.")).toBeVisible();
  await expect(dialog.getByText(/scheduled runs are already included/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("⌘K opens the command bar from anywhere and resolves locally for free", async ({ page }) => {
  await signInDemo(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("hubspot overview");
  await expect(page.getByText("local · free")).toBeVisible();
  await expect(page.getByRole("option", { name: /HubSpot CRM › Overview/ })).toBeVisible();
});

test("Sign-up onboarding reaches first results", async ({ page }) => {
  await page.goto("/onboarding/auth?mode=sign_up");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", `e2e.${Date.now()}@acme.test`);
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await page.waitForURL("**/onboarding/persona");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  await page.fill("#ws-name", "E2E Agency");
  await page.click("label:has-text('$129/mo')");
  await page.getByRole("button", { name: "Create workspace on Growth" }).click();
  // STORY-075a: Checkout returns to Plan & Add-ons, which waits for the plan to land (entitlement_version) before the next step.
  await page.waitForURL("**/settings/plan?checkout=success");
  await expect(page.getByText(/Your plan is updated/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/onboarding/project");
  await page.waitForLoadState("networkidle");
  await page.fill("#p-url", "https://example.org");
  await page.locator("#p-url").blur();
  await expect(page.getByText(/Suggested category/)).toBeVisible();
  await page.getByRole("button", { name: "Create project — free" }).click();
  await expect(page.getByText(/Step 5 of 5/)).toBeVisible({ timeout: 60_000 });
});

test("Visibility Scan streams per engine, charges the flat price once, reopens from history for free", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/tools/visibility-scan");
  await page.getByLabel("Brand or product").fill("Stripe Billing");
  await page.getByLabel("Conversational query").fill("best subscription billing engine for SaaS");
  await page.getByRole("button", { name: /Run Visibility Scan — 10 credits/ }).click();
  await expect(page.getByText("not tracked").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Convert into a tracking project/ })).toBeVisible({ timeout: 30_000 });
  await page.goto("/tools");
  await page.getByRole("link", { name: "Open — free" }).first().click();
  await expect(page.getByText("Reopened from storage — nothing was captured and nothing was charged.")).toBeVisible();
});

test("AUX: a critical crawler-access failure caps the score and names the excluded rules on an unverified domain", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/zendesk-service-hub/aux");
  await expect(page.getByText(/Capped at 72 while a critical crawler-access failure is open/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Public surface only/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Re-audit — 10 credits/ })).toBeVisible();
});

test("Client portal: password gate first, then a themed read-only view", async ({ page, browser }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/reports");
  await page.getByRole("button", { name: "Share link" }).click();
  await page.getByPlaceholder("8+ characters").fill("correct-horse");
  await page.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByText("Share link created")).toBeVisible();
  const url = await page.getByRole("textbox", { name: "Share link", exact: true }).inputValue();
  const client = await (await browser.newContext()).newPage();
  await client.goto(new URL(url).pathname);
  await expect(client.getByText("A report has been shared with you")).toBeVisible();
  await client.getByLabel("Password").fill("correct-horse");
  await client.getByRole("button", { name: "View report" }).click();
  await expect(client.getByText("read-only view")).toBeVisible();
  await expect(client.getByText(/Data through/)).toBeVisible();
});
