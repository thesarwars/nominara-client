import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, RetentionExport, RetentionExportState } from "@/lib/api/contract";
import { RETENTION_EXPORT_COPY as COPY } from "@/lib/copy/metrics";

const role = vi.hoisted(() => ({ value: "owner" as string | undefined }));
vi.mock("@/lib/permissions/useCan", async () => {
  const { evaluate } = await import("@/lib/permissions/can");
  return { useCan: (p: Parameters<typeof evaluate>[2]) => evaluate(role.value, null, p, undefined) };
});
vi.mock("@/lib/api/settings", () => ({ getRetentionExport: vi.fn(), requestRetentionExport: vi.fn() }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ me: { data: { user: { email: "owner@example.com" } } }, ws: "w1" }) }));
const assign = vi.hoisted(() => vi.fn());
vi.mock("@/components/settings/retentionExportDownload", () => ({ openRetentionExportDownload: assign }));
import * as settings from "@/lib/api/settings";
import { RetentionExportPanel } from "@/components/settings/RetentionExportPanel";

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;

const cov = (over: object = {}) => ({
  generated_at: "2026-11-13T09:00:00Z",
  purge_not_before: "2026-12-01T00:00:00Z",
  complete: true,
  projects: [{ project_id: "p1", name: "Northwind Analytics", folder: "northwind-analytics-7a1e4c33", raw_answers: { cutoff: "2026-09-01T00:00:00Z", oldest: "2025-10-01T00:00:00Z", newest: "2026-08-31T00:00:00Z", count: 1200, unreadable: 0 }, rollups: { cutoff: "2025-12-01T00:00:00Z", oldest: null, newest: null, count: 40 }, attribution: null }],
  ...over,
});
const row = (over: Partial<RetentionExport> = {}): RetentionExport => ({ id: "e1", status: "ready", requested_at: "2026-11-13T09:00:00Z", expires_at: "2026-11-27T09:00:00Z", ready_at: "2026-11-13T09:05:00Z", coverage: cov(), download_url: "/v1/billing/retention-export/e1/download", error_code: null, ...over }) as RetentionExport;
const state = (x: RetentionExport | null, available = true): RetentionExportState => ({ available, purge_not_before: "2026-12-01T00:00:00Z", export: x });

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <RetentionExportPanel ws="w1" tz="UTC" />
    </QueryClientProvider>,
  );
const requestBtn = () => screen.findByRole("button", { name: /request (a new )?export/i });

