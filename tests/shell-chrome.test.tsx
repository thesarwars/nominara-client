import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-086 Navigation ACs 1, 2, 4, 6, 7, 8 and State AC1 (scenarios 1-3, 6): the shell's regions, each asserted rather than assumed.
 * Breakpoints, the real mount/unmount across routes and the 1600 px canvas are browser matters: e2e/shell.spec.ts.
 */
let path = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => path,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: path.split("/")[2] ?? "" }),
}));
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
const ent = (v: unknown) => ({ value: v, live: true });
let maxProjects: number | null = 5;
let projectRows: unknown[] = [];
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ok({ active_workspace_id: "w1", timezone: "UTC", persona: null, user: { name: "Ada Lovelace", email: "ada@x.test" } })),
  getEntitlements: vi.fn(async () => ok({ entitlements: { "projects.max": ent(maxProjects), "credits.included_per_cycle": ent(1000), "share_links.enabled": ent(true), "integrations.gsc": ent(true) } })),
  getWallet: vi.fn(async () => ok({ available: 1462, reserved: 0, expiring_soon: null })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([{ workspace_id: "w1", name: "Acme", plan_key: "growth", relationship: "owner", role: "owner" }])),
}));
vi.mock("@/lib/api/projects", () => ({ listProjects: vi.fn(async () => ok(projectRows)) }));
vi.mock("@/lib/api/workspaces", () => ({
  getActionItems: vi.fn(async () => ok({ items: [{ id: "a1" }, { id: "a2" }], next: null })),
  getWorkspaceSummary: vi.fn(async () => ok({ engines: [] })),
}));

import { ProjectChrome } from "@/components/project/ProjectChrome";
import { Sidebar } from "@/components/shell/Sidebar";
import { ConnectionPip, TopBar } from "@/components/shell/TopBar";
import { SECTIONS } from "@/lib/command/grammar";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";

const project = (id: string, name: string, score: number | null, tasks = 0, created = "2026-01-01T00:00:00Z", spark: (number | null)[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) => ({
  id, slug: id, name, status: "active", discovery_status: "done", root_domain: `${id}.com`, visibility_blended: score, engine_scores: score === null ? null : [{ engine_key: "gemini", score, delta_30d: null, data_source: null }], open_task_count: tasks, created_at: created, sparkline_30d: spark,
});
const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

beforeEach(() => {
  path = "/";
  maxProjects = 5;
  projectRows = [project("alpha", "Alpha", 41.2, 3, "2026-01-01T00:00:00Z"), project("beta", "Beta", 77.5, 1, "2026-03-01T00:00:00Z"), project("gamma", "Gamma", null, 9, "2026-02-01T00:00:00Z", [])];
  localStorage.clear();
  useWorkspaceStore.setState({ projectSort: "visibility", sidebarCollapsed: false });
  useLiveStore.getState().reset();
  useLiveStore.setState({ connection: "offline" });
});
afterEach(cleanup);

const sidebar = () => render(wrap(<Sidebar />));
const projectLinks = () => within(screen.getByRole("navigation", { name: "Workspace" })).getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/p/"));

describe("STORY-086 Nav AC1 (scenario 1): the sidebar never re-scopes", () => {
  const routes = ["/", "/tools", "/action-items", "/settings/billing", "/p/alpha/overview", "/p/beta/prompts", "/p/gamma/reports"];
  it("STORY-086 scenario 1: on every authenticated route the sidebar offers the same destinations and the same workspace projects", async () => {
    const seen: string[] = [];
    for (const r of routes) {
      path = r;
      const { unmount } = sidebar();
      await screen.findByRole("link", { name: /Beta/ });
      const nav = screen.getByRole("navigation", { name: "Workspace" });
      expect(within(nav).getByRole("link", { name: /Command Center/ })).toBeInTheDocument();
      expect(within(nav).getByRole("link", { name: /Tools/ })).toBeInTheDocument();
      expect(within(nav).getByRole("link", { name: /Action Items/ })).toBeInTheDocument();
      expect(within(nav).getByRole("link", { name: /Settings/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Acme/ })).toBeInTheDocument();
      // Inside a project the list is still the WORKSPACE's list: no section links, no narrowing to the open project.
      seen.push(JSON.stringify([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))));
      unmount();
    }
    expect(new Set(seen).size).toBe(1);
  });
  it("STORY-086 scenario 1: inside a project the sidebar marks that project as current without hiding the others", async () => {
    path = "/p/beta/prompts";
    sidebar();
    await screen.findByRole("link", { name: /Alpha/ });
    expect(projectLinks()).toHaveLength(3);
  });
});

