import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, LedgerEntry } from "@/lib/api/contract";

/** STORY-096 Billing & Usage: scenarios 10-13 over the real component; only the endpoints are stubbed. */
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/billing" }));
const shell = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell.value }));
vi.mock("@/lib/api/settings", () => ({
  getLedger: vi.fn(),
  getUsage: vi.fn(async () => ({ ok: true, data: { pdf_exports: { used: 0, cap: null } }, wallet: null })),
  listCreditPacks: vi.fn(async () => ({ ok: true, data: [], wallet: null })),
  listInvoices: vi.fn(async () => ({ ok: true, data: [], wallet: null })),
  setAutoTopup: vi.fn(),
}));
vi.mock("@/lib/api/workspaces", () => ({ listMembers: vi.fn() }));
vi.mock("@/components/settings/CreditPacks", () => ({ CreditPacks: () => null }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
import * as settings from "@/lib/api/settings";
import * as workspaces from "@/lib/api/workspaces";
import { useToasts } from "@/components/feedback/toast";
import { BillingSettings } from "@/components/settings/BillingSettings";
import { COMMAND_PARSE_CREDITS, priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";

const s = vi.mocked(settings);
const entry = (over: Partial<LedgerEntry> & { id: string }): LedgerEntry =>
  ({ entry_type: "commit", action_code: "manual_scan", credits: -500, bucket: "included", included_after: 0, purchased_after: 0, reserved_after: 0, actor_id: "u-ada", actor_pseudonym: null, actor_type: "user", project_id: "p1", reference_type: "run", reference_id: null, unit_detail: null, reason: null, occurred_at: "2026-10-20T10:00:00Z", ...over }) as LedgerEntry;
const page = (data: LedgerEntry[], next: string | null): ApiResult<LedgerEntry[]> => ({ ok: true, status: 200, data, wallet: null, pagination: { cursor_next: next, has_more: next !== null, limit: 50 } }) as unknown as ApiResult<LedgerEntry[]>;
const wallet = (over: Record<string, unknown> = {}) => ({ data: { available: 100, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z", auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false }, ...over } });
let clicked: string[];
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BillingSettings />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useToasts.setState({ toasts: [] });
  vi.mocked(workspaces.listMembers).mockResolvedValue({ ok: true, status: 200, data: [{ id: "m1", user_id: "u-ada", name: "Ada Admin", email: "ada@x.test" }, { id: "m2", user_id: "u-bo", name: "", email: "bo@x.test" }], wallet: null } as never);
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(decodeURIComponent(this.href));
  });
  shell.value = {
    ws: "w1",
    me: { data: { timezone: "UTC" } },
    projects: { data: [{ id: "p1", name: "Acme", slug: "acme" }, { id: "p2", name: "Globex", slug: "globex" }] },
    ents: { data: { plan_key: "growth", entitlements: { "deep_scan.credits": { value: 500, live: true }, "prompts.credits_per_generated": { value: 2, live: true } } } },
    wallet: wallet(),
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("STORY-096 scenario 10: the wallet", () => {
  it("scenario 10: expiring-soon states the credits AND the date they lapse, in the workspace timezone", async () => {
    shell.value = { ...(shell.value as object), wallet: wallet({ expiring_soon: { credits: 750, expires_at: "2026-11-01T00:00:00Z" } }) };
    s.getLedger.mockResolvedValue(page([], null));
    mount();
    expect(await screen.findByText("750 on Nov 01")).toBeTruthy();
  });
  it("scenario 10: nothing expiring renders an em dash, never 0", async () => {
    s.getLedger.mockResolvedValue(page([], null));
    mount();
    const label = await screen.findByText("Expiring soon");
    expect(label.nextElementSibling?.textContent).toBe("—");
  });
});

describe("STORY-096 scenario 11: the consumption schedule is the shared constant, verbatim", () => {
  it("STORY-095 AC12: the wallet's daily meter is read in the served shape: 'N of M' with a cap, 'no daily cap' with cap null (never 'of 0'), and nothing when the wallet sends none", async () => {
    const withDaily = (daily: unknown) => {
      const w = wallet();
      shell.value = { ...(shell.value as object), wallet: { ...w, data: { ...(w.data as object), daily_lookups: daily } } };
    };
    withDaily({ used: 7, cap: 20 });
    const first = mount();
    expect(await screen.findByText(/Tool runs today: 7 of 20 — a separate daily limit, not lifted by buying credits/)).toBeTruthy();
    first.unmount();
    withDaily({ used: 4, cap: null });
    const second = mount();
    expect(await screen.findByText(/Tool runs today: 4, no daily cap on your plan — a separate daily limit/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/of 0\b|undefined/);
    second.unmount();
    withDaily(undefined);
    mount();
    await screen.findByText(/Scheduled scans always cost 0 credits/);
    expect(document.body.textContent).not.toMatch(/Tool runs today/);
  });

  it("scenario 11: every tool row carries its name and every part's price exactly as priceLabel renders it", async () => {
    s.getLedger.mockResolvedValue(page([], null));
    mount();
    for (const t of TOOL_SCHEDULE) {
      const row = (await screen.findByText(t.name)).closest("tr")!;
      for (const p of t.parts) {
        expect(row.textContent).toContain(priceLabel(p.credits));
        if (p.unit && p.credits > 0) expect(row.textContent).toContain(`per ${p.unit}`);
      }
    }
    expect(screen.getByText(/Command bar, server-resolved/).closest("tr")!.textContent).toContain(priceLabel(COMMAND_PARSE_CREDITS));
  });
});

describe("STORY-096 scenario 16/17: limits on the billing screen are the resolved entitlements", () => {
  it("scenario 16: the free-prompt allowance and the pack lifetime follow the entitlements endpoint, and are not stated when it does not send them", async () => {
    s.getLedger.mockResolvedValue(page([], null));
    const ents = (free: number | null) => ({ data: { plan_key: "growth", entitlements: { "prompts.free_at_creation": { value: free, live: true }, "prompts.credits_per_generated": { value: 2, live: true } } } });
    shell.value = { ...(shell.value as object), ents: ents(15) };
    const first = mount();
    expect((await screen.findByText(/Activating a generated prompt/)).textContent).toContain("first 15 free");
    first.unmount();
    shell.value = { ...(shell.value as object), ents: ents(null) };
    mount();
    const row = (await screen.findByText(/Activating a generated prompt/)).textContent!;
    expect(row).not.toMatch(/first \d+ free/);
  });
});

describe("STORY-096 scenario 12: the ledger answers 'what spent my credits' for every debit", () => {
  it("scenario 12: a full page offers Load more, which follows the cursor and appends; the last page offers none", async () => {
    s.getLedger.mockImplementation(async (q) => (q.cursor === "c2" ? page([entry({ id: "old", credits: -77, occurred_at: "2026-08-01T10:00:00Z" })], null) : page([entry({ id: "new", credits: -500 })], "c2")));
    mount();
    await screen.findByText("-500");
    expect(screen.queryByText("-77")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /load more/i }));
    expect(await screen.findByText("-77")).toBeTruthy();
    expect(screen.getByText("-500")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
  });

  it("scenario 12: filtering by actor sends actor_id; the options are the workspace's members by name (then email), never a raw id", async () => {
    s.getLedger.mockResolvedValue(page([entry({ id: "a" }), entry({ id: "b", actor_id: "u-bo" })], null));
    mount();
    await screen.findAllByText("Ada Admin");
    const who = screen.getByRole("combobox", { name: "Actor" });
    await waitFor(() => expect(within(who).getAllByRole("option").map((o) => o.textContent)).toEqual(["All actors", "Ada Admin", "bo@x.test"]));
    expect(screen.getAllByText("bo@x.test").length).toBeGreaterThan(1);
    await userEvent.selectOptions(who, "u-bo");
    await waitFor(() => expect(s.getLedger.mock.calls.some(([q]) => q.actor_id === "u-bo")).toBe(true));
  });

  it("scenario 12: Who keeps the erased member, the API key and a member no longer listed distinct, each labelled", async () => {
    s.getLedger.mockResolvedValue(
      page([entry({ id: "e", actor_id: null, actor_pseudonym: "3f2a9c1e-0000-4000-8000-000000000007" }), entry({ id: "k", actor_id: null, actor_pseudonym: null, actor_type: "api_key" as never }), entry({ id: "g", actor_id: "u-gone-1234", actor_pseudonym: null })], null),
    );
    mount();
    expect(await screen.findByText("Removed member")).toBeTruthy();
    expect(screen.queryByText(/3f2a9c1e/)).toBeNull();
    expect(screen.getByText("API key")).toBeTruthy();
    expect(screen.getByText(/former member.*u-gone-1234/i)).toBeTruthy();
  });

  it("scenario 12: while members are loading, nobody is called a former member and the CSV waits", async () => {
    vi.mocked(workspaces.listMembers).mockReturnValue(new Promise(() => {}));
    s.getLedger.mockResolvedValue(page([entry({ id: "a", actor_id: "u-ada-12345678" })], null));
    mount();
    await screen.findByText("-500");
    expect(screen.queryByText(/former member/i)).toBeNull();
    expect(screen.getByText(/^Member \(u-ada-12/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /csv/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("scenario 12: when members fail to load, nobody is called a former member, in the table or the CSV", async () => {
    vi.mocked(workspaces.listMembers).mockResolvedValue({ ok: false, status: 403, error: { code: "forbidden", message: "no", request_id: "r" }, wallet: null } as never);
    s.getLedger.mockResolvedValue(page([entry({ id: "a", actor_id: "u-ada-12345678" })], null));
    mount();
    await screen.findByText("-500");
    await waitFor(() => expect((screen.getByRole("button", { name: /csv/i }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/former member/i)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(clicked.length).toBe(1));
    expect(clicked[0]).not.toMatch(/former member/i);
  });

  it("scenario 12: the CSV is busy while it runs, so a second click cannot start a second export", async () => {
    let release!: () => void;
    s.getLedger.mockImplementation(async (q) => {
      if (q.limit === 200) await new Promise<void>((r) => (release = r));
      return page([entry({ id: "a" })], null);
    });
    mount();
    await screen.findByText("-500");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect((screen.getByRole("button", { name: /exporting/i }) as HTMLButtonElement).disabled).toBe(true));
    release();
    await waitFor(() => expect(clicked.length).toBe(1));
  });

  const pausedExport = () => {
    let release!: () => void;
    s.getLedger.mockImplementation(async (q) => {
      if (q.limit === 200 && !q.cursor) {
        await new Promise<void>((r) => (release = r));
        return page([entry({ id: "a-old" })], "c2");
      }
      if (q.limit === 200) return page([entry({ id: "late", credits: -77 })], null);
      return page([entry({ id: "a" })], null);
    });
    return () => release();
  };
  it("scenario 12: unmounting mid-export stops it - no further page is fetched and no file is made", async () => {
    const release = pausedExport();
    const view = mount();
    await screen.findByText("-500");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(s.getLedger.mock.calls.some(([q]) => q.limit === 200)).toBe(true));
    const before = s.getLedger.mock.calls.length;
    view.unmount();
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(s.getLedger.mock.calls.length).toBe(before);
    expect(clicked.length).toBe(0);
  });
  it("scenario 12: a workspace change mid-export stops it, even if the workspace comes back (A to B to A)", async () => {
    const release = pausedExport();
    const view = mount();
    await screen.findByText("-500");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(s.getLedger.mock.calls.some(([q]) => q.limit === 200)).toBe(true));
    const before = s.getLedger.mock.calls.length;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = () => (
      <QueryClientProvider client={qc}>
        <BillingSettings />
      </QueryClientProvider>
    );
    shell.value = { ...(shell.value as object), ws: "w2" };
    view.rerender(wrap());
    shell.value = { ...(shell.value as object), ws: "w1" };
    view.rerender(wrap());
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(s.getLedger.mock.calls.slice(before).filter(([q]) => q.limit === 200).length).toBe(0);
    expect(clicked.length).toBe(0);
  });
  it("scenario 12: the CSV keeps the raw actor id and type next to the human label", async () => {
    s.getLedger.mockResolvedValue(page([entry({ id: "a" })], null));
    mount();
    await screen.findByText("-500");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(clicked.length).toBe(1));
    const [head, row] = clicked[0]!.split("\n").map((l) => l.replace(/^data:text\/csv;charset=utf-8,/, ""));
    expect(head).toContain("actor_id,actor_type");
    expect(row).toContain("u-ada,user");
  });

  it("scenario 12: a failed Load more keeps the rows and the spend totals, and says so next to a retry", async () => {
    s.getLedger.mockImplementation(async (q) => (q.cursor === "c2" ? ({ ok: false, status: 503, error: { code: "degraded", message: "Ledger unavailable", request_id: "r" }, wallet: null } as never) : page([entry({ id: "new" })], "c2")));
    mount();
    await screen.findByText("-500");
    await userEvent.click(screen.getByRole("button", { name: /load more/i }));
    expect(await screen.findByText(/couldn.t load more/i)).toBeTruthy();
    expect(screen.getByText("-500")).toBeTruthy();
    expect(screen.getByText("500 credits", { selector: "li span" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /retry/i })).toBeTruthy();
  });

  it("scenario 12: spend by project follows the entries loaded and grows with Load more; it states that window", async () => {
    s.getLedger.mockImplementation(async (q) => (q.cursor === "c2" ? page([entry({ id: "old", credits: -300, project_id: "p1" })], null) : page([entry({ id: "new", credits: -500, project_id: "p1" })], "c2")));
    mount();
    const li = (await screen.findByText("500 credits", { selector: "li span" })).closest("li")!;
    expect(li.textContent).toContain("Acme");
    expect(screen.getByText(/entries loaded/i)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /load more/i }));
    expect(await screen.findByText("800 credits", { selector: "li span" })).toBeTruthy();
  });

  it("scenario 12: spend by project never reads the whole ledger (one page requested on load)", async () => {
    s.getLedger.mockResolvedValue(page([entry({ id: "new" })], "c2"));
    mount();
    await screen.findByText("500 credits", { selector: "li span" });
    expect(s.getLedger).toHaveBeenCalledTimes(1);
  });

  it("scenario 12: while the ledger loads, spend by project is a skeleton, not 'nothing spent'", async () => {
    s.getLedger.mockReturnValue(new Promise(() => {}));
    mount();
    expect(await screen.findByTestId("spend-skeleton")).toBeTruthy();
    expect(screen.queryByText(/nothing spent|no committed debits/i)).toBeNull();
  });

  it("scenario 12: when the ledger fails, spend by project is an error with retry, never an empty sentence", async () => {
    s.getLedger.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "Ledger unavailable", request_id: "r" }, wallet: null } as never);
    mount();
    expect((await screen.findAllByRole("button", { name: /retry/i })).length).toBeGreaterThan(0);
    expect(screen.queryByText(/nothing spent|no committed debits/i)).toBeNull();
  });

  it("scenario 12: an empty ledger says no committed debits in the entries shown, not a cycle claim", async () => {
    s.getLedger.mockResolvedValue(page([], null));
    mount();
    const empty = await screen.findByText(/no committed debits in the entries loaded/i);
    expect(empty.closest("section")!.textContent).not.toMatch(/this cycle/i);
  });

  it("scenario 12: the export is the whole filtered ledger (every page), carrying the filter", async () => {
    s.getLedger.mockImplementation(async (q) => (q.cursor === "c2" ? page([entry({ id: "old", credits: -77 })], null) : page([entry({ id: "new", credits: -500 })], "c2")));
    mount();
    await screen.findByText("-500");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(clicked.length).toBe(1));
    expect(clicked[0]).toContain("-500");
    expect(clicked[0]).toContain("-77");
  });

  it("scenario 12: a ledger longer than the fetch-all bound still exports, every page of it", async () => {
    s.getLedger.mockImplementation(async (q) => {
      const n = q.cursor ? Number(q.cursor) : 0;
      return page([entry({ id: `r${n}`, credits: -(10 + n) })], n < 24 ? String(n + 1) : null);
    });
    mount();
    await screen.findByText("-10");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(clicked.length).toBe(1));
    expect(clicked[0]).toContain("-34");
    expect(useToasts.getState().toasts.some((t) => t.tone === "critical")).toBe(false);
  });

  it("scenario 12: an endless ledger exports what it has up to its own bound and says it is partial", async () => {
    s.getLedger.mockImplementation(async (q) => page([entry({ id: `r${q.cursor ?? 0}`, credits: -7 })], String(Number(q.cursor ?? 0) + 1)));
    mount();
    await screen.findAllByText("-7");
    await userEvent.click(screen.getByRole("button", { name: /csv/i }));
    await waitFor(() => expect(clicked.length).toBe(1));
    const t = useToasts.getState().toasts[0]!;
    expect(`${t.title} ${t.body}`).toMatch(/newest/i);
    expect(t.tone).not.toBe("critical");
  });

  it("scenario 12: every entry type has a sentence, an expiry included; an unknown type says so rather than rendering blank", async () => {
    const types = ["grant", "purchase", "reserve", "release", "refund", "expire", "adjustment"] as const;
    s.getLedger.mockResolvedValue(
      page([...types.map((t, i) => entry({ id: `t${i}`, entry_type: t, action_code: null, credits: 10 + i, actor_id: null, actor_pseudonym: null, actor_type: "system" })), entry({ id: "weird", entry_type: "teleport" as never, action_code: null, credits: 99, actor_id: null, actor_pseudonym: null, actor_type: "system" })], null),
    );
    mount();
    const expire = (await screen.findByText("+15")).closest("tr")!;
    expect(expire.textContent).toMatch(/credits expired/i);
    const ledgerRows = within(screen.getByRole("columnheader", { name: "When" }).closest("table")!).getAllByRole("row").slice(1);
    expect(ledgerRows).toHaveLength(8);
    for (const row of ledgerRows) expect((row.querySelectorAll("td")[1]?.textContent ?? "").trim().length).toBeGreaterThan(0);
    expect(screen.getByText("+99").closest("tr")!.textContent).toMatch(/unrecognised/i);
  });
});

describe("STORY-096 scenario 13: a flat-priced debit's cell split is work done, not billing arithmetic", () => {
  it("scenario 13: 'N answers — x live, y already fresh', with no operator between the figures", async () => {
    s.getLedger.mockResolvedValue(page([entry({ id: "f", unit_detail: { prompts: 47, engines: 6, cells_charged: 241, cells_cached: 41 } as never })], null));
    mount();
    const note = await screen.findByText(/answers —/);
    expect(note.textContent).toBe("282 answers — 241 live, 41 already fresh");
    expect(note.textContent).not.toMatch(/[×x*+=@]|\bper\b|\bcredits?\b/);
  });
});
