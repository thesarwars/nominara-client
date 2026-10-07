"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { creditTone } from "@/lib/credits/escalation";
import { getAccessGrants } from "@/lib/api/session";
import { unwrap } from "@/lib/api/errors";
import { fmtDate, fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { entNumber } from "@/lib/session";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { Pop } from "@/components/ui/Overlay";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { useShell } from "./useShell";

/** Top bar (ui-ux §1): ⌘K trigger · credit chip · notifications · connection pip · support access. */
export function TopBar({ onOpenCommand, onOpenMenu }: { onOpenCommand: () => void; onOpenMenu: () => void }) {
  const { ws, wallet, ents } = useShell();
  const grants = useQuery({
    queryKey: qk.accessGrants(ws ?? ""),
    queryFn: async () => unwrap(await getAccessGrants()),
    enabled: !!ws,
    staleTime: 60_000,
    select: (gs) => gs.filter((g) => Date.parse(g.expires_at) > Date.now()),
  });
  const active = grants.data ?? [];
  return (
    <>
      {active.length > 0 && (
        <div role="status" className="flex items-center gap-2 bg-warn-bg px-4 py-1.5 text-[12px] text-warn">
          <Icon name="shield" size={13} /> Support access is active ({active[0]!.scope}) until {fmtDate(active[0]!.expires_at)}.{" "}
          <Link href="/settings/trust" className="font-semibold underline">
            Review or revoke
          </Link>
        </div>
      )}
      <header className="flex h-14 items-center gap-3 border-b border-line bg-surface px-4">
        <button type="button" onClick={onOpenMenu} className="rounded-md p-1.5 text-fg-2 hover:bg-surface-2 min-[900px]:hidden" aria-label="Open navigation">
          <Icon name="menu" size={18} />
        </button>
        <button
          type="button"
          onClick={onOpenCommand}
          className="flex h-9 max-w-md flex-1 items-center gap-2 rounded-md border border-line bg-surface-2 px-3 text-left text-[13px] text-muted hover:border-line-strong"
        >
          <Icon name="search" size={15} />
          <span className="flex-1 truncate">Ask or command…</span>
          <kbd className="rounded border border-line bg-surface px-1.5 text-[11px]">⌘K</kbd>
        </button>
        <div className="flex-1" />
        {wallet.data && (
          <CreditChip available={wallet.data.available} grant={entNumber(ents.data, "credits.included_per_cycle")} expiring={wallet.data.expiring_soon} />
        )}
        <Bell />
        <ConnectionPip />
        {active.length === 0 && <span className="hidden text-[12px] text-muted lg:inline">Support access: none</span>}
      </header>
    </>
  );
}

function CreditChip({ available, grant, expiring }: { available: number; grant: number | null; expiring: { credits: number; expires_at: string } | null }) {
  const tone = creditTone(available, grant);
  return (
    <Link
      href="/settings/billing"
      title={expiring ? `${fmtInt(expiring.credits)} expire ${fmtDate(expiring.expires_at)}` : undefined}
      className={cx(
        "tnum inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium",
        tone === "red" ? "border-critical-bg bg-critical-bg text-critical" : tone === "amber" ? "border-warn-bg bg-warn-bg text-warn" : "border-line bg-surface text-fg",
      )}
    >
      <Icon name="credit" size={11} className={tone === "normal" ? "text-primary" : ""} />
      {fmtInt(available)} credits
      {tone !== "normal" && <span className="sr-only">({tone === "red" ? "below 10%" : "below 25%"} of your grant)</span>}
    </Link>
  );
}

function Bell() {
  const notices = useLiveStore((s) => s.notices);
  const markAllRead = useLiveStore((s) => s.markAllRead);
  const unread = notices.filter((n) => !n.read).length;
  return (
    <Pop
      align="end"
      className="w-80 max-w-[calc(100vw-32px)] p-0"
      trigger={
        <button type="button" aria-label={`Notifications, ${unread} unread`} className="relative rounded-md p-2 text-fg-2 hover:bg-surface-2" onClick={() => setTimeout(markAllRead, 1500)}>
          <Icon name="bell" size={17} />
          {unread > 0 && <span className="tnum absolute top-0.5 right-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-on-primary">{unread}</span>}
        </button>
      }
    >
      <p className="border-b border-line px-3 py-2 text-[12px] font-semibold text-fg">Notifications</p>
      {notices.length === 0 ? (
        <p className="px-3 py-4 text-[13px] text-muted">Nothing new. Completed scans and new tasks appear here.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto">
          {notices.map((n) => (
            <li key={n.id} className="px-3 py-2">
              <p className="text-[13px] font-medium text-fg">{n.title}</p>
              {n.body && <p className="text-[12px] text-muted">{n.body}</p>}
              {n.href && (
                <Link href={n.href} className="text-[12px] text-primary-ink hover:underline">
                  Open
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Pop>
  );
}

function ConnectionPip() {
  const c = useLiveStore((s) => s.connection);
  const map = { live: ["bg-positive", "Live"], polling: ["bg-warn", "Polling"], offline: ["bg-subtle", "Offline"] } as const;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted" title={`Realtime: ${map[c][1]}`}>
      <span className={cx("size-2 rounded-full", map[c][0])} aria-hidden />
      <span className="hidden sm:inline">{map[c][1]}</span>
    </span>
  );
}
