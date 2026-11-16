import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

/**
 * STORY-066 AC13 — "The payload meets its render budget from one request": the Growth Map draws within 300 ms of its
 * payload arriving (ui-ux-guidelines §11 "Growth Map render after payload"; edge-cases-and-slos SLO 7, p95 <= 300 ms).
 *
 * "After payload" is the commit that swaps the loading skeleton for the chart host (the query has resolved and React
 * has the data); "rendered" is the first uPlot canvas inside that host. Both are observed in the page by one
 * MutationObserver armed before navigation, the same in-page probe shape as story-085's 60 ms measure. The demo
 * backend runs in the browser, so the payload does not cross the network and the measure is the client's share.
 * The first visit only compiles the route and the uPlot chunk in the dev server; the measured visit is a reload.
 * The one-request half is asserted over the transport in tests/story-066-growth-map-one-request.test.tsx.
 */
test("STORY-066 AC13: the Growth Map renders within 300 ms of its payload", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/stripe-payments/overview");
  await expect(page.locator("#growth-map canvas").first()).toBeVisible({ timeout: 60_000 });

  await page.addInitScript(() => {
    const w = window as unknown as { gmPayloadAt?: number; gmRenderedAt?: number };
    const obs = new MutationObserver(() => {
      const section = document.querySelector("#growth-map");
      if (!section) return;
      if (w.gmPayloadAt === undefined && section.querySelector('[role="img"][aria-label^="Growth Map"]')) w.gmPayloadAt = performance.now();
      if (w.gmPayloadAt !== undefined && w.gmRenderedAt === undefined && section.querySelector('[role="img"] canvas')) {
        w.gmRenderedAt = performance.now();
        obs.disconnect();
      }
    });
    obs.observe(document, { childList: true, subtree: true });
  });
  await page.goto("/p/stripe-payments/overview");
  await page.waitForFunction(() => (window as unknown as { gmRenderedAt?: number }).gmRenderedAt !== undefined, undefined, { timeout: 60_000 });
  const { at, done } = await page.evaluate(() => {
    const w = window as unknown as { gmPayloadAt: number; gmRenderedAt: number };
    return { at: w.gmPayloadAt, done: w.gmRenderedAt };
  });
  console.info(`[STORY-066 AC13] growth map rendered ${(done - at).toFixed(1)} ms after its payload (budget 300 ms)`);
  expect(done - at).toBeLessThanOrEqual(300);
});
