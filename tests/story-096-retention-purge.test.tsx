import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, RetentionPurge } from "@/lib/api/contract";
import { RETENTION_COPY, RETENTION_PURGE_COPY } from "@/lib/copy/metrics";

const role = vi.hoisted(() => ({ value: "owner" as string | undefined }));
vi.mock("@/lib/permissions/useCan", async () => {
  const { evaluate } = await import("@/lib/permissions/can");
  return { useCan: (p: Parameters<typeof evaluate>[2]) => evaluate(role.value, null, p, undefined) };
});
vi.mock("@/lib/api/settings", () => ({ getRetentionPurge: vi.fn() }));
vi.mock("@/components/settings/RetentionExportPanel", () => ({ RetentionExportPanel: () => null })); // STORY-185 owns it: tests/story-185-export-panel.test.tsx
import * as settings from "@/lib/api/settings";
import { RetentionSection } from "@/components/settings/RetentionSection";

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (): ApiResult<never> => ({ ok: false, status: 500, error: { code: "internal_error", message: "x", request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const section = (over: object) => ({ from_days: 395, to_days: 90, cutoff: "2026-08-15T00:00:00Z", total: 0, projects: [], ...over });
const PURGE: RetentionPurge = {
  purge_not_before: "2026-12-01T00:00:00Z",
  raw: section({ from_days: 395, to_days: 90, total: 1285, projects: [{ name: "Northwind Analytics", count: 1200, oldest: "2025-10-01T00:00:00Z", newest: "2026-08-10T00:00:00Z" }, { name: "Old site (deleted project)", count: 85, oldest: "2025-10-02T00:00:00Z", newest: "2026-02-01T00:00:00Z" }] }),
  rollups: section({ from_days: null, to_days: 395, total: 12, projects: [{ name: "Northwind Analytics", count: 12, oldest: "2025-06-01T00:00:00Z", newest: "2025-06-12T00:00:00Z" }] }),
  attribution: null,
} as RetentionPurge;

const mount = (over: Partial<Parameters<typeof RetentionSection>[0]> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RetentionSection ws="w1" raw={90} rollups={395} purgeNotBefore={null} tz="UTC" {...over} />
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.resetAllMocks();
  role.value = "owner";
});
afterEach(cleanup);

describe("STORY-096 AC1: retention windows from entitlements", () => {
  it("STORY-096 AC1: the windows are the entitlement values, with the behaviour sentence", () => {
    mount({ raw: 180, rollups: 730 });
    expect(screen.getByText(/Raw answers are kept 180 days; daily rollups 730 days\./)).toHaveTextContent(RETENTION_COPY.behaviour);
  });

  it("STORY-096 AC1: an absent window renders '—', not 0 days; unlimited reads 'unlimited'", () => {
    mount({ raw: undefined, rollups: "unlimited" });
    expect(screen.getByText(/Raw answers are kept —; daily rollups unlimited\./)).toBeInTheDocument();
    expect(screen.queryByText(/0 days/)).toBeNull();
  });

  it("STORY-096 AC1: with no pending deferral nothing about a purge is shown and nothing is fetched", () => {
    mount();
    expect(screen.queryByText(/being shortened/i)).toBeNull();
    expect(s.getRetentionPurge).not.toHaveBeenCalled();
  });
});

describe("STORY-096 AC3: a pending purge", () => {
  it("STORY-096 AC3: shows the date and the per-project list, raw as captures and rollups as days, unlimited as 'no limit'", async () => {
    s.getRetentionPurge.mockResolvedValue(ok(PURGE));
    mount({ purgeNotBefore: "2026-12-01T00:00:00Z" });
    expect(screen.getByRole("status")).toHaveTextContent(RETENTION_PURGE_COPY.pending("Dec 01"));
    const raw = (await screen.findByRole("heading", { name: "Raw answers" })).closest("[data-purge-section]") as HTMLElement;
    expect(raw).toHaveTextContent("395 days → 90 days");
    expect(within(raw).getByText("Northwind Analytics").closest("li")).toHaveTextContent("1,200 captures");
    expect(within(raw).getByText("Old site (deleted project)")).toBeInTheDocument();
    expect(raw).toHaveTextContent("Total 1,285 captures");
    const roll = screen.getByRole("heading", { name: "Daily rollups" }).closest("[data-purge-section]") as HTMLElement;
    expect(roll).toHaveTextContent("no limit → 395 days");
    expect(within(roll).getByText("Northwind Analytics").closest("li")).toHaveTextContent("12 days of rollups");
    expect(screen.queryByRole("heading", { name: "Attribution data" })).toBeNull(); // a section that is null is not a window that shortened
  });

  it("STORY-096 AC3: a failed list says so with a retry", async () => {
    s.getRetentionPurge.mockResolvedValueOnce(fail());
    mount({ purgeNotBefore: "2026-12-01T00:00:00Z" });
    const retry = await screen.findByRole("button", { name: /retry/i });
    s.getRetentionPurge.mockResolvedValue(ok(PURGE));
    await userEvent.click(retry);
    expect(await screen.findByRole("heading", { name: "Raw answers" })).toBeInTheDocument();
    expect(s.getRetentionPurge).toHaveBeenCalledTimes(2);
  });

  it("STORY-096 AC3: all sections null says nothing is scheduled, never an empty table", async () => {
    s.getRetentionPurge.mockResolvedValue(ok({ purge_not_before: null, raw: null, rollups: null, attribution: null }));
    mount({ purgeNotBefore: "2026-12-01T00:00:00Z" });
    expect(await screen.findByText(RETENTION_PURGE_COPY.nothing)).toBeInTheDocument();
  });

  it("STORY-096 AC3: a role without billing:read sees the date and why the list is hidden, and never calls the route", async () => {
    role.value = "analyst";
    mount({ purgeNotBefore: "2026-12-01T00:00:00Z" });
    expect(await screen.findByText(RETENTION_PURGE_COPY.noList)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Dec 01");
    expect(s.getRetentionPurge).not.toHaveBeenCalled();
  });
});
