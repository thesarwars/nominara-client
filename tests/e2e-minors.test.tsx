import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterBar } from "@/components/project/ProjectChrome";
import { actorLabel, eventFromServed } from "@/lib/api/task-model";
import type { MemberRow } from "@/lib/api/pending";
import type { ServedTaskEvent } from "@/lib/api/contract";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(cleanup);
const served = (actor: unknown): ServedTaskEvent =>
  ({ id: "e1", task_id: "t1", event: "created", actor, from_value: null, to_value: null, comment_body: null, payload: null, occurred_at: "2026-10-02T00:00:00Z" }) as ServedTaskEvent;
const member = (user_id: string, name: string, email: string): MemberRow => ({ id: `m-${user_id}`, user_id, role: "analyst", project_scope: null, status: "active", joined_at: "2026-01-01", last_active_at: null, name, email });

describe("E2E-minor: task activity names the creator", () => {
  it("E2E-minor: a user actor with no display_name is resolved to the member's name", () => {
    const ev = eventFromServed(served({ id: "u1", display_name: null, type: "user" }));
    expect(ev.actor_id).toBe("u1");
    expect(actorLabel(ev, [member("u1", "Dana Reyes", "dana@acme.test")])).toBe("Dana Reyes");
  });
  it("E2E-minor: a member without a name falls back to their email", () => {
    const ev = eventFromServed(served({ id: "u1", display_name: null, type: "user" }));
    expect(actorLabel(ev, [member("u1", "", "dana@acme.test")])).toBe("dana@acme.test");
  });
  it("E2E-minor: a served display_name wins, an unknown user stays Someone, a system actor stays Nominara", () => {
    expect(actorLabel(eventFromServed(served({ id: "u1", display_name: "Kim", type: "user" })), [member("u1", "Dana", "d@x.test")])).toBe("Kim");
    expect(actorLabel(eventFromServed(served({ id: "u9", display_name: null, type: "user" })), [])).toBe("Someone");
    expect(actorLabel(eventFromServed(served({ id: null, display_name: null, type: "system" })), [])).toBe("Nominara");
  });
});

describe("E2E-minor: the engine filter never reads 'all 0'", () => {
  it("E2E-minor: a project with no captures (no engine options) shows no zero count", () => {
    render(<FilterBar timeframe="30d" engines={[]} engineOptions={[]} degraded={{}} retentionDays={null} onChange={() => undefined} />);
    const btn = screen.getByRole("button", { name: /engines/i });
    expect(btn.textContent).not.toMatch(/\b0\b/);
    expect(btn.textContent).toMatch(/Engines: all/);
  });
  it("E2E-minor: with tracked engines the count is the tracked number", () => {
    render(<FilterBar timeframe="30d" engines={[]} engineOptions={["chatgpt", "gemini"]} degraded={{}} retentionDays={null} onChange={() => undefined} />);
    expect(screen.getByRole("button", { name: /engines/i }).textContent).toMatch(/all 2/);
  });
});
