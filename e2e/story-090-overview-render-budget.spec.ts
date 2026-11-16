import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

/**
 * STORY-090 AC15 — "Rendered on canvas from one payload, inside the documented render budget": the Overview's Growth Map
 * draws within 300 ms of its payload (ui-ux-guidelines §11 "Growth Map render after payload"; SLO 7, p95 <= 300 ms).
 *
 * It uses the product's own User Timing marks (nm:growth-map:payload, set when the query's fetch resolves; nm:growth-map:rendered,
 * set after uPlot has drawn), the same instrumentation as STORY-066 AC13, but at the LARGEST documented window (90 d) so the
 * point count is the biggest the screen draws, and across the Overview's own route rather than the chart in isolation.
 * Marks are cleared before the measured navigation's own, so a leftover from the warm-up visit cannot satisfy the wait:
 * the measured visit is a full reload and the marks belong to it. The measure must be positive (rendered after payload) — a
 * measure of zero or less means the instrumentation is not on the draw path and the assertion would be unfailable.
 * The demo backend runs in the browser, so this is the client's share of the budget, not network time.
 */
test("STORY-090 AC15: the Overview Growth Map at 90 days renders within 300 ms of its payload", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/stripe-payments/overview?tf=90d");
  await expect(page.locator("#growth-map canvas").first()).toBeVisible({ timeout: 60_000 }); // warm the route and the uPlot chunk

  await page.reload();
  await page.waitForFunction(() => performance.getEntriesByName("nm:growth-map:rendered").length > 0, undefined, { timeout: 60_000 });
  const { at, done } = await page.evaluate(() => ({
    at: performance.getEntriesByName("nm:growth-map:payload").at(-1)?.startTime ?? Number.NaN,
    done: performance.getEntriesByName("nm:growth-map:rendered").at(-1)!.startTime,
  }));
  expect(Number.isFinite(at), "the payload mark must exist").toBe(true);
  expect(done - at, "rendered must come after payload, or the marks are not on the draw path").toBeGreaterThan(0);
  console.info(`[STORY-090 AC15] growth map rendered ${(done - at).toFixed(1)} ms after its payload at 90 d (budget 300 ms)`);
  expect(done - at).toBeLessThanOrEqual(300);
});
