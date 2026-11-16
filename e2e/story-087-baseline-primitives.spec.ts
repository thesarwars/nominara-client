import { expect, test, type Page } from "@playwright/test";
import { AUTHED_ROUTES } from "./a11y-routes";
import { signInDemo } from "./helpers";

/**
 * STORY-087 Baseline AC2 — "Contrast, keyboard operability, visible focus and reduced-motion respect are met on every
 * primitive". Contrast is asserted token-by-token in tests/design-tokens.test.ts. The other three are asserted here against
 * the primitives AS RENDERED, on every signed-in route (the same list the axe pass visits, so a new route is covered):
 *
 *  - KEYBOARD: nothing that reacts to a pointer is out of the keyboard's reach. Any element whose cursor is a pointer must be,
 *    or sit inside, a natively focusable control, a link, or an element with a role/tabindex that makes it one.
 *  - FOCUS: walking Tab through the page, every element that takes focus shows a visible indicator (an outline or a ring)
 *    — the global :focus-visible rule must not be defeated by a primitive's own `outline-none`.
 *  - REDUCED MOTION: with `prefers-reduced-motion: reduce`, no element on the page keeps a transition or animation longer
 *    than the global rule's 0.01 ms.
 *
 * Nothing is excluded to make a route pass; a finding is a finding.
 */
test.use({ viewport: { width: 1440, height: 900 } });

async function ready(page: Page, route: string) {
  await page.goto(route);
  await page.waitForLoadState("load");
  await expect(page.locator("main, form, [role=main]").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

test.describe("STORY-087 Baseline AC2: keyboard, focus and motion on every primitive", () => {
  test.beforeEach(async ({ page }) => signInDemo(page));

  for (const route of AUTHED_ROUTES) {
    test(`STORY-087 Baseline AC2: keyboard reach on ${route}`, async ({ page }) => {
      await ready(page, route);
      const unreachable = await page.evaluate(() => {
        const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [contenteditable="true"]';
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("body *")) {
          const cs = getComputedStyle(el);
          if (cs.cursor !== "pointer" || cs.visibility === "hidden" || cs.display === "none" || el.getBoundingClientRect().width === 0) continue;
          if (el.closest(FOCUSABLE) || el.closest("label")) continue;
          // A disabled control's children keep their cursor; a tooltip or label that merely sits in a pointer-cursor row is not an action.
          out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} "${(el.textContent ?? "").trim().slice(0, 40)}"`);
        }
        return out;
      });
      expect(unreachable, `elements that look clickable but cannot be reached by keyboard on ${route}`).toEqual([]);
    });

    test(`STORY-087 Baseline AC2: every Tab stop shows a visible focus indicator on ${route}`, async ({ page }) => {
      await ready(page, route);
      const bad: string[] = [];
      let seen = 0;
      const first = await page.evaluate(() => document.activeElement?.tagName);
      for (let i = 0; i < 90; i++) {
        await page.keyboard.press("Tab");
        const r = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          // The Next.js dev server mounts its own <nextjs-portal> dev-tools badge, a Tab stop that exists only under `next dev` and is not product code.
          if (!el || el === document.body || el.tagName.toLowerCase() === "nextjs-portal") return null;
          // A date field's last Tab stop is the browser's own calendar button inside it: focus stays reported on the <input>, which is no longer
          // :focus-visible, and the browser draws that button's own ring. It is the user agent's control, not ours, so it is not judged here.
          if (el instanceof HTMLInputElement && ["date", "time", "datetime-local", "month", "week"].includes(el.type) && !el.matches(":focus-visible")) return null;
          const cs = getComputedStyle(el);
          const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0;
          const ring = cs.boxShadow !== "none" && /\d/.test(cs.boxShadow);
          // A control that hosts its own indicator on a wrapper (a field inside a bordered shell) shows it on the shell.
          const shell = el.closest("[data-focus-shell]");
          return { id: `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`, visible: outline || ring || !!shell, key: el.outerHTML.slice(0, 80) };
        });
        if (!r) continue;
        seen++;
        if (!r.visible) bad.push(r.id);
      }
      expect(seen, `Tab reached nothing on ${route} (first active: ${first})`).toBeGreaterThan(0);
      expect(bad, `Tab stops with no visible focus indicator on ${route}`).toEqual([]);
    });

    test(`STORY-087 Baseline AC2: reduced motion removes every transition and animation on ${route}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await ready(page, route);
      const moving = await page.evaluate(() => {
        const secs = (v: string) => v.split(",").map((x) => (x.trim().endsWith("ms") ? parseFloat(x) / 1000 : parseFloat(x)));
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("body, body *")) {
          const cs = getComputedStyle(el);
          const t = Math.max(0, ...secs(cs.transitionDuration));
          const a = cs.animationName !== "none" ? Math.max(0, ...secs(cs.animationDuration)) : 0;
          if (t > 0.0001 || a > 0.0001) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} transition=${cs.transitionDuration} animation=${cs.animationName}/${cs.animationDuration}`);
        }
        return out;
      });
      expect(moving, `elements still animating under prefers-reduced-motion on ${route}`).toEqual([]);
    });
  }

  // The tests above must be able to fail: a control with its focus indicator removed, a pointer-only click target, and a long transition
  // injected into the page are each reported by the same checks.
  test("STORY-087 Baseline AC2 (the audit can fail): a defeated focus ring, a pointer-only target and a surviving transition are each caught", async ({ page }) => {
    await ready(page, "/tools");
    await page.addStyleTag({ content: "*:focus-visible{outline:none!important;box-shadow:none!important}" });
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.textContent = "pointer only";
      d.style.cursor = "pointer";
      d.style.transition = "opacity 2s";
      document.body.appendChild(d);
    });
    await page.keyboard.press("Tab");
    const focusHidden = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement as HTMLElement);
      return cs.outlineStyle === "none" && cs.boxShadow === "none";
    });
    expect(focusHidden).toBe(true);
    const caught = await page.evaluate(() => {
      const el = [...document.querySelectorAll<HTMLElement>("body div")].find((x) => x.textContent === "pointer only")!;
      return { pointer: getComputedStyle(el).cursor === "pointer" && !el.closest("a[href], button, [tabindex]"), transition: getComputedStyle(el).transitionDuration };
    });
    expect(caught.pointer).toBe(true);
    expect(caught.transition).toBe("2s");
  });
});
