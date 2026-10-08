"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { DailyLookups } from "@/lib/api/pending";
import { unwrap } from "@/lib/api/errors";
import { getAutoTopup, getLedger, getUsage, listCreditPacks, listInvoices, purchasePack, setAutoTopup } from "@/lib/api/settings";
import { checkoutTarget } from "@/lib/billing/pack-return";
import { METRIC_COPY, PACK_RETURN_COPY } from "@/lib/copy/metrics";
import { COMMAND_PARSE_CREDITS, priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { fmtCredits, fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { entNumber, useWalletSink } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";
import { field, Section } from "./SettingsShell";

const ACTION_LABEL: Record<string, string> = { lookup: "Tools", manual_scan: "Deep scan", nlp_command: "Command bar", aux_manual: "Manual AUX audit", prompt_activate: "Prompt activation", other: "Other" };

/** Billing & Usage (FR-SET-05): one balance, the verbatim schedule, and a ledger that explains every debit. */
export function BillingSettings() {
  const qc = useQueryClient();
  const search = useSearchParams();
  const router = useRouter();
  const push = useToasts((s) => s.push);
  const { ws, ents, wallet, me, projects } = useShell();
  const sink = useWalletSink(ws);
  const tz = me.data?.timezone ?? "UTC";
  const [filters, setFilters] = useState({ action: "", project_id: "", from: "", to: "" });
  const ledger = useQuery({ queryKey: ["ws", ws ?? "", "ledger", filters], queryFn: async () => unwrap(await getLedger({ action: (filters.action || undefined) as never, project_id: filters.project_id || undefined, from: filters.from || undefined, to: filters.to || undefined })), enabled: !!ws, placeholderData: (p) => p });
  const allLedger = useQuery({ queryKey: ["ws", ws ?? "", "ledger", "all"], queryFn: async () => unwrap(await getLedger({})), enabled: !!ws });
  const packs = useQuery({ queryKey: ["billing", "packs"], queryFn: async () => unwrap(await listCreditPacks()) });
  const invoices = useQuery({ queryKey: ["ws", ws ?? "", "invoices"], queryFn: async () => unwrap(await listInvoices()), enabled: !!ws });
  const usage = useQuery({ queryKey: ["ws", ws ?? "", "usage"], queryFn: async () => unwrap(await getUsage()), enabled: !!ws });
  const topup = useQuery({ queryKey: ["ws", ws ?? "", "auto-topup"], queryFn: async () => unwrap(await getAutoTopup()), enabled: !!ws });
  const [tu, setTu] = useState<{ pack_key: string; threshold: string; max_per_cycle: string } | null>(null);
  const buy = useMutation({
    mutationFn: async (key: string) => unwrap(await purchasePack(key), sink),
    // Hosted Checkout: credits land only when Stripe's verified webhook settles the purchase, so this response is a redirect, never "credits added".
    onSuccess: (r) => {
      const target = checkoutTarget(r.checkout_url);
      if (target.kind === "hosted") window.location.assign(target.url);
      else if (target.kind === "demo") router.push(target.path);
      else push({ title: "Purchase not started", body: PACK_RETURN_COPY.refused, tone: "critical" });
    },
    onError: (e: Error) => push({ title: "Purchase failed", body: e.message, tone: "critical" }),
  });
  const saveTopup = useMutation({
    mutationFn: async (enabled: boolean) => unwrap(await setAutoTopup(enabled && tu ? { enabled, pack_key: tu.pack_key, threshold: Number(tu.threshold), max_per_cycle: Number(tu.max_per_cycle) } : { enabled: false, pack_key: null, threshold: null, max_per_cycle: null })),
    onSuccess: (d) => {
      qc.setQueryData(["ws", ws ?? "", "auto-topup"], d);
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

  const w = wallet.data;
  const daily = (w as { daily_lookups?: DailyLookups | null } | undefined)?.daily_lookups ?? null;
  const deep = entNumber(ents.data, "deep_scan.credits");
  const keepRate = entNumber(ents.data, "prompts.credits_per_generated");
  const highlight = search.get("pack");
  const name = (pid: string | null) => (pid ? (projects.data?.find((p) => p.id === pid)?.name ?? "Project") : "Workspace");
  const exportCsv = () => {
    const rows = [["occurred_at", "entry_type", "action", "credits", "project", "actor", "reason"], ...(ledger.data ?? []).map((e) => [e.occurred_at, e.entry_type, e.action_code ?? "", String(e.credits), name(e.project_id), e.actor_pseudonym ?? e.actor_type, e.reason ?? ""])];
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
              <p className="text-[12px] text-muted">Available</p>
              <p className="tnum text-2xl font-semibold text-fg">{fmtInt(w.available)}</p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Reserved by running actions</p>
              <p className="tnum text-lg font-semibold text-fg">{fmtInt(w.reserved)}</p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Expiring soon</p>
              <p className="tnum text-lg font-semibold text-fg">{w.expiring_soon ? `${fmtInt(w.expiring_soon.credits)} on ${fmtDate(w.expiring_soon.expires_at, tz)}` : "—"}</p>
            </div>
            <div>
              <p className="text-[12px] text-muted">Cycle ends</p>
              <p className="tnum text-lg font-semibold text-fg">{fmtDate(w.cycle_end, tz)}</p>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[12px] text-fg-2">
          {daily && (
            <span>
              Tool runs today: {daily.used} of {daily.limit} — a separate daily limit, not lifted by buying credits
            </span>
          )}
          {usage.data && <span>PDF exports this cycle: {usage.data.pdf_exports.used}{usage.data.pdf_exports.cap !== null ? ` of ${usage.data.pdf_exports.cap}` : " (unlimited)"}</span>}
          <span>{METRIC_COPY.scheduled_tracking_continues} Scheduled scans always cost 0 credits.</span>
        </div>
      </Section>

      <Section title="Buy credits" subtitle="One-time packs; purchased credits last 12 months">
        <div className="flex flex-wrap gap-3">
          {(packs.data ?? []).map((p) => (
            <div key={p.key} className={cx("flex items-center gap-3 rounded-md border px-3 py-2 text-[13px]", highlight === p.key ? "border-primary ring-2 ring-primary-soft" : "border-line")}>
              <span className="tnum font-semibold text-fg">{fmtCredits(p.credits)}</span>
              <span className="text-fg-2">
                {p.display_name} · ${p.price_usd}
              </span>
              <Button size="sm" variant={highlight === p.key ? "primary" : "secondary"} onClick={() => buy.mutate(p.key)} disabled={buy.isPending}>
                Buy — pay on Stripe
              </Button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Auto top-up" subtitle="Off by default. Hard-capped per cycle, and the billing contact is emailed every time it fires.">
        {topup.data && !tu && (
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            {topup.data.enabled ? (
              <span className="text-fg">
                On — buys {topup.data.pack_key} when the balance drops below {fmtInt(topup.data.threshold ?? 0)}, at most {topup.data.max_per_cycle} times a cycle ({topup.data.used_this_cycle} used)
              </span>
            ) : (
              <span className="text-fg-2">Off</span>
            )}
            <Button size="sm" onClick={() => setTu({ pack_key: topup.data!.pack_key ?? packs.data?.[0]?.key ?? "", threshold: String(topup.data!.threshold ?? 100), max_per_cycle: String(topup.data!.max_per_cycle ?? 2) })}>
              {topup.data.enabled ? "Change" : "Set up"}
            </Button>
            {topup.data.enabled && (
              <Button size="sm" variant="ghost" onClick={() => saveTopup.mutate(false)}>
                Turn off
              </Button>
            )}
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
            <label className="block text-[13px]">
              <span className="mb-1 block text-fg-2">Pack</span>
              <Select value={tu.pack_key} onChange={(e) => setTu({ ...tu, pack_key: e.target.value })} className="w-full">
                {(packs.data ?? []).map((p) => (
                  <option key={p.key} value={p.key}>
                    {fmtCredits(p.credits)} · ${p.price_usd}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-[13px]">
              <span className="mb-1 block text-fg-2">When balance is below</span>
              <input type="number" min={1} value={tu.threshold} onChange={(e) => setTu({ ...tu, threshold: e.target.value })} className={field} />
            </label>
            <label className="block text-[13px]">
              <span className="mb-1 block text-fg-2">At most per cycle</span>
              <input type="number" min={1} max={10} value={tu.max_per_cycle} onChange={(e) => setTu({ ...tu, max_per_cycle: e.target.value })} className={field} />
            </label>
            <div className="flex gap-2">
              <Button size="sm" type="submit" variant="primary" disabled={saveTopup.isPending}>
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
          <table className="w-full text-[13px]">
            <caption className="mb-1 text-left text-[12px] font-semibold text-fg-2">In a project</caption>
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
                <td className="py-1.5 text-fg">Activating a generated prompt (first 10 free; typed prompts free)</td>
                <td className="tnum py-1.5 text-right text-fg-2">{keepRate === null ? "—" : priceLabel(keepRate)}</td>
              </tr>
              <tr>
                <td className="py-1.5 text-fg">Manual AUX re-audit (scheduled and post-fix free)</td>
                <td className="tnum py-1.5 text-right text-fg-2">{priceLabel(TOOL_SCHEDULE.find((t) => t.key === "aux_audit")!.parts[1]!.credits)} up to 25 pages</td>
              </tr>
              <tr>
                <td className="py-1.5 text-fg">GEO Insights, patches, re-parse, exports, reports</td>
                <td className="py-1.5 text-right text-fg-2">free</td>
              </tr>
            </tbody>
          </table>
          <table className="w-full text-[13px]">
            <caption className="mb-1 text-left text-[12px] font-semibold text-fg-2">Tools</caption>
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
          <Button size="sm" onClick={exportCsv}>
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
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="From" className="h-7 rounded-md border border-line px-2 text-[12px]" />
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="To" className="h-7 rounded-md border border-line px-2 text-[12px]" />
        </div>
        <table className="w-full text-[13px]">
          <thead className="border-b border-line text-left text-[11px] text-muted">
            <tr>
              <th className="py-1.5 font-medium">When</th>
              <th className="py-1.5 font-medium">What</th>
              <th className="py-1.5 font-medium">Project</th>
              <th className="py-1.5 font-medium">Who</th>
              <th className="py-1.5 text-right font-medium">Credits</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {(ledger.data ?? []).map((e) => (
              <tr key={e.id}>
                <td className="py-1.5 text-fg-2">{fmtDateTime(e.occurred_at, tz)}</td>
                <td className="py-1.5 text-fg">
                  {e.action_code ? ACTION_LABEL[e.action_code] : e.entry_type} <Badge className="ml-1">{e.entry_type}</Badge>
                  {e.unit_detail && (
                    <span className="block text-[11px] text-muted">
                      {e.unit_detail.cells_charged + e.unit_detail.cells_cached} answers — {e.unit_detail.cells_charged} live, {e.unit_detail.cells_cached} already fresh
                    </span>
                  )}
                  {e.reason && !e.unit_detail && <span className="block text-[11px] text-muted">{e.reason.replace(/_/g, " ")}</span>}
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
      </Section>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Spend by project" subtitle="Committed debits">
          <ul className="space-y-1 text-[13px]">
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
          <ul className="space-y-1 text-[13px]">
            {(invoices.data ?? []).map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3">
                <span className="text-fg">{i.number}</span>
                <span className="text-fg-2">{i.period}</span>
                <span className="tnum text-fg-2">${i.amount_usd}</span>
                <Badge tone={i.status === "paid" ? "ok" : "neutral"}>{i.status}</Badge>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
