"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { estimateRun, triggerDeepScan } from "@/lib/api/tracking";
import { parseCommand } from "@/lib/api/tools";
import { resolveLocal, type CommandAction } from "@/lib/command/grammar";
import { COMMAND_PARSE_CREDITS, priceLabel } from "@/lib/credits/schedule";
import { fmtCredits } from "@/lib/format";
import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";
import { entNumber } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { useShell } from "./useShell";

const RECENT_KEY = "nominara.cmd.recent";

function readRecent(): CommandAction[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as CommandAction[];
  } catch {
    return [];
  }
}

/**
 * ⌘K command bar (page-inventory §3, FR-CMD-01..07). Local-first: the grammar resolves at zero
 * cost; the server parse is offered, priced, and only sent on an explicit click. A mutating action
 * shows a confirm step with the exact effect and cost; a second Enter never executes it (STORY-089 Bar AC3): the
 * confirm step takes focus on its own panel, never on the Confirm button, and an Enter aimed anywhere but that button
 * is swallowed. Confirming is a click, or Tab to the button and then Enter or Space.
 */
export function CommandBar({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        {open && <CommandBody onOpenChange={onOpenChange} />}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Mounted each time the bar opens, so its state starts fresh without effects. */
function CommandBody({ onOpenChange }: { onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const push = useToasts((s) => s.push);
  const { projects, zeroProjectTier, projectsMax, ents } = useShell();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [confirm, setConfirm] = useState<CommandAction | null>(null);
  const [confirmPrice, setConfirmPrice] = useState<number | null>(null);
  const [resolution, setResolution] = useState<string>("local · free");
  const [recent] = useState<CommandAction[]>(readRecent);
  const confirmBtn = useRef<HTMLButtonElement>(null);
  const confirmPanel = useRef<HTMLDivElement>(null);

  const deepScanPrice = entNumber(ents.data, "deep_scan.credits");
  const atLimit = projectsMax !== null && (projects.data?.length ?? 0) >= projectsMax;
  const createPlan = minPlanFor("projects.max", (v) => typeof v === "number" && v > (projectsMax ?? 0));
  const ctx = useMemo(
    () => ({
      projects: (projects.data ?? []).map((p) => ({ id: p.id, slug: p.slug, name: p.name })),
      zeroProjectTier,
      canCreateProject: atLimit
        ? { ok: false, reason: `Create project — requires ${createPlan ? `the ${PLAN_NAME[createPlan]} plan` : "a higher limit"} (${projectsMax} of ${projectsMax} used)` }
        : { ok: true },
      deepScanPrice,
    }),
    [atLimit, createPlan, deepScanPrice, projects.data, projectsMax, zeroProjectTier],
  );
  const { resolved, actions } = useMemo(() => resolveLocal(q, ctx), [q, ctx]);
  const list = q ? actions : recent.slice(0, 5);

  const remember = (a: CommandAction) => {
    const next = [a, ...readRecent().filter((x) => x.id !== a.id)].slice(0, 5);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* per-viewer convenience only */
    }
  };

  const choose = async (a: CommandAction) => {
    if (a.disabledReason) return;
    remember(a);
    if (a.mutating) {
      const est = await estimateRun(a.mutating.projectId);
      setConfirmPrice(est.ok ? est.data.credits : a.mutating.credits);
      setConfirm(a);
      setTimeout(() => confirmPanel.current?.focus(), 0);
      return;
    }
    if (a.href) {
      onOpenChange(false);
      router.push(a.href);
    }
  };

  const execute = async () => {
    if (!confirm?.mutating || confirmPrice === null) return;
    const m = confirm.mutating;
    onOpenChange(false); // the bar closes immediately; the user is never blocked (FR-CMD-06)
    const r = await triggerDeepScan(m.projectId, confirmPrice);
    if (r.ok) push({ title: `Deep scan started — ${m.projectName}`, body: `${fmtCredits(confirmPrice)}. You’ll be notified when it finishes.`, href: `/p/${m.projectSlug}/overview?run=${r.data.run_id}` });
    else push({ title: "The scan did not start", body: r.error.message, tone: "critical" });
  };

  // FR-CMD-05: the label names the resolution PATH and its cost, read from the response — never a figure typed here.
  // A failed parse resolved nothing and charged nothing, so it says that rather than a price.
  const askServer = async () => {
    const r = await parseCommand(q);
    try {
      const d = unwrap(r);
      setResolution(`${d.cached ? "cached" : "server"} · ${priceLabel(d.cost.credits)}`);
    } catch {
      setResolution("server · not resolved");
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (confirm) {
      // Enter on the confirm step does nothing unless it is aimed at the Confirm button itself (FR-CMD-04).
      if (e.key === "Enter" && e.target !== confirmBtn.current) e.preventDefault();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, list.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    }
    if (e.key === "Enter" && list[sel]) {
      e.preventDefault();
      const a = list[sel]!;
      if (e.altKey && a.href) window.open(a.href, "_blank");
      else void choose(a);
    }
  };

  const groups: { name: string; items: CommandAction[] }[] = q
    ? [
        { name: "Actions", items: list.filter((a) => a.group === "Actions") },
        { name: "Navigate", items: list.filter((a) => a.group === "Navigate") },
      ]
    : [{ name: "Recent", items: list }];

  return (
        <Dialog.Content className="fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-32px)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-pop" onKeyDown={onKeyDown}>
          <Dialog.Title className="sr-only">Command bar</Dialog.Title>
          <Dialog.Description className="sr-only">Ask or command. Arrow keys to move, Enter to choose, Option+Enter to open in a new tab.</Dialog.Description>
          {confirm?.mutating ? (
            <div ref={confirmPanel} tabIndex={-1} className="space-y-3 p-4 text-[13px] outline-none">
              <p className="font-semibold text-fg">Confirm: {confirm.label}</p>
              <p className="text-fg-2">Re-runs every tracked prompt on every engine plus the AUX audit, and refreshes every metric exactly like a scheduled run.</p>
              <p className="tnum font-medium text-fg">{confirmPrice === null ? "Price unavailable — open the project to run it." : `${fmtCredits(confirmPrice)} — flat`}</p>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setConfirm(null)}>Back</Button>
                <Button ref={confirmBtn} variant="primary" disabled={confirmPrice === null} onClick={execute}>
                  Confirm — {confirmPrice === null ? "—" : fmtCredits(confirmPrice)}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-line px-3">
                <Icon name="search" size={16} className="text-muted" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => (setQ(e.target.value), setSel(0), setResolution("local · free"))}
                  placeholder="Ask or command…  “which brands are losing share of voice in Perplexity this week”"
                  aria-label="Ask or command"
                  className="h-12 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-subtle focus-visible:outline-none!"
                />
                <span className="text-[11px] text-muted" aria-live="polite">
                  {resolution}
                </span>
              </div>
              <div className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox" aria-label="Results">
                {groups.map(
                  (g) =>
                    g.items.length > 0 && (
                      <div key={g.name} className="pb-1">
                        <p className="px-2 pt-2 pb-1 text-[11px] font-semibold text-muted uppercase">{g.name}</p>
                        {g.items.map((a) => {
                          const idx = list.indexOf(a);
                          return (
                            <button
                              key={a.id}
                              type="button"
                              role="option"
                              aria-selected={idx === sel}
                              aria-disabled={!!a.disabledReason}
                              onMouseEnter={() => setSel(idx)}
                              onClick={() => choose(a)}
                              className={cx("flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-[13px]", idx === sel ? "bg-surface-2" : "", a.disabledReason ? "text-subtle" : "text-fg")}
                            >
                              <span>{a.disabledReason ?? a.label}</span>
                              {a.mutating && <span className="tnum text-[12px] text-muted">{a.mutating.credits === null ? "" : fmtCredits(a.mutating.credits)}</span>}
                            </button>
                          );
                        })}
                      </div>
                    ),
                )}
                {q && !resolved && (
                  <div className="flex items-center justify-between gap-3 px-2 py-3 text-[13px]">
                    <span className="text-muted">Not resolved locally.</span>
                    <Button size="sm" onClick={askServer}>
                      Ask Nominara — {priceLabel(COMMAND_PARSE_CREDITS)}
                    </Button>
                  </div>
                )}
                {!q && list.length === 0 && <p className="px-2 py-3 text-[13px] text-muted">Type a project, a section, a tool, or a command.</p>}
              </div>
            </>
          )}
        </Dialog.Content>
  );
}
