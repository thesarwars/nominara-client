"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { Wallet } from "@/lib/api/contract";
import type { DailyLookups } from "@/lib/api/pending";
import { unwrap } from "@/lib/api/errors";
import { readAllPages } from "@/lib/api/paging";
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
const LEDGER_PAGE = 50;
const LEDGER_EXPORT_PAGE = 200;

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
  // The whole unfiltered ledger: spend by project and the actor filter's options are totals, not a page.
  const allLedger = useQuery({ queryKey: ["ws", ws ?? "", "ledger", "all"], queryFn: async () => unwrap(await readAllPages((cursor) => getLedger({ cursor, limit: LEDGER_EXPORT_PAGE }), "The credit ledger did not end.")), enabled: !!ws });
  const ledgerRows = ledger.data?.pages.flatMap((p) => p.rows) ?? [];
  const actors = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of allLedger.data ?? []) if (e.actor_id && !m.has(e.actor_id)) m.set(e.actor_id, e.actor_pseudonym ?? e.actor_id);
    return [...m.entries()];
  }, [allLedger.data]);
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
    for (const e of allLedger.data ?? []) if (e.entry_type === "commit" && e.credits < 0) m.set(e.project_id ?? "", (m.get(e.project_id ?? "") ?? 0) - e.credits);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [allLedger.data]);

  // PUT /v1/wallet/auto-topup requires billing:write.
  const canTopup = useCan("billing:write");
  const w = wallet.data;
  const topup = w?.auto_topup;
  const daily = (w as { daily_lookups?: DailyLookups | null } | undefined)?.daily_lookups ?? null;
  const deep = entNumber(ents.data, "deep_scan.credits");
  const keepRate = entNumber(ents.data, "prompts.credits_per_generated");
  const freePrompts = entNumber(ents.data, "prompts.free_at_creation");
  const auxScope = TOOL_SCHEDULE.find((t) => t.key === "aux_audit")!.parts[1]!;
  const name = (pid: string | null) => (pid ? (projects.data?.find((p) => p.id === pid)?.name ?? "Project") : "Workspace");
  /** The export is the whole ledger for the filter, not just the pages on screen. */
  const exportCsv = async () => {
    const r = await readAllPages((cursor) => getLedger({ ...ledgerQuery(filters), cursor, limit: LEDGER_EXPORT_PAGE }), "The credit ledger did not end.");
    if (!r.ok) {
      push({ title: "Couldn't export the ledger", body: r.error.message, tone: "critical" });
      return;
    }
    const rows = [["occurred_at", "entry_type", "action", "credits", "project", "actor", "reason"], ...r.data.map((e) => [e.occurred_at, e.entry_type, e.action_code ?? "", String(e.credits), name(e.project_id), e.actor_pseudonym ?? e.actor_type, e.reason ?? ""])];
    const a = document.createElement("a");
    a.href = `data:text/csv;charset=utf-8,${encodeURIComponent(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"))}`;
    a.download = "credit-ledger.csv";
    a.click();
  };

  return (
    <>
      <Section title="Credit wallet">
        {w && (
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <p className="text-xs/inherit text-muted">Available</p>
              <p className="tnum text-2xl font-semibold text-fg">{fmtInt(w.available)}</p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Reserved by running actions</p>
              <p className="tnum text-lg font-semibold text-fg">{fmtInt(w.reserved)}</p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Expiring soon</p>
              <p className="tnum text-lg font-semibold text-fg">{w.expiring_soon ? `${fmtInt(w.expiring_soon.credits)} on ${fmtDate(w.expiring_soon.expires_at, tz)}` : "—"}</p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Cycle ends</p>
              <p className="tnum text-lg font-semibold text-fg">{fmtDate(w.cycle_end, tz)}</p>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs/inherit text-fg-2">
          {daily && (
            <span>
              Tool runs today: {daily.used} of {daily.limit} — a separate daily limit, not lifted by buying credits
            </span>
          )}
          {usage.data && <span>PDF exports this cycle: {usage.data.pdf_exports.used}{usage.data.pdf_exports.cap !== null ? ` of ${usage.data.pdf_exports.cap}` : " (unlimited)"}</span>}
          <span>{METRIC_COPY.scheduled_tracking_continues} Scheduled scans always cost 0 credits.</span>
        </div>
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
            <Button size="sm" disabled={!canTopup.allowed} aria-describedby={reasonId(canTopup, "topup-perm-reason")} onClick={() => setTu({ pack_key: topup.pack_key ?? packs.data?.[0]?.key ?? "", threshold: String(topup.threshold ?? 100), max_per_cycle: String(topup.max_per_cycle ?? 2) })}>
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
              <span className="mb-1 block text-fg-2">Pack</span>
              <Select value={tu.pack_key} onChange={(e) => setTu({ ...tu, pack_key: e.target.value })} className="w-full">
                {(packs.data ?? []).map((p) => (
                  <option key={p.key} value={p.key}>
                    {fmtCredits(p.credits)} · ${p.price_usd}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-ui">
              <span className="mb-1 block text-fg-2">When balance is below</span>
              <input type="number" min={1} value={tu.threshold} onChange={(e) => setTu({ ...tu, threshold: e.target.value })} className={field} />
            </label>
            <label className="block text-ui">
              <span className="mb-1 block text-fg-2">At most per cycle</span>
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
        <div className="grid gap-4 md:grid-cols-2">
          <table className="w-full text-ui">
            <caption className="mb-1 text-left text-xs/inherit font-semibold text-fg-2">In a project</caption>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="py-1.5 text-fg">Scheduled scans</td>
                <td className="py-1.5 text-right text-fg-2">free</td>
              </tr>
              <tr>
                <td className="py-1.5 text-fg">Manual deep scan — one flat price</td>
                <td className="tnum py-1.5 text-right text-fg-2">{deep === null ? "—" : priceLabel(deep)}</td>
              </tr>
              <tr>
                <td className="py-1.5 text-fg">Activating a generated prompt ({freePrompts === null ? "" : `first ${freePrompts} free; `}typed prompts free)</td>
                <td className="tnum py-1.5 text-right text-fg-2">{keepRate === null ? "—" : priceLabel(keepRate)}</td>
              </tr>
              <tr>
                <td className="py-1.5 text-fg">Manual AUX re-audit (scheduled and post-fix free)</td>
                <td className="tnum py-1.5 text-right text-fg-2">{priceLabel(auxScope.credits)} {auxScope.scope?.replace(/^≤/, "up to ")}</td>
              </tr>
              <tr>
                <td className="py-1.5 text-fg">GEO Insights, patches, re-parse, exports, reports</td>
                <td className="py-1.5 text-right text-fg-2">free</td>
              </tr>
            </tbody>
          </table>
          <table className="w-full text-ui">
            <caption className="mb-1 text-left text-xs/inherit font-semibold text-fg-2">Tools</caption>
            <tbody className="divide-y divide-line">
              {TOOL_SCHEDULE.map((t) => (
                <tr key={t.key}>
                  <td className="py-1.5 text-fg">{t.name}</td>
                  <td className="tnum py-1.5 text-right text-fg-2">{t.parts.map((p) => `${p.scope ? `${p.scope}: ` : ""}${priceLabel(p.credits)}${p.unit && p.credits > 0 ? ` per ${p.unit}` : ""}`).join(" · ")}</td>
                </tr>
              ))}
              <tr>
                <td className="py-1.5 text-fg">Command bar, server-resolved (local and cached are free)</td>
                <td className="py-1.5 text-right text-fg-2">{priceLabel(COMMAND_PARSE_CREDITS)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Credit ledger"
        subtitle="Every debit, with what it was for"
        actions={
          <Button size="sm" onClick={() => void exportCsv()}>
            <Icon name="download" size={13} /> CSV
          </Button>
        }
      >
        <div className="mb-3 flex flex-wrap gap-2">
          <Select value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} aria-label="Action" size="xs">
            <option value="">All actions</option>
            {Object.entries(ACTION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select value={filters.project_id} onChange={(e) => setFilters({ ...filters, project_id: e.target.value })} aria-label="Project" size="xs">
            <option value="">All projects</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select value={filters.actor_id} onChange={(e) => setFilters({ ...filters, actor_id: e.target.value })} aria-label="Actor" size="xs">
            <option value="">All actors</option>
            {actors.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="From" className="h-7 rounded-md border border-line px-2 text-xs/inherit" />
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="To" className="h-7 rounded-md border border-line px-2 text-xs/inherit" />
        </div>
        <table className="w-full text-ui">
          <thead className="border-b border-line text-left text-2xs text-muted">
            <tr>
              <th className="py-1.5 font-medium">When</th>
              <th className="py-1.5 font-medium">What</th>
              <th className="py-1.5 font-medium">Project</th>
              <th className="py-1.5 font-medium">Who</th>
              <th className="py-1.5 text-right font-medium">Credits</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {ledgerRows.map((e) => (
              <tr key={e.id}>
                <td className="py-1.5 text-fg-2">{fmtDateTime(e.occurred_at, tz)}</td>
                <td className="py-1.5 text-fg">
                  {e.action_code ? (ACTION_LABEL[e.action_code] ?? ACTION_LABEL.other) : (ENTRY_LABEL[e.entry_type] ?? UNKNOWN_ENTRY)} <Badge className="ml-1">{e.entry_type}</Badge>
                  {e.unit_detail && (
                    <span className="block text-2xs text-muted">
                      {e.unit_detail.cells_charged + e.unit_detail.cells_cached} answers — {e.unit_detail.cells_charged} live, {e.unit_detail.cells_cached} already fresh
                    </span>
                  )}
                  {e.reason && !e.unit_detail && <span className="block text-2xs text-muted">{e.reason.replace(/_/g, " ")}</span>}
                </td>
                <td className="py-1.5 text-fg-2">{name(e.project_id)}</td>
                <td className="py-1.5 text-fg-2">{e.actor_pseudonym ?? e.actor_type}</td>
                <td className={cx("py-1.5 text-right font-medium", e.credits < 0 ? "text-fg" : "text-ok")}>
                  {e.credits > 0 ? "+" : ""}
                  {fmtInt(e.credits)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {ledger.hasNextPage && (
          <div className="mt-3 flex justify-center">
            <Button size="sm" onClick={() => void ledger.fetchNextPage()} disabled={ledger.isFetchingNextPage}>
              {ledger.isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          </div>
        )}
      </Section>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Spend by project" subtitle="Committed debits">
          <ul className="space-y-1 text-ui">
            {perProject.map(([pid, n]) => (
              <li key={pid} className="flex justify-between">
                <span className="text-fg">{name(pid || null)}</span>
                <span className="tnum text-fg-2">{fmtInt(n)} credits</span>
              </li>
            ))}
            {perProject.length === 0 && <li className="text-muted">Nothing spent yet this cycle.</li>}
          </ul>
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
            <ul className="space-y-1 text-ui">
              {invoices.data.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3">
                  <span className="text-fg">{i.hosted_invoice_url ? <a href={i.hosted_invoice_url} target="_blank" rel="noopener noreferrer" className="text-primary-ink hover:underline">{i.number ?? "Draft invoice"}</a> : (i.number ?? "Draft invoice")}</span>
                  <span className="text-fg-2">{fmtDate(i.period_start, tz)} – {fmtDate(i.period_end, tz)}</span>
                  <span className="tnum text-fg-2">{i.total} {i.currency.toUpperCase()}</span>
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
