import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page, type Request } from "@playwright/test";
import { signInDemo } from "./helpers";

/** A valid 1x1 PNG: the agency logo the portal must serve as a data: URL. */
const LOGO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/**
 * Builds an entitled workspace's share link in the demo: brand hidden, logo uploaded, then a password link. Returns the path.
 * The reader is a fresh browser context with no product cookies, as an agency's client would be.
 */
async function entitledLink(owner: Page, extraSections: string[] = []): Promise<string> {
  await signInDemo(owner);
  await owner.goto("/settings/whitelabel");
  // Work on the seeded theme by name, not "whichever is the default now": the brand-theme spec briefly makes another theme the default while this one runs.
  await owner.getByRole("button", { name: /^Apex default/ }).click();
  await owner.getByLabel("Logo file", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: LOGO });
  // Wait for the success toast itself (exact: the empty slot reads "No logo uploaded"): leaving the page first aborts the upload in flight.
  await expect(owner.getByText("Logo uploaded", { exact: true })).toBeVisible();
  await expect(owner.locator("p[role=alert]")).toHaveCount(0);
  const hide = owner.getByLabel(/Hide Nominara branding/);
  if (!(await hide.isChecked())) await hide.check();
  // The logo uploads save immediately; Save is enabled only when the brand toggle was a change.
  const save = owner.getByRole("button", { name: "Save theme" });
  if (await save.isEnabled()) await save.click();
  await expect(save).toBeDisabled();
  await expect(hide).toBeChecked();
  await owner.goto("/p/hubspot-crm/reports");
  await owner.getByRole("button", { name: "Share link" }).click();
  for (const name of extraSections) await owner.getByRole("checkbox", { name, exact: true }).check();
  await owner.getByLabel("Theme", { exact: true }).selectOption({ label: "Apex default" }); // pinned: a link on the workspace default follows that default as it changes
  await owner.getByPlaceholder("8+ characters").fill("correct-horse");
  await owner.getByRole("button", { name: "Create link" }).click();
  await expect(owner.getByText("Share link created")).toBeVisible();
  const url = await owner.getByRole("textbox", { name: "Share link", exact: true }).inputValue();
  return new URL(url).pathname;
}

/** The tabs this link actually shares (the token's scope decides; a tab not shared has no button). */
async function sharedTabs(page: Page): Promise<string[]> {
  const names = (await page.locator("nav button").allTextContents()).map((t) => t.trim());
  expect(names.length).toBeGreaterThan(1);
  return names;
}

async function reader(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  return { ctx, page: await ctx.newPage() };
}
async function openReport(page: Page, path: string) {
  await page.goto(path);
  await page.getByLabel("Password").fill("correct-horse");
  await page.getByRole("button", { name: "View report" }).click();
  await expect(page.getByText("read-only view")).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
}

