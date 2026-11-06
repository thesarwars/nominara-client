"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import type { PortalTab } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getPortalGrowthMap, getPortalMatrix, getPortalOverview, getPortalSources, getPortalTasks } from "@/lib/api/portal";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtPct, fmtScore } from "@/lib/format";
import { DataSourceTag } from "@/components/metrics";
import { Sparkline } from "@/components/metrics/Sparkline";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { PortalFrame, PortalKpis } from "./PortalFrame";

const TAB_LABEL: Record<PortalTab, string> = { overview: "Overview", growth_map: "Growth", matrix: "By engine", sources: "Sources", tasks: "Work done" };

/**
 * The client portal (page-inventory §16). Nothing renders before the password gate: the page HTML
 * carries no data, and every read after it is scoped by the token's own row (FR-POR-01/04).
 */
export function Portal({ secret }: { secret: string }) {
  const [state, setState] = useState<"gate" | "code" | "open" | "gone">("gate");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [needEmail, setNeedEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const gone = useCallback(() => setState("gone"), []);
  // One path for both steps. The request step (POST /portal/session) answers 200 with the cookie, or 202 `{code_sent}` for a link with allowed
  // email domains; the code step (the same path with `code`, which the route forwards to POST /portal/session/verify) answers 200 with the cookie. The refusals are the API's (api-specification §2).
  const send = async (url: string, payload: Record<string, string>, onOk: (status: number) => void) => {
    setBusy(true);
    setError(null);
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    setBusy(false);
    if (res.ok) return onOk(res.status);
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: { issues?: { path?: (string | number)[] }[]; retry_after_ms?: number } } } | null;
    const e = body?.error;
    // A revoked or expired link is 401 token_revoked and gets the neutral page; a wrong password, an unknown link and a refused domain are one message.
    if (e?.code === "token_revoked") return setState("gone");
    if (e?.code === "validation_failed" && e.details?.issues?.some((i) => i.path?.[0] === "email")) {
      setNeedEmail(true);
      return setError("Enter the work email this link was shared with.");
    }
    if (e?.code === "rate_limited") {
      const wait = waitText(e.details?.retry_after_ms ?? 0);
      return setError("code" in payload ? `Too many attempts. Try again in ${wait}.` : /codes/i.test(e.message ?? "") ? `Too many codes have been requested for this link. Try again in ${wait}.` : `Too many attempts. Try again in ${wait}.`);
    }
    if (res.status >= 500) return setError("The report is temporarily unavailable. Try again in a moment.");
    setError(e?.message ?? "Something went wrong. Try again.");
  };
  const submit = () =>
    send("/api/auth/portal-session", { secret, password, ...(email ? { email } : {}) }, (status) => {
      if (status === 202) {
        setCode("");
        return setState("code");
      }
      setState("open");
    });
  const verify = () => send("/api/auth/portal-session", { secret, ...(password ? { password } : {}), email, code: code.trim() }, () => setState("open"));

  if (state === "gone")
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <p className="text-title text-fg-2">This link has expired.</p>
      </div>
    );
  if (state === "code")
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <form
          className="w-full max-w-sm space-y-3 rounded-lg border border-line bg-surface p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <h1 className="text-heading font-semibold text-fg">Check your email</h1>
          <p className="text-ui text-muted">
            If <span className="font-medium text-fg-2">{email}</span> is allowed to view this report, we have sent it a 6-digit code. It is valid for 10 minutes.
          </p>
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Code</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className="h-9 w-full rounded-md border border-line px-3 tnum tracking-widest focus:border-primary focus:outline-none" />
          </label>
          {error && (
            <p role="alert" className="text-ui text-critical">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy || code.trim().length < 6}>
            Verify code
          </Button>
          <button
            type="button"
            className="text-ui text-muted underline"
            onClick={() => {
              setError(null);
              setState("gate");
            }}
          >
            Use a different address
          </button>
        </form>
      </div>
    );
  if (state === "gate")
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <form
          className="w-full max-w-sm space-y-3 rounded-lg border border-line bg-surface p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h1 className="text-heading font-semibold text-fg">A report has been shared with you</h1>
          <p className="text-ui text-muted">Enter the password you were given.</p>
          {needEmail && (
            <label className="block text-ui">
              <span className="mb-1 block text-fg-2">Work email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" className="h-9 w-full rounded-md border border-line px-3 focus:border-primary focus:outline-none" />
            </label>
          )}
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="h-9 w-full rounded-md border border-line px-3 focus:border-primary focus:outline-none" />
          </label>
          {error && (
            <p role="alert" className="text-ui text-critical">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            View report
          </Button>
        </form>
      </div>
    );
  return <PortalView onGone={gone} onGate={() => setState("gate")} />;
}

