import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Notification, NotificationList } from "@/lib/api/contract";

/**
 * STORY-068 — the inbox behind the top bar's bell, wired to GET/POST /v1/workspaces/{id}/notifications (api-specification.md
 * "Notifications"). Read state is the SERVER's and per user (AC8); the bell's count is the server's unread_count plus this
 * session's live notices; every alert links to the surface that diagnoses it with its filters applied (AC13).
 */
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
const fail = { ok: false as const, status: 503, error: { code: "degraded" as const, message: "down", request_id: "" }, wallet: null };
const PID = "0190a000-0000-7000-8000-0000000000aa";
const note = (over: Partial<Notification> = {}): Notification => ({
  id: "n1",
  project_id: PID,
  kind: "alert.sov_drop_engine",
  severity: "warning",
  title: "Share of voice dropped on gemini",
  body: "Down 25% over 7 days.",
  audience: "workspace",
  deep_link: { path: `/p/${PID}/prompts`, query: { engines: "gemini", tf: "7d", sort: "worst" } },
  task_id: null,
  read: false,
  read_at: null,
  created_at: "2026-10-23T08:00:00.000Z",
  ...over,
});
let inbox: NotificationList = { notifications: [], unread_count: 0 };
let listResult: () => unknown = () => ok(inbox);
const listNotifications = vi.fn(async () => listResult());
const markNotificationRead = vi.fn(async (_ws: string, id: string) => {
  inbox = { notifications: inbox.notifications.map((n) => (n.id === id ? { ...n, read: true, read_at: "2026-10-23T09:00:00.000Z" } : n)), unread_count: Math.max(0, inbox.unread_count - 1) };
  return ok({ id, read_at: "2026-10-23T09:00:00.000Z", unread_count: inbox.unread_count });
});
const markAllNotificationsRead = vi.fn(async () => {
  const marked = inbox.unread_count;
  inbox = { notifications: inbox.notifications.map((n) => ({ ...n, read: true })), unread_count: 0 };
  return ok({ marked, unread_count: 0 });
});
let cadence: { digest_cadence: "off" | "daily" | "weekly"; is_default: boolean } = { digest_cadence: "weekly", is_default: true };
const getNotificationPreferences = vi.fn(async () => ok(cadence));
const updateNotificationPreferences = vi.fn(async (_ws: string, next: "off" | "daily" | "weekly" | null) => {
  cadence = { digest_cadence: next ?? "weekly", is_default: next === null };
  return ok(cadence);
});
vi.mock("@/lib/api/notifications", () => ({
  listNotifications: (...a: unknown[]) => listNotifications(...(a as [])),
  markNotificationRead: (ws: string, id: string) => markNotificationRead(ws, id),
  markAllNotificationsRead: (...a: unknown[]) => markAllNotificationsRead(...(a as [])),
  getNotificationPreferences: (...a: unknown[]) => getNotificationPreferences(...(a as [])),
  updateNotificationPreferences: (ws: string, next: "off" | "daily" | "weekly" | null) => updateNotificationPreferences(ws, next),
}));

import { NotificationBell } from "@/components/shell/NotificationBell";
import { notificationHref } from "@/lib/notifications/links";
import { parseFilters } from "@/lib/stores/useFilterStore";
import { useLiveStore } from "@/lib/stores/useLiveStore";

const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
const bell = () => render(wrap(<NotificationBell ws="w1" />));

beforeEach(() => {
  inbox = { notifications: [], unread_count: 0 };
  listResult = () => ok(inbox);
  cadence = { digest_cadence: "weekly", is_default: true };
  vi.clearAllMocks();
  useLiveStore.getState().reset();
});
afterEach(cleanup);

