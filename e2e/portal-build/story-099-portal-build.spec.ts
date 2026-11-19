import { expect, test, type Page, type Request } from "@playwright/test";

/** A valid 1x1 PNG: the agency logo the portal must serve as a data: URL. */
const LOGO_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const STUB = `http://127.0.0.1:${process.env.PORTAL_E2E_STUB_PORT}`;

async function owner(method: string, path: string, cookie: string, body?: unknown) {
  const res = await fetch(`${STUB}${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { res, json: (await res.json()) as { data: Record<string, unknown> & unknown[] } };
}

/** An entitled workspace's password link: brand hidden, logo stored, theme pinned. Seeded through the stub's HTTP face, as the owner would through the API. */
async function entitledLink(hideBrand = true): Promise<string> {
  const signIn = await fetch(`${STUB}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "demo@nominara.test", code: "12345678" }) });
  const cookie = signIn.headers.get("set-cookie")!.split(";")[0]!;
  const themes = (await owner("GET", "/v1/agency/theme", cookie)).json.data as unknown as { theme_id: string; name: string }[];
  // The control for the brand-removal scan: its own theme that keeps the platform brand, so the scan is shown to be able to find it.
  const theme = hideBrand ? (themes.find((t) => t.name.startsWith("Apex default")) ?? themes[0]!) : ((await owner("PUT", "/v1/agency/theme", cookie, { name: "Brand kept" })).json.data as unknown as { theme_id: string });
  expect((await owner("POST", `/v1/themes/${theme.theme_id}/assets`, cookie, { slot: "logo_light", content_type: "image/png", data_base64: LOGO_B64 })).res.status).toBe(201);
  expect((await owner("PUT", "/v1/agency/theme", cookie, { theme_id: theme.theme_id, hide_nominara_brand: hideBrand })).res.status).toBe(200);
  const hub = ((await owner("GET", "/v1/projects", cookie)).json.data as unknown as { id: string; slug: string }[]).find((p) => p.slug === "hubspot-crm")!;
  const minted = await owner("POST", "/v1/share-tokens", cookie, { label: "Portal build", theme_id: theme.theme_id, scope_project_ids: [hub.id], scope_tabs: ["overview", "growth_map", "matrix", "tasks"], password: "correct-horse" });
  expect(minted.res.status).toBe(201);
  return new URL(minted.json.data.url as string).pathname;
}

async function openReport(page: Page, path: string) {
  await page.goto(path);
  await page.getByLabel("Password").fill("correct-horse");
  await page.getByRole("button", { name: "View report" }).click();
  await expect(page.getByText("read-only view")).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 });
}

let path = "";
let keptBrandPath = "";
test.beforeAll(async () => {
  path = await entitledLink();
  keptBrandPath = await entitledLink(false);
});

/** Everything a reader could see or follow on the opened page: title, visible text, alt/aria/title attributes, every link and every resource reference. */
async function brandSurface(page: Page): Promise<{ text: string; links: string[]; head: string }> {
  return page.evaluate(() => ({
    text: [document.title, document.body.innerText, ...[...document.querySelectorAll("[alt],[aria-label],[title]")].flatMap((e) => [e.getAttribute("alt"), e.getAttribute("aria-label"), e.getAttribute("title")])].filter(Boolean).join("\n"),
    links: [...document.querySelectorAll("a[href],link[href],script[src],img[src],source[src]")].map((e) => (e.getAttribute("href") ?? e.getAttribute("src"))!),
    head: [...document.head.querySelectorAll("meta,link")].map((e) => e.outerHTML).join("\n"),
  }));
}

const directives = (csp: string): Record<string, string[]> => Object.fromEntries(csp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.split(" ")[0]!, d.split(" ").slice(1)]));

