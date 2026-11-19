import { expect, test } from "@playwright/test";
import { uniqueEmail } from "./helpers";
import { FIRST_CELL_MARK, FIRST_CELL_OBJECTIVE_MS, FIRST_RESULTS_MARK } from "../lib/onboarding/first-cell";

/**
 * STORY-088 (live progress) / FR-ONB-05 — "the first parsed cell renders within 90 s p50". Onboarding step 5 marks its appearance
 * and the first render showing a captured answer (lib/onboarding/first-cell.ts); the measure is the difference of the two marks.
 * The demo backend plays a first run (it starts after a short delay and fills over about half a minute), so this measures the whole
 * path the client owns: run.progress event -> query cache -> the panel painting "1 of N answers captured". It is ONE sample against a
 * p50 objective: it fails if the first cell takes longer than the objective, and it fails if the mark never arrives. The population
 * figure needs real telemetry on a real engine and is not claimed here.
 */
test("STORY-088: the first parsed cell renders within the 90 s objective of the first-results panel appearing", async ({ page }) => {
  await page.goto("/onboarding/auth?mode=sign_up");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", uniqueEmail("firstcell"));
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await page.waitForURL("**/onboarding/persona");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  await page.fill("#ws-name", `E2E FirstCell ${Date.now()}`);
  await page.click("label:has-text('$129/mo')");
  await page.getByRole("button", { name: "Create workspace on Growth" }).click();
  await page.waitForURL("**/settings/plan?checkout=success");
  await expect(page.getByText(/Your plan is updated/)).toBeVisible({ timeout: 30_000 });
  await page.goto("/onboarding/project");
  await page.waitForLoadState("networkidle");
  await page.fill("#p-url", "https://example.org");
  await page.locator("#p-url").blur();
  await expect(page.getByText(/Suggested category/)).toBeVisible();
  await page.getByRole("button", { name: "Create project — free" }).click();
  await expect(page.getByText(/Step 5 of 5/)).toBeVisible({ timeout: 60_000 });

  await page.waitForFunction((m) => performance.getEntriesByName(m).length > 0, FIRST_CELL_MARK, { timeout: FIRST_CELL_OBJECTIVE_MS + 30_000 });
  const { start, cell } = await page.evaluate(([a, b]) => ({ start: performance.getEntriesByName(a!).at(-1)?.startTime ?? Number.NaN, cell: performance.getEntriesByName(b!).at(-1)!.startTime }), [FIRST_RESULTS_MARK, FIRST_CELL_MARK]);
  expect(Number.isFinite(start), "the panel mark must exist").toBe(true);
  expect(cell - start, "the first cell cannot precede the panel").toBeGreaterThanOrEqual(0);
  console.info(`[STORY-088] first parsed cell ${((cell - start) / 1000).toFixed(1)} s after the first-results panel appeared (objective ${FIRST_CELL_OBJECTIVE_MS / 1000} s p50)`);
  await expect(page.getByText(/\d+ of \d+ answers captured/)).toBeVisible();
  expect(cell - start).toBeLessThanOrEqual(FIRST_CELL_OBJECTIVE_MS);
});