describe("STORY-068 · the notification inbox", () => {
  it("STORY-068 #8 / AC8: the bell counts the SERVER's unread notifications for this user, plus this session's live notices", async () => {
    inbox = { notifications: [note(), note({ id: "n2", read: true })], unread_count: 1 };
    bell();
    expect(await screen.findByRole("button", { name: "Notifications, 1 unread" })).toBeInTheDocument();
    act(() => useLiveStore.getState().notify({ title: "Scan complete" }));
    expect(screen.getByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
    expect(listNotifications).toHaveBeenCalledWith("w1");
  });

  it("STORY-068 #8 / AC8: opening an alert marks it read on the server for this user, and the count follows the server", async () => {
    inbox = { notifications: [note()], unread_count: 1 };
    bell();
    await userEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("Unread")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("link", { name: /Share of voice dropped on gemini/ }));
    expect(markNotificationRead).toHaveBeenCalledWith("w1", "n1");
    expect(await screen.findByRole("button", { name: "Notifications, 0 unread" })).toBeInTheDocument();
  });

  it("STORY-068 #13 / AC13: an alert links to the surface that diagnoses it with its filters applied, and the section reads them", async () => {
    inbox = { notifications: [note()], unread_count: 1 };
    bell();
    await userEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    const link = within(await screen.findByRole("dialog")).getByRole("link", { name: /Share of voice dropped on gemini/ });
    expect(link).toHaveAttribute("href", `/p/${PID}/prompts?engines=gemini&sort=worst&tf=7d`);
    const query = new URLSearchParams(link.getAttribute("href")!.split("?")[1]);
    expect(parseFilters(query)).toEqual({ timeframe: "7d", engines: ["gemini"] });
    expect(notificationHref(null)).toBeNull();
    expect(notificationHref({ path: "//evil.example", query: {} }), "never an off-site link").toBeNull();
  });

  it("STORY-089 Bar AC5: a completed manual run's server notification (kind run.completed) renders with its title, body and a link to the run, and is marked read on open", async () => {
    const RUN = "0190a000-0000-7000-8000-0000000000bb";
    inbox = { notifications: [note({ id: "n9", kind: "run.completed", severity: "info", title: "Your scan is ready", body: "4 answers captured live, 2 already fresh.", deep_link: { path: `/p/${PID}/overview`, query: { run: RUN } } })], unread_count: 1 };
    bell();
    await userEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    const panel = await screen.findByRole("dialog");
    const link = within(panel).getByRole("link", { name: /Your scan is ready/ });
    expect(link).toHaveAttribute("href", `/p/${PID}/overview?run=${RUN}`);
    expect(within(panel).getByText("4 answers captured live, 2 already fresh.")).toBeInTheDocument();
    await userEvent.click(link);
    expect(markNotificationRead).toHaveBeenCalledWith("w1", "n9");
  });

  it("STORY-068 AC8: mark all read marks the caller's inbox on the server", async () => {
    inbox = { notifications: [note(), note({ id: "n2" })], unread_count: 2 };
    bell();
    await userEvent.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Mark all read" }));
    expect(markAllNotificationsRead).toHaveBeenCalledWith("w1");
    expect(await screen.findByRole("button", { name: "Notifications, 0 unread" })).toBeInTheDocument();
  });

  it("STORY-068 async states: loading, then empty, says so in words", async () => {
    bell();
    await userEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(await within(await screen.findByRole("dialog")).findByText(/Nothing new/)).toBeInTheDocument();
  });

  it("STORY-068 async states: a failed load says the inbox could not be loaded (never 'nothing new') and offers a retry", async () => {
    listResult = () => fail;
    bell();
    await userEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    const panel = await screen.findByRole("dialog");
    expect(await within(panel).findByText(/could not be loaded/)).toBeInTheDocument();
    expect(within(panel).queryByText(/Nothing new/)).toBeNull();
    listResult = () => ok({ notifications: [note()], unread_count: 1 });
    await userEvent.click(within(panel).getByRole("button", { name: "Retry" }));
    expect(await within(panel).findByText("Share of voice dropped on gemini")).toBeInTheDocument();
  });

  it("STORY-068 severity is named in words, not colour alone", async () => {
    inbox = { notifications: [note({ severity: "critical", title: "A high-impact displacement on gemini" })], unread_count: 1 };
    bell();
    await userEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    expect(within(await screen.findByRole("dialog")).getByText("Critical")).toBeInTheDocument();
  });

  it("STORY-068 owner 2026-10-23: the member's own digest cadence is shown and changed from the inbox", async () => {
    bell();
    await userEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    const select = await within(await screen.findByRole("dialog")).findByLabelText("Email digest");
    expect(select).toHaveValue("weekly");
    await userEvent.selectOptions(select, "daily");
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith("w1", "daily"));
  });

  it("STORY-068 keyboard path: the bell opens with the keyboard and its links are reachable by Tab", async () => {
    inbox = { notifications: [note()], unread_count: 1 };
    bell();
    const trigger = await screen.findByRole("button", { name: "Notifications, 1 unread" });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("dialog");
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement?.closest("[role=dialog]")).not.toBeNull();
  });
});
