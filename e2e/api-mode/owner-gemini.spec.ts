import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { apiGet, logSince, logSize, pickWorkspace, signInToDashboard, sql } from "./helpers";

/**
 * Scenarios 1 and 2 against the seeded owner (read-only, plus ONE real Gemini deep scan).
 * Both share one sign-in: the OTP is limited to 3 requests per address per hour.
 * The deep scan spends real money and wallet credits: it only runs with E2E_LIVE_GEMINI=1.
 */
const OWNER = "owner.test@example.com";
const WORKSPACE = "Manual Test Co";
const LIVE = process.env.E2E_LIVE_GEMINI === "1";

test.describe.serial("api mode: seeded owner", () => {
  let ctx: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    ctx = await browser.newContext();
    page = await ctx.newPage();
    await signInToDashboard(page, OWNER);
  });
  test.afterAll(async () => ctx.close());

  test("NEW-A-17 scenario 1: OTP sign-in lands in a workspace, Command Center lists real projects, /me is correct", async () => {
    const me = await apiGet(page, "/v1/me");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(OWNER);
    // Known product bug B1: after OTP an existing user has no active workspace and the Command Center is
    // empty ("Track your first brand") until the workspace is picked by hand. Recorded, not asserted away.
    const activeAfterSignIn = me.body.data.active_workspace_id;
    console.log("active_workspace_id straight after OTP sign-in:", activeAfterSignIn);
    test.info().annotations.push({ type: "B1", description: `active_workspace_id after sign-in = ${activeAfterSignIn}` });

    await pickWorkspace(page, WORKSPACE);
    const me2 = (await apiGet(page, "/v1/me")).body.data;
    expect(me2.active_workspace_id).toBeTruthy();
    for (const name of ["HubSpot CRM", "Stripe Payments", "Zendesk Service Hub"]) {
      await expect(page.getByText(name).first()).toBeVisible({ timeout: 30_000 });
    }
    const projects = (await apiGet(page, "/v1/projects")).body.data as { name: string }[];
    expect(projects.map((p) => p.name).sort()).toEqual(["HubSpot CRM", "Stripe Payments", "Zendesk Service Hub"]);
    await expect(page.getByText(OWNER).first()).toBeVisible();
    await page.screenshot({ path: "test-results/command-center.png", fullPage: true });
  });

  test("NEW-A-17 scenario 2: ONE real Gemini deep scan through the confirm dialog, then gemini is live and the rest demo", async () => {
    test.skip(!LIVE, "set E2E_LIVE_GEMINI=1 to spend one real Gemini deep scan");
    test.setTimeout(900_000);
    const projects = (await apiGet(page, "/v1/projects")).body.data as { id: string; slug: string; name: string }[];
    const target = projects.find((p) => p.name === "Zendesk Service Hub")!;
    const walletBefore = (await apiGet(page, "/v1/billing/wallet")).body.data;
    const logFrom = logSize();
    const t0 = Date.now();

    await page.goto(`/p/${target.slug}/overview`);
    const estimate = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/overview"));
    await page.getByRole("button", { name: /deep scan/i }).first().click();
    await estimate;
    const confirm = page.getByRole("dialog").getByRole("button", { name: /^Confirm — [\d,]+/ });
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    const shown = Number((await confirm.innerText()).replace(/[^\d]/g, ""));
    await expect(page.getByRole("dialog")).toContainText(/flat/i);
    console.log("credits shown on the confirm dialog:", shown);

    const started = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/overview") && /deep|confirmed|"?\d+"?/.test(r.postData() ?? ""));
    await confirm.click();
    const startReq = await started;
    console.log("browser -> Next server action payload:", startReq.postData());
    await expect(page.getByText(/Deep scan started/)).toBeVisible({ timeout: 30_000 });

    // Progress: the run panel (gateway socket, with a 4 s polling fallback) until it reads complete.
    await expect(page.getByText(/Deep scan complete|Scan complete/)).toBeVisible({ timeout: 800_000 });
    const elapsed = Math.round((Date.now() - t0) / 1000);
    console.log("end-to-end seconds:", elapsed);

    // The wire truth the browser cannot see (server actions): idempotency record + run row + API log.
    const runs = sql(`select id, status, trigger, planned_cells, completed_at - created_at as took from capture_runs order by created_at desc limit 1`);
    console.log("latest capture_runs row:", runs);
    const apiLog = logSince(logFrom).split("\n").filter((l) => /gemini|capture|latency|citation|spend|run/i.test(l)).slice(0, 40).join("\n");
    console.log("api log (gemini/run lines):\n", apiLog);

    const walletAfter = (await apiGet(page, "/v1/billing/wallet")).body.data;
    console.log("wallet:", JSON.stringify({ before: walletBefore.available, after: walletAfter.available }));
    expect(walletBefore.available - walletAfter.available).toBe(shown);

    const sc = (await apiGet(page, `/v1/projects/${target.id}/scorecards?timeframe=30d`)).body.data;
    const bySource = Object.fromEntries(sc.engines.map((e: { engine_key: string; data_source: string }) => [e.engine_key, e.data_source]));
    console.log("scorecards data_source per engine:", JSON.stringify(bySource));
    expect(bySource["gemini"]).toBe("live");
    for (const [k, v] of Object.entries(bySource)) if (k !== "gemini") expect(v).toBe("demo");
    const gm = await apiGet(page, `/v1/projects/${target.id}/growth-map?timeframe=30d&entities=brand,competitors&granularity=day`);
    expect(gm.status).toBe(200);
    console.log("growth-map engines/data_source:", JSON.stringify(gm.body.data.engines ?? gm.body.data.data_source ?? null).slice(0, 300));
    await page.reload();
    await expect(page.getByText(/demo/i).first()).toBeVisible();
    await page.screenshot({ path: "test-results/overview-after-deep-scan.png", fullPage: true });
  });
});
