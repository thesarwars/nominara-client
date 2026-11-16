"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { executeCommand } from "@/lib/api/command";
import { parseCommand } from "@/lib/api/tools";
import type { CommandExecuted, CommandParse, CommandParseAction } from "@/lib/api/contract";
import { useEntityIndex, type EntityIndex } from "@/lib/command/entity-index";
import { INTENT_LABEL, resolveLocal, SUGGESTIONS, type CommandAction } from "@/lib/command/grammar";
import { describeDisabled } from "@/lib/command/reasons";
import { COMMAND_PARSE_CREDITS, priceLabel } from "@/lib/credits/schedule";
import { fmtCredits } from "@/lib/format";
import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";
import { entNumber } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { ShortfallPanel, type Shortfall } from "@/components/cost/ShortfallPanel";
import { CostButton } from "@/components/cost/CostButton";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { useShell } from "./useShell";

import { recentKey } from "@/lib/command/recent";

function readRecent(key: string | null): CommandAction[] {
  if (!key) return [];
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(list) ? (list as CommandAction[]) : [];
  } catch {
    return [];
  }
}

/** What the confirm step holds: the action, the served parse it will execute, and the exact figure the operator is shown. */
interface Confirm {
  action: CommandAction;
  parseId: string;
  actionId: string;
  projectId: string | null;
  price: number;
  /** Set when the server recomputed the price after the operator saw the old one: the confirmation is shown again with the new figure. */
  changedFrom?: number;
  /** Set when the wallet could not cover the price (402): the confirm step becomes the purchase step, in place (STORY-089 Modal AC). */
  shortfall?: Shortfall;
}

/**
 * ⌘K command bar (page-inventory §3, FR-CMD-01..07, STORY-085). Local-first: the grammar and the prefetched entity index resolve at zero
 * cost, with no request. Choosing an action that does something parses it (free), then executes it through the separate execute endpoint
 * with the single-use parse id: a deep scan or a task after a confirm step that shows the exact figure, every other mutating intent by
 * opening its screen prefilled. A second Enter never executes (STORY-089 Bar AC3): the confirm step takes focus on its own panel, never
 * on the Confirm button, and an Enter aimed anywhere but that button is swallowed. Confirming is a click, or Tab to the button and then
 * Enter or Space. A changed price re-opens the bar on the confirm step with the new figure.
 */
