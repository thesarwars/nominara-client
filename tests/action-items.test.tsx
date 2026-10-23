import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionItems } from "@/components/command-center/ActionItems";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";
import type { ActionItem } from "@/lib/api/contract";

afterEach(cleanup);

const item = (over: Partial<ActionItem> = {}): ActionItem => {
  const row = {
    id: "11111111-1111-4111-8111-111111111111", short_ref: "HUB-140", project_id: "22222222-2222-4222-8222-222222222222", project_name: "HubSpot CRM", project_slug: "hubspot-crm",
    code: "AUX-R-014", title: "Add JSON-LD Product featureList", severity: "high", source: "aux", kind: "technical", impact: 74, effort: "s",
    primary_action: { kind: "open_task", target: "11111111-1111-4111-8111-111111111111" }, created_at: "2026-10-01T00:00:00Z", ...over,
  } as const;
  // The contract: `projects` names every project the row stands for, the row's own project first; an uncollapsed row is exactly its own.
  return { project_count: 1, projects: [{ id: row.project_id, name: row.project_name, slug: row.project_slug }], ...row } as ActionItem;
};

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
      if (kind === "diagnose") expect((await get(`/v1/projects/${i.project_id}/displacements`)).map((d: { id: string }) => d.id)).toContain(target);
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

describe("STORY-147 AC4: the three filters narrow, and the list is never re-ordered", () => {
  // The server's order is the contract, so it must be monotonic on NO field (id, title, impact, severity,
  // project): each filter case below then proves order preservation on its own, whatever a re-sort keyed on.
  const served = [
    item({ id: "3", title: "t3", severity: "high", kind: "technical", impact: 50, project_slug: "beta", project_name: "Beta" }),
    item({ id: "1", title: "t1", severity: "low", kind: "content", impact: 60, project_slug: "beta", project_name: "Beta" }),
    item({ id: "5", title: "t5", severity: "high", kind: "technical", impact: 90, project_slug: "alpha", project_name: "Alpha" }),
    item({ id: "2", title: "t2", severity: "critical", kind: "technical", impact: 5, project_slug: "beta", project_name: "Beta" }),
    item({ id: "4", title: "t4", severity: "high", kind: "authority", impact: 20, project_slug: "alpha", project_name: "Alpha" }),
  ];
  const titles = () => screen.queryAllByRole("listitem").map((li) => /t\d/.exec(li.textContent ?? "")![0]);

  it("STORY-147 AC4: unfiltered, the rows are in exactly the server's order", () => {
    render(<ActionItems {...base} items={served} />);
    expect(titles()).toEqual(["t3", "t1", "t5", "t2", "t4"]);
  });
  it("STORY-147 AC4: severity narrows to that severity, keeping the server order", async () => {
    render(<ActionItems {...base} items={served} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Severity"), "high");
    expect(titles()).toEqual(["t3", "t5", "t4"]);
  });
  it("STORY-147 AC4: type narrows to that type, keeping the server order", async () => {
    render(<ActionItems {...base} items={served} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Type"), "technical");
    expect(titles()).toEqual(["t3", "t5", "t2"]);
  });
  it("STORY-147 AC4: project narrows to that project, keeping the server order", async () => {
    render(<ActionItems {...base} items={served} />);
    await userEvent.setup().selectOptions(screen.getByLabelText("Project"), "beta");
    expect(titles()).toEqual(["t3", "t1", "t2"]);
  });
  it("STORY-147 AC4: the filters compose (AND), and clearing them restores the whole list in order", async () => {
    const user = userEvent.setup();
    render(<ActionItems {...base} items={served} />);
    await user.selectOptions(screen.getByLabelText("Severity"), "high");
    await user.selectOptions(screen.getByLabelText("Project"), "alpha");
    expect(titles()).toEqual(["t5", "t4"]);
    await user.selectOptions(screen.getByLabelText("Severity"), "");
    await user.selectOptions(screen.getByLabelText("Project"), "");
    expect(titles()).toEqual(["t3", "t1", "t5", "t2", "t4"]);
  });
  it("STORY-147 AC2: the heading count is the em dash while there are no items, and the real length once there are", () => {
    const { rerender } = render(<ActionItems {...base} items={undefined} loading />);
    expect(screen.getByRole("heading", { name: /Cross-project action items/ })).toHaveTextContent("(—)");
    rerender(<ActionItems {...base} items={served} />);
    expect(screen.getByRole("heading", { name: /Cross-project action items/ })).toHaveTextContent("(5)");
    rerender(<ActionItems {...base} items={served} hasMore />);
    expect(screen.getByRole("heading", { name: /Cross-project action items/ })).toHaveTextContent("(5+)");
  });
  it("STORY-147 AC2: an error leaves the count as the em dash, never (0)", () => {
    render(<ActionItems {...base} items={undefined} error="down" />);
    const h = screen.getByRole("heading", { name: /Cross-project action items/ });
    expect(h).toHaveTextContent("(—)");
    expect(h).not.toHaveTextContent("(0)");
  });
});


describe("STORY-064: a row collapsed across projects", () => {
  const acme = { id: "33333333-3333-4333-8333-333333333333", name: "Acme", slug: "acme" };
  const hub = { id: "22222222-2222-4222-8222-222222222222", name: "HubSpot CRM", slug: "hubspot-crm" };
  const collapsed = item({ id: "x", title: "Fix robots.txt", project_count: 2, projects: [hub, acme] });

  it("says how many other projects it stands for, naming them on hover", () => {
    render(<ActionItems {...base} items={[collapsed]} />);
    const more = screen.getByText("+1 more project");
    expect(more.getAttribute("title")).toBe("HubSpot CRM, Acme");
  });

  it("an uncollapsed row shows no count", () => {
    render(<ActionItems {...base} items={[item()]} />);
    expect(screen.queryByText(/more project/)).toBeNull();
  });

  it("the project filter offers and matches every project a collapsed row stands for, not only its own", async () => {
    render(<ActionItems {...base} items={[collapsed, item({ id: "y", title: "Other task" })]} />);
    const select = screen.getByRole("combobox", { name: /project/i });
    expect(within(select).getByRole("option", { name: "Acme" })).toBeTruthy();
    await userEvent.selectOptions(select, "acme");
    expect(screen.getByText("Fix robots.txt")).toBeTruthy();
    expect(screen.queryByText("Other task")).toBeNull();
  });
});
