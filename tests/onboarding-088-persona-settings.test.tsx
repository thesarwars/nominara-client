import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/session", () => ({ getMe: vi.fn(), savePersona: vi.fn() }));
vi.mock("@/lib/api/notifications", () => ({ getNotificationPreferences: vi.fn(async () => ({ ok: true, status: 200, data: { digest_cadence: "weekly", is_default: true, sentiment_alerts: true }, wallet: null })), updateSentimentAlerts: vi.fn() }));
import * as session from "@/lib/api/session";
import { PersonaSettings } from "@/components/settings/PersonaSettings";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const me = (persona: unknown) => ok({ active_workspace_id: "w1", persona });
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PersonaSettings /></QueryClientProvider>);

describe("STORY-088 persona defaults in settings", () => {
  it("FR-ONB-02 / scenario 5: the defaults the saved persona set are visible", async () => {
    vi.mocked(session.getMe).mockResolvedValue(me({ org_type: "agency", volume: "6_20", focus: "technical_seo", skipped: false }));
    mount();
    expect(await screen.findByText(/white-label and client reporting in your navigation: on/i)).toBeInTheDocument();
    expect(screen.getByText(/projects open on: aux/i)).toBeInTheDocument();
    // Sentiment alerts are not a persona default any more (decision 96a: on for every member until they turn it off): they are the member's own toggle, tested in onboarding-b8-sentiment-alerts.
    expect(screen.queryByText(/sentiment alerts: (on|off)/i)).toBeNull();
  });

  it("FR-ONB-02 / scenario 5: when the saved persona cannot be loaded, the panel shows an error with retry and offers no save", async () => {
    vi.mocked(session.getMe).mockResolvedValue({ ok: false, status: 500, error: { code: "internal", message: "boom" }, wallet: null } as never);
    mount();
    expect(await screen.findByText(/couldn.t load your defaults/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /save defaults/i })).toBeNull();
  });

  it("FR-ONB-02 / scenario 5: a skipped persona shows the mixed defaults", async () => {
    vi.mocked(session.getMe).mockResolvedValue(me({ org_type: null, volume: null, focus: null, skipped: true }));
    mount();
    expect(await screen.findByText(/projects open on: overview/i)).toBeInTheDocument();
    expect(screen.getByText(/white-label and client reporting in your navigation: off/i)).toBeInTheDocument();
  });

  it("FR-ONB-02 / scenario 5: the defaults are reversible - changing an answer saves the new persona", async () => {
    const u = userEvent.setup();
    vi.mocked(session.getMe).mockResolvedValue(me({ org_type: "agency", volume: "6_20", focus: "technical_seo", skipped: false }));
    vi.mocked(session.savePersona).mockResolvedValue(me({}));
    mount();
    await u.click(await screen.findByRole("radio", { name: /our own brand/i }));
    await u.click(screen.getByRole("radio", { name: /how answers describe our reputation/i }));
    await u.click(screen.getByRole("button", { name: /save defaults/i }));
    await waitFor(() => expect(session.savePersona).toHaveBeenCalledWith({ org_type: "in_house", volume: "6_20", focus: "corporate_pr", skipped: false }));
  });

  it("FR-ONB-02 / scenario 5: resetting returns to the mixed defaults", async () => {
    const u = userEvent.setup();
    vi.mocked(session.getMe).mockResolvedValue(me({ org_type: "agency", volume: "6_20", focus: "technical_seo", skipped: false }));
    vi.mocked(session.savePersona).mockResolvedValue(me({}));
    mount();
    await u.click(await screen.findByRole("button", { name: /reset to mixed defaults/i }));
    await waitFor(() => expect(session.savePersona).toHaveBeenCalledWith({ org_type: null, volume: null, focus: null, skipped: true }));
  });
});
