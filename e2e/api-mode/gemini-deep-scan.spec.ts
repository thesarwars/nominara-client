import { expect, test } from "@playwright/test";
import { apiGet, createFreeWorkspace, createProjectViaUi, logSince, logSize, refreshEntitlements, sql, uniqueEmail, upgradeWorkspaceBySql } from "./helpers";

/**
 * Scenario 2 (NEW-A-17 live Gemini smoke): ONE real deep scan through the UI confirm dialog.
 * Gemini is only part of a workspace's engines from the `business` plan, so this runs in a workspace
 * the test creates and moves to business by the SQL shortcut (helpers.upgradeWorkspaceBySql).
 * It spends a real Gemini call and 500 wallet credits of that throwaway workspace, so it only runs with
 * E2E_LIVE_GEMINI=1. E2E_SCAN_DRY=1 stops at the confirm dialog and cancels (nothing is spent).
 */
const LIVE = process.env.E2E_LIVE_GEMINI === "1";
const DRY = process.env.E2E_SCAN_DRY === "1";

test("NEW-A-17 scenario 2: one real Gemini deep scan through the confirm dialog, progress, then gemini data_source live", async ({ page }) => {
  test.skip(!LIVE && !DRY, "set E2E_LIVE_GEMINI=1 to spend one real Gemini deep scan (E2E_SCAN_DRY=1 stops at the confirm dialog)");
  test.setTimeout(DRY ? 120_000 : 900_000);

  const id = await createFreeWorkspace(page, uniqueEmail("gemini"), "E2E Gemini Co");
  upgradeWorkspaceBySql(id, "business");
  await refreshEntitlements(page, id);
  const slug = await createProjectViaUi(page, "https://example.com", "Example Co");

  await page.goto(`/p/${slug}/prompts`);
  for (const q of ["What is example.com used for?", "Is example.com a real company website?"]) {
    await page.getByRole("button", { name: /Add manually/ }).click();
    await page.getByPlaceholder("Write it the way a buyer would ask an AI assistant").fill(q);
    await page.getByRole("button", { name: /^Add — free/ }).click();
    await expect(page.getByText(q)).toBeVisible({ timeout: 20_000 });
  }
  const project = ((await apiGet(page, "/v1/projects")).body.data as { id: string }[])[0] ?? { id: "" };
  const walletBefore = (await apiGet(page, "/v1/billing/wallet")).body.data;

  await page.goto(`/p/${slug}/overview`);
  const logFrom = logSize();
  const t0 = Date.now();
  await page.getByRole("button", { name: /Run deep scan now/ }).click({ timeout: 30_000 });
  const confirm = page.getByRole("dialog").getByRole("button", { name: /^Confirm — [\d,]+/ });
  await expect(confirm).toBeVisible({ timeout: 30_000 });
  const shown = Number((await confirm.innerText()).replace(/[^\d]/g, ""));
  await expect(page.getByRole("dialog")).toContainText(/flat/i);
  console.log("credits shown on the confirm dialog:", shown);
  await page.screenshot({ path: "test-results/confirm-dialog.png" });
  if (DRY) {
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    return;
  }

  // The browser only talks to Next (server actions); the headers to the API are set server side. The
  // browser-side payload carries the confirmed figure, the API-side proof is read back below.
  const started = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/overview") && (r.postData() ?? "").includes(String(shown)));
  await confirm.click();
  console.log("browser -> server action payload:", (await started).postData());
  await expect(page.getByText(/Deep scan started/)).toBeVisible({ timeout: 30_000 });

  // Progress via the gateway socket, with the panel's 4 s polling as fallback.
  await page.goto(`/p/${slug}/overview?run=${sql(`select id from capture_runs where project_id='${project.id}' order by created_at desc limit 1`)}`);
  await expect(page.getByText(/Deep scan complete/)).toBeVisible({ timeout: 800_000 });
  const seconds = Math.round((Date.now() - t0) / 1000);

  const run = sql(`select id||' '||status||' planned='||planned_cells||' captured='||captured_cells||' failed='||failed_cells||' engines='||engine_keys::text||' secs='||round(extract(epoch from (finished_at-started_at))::numeric,1) from capture_runs where project_id='${project.id}' order by created_at desc limit 1`);
  const caps = sql(`select engine_key||' status='||status||' latency_ms='||coalesce(latency_ms::text,'null')||' citations='||citation_count||' owned='||owned_citation_count||' mode='||capture_mode||' cache='||cache_layer||' tokens~'||coalesce(response_tokens_est::text,'null') from answer_captures where project_id='${project.id}' order by captured_at`);
  const ledger = sql(`select entry_type||' credits='||credits||' key='||idempotency_key||' action='||coalesce(action_code,'') from credit_ledger where workspace_id='${await workspaceId(page)}' and action_code is not null order by seq`);
  const usage = sql(`select metric||' qty='||quantity||' engine='||coalesce(engine_key,'')||' unit_cost_usd='||coalesce(unit_cost_usd::text,'null')||' src='||source from usage_ledger where project_id='${project.id}' order by occurred_at`);
  console.log(`END-TO-END ${seconds}s\nrun: ${run}\ncaptures:\n${caps}\nledger:\n${ledger}\nusage:\n${usage}`);
  console.log("api log (gemini/run lines):\n", logSince(logFrom).split("\n").filter((l) => /gemini|capture|latency|citation|spend|reserve|settle/i.test(l)).slice(0, 40).join("\n"));

  expect(ledger).toContain("key=deep-scan-"); // the Idempotency-Key the server action sent
  const walletAfter = (await apiGet(page, "/v1/billing/wallet")).body.data;
  expect(walletBefore.available - walletAfter.available).toBe(shown);

  // The run reads "complete" when the captures land; parse + rollup follow within seconds (product bug B5: the
  // Overview is still empty right after the banner), so the scorecards are polled.
  let bySource: Record<string, string | null> = {};
  await expect
    .poll(
      async () => {
        const sc = (await apiGet(page, `/v1/projects/${project.id}/scorecards?timeframe=30d`)).body.data;
        bySource = Object.fromEntries(sc.engines.map((e: { engine_key: string; data_source: string | null }) => [e.engine_key, e.data_source]));
        return bySource["gemini"];
      },
      { timeout: 60_000 },
    )
    .toBe("live");
  console.log("scorecards data_source per engine:", JSON.stringify(bySource));
  // A fresh project has no demo facts, so the five other engines are absent (null), never "live".
  // On a seeded project (Manual Test Co) they read "demo".
  for (const [k, v] of Object.entries(bySource)) if (k !== "gemini") expect(v === null || v === "demo").toBe(true);
  const gm = await apiGet(page, `/v1/projects/${project.id}/growth-map?timeframe=30d&entities=brand,competitors&granularity=day`);
  expect(gm.status).toBe(200);
  console.log("growth-map:", JSON.stringify(gm.body.data).slice(0, 400));
  await page.reload();
  await page.screenshot({ path: "test-results/overview-after-deep-scan.png", fullPage: true });
});

async function workspaceId(page: import("@playwright/test").Page): Promise<string> {
  return (await apiGet(page, "/v1/me")).body.data.active_workspace_id as string;
}