/** "15 minutes", "5 hours": the wait a rate-limit answer carries, in plain words (a daily cap runs to hours). */
function waitText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

function PortalView({ onGone, onGate }: { onGone: () => void; onGate: () => void }) {
  const [tf, setTf] = useState<string | undefined>(undefined);
  const ov = useQuery({ queryKey: ["portal", "overview", tf], queryFn: async () => unwrap(await getPortalOverview(tf)), retry: false });
  const [projectId, setProjectId] = useState<string | null>(null);
  const [tab, setTab] = useState<PortalTab>("overview");
  // Revoked while open: the neutral page. An expired portal session: back to the gate. Anything else
  // (an outage) is an error with Retry — it is not evidence the link is dead.
  const code = ov.error instanceof ApiError ? ov.error.problem.code : null;
  useEffect(() => {
    if (code === "token_revoked") onGone();
    else if (code === "unauthenticated") onGate();
  }, [code, onGone, onGate]);
  if (ov.isError) return code === "token_revoked" || code === "unauthenticated" ? null : <ErrorState message="The report couldn't be loaded. It may be a short outage." onRetry={() => void ov.refetch()} />;
  if (!ov.data) return <Skeleton className="m-6 h-96" />;
  const o = ov.data;
  const p = o.projects.find((x) => x.id === projectId) ?? o.projects[0];
  if (!p) return null;
  const tabs = o.tabs;
  const active = tabs.includes(tab) ? tab : tabs[0]!;
  const tz = "UTC";
  return (
    <PortalFrame theme={o.theme} agency={o.agency} title={`${p.name} — AI visibility`} subtitle={`Prepared by ${o.agency} · last ${o.timeframe}`} footer={p.footer} tz={tz}>
      <div className="flex flex-wrap items-center gap-2">
        {o.projects.length > 1 &&
          o.projects.map((x) => (
            <button key={x.id} type="button" onClick={() => setProjectId(x.id)} className={cx("h-8 rounded-md px-3 text-ui", x.id === p.id ? "font-semibold" : "opacity-70")} style={x.id === p.id ? { background: "color-mix(in oklab, var(--pt-primary) 14%, transparent)" } : undefined}>
              {x.name}
            </button>
          ))}
        {!o.timeframe_locked && (
          <Select value={tf ?? o.timeframe} onChange={(e) => setTf(e.target.value)} aria-label="Timeframe" className="ml-auto">
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
          </Select>
        )}
      </div>
      <KpiRow projectId={p.id} timeframe={tf ?? o.timeframe} shared={tabs.includes("matrix")} visibility={p.visibility} delta={p.confidence === "low" ? null : p.delta} sentiment={p.sentiment} citations={p.citations} label={o.timeframe} />
      <nav className="flex gap-1 border-b" style={{ borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" }}>
        {tabs.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-current={t === active ? "page" : undefined} className="h-9 px-3 text-ui" style={t === active ? { borderBottom: "2px solid var(--pt-primary)", fontWeight: 600 } : { opacity: 0.7 }}>
            {TAB_LABEL[t]}
          </button>
        ))}
      </nav>
      <TabBody tab={active} projectId={p.id} timeframe={tf ?? o.timeframe} hideCompetitors={o.hide_competitors} />
    </PortalFrame>
  );
}

/**
 * The KPI row. The blend renders only beside the engines it blends (the portal matrix read, shared with the By-engine tab). When the
 * agency has not shared that tab there is no per-engine set to show, so the Visibility figure is a dash rather than a bare blend.
 */
function KpiRow({ projectId, timeframe, shared, visibility, delta, sentiment, citations, label }: { projectId: string; timeframe: string; shared: boolean; visibility: number | null; delta: number | null; sentiment: number | null; citations: number | null; label: string }) {
  const matrix = useQuery({ queryKey: ["portal", "matrix", projectId, timeframe], queryFn: async () => unwrap(await getPortalMatrix(projectId, timeframe)), enabled: shared });
  const [first, ...rest] = (matrix.data?.engines ?? []).map((e) => ({ key: e.engine_key, name: engineLabel(e.engine_key), score: e.visibility_score }));
  // Not shared, still loading, failed and empty are four different reasons the blend has no engines beside it; none of them is "not measured".
  const withheld = !shared ? "not_shared" : matrix.isError ? "error" : matrix.isPending ? "loading" : "none";
  return <PortalKpis visibility={{ score: visibility, engines: first ? [first, ...rest] : null }} withheld={withheld} delta={delta} sentiment={sentiment} citations={citations} timeframe={label} />;
}

