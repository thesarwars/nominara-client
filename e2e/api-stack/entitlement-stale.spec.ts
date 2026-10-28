import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { accessTokenEntV, API, nextPlanUp, planSet, signInWithOtp, type WorkspaceRow } from "./stack";

/**
 * STORY-153 AC7: end to end through the browser, against the real API.
 *
 * A plan change bumps `workspaces.entitlement_version`, so every live session carries a stale `ent_v`. The API must keep refusing that
 * token on a route that reads tenant data (the signal the client recovers from) and must NOT refuse it on the two routes the recovery
 * itself uses, `GET /v1/workspaces` and `POST /v1/workspaces/{id}/switch`. Before the fix those two threw, the member was locked out,
 * and the dashboard answered 200 where a redirect into the workspace was expected.
 *
 * One plan change (`pnpm plan:set`, the operator path) makes both sessions stale: session A is probed on the wire, session B is
 * driven through the UI. Wire probes go straight to the API, not through the app's proxy: the proxy refreshes once on a 401, which would
 * hide a regression in the recovery routes. So the deadlock itself is pinned by session A's direct calls to `/workspaces` and `switch`;
 * session B recovers through `/v1/auth/refresh` (which re-mints the current ent_v since STORY-170) and only proves the UI is not locked out.
 *
 * Needs a seeded stack (docs/runbooks/local-and-demo.md section 3a). The owner is owner-starter@nominara.test, the lowest tier, so
 * the plan change is an upgrade; `pnpm dev:up --reset` in the api checkout restores the starting plan.
 */
const OWNER = "owner-starter@nominara.test";

interface Session {
  readonly context: BrowserContext;
  readonly page: Page;
}

async function listWorkspaces(session: Session): Promise<WorkspaceRow[]> {
  const res = await session.context.request.get(`${API()}/v1/workspaces`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as { data: WorkspaceRow[] }).data;
}

test.describe.serial("STORY-153 AC7: a plan change mid-session does not lock the member out", () => {
  let a: Session;
  let b: Session;
  let workspace: WorkspaceRow;
  let targetPlan: string;
  let entVBefore: number;

  test.beforeAll(async ({ browser }) => {
    const open = async (): Promise<Session> => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await signInWithOtp(page, OWNER);
      return { context, page };
    };
    a = await open();
    b = await open();
    const rows = await listWorkspaces(a);
    expect(rows, "the seeded owner belongs to exactly one workspace").toHaveLength(1);
    workspace = rows[0]!;
    const next = nextPlanUp(workspace.plan_key);
    if (next === null) throw new Error(`${workspace.name} is already on ${workspace.plan_key}, the top tier plan:set grants: reset the stack (pnpm dev:up --reset in the api checkout).`);
    targetPlan = next;
    entVBefore = (await accessTokenEntV(a.context)) ?? -1;
    expect(entVBefore, "the session token carries ent_v").toBeGreaterThanOrEqual(0);
    expect(await accessTokenEntV(b.context)).toBe(entVBefore);
    await planSet(workspace.workspace_id, targetPlan, `story-153-ac7-${Date.now().toString(36)}`);
  });
  test.afterAll(async () => {
    await a?.context.close();
    await b?.context.close();
  });

  test("STORY-153 AC2: the stale token is still refused on a tenant-scoped route, with the reason the client recovers from", async () => {
    const res = await a.context.request.get(`${API()}/v1/billing/entitlements`);
    expect(res.status()).toBe(401);
    const body = (await res.json()) as { error: { code: string; details?: { reason?: string } | null } };
    expect(body.error.code).toBe("unauthenticated");
    expect(body.error.details?.reason).toBe("entitlement_stale");
  });

  test("STORY-153 AC1/AC5: with the same stale token GET /v1/workspaces answers and POST /v1/workspaces/{id}/switch re-mints a current token", async () => {
    const rows = await listWorkspaces(a);
    expect(rows.map((w) => w.workspace_id)).toContain(workspace.workspace_id);
    expect(rows.find((w) => w.workspace_id === workspace.workspace_id)?.plan_key).toBe(targetPlan);

    const csrf = (await a.context.cookies()).find((c) => c.name === "__Host-nominara-csrf")?.value;
    expect(csrf, "the browser holds a csrf cookie").toBeDefined();
    const switched = await a.context.request.post(`${API()}/v1/workspaces/${workspace.workspace_id}/switch`, { headers: { "x-nominara-csrf-token": csrf! } });
    expect(switched.status()).toBe(200);
    expect(await accessTokenEntV(a.context)).toBeGreaterThan(entVBefore);

    const entitlements = await a.context.request.get(`${API()}/v1/billing/entitlements`);
    expect(entitlements.status()).toBe(200);
  });

  test("STORY-153 AC7: the second, untouched session is not locked out (it recovers via /v1/auth/refresh): the dashboard renders in the workspace under the new plan", async () => {
    await b.page.goto("/");
    await expect(b.page).not.toHaveURL(/onboarding\/auth/u);
    await expect(b.page.getByText(workspace.name).locator("visible=true").first()).toBeVisible({ timeout: 30_000 });
    // The sidebar names the plan the API now reports, not the one the session was opened under.
    await expect(b.page.getByText(`${targetPlan} plan`, { exact: true }).locator("visible=true").first()).toBeVisible({ timeout: 30_000 });
  });
});
