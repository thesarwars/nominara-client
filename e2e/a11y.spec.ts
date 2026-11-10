import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { signInDemo } from "./helpers";
import { AUTHED_ROUTES, PORTAL_ROUTES, PUBLIC_ROUTES } from "./a11y-routes";

/**
 * STORY-087 scenario 20 / NFR-UI-01: the automated accessibility pass over every route. Serious and critical
 * violations (and any landmark violation) fail the build; nothing is excluded to make a route pass.
 *
 * Severity policy (default adopted, not yet confirmed by the owner: decisions item 4 covers the dependency and the every-route run, not the level): serious and critical block,
 * moderate and minor are recorded as test annotations so they are visible in every report instead of passing unseen. CI blocking
 * itself stays open until a working CI exists (STORY-087 status table).
 */
async function audit(page: Page, route: string, info: TestInfo) {
  await page.goto(route);
  // Signed-in pages hold a live event stream open, so "networkidle" never arrives; wait for the shell and then for every skeleton to resolve.
  await page.waitForLoadState("load");
  await expect(page.locator("main, form, [role=main]").first()).toBeVisible({ timeout: 30_000 });
  // Skeletons are not the final surface: wait until nothing in the page is still loading.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  // A control that was disabled while its data loaded eases back to its enabled colours over the transition; axe samples the in-between colour. Wait for running transitions to end, not for a fixed time.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  // Serious and critical block. So do the landmark rules at any impact: a nested or duplicate <main> is "moderate" and would otherwise pass unseen.
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical" || v.id.startsWith("landmark-"));
  for (const v of violations.filter((x) => !blocking.includes(x))) {
    info.annotations.push({ type: `axe-${v.impact ?? "unrated"}`, description: `${v.id} on ${route}: ${v.nodes.length} node(s)` });
  }
  expect(
    blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} :: ${n.html.slice(0, 110)}`) })),
    `axe violations on ${route}`,
  ).toEqual([]);
}

test.describe("STORY-087 scenario 20: accessibility pass on every route (NFR-UI-01)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const route of PUBLIC_ROUTES) test(`STORY-087 scenario 20: axe on ${route} (signed out)`, async ({ page }, info) => audit(page, route, info));
  for (const route of PORTAL_ROUTES) test(`STORY-087 scenario 20: axe on the portal gate`, async ({ page }, info) => audit(page, route, info));

  test.describe("signed in", () => {
    test.beforeEach(async ({ page }) => signInDemo(page));
    for (const route of AUTHED_ROUTES) test(`STORY-087 scenario 20: axe on ${route}`, async ({ page }, info) => audit(page, route, info));
  });
});
