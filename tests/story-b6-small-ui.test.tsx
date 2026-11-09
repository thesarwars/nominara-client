import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fail } from "./helpers/plan-change";

vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({
    ws: "w1",
    me: { data: { user: { user_id: "u1", email: "o@acme.test" } } },
    ents: { data: { plan_key: "growth", entitlement_version: 1, entitlements: {} } },
    projects: { isLoading: false, data: [{ id: "p1", name: "Acme", slug: "acme", root_domain: "acme.test" }] },
  }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<object>()), useWorkspaces: () => ({ data: [{ workspace_id: "w1", role: "owner" }] }) }));
vi.mock("@/lib/api/settings", () => ({ getWorkspace: vi.fn(), updateWorkspace: vi.fn(), deleteWorkspace: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ updateProjectEngines: vi.fn(), listProjects: vi.fn() }));
vi.mock("@/lib/api/engines", () => ({ getEngineStatus: vi.fn() }));
vi.mock("@/components/settings/StepUpDialog", () => ({ StepUpDialog: (p: { open: boolean; onVerified: () => void }) => (p.open ? <button onClick={p.onVerified}>verify step-up</button> : null) }));
import * as engines from "@/lib/api/engines";
import * as projects from "@/lib/api/projects";
import * as settings from "@/lib/api/settings";
import { EngineSettings } from "@/components/settings/EngineSettings";
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";

const s = vi.mocked(settings);
const row = { id: "w1", name: "acme", slug: "acme", org_type: "in_house", region: "us-east-1", timezone: "UTC", plan_key: "growth", entitlement_version: 1, status: "active", created_at: "x", updated_at: "x", deletion_scheduled_at: null };
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe("STORY-083a delete workspace", () => {
  const open = async () => {
    s.getWorkspace.mockResolvedValue({ ok: true, status: 200, data: row, wallet: null, etag: '"v1"' } as never);
    wrap(<WorkspaceSettings />);
    await userEvent.click(await screen.findByRole("button", { name: /delete workspace…/i }));
    await userEvent.type(await screen.findByLabelText(/to confirm/i), "acme");
  };

  it("STORY-083a: the dialog says billing ends at the close of the paid period with no refund, before anything is sent", async () => {
    await open();
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByText(/billing ends at the close of the current paid period/i)).toBeTruthy();
    expect(within(dlg).getByText(/no refund/i)).toBeTruthy();
    expect(s.deleteWorkspace).not.toHaveBeenCalled();
  });

  it("STORY-083a: a step_up_required answer opens the step-up dialog and the delete is retried with the same slug once verified", async () => {
    await open();
    s.deleteWorkspace.mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["email_otp"] }) as never).mockResolvedValueOnce({ ok: true, status: 202, data: { ...row, status: "pending_deletion", deletion_scheduled_at: "2026-12-09T00:00:00Z" }, wallet: null } as never);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^delete workspace$/i }));
    await userEvent.click(await screen.findByRole("button", { name: /verify step-up/i }));
    await waitFor(() => expect(s.deleteWorkspace).toHaveBeenCalledTimes(2));
    expect(s.deleteWorkspace).toHaveBeenLastCalledWith("w1", "acme");
  });
});

describe("project engine settings", () => {
  const catalog = { ok: true, status: 200, wallet: null, data: { engines: [{ engine_key: "gemini", status: "active" }, { engine_key: "claude", status: "active" }], generated_at: "x" } } as never;

  it("STORY-B6-ENGINES: only the changed engine is sent, the answer's effective state is shown, and the current setting is not invented before a save", async () => {
    vi.mocked(engines.getEngineStatus).mockResolvedValue(catalog);
    vi.mocked(projects.updateProjectEngines).mockResolvedValue({ ok: true, status: 200, wallet: null, data: { project_id: "p1", engines: [{ engine_key: "gemini", display_name: "Gemini", enabled: false, weight: 1, sample_count: 1 }, { engine_key: "claude", display_name: "Claude", enabled: true, weight: 1, sample_count: 1 }] } } as never);
    wrap(<EngineSettings />);
    expect(await screen.findByText(/current setting is shown after you save/i)).toBeTruthy();
    await userEvent.selectOptions(await screen.findByLabelText(/gemini.*status/i), "off");
    await userEvent.click(screen.getByRole("button", { name: /save engines for acme/i }));
    await waitFor(() => expect(projects.updateProjectEngines).toHaveBeenCalledWith("p1", [{ engine_key: "gemini", enabled: false }]));
    expect(await screen.findByText(/gemini: off/i)).toBeTruthy();
  });

  it("STORY-B6-ENGINES: saving with nothing changed is disabled, and a refusal is shown with its reason", async () => {
    vi.mocked(engines.getEngineStatus).mockResolvedValue(catalog);
    vi.mocked(projects.updateProjectEngines).mockResolvedValue(fail(400, "unsupported_engine") as never);
    wrap(<EngineSettings />);
    const save = await screen.findByRole("button", { name: /save engines for acme/i });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText(/claude.*status/i), "on");
    await userEvent.click(save);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
