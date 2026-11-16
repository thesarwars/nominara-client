import { expect, test } from "@playwright/test";
import { signInDemo } from "./helpers";

/**
 * STORY-066 AC13 — "The payload meets its render budget from one request": the Growth Map draws within 300 ms of its
 * payload arriving (ui-ux-guidelines §11 "Growth Map render after payload"; edge-cases-and-slos SLO 7, p95 <= 300 ms).
 *
 * The product marks two instants on the User Timing timeline: "nm:growth-map:payload" the moment the growth-map query's
 * fetch resolves (before React sees the data), and "nm:growth-map:rendered" right after uPlot has drawn the chart. The
 * measure is rendered - payload, so it includes the commit, the lazy uPlot chunk and the draw. (An earlier version
 * timed two DOM mutations that can land in one commit, which made the delta ~0 and the assertion unfailable.)
 * The demo backend runs in the browser, so the payload does not cross the network and the measure is the client's share.
 * The first visit only compiles the route and the uPlot chunk in the dev server; the measured visit is a reload.
 * The one-request half is asserted over the transport in tests/story-066-growth-map-one-request.test.tsx.
 */
test("STORY-066 AC13: the Growth Map renders within 300 ms of its payload", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/p/stripe-payments/overview");
  await expect(page.locator("#growth-map canvas").first()).toBeVisible({ timeout: 60_000 });

  await page.reload();
  await page.waitForFunction(() => performance.getEntriesByName("nm:growth-map:rendered").length > 0, undefined, { timeout: 60_000 });
  const { at, done } = await page.evaluate(() => ({
    at: performance.getEntriesByName("nm:growth-map:payload")[0]?.startTime ?? Number.NaN,
    done: performance.getEntriesByName("nm:growth-map:rendered")[0]!.startTime,
  }));
  expect(Number.isFinite(at), "the payload mark must exist").toBe(true);
  console.info(`[STORY-066 AC13] growth map rendered ${(done - at).toFixed(1)} ms after its payload (budget 300 ms)`);
  expect(done - at).toBeLessThanOrEqual(300);
});
