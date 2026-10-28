import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RETENTION_COPY } from "@/lib/copy/metrics";
import { ApiError, problemMessage } from "@/lib/api/errors";
import type { Problem } from "@/lib/api/contract";
import { Refusal } from "@/components/tools/shared";

/**
 * STORY-077 slice B, client copy. The behaviour as built: a plan change that shortens retention sends an email listing, per
 * project, what will be purged and when; the first purge waits until day 15 after the change; until then the previous plan's
 * windows apply. No export and no in-app notice is offered (owner decision 7), so the copy must not promise either.
 */
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "w1", me: { data: { user: { user_id: "u1" } } }, ents: { data: { plan_key: "growth", entitlement_version: 1, entitlements: { "retention.raw_captures_days": 180, "retention.rollups_days": 730 } } } }),
}));
vi.mock("@/lib/session", async (orig) => ({
  ...(await orig<object>()),
  useWorkspaces: () => ({ data: [{ workspace_id: "w1", role: "owner" }] }),
  useWorkspaceDetail: () => ({ isPending: false, isError: false, data: { detail: { id: "w1", name: "n", timezone: "UTC", region: "us-east-1", slug: "s", org_type: "in_house", created_at: "2026-01-01T00:00:00Z", plan_key: "growth", status: "active", deletion_scheduled_at: null }, etag: '"v1"' } }),
}));
vi.mock("@/lib/api/settings", () => ({ getWorkspace: vi.fn(), updateWorkspace: vi.fn(), deleteWorkspace: vi.fn() }));
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";

afterEach(cleanup);
const problem = (code: Problem["code"], message = "server words"): Problem => ({ code, message, request_id: "r1" });

describe("STORY-077 retention copy", () => {
  it("STORY-077 B: the settings sentence states the real behaviour (email, per project, day 15, previous windows) and promises no export or in-app notice", () => {
    const t = RETENTION_COPY.behaviour;
    expect(t).toMatch(/email/i);
    expect(t).toMatch(/each project/i);
    expect(t).toMatch(/day 15/i);
    expect(t).toMatch(/previous plan/i);
    expect(t).not.toMatch(/14 days|announced|export|download|in-app|notification/i);
  });

  it("STORY-077 B: WorkspaceSettings renders that sentence from the copy constant and no longer says '14 days ahead'", async () => {
    render(<QueryClientProvider client={new QueryClient()}><WorkspaceSettings /></QueryClientProvider>);
    const body = (await screen.findByText(/Raw answers are kept/)).closest("p")!.textContent!;
    expect(body).toContain(RETENTION_COPY.behaviour);
    expect(body).not.toMatch(/14 days ahead/);
  });

  it("STORY-077 B: a 507 retention_exceeded ApiError carries the client copy, not the server's words", () => {
    const e = new ApiError(507, problem("retention_exceeded"));
    expect(e.message).toBe(RETENTION_COPY.exceeded);
    expect(e.message).not.toMatch(/server words/);
    expect(e.problem.message).toBe("server words");
  });

  it("STORY-077 B: every other problem keeps its own message (the mapping is exact, not a catch-all)", () => {
    expect(new ApiError(409, problem("conflict", "changed elsewhere")).message).toBe("changed elsewhere");
    expect(problemMessage(problem("not_found", "gone"))).toBe("gone");
  });

  it("STORY-077 B: the 507 copy names the cause and the way out, with no export and no causal language", () => {
    expect(RETENTION_COPY.exceeded).toMatch(/goes back further than your plan keeps/i);
    expect(RETENTION_COPY.exceeded).toMatch(/shorter timeframe|more recent/i);
    expect(RETENTION_COPY.exceeded).not.toMatch(/export|download|caused|because of|error/i);
  });

  it("STORY-077 B: the shared refusal panel shows the 507 copy", () => {
    render(<Refusal problem={problem("retention_exceeded")} tz="UTC" />);
    expect(screen.getByRole("alert").textContent).toBe(RETENTION_COPY.exceeded);
  });
});