test.describe("STORY-099: the shipped .next-portal build, in a browser", () => {
  test("STORY-099 s16 / s7: the served document carries the portal CSP, private/no-store and noindex — and the browser enforces the CSP", async ({ page }) => {
    const violations: string[] = [];
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const res = await page.goto(path);
    const h = res!.headers();
    expect(h["cache-control"]).toBe("private, no-store");
    expect(h["x-robots-tag"]).toMatch(/noindex/);
    const d = directives(h["content-security-policy"] ?? "") as Record<string, string[]> & { "script-src": string[] };
    expect(d["img-src"]).toEqual(["'self'", "data:"]);
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["font-src"]).toEqual(["'self'"]);
    expect(d["connect-src"]).toEqual(["'self'"]);
    expect(d["script-src"].some((v) => v.startsWith("'nonce-"))).toBe(true);
    expect(d["script-src"]).not.toContain("'unsafe-inline'");
    expect(d["script-src"]).not.toContain("'unsafe-eval'");
    for (const values of Object.values(d)) for (const v of values) expect(v).not.toMatch(/^(https?:|\*)/);

    await openReport(page, path);
    violations.push(...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)));
    expect(violations, "the portal's own page and logo violate nothing").toEqual([]);

    // A control that can fail: a platform image injected into the page is BLOCKED by the browser, not merely absent from the markup.
    await page.evaluate(() => {
      const img = document.createElement("img");
      img.src = "https://platform.nominara.test/logo.png";
      document.body.append(img);
    });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toContainEqual(expect.stringMatching(/^img-src https:\/\/platform\.nominara\.test/));
  });

  test("STORY-099 s7: an entitled workspace's portal makes zero platform asset requests, and its own logo is a data: URL", async ({ page }) => {
    const requests: Request[] = [];
    page.on("request", (r) => requests.push(r));
    await openReport(page, path);
    await expect(page.getByRole("img", { name: "Apex Marketing Group" })).toHaveAttribute("src", /^data:image\/png;base64,/);
    await expect(page.getByText(/Measured by Nominara/i)).toHaveCount(0);
    await expect(page).toHaveTitle(/^((?!nominara).)*$/i);
    const base = new URL(page.url()).origin;
    const stray = requests.filter((r) => {
      const u = new URL(r.url());
      if (u.protocol === "data:") return false;
      if (u.origin !== base) return true;
      return !(u.pathname === path || u.pathname.startsWith("/_next/") || u.pathname.startsWith("/api/auth/portal-"));
    });
    expect(stray.map((r) => r.url())).toEqual([]);
    // The dev overlay font that story-099-portal.spec.ts s7 exempts exists only under `next dev`: the shipped build never asks for it.
    expect(requests.filter((r) => r.url().includes("__nextjs_font")).map((r) => r.url())).toEqual([]);
    expect(requests.filter((r) => r.resourceType() === "image" && !r.url().startsWith("data:")).map((r) => r.url())).toEqual([]);
    // The browser never talks to the API host: reads are server actions on the portal's own origin.
    expect(requests.some((r) => r.url().includes(`:${process.env.PORTAL_E2E_STUB_PORT}`))).toBe(false);
  });

  test("STORY-097 AC4 / STORY-099 s7: with the brand removed, no platform name, link or asset appears in the portal's text, attributes, head or links", async ({ page }) => {
    await openReport(page, path);
    const base = new URL(page.url()).origin;
    const surface = await brandSurface(page);
    expect(surface.text).not.toMatch(/nominara/i);
    expect(surface.head).not.toMatch(/nominara/i);
    // Every link or resource the page holds is the portal's own origin, a relative path or a data: URL; none names the platform.
    const foreign = surface.links.filter((l) => !l.startsWith("data:") && !l.startsWith("/") && new URL(l, base).origin !== base);
    expect(foreign).toEqual([]);
    expect(surface.links.filter((l) => /nominara/i.test(l))).toEqual([]);
  });

  test("STORY-097 AC4 (control): the same scan finds the platform brand on a portal whose theme keeps it, so the check above can fail", async ({ page }) => {
    await openReport(page, keptBrandPath);
    expect((await brandSurface(page)).text).toMatch(/Measured by Nominara/i);
  });

  test("STORY-098 AC robots: the portal host serves a robots.txt that disallows everything", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/text\/plain/);
    const text = await res.text();
    expect(text).toMatch(/User-Agent: \*/i);
    expect(text).toMatch(/^Disallow: \/$/m);
    expect(text).not.toMatch(/^Allow:/m);
    expect(text).not.toMatch(/Sitemap/i);
  });

  test("STORY-099 s9: the trend chart marks each milestone with a pin, and the chart's table names it", async ({ page }) => {
    await openReport(page, path);
    const pins = page.locator(".nm-milestone-pin");
    await expect(page.locator(".nm-milestone-dot").first()).toBeVisible();
    expect(await pins.count()).toBeGreaterThan(0);
    // The dated list stays (the text equivalent of each pin) and the same titles are in the chart's table.
    const listed = await page.locator("li:has(> span.tnum)").allTextContents();
    expect(listed.length).toBeGreaterThanOrEqual(await pins.count());
    await page.getByRole("button", { name: /^Values: Visibility Score/ }).click();
    await expect(page.getByRole("columnheader", { name: "Milestone" })).toBeVisible();
  });

  test("STORY-099 s6: the pre-authentication response of the portal build carries no data", async ({ request }) => {
    const html = await (await request.get(path)).text();
    for (const leak of ["HubSpot", "Visibility", "read-only view", "Data through", "Apex"]) expect(html).not.toContain(leak);
  });
});