test.describe("STORY-099: the client portal", () => {
  test.describe.configure({ mode: "serial" });
  let path = "";
  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext();
    path = await entitledLink(await ctx.newPage());
    await ctx.close();
  });

  test("STORY-099 s6: the pre-authentication response carries no data", async ({ browser }) => {
    const { ctx, page } = await reader(browser);
    const res = await page.request.get(path);
    const html = await res.text();
    for (const leak of ["HubSpot", "Visibility", "read-only view", "Data through", "Apex"]) expect(html).not.toContain(leak);
    await ctx.close();
  });

  test("STORY-099 s7: an entitled workspace's portal is themed, shows its own logo, and makes zero platform asset requests", async ({ browser }) => {
    const { ctx, page } = await reader(browser);
    const requests: Request[] = [];
    page.on("request", (r) => requests.push(r));
    const origin = new URL(page.url() === "about:blank" ? "http://localhost" : page.url()).origin;
    await openReport(page, path);
    await expect(page.getByRole("img", { name: "Apex Marketing Group" })).toHaveAttribute("src", /^data:image\/png;base64,/);
    await expect(page.getByText(/Measured by Nominara/i)).toHaveCount(0);
    await expect(page).toHaveTitle(/^((?!nominara).)*$/i);
    const base = new URL(page.url()).origin || origin;
    // Every request is the portal's own: the document, its framework chunks and fonts, the cookie mint, the reads (server actions on the page URL) and the telemetry beat.
    const stray = requests.filter((r) => {
      const u = new URL(r.url());
      if (u.protocol === "data:") return false;
      // The dev server's own overlay (Next DevTools) loads this font from the portal origin. It exists only under `next dev`
      // (next/dist/next-devtools/server/font), never in a build: e2e/portal-build s7 runs the SHIPPED portal and asserts none is requested.
      // This one exact path is the only exemption; any other asset outside /_next/ still fails.
      if (u.origin === base && u.pathname === "/__nextjs_font/geist-latin.woff2") return false;
      if (u.origin !== base) return true;
      return !(u.pathname === path || u.pathname.startsWith("/_next/") || u.pathname.startsWith("/api/auth/portal-"));
    });
    expect(stray.map((r) => r.url())).toEqual([]);
    expect(requests.filter((r) => r.resourceType() === "image").map((r) => r.url())).toEqual([]);
    await ctx.close();
  });

  test("STORY-099 s9: headline metrics, the trend with milestones, completed work and open priorities all render", async ({ browser }) => {
    const { ctx, page } = await reader(browser);
    await openReport(page, path);
    for (const k of ["Visibility", "Sentiment", "Citations"]) await expect(page.getByText(k, { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Visibility over time")).toBeVisible();
    await page.getByRole("button", { name: "Work done" }).click();
    await expect(page.getByText(/Completed this period/)).toBeVisible();
    await expect(page.getByText(/Open priorities/)).toBeVisible();
    await ctx.close();
  });

  test("STORY-099 s10: the data-through date and the methodology note are present on every tab", async ({ browser }) => {
    const { ctx, page } = await reader(browser);
    await openReport(page, path);
    for (const tab of await sharedTabs(page)) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await expect(page.getByRole("contentinfo", { name: "Methodology" })).toContainText(/Data through/);
    }
    await ctx.close();
  });

  test("STORY-099 decision 83c: the Sources tab lists the cited domains from GET /v1/portal/sources", async ({ browser }) => {
    const owner = await browser.newContext();
    const sourcesPath = await entitledLink(await owner.newPage(), ["Sources"]);
    await owner.close();
    const { ctx, page } = await reader(browser);
    await openReport(page, sourcesPath);
    await page.getByRole("button", { name: "Sources", exact: true }).click();
    await expect(page.getByRole("table", { name: "Sources cited by AI engines" })).toBeVisible();
    await expect(page.getByRole("rowheader", { name: "reddit.com" })).toBeVisible();
    await ctx.close();
  });

  test("STORY-099 telemetry: opening the report and changing tab each post the tab, and only the tab", async ({ browser }) => {
    const { ctx, page } = await reader(browser);
    const bodies: unknown[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/auth/portal-telemetry")) bodies.push(r.postDataJSON());
    });
    await openReport(page, path);
    await expect.poll(() => bodies.length).toBeGreaterThan(0);
    expect(bodies[0]).toEqual({ tab: "overview" });
    await page.getByRole("button", { name: "Work done" }).click();
    await expect.poll(() => bodies.some((b) => JSON.stringify(b) === JSON.stringify({ tab: "tasks" }))).toBe(true);
    await ctx.close();
  });

  test("STORY-099 s12: the accessibility pass on the gate and on every tab of the opened portal", async ({ browser }, info) => {
    const { ctx, page } = await reader(browser);
    const audit = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical" || v.id.startsWith("landmark-"));
      for (const v of violations.filter((x) => !blocking.includes(x))) info.annotations.push({ type: `axe-${v.impact ?? "unrated"}`, description: `${v.id} on ${where}` });
      expect(blocking.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} :: ${n.html.slice(0, 100)}`) })), `axe on ${where}`).toEqual([]);
    };
    await page.goto(path);
    await audit("the gate");
    await openReport(page, path);
    for (const tab of await sharedTabs(page)) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await page.waitForTimeout(300);
      await audit(`tab ${tab}`);
    }
    await ctx.close();
  });

  test("STORY-099 s12: the tabs and projects are operable from the keyboard with a visible focus", async ({ browser }) => {
    const { ctx, page } = await reader(browser);
    await openReport(page, path);
    const tab = page.getByRole("button", { name: "Work done" });
    await tab.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Completed this period/)).toBeVisible();
    await expect(tab).toHaveAttribute("aria-current", "page");
    await ctx.close();
  });
});
