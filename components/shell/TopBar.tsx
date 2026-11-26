"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { creditTone } from "@/lib/credits/escalation";
import { fmtDate, fmtInt } from "@/lib/format";
import { entNumber, useActiveGrants, useWorkspaceTimezone } from "@/lib/session";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { NotificationBell } from "./NotificationBell";
import { SupportBanner } from "./SupportBanner";
import { useShell } from "./useShell";

const TITLES: [prefix: string, title: string][] = [
  ["/tools", "Tools"],
  ["/action-items", "Action Items"],
  ["/settings", "Settings"],
];

/** The destination's name, for the routes whose name the app already carries; a project route names itself on its own chrome. Not a heading: each page owns its h1. */
function PageTitle() {
  const path = usePathname();
  const title = path === "/" ? "Command Center" : TITLES.find(([p]) => path.startsWith(p))?.[1];
  if (!title) return null;
  return <span className="hidden shrink-0 text-title font-semibold text-fg sm:inline">{title}</span>;
}

/** Top bar (ui-ux §1): ⌘K trigger · credit chip · notifications · connection pip · support access. */
export function TopBar({ onOpenCommand, onOpenMenu }: { onOpenCommand: () => void; onOpenMenu: () => void }) {
  const { me, ws, wallet, ents } = useShell();
  const workspaceTz = useWorkspaceTimezone();
  const grants = useActiveGrants(ws);
  const active = grants.data ?? [];
  const name = me.data?.user.name ?? "";
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <>
      <SupportBanner ws={ws} tz={workspaceTz} />
      <header className="flex h-14 items-center gap-4 border-b border-line bg-canvas px-4 shell:px-6">
        <button type="button" onClick={onOpenMenu} className="rounded-md p-1.5 text-fg-2 hover:bg-surface-2 shell:hidden" aria-label="Open navigation">
          <Icon name="menu" size={18} />
        </button>
        <PageTitle />
        <button
          type="button"
          onClick={onOpenCommand}
          className="ml-auto flex h-9 max-w-110 flex-1 items-center gap-2.5 rounded-md border border-line-strong bg-surface px-3 text-left text-ui text-fg-2 hover:border-muted"
        >
          <Icon name="search" size={15} />
          <span className="flex-1 truncate">Ask or command…</span>
          <kbd className="rounded-sm border border-line bg-canvas px-1.5 py-0.5 font-mono text-2xs text-fg-2">⌘K</kbd>
        </button>
        <ConnectionPip />
        {wallet.data && (
          <CreditChip available={wallet.data.available} grant={entNumber(ents.data, "credits.included_per_cycle")} expiring={wallet.data.expiring_soon} />
        )}
        <NotificationBell ws={ws ?? null} tz={workspaceTz} />
        {initials && (
          <span aria-hidden title={name} className="grid size-8 shrink-0 place-items-center rounded-full bg-line text-xs/inherit font-bold text-fg-2">
            {initials}
          </span>
        )}
        {grants.isSuccess && active.length === 0 && <span className="hidden text-xs/inherit text-muted lg:inline">Support access: none</span>}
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
        "tnum inline-flex h-8 items-center gap-1.5 rounded-full border px-3 font-mono text-ui font-semibold",
        tone === "red" ? "border-critical-bg bg-critical-bg text-critical" : tone === "amber" ? "border-warn-bg bg-warn-bg text-warn" : "border-line bg-surface text-fg",
      )}
    >
      <Icon name="credit" size={11} className={tone === "normal" ? "text-primary" : ""} />
      {fmtInt(available)} credits
      {tone !== "normal" && <span className="sr-only">({tone === "red" ? "below 10%" : "below 25%"} of your grant)</span>}
    </Link>
  );
}

export function ConnectionPip() {
  const c = useLiveStore((s) => s.connection);
  const map = { live: ["bg-positive", "Live"], polling: ["bg-warn", "Polling"], offline: ["bg-subtle", "Offline"] } as const;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs/inherit text-fg-2" title={`Realtime: ${map[c][1]}`}>
      <span className={cx("size-2 rounded-full", map[c][0])} aria-hidden />
      <span className="hidden sm:inline">{map[c][1]}</span>
    </span>
  );
}
