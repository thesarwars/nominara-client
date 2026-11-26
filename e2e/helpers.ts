import { expect, type Page } from "@playwright/test";

/**
 * A sign-up address no other test can hold. The demo backend keys a user by email, and a user may own one workspace, so two parallel
 * tests (or repeats) that read the same millisecond from Date.now() became ONE user and the second one's workspace create answered
 * "You already own a workspace" (the STORY-088 first-cell flake). A random suffix makes the address unique, not merely unlikely to repeat.
 */
export const uniqueEmail = (prefix: string) => `e2e.${prefix}.${Date.now()}.${crypto.randomUUID()}@acme.test`;

/** Signs in to the demo backend through the real OTP form. */
export async function signInDemo(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

/**
 * The tier the demo backend's seeded owner (demo@nominara.test) is on — Business, with three projects (lib/demo/seed.ts).
 * A demo-mode spec that asserts a dashboard WITH projects is asserting this tier, so it says so (STORY-145 AC5): the
 * declaration reads the plan the health strip resolved from GET /v1/billing/entitlements, not a constant, so a seed change
 * fails here and not in twenty unrelated assertions.
 */
export const DEMO_TIER = "Business";
export async function expectDemoTier(page: Page, tier: string = DEMO_TIER) {
  await expect(page.getByRole("region", { name: "Workspace health" }).getByText(tier, { exact: true })).toBeVisible();
}