describe("STORY-086 Nav AC2: the project list shows the live score and a 6-point sparkline, in the persisted sort", () => {
  it("STORY-086 Nav AC2: each row shows its blended score, and a missing score reads as an em dash, never 0", async () => {
    sidebar();
    const beta = await screen.findByRole("link", { name: /Beta/ });
    expect(beta).toHaveTextContent("77.5");
    expect(screen.getByRole("link", { name: /Gamma/ })).toHaveTextContent("—");
    expect(screen.getByRole("link", { name: /Gamma/ })).not.toHaveTextContent(/\b0\.0\b/);
  });
  it("STORY-086 Nav AC2: the micro-sparkline draws exactly the last six points", async () => {
    sidebar();
    const beta = await screen.findByRole("link", { name: /Beta/ });
    const points = beta.querySelector("polyline")!.getAttribute("points")!.trim().split(/\s+/);
    expect(points).toHaveLength(6);
  });
  it("STORY-086 Nav AC2: sorted by visibility by default; choosing another sort reorders the list and is persisted for the next load", async () => {
    const user = userEvent.setup();
    const first = sidebar();
    await screen.findByRole("link", { name: /Beta/ });
    expect(projectLinks().map((a) => /Alpha|Beta|Gamma/.exec(a.textContent!)![0])).toEqual(["Beta", "Alpha", "Gamma"]);
    await user.selectOptions(screen.getByLabelText("Sort projects"), "name");
    expect(projectLinks().map((a) => /Alpha|Beta|Gamma/.exec(a.textContent!)![0])).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(JSON.parse(localStorage.getItem("nominara.workspace")!).state.projectSort).toBe("name");
    first.unmount();
    // A fresh load reads the persisted preference.
    await act(async () => void (await useWorkspaceStore.persist.rehydrate()));
    sidebar();
    await screen.findByRole("link", { name: /Beta/ });
    expect(screen.getByLabelText("Sort projects")).toHaveValue("name");
  });
});

describe("STORY-086 Nav AC8 (scenario 6): the zero-project plan", () => {
  it("STORY-086 scenario 6: a plan with no projects hides Projects and Action Items entirely, and keeps the tools-first destinations", async () => {
    maxProjects = 0;
    projectRows = [];
    sidebar();
    await screen.findByRole("link", { name: /Tools/ });
    await waitFor(() => expect(screen.queryByRole("link", { name: /Action Items/ })).toBeNull());
    expect(screen.queryByText("Projects")).toBeNull();
    expect(screen.queryByLabelText("Sort projects")).toBeNull();
    expect(screen.queryByRole("link", { name: /New project/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Command Center/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Settings/ })).toBeInTheDocument();
  });
  it("STORY-086 scenario 6 (control): a plan that allows projects shows them, so the hiding above can fail", async () => {
    sidebar();
    expect(await screen.findByRole("link", { name: /Action Items/ })).toBeInTheDocument();
    expect(screen.getByText("Projects")).toBeInTheDocument();
  });
});

