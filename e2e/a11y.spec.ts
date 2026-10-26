import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { AUTHED_ROUTES, PORTAL_ROUTES, PUBLIC_ROUTES } from "./a11y-routes";

/**
 * STORY-087 scenario 20 / NFR-UI-01: the automated accessibility pass over every route. Serious and critical
 * violations fail the build; nothing is excluded to make a route pass.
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

async function audit(page: Page, route: string) {
  await page.goto(route);
  // Signed-in pages hold a live event stream open, so "networkidle" never arrives; wait for the shell and then for every skeleton to resolve.
  await page.waitForLoadState("load");
  await expect(page.locator("main, form, [role=main]").first()).toBeVisible({ timeout: 30_000 });
  // Skeletons are not the final surface: wait until nothing in the page is still loading.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} :: ${n.html.slice(0, 110)}`) })),
    `axe violations on ${route}`,
  ).toEqual([]);
}

test.describe("STORY-087 scenario 20: accessibility pass on every route (NFR-UI-01)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const route of PUBLIC_ROUTES) test(`STORY-087 scenario 20: axe on ${route} (signed out)`, async ({ page }) => audit(page, route));
  for (const route of PORTAL_ROUTES) test(`STORY-087 scenario 20: axe on the portal gate`, async ({ page }) => audit(page, route));

  test.describe("signed in", () => {
    test.beforeEach(async ({ page }) => signInDemo(page));
    for (const route of AUTHED_ROUTES) test(`STORY-087 scenario 20: axe on ${route}`, async ({ page }) => audit(page, route));
  });
});