beforeEach(() => {
  vi.resetAllMocks();
  role.value = "owner";
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("STORY-185: request the full export before a retention purge", () => {
  it("STORY-185 AC-request: with no export the control states it is free, and one click on it requests it", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(null)));
    s.requestRetentionExport.mockResolvedValue(ok(row({ status: "requested", ready_at: null, coverage: null, download_url: null })));
    mount();
    const btn = await requestBtn();
    expect(btn).toHaveTextContent(COPY.free);
    await userEvent.click(btn);
    await waitFor(() => expect(s.requestRetentionExport).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(COPY.preparing)).toBeInTheDocument();
    expect(document.querySelector("[data-export-status='requested']")).toHaveTextContent("Requested");
  });

  it("STORY-185 AC-step-up: step_up_required opens the step-up dialog, and after verifying the request is retried exactly once", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(null)));
    s.requestRetentionExport.mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["webauthn", "email_otp"] })).mockResolvedValue(ok(row({ status: "building", ready_at: null, coverage: null, download_url: null })));
    mount();
    await userEvent.click(await requestBtn());
    const dialog = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    expect(s.requestRetentionExport).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(await screen.findByText(COPY.preparing)).toBeInTheDocument();
    expect(s.requestRetentionExport).toHaveBeenCalledTimes(2);
  });

  it("STORY-185 AC-step-up-loop: a second step_up_required after the retry is not looped on", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(null)));
    s.requestRetentionExport.mockResolvedValue(fail(401, "step_up_required", { methods: ["email_otp"] }));
    mount();
    await userEvent.click(await requestBtn());
    const dialog = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(await screen.findByText(COPY.stepUpFailed)).toBeInTheDocument();
    expect(s.requestRetentionExport).toHaveBeenCalledTimes(2);
  });

  it("STORY-185 AC-states: building says it is preparing and offers no download and no new request", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(row({ status: "building", ready_at: null, coverage: null, download_url: null }))));
    mount();
    expect(await screen.findByText(COPY.preparing)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: COPY.download })).toBeNull();
    expect(screen.queryByRole("button", { name: /request/i })).toBeNull();
  });

  it("STORY-185 AC-download: ready shows the expiry, the per-project coverage, and Download goes through the app's download route", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(row())));
    mount();
    expect(await screen.findByText(/valid until Nov 27/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "What this export covers" })).toHaveTextContent("Northwind Analytics");
    expect(screen.getByRole("list", { name: "What this export covers" })).toHaveTextContent("1,200 raw answers");
    await userEvent.click(screen.getByRole("button", { name: COPY.download }));
    expect(assign).toHaveBeenCalledWith("e1");
    expect(screen.queryByRole("button", { name: /request/i })).toBeNull();
  });

  it("STORY-185 AC-incomplete: a ready export that is not complete says so instead of looking whole", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(row({ coverage: cov({ complete: false, projects: [{ project_id: "p1", name: "Northwind Analytics", folder: "f", raw_answers: { cutoff: "x", oldest: null, newest: null, count: 10, unreadable: 3 }, rollups: null, attribution: null }] }) as never }))));
    mount();
    expect(await screen.findByText(COPY.incomplete)).toBeInTheDocument();
    expect(screen.getByText("3 could not be read")).toBeInTheDocument();
  });

  it("STORY-185 AC-superseded: superseded is NOT complete: no download, a warning in words, and a new request is offered", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(row({ status: "superseded", download_url: null }))));
    mount();
    expect(await screen.findByText(COPY.superseded)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: COPY.download })).toBeNull();
    expect(await requestBtn()).toHaveTextContent(COPY.requestAgain);
  });

  it("STORY-185 AC-expired: expired says its file was deleted, offers no download and a new request", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(row({ status: "expired", download_url: null }))));
    mount();
    expect(await screen.findByText(/expired on Nov 27/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: COPY.download })).toBeNull();
    expect(await requestBtn()).toBeInTheDocument();
  });

  it("STORY-185 AC-failed: zip_limit names the 'too large' cause; another code says nothing was charged; both offer a new request", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(row({ status: "failed", error_code: "zip_limit", download_url: null, coverage: null }))));
    const first = mount();
    expect(await screen.findByRole("alert")).toHaveTextContent(COPY.failed.zip_limit);
    expect(await requestBtn()).toBeInTheDocument();
    first.unmount();
    s.getRetentionExport.mockResolvedValue(ok(state(row({ status: "failed", error_code: "build_failed", download_url: null, coverage: null }))));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent(COPY.failed.other);
  });

  it("STORY-185 AC-permission: a role that cannot write sees the control disabled with the reason, and nothing is requested", async () => {
    role.value = "manager";
    s.getRetentionExport.mockResolvedValue(ok(state(null)));
    mount();
    const btn = await requestBtn();
    expect(btn).toBeDisabled();
    expect(document.querySelector("[data-permission-reason]")).not.toBeNull();
    expect(s.requestRetentionExport).not.toHaveBeenCalled();
  });

  it("STORY-185 AC-unavailable: no pending deferral says the export exists only while a purge is pending, with no request control", async () => {
    s.getRetentionExport.mockResolvedValue(ok(state(null, false)));
    mount();
    expect(await screen.findByText(COPY.unavailable)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /request/i })).toBeNull();
  });

  it("STORY-185 AC-precondition: a 409 precondition_unmet on request says there is no pending purge and re-reads the state", async () => {
    s.getRetentionExport.mockResolvedValueOnce(ok(state(null))).mockResolvedValue(ok(state(null, false)));
    s.requestRetentionExport.mockResolvedValue(fail(409, "precondition_unmet"));
    mount();
    await userEvent.click(await requestBtn());
    expect(await screen.findByText(COPY.unavailable)).toBeInTheDocument();
  });

  it("STORY-185 AC-error: a failed read says so with a retry; a failed request says nothing was started", async () => {
    s.getRetentionExport.mockResolvedValueOnce(fail(500, "internal_error"));
    mount();
    const retry = await screen.findByRole("button", { name: /retry/i });
    s.getRetentionExport.mockResolvedValue(ok(state(null)));
    await userEvent.click(retry);
    s.requestRetentionExport.mockResolvedValue(fail(500, "internal_error"));
    await userEvent.click(await requestBtn());
    expect(await screen.findByRole("alert")).toHaveTextContent(COPY.requestFailed);
  });
});
