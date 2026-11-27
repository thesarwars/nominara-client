"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ReportSection, ScheduledReport } from "@/lib/api/contract";
import type { AgencyThemeAdmin, PortalTab, ShareToken } from "@/lib/api/contract";
import { getGrowthMap, getScorecards } from "@/lib/api/analytics";
import { getLatestAudit } from "@/lib/api/aux";
import { getCompetitorPanel } from "@/lib/api/competitors";
import { unwrap } from "@/lib/api/errors";
import { createSchedule, deleteSchedule, exportReport, getMethodology, revokeReportLink, listSchedules, listShareTokens, listThemes, mintShareToken, revokeShareToken, sendScheduleNow, setSchedulePaused } from "@/lib/api/reports";
import { getSourceIndex } from "@/lib/api/sources";
import { listTasks } from "@/lib/api/tasks";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk, STALE } from "@/lib/query/keys";
import { useCan } from "@/lib/permissions/useCan";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { RowMenu } from "@/components/ui/RowMenu";
import { Select } from "@/components/ui/Select";
import { exportFailureBody, openDownload } from "./exportDownload";
import { RecentExports, type RecentExport } from "./RecentExports";
import { DeliveryStatusLine, scheduleRefetchInterval } from "./DeliveryStatus";
import { ReportPreview, SECTION_LABEL, type SectionLoad } from "./ReportPreview";

const SECTIONS: ReportSection[] = ["overview", "growth_map", "matrix", "competitors", "sources", "tasks", "aux"];
const TABS: { key: PortalTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "growth_map", label: "Growth Map" },
  { key: "matrix", label: "Prompt matrix" },
  { key: "sources", label: "Sources" },
  { key: "tasks", label: "Action plan" },
];
const CADENCE_LABEL: Record<ScheduledReport["cadence"], string> = { weekly: "Weekly", biweekly: "Every two weeks", monthly: "Monthly", quarterly: "Quarterly" };
/** What the preview needs to know of a read: still loading, or failed (with the retry). Settled data, empty or not, is the preview's own business. */
const loadOf = (q: { isLoading: boolean; isError: boolean; refetch: () => unknown }): SectionLoad | undefined => (q.isLoading ? "loading" : q.isError ? { failed: () => void q.refetch() } : undefined);
const input = "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-ui text-fg focus:border-primary focus:outline-none";

/**
 * Reports — /p/{project}/reports (page-inventory §13): compose, preview, export, share read-only, and
 * schedule. Every export carries the non-removable methodology footer; gated options name their tier.
 */
