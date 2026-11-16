import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, AuditEvent } from "@/lib/api/contract";

/** NEW-D-3 FE (checkpoint-4): the audit log on the served shape: actor_type + actor_id, critical severity, cursor "load more". */
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/components/settings/SupportAccess", () => ({ SupportAccess: () => null }));
vi.mock("@/lib/api/settings", () => ({ getAuditLog: vi.fn() }));
import * as settings from "@/lib/api/settings";
import { TrustSettings } from "@/components/settings/TrustSettings";

const s = vi.mocked(settings);
const row = (over: Partial<AuditEvent>): AuditEvent => ({ id: "e1", occurred_at: "2026-10-01T10:00:00Z", actor_type: "user", actor_id: "aaaaaaaa-1111-4111-8111-111111111111", action: "member.role_changed", category: "security", resource_type: "member", resource_id: "bbbbbbbb-2222-4222-8222-222222222222", severity: "notice", request_id: "r", support_grant_id: null, ...over });
const page = (data: AuditEvent[], next: string | null): ApiResult<AuditEvent[]> => ({ ok: true, data, wallet: null, pagination: { cursor_next: next, has_more: next !== null, limit: 50 } }) as ApiResult<AuditEvent[]>;
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  vi.resetAllMocks();
  shell.value = { ws: "w1", me: { data: { timezone: "UTC" } }, ents: { data: { plan_key: "growth", entitlements: { "audit_log.export": { value: false, live: true } } } } };
});
afterEach(cleanup);

describe("NEW-D-3 FE: audit log", () => {
  it("NEW-D-3 FE: the actor is the actor_type plus its id, or 'system'; critical severity is a labelled badge, not colour alone", async () => {
    s.getAuditLog.mockResolvedValue(page([row({}), row({ id: "e2", actor_type: "system", actor_id: null, action: "retention.purged", severity: "critical" })], null));
    wrap(<TrustSettings />);
    const rows = await screen.findAllByRole("row");
    const user = rows.find((r) => within(r).queryByText("member.role_changed"))!;
    expect(user.textContent).toMatch(/user/i);
    expect(user.textContent).toContain("aaaaaaaa");
    const system = rows.find((r) => within(r).queryByText("retention.purged"))!;
    expect(system.textContent).toMatch(/system/i);
    expect(within(system).getByText("critical")).toBeTruthy();
  });

  it("NEW-D-3 FE: a full page offers 'Load more', which asks for the next cursor and appends (no silent truncation)", async () => {
    s.getAuditLog.mockImplementation(async (q) => (q.cursor ? page([row({ id: "e9", action: "api_key.created" })], null) : page([row({ id: "e1" })], "c2")));
    wrap(<TrustSettings />);
    await screen.findByText("member.role_changed");
    await userEvent.click(await screen.findByRole("button", { name: /load more/i }));
    await waitFor(() => expect(s.getAuditLog.mock.calls.some(([q]) => q.cursor === "c2")).toBe(true));
    expect(await screen.findByText("api_key.created")).toBeTruthy();
    expect(screen.getByText("member.role_changed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });

  it("NEW-D-3 FE: the last page shows no 'Load more'", async () => {
    s.getAuditLog.mockResolvedValue(page([row({})], null));
    wrap(<TrustSettings />);
    await screen.findByText("member.role_changed");
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });
});

describe("STORY-096 AC11 (decision 108a): the security event feed is the filtered audit log", () => {
  it("STORY-096 AC11: the Trust page requests category=security with limit 8 and renders those events, including newly mapped namespaces (sso.*, session.reuse_detected)", async () => {
    s.getAuditLog.mockImplementation(async (q) =>
      q.category === "security"
        ? page([row({ id: "s1", actor_type: "system", actor_id: null, action: "session.reuse_detected", resource_type: "session", resource_id: null, severity: "critical" }), row({ id: "s2", action: "sso.connection_enabled", resource_type: "sso", resource_id: null })], null)
        : page([], null),
    );
    wrap(<TrustSettings />);
    const feed = (await screen.findByRole("heading", { name: "Security events" })).closest("section")!;
    expect(await within(feed).findByText(/session reuse detected/)).toBeTruthy();
    expect(within(feed).getByText(/sso connection enabled/)).toBeTruthy();
    const security = s.getAuditLog.mock.calls.map(([q]) => q).filter((q) => q.category === "security" && q.limit === 8);
    expect(security.length).toBeGreaterThan(0);
    expect(security.every((q) => q.cursor === undefined)).toBe(true);
  });
});