function TabBody({ tab, projectId, timeframe, hideCompetitors }: { tab: PortalTab; projectId: string; timeframe: string; hideCompetitors: boolean }) {
  const gm = useQuery({ queryKey: ["portal", "gm", projectId, timeframe], queryFn: async () => unwrap(await getPortalGrowthMap(projectId, timeframe)), enabled: tab === "growth_map" || tab === "overview" });
  const tasks = useQuery({ queryKey: ["portal", "tasks", projectId], queryFn: async () => unwrap(await getPortalTasks(projectId)), enabled: tab === "tasks" });
  const sources = useQuery({ queryKey: ["portal", "sources", projectId, timeframe], queryFn: async () => unwrap(await getPortalSources(projectId, timeframe)), enabled: tab === "sources" });
  const matrix = useQuery({ queryKey: ["portal", "matrix", projectId, timeframe], queryFn: async () => unwrap(await getPortalMatrix(projectId, timeframe)), enabled: tab === "matrix" });
  const sub = "rounded-lg border p-4 text-ui";
  const border = { borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" };
  if (tab === "overview" || tab === "growth_map") {
    if (!gm.data) return <Skeleton className="h-40 w-full" />;
    const brand = gm.data.series.find((s) => s.entity_type === "brand");
    return (
      <div className={sub} style={border}>
        <p className="mb-2 font-semibold">Visibility over time</p>
        {brand && <Sparkline values={brand.points.map((x) => x.visibility_score)} label="Visibility Score" />}
        {tab === "growth_map" && (
          <ul className="mt-3 space-y-1">
            {gm.data.series
              .filter((s) => s.entity_type === "competitor")
              .map((s) => (
                <li key={s.series_id} className="flex justify-between opacity-80">
                  <span>{s.label}</span>
                  <span className="tnum">{fmtScore(s.points.at(-1)?.visibility_score ?? null)}</span>
                </li>
              ))}
          </ul>
        )}
        <ul className="mt-3 space-y-1">
          {gm.data.milestones.map((m) => (
            <li key={m.milestone_id} className="flex gap-2">
              <span className="tnum w-20 shrink-0 opacity-60">{fmtDate(m.occurred_at)}</span>
              <span>{m.title}</span>
            </li>
          ))}
        </ul>
        {hideCompetitors && <p className="mt-2 text-2xs opacity-60">Competitor names are hidden in this view.</p>}
      </div>
    );
  }
  if (tab === "tasks")
    return tasks.data ? (
      <div className="grid gap-4 md:grid-cols-2">
        <div className={sub} style={border}>
          <p className="mb-2 font-semibold">Completed this period ({tasks.data.completed.length})</p>
          <ul className="space-y-1">
            {tasks.data.completed.map((t) => (
              <li key={t.title}>
                {t.title}
                {t.measured && <span className="block text-xs/inherit opacity-70">{t.measured.delta > 0 ? "+" : ""}{t.measured.delta} visibility over {t.measured.window_days} days · {t.measured.caveat}</span>}
              </li>
            ))}
          </ul>
        </div>
        <div className={sub} style={border}>
          <p className="mb-2 font-semibold">Open priorities ({tasks.data.open.length})</p>
          <ul className="space-y-1">
            {tasks.data.open.map((t) => (
              <li key={t.title}>{t.title}</li>
            ))}
          </ul>
        </div>
      </div>
    ) : (
      <Skeleton className="h-40 w-full" />
    );
  if (tab === "sources")
    return sources.data ? (
      <div className={sub} style={border}>
        <ul className="space-y-1">
          {sources.data.domains.slice(0, 10).map((d) => (
            <li key={d.domain} className="tnum flex justify-between">
              <span>{d.domain}</span>
              <span className="opacity-70">
                {fmtPct(d.influence, 1)} · {d.brand_present === null ? "n/a" : d.brand_present ? "present" : "absent"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <Skeleton className="h-40 w-full" />
    );
  return matrix.data ? (
    <div className={sub} style={border}>
      <table className="w-full">
        <tbody className="tnum">
          {matrix.data.engines.map((e) => (
            <tr key={e.engine_key}>
              <td className="py-1">
                {engineLabel(e.engine_key)} <DataSourceTag source={e.data_source} />
              </td>
              <td className="py-1 text-right font-semibold">{fmtScore(e.visibility_score)}</td>
              <td className="py-1 text-right opacity-70">presence {fmtPct(e.presence_rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Skeleton className="h-40 w-full" />
  );
}