export function ReportsSection() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { slug, project, ws, ents } = useProject();
  const { filters } = useProjectFilters(slug);
  const pid = project?.id ?? "";
  const enabled = !!ws && !!project;
  const tz = useWorkspaceTimezone();
  const tf = (["7d", "30d", "90d"] as const).find((t) => t === filters.timeframe) ?? "30d";
  const q = { timeframe: tf, engines: "" };

  const [sections, setSections] = useState<ReportSection[]>(["overview", "growth_map", "sources", "tasks"]);
  const [hideCompetitors, setHideCompetitors] = useState(false);
  const [hideCosts, setHideCosts] = useState(true);
  const [share, setShare] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [recent, setRecent] = useState<RecentExport[]>([]);
  const canBrand = useCan("agency:branding");
  const [minted, setMinted] = useState<{ url: string; label: string } | null>(null);

  const themes = useQuery({ queryKey: qk.themes(ws ?? ""), queryFn: async () => unwrap(await listThemes()), enabled });
  const footer = useQuery({ queryKey: qk.methodology(ws ?? "", pid, tf), queryFn: async () => unwrap(await getMethodology(pid, tf)), enabled });
  const sc = useQuery({ queryKey: qk.scorecards(ws ?? "", pid, q), queryFn: async () => unwrap(await getScorecards(pid, q)), enabled, staleTime: STALE.scorecards });
  const gm = useQuery({ queryKey: qk.growthMap(ws ?? "", pid, { ...q, report: true }), queryFn: async () => unwrap(await getGrowthMap(pid, q)), enabled: enabled && sections.includes("growth_map"), staleTime: STALE.growthMap });
  const tasks = useQuery({ queryKey: qk.tasks(ws ?? "", pid), queryFn: async () => unwrap(await listTasks(pid)), enabled: enabled && sections.includes("tasks"), staleTime: STALE.tasks });
  const sources = useQuery({ queryKey: qk.sources(ws ?? "", pid, tf), queryFn: async () => unwrap(await getSourceIndex(pid, tf)), enabled: enabled && sections.includes("sources") });
  const audit = useQuery({ queryKey: qk.auxAudit(ws ?? "", pid), queryFn: async () => unwrap(await getLatestAudit(pid)), enabled: enabled && sections.includes("aux") });
  const cq = { timeframe: tf, engines: "" };
  const panel = useQuery({ queryKey: qk.competitors(ws ?? "", pid, cq), queryFn: async () => unwrap(await getCompetitorPanel(pid, cq)), enabled: enabled && sections.includes("competitors") });
  const tokens = useQuery({ queryKey: qk.shareTokens(ws ?? ""), queryFn: async () => unwrap(await listShareTokens()), enabled });
  const schedules = useQuery({ queryKey: qk.schedules(ws ?? ""), queryFn: async () => unwrap(await listSchedules()), enabled, refetchInterval: (q) => scheduleRefetchInterval(q.state.data) });

  const exp = useMutation({
    mutationFn: async (format: "pdf" | "csv") => unwrap(await exportReport(pid, { format, sections, timeframe: tf, hide_competitors: hideCompetitors, hide_costs: hideCosts })),
    onSuccess: (r) => {
      setRecent((x) => [{ export_id: r.export_id, filename: r.filename, format: r.format, at: new Date().toISOString(), download_url: r.download_url, link_revoked_at: null }, ...x].slice(0, 10));
      openDownload(r.export_id);
      push({ title: `${r.format.toUpperCase()} ready`, body: r.format === "pdf" && r.pdf.cap !== null ? `${r.pdf.used} of ${r.pdf.cap} PDF exports used this cycle. Free.` : "Free — exports never cost credits." });
    },
    onError: (e: Error) => push({ title: "Export failed", body: exportFailureBody(e), tone: "critical" }),
  });
  const revokeLink = useMutation({
    mutationFn: async (x: RecentExport) => unwrap(await revokeReportLink(x.export_id)),
    onSuccess: (r) => {
      setRecent((x) => x.map((e) => (e.export_id === r.export_id ? { ...e, link_revoked_at: r.link_revoked_at } : e)));
      push({ title: "Report link revoked", body: "The emailed link now shows “This link was revoked.”" });
    },
    onError: (e: Error) => push({ title: "Couldn't revoke the link", body: e.message, tone: "critical" }),
  });
  const revoke = useMutation({
    mutationFn: async (t: ShareToken) => unwrap(await revokeShareToken(t.id)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.shareTokens(ws ?? "") });
      push({ title: "Link revoked", body: "Anyone viewing it is signed out on their next request." });
    },
  });
  const scheduleAction = useMutation({
    mutationFn: async (a: { kind: "pause" | "resume" | "send" | "delete"; s: ScheduledReport }) =>
      a.kind === "send" ? unwrap(await sendScheduleNow(a.s.id)) : a.kind === "delete" ? unwrap(await deleteSchedule(a.s.id)) : unwrap(await setSchedulePaused(a.s.id, a.kind === "pause")),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.schedules(ws ?? "") }),
    onError: (e: Error) => push({ title: "Couldn't update the schedule", body: e.message, tone: "critical" }),
  });

  if (!project || !ws) return null;
  const pdfEnt = ent(ents.data, "exports.pdf_per_cycle");
  const pdfOk = pdfEnt !== undefined && pdfEnt !== 0 && pdfEnt !== false;
  const csvOk = ent(ents.data, "exports.csv") === true;
  const shareEnt = ent(ents.data, "share_links.enabled");
  const shareOk = shareEnt !== undefined && shareEnt !== false;
  const theme = themes.data?.find((t) => t.is_default) ?? themes.data?.[0] ?? null;
  const toggle = (s: ReportSection) => setSections((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  const projectTokens = (tokens.data ?? []).filter((t) => t.scope_project_ids.includes(pid));
  const projectSchedules = (schedules.data ?? []).filter((s) => s.project_ids.includes(pid));

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <div className="flex flex-col gap-1.5">
        <p className="font-mono text-2xs tracking-widest text-muted uppercase">Reports · client delivery</p>
        <h1 id="rp-h" className="text-3xl leading-tight font-semibold tracking-tight text-fg">
          Compose a report
        </h1>
        <p className="text-ui text-fg-2">Pick the sections; the preview updates as you go. Last {tf} — change it in the filter bar.</p>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(320px,420px)_1fr]">
        <section aria-label="Client report" className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <fieldset className="space-y-1">
            <legend className="mb-2 font-mono text-2xs tracking-widest text-muted uppercase">Sections</legend>
            {SECTIONS.map((s) => (
              <label key={s} className="flex min-h-7 items-center gap-2.5 text-ui text-fg">
                <input type="checkbox" checked={sections.includes(s)} onChange={() => toggle(s)} className="size-4 accent-[var(--n-primary)]" />
                {SECTION_LABEL[s]}
              </label>
            ))}
          </fieldset>
          <div role="separator" className="border-t border-line" />
          <fieldset className="space-y-2">
            <legend className="mb-2 font-mono text-2xs tracking-widest text-muted uppercase">For the client</legend>
            <label className="flex items-start gap-2 text-ui text-fg">
              <input type="checkbox" checked={hideCompetitors} onChange={(e) => setHideCompetitors(e.target.checked)} className="mt-0.5 size-4 accent-[var(--n-primary)]" />
              <span>
                Hide competitor names <span className="block text-xs/inherit text-muted">Shows Competitor A/B/C and drops the comparison table.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-ui text-fg">
              <input type="checkbox" checked={hideCosts} onChange={(e) => setHideCosts(e.target.checked)} className="mt-0.5 size-4 accent-[var(--n-primary)]" />
              <span>
                Hide usage and cost figures <span className="block text-xs/inherit text-muted">Quotas, capture counts and credits.</span>
              </span>
            </label>
          </fieldset>
          <p className="text-xs/inherit text-muted">Theme: {theme?.name ?? "—"} · edit it in Settings → White-label.</p>
          <div className="flex flex-wrap items-start gap-2 border-t border-line pt-4">
            {pdfOk ? (
              <Button size="sm" variant="primary" onClick={() => exp.mutate("pdf")} disabled={!sections.length || exp.isPending}>
                <Icon name="download" size={13} /> PDF — free
              </Button>
            ) : (
              <EntitlementGate plan={minPlanFor("exports.pdf_per_cycle", (v) => typeof v === "number" ? v > 0 : v === "unlimited")}>
                <Icon name="download" size={13} /> PDF
              </EntitlementGate>
            )}
            {csvOk ? (
              <Button size="sm" onClick={() => exp.mutate("csv")} disabled={!sections.length || exp.isPending}>
                <Icon name="download" size={13} /> CSV — free
              </Button>
            ) : (
              <EntitlementGate plan={minPlanFor("exports.csv", (v) => v === true)}>
                <Icon name="download" size={13} /> CSV
              </EntitlementGate>
            )}
            {shareOk ? (
              <Button size="sm" onClick={() => setShare(true)}>
                <Icon name="link" size={13} /> Share link
              </Button>
            ) : (
              <EntitlementGate plan={minPlanFor("share_links.enabled", (v) => v !== false)}>
                <Icon name="link" size={13} /> Share link
              </EntitlementGate>
            )}
          </div>
          {typeof pdfEnt === "number" && <p className="text-2xs text-muted">{pdfEnt} PDF exports per cycle on your plan.</p>}
        </section>

        <div className="rounded-xl bg-surface-2 p-5">
        <ReportPreview
          projectName={project.name}
          timeframe={tf}
          sections={sections}
          hideCompetitors={hideCompetitors}
          theme={theme}
          footer={footer.isError ? null : footer.data}
          sc={sc.data}
          gm={gm.data}
          tasks={tasks.data}
          sources={sources.data}
          audit={audit.data?.[0]}
          competitors={(panel.data?.rows ?? []).filter((r) => r.tracked && !r.is_brand).map((r) => r.label)}
          load={{ overview: loadOf(sc), matrix: loadOf(sc), growth_map: loadOf(gm), tasks: loadOf(tasks), sources: loadOf(sources), aux: loadOf(audit), competitors: loadOf(panel) }}
          tz={tz}
        />
        </div>
      </div>

      <section aria-labelledby="sl-h" className="overflow-hidden rounded-xl border border-line bg-surface">
        <header className="flex items-center justify-between border-b border-line bg-canvas px-4 py-3">
          <h2 id="sl-h" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            Share links <span className="font-sans font-normal tracking-normal text-muted normal-case">· read-only, password-protected by default</span>
          </h2>
        </header>
        <div>
          {projectTokens.length === 0 ? (
            <p className="px-4 py-4 text-ui text-muted">No links for this project yet.</p>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full min-w-170 text-ui">
              <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Label</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Link</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Shows</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Views</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Expires</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                  <th scope="col" className="w-12 px-3 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projectTokens.map((t) => {
                  const expired = t.expires_at !== null && Date.parse(t.expires_at) < tokens.dataUpdatedAt;
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 font-medium text-fg">{t.label}</td>
                      <td className="px-3 py-3 font-mono text-xs/inherit text-fg-2">/r/{t.token_prefix}…</td>
                      <td className="px-3 py-3 text-fg-2">
                        {t.scope_tabs.length} sections{t.hide_competitors ? " · competitors hidden" : ""}
                        {t.password_required ? "" : " · no password"}
                      </td>
                      <td className="tnum px-3 py-3 text-right font-mono text-fg-2">
                        {fmtInt(t.view_count)}
                        {t.max_views ? ` / ${fmtInt(t.max_views)}` : ""}
                      </td>
                      <td className="px-3 py-3 text-fg-2">{t.expires_at ? fmtDate(t.expires_at, tz) : "never"}</td>
                      <td className="px-3 py-3">{t.revoked_at ? <Badge>revoked</Badge> : expired ? <Badge>expired</Badge> : <Badge tone="ok">active</Badge>}</td>
                      <td className="px-3 py-1.5 text-right">{!t.revoked_at && <RowMenu label={`Actions for ${t.label}`} actions={[{ label: "Revoke now", tone: "critical", onSelect: () => revoke.mutate(t) }]} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
          <p className="border-t border-line bg-canvas px-4 py-2.5 text-xs/inherit text-muted">The full link is shown once, when you create it. A lost link is re-created, never recovered.</p>
        </div>
      </section>

      <RecentExports exports={recent} canRevoke={canBrand.allowed} tz={tz} onRevoke={(x) => revokeLink.mutate(x)} />

      <section aria-labelledby="sr-h" className="overflow-hidden rounded-xl border border-line bg-surface">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-4 py-3">
          <h2 id="sr-h" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            Scheduled reports <span className="font-sans font-normal tracking-normal text-muted normal-case">· free; PDFs count toward your plan&apos;s export allowance</span>
          </h2>
          {pdfOk || csvOk ? (
            <Button size="sm" onClick={() => setSchedule(true)}>
              <Icon name="calendar" size={13} /> Schedule
            </Button>
          ) : (
            <EntitlementGate plan={minPlanFor("exports.csv", (v) => v === true)}>
              <Icon name="calendar" size={13} /> Schedule
            </EntitlementGate>
          )}
        </header>
        <div className="divide-y divide-line">
          {projectSchedules.length === 0 ? (
            <p className="px-4 py-4 text-ui text-muted">Nothing scheduled for this project.</p>
          ) : (
            projectSchedules.map((s) => (
              <div key={s.id}>
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-ui font-medium text-fg">{s.label}</p>
                    <p className="text-xs/inherit text-muted">
                      {CADENCE_LABEL[s.cadence]} · {s.format.toUpperCase()} · {s.sections.map((x) => SECTION_LABEL[x]).join(", ")} · to {s.recipients.join(", ")}
                    </p>
                  </div>
                  <span className="tnum text-xs/inherit text-fg-2">{s.paused ? "Paused" : `Next ${fmtDateTime(s.next_run_at, tz)}`}</span>
                  <RowMenu
                    label={`Actions for ${s.label}`}
                    actions={[
                      { label: "Send now", onSelect: () => scheduleAction.mutate({ kind: "send", s }) },
                      s.paused ? { label: "Resume", onSelect: () => scheduleAction.mutate({ kind: "resume", s }) } : { label: "Pause", onSelect: () => scheduleAction.mutate({ kind: "pause", s }) },
                      { label: "Delete", tone: "critical", onSelect: () => scheduleAction.mutate({ kind: "delete", s }) },
                    ]}
                  />
                </div>
                {s.deliveries.length > 0 && (
                  <ul aria-label={`Delivery history for ${s.label}`} tabIndex={0} className="max-h-48 divide-y divide-line overflow-y-auto border-t border-line bg-canvas text-xs/inherit focus-visible:outline-2 focus-visible:outline-primary">
                    {s.deliveries.map((d) => (
                      <li key={d.delivery_id} className="flex flex-wrap items-center gap-x-3 px-4 py-2">
                        <span className="tnum w-36 text-fg-2">{fmtDateTime(d.at, tz)}</span>
                        <DeliveryStatusLine status={d.status} recipients={d.recipients} />
                        {d.reason ? <span className="text-fg-2">{d.reason}</span> : d.status === "failed" ? <span className="text-fg-2">no reason recorded</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <ShareDialog
        open={share}
        onOpenChange={setShare}
        projectId={pid}
        projectName={project.name}
        defaults={{ hideCompetitors }}
        themes={themes.data ?? []}
        onMinted={(m) => {
          qc.invalidateQueries({ queryKey: qk.shareTokens(ws) });
          setShare(false);
          setMinted(m);
        }}
      />
      <Modal open={!!minted} onOpenChange={(o) => !o && setMinted(null)} title="Share link created" description={minted?.label}>
        {minted && (
          <div className="space-y-3 text-ui">
            <p className="rounded-md bg-warn-bg px-3 py-2 text-warn">Copy it now — the full link is shown only once.</p>
            <div className="flex gap-2">
              <input readOnly value={minted.url} className={`${input} font-mono text-xs/inherit`} onFocus={(e) => e.target.select()} aria-label="Share link" />
              <Button size="sm" onClick={() => navigator.clipboard?.writeText(minted.url).then(() => push({ title: "Link copied" }))}>
                <Icon name="copy" size={13} /> Copy
              </Button>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setMinted(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
      <ScheduleDialog open={schedule} onOpenChange={setSchedule} projectId={pid} projectName={project.name} sections={sections} pdfOk={pdfOk} timeframe={tf} onCreated={() => qc.invalidateQueries({ queryKey: qk.schedules(ws) })} />
    </div>
  );
}

/** Exported for its test. `themes` are the workspace's: a link may pin one (the portal then renders in it) or follow whichever theme is the default. */
export function ShareDialog({ open, onOpenChange, projectId, projectName, defaults, themes, onMinted }: { open: boolean; onOpenChange: (o: boolean) => void; projectId: string; projectName: string; defaults: { hideCompetitors: boolean }; themes: AgencyThemeAdmin[]; onMinted: (m: { url: string; label: string }) => void }) {
  const push = useToasts((s) => s.push);
  const [label, setLabel] = useState(`${projectName} — client view`);
  const [tabs, setTabs] = useState<PortalTab[]>(["overview", "growth_map", "tasks"]);
  const [hideCompetitors, setHideCompetitors] = useState(defaults.hideCompetitors);
  const [password, setPassword] = useState("");
  const [noPassword, setNoPassword] = useState(false);
  const [domains, setDomains] = useState("");
  const [maxViews, setMaxViews] = useState("");
  const [expires, setExpires] = useState("");
  const [lock, setLock] = useState<"" | "30d" | "90d">("90d");
  const [themeId, setThemeId] = useState("");
  const defaultTheme = themes.find((t) => t.is_default);
  const mint = useMutation({
    mutationFn: async () =>
      unwrap(
        await mintShareToken({
          label: label.trim(),
          scope_project_ids: [projectId],
          scope_tabs: tabs,
          hide_competitors: hideCompetitors,
          hide_costs: true,
          timeframe_lock: lock || null,
          password: noPassword ? null : password,
          acknowledge_no_password: noPassword,
          allowed_email_domains: domains.split(",").map((d) => d.trim()).filter(Boolean),
          max_views: maxViews ? Number(maxViews) : null,
          expires_at: expires ? new Date(`${expires}T23:59:59Z`).toISOString() : null,
          theme_id: themeId || null,
        }),
      ),
    onSuccess: (r) => {
      setPassword("");
      onMinted({ url: r.url, label: r.token.label });
    },
    onError: (e: Error) => push({ title: "Couldn't create the link", body: e.message, tone: "critical" }),
  });
  const ok = label.trim() && tabs.length && (noPassword || password.length >= 8);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="New share link" description="Read-only. The client sees only what you choose here.">
      <form
        className="space-y-3 text-ui"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) mint.mutate();
        }}
      >
        <label className="block">
          <span className="mb-1 block text-fg-2">Label</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={120} className={input} />
        </label>
        <fieldset>
          <legend className="mb-1 text-fg-2">Sections</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {TABS.map((t) => (
              <label key={t.key} className="flex items-center gap-1.5">
                <input type="checkbox" checked={tabs.includes(t.key)} onChange={() => setTabs((x) => (x.includes(t.key) ? x.filter((y) => y !== t.key) : [...x, t.key]))} className="size-4 accent-[var(--n-primary)]" />
                {t.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={hideCompetitors} onChange={(e) => setHideCompetitors(e.target.checked)} className="size-4 accent-[var(--n-primary)]" />
          Hide competitor names
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-fg-2">Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={noPassword} minLength={8} autoComplete="new-password" placeholder="8+ characters" className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-fg-2">Timeframe shown</span>
            <Select value={lock} onChange={(e) => setLock(e.target.value as typeof lock)} className="w-full">
              <option value="90d">Locked to 90 days</option>
              <option value="30d">Locked to 30 days</option>
              <option value="">Viewer can change it</option>
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-fg-2">Theme</span>
            <Select value={themeId} onChange={(e) => setThemeId(e.target.value)} aria-label="Theme" className="w-full">
              <option value="">{defaultTheme ? `Workspace default (${defaultTheme.name})` : "Workspace default"}</option>
              {themes.map((t) => (
                <option key={t.theme_id} value={t.theme_id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-fg-2">Allowed email domains</span>
            <input value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="client.com (optional)" className={input} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-fg-2">Max views</span>
              <input type="number" min={1} value={maxViews} onChange={(e) => setMaxViews(e.target.value)} placeholder="—" className={input} />
            </label>
            <label className="block">
              <span className="mb-1 block text-fg-2">Expires</span>
              <input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className={input} />
            </label>
          </div>
        </div>
        <label className="flex items-start gap-2 rounded-md bg-surface-2 px-3 py-2">
          <input type="checkbox" checked={noPassword} onChange={(e) => setNoPassword(e.target.checked)} className="mt-0.5 size-4 accent-[var(--n-primary)]" />
          <span className="text-fg-2">No password — I understand anyone with the link can view it. This is recorded in the audit log.</span>
        </label>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!ok || mint.isPending}>
            Create link
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ScheduleDialog({ open, onOpenChange, projectId, projectName, sections, pdfOk, timeframe, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; projectId: string; projectName: string; sections: ReportSection[]; pdfOk: boolean; timeframe: ScheduledReport["timeframe"]; onCreated: () => void }) {
  const push = useToasts((s) => s.push);
  const [label, setLabel] = useState(`${projectName} — monthly report`);
  const [cadence, setCadence] = useState<ScheduledReport["cadence"]>("monthly");
  const [day, setDay] = useState("1");
  const [hour, setHour] = useState("8");
  const [format, setFormat] = useState<ScheduledReport["format"]>(pdfOk ? "pdf" : "csv");
  const [recipients, setRecipients] = useState("");
  const create = useMutation({
    mutationFn: async () => unwrap(await createSchedule({ label: label.trim(), project_ids: [projectId], sections, cadence, day: Number(day), hour: Number(hour), format, recipients: recipients.split(/[,\s]+/).filter(Boolean), timeframe })),
    onSuccess: () => {
      onCreated();
      onOpenChange(false);
      push({ title: "Report scheduled" });
    },
    onError: (e: Error) => push({ title: "Couldn't schedule the report", body: e.message, tone: "critical" }),
  });
  const weekly = cadence === "weekly" || cadence === "biweekly";
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Schedule this report" description={`Sections: ${sections.map((s) => SECTION_LABEL[s]).join(", ") || "none — pick some first"}`}>
      <form
        className="space-y-3 text-ui"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <label className="block">
          <span className="mb-1 block text-fg-2">Label</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={120} className={input} />
        </label>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-fg-2">Cadence</span>
            <Select value={cadence} onChange={(e) => setCadence(e.target.value as ScheduledReport["cadence"])} className="w-full">
              {Object.entries(CADENCE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-fg-2">{weekly ? "Weekday" : "Day of period"}</span>
            <Select value={day} onChange={(e) => setDay(e.target.value)} className="w-full">
              {(weekly ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : Array.from({ length: 28 }, (_, i) => String(i + 1))).map((d, i) => (
                <option key={d} value={weekly ? String(i) : d}>
                  {d}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-fg-2">Hour</span>
            <Select value={hour} onChange={(e) => setHour(e.target.value)} className="w-full">
              {Array.from({ length: 24 }, (_, i) => (
                <option key={i} value={String(i)}>
                  {String(i).padStart(2, "0")}:00
                </option>
              ))}
            </Select>
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-fg-2">Format</span>
          <Select value={format} onChange={(e) => setFormat(e.target.value as ScheduledReport["format"])} className="w-full">
            <option value="pdf" disabled={!pdfOk}>
              PDF{pdfOk ? "" : " — not in your plan"}
            </option>
            <option value="csv">CSV</option>
            <option value="both" disabled={!pdfOk}>
              PDF and CSV
            </option>
          </Select>
        </label>
        <label className="block">
          <span className="mb-1 block text-fg-2">Recipients</span>
          <input value={recipients} onChange={(e) => setRecipients(e.target.value)} required placeholder="name@client.com, …" className={input} />
        </label>
        <p className="text-xs/inherit text-muted">Hour is in your workspace timezone. A failed or capped run is listed with its reason — never skipped silently.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!sections.length || !recipients.trim() || create.isPending}>
            Schedule
          </Button>
        </div>
      </form>
    </Modal>
  );
}
