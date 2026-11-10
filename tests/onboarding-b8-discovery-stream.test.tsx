import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/projects", () => ({ getDiscovery: vi.fn(), confirmDiscovery: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ retryFirstRun: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
vi.mock("@/lib/realtime/live-runs", () => ({ useLiveRunForProject: () => undefined, setLiveRun: vi.fn() }));
import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";
import { DISCOVERY_POLL_MS } from "@/lib/onboarding/discovery";
import { FirstResults } from "@/components/overview/FirstResults";

/** The discovery line is a role=status whose text is its name (a status takes no name from content, and carries no aria-label that would hide the text). */
const discoveryStatus = () => screen.queryAllByRole("status").find((e) => /reading your site|only read part|couldn.t read|fields? found so far/i.test(e.textContent ?? "")) ?? null;

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const base = { duration_ms: null, competitors_proposed: [], prompts_generated: [], prompts_free_remaining: 10, credits_charged: 0, low_confidence_fields: [] };
const brand = { value: "Acme", confidence: 0.97, source: "Organization schema" };
const cat = { value: "crm", confidence: 0.41, source: "text classification" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([{ slug: "crm", name: "CRM software", parent_slug: "software", parent_name: "Software", description: "x" }]));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FirstResults ws="w1" projectId="p1" engineCount={3} onDone={vi.fn()} /></QueryClientProvider>);

describe("STORY-195 AC6 / STORY-088 scenario 17: discovery fields appear as they are written", () => {
  it("while discovery runs, each field found so far shows its confidence, its source and whether the operator edited it", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok({ ...base, discovery_status: "running", fields: { brand_name: brand, locale: { value: "en-US", confidence: 0.8, source: "html lang", user_edited: true } } }));
    mount();
    const item = (await screen.findByText("Acme")).closest("li")!;
    expect(within(item).getByText(/97%/)).toBeInTheDocument();
    expect(within(item).getByText(/Organization schema/)).toBeInTheDocument();
    const edited = screen.getByText("en-US").closest("li")!;
    expect(within(edited).getByText(/edited by you/i)).toBeInTheDocument();
    expect(within(item).queryByText(/edited by you/i)).toBeNull();
    expect(discoveryStatus()!).toHaveTextContent(/still reading your site.*2 fields found so far/i);
  });

  it("a field written after the first read appears on the next poll without a reload, and the status line goes when discovery completes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(projects.getDiscovery)
      .mockResolvedValueOnce(ok({ ...base, discovery_status: "running", fields: { brand_name: brand } }))
      .mockResolvedValueOnce(ok({ ...base, discovery_status: "running", fields: { brand_name: brand, category: cat }, low_confidence_fields: ["category"] }))
      .mockResolvedValue(ok({ ...base, discovery_status: "completed", duration_ms: 6000, fields: { brand_name: brand, category: cat }, low_confidence_fields: ["category"] }));
    mount();
    await screen.findByText("Acme");
    expect(screen.queryByText(/41%/)).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(DISCOVERY_POLL_MS + 50)));
    expect(await screen.findByText(/41% · confirm/)).toBeInTheDocument();
    expect(discoveryStatus()!).toHaveTextContent(/2 fields found so far/i);
    await act(async () => void (await vi.advanceTimersByTimeAsync(DISCOVERY_POLL_MS + 50)));
    expect(discoveryStatus()).toBeNull();
    const calls = vi.mocked(projects.getDiscovery).mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(DISCOVERY_POLL_MS * 5)));
    expect(vi.mocked(projects.getDiscovery)).toHaveBeenCalledTimes(calls); // settled: polling stops
  });

  it("a confirmation during the pass is allowed: a low-confidence field offers Confirm while discovery is still running", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok({ ...base, discovery_status: "running", fields: { category: cat }, low_confidence_fields: ["category"] }));
    vi.mocked(projects.confirmDiscovery).mockResolvedValue(ok({ ...base, discovery_status: "running", fields: { category: { ...cat, confidence: 1, user_edited: true } } }));
    mount();
    await u.click(await screen.findByRole("button", { name: /confirm category/i }));
    expect(projects.confirmDiscovery).toHaveBeenCalledWith("p1", { category: { decision: "accept" } });
  });

  it("with no field written yet the panel says discovery has started, rather than showing nothing", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok({ ...base, discovery_status: "running", fields: {} }));
    mount();
    expect(await waitFor(() => expect(discoveryStatus()).toBeTruthy()).then(() => discoveryStatus()!)).toHaveTextContent(/still reading your site.*no fields yet/i);
  });

  it("a partial or failed discovery says so plainly, keeps the fields that were found, and charges nothing", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok({ ...base, discovery_status: "partial", fields: { brand_name: brand } }));
    mount();
    expect(await screen.findByText("Acme")).toBeInTheDocument();
    expect(discoveryStatus()!).toHaveTextContent(/only read part of your site.*nothing was charged/i);
    cleanup();
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok({ ...base, discovery_status: "failed", fields: {} }));
    mount();
    expect(await waitFor(() => expect(discoveryStatus()).toBeTruthy()).then(() => discoveryStatus()!)).toHaveTextContent(/couldn.t read your site.*nothing was charged/i);
  });
});
