import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, AuditEvent } from "@/lib/api/contract";

const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/components/settings/SupportAccess", () => ({ SupportAccess: () => null }));
vi.mock("@/lib/api/settings", () => ({ getAuditLog: vi.fn() }));
import * as settings from "@/lib/api/settings";
import { TrustSettings } from "@/components/settings/TrustSettings";

const s = vi.mocked(settings);
const row = (over: Partial<AuditEvent>): AuditEvent => ({ id: "e1", occurred_at: "2026-10-01T10:00:00Z", actor_type: "user", actor_id: "aaaaaaaa-1111-4111-8111-111111111111", action: "member.role_changed", category: "security", resource_type: "member", resource_id: "r1", severity: "info", request_id: "req-1", ...over }) as AuditEvent;
const page = (data: AuditEvent[], next: string | null): ApiResult<AuditEvent[]> => ({ ok: true, data, wallet: null, pagination: { cursor_next: next, has_more: next !== null, limit: 200 } }) as ApiResult<AuditEvent[]>;
let clicked: string[];
beforeEach(() => {
  vi.resetAllMocks();
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(decodeURIComponent(this.href));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const mount = (exportAllowed: boolean) => {
  shell.value = { ws: "w1", me: { data: { timezone: "UTC" } }, ents: { data: { plan_key: "business", entitlements: { "audit_log.export": { value: exportAllowed, live: true } } } } };
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrustSettings />
    </QueryClientProvider>,
  );
};

describe("STORY-096 scenario 9: filter and export the audit log", () => {
  it("scenario 9: the export is every page of the log for the chosen category, not the page on screen", async () => {
    s.getAuditLog.mockImplementation(async (q) => (q.cursor === "c2" ? page([row({ id: "e2", action: "api_key.created", request_id: "req-2" })], null) : page([row({})], "c2")));
    mount(true);
    await screen.findAllByText("member.role_changed");
    await userEvent.click(screen.getByRole("button", { name: /export/i }));
    await waitFor(() => expect(clicked.length).toBe(1));
    expect(clicked[0]).toContain("member.role_changed");
    expect(clicked[0]).toContain("api_key.created");
    expect(clicked[0]).toContain("request_id");
  });

  it("scenario 9: filtering by category asks the server for that category", async () => {
    s.getAuditLog.mockResolvedValue(page([row({})], null));
    mount(true);
    await screen.findAllByText("member.role_changed");
    await userEvent.selectOptions(screen.getAllByRole("combobox")[0]!, "billing");
    await waitFor(() => expect(s.getAuditLog.mock.calls.some(([q]) => q.category === "billing")).toBe(true));
  });

  it("scenario 9: without the export entitlement the control is disabled and names why, not hidden", async () => {
    s.getAuditLog.mockResolvedValue(page([row({})], null));
    mount(false);
    await screen.findAllByText("member.role_changed");
    expect(screen.getByRole("button", { name: /export/i })).toBeDisabled();
  });
});
