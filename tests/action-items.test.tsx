import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionItems } from "@/components/command-center/ActionItems";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";
import type { ActionItem } from "@/lib/api/contract";

afterEach(cleanup);

const item = (over: Partial<ActionItem> = {}): ActionItem => ({
  id: "11111111-1111-4111-8111-111111111111", short_ref: "HUB-140", project_id: "22222222-2222-4222-8222-222222222222", project_name: "HubSpot CRM", project_slug: "hubspot-crm",
  code: "AUX-R-014", title: "Add JSON-LD Product featureList", severity: "high", source: "aux", kind: "technical", impact: 74, effort: "s",
  primary_action: { kind: "open_task", target: "11111111-1111-4111-8111-111111111111" }, created_at: "2026-10-01T00:00:00Z", ...over,
});

const base = { loading: false, error: null, onRetry: () => undefined } as const;
const hrefOf = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");

describe("STORY-147-R: primary_action.kind routes (page-inventory §3, contract target meanings)", () => {
  it("open_playbook: the target is a playbook SLUG, never put in the sources route as a domain", () => {
    render(<ActionItems {...base} items={[item({ primary_action: { kind: "open_playbook", target: "seed-reddit-com" } })]} />);
    const href = hrefOf(/sources/i)!;
    expect(href).toBe("/p/hubspot-crm/sources");
    expect(href).not.toContain("seed-reddit-com");
  });

  it("diagnose -> displacement id, copy_patch -> finding id, open_task -> task id, each on its own route", () => {
    render(
      <ActionItems
        {...base}
        items={[
          item({ id: "a", primary_action: { kind: "diagnose", target: "disp-1" } }),
          item({ id: "b", primary_action: { kind: "copy_patch", target: "find-1" } }),
          item({ id: "c", primary_action: { kind: "open_task", target: "c" } }),
        ]}
      />,
    );
    expect(hrefOf(/diagnose/i)).toBe("/p/hubspot-crm/competitors?displacement=disp-1");
    expect(hrefOf(/copy patch/i)).toBe("/p/hubspot-crm/aux?finding=find-1");
    expect(screen.getAllByRole("link", { name: /open task/i })[0]!.getAttribute("href")).toBe("/p/hubspot-crm/plan?task=a");
  });
});

describe("STORY-147-R: the demo backend honours the contract's target meanings", () => {
  it("open_playbook -> slug, diagnose -> displacements.id, copy_patch -> aux_findings.id, open_task -> tasks.id", async () => {
    const login = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const get = async (path: string) => (await (await demoFetch(new Request(`http://demo.nominara.internal${path}`, { headers: { cookie } }))).json()).data;
    const items: ActionItem[] = await get(`/v1/workspaces/${DEMO_WORKSPACE_ID}/action-items?limit=100`);
    const kinds = new Set(items.map((i) => i.primary_action.kind));
    expect(kinds.has("open_task")).toBe(true);
    for (const i of items) {
      const { kind, target } = i.primary_action;
      if (kind === "open_task") expect(target).toBe(i.id);
      if (kind === "open_playbook") expect(target).not.toMatch(/\./); // a slug, not a domain
      if (kind === "diagnose") expect((await get(`/v1/projects/${i.project_id}/displacements`)).map((d: { event_id: string }) => d.event_id)).toContain(target);
      if (kind === "copy_patch") expect((await get(`/v1/projects/${i.project_id}/aux-findings`)).map((f: { finding_id: string }) => f.finding_id)).toContain(target);
    }
  });
});

describe("STORY-147-R / NFR-UI-05: the four async states", () => {
  it("loading: skeleton rows, no spinner-only screen, no list", () => {
    const { container } = render(<ActionItems {...base} items={undefined} loading />);
    expect(container.querySelectorAll('[aria-hidden="true"].animate-pulse')).toHaveLength(4);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("empty: says what appears here, with the next action's context", () => {
    render(<ActionItems {...base} items={[]} />);
    expect(screen.getByText("Nothing to act on")).toBeInTheDocument();
  });

  it("error: an alert with the message and a working Retry (503 / unreachable API)", async () => {
    const onRetry = vi.fn();
    render(<ActionItems {...base} items={undefined} error="The service could not be reached." onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The service could not be reached.");
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("partial: the Command Center view (limit) says it shows the top of a longer queue", () => {
    const many = Array.from({ length: 8 }, (_, n) => item({ id: `id-${n}`, title: `Task ${n}` }));
    render(<ActionItems {...base} items={many} limit={6} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("status")).toHaveTextContent(/6 of 8/);
  });

  it("partial: more pages behind the cursor are announced and Load more fetches them", async () => {
    const onLoadMore = vi.fn();
    render(<ActionItems {...base} items={[item()]} hasMore onLoadMore={onLoadMore} />);
    expect(screen.getByRole("status")).toHaveTextContent(/more/i);
    await userEvent.click(screen.getByRole("button", { name: /load more/i }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});

describe("STORY-147-R: keyboard path (ui-ux §12)", () => {
  it("filters, then each row's task and action links are reachable by Tab in reading order, with no positive tabindex", async () => {
    const user = userEvent.setup();
    const { container } = render(<ActionItems {...base} items={[item({ id: "a", primary_action: { kind: "diagnose", target: "d" } }), item({ id: "b" })]} />);
    expect(container.querySelectorAll("[tabindex]:not([tabindex='0']):not([tabindex='-1'])")).toHaveLength(0);
    const order: string[] = [];
    for (let n = 0; n < 8; n++) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      order.push(el.getAttribute("aria-label") ?? el.id ?? el.textContent ?? "");
    }
    expect(order.slice(0, 3)).toEqual(["ai-sev", "ai-kind", "ai-proj"]);
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]!).getAllByRole("link").length).toBeGreaterThanOrEqual(1);
    for (const l of screen.getAllByRole("link")) expect(l).not.toHaveAttribute("tabindex", "-1");
  });

  it("an unrated severity says so and never shows as low", () => {
    render(<ActionItems {...base} items={[item({ severity: null })]} />);
    const row = within(screen.getByRole("listitem"));
    expect(row.getByText("Unrated")).toBeInTheDocument();
    expect(row.queryByText("Low")).toBeNull();
  });
});