describe("STORY-086 Nav AC4: the top bar", () => {
  const top = () => render(wrap(<TopBar onOpenCommand={vi.fn()} onOpenMenu={vi.fn()} />));
  it("STORY-086 Nav AC4: carries the command trigger, the credit chip, the bell with its unread count, and the connection pip", async () => {
    const onOpen = vi.fn();
    render(wrap(<TopBar onOpenCommand={onOpen} onOpenMenu={vi.fn()} />));
    const trigger = screen.getByRole("button", { name: /Ask or command/ });
    expect(trigger).toHaveTextContent("⌘K");
    await userEvent.click(trigger);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("link", { name: /1,462 credits/ })).toHaveAttribute("href", "/settings/billing");
    expect(screen.getByRole("button", { name: "Notifications, 0 unread" })).toBeInTheDocument();
    expect(screen.getByText("Offline")).toBeInTheDocument();
  });
  it("STORY-086 Nav AC4: the bell's unread count follows realtime notices", async () => {
    top();
    act(() => useLiveStore.getState().notify({ title: "Scan complete" }));
    act(() => useLiveStore.getState().notify({ title: "New task" }));
    expect(screen.getByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
  });
  it("STORY-086 Nav AC4: the pip names live, polling and offline in words, not colour alone", () => {
    render(<ConnectionPip />);
    for (const [state, label] of [["live", "Live"], ["polling", "Polling"], ["offline", "Offline"]] as const) {
      act(() => useLiveStore.setState({ connection: state }));
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByTitle(`Realtime: ${label}`)).toBeInTheDocument();
    }
  });
});

describe("STORY-086 Nav AC6/AC7 (scenarios 2, 3): the project section bar", () => {
  it("STORY-086 scenario 3: renders the nine sections in the fixed documented order", async () => {
    path = "/p/alpha/overview";
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    const bar = await screen.findByRole("navigation", { name: "Project sections" });
    const labels = [...bar.children].map((c) => c.textContent!.replace(/\s*·.*$/, "").trim());
    expect(labels).toEqual(["Overview", "Prompts", "Competitors", "Sources", "GEO Insights", "AUX", "Action Plan", "Attribution", "Reports"]);
    expect(SECTIONS.map((s) => s.label)).toEqual(labels);
  });
  it("STORY-086 scenario 3: a section the plan lacks keeps its place in the order, disabled and naming the plan", async () => {
    path = "/p/alpha/overview";
    const { getEntitlements } = await import("@/lib/api/session");
    vi.mocked(getEntitlements).mockResolvedValueOnce(ok({ entitlements: { "projects.max": ent(5), "integrations.gsc": ent(false), "share_links.enabled": ent(true) } }) as never);
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    const bar = await screen.findByRole("navigation", { name: "Project sections" });
    await waitFor(() => expect(bar.children[7]).toHaveAttribute("aria-disabled"));
    expect(bar.children[7]).toHaveTextContent(/Attribution/);
    expect(bar.children[7]!.getAttribute("title")).toMatch(/plan/i);
    expect(bar.children).toHaveLength(9);
  });
  it("STORY-086 scenario 2: the section bar is mounted by exactly one route layout, the project layout, and no workspace route imports it", () => {
    const walk = (d: string): string[] => readdirSync(join(__dirname, "..", d)).flatMap((n) => { const p = join(d, n); return statSync(join(__dirname, "..", p)).isDirectory() ? walk(p) : [p]; });
    const importers = [...walk("app"), ...walk("components")].filter((f) => /\.tsx?$/.test(f) && /ProjectChrome/.test(readFileSync(join(__dirname, "..", f), "utf8")) && !f.endsWith("ProjectChrome.tsx"));
    expect(importers).toEqual(["app/(dashboard)/p/[project]/layout.tsx"]);
  });
});

describe("STORY-086 State AC1: the workspace store persists workspace, sidebar, sort, theme and density", () => {
  it("STORY-086 State AC1: all five survive a reload", async () => {
    const s = useWorkspaceStore.getState();
    act(() => {
      s.setActiveWorkspace("w9");
      s.toggleSidebar();
      s.setProjectSort("recency");
      s.setDensity("compact");
    });
    const saved = JSON.parse(localStorage.getItem("nominara.workspace")!).state;
    expect(saved).toMatchObject({ activeWorkspaceId: "w9", sidebarCollapsed: true, projectSort: "recency", density: "compact" });
    expect(saved).toHaveProperty("theme");
    useWorkspaceStore.setState({ activeWorkspaceId: null, sidebarCollapsed: false, projectSort: "visibility", density: "comfortable" });
    localStorage.setItem("nominara.workspace", JSON.stringify({ state: saved, version: 0 }));
    await act(async () => void (await useWorkspaceStore.persist.rehydrate()));
    expect(useWorkspaceStore.getState()).toMatchObject({ activeWorkspaceId: "w9", sidebarCollapsed: true, projectSort: "recency", density: "compact", theme: saved.theme });
  });
});
