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

test("STORY-192 AC2-AC5: open shows pending, then the served figures; a draft is tested free; the patch is copy-ready and gated on review", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/hubspot-crm/geo?analysis=alignment");
  const open = page.getByRole("region", { name: "Semantic alignment" }).getByRole("button", { name: /^open/i }).first();
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  const session = page.getByRole("region", { name: /alignment for/i });
  await expect(session.getByText(/Analysing this page/)).toBeVisible({ timeout: 20_000 });
  await expect(session.getByText(/Concept coverage/)).toBeVisible({ timeout: 20_000 });
  await expect(session.getByText("estimate").first()).toBeVisible();
  // Severity is served as null: it is never rendered as a value.
  await expect(session.getByText(/\bnull\b|critical|severity/i)).toHaveCount(0);
  const build = session.getByRole("button", { name: /build copy-ready patch/i });
  await expect(build).toBeDisabled();
  await session.getByRole("textbox", { name: /test a change/i }).fill("# Acme\n## Security\nSOC 2 Type II attested.\n");
  await expect(session.getByText(/with your draft/)).toBeVisible({ timeout: 20_000 });
  await expect(build).toBeEnabled();
  await build.click();
  await expect(session.getByText(/page_hash/)).toBeVisible({ timeout: 20_000 });
  await expect(session.getByRole("button", { name: /copy patch/i })).toBeDisabled();
  await session.getByRole("checkbox", { name: /checked these claims/i }).check();
  await expect(session.getByRole("button", { name: /copy patch/i })).toBeEnabled();
});
