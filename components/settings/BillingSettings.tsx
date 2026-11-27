"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LedgerEntry, Wallet } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { listMembers } from "@/lib/api/workspaces";
import { DailyCaps } from "./DailyCaps";
import { getLedger, getUsage, listCreditPacks, listInvoices, setAutoTopup } from "@/lib/api/settings";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { qk } from "@/lib/query/keys";
import { COMMAND_PARSE_CREDITS, priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { fmtCredits, fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { entNumber, useWorkspaceTimezone } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { useCan } from "@/lib/permissions/useCan";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { CreditPacks } from "./CreditPacks";
import { field, Section } from "./SettingsShell";

const ACTION_LABEL: Record<string, string> = { lookup: "Tools", manual_scan: "Deep scan", nlp_command: "Command bar", aux_manual: "Manual AUX audit", prompt_activate: "Prompt activation", other: "Other" };

/** One sentence for every entry type, so no movement of credits (an expiry included) reads as an unexplained charge. A commit is named by its action instead. */
const ENTRY_LABEL: Record<string, string> = { grant: "Cycle grant", purchase: "Credit pack purchased", reserve: "Reserved for a running action", release: "Reservation released", refund: "Refunded", expire: "Credits expired", adjustment: "Adjustment", commit: "Credits spent" };
const UNKNOWN_ENTRY = "Credit movement (unrecognised type)";
/** How many characters of an id show where the id is all we may say (a pseudonym, an unresolved member). */
const ID_SHORT = 8;
const LEDGER_PAGE = 50;
const LEDGER_EXPORT_PAGE = 200;
/** The export follows the cursor to the end, up to this many pages; past it the CSV is the newest entries and says so. */
const EXPORT_MAX_PAGES = 250;
/** The form's starting values when auto top-up is switched on; the operator edits them before saving. */
const TOPUP_FORM_DEFAULT = { threshold: 100, max_per_cycle: 2 } as const;

/** Billing & Usage (FR-SET-05): one balance, the verbatim schedule, and a ledger that explains every debit. */
/** The range of `max_per_cycle`: contracts/billing/auto-topup.schema.ts (AUTO_TOPUP_MAX_PER_CYCLE_MIN/MAX); the generated client does not export the bounds. */
const AUTO_TOPUP_MAX_PER_CYCLE = { min: 1, max: 20 } as const;

export function BillingSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, wallet, projects } = useShell();
  const tz = useWorkspaceTimezone();
  const [filters, setFilters] = useState({ action: "", project_id: "", actor_id: "", from: "", to: "" });
  const ledgerQuery = (f: typeof filters) => ({ action: (f.action || undefined) as never, project_id: f.project_id || undefined, actor_id: f.actor_id || undefined, from: f.from || undefined, to: f.to || undefined });
  // One page at a time, newest first: `pagination.cursor_next` is the next page, so an old debit is always reachable.
  const ledger = useInfiniteQuery({
    queryKey: ["ws", ws ?? "", "ledger", filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const r = await getLedger({ ...ledgerQuery(filters), cursor: pageParam, limit: LEDGER_PAGE });
      return { rows: unwrap(r), next: r.ok ? (r.pagination?.cursor_next ?? null) : null };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: !!ws,
    placeholderData: (p) => p,
  });
  const ledgerRows = ledger.data?.pages.flatMap((p) => p.rows) ?? [];
  const members = useQuery({ queryKey: qk.members(ws ?? ""), queryFn: async () => unwrap(await listMembers(ws!)), enabled: !!ws });
  /** A member's name, else their email. */
  const memberName = (userId: string) => {
    const m = members.data?.find((x) => x.user_id === userId);
    return m ? m.name || m.email : null;
  };
  /** Who did it: the member by name; an id absent from a member list that LOADED is a former member; while the list is pending or failed we know nothing, so the label is neutral; the erased member is a labelled grouping token (the server keeps a uuid pseudonym); an API key as one. */
  const whoLabel = (e: LedgerEntry) => {
    if (e.actor_id) return memberName(e.actor_id) ?? (members.isSuccess ? `Former member (${e.actor_id})` : `Member (${e.actor_id.slice(0, ID_SHORT)}…)`);
    if (e.actor_pseudonym) return "Removed member"; // the pseudonym only groups rows for a dispute; it travels in the CSV actor_id column, never on screen
    return e.actor_type === "api_key" ? "API key" : e.actor_type === "system" ? "System" : e.actor_type;
  };
  const packs = useQuery({ queryKey: ["billing", "packs"], queryFn: async () => unwrap(await listCreditPacks()) });
  const invoices = useQuery({ queryKey: ["ws", ws ?? "", "invoices"], queryFn: async () => unwrap(await listInvoices()), enabled: !!ws });
  const usage = useQuery({ queryKey: ["ws", ws ?? "", "usage"], queryFn: async () => unwrap(await getUsage()), enabled: !!ws });
  const [tu, setTu] = useState<{ pack_key: string; threshold: string; max_per_cycle: string } | null>(null);
  const saveTopup = useMutation({
    mutationFn: async (enabled: boolean) => unwrap(await setAutoTopup(enabled && tu ? { enabled, pack_key: tu.pack_key, threshold: Number(tu.threshold), max_per_cycle: Number(tu.max_per_cycle) } : { enabled: false, pack_key: null, threshold: null, max_per_cycle: null })),
    onSuccess: (d) => {
      // The config lives on the wallet (`auto_topup`); fold the saved answer into the cached wallet, no refetch.
      qc.setQueryData<Wallet>(qk.wallet(ws ?? ""), (w) => (w ? { ...w, auto_topup: d } : w));
      setTu(null);
      push({ title: d.enabled ? "Auto top-up on" : "Auto top-up off", body: d.enabled ? "The billing contact is emailed every time it fires." : undefined });
    },
    onError: (e: Error) => push({ title: "Couldn't save", body: e.message, tone: "critical" }),
  });

  const perProject = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of ledger.data?.pages.flatMap((p) => p.rows) ?? []) if (e.entry_type === "commit" && e.credits < 0) m.set(e.project_id ?? "", (m.get(e.project_id ?? "") ?? 0) - e.credits);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [ledger.data]);

  // PUT /v1/wallet/auto-topup requires billing:write.
  const canTopup = useCan("billing:write");
  const w = wallet.data;
  const topup = w?.auto_topup;
  const daily = w?.daily_lookups ?? null;
  const deep = entNumber(ents.data, "deep_scan.credits");
  const keepRate = entNumber(ents.data, "prompts.credits_per_generated");
  const freePrompts = entNumber(ents.data, "prompts.free_at_creation");
  const auxScope = TOOL_SCHEDULE.find((t) => t.key === "aux_audit")!.parts[1]!;
  const name = (pid: string | null) => (pid ? (projects.data?.find((p) => p.id === pid)?.name ?? "Project") : "Workspace");
  /** The export is the whole ledger for the filter, not just the pages on screen. */
  const [exporting, setExporting] = useState(false);
  // Aborted when the workspace changes OR the page unmounts (a switch navigates away), so an in-flight export can never carry one tenant's rows into another's file.
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    ctl.current = c;
    return () => c.abort();
  }, [ws]);
  const exportCsv = async () => {
    if (exporting) return;
    const signal = ctl.current?.signal;
    if (!signal) return;
    setExporting(true);
    try {
      await runExport(signal);
    } finally {
      if (!signal.aborted) setExporting(false);
    }
  };
  const runExport = async (signal: AbortSignal) => {
    const all: LedgerEntry[] = [];
    let cursor: string | undefined;
    let more = true;
    for (let n = 0; more && n < EXPORT_MAX_PAGES; n++) {
      const r = await getLedger({ ...ledgerQuery(filters), cursor, limit: LEDGER_EXPORT_PAGE });
      if (signal.aborted) return; // the workspace changed or the page closed mid-export: drop it rather than mix two workspaces
      if (!r.ok) {
        push({ title: "Couldn't export the ledger", body: r.error.message, tone: "critical" });
        return;
      }
      all.push(...r.data);
      cursor = r.pagination?.cursor_next ?? undefined;
      more = !!r.pagination?.has_more && !!cursor;
    }
    if (signal.aborted) return;
    if (more) push({ title: "Exported the newest entries only", body: `The ledger is longer than one file holds, so this CSV has the newest ${fmtInt(all.length)} entries. Narrow the date range to export older ones.` });
    const rows = [["occurred_at", "entry_type", "action", "credits", "project", "actor", "actor_id", "actor_type", "reason"], ...all.map((e) => [e.occurred_at, e.entry_type, e.action_code ?? "", String(e.credits), name(e.project_id), whoLabel(e), e.actor_id ?? e.actor_pseudonym ?? "", e.actor_type, e.reason ?? ""])];
    const a = document.createElement("a");
    a.href = `data:text/csv;charset=utf-8,${encodeURIComponent(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"))}`;
    a.download = "credit-ledger.csv";
    a.click();
  };

  return (
    <>
      <Section title="Credit wallet">
        {w && (
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-4">
            <div>
              <p className="text-xs/inherit text-muted">Available</p>
              <p className="tnum font-mono text-3xl leading-tight font-semibold text-fg">{fmtInt(w.available)}</p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Reserved by running actions</p>
              <p className="tnum font-mono text-lg font-semibold text-fg">{fmtInt(w.reserved)}</p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Expiring soon</p>
              <p className="tnum font-mono text-lg font-semibold text-fg">{w.expiring_soon ? `${fmtInt(w.expiring_soon.credits)} on ${fmtDate(w.expiring_soon.expires_at, tz)}` : "—"}</p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Cycle ends</p>
              <p className="tnum font-mono text-lg font-semibold text-fg">{fmtDate(w.cycle_end, tz)}</p>
            </div>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-canvas px-3.5 py-2.5 text-xs/inherit text-fg-2">
          {daily && (
            <span>
              Tool runs today: {daily.cap === null ? `${daily.used}, no daily cap on your plan` : `${daily.used} of ${daily.cap}`} — a separate daily limit, not lifted by buying credits
            </span>
          )}
          {usage.data && <span>PDF exports this cycle: {usage.data.pdf_exports.used}{usage.data.pdf_exports.cap !== null ? ` of ${usage.data.pdf_exports.cap}` : " (unlimited)"}</span>}
          <span>{METRIC_COPY.scheduled_tracking_continues} Scheduled scans always cost 0 credits.</span>
        </div>
        {usage.data && <DailyCaps usage={usage.data} timeZone={tz} />}
      </Section>

      <CreditPacks ws={ws} rolloverMonths={entNumber(ents.data, "credits.rollover_purchased_months")} />

      <Section title="Auto top-up" subtitle="Off by default. Hard-capped per cycle, and the billing contact is emailed every time it fires.">
        {topup && !tu && (
          <div className="flex flex-wrap items-center gap-3 text-ui">
            {topup.enabled ? (
              <span className="text-fg">
                On — buys {topup.pack_key} when the balance drops below {fmtInt(topup.threshold ?? 0)}, at most {topup.max_per_cycle} times a cycle ({topup.used_this_cycle} used)
              </span>
            ) : (
              <span className="text-fg-2">{topup.disabled_reason === "payment_failed" ? "Off — the last top-up payment failed, so it was turned off. Check your card, then set it up again." : "Off"}</span>
            )}
            <Button size="sm" disabled={!canTopup.allowed} aria-describedby={reasonId(canTopup, "topup-perm-reason")} onClick={() => setTu({ pack_key: topup.pack_key ?? packs.data?.[0]?.key ?? "", threshold: String(topup.threshold ?? TOPUP_FORM_DEFAULT.threshold), max_per_cycle: String(topup.max_per_cycle ?? TOPUP_FORM_DEFAULT.max_per_cycle) })}>
              {topup.enabled ? "Change" : "Set up"}
            </Button>
            {topup.enabled && (
              <Button size="sm" variant="ghost" disabled={!canTopup.allowed} aria-describedby={reasonId(canTopup, "topup-perm-reason")} onClick={() => saveTopup.mutate(false)}>
                Turn off
              </Button>
            )}
            <PermissionReason id="topup-perm-reason" can={canTopup} />
          </div>
        )}
        {tu && (
          <form
            className="grid gap-3 sm:grid-cols-4 sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              saveTopup.mutate(true);
            }}
          >
            <label className="block text-ui">
              <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Pack</span>
              <Select size="md" value={tu.pack_key} onChange={(e) => setTu({ ...tu, pack_key: e.target.value })} className="w-full">
                {(packs.data ?? []).map((p) => (
                  <option key={p.key} value={p.key}>
                    {fmtCredits(p.credits)} · ${p.price_usd}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-ui">
              <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">When balance is below</span>
              <input type="number" min={1} value={tu.threshold} onChange={(e) => setTu({ ...tu, threshold: e.target.value })} className={field} />
            </label>
            <label className="block text-ui">
              <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">At most per cycle</span>
              <input type="number" min={AUTO_TOPUP_MAX_PER_CYCLE.min} max={AUTO_TOPUP_MAX_PER_CYCLE.max} value={tu.max_per_cycle} onChange={(e) => setTu({ ...tu, max_per_cycle: e.target.value })} className={field} />
            </label>
            <div className="flex gap-2">
              <Button size="sm" type="submit" variant="primary" disabled={!canTopup.allowed || saveTopup.isPending} aria-describedby={reasonId(canTopup, "topup-perm-reason")}>
                Turn on
              </Button>
              <Button size="sm" onClick={() => setTu(null)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Section>

      <Section title="What things cost" subtitle="The same schedule every price in the product comes from">
        <div className="grid items-start gap-4 md:grid-cols-2">
          <table className="w-full text-ui">
            <caption className="mb-1 text-left font-mono text-2xs font-medium tracking-widest text-muted uppercase">In a project</caption>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="py-2 text-fg">Scheduled scans</td>
                <td className="py-2 text-right font-mono text-fg-2">free</td>
              </tr>
              <tr>
                <td className="py-2 text-fg">Manual deep scan — one flat price</td>
                <td className="tnum py-2 text-right font-mono text-fg-2">{deep === null ? "—" : priceLabel(deep)}</td>
              </tr>
              <tr>
                <td className="py-2 text-fg">Activating a generated prompt ({freePrompts === null ? "" : `first ${freePrompts} free; `}typed prompts free)</td>
                <td className="tnum py-2 text-right font-mono text-fg-2">{keepRate === null ? "—" : priceLabel(keepRate)}</td>
              </tr>
              <tr>
                <td className="py-2 text-fg">Manual AUX re-audit (scheduled and post-fix free)</td>
                <td className="tnum py-2 text-right font-mono text-fg-2">{priceLabel(auxScope.credits)} {auxScope.scope?.replace(/^≤/, "up to ")}</td>
              </tr>
              <tr>
                <td className="py-2 text-fg">GEO Insights, patches, re-parse, exports, reports</td>
                <td className="py-2 text-right font-mono text-fg-2">free</td>
              </tr>
            </tbody>
          </table>
          <table className="w-full text-ui">
            <caption className="mb-1 text-left font-mono text-2xs font-medium tracking-widest text-muted uppercase">Tools</caption>
            <tbody className="divide-y divide-line">
              {TOOL_SCHEDULE.map((t) => (
                <tr key={t.key}>
                  <td className="py-2 text-fg">{t.name}</td>
                  <td className="tnum py-2 text-right font-mono text-fg-2">{t.parts.map((p) => `${p.scope ? `${p.scope}: ` : ""}${priceLabel(p.credits)}${p.unit && p.credits > 0 ? ` per ${p.unit}` : ""}`).join(" · ")}</td>
                </tr>
              ))}
              <tr>
                <td className="py-2 text-fg">Command bar, server-resolved (local and cached are free)</td>
                <td className="py-2 text-right font-mono text-fg-2">{priceLabel(COMMAND_PARSE_CREDITS)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        flush
        title="Credit ledger"
        subtitle="Every debit, with what it was for"
        actions={
          <Button size="sm" onClick={() => void exportCsv()} disabled={exporting || members.isPending}>
            <Icon name="download" size={13} /> {exporting ? "Exporting…" : "CSV"}
          </Button>
        }
      >
        <div className="flex flex-wrap gap-2 border-b border-line px-5 py-3">
          <Select value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} aria-label="Action" size="sm">
            <option value="">All actions</option>
            {Object.entries(ACTION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select value={filters.project_id} onChange={(e) => setFilters({ ...filters, project_id: e.target.value })} aria-label="Project" size="sm">
            <option value="">All projects</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select value={filters.actor_id} onChange={(e) => setFilters({ ...filters, actor_id: e.target.value })} aria-label="Actor" size="sm">
            <option value="">All actors</option>
            {(members.data ?? []).map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.name || m.email}
              </option>
            ))}
          </Select>
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="From" className="h-8 rounded-lg border border-line-input bg-surface px-2 text-xs/inherit" />
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="To" className="h-8 rounded-lg border border-line-input bg-surface px-2 text-xs/inherit" />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full min-w-176 text-ui">
          <thead className="bg-canvas text-left font-mono text-2xs tracking-widest text-muted uppercase">
            <tr>
              <th scope="col" className="px-5 py-2.5 font-medium">When</th>
              <th scope="col" className="px-2 py-2.5 font-medium">What</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Project</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Who</th>
              <th scope="col" className="px-5 py-2.5 text-right font-medium">Credits</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {ledgerRows.map((e) => (
              <tr key={e.id}>
                <td className="px-5 py-2.5 font-mono text-xs/inherit text-fg-2">{fmtDateTime(e.occurred_at, tz)}</td>
                <td className="px-2 py-2.5 text-fg">
                  {e.action_code ? (ACTION_LABEL[e.action_code] ?? ACTION_LABEL.other) : (ENTRY_LABEL[e.entry_type] ?? UNKNOWN_ENTRY)} <Badge className="ml-1">{e.entry_type}</Badge>
                  {e.unit_detail && (
                    <span className="block text-2xs text-muted">
                      {e.unit_detail.cells_charged + e.unit_detail.cells_cached} answers — {e.unit_detail.cells_charged} live, {e.unit_detail.cells_cached} already fresh
                    </span>
                  )}
                  {e.reason && !e.unit_detail && <span className="block text-2xs text-muted">{e.reason.replace(/_/g, " ")}</span>}
                </td>
                <td className="px-2 py-2.5 text-fg-2">{name(e.project_id)}</td>
                <td className="px-2 py-2.5 text-fg-2">{whoLabel(e)}</td>
                <td className={cx("px-5 py-2.5 text-right font-mono font-semibold", e.credits < 0 ? "text-fg" : "text-ok")}>
                  {e.credits > 0 ? "+" : ""}
                  {fmtInt(e.credits)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {ledger.hasNextPage && (
          <div className="flex border-t border-line px-5 py-3 items-center justify-center gap-3">
            {ledger.isFetchNextPageError && <span className="text-ui text-fg-2">Couldn't load more entries. The ones above are still correct.</span>}
            <Button size="sm" onClick={() => void ledger.fetchNextPage()} disabled={ledger.isFetchingNextPage}>
              {ledger.isFetchingNextPage ? "Loading…" : ledger.isFetchNextPageError ? "Retry" : "Load more"}
            </Button>
          </div>
        )}
      </Section>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Spend by project" subtitle="Committed debits in the entries loaded in the ledger above; load more to include older ones">
          {ledger.isPending ? (
            <div data-testid="spend-skeleton" className="space-y-2">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-full" />
            </div>
          ) : ledger.isError && !ledger.data ? (
            <ErrorState message={ledger.error.message} onRetry={() => void ledger.refetch()} />
          ) : (
            <ul className="text-ui">
              {perProject.map(([pid, n]) => (
                <li key={pid} className="flex justify-between gap-3 border-b border-line py-2 last:border-b-0">
                  <span className="text-fg">{name(pid || null)}</span>
                  <span className="tnum font-mono text-fg-2">{fmtInt(n)} credits</span>
                </li>
              ))}
              {perProject.length === 0 && <li className="text-muted">No committed debits in the entries loaded.</li>}
            </ul>
          )}
        </Section>
        <Section title="Invoices">
          {invoices.isPending ? (
            <div data-testid="invoices-skeleton" className="space-y-2">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-full" />
            </div>
          ) : invoices.isError ? (
            <ErrorState message={invoices.error.message} onRetry={() => void invoices.refetch()} />
          ) : invoices.data.length === 0 ? (
            <EmptyState title="No invoices yet" body="Invoices appear here after your first billing period closes." />
          ) : (
            <ul className="text-ui">
              {invoices.data.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
                  <span className="text-fg">{i.hosted_invoice_url ? <a href={i.hosted_invoice_url} target="_blank" rel="noopener noreferrer" className="text-primary-ink hover:underline">{i.number ?? "Draft invoice"}</a> : (i.number ?? "Draft invoice")}</span>
                  <span className="text-fg-2">{fmtDate(i.period_start, tz)} – {fmtDate(i.period_end, tz)}</span>
                  <span className="tnum font-mono text-fg-2">{i.total} {i.currency.toUpperCase()}</span>
                  <Badge tone={i.status === "paid" ? "ok" : "neutral"}>{i.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