export function CommandBar({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { ws } = useShell();
  const index = useEntityIndex(ws ?? null).data;
  const [carry, setCarry] = useState<Confirm | null>(null);
  /** A fresh body per re-presentation: the confirm step starts from the carried state, with the figure the server recomputed. */
  const [presentation, setPresentation] = useState(0);
  const change = (o: boolean) => {
    if (!o) setCarry(null);
    onOpenChange(o);
  };
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        {open && (
          <CommandBody
            key={presentation}
            onOpenChange={change}
            index={index}
            carry={carry}
            reopen={(c) => {
              setCarry(c);
              setPresentation((n) => n + 1);
              onOpenChange(true);
            }}
          />
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const SCREEN_PATH = {
  "tools.visibility_scan": "/tools/visibility-scan",
  "tools.prompt_research": "/tools/prompt-research",
  "tools.competitor_finder": "/tools/competitor-finder",
  "tools.aux_audit": "/tools/aux-audit",
  "projects.new": "/onboarding/project",
  "members.invite": "/settings/team",
} as const;

/** The prefill keys each screen actually reads (lib/command/prefill.ts). A key no field takes is never put in the URL: nothing in the address bar for no benefit. */
const READS = {
  "tools.visibility_scan": ["project_name", "project_id"],
  "tools.prompt_research": ["project_name", "project_id"],
  "tools.competitor_finder": ["project_id"],
  "tools.aux_audit": ["project_id"],
  "projects.new": ["name"],
  "members.invite": ["email", "role"],
} as const;

/** Where an `open_screen` outcome goes: the screen, with the part of the server's prefill that screen reads as its query string. */
function screenHref(target: NonNullable<CommandExecuted["target"]>, projects: { id: string; slug: string }[]): string {
  if (target.screen === "reports.new") {
    const p = projects.find((x) => x.id === target.prefill["project_id"]);
    return p ? `/p/${p.slug}/reports` : "/";
  }
  const read: readonly string[] = READS[target.screen];
  const qs = new URLSearchParams(Object.entries(target.prefill).filter(([k]) => read.includes(k))).toString();
  return `${SCREEN_PATH[target.screen]}${qs ? `?${qs}` : ""}`;
}

/** Mounted each time the bar opens, so its state starts fresh without effects. */
function CommandBody({ onOpenChange, index, carry, reopen }: { onOpenChange: (o: boolean) => void; index: EntityIndex | undefined; carry: Confirm | null; reopen: (c: Confirm) => void }) {
  const router = useRouter();
  const push = useToasts((s) => s.push);
  const { me, ws, projects, zeroProjectTier, projectsMax, ents } = useShell();
  // What the bar remembers belongs to one user in one workspace: it names that workspace's projects, tasks and invitees.
  const storeKey = recentKey(me?.data?.user?.user_id, ws);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [confirm, setConfirm] = useState<Confirm | null>(carry);
  const [resolution, setResolution] = useState<string>("local · free");
  const [blocked, setBlocked] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [explained, setExplained] = useState<{ label: string; definition: string } | null>(null);
  const [asked, setAsked] = useState<CommandParse | null>(null);
  const [stored] = useState<CommandAction[]>(() => readRecent(storeKey));
  const confirmBtn = useRef<HTMLButtonElement>(null);
  const confirmPanel = useRef<HTMLDivElement>(null);
  const shortfallPanel = useRef<HTMLDivElement>(null);
  // The purchase step is a re-presentation: it takes focus the way the confirm step does, so the reason nothing ran is where the operator is looking.
  const hasShortfall = !!confirm?.shortfall;
  useEffect(() => {
    if (hasShortfall) shortfallPanel.current?.focus();
  }, [hasShortfall]);

  const deepScanPrice = entNumber(ents.data, "deep_scan.credits");
  const atLimit = projectsMax !== null && (projects.data?.length ?? 0) >= projectsMax;
  const createPlan = minPlanFor("projects.max", (v) => typeof v === "number" && v > (projectsMax ?? 0));
  const ctx = useMemo(
    () => ({
      projects: (projects.data ?? []).map((p) => ({ id: p.id, slug: p.slug, name: p.name })),
      index,
      zeroProjectTier,
      canCreateProject: atLimit
        ? { ok: false, reason: `Create project — requires ${createPlan ? `the ${PLAN_NAME[createPlan]} plan` : "a higher limit"} (${projectsMax} of ${projectsMax} used)` }
        : { ok: true },
      deepScanPrice,
    }),
    [atLimit, createPlan, deepScanPrice, index, projects.data, projectsMax, zeroProjectTier],
  );
  const { resolved, actions } = useMemo(() => resolveLocal(q, ctx), [q, ctx]);
  // An entry that acts on a project the workspace no longer lists is dropped rather than shown.
  const recent = useMemo(() => stored.filter((a) => [a.mutating?.projectId, a.screen?.projectId].every((id) => !id || ctx.projects.some((p) => p.id === id))), [stored, ctx.projects]);
  const list = q ? actions : recent.slice(0, 5);

  const remember = (a: CommandAction) => {
    if (!storeKey) return;
    const next = [a, ...readRecent(storeKey).filter((x) => x.id !== a.id)].slice(0, 5);
    try {
      localStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      /* per-viewer convenience only */
    }
  };

    /** Execute a screen-opening parse: the server writes and spends nothing, and answers where to go and with what. */
  const openScreen = async (parseId: string, act: CommandParseAction, projectId: string | null) => {
    const r = await executeCommand({ parse_id: parseId, action_id: act.action_id, ...(projectId ? { project_id: projectId } : {}) }, null);
    if (r.ok && r.data.target) {
      onOpenChange(false);
      router.push(screenHref(r.data.target, ctx.projects));
    } else setNotice(r.ok ? "That action has no screen to open." : r.error.message);
  };

  const choose = async (a: CommandAction) => {
    if (a.disabledReason || blocked[a.id]) return;
    remember(a);
    setNotice(null);
    setExplained(null);
    if (a.explain) return setExplained(a.explain);
    if (a.href) {
      onOpenChange(false);
      router.push(a.href);
      return;
    }
    const query = a.mutating?.query ?? a.screen?.query;
    if (!query) return;
    // The parse is free (0 credits) and mutates nothing; it is what gives the execute its single-use id, the caller's own disabled reason and the exact price.
    const parsed = await parseCommand(query);
    let d: CommandParse;
    try {
      d = unwrap(parsed);
    } catch {
      setResolution("server · not resolved");
      return setNotice("The command could not be checked just now. Nothing was run.");
    }
    setResolution(`${d.cached ? "cached" : "server"} · ${priceLabel(d.cost.credits)}`);
    const act = d.actions.find((x) => x.kind === a.intent);
    if (!act) return setNotice("That did not resolve to this action. Nothing was run.");
    if (act.disabled_reason) {
      const why = describeDisabled(act.disabled_reason);
      setBlocked((b) => ({ ...b, [a.id]: why }));
      return setNotice(why);
    }
    const projectId = a.mutating?.projectId ?? a.screen?.projectId ?? d.entities.find((e) => e.slot === "project")?.id ?? null;
    if (a.mutating) {
      setConfirm({ action: a, parseId: d.parse_id, actionId: act.action_id, projectId, price: act.credit_estimate?.credits ?? 0 });
      setTimeout(() => confirmPanel.current?.focus(), 0);
      return;
    }
    await openScreen(d.parse_id, act, projectId);
  };

  const execute = async () => {
    if (!confirm?.action.mutating) return;
    const c = confirm;
    const m = c.action.mutating!;
    onOpenChange(false); // the bar closes immediately; the user is never blocked (FR-CMD-06)
    const r = await executeCommand({ parse_id: c.parseId, action_id: c.actionId, ...(c.projectId ? { project_id: c.projectId } : {}) }, c.price > 0 ? c.price : null);
    if (r.ok) {
      const done = r.data.resource;
      if (done?.type === "run") push({ title: `Deep scan started — ${m.projectName}`, body: `${fmtCredits(r.data.credits_charged)}. You’ll be notified when it finishes.`, href: `/p/${m.projectSlug}/overview?run=${done.id}` });
      else push({ title: `Task created — ${m.projectName}`, body: "It is on the Action Plan.", href: `/p/${m.projectSlug}/plan` });
      return;
    }
    // A changed price was refused before anything was charged: the same parse is shown again with the recomputed figure.
    if (r.error.code === "price_changed") {
      const recomputed = Number(r.error.details?.recomputed);
      if (Number.isFinite(recomputed)) return reopen({ ...c, price: recomputed, changedFrom: c.price });
    }
    // An empty wallet is a purchase step, never a dead end. Rendered only from figures the server sent: an absent `available` is not zero.
    if (r.error.code === "insufficient_credits") {
      const d = r.error.details ?? {};
      const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
      const required = num(d.required);
      const available = num(d.available);
      const packs = Array.isArray(d.packs) ? d.packs.filter((p): p is Shortfall["packs"][number] => !!p && typeof p === "object" && typeof p.key === "string" && num(p.credits) !== null && typeof p.price_usd === "string") : [];
      if (required !== null && available !== null && required > available && packs.length > 0) return reopen({ ...c, shortfall: { required, available, packs } });
    }
    push({ title: "Nothing was run", body: r.error.message, tone: "critical" });
  };

  // FR-CMD-05: the label names the resolution PATH and its cost, read from the response — never a figure typed here.
  // A failed parse resolved nothing and charged nothing, so it says that rather than a price.
  const askServer = async () => {
    const r = await parseCommand(q);
    try {
      const d = unwrap(r);
      setAsked(d);
      setResolution(`${d.cached ? "cached" : "server"} · ${priceLabel(d.cost.credits)}`);
    } catch {
      setResolution("server · not resolved");
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (confirm?.shortfall) return; // the purchase step has links to follow: Enter must reach them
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
          {confirm?.shortfall ? (
            <div ref={shortfallPanel} data-testid="shortfall-panel" tabIndex={-1} className="space-y-3 p-4 text-ui outline-none">
              <p role="alert" className="font-semibold text-fg">
                Not run: {confirm.action.label}. Your wallet cannot cover it.
              </p>
              <ShortfallPanel shortfall={confirm.shortfall} onClose={() => onOpenChange(false)} />
            </div>
          ) : confirm?.action.mutating ? (
            <div ref={confirmPanel} tabIndex={-1} className="space-y-3 p-4 text-ui outline-none">
              <p className="font-semibold text-fg">Confirm: {confirm.action.label}</p>
              {confirm.changedFrom !== undefined && (
                <p role="alert" className="rounded-md bg-warn-bg px-3 py-2 text-warn">
                  The price changed before anything was charged: it was {priceLabel(confirm.changedFrom)}. Review the new figure and confirm again.
                </p>
              )}
              {confirm.action.intent === "run_deep_scan" && <p className="text-fg-2">Re-runs every tracked prompt on every engine plus the AUX audit, and refreshes every metric exactly like a scheduled run.</p>}
              <p className="tnum font-medium text-fg">{confirm.price === 0 ? "free" : `${fmtCredits(confirm.price)} — flat`}</p>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setConfirm(null)}>Back</Button>
                <CostButton ref={confirmBtn} variant="primary" credits={confirm.price} separator=" — " icon={false} onClick={execute}>
                  Confirm
                </CostButton>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-line px-3">
                <Icon name="search" size={16} className="text-muted" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => (setQ(e.target.value), setSel(0), setResolution("local · free"), setAsked(null), setNotice(null), setExplained(null))}
                  placeholder="Ask or command…  “which brands are losing share of voice in Perplexity this week”"
                  aria-label="Ask or command"
                  className="h-12 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-subtle focus-visible:outline-none!"
                />
                <span className="text-2xs text-muted" aria-live="polite">
                  {resolution}
                </span>
              </div>
              <div className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox" aria-label="Results">
                {groups.map(
                  (g) =>
                    g.items.length > 0 && (
                      <div key={g.name} className="pb-1">
                        <p className="px-2 pt-2 pb-1 text-2xs font-semibold text-muted uppercase">{g.name}</p>
                        {g.items.map((a) => {
                          const idx = list.indexOf(a);
                          return (
                            <button
                              key={a.id}
                              type="button"
                              role="option"
                              aria-selected={idx === sel}
                              aria-disabled={!!(a.disabledReason || blocked[a.id])}
                              onMouseEnter={() => setSel(idx)}
                              onClick={() => choose(a)}
                              className={cx("flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-ui", idx === sel ? "bg-surface-2" : "", a.disabledReason || blocked[a.id] ? "text-subtle" : "text-fg")}
                            >
                              <span>
                                {a.label}
                                {(a.disabledReason || blocked[a.id]) && <span className="block text-xs text-muted">{a.disabledReason ?? blocked[a.id]}</span>}
                              </span>
                              {a.mutating && <span className="tnum text-xs/inherit text-muted">{a.mutating.credits === null ? "" : priceLabel(a.mutating.credits)}</span>}
                              {a.screen && <span className="text-xs/inherit text-muted">opens a screen</span>}
                            </button>
                          );
                        })}
                      </div>
                    ),
                )}
                {notice && (
                  <p role="status" className="px-2 py-2 text-ui text-fg-2">
                    {notice}
                  </p>
                )}
                {explained && (
                  <div className="px-2 py-2 text-ui">
                    <p className="font-semibold text-fg">{explained.label}</p>
                    <p className="text-fg-2">{explained.definition}</p>
                  </div>
                )}
                {q && !resolved && (
                  <div className="space-y-2 px-2 py-3 text-ui">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-muted">Not resolved locally.</span>
                      <CostButton size="sm" credits={COMMAND_PARSE_CREDITS} separator=" — " icon={false} onClick={askServer}>
                        Ask Nominara
                      </CostButton>
                    </div>
                    <p className="text-xs text-muted">Try: {(asked?.suggestions.length ? asked.suggestions : SUGGESTIONS).map((x) => `“${x}”`).join(" · ")}</p>
                    {asked && asked.candidates.length > 0 && (
                      <div>
                        <p className="text-fg-2">Did you mean one of these? Type the one you want; nothing is chosen for you.</p>
                        <ul className="list-disc pl-5 text-fg">
                          {asked.candidates.map((c) => (
                            <li key={c.intent}>{INTENT_LABEL[c.intent]}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {asked && asked.candidates.length === 0 && asked.intent !== "unresolved" && <p className="text-fg-2">Resolved as: {INTENT_LABEL[asked.intent]}. Type it as a command to run it.</p>}
                  </div>
                )}
                {!q && list.length === 0 && <p className="px-2 py-3 text-ui text-muted">Type a project, a section, a tool, or a command.</p>}
              </div>
            </>
          )}
        </Dialog.Content>
  );
}
