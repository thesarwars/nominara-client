import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { API, logSince, logSize, apiGet, createFreeWorkspace, createProjectViaUi, refreshEntitlements, uniqueEmail, upgradeWorkspaceBySql } from "./helpers";

/**
 * Scenarios 4, 5, 6 (NEW-A-17 / NEW-D-9 api-mode loop): share link + portal, report export, plan/tasks.
 * They need a project, and a free workspace allows none, so the workspace this run creates is moved to
 * `growth` by the documented SQL shortcut (helpers.upgradeWorkspaceBySql). Stripe itself is scenario 3.
 */
test.describe("api mode: share link, export, tasks on a fresh workspace", () => {
  let ctx: BrowserContext;
  let page: Page;
  let slug = "";
  const PORTAL_PASSWORD = "E2e-portal-pw-1";

  test.beforeAll(async ({ browser }) => {
    ctx = await browser.newContext({ acceptDownloads: true });
    page = await ctx.newPage();
    const id = await createFreeWorkspace(page, uniqueEmail("flows"), "E2E Flows Co");
    upgradeWorkspaceBySql(id);
    await refreshEntitlements(page, id);
    slug = await createProjectViaUi(page, "https://example.com", "Example Co");
  });
  test.afterAll(async () => ctx.close());

  test("NEW-A-17 scenario 4: a share link opens the portal overview in a fresh context under the portal session", async ({ browser }) => {
    await page.goto(`/p/${slug}/reports`);
    await page.getByRole("button", { name: "Share link" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("8+ characters").fill(PORTAL_PASSWORD);
    const minted = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/reports"));
    await dialog.getByRole("button", { name: "Create link" }).click();
    await minted;
    const url = await page.getByLabel("Share link", { exact: true }).inputValue();
    expect(url).toMatch(/\/r\/[A-Za-z0-9_-]+/);
    await page.getByRole("button", { name: /^(Done|Close)/ }).first().click().catch(() => page.keyboard.press("Escape"));

    const fresh = await browser.newContext(); // no cookies from the operator session
    const portal = await fresh.newPage();
    const portalCalls: string[] = [];
    portal.on("response", async (r) => {
      if (r.url().includes("/_next/") || r.url().includes("favicon")) return;
      const line = `${r.request().method()} ${r.status()} ${r.url()}`;
      console.log("portal wire:", line, r.status() >= 400 ? (await r.text().catch(() => "")).slice(0, 300) : "");
      if (r.url().includes("/api/auth/portal-session")) portalCalls.push(`${r.request().method()} ${r.status()}`);
    });
    const logFrom = logSize();
    await portal.goto(new URL(url).pathname);
    await portal.locator("input[type=password]").fill(PORTAL_PASSWORD);
    await portal.getByRole("button", { name: /view|open|continue|sign|unlock|enter/i }).first().click();
    await portal.waitForTimeout(4000);
    console.log("api log during portal:\n", logSince(logFrom).split("\n").filter((l) => /WARN|ERROR|detail|error/.test(l)).join("\n"));
    await expect(portal.getByRole("button", { name: "Overview" })).toBeVisible({ timeout: 30_000 });
    expect(portalCalls).toContain("POST 200");
    const cookies = (await fresh.cookies()).map((c) => c.name);
    expect(cookies.some((n) => /portal/i.test(n))).toBeTruthy();
    expect(cookies.some((n) => /nominara-access/.test(n))).toBeFalsy(); // not the operator session
    await portal.screenshot({ path: "test-results/portal-overview.png", fullPage: true });
    await fresh.close();
  });

  test("NEW-A-17 scenario 5: CSV and PDF export both download, and the PDF is non-empty", async () => {
    await page.goto(`/p/${slug}/reports`);
    for (const format of ["CSV", "PDF"] as const) {
      const logFrom = logSize();
      const seen: string[] = [];
      const onResponse = async (r: import("@playwright/test").Response) => {
        if (r.request().method() === "POST" && r.url().includes("/reports")) seen.push((await r.text().catch(() => "")).slice(0, 400));
      };
      page.on("response", onResponse);
      if (format === "PDF") {
        const direct = await page.context().request.post(`${API}/v1/projects/${(await apiGet(page, "/v1/projects")).body.data[0].id}/reports/export`, {
          headers: { "Idempotency-Key": `e2e-pdf-${Date.now()}`, "x-nominara-csrf-token": (await ctx.cookies()).find((c) => c.name === "__Host-nominara-csrf")!.value },
          data: { format: "pdf", sections: ["overview"], timeframe: "30d", hide_competitors: false, hide_costs: true },
        });
        console.log("direct PDF export:", direct.status(), (await direct.text()).slice(0, 500));
      }
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 60_000 }),
        page.getByRole("button", { name: new RegExp(`^${format}`) }).click(),
      ]).catch(async (e) => {
        console.log(`${format} no download; server-action responses:`, seen, "\napi log:\n", logSince(logFrom).split("\n").filter((l) => /WARN|ERROR|error_message|detail/.test(l)).join("\n"));
        throw e;
      });
      page.off("response", onResponse);
      const path = await download.path();
      const { statSync, readFileSync } = await import("node:fs");
      const size = statSync(path).size;
      console.log(`export ${format}: ${download.suggestedFilename()} ${size} bytes`);
      expect(size).toBeGreaterThan(0);
      if (format === "PDF") expect(readFileSync(path).subarray(0, 5).toString()).toBe("%PDF-");
    }
  });

  test("NEW-A-17 scenario 6: create a task, move it to in progress, complete it", async () => {
    const pid = ((await apiGet(page, "/v1/projects")).body.data as { id: string }[])[0]?.id ?? "";
    const statusOnApi = async () => {
      const list = (await apiGet(page, `/v1/projects/${pid}/tasks`)).body.data as { title: string; status: string }[];
      return list.find((t) => t.title === "E2E manual task")?.status ?? null;
    };
    await page.goto(`/p/${slug}/plan`);
    await page.getByRole("button", { name: /Task/ }).click();
    await page.getByLabel("What needs doing?").fill("E2E manual task");
    await page.getByRole("button", { name: "Add task" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: "E2E manual task" })).toBeVisible();
    await expect.poll(statusOnApi).toBe("todo");
    await drawer.getByRole("button", { name: "Start" }).click();
    await expect.poll(statusOnApi, { timeout: 20_000 }).toBe("in_progress");
    await drawer.getByRole("button", { name: "Mark done" }).click();
    await expect.poll(statusOnApi, { timeout: 20_000 }).toBe("done");
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByText(/0 open · 1 done/)).toBeVisible({ timeout: 20_000 });
  });
});
