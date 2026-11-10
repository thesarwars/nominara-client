import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), back: vi.fn() }) }));
vi.mock("@/lib/api/session", () => ({ getMe: vi.fn(), savePersona: vi.fn() }));
vi.mock("@/lib/api/notifications", () => ({ getNotificationPreferences: vi.fn(), updateSentimentAlerts: vi.fn(), updateNotificationPreferences: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ createWorkspace: vi.fn(), inviteMember: vi.fn(), startCheckout: vi.fn() }));
let activeWs: string | null = null;
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return { ...real, useWorkspaceId: () => activeWs, useMe: () => ({ data: { persona: null, active_workspace_id: activeWs, user: { user_id: "u1" } } }) };
});
import * as notifications from "@/lib/api/notifications";
import * as session from "@/lib/api/session";
import * as workspaces from "@/lib/api/workspaces";
import { PersonaStep } from "@/components/onboarding/PersonaStep";
import { WorkspaceStep } from "@/components/onboarding/WorkspaceStep";
import { SentimentAlertsSettings } from "@/components/settings/SentimentAlertsSettings";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const bad = (message = "Could not save.") => ({ ok: false, status: 500, error: { code: "internal_error", message, request_id: "r" }, wallet: null }) as never;
const prefs = (sentiment_alerts: boolean) => ok({ digest_cadence: "weekly", is_default: true, sentiment_alerts });
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  vi.resetAllMocks();
  push.mockReset();
  activeWs = null;
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  vi.mocked(session.savePersona).mockResolvedValue(ok({}));
  vi.mocked(notifications.getNotificationPreferences).mockResolvedValue(prefs(true));
  vi.mocked(notifications.updateSentimentAlerts).mockResolvedValue(prefs(false));
  vi.mocked(workspaces.createWorkspace).mockResolvedValue(ok({ id: "w1" }));
  vi.mocked(workspaces.inviteMember).mockResolvedValue(ok({}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("STORY-195 AC5 / decision 96(a): Settings shows the sentiment-alerts toggle", () => {
  it("reads the member's own setting, says plainly that it only affects them, and writes the change", async () => {
    const u = userEvent.setup();
    activeWs = "w1";
    wrap(<SentimentAlertsSettings />);
    const box = await screen.findByRole("checkbox", { name: /sentiment alerts/i });
    expect(box).toBeChecked();
    expect(screen.getByText(/only affects you/i)).toBeInTheDocument();
    expect(screen.getByText(/email and your inbox/i)).toBeInTheDocument();
    vi.mocked(notifications.getNotificationPreferences).mockResolvedValue(prefs(false));
    await u.click(box);
    await waitFor(() => expect(notifications.updateSentimentAlerts).toHaveBeenCalledWith("w1", false));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /sentiment alerts/i })).not.toBeChecked());
  });

  it("a failed save says so and leaves the toggle as the server has it", async () => {
    const u = userEvent.setup();
    activeWs = "w1";
    vi.mocked(notifications.updateSentimentAlerts).mockResolvedValue(bad("Could not save."));
    wrap(<SentimentAlertsSettings />);
    await u.click(await screen.findByRole("checkbox", { name: /sentiment alerts/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn.t save.*could not save/i);
    expect(screen.getByRole("checkbox", { name: /sentiment alerts/i })).toBeChecked();
  });

  it("when the setting cannot be read, it shows an error with retry and offers no toggle (never a guessed 'on')", async () => {
    activeWs = "w1";
    vi.mocked(notifications.getNotificationPreferences).mockResolvedValue(bad("boom"));
    wrap(<SentimentAlertsSettings />);
    expect(await screen.findByText(/couldn.t load your alert settings/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeEnabled();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("STORY-195 AC5 / decision 96(a): the onboarding persona step can turn it off for this member", () => {
  const field = () => screen.getByRole("checkbox", { name: /sentiment alerts/i });
  const pickPersona = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.click(screen.getByRole("radio", { name: /our own brand/i }));
    await u.click(screen.getByRole("radio", { name: /^one$/i }));
    await u.click(screen.getByRole("radio", { name: /how answers describe our reputation/i }));
  };

  it("is on by default, says it only affects you, and leaving it on writes nothing (null stays the default)", async () => {
    const u = userEvent.setup();
    activeWs = "w1";
    wrap(<PersonaStep />);
    expect(field()).toBeChecked();
    expect(screen.getByText(/only affects you/i)).toBeInTheDocument();
    await pickPersona(u);
    await u.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/workspace"));
    expect(notifications.updateSentimentAlerts).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it("review B8: the copy says which workspace the choice applies to", () => {
    activeWs = "w9";
    const { unmount } = wrap(<PersonaStep />);
    expect(screen.getByText("This applies to your current workspace.")).toBeInTheDocument();
    unmount();
    activeWs = null;
    wrap(<PersonaStep />);
    expect(screen.getByText("This applies to the workspace you create next.")).toBeInTheDocument();
  });

  it("with no workspace yet, turning it off is held for the workspace step; nothing is sent to a workspace that does not exist", async () => {
    const u = userEvent.setup();
    wrap(<PersonaStep />);
    await u.click(field());
    await pickPersona(u);
    await u.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/workspace"));
    expect(notifications.updateSentimentAlerts).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem("nominara.onboarding.sentiment_alerts")!)).toMatchObject({ userId: "u1" });
  });

  it("with a workspace already, turning it off is written to that workspace for this member", async () => {
    const u = userEvent.setup();
    activeWs = "w9";
    wrap(<PersonaStep />);
    await u.click(field());
    await pickPersona(u);
    await u.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(notifications.updateSentimentAlerts).toHaveBeenCalledWith("w9", false));
    expect(sessionStorage.length).toBe(0);
  });

  it("skipping the questions still honours a switched-off toggle", async () => {
    const u = userEvent.setup();
    wrap(<PersonaStep />);
    await u.click(field());
    await u.click(screen.getByRole("button", { name: /skip/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/workspace"));
    expect(JSON.parse(sessionStorage.getItem("nominara.onboarding.sentiment_alerts")!)).toMatchObject({ userId: "u1" });
  });

  it("a write that fails says so and does not block the step (it can be changed in Settings > Preferences)", async () => {
    const u = userEvent.setup();
    activeWs = "w9";
    vi.mocked(notifications.updateSentimentAlerts).mockResolvedValue(bad("nope"));
    wrap(<PersonaStep />);
    await u.click(field());
    await pickPersona(u);
    await u.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/settings.*preferences/i);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("STORY-195 AC5: the workspace step applies the held choice once the workspace exists", () => {
  const create = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await u.click(screen.getByRole("radio", { name: /free/i }));
    await u.click(screen.getByRole("button", { name: /^create workspace$/i }));
  };

  it("a held 'off' is written to the new workspace after the switch, then cleared", async () => {
    const u = userEvent.setup();
    sessionStorage.setItem("nominara.onboarding.sentiment_alerts", JSON.stringify({ userId: "u1", at: Date.now() }));
    wrap(<WorkspaceStep />);
    await create(u);
    await waitFor(() => expect(notifications.updateSentimentAlerts).toHaveBeenCalledWith("w1", false));
    expect(vi.mocked(fetch).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(notifications.updateSentimentAlerts).mock.invocationCallOrder[0]!);
    expect(sessionStorage.length).toBe(0);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tools"));
  });

  it("nothing held means nothing written", async () => {
    const u = userEvent.setup();
    wrap(<WorkspaceStep />);
    await create(u);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tools"));
    expect(notifications.updateSentimentAlerts).not.toHaveBeenCalled();
  });

  it("a failed write is said in words and does not undo the workspace", async () => {
    const u = userEvent.setup();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sessionStorage.setItem("nominara.onboarding.sentiment_alerts", JSON.stringify({ userId: "u1", at: Date.now() }));
    vi.mocked(notifications.updateSentimentAlerts).mockResolvedValue(bad("nope"));
    wrap(<WorkspaceStep />);
    await create(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/workspace created.*sentiment alerts.*settings.*preferences/i);
    void u;
    vi.useRealTimers();
  });
});
