import { expect, test } from "@playwright/test";
import { AUTHED_ROUTES, PUBLIC_ROUTES } from "./a11y-routes";
import { signInDemo } from "./helpers";

/** STORY-087: tokens are runtime custom properties, fonts are self-hosted, density persists. */

test.describe("STORY-087 scenario 1 / Tokens AC1 (owner decision 5): re-theming is a data change, never a build", () => {
  test("STORY-087 scenario 1: changing the token values re-themes the live page with no reload and no rebuild", async ({ page }) => {
    await page.goto("/sign-in");
    await page.waitForLoadState("networkidle");
    // A probe wearing the COMPILED utility `bg-primary` (the class the primary action uses): if the utility had the colour baked in at build time it would not follow the property.
    await page.evaluate(() => {
      const el = document.createElement("i");
      (window as unknown as { __noReload: boolean }).__noReload = true;
      el.id = "theme-probe";
      el.className = "bg-primary";
      document.body.appendChild(el);
    });
    const fill = () => page.evaluate(() => getComputedStyle(document.getElementById("theme-probe")!).backgroundColor);
    const probe = (sel: string, prop: string) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s!)!).getPropertyValue(p!), [sel, prop] as const);
    const before = { fill: await fill(), canvas: await probe("body", "background-color") };

    // What a stored theme does at render time: set the custom properties. Nothing is recompiled and the page is not reloaded.
    await page.evaluate(() => {
      const root = document.documentElement.style;
      root.setProperty("--n-primary", "rgb(200, 10, 20)");
      root.setProperty("--n-canvas", "rgb(10, 20, 30)");
    });
    const after = { fill: await fill(), canvas: await probe("body", "background-color") };
    expect(before.fill).not.toBe("rgb(200, 10, 20)");
    expect(after.fill).toBe("rgb(200, 10, 20)");
    expect(after.canvas).toBe("rgb(10, 20, 30)");
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), "the document was not reloaded").toBe(true);
  });

  test("STORY-087 scenario 1: the operator app ships the platform default theme; no dark scheme is applied", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/sign-in");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const canvas = await page.evaluate(() => {
      const el = document.createElement("i");
      el.style.color = getComputedStyle(document.documentElement).getPropertyValue("--n-canvas");
      document.body.appendChild(el);
      const c = getComputedStyle(el).color;
      el.remove();
      return c;
    });
    expect(bg).toBe(canvas);
  });
});

test.describe("STORY-087 scenario 4 / Tokens AC4: fonts are self-hosted", () => {
  test("STORY-087 scenario 4: every font the page loads comes from the app's own origin", async ({ page }) => {
    const fonts: string[] = [];
    const foreign: string[] = [];
    const origin = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000").origin;
    page.on("request", (r) => {
      if (!r.url().startsWith(origin) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) foreign.push(r.url());
      if (r.resourceType() === "font" || /\.(woff2?|ttf|otf)(\?|$)/.test(r.url())) fonts.push(r.url());
    });
    await page.goto("/sign-in");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    expect(fonts.length, "the self-hosted font file was requested").toBeGreaterThan(0);
    expect(fonts.filter((u) => !u.startsWith(origin))).toEqual([]);
    expect(foreign, "no third-party origin is contacted").toEqual([]);
  });
});

test.describe("STORY-087 scenario 4 / Tokens AC4 (batch 15): no route contacts a third-party origin", () => {
  // The sign-in test above is one page. The portal CSP forbids third-party origins, so the claim is about every route the axe pass visits: nothing a page requests
  // (a font, a script, an image, a fetch) leaves the app's own origin, and a font is requested and served from it.
  test("STORY-087 scenario 4: every public and signed-in route requests only its own origin (data: and blob: aside), and the fonts it loads are its own", async ({ page }) => {
    test.setTimeout(600_000);
    const origin = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000").origin;
    const foreign: string[] = [];
    const fonts: string[] = [];
    let route = "";
    page.on("request", (r) => {
      const u = r.url();
      if (r.resourceType() === "font" || /\.(woff2?|ttf|otf)(\?|$)/.test(u)) fonts.push(u);
      if (!u.startsWith(origin) && !u.startsWith("data:") && !u.startsWith("blob:")) foreign.push(`${route} -> ${u}`);
    });
    const visit = async (path: string) => {
      route = path;
      // Not `networkidle`: some signed-in routes hold a live connection open for ever, which is not "idle" and not a reason to fail. Load, then let late requests land.
      await page.goto(path, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1_000);
    };
    for (const path of PUBLIC_ROUTES) await visit(path);
    await signInDemo(page);
    for (const path of AUTHED_ROUTES) await visit(path);
    expect(fonts.length, "a self-hosted font file was requested").toBeGreaterThan(0);
    expect(fonts.filter((u) => !u.startsWith(origin))).toEqual([]);
    expect(foreign, "no route contacts a third-party origin").toEqual([]);
  });
});

test.describe("STORY-087 scenario 5 / Tokens AC5: density", () => {
  test("STORY-087 scenario 5: the task list is compact by default and the operator's choice survives a reload", async ({ page }) => {
    await signInDemo(page);
    await page.goto("/action-items");
    const list = page.locator("ul[data-density]").first();
    await expect(list).toHaveAttribute("data-density", "compact", { timeout: 30_000 });
    await page.getByRole("button", { name: "comfortable" }).first().click();
    await expect(list).toHaveAttribute("data-density", "comfortable");
    await page.reload();
    await expect(page.locator("ul[data-density]").first()).toHaveAttribute("data-density", "comfortable", { timeout: 30_000 });
    await page.getByRole("button", { name: "compact" }).first().click();
  });

  test("STORY-087 scenario 5: the prompt matrix is compact by default", async ({ page }) => {
    await signInDemo(page);
    await page.goto("/p/hubspot-crm/prompts");
    await expect(page.getByRole("table", { name: "Prompt matrix" })).toHaveAttribute("data-density", "compact", { timeout: 30_000 });
  });
});
