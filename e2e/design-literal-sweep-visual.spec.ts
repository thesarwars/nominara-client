import { expect, test, type Page } from "@playwright/test";
import { signInDemo } from "./helpers";
import { AUTHED_ROUTES, PORTAL_ROUTES, PUBLIC_ROUTES } from "./a11y-routes";

/**
 * STORY-087b hazard test: the literal sweep (arbitrary text-[13px], max-w-[1600px], inline padding -> tokens) must change NOTHING
 * the user sees. This takes a full-page screenshot of every route the axe pass visits and compares it pixel-exact
 * (maxDiffPixels 0 and Playwright's default per-pixel colour threshold, exactly what the STORY-066 growth-map spec uses; a per-pixel threshold of 0 was tried first and fails on 1-3 anti-aliasing pixels that differ between two captures of the SAME unchanged build, whereas a sweep error moves thousands).
 *
 * The baselines were generated from UNCHANGED main before any component was touched. A sweep commit that moves a pixel fails here;
 * regenerating a baseline to make it pass defeats the test, so do not.
 *
 * Determinism follows STORY-066 (growth-map-visual.spec.ts): frozen browser clock, fixed viewport, timezone and locale from
 * playwright.config.ts, the self-hosted Geist awaited before the capture, animations disabled, caret hidden, and the dev-server indicator badge hidden. Every skeleton must
 * have resolved (no aria-busy) before the shot, so a loading placeholder is never baked in.
 *
 * DARWIN-ONLY baselines (`*-chromium-darwin.png`), for the same reason as STORY-066: font rasterisation differs per platform and
 * CI does not run Playwright today.
 */
async function settle(page: Page, route: string, signedIn = false) {
  await page.goto(route);
  await page.waitForLoadState("load");
  await expect(page.locator("main, form, [role=main]").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  // A route that redirects (/settings -> /settings/workspace) shows <main> before it lands: wait until the URL has stopped changing.
  let url = "";
  await expect.poll(async () => { const prev = url; url = page.url(); await page.waitForTimeout(400); return prev === url; }, { timeout: 15_000 }).toBe(true);
  // Signed-in shells list the projects in the sidebar from a separate request: the capture must not run before it lands.
  if (signedIn) await expect(page.getByRole("navigation").getByText("Stripe Payments").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // The `next dev` indicator badge (bottom-left) animates and is not part of the app: hide it so only the app's own pixels are compared.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
}

const name = (route: string) => route.replace(/^\/+/, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/-+$/, "") || "home";
/**
 * What the demo server derives from ITS wall clock (the seed and the series use Date.now() there, and page.clock only freezes the
 * browser), so the same build renders a different minute or a different last sparkline point after a server restart:
 * every time of day and month-day in the text (rewritten to 00:00 in the DOM by pinVolatileText: the minute's glyph widths change the element's own width and move the text after it, so a mask would not hold), the one row's "last active" date on the team page, and the sparkline strokes.
 * The sparkline and the one team cell are masked (a flat box, layout untouched, so their size and position are still compared).
 */
function volatile(page: Page, route: string) {
  const masks = [
    page.locator('[role="img"][aria-label*=" over "]'),
  ];
  if (route === "/settings/team") masks.push(page.locator("tr", { hasText: "(you)" }).locator("td").last());
  return masks;
}
/**
 * Installed before any page script runs: a MutationObserver keeps the volatile text pinned for the whole life of the page, because the
 * lists that carry it render after the shell settles and re-render on refetch, so a one-off rewrite before the capture would miss them.
 * Time-of-day text becomes 00:00 and a month-day becomes "Mon 00" (see volatile above; a date derived from the server's now flips at local midnight). The credit chip's number comes from the demo wallet, which other specs in a full
 * run debit (shared server state), so it is pinned to the baseline's figure. The chip's own type, padding and colour are still compared.
 */
async function pinVolatileText(page: Page) {
  await page.addInitScript(() => {
    const TIME = /\b\d{1,2}:\d{2}\b/g;
    const DAY = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/g;
    const pin = () => {
      const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const next = (n.textContent ?? "").replace(TIME, "00:00").replace(DAY, "$1 00");
        if (next !== n.textContent) n.textContent = next;
      }
      const chip = document.querySelector('header a[href="/settings/billing"]');
      const digits = chip && [...chip.childNodes].find((c) => c.nodeType === 3 && /^[\d,]+$/.test(c.textContent ?? ""));
      if (digits && digits.textContent !== "1,462") digits.textContent = "1,462";
    };
    new MutationObserver(pin).observe(document, { subtree: true, childList: true, characterData: true });
  });
}
const shot = { fullPage: true, animations: "disabled", caret: "hide", maxDiffPixels: 0 } as const;

test.describe("STORY-087b: the literal sweep changes no rendered pixel", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-10-26T12:00:00Z"));
    await pinVolatileText(page);
  });

  for (const route of PUBLIC_ROUTES) {
    test(`STORY-087b Tokens AC2: pixel-identical ${route} (signed out)`, async ({ page }) => {
      await settle(page, route);
      await expect(page).toHaveScreenshot(`public-${name(route)}.png`, shot);
    });
  }
  for (const route of PORTAL_ROUTES) {
    test("STORY-087b Tokens AC2: pixel-identical portal gate", async ({ page }) => {
      await settle(page, route);
      await expect(page).toHaveScreenshot("portal-gate.png", shot);
    });
  }

  test.describe("signed in", () => {
    test.beforeEach(async ({ page }) => signInDemo(page));
    for (const route of AUTHED_ROUTES) {
      test(`STORY-087b Tokens AC2: pixel-identical ${route}`, async ({ page }) => {
        await settle(page, route, !route.startsWith("/onboarding"));
        await expect(page).toHaveScreenshot(`app-${name(route)}.png`, { ...shot, mask: volatile(page, route) });
      });
    }
  });
});
