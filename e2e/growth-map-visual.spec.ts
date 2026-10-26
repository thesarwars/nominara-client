import { expect, test, type Page } from "@playwright/test";

/**
 * STORY-066 scenario 5 — "Inspect the rendered series: gap drawn as a gap; visual-regression asserted."
 *
 * The story's own reason: "A charting library will bridge a null by default, and the bridged line is
 * indistinguishable from measured data … a visual-regression test on the dashed segment is what keeps a future
 * styling change from silently reintroducing the bridge." (Owner decision 2026-10-26, item 11: screenshot baselines
 * against the e2e stub, no new package.)
 *
 * DETERMINISTIC BY CONSTRUCTION: the page is a demo-only fixture (`app/demo-visual/growth-map`, 404 outside demo
 * mode) that renders the real `GrowthMapChart` from a FIXED payload — the overview's own data moves with the
 * server clock every day. The browser clock is frozen, the viewport is fixed, the timezone and locale come from
 * playwright.config.ts, and the font is the self-hosted Geist (no network font), awaited before the capture.
 *
 * The fixture carries a two-day brand gap, competitors and the median, a work pin, the three configuration pins,
 * a cadence change and a scoring-version boundary, so one baseline guards every mark this story draws.
 *
 * ⚠ THE BASELINE IS DARWIN-ONLY (`*-chromium-darwin.png`). Font rasterisation differs per platform, so a Linux run
 * would find no baseline, and a tolerance wide enough to share one across platforms would hide a thin dashed segment —
 * the very thing this spec guards. CI does not run Playwright today (`.github/workflows/gates.yml`: "Not run here:
 * Playwright e2e"), so this is a local gate on the owner's machines. Adding e2e to CI must commit a Linux baseline
 * generated in the CI image in the same change.
 */
async function signInDemo(page: Page) {
  await page.goto("/onboarding/auth?mode=sign_in");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", "demo@nominara.test");
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await expect(page.getByRole("heading", { name: "Active projects" })).toBeVisible({ timeout: 60_000 });
}

test.describe("STORY-066 Growth Map visual regression", () => {
  test("STORY-066 scenario 5: a gap is drawn as a gap, and the configuration pins are low-emphasis", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.clock.setFixedTime(new Date("2026-10-26T12:00:00Z"));
    await signInDemo(page);
    await page.goto("/demo-visual/growth-map");
    const chart = page.getByTestId("growth-map-visual");
    await expect(chart.locator("canvas").first()).toBeVisible();
    await expect(chart.getByRole("button", { name: /^Configuration change:/ })).toHaveCount(3);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await expect(chart).toHaveScreenshot("growth-map-gap-and-markers.png", { animations: "disabled", caret: "hide" });
  });
});
