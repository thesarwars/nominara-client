import { expect, test, type Page } from "@playwright/test";
import { uniqueEmail } from "./helpers";

/**
 * STORY-086: the shell in a real browser: what jsdom cannot see (layout, breakpoints, the router's mount/unmount,
 * a reload). The per-region behaviour is in tests/shell-*.test.tsx; each test here carries its scenario number.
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

const SECTION_KEYS = ["overview", "prompts", "competitors", "sources", "geo", "aux", "plan", "attribution", "reports"] as const;
const SECTION_LABELS = ["Overview", "Prompts", "Competitors", "Sources", "GEO Insights", "AUX", "Action Plan", "Attribution", "Reports"];
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Workspace" }).first();
const sectionBar = (page: Page) => page.getByRole("navigation", { name: "Project sections" });

test.describe("STORY-086 shell", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInDemo(page);
  });

  test("STORY-086 scenario 1: the sidebar is on every authenticated route and offers the same workspace projects on each", async ({ page }) => {
    const seen = new Set<string>();
    for (const route of ["/", "/tools", "/action-items", "/settings/billing", "/p/stripe-payments/overview", "/p/stripe-payments/reports"]) {
      await page.goto(route);
      await expect(sidebar(page)).toBeVisible();
      await expect(sidebar(page).getByRole("link", { name: /Command Center/ })).toBeVisible();
      await expect(sidebar(page).locator('a[href^="/p/"]')).toHaveCount(3, { timeout: 30_000 });
      const projects = await sidebar(page).locator('a[href^="/p/"]').evaluateAll((as) => as.map((a) => (a.textContent ?? "").replace(/[\d.—]+$/, "").trim()).sort());
      seen.add(JSON.stringify(projects));
    }
    expect(seen.size).toBe(1);
  });

  test("STORY-086 scenario 2: the section bar mounts under a project and unmounts entirely on return to a workspace route", async ({ page }) => {
    await page.goto("/");
    await expect(sectionBar(page)).toHaveCount(0);
    // A client-side navigation (no reload), so a leftover layout would persist rather than be rebuilt.
    await sidebar(page).locator('a[href^="/p/"]').first().click();
    // A client-side navigation to a route the dev server has not compiled yet waits on that compile: same 60 s budget the other waits here use.
    await expect(page).toHaveURL(/\/p\//, { timeout: 60_000 });
    await expect(sectionBar(page)).toBeVisible();
    await sidebar(page).getByRole("link", { name: /Command Center/ }).click();
    await expect(page).toHaveURL(/^[^?#]*\/(\?.*)?$/, { timeout: 60_000 });
    await expect(sectionBar(page)).toHaveCount(0);
    await expect(page.getByText("Filters apply to every section")).toHaveCount(0);
    await sidebar(page).getByRole("link", { name: /Tools/ }).click();
    await expect(sectionBar(page)).toHaveCount(0);
  });

  test("STORY-086 scenario 3: the section bar holds the nine sections in the fixed order", async ({ page }) => {
    await page.goto("/p/stripe-payments/overview");
    await expect(sectionBar(page)).toBeVisible();
    const labels = await sectionBar(page).locator("> *").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\s*·.*$/, "").trim()));
    expect(labels).toEqual(SECTION_LABELS);
  });

  test("STORY-086 scenario 4: icon rail below 1280 px, drawer below 900 px", async ({ page }) => {
    await page.goto("/");
    const aside = page.locator("aside").first();
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(aside).toBeVisible();
    expect((await aside.boundingBox())!.width).toBeCloseTo(248, 0);
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect.poll(async () => (await aside.boundingBox())?.width).toBeCloseTo(64, 0);
    // Rail: labels are visually hidden but still reachable by name.
    await expect(sidebar(page).getByRole("link", { name: /Command Center/ })).toBeVisible();
    await page.setViewportSize({ width: 800, height: 900 });
    await expect(aside).toBeHidden();
    const open = page.getByRole("button", { name: "Open navigation" });
    await expect(open).toBeVisible();
    await open.click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect(drawer).toBeVisible();
    expect((await drawer.boundingBox())!.width).toBeCloseTo(280, 0);
    await expect(drawer.getByRole("link", { name: /Command Center/ })).toBeVisible();
  });

  test("STORY-086 scenario 8: reloading any section reproduces the exact view, even with this browser's memory gone", async ({ page }) => {
    for (const key of SECTION_KEYS) {
      await page.goto(`/p/stripe-payments/${key}?tf=7d&engines=gemini`);
      await expect(page.getByRole("button", { name: /Last 7 days/ })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("button", { name: /Engines: 1/ })).toBeVisible();
      // The recipient of a shared link has no local memory: the URL alone must carry the view.
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await expect(page).toHaveURL(/tf=7d/);
      await expect(page).toHaveURL(/engines=gemini/);
      await expect(page.getByRole("button", { name: /Last 7 days/ })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("button", { name: /Engines: 1/ })).toBeVisible();
      await expect(sectionBar(page).getByRole("link", { name: SECTION_LABELS[SECTION_KEYS.indexOf(key)]!, exact: true }).first()).toHaveAttribute("href", new RegExp(`/p/stripe-payments/${key}\\?.*tf=7d.*engines=gemini|/p/stripe-payments/${key}\\?.*engines=gemini.*tf=7d`));
    }
  });

  test("STORY-086 scenario 9: changing one filter updates the URL once and the view, with one request wave", async ({ page }) => {
    await page.goto("/p/stripe-payments/overview?tf=30d");
    await expect(page.getByText("Blended")).toBeVisible({ timeout: 60_000 });
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.headers()["next-action"]) posts.push(r.postData() ?? "");
    });
    await page.getByRole("button", { name: /Last 30 days/ }).click();
    await page.getByRole("menuitem", { name: /Last 7 days/ }).click();
    await expect(page).toHaveURL(/tf=7d/);
    await expect(page.getByRole("button", { name: /Last 7 days/ })).toBeVisible();
    // The realtime stream keeps the page from ever being "network idle": wait until the request count holds still instead.
    let last = -1;
    await expect.poll(async () => { const n = posts.length; const still = n === last; last = n; await page.waitForTimeout(700); return still && n > 0; }, { timeout: 30_000 }).toBe(true);
    // Scorecards and the Growth Map: two payloads, each once. (The unit test pins the exact per-payload count.)
    // Count only the payloads that carry the filter: an unrelated stale-query refetch (the polling fallback) is not a
    // second wave, but a duplicated filtered fetch still is.
    expect(posts.filter((b) => b.includes('"timeframe":"7d"')).length).toBe(2);
  });

  test("STORY-086 Nav AC9: the main canvas is at most 1600 px wide with 24 px gutters", async ({ page }) => {
    await page.setViewportSize({ width: 2200, height: 1000 });
    for (const route of ["/", "/tools", "/action-items", "/p/stripe-payments/overview"]) {
      await page.goto(route);
      // Re-resolve the canvas on every attempt: a skeleton canvas is swapped for the real one when the route's data lands, and
      // measuring a node that has just been detached reads "" for every property (the assertion below is unchanged).
      const measure = () =>
        page.locator('[class*="max-w-page"]').first().evaluate((el) => {
          const cs = getComputedStyle(el);
          return { width: el.getBoundingClientRect().width, max: cs.maxWidth, padL: cs.paddingLeft, padR: cs.paddingRight };
        });
      await expect(page.locator('[class*="max-w-page"]').first()).toBeVisible({ timeout: 60_000 });
      await expect.poll(measure, { message: route, timeout: 15_000 }).toMatchObject({ max: "1600px", padL: "24px", padR: "24px" });
      const m = await measure();
      expect(m.width, route).toBeLessThanOrEqual(1600);
    }
  });
});

test("STORY-086 scenario 6: a zero-project plan gets the tools-first shell: no Projects, no Action Items", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/onboarding/auth?mode=sign_up");
  await page.waitForLoadState("networkidle");
  await page.fill("#otp-email", uniqueEmail("zero"));
  await page.click("text=Email me a sign-in code");
  await page.fill("#otp-code", "12345678");
  await page.click("button:has-text('Continue')");
  await page.waitForURL("**/onboarding/persona");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Skip — use mixed defaults" }).click();
  await page.waitForURL("**/onboarding/workspace");
  await page.waitForLoadState("networkidle");
  await page.fill("#ws-name", "E2E Free Workspace");
  await page.locator("label", { hasText: /^Free/ }).first().click();
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/onboarding/workspace"), { timeout: 60_000 });
  await page.goto("/");
  await expect(page).toHaveURL(/\/tools/, { timeout: 60_000 });
  await expect(sidebar(page).getByRole("link", { name: /Tools/ })).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: /Action Items/ })).toHaveCount(0);
  await expect(sidebar(page).getByText("Projects", { exact: true })).toHaveCount(0);
});
