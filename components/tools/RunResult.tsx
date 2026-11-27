"use client";

import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { compareRuns } from "@/lib/api/tools";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import type { ScanAggregate, ScanEngineResult, ToolResult, ToolRunDetail } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtPct } from "@/lib/format";
import { AUX_RAW_VS_RENDERED_COPY as RVR, METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel } from "@/lib/credits/schedule";
import { SentimentLabel } from "@/components/metrics";
import { toolPatchView } from "@/lib/api/patch-view";
import { PatchBlock } from "@/components/patch/PatchBlock";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { CompareResultView } from "./CompareRuns";
import { ConvertModal } from "./ConvertModal";
import { SchemaUrlResultView } from "./SchemaUrlResult";
import { Excerpt, NotTracked, Notes } from "./shared";

/** Tools that ask an engine; a run of any other tool never says "no engine answered". */
const ENGINE_BACKED = new Set(["visibility_scan", "prompt_research", "competitor_finder"]);
/**
 * Was this run actually debited? The run carries no refunded or price field, so: the scan always is, and an AUX audit only when it is the
 * full audit (a site-files run charges nothing). Never decided from TOOL_SCHEDULE, which prices the tool's paid part, not this run.
 */
const isPaid = (run: ToolRunDetail) => run.tool_key === "visibility_scan" || run.tool_key === "prompt_research" || run.tool_key === "competitor_finder" || (run.tool_key === "aux_audit" && (run.result as { mode?: string } | null)?.mode === "full");

const approx = (v: number | null) => (v === null ? "—" : `≈ ${fmtPct(v, 1)}`);

/** The answer's true capture age, from the API's own `age_ms` when it carries one, otherwise from `captured_at` — never "now". */
function age(r: ScanEngineResult, at: string): string {
  if (!r.captured_at && r.age_ms === undefined) return "";
  const ms = r.age_ms ?? Date.parse(at) - Date.parse(r.captured_at!);
  const h = Math.round(ms / 3_600_000);
  return h <= 0 ? "under an hour old" : `${h}h old`;
}

/** What a scan cost, as the API settled it. `null` is "not final yet", never 0 (FR-SCAN-01f). */
export function ScanMoney({ credits, settled = true }: { credits: { charged: number | null; refunded: number | null }; settled?: boolean }) {
  if (!settled || credits.charged === null) return <p className="text-xs/inherit text-fg-2">The final charge is not settled yet. Reopen this run from History to see it.</p>;
  if (credits.charged === 0 && (credits.refunded ?? 0) > 0) return <p className="text-ui font-medium text-ok">Refunded in full — {priceLabel(credits.refunded!)}. Nothing was captured, so nothing was charged.</p>;
  if ((credits.refunded ?? 0) > 0) return <p className="text-xs/inherit text-fg-2">Charged {priceLabel(credits.charged)}; {priceLabel(credits.refunded!)} refunded.</p>;
  return <p className="text-xs/inherit text-fg-2">Charged {priceLabel(credits.charged)}.</p>;
}

/** One engine's answer, as it streams in or as stored (FR-SCAN-01b/c). */
export function EngineRow({ r, at }: { r: ScanEngineResult; at: string }) {
  const [open, setOpen] = useState(false);
  if (r.status === "failed")
    return (
      <li className="flex items-center gap-3 px-3 py-2 text-ui">
        <span className="w-28 font-medium text-fg">{engineLabel(r.engine)}</span>
        <span className="inline-flex items-center gap-1 text-critical">
          <Icon name="alert" size={12} /> no answer — {r.error?.includes(" ") ? r.error : r.error?.replace(/_/g, " ")}
        </span>
      </li>
    );
  return (
    <li className="px-3 py-2 text-ui">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left">
        <Icon name={open ? "chevronDown" : "chevronRight"} size={12} className="text-muted" />
        <span className="w-28 font-medium text-fg">{engineLabel(r.engine)}</span>
        <span className="text-xs/inherit text-muted">
          {r.cache_layer === "live" ? "live" : `cached ${age(r, at)}`} · {r.latency_ms !== null && r.latency_ms < 1000 ? `${r.latency_ms}ms` : `${((r.latency_ms ?? 0) / 1000).toFixed(1)}s`}
        </span>
        <span className="tnum text-fg-2">{r.brand_present ? `rank #${r.rank_position}` : "not named"}</span>
        <span className="tnum text-fg-2">SoV {approx(r.sov)}</span>
        {r.sentiment && <SentimentLabel label={r.sentiment.label} />}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 pl-6.4">
          {r.excerpt && (
            <p className="text-fg">
              “<Excerpt text={r.excerpt} />”
            </p>
          )}
          <p className="text-xs/inherit text-fg-2">
            Citations:{" "}
            {r.citations.map((c, i) => (
              <Fragment key={c.slot}>
                {i > 0 && " · "}
                {c.slot} {c.domain ?? "source unknown"}
                {c.is_owned === true && <span className="text-ok"> (owned)</span>}
              </Fragment>
            ))}
          </p>
        </div>
      )}
    </li>
  );
}

export function Aggregate({ a }: { a: ScanAggregate }) {
  return (
    <div className="grid gap-3 rounded-md border border-line p-3 text-ui sm:grid-cols-3 lg:grid-cols-6">
      <div>
        <p className="text-2xs text-muted">Share of voice</p>
        <p className="tnum font-semibold text-fg">{approx(a.sov_estimate)}</p>
      </div>
      <div>
        <p className="text-2xs text-muted">Present</p>
        <p className="font-semibold text-fg">{a.brand_present === null ? "—" : a.brand_present ? "yes" : "no"}</p>
      </div>
      <div>
        <p className="text-2xs text-muted">Best rank</p>
        <p className="tnum font-semibold text-fg">{a.best_rank ? `#${a.best_rank}` : "—"}</p>
      </div>
      <div>
        <p className="text-2xs text-muted">Sentiment</p>
        <SentimentLabel label={a.sentiment_label} />
      </div>
      <div>
        <p className="text-2xs text-muted">Citations</p>
        <p className="tnum font-semibold text-fg">
          {a.citation_count ?? "—"} <span className="font-normal text-muted">({a.owned_citation_count ?? "—"} owned)</span>
        </p>
      </div>
      <div>
        <p className="text-2xs text-muted">Top domains</p>
        <p className="text-fg-2">{a.top_domains.join(" · ") || "—"}</p>
      </div>
    </div>
  );
}

function ConvertBox({ run, text }: { run: ToolRunDetail; text: string }) {
  const [open, setOpen] = useState(false);
  const r = run.result as Extract<ToolResult, { prefill: unknown }>;
  if (run.converted_project_id) return <p className="text-ui text-ok">Converted into a tracking project.</p>;
  if (run.status === "failed") return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary-soft bg-primary-soft/40 px-4 py-3 text-ui">
      <p className="min-w-0 flex-1 text-fg">{text}</p>
      <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
        Convert into a tracking project <Icon name="arrowRight" size={12} />
      </Button>
      <ConvertModal open={open} onOpenChange={setOpen} runId={run.tool_run_id} toolKey={run.tool_key} prefill={r.prefill} />
    </div>
  );
}

type ResearchRunResult = Extract<ToolResult, { tool_key: "prompt_research"; mode: "run" }>;

/**
 * A Prompt Research run (FR-TL-01e/f/i). Brand-agnostic by construction: the stored result names no brand, so every entity is rendered
 * on the same footing and no row can be highlighted. Absence is stated, partial results are explained, and a partial run says it was charged in full.
 */
function ResearchRun({ run, r }: { run: ToolRunDetail; r: ResearchRunResult }) {
  const failedAnswers = r.answers.failed;
  return (
    <>
      <p className="text-ui text-fg-2">
        {r.prompts.length} prompt{r.prompts.length === 1 ? "" : "s"} on {r.engines.map((e) => engineLabel(e.engine)).join(", ")} · {r.answers.answered} of {r.answers.asked} answers came back
      </p>
      {(failedAnswers > 0 || r.engine_failures.length > 0) && (
        <div role="alert" className="space-y-1.5 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
          <p className="flex items-center gap-1.5 font-medium">
            <Icon name="alert" size={13} />
            {failedAnswers} of {r.answers.asked} answers did not come back.
            {run.status === "partial" && ` Charged ${priceLabel(run.credits_charged)} in full — a partial run is not refunded.`}
          </p>
          <ul className="space-y-0.5 text-xs/inherit">
            {r.engine_failures.map((f) => (
              <li key={`${f.engine}-${f.prompt_index ?? "all"}`}>
                {engineLabel(f.engine)} — {f.prompt_index === null ? "every prompt" : `prompt ${f.prompt_index + 1} “${r.prompts[f.prompt_index] ?? ""}”`}: {f.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul aria-label="Engines" className="divide-y divide-line rounded-md border border-line">
        {r.engines.map((e) => (
          <li key={e.engine} className="flex flex-wrap items-center gap-3 px-3 py-2 text-ui">
            <Icon name={e.failed > 0 ? "alert" : "check"} size={12} className={e.failed > 0 ? "text-warn" : "text-ok"} />
            <span className="w-28 font-medium text-fg">{engineLabel(e.engine)}</span>
            <span className="tnum text-fg-2">
              {e.answered} answered, {e.failed} failed
            </span>
          </li>
        ))}
      </ul>
      {r.entities.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-ui">
            <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" className="px-3 py-2.5 font-medium">#</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Entity</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Share of answer</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Answers named</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {r.entities.map((e, i) => (
                <tr key={e.name}>
                  <td className="px-3 py-2.5 font-mono text-muted">{i + 1}</td>
                  <td className="px-3 py-2.5 font-medium text-fg">{e.name}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{approx(e.share_of_answer)}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{e.answers_named}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-ui text-fg-2">No entity was named in at least {r.also_mentioned_threshold} answers.</p>
      )}
      {r.also_mentioned.length > 0 && (
        <details className="text-xs/inherit text-fg-2">
          <summary className="cursor-pointer">
            Named in fewer than {r.also_mentioned_threshold} answers ({r.also_mentioned.length})
          </summary>
          <p className="mt-1">{r.also_mentioned.map((e) => `${e.name} (${e.answers_named})`).join(" · ")}</p>
        </details>
      )}
      <p className="text-xs/inherit text-fg-2">A name that is not listed here was not named in any of these answers.</p>
      <section aria-label="Feeding domains" className="space-y-1">
        <h3 className="text-ui font-semibold text-fg">Domains feeding these answers</h3>
        {r.domains.length > 0 ? (
          <ul className="divide-y divide-line rounded-md border border-line">
            {r.domains.map((d) => (
              <li key={d.domain} className="flex flex-wrap items-center gap-3 px-3 py-1.5 text-ui">
                <span className="font-medium text-fg">{d.domain}</span>
                <span className="tnum text-xs/inherit text-fg-2">
                  {d.citations} citation{d.citations === 1 ? "" : "s"} · cited in {d.answers_cited} answer{d.answers_cited === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ui text-fg-2">No domain was cited in these answers.</p>
        )}
      </section>
      <Notes notes={run.notes} />
    </>
  );
}

type FinderResult = Extract<ToolResult, { tool_key: "competitor_finder" }>;

/**
 * A Competitor Finder run (FR-TL-02a…g). Every row is a detection from one answer: the excerpt that named it is always shown, and a row with
 * no cited website is labelled rather than dropped (decision 67b). The scope statement is the API's own; nothing here offers to add a name to
 * the competitor list - adding is a separate action, and converting carries the server's prefill.
 */
function FinderRun({ run, r, tz }: { run: ToolRunDetail; r: FinderResult; tz: string }) {
  const failedAnswers = r.answers?.failed ?? 0;
  const failedEngines = run.engines_failed ?? [];
  const partial = run.status === "partial" || failedAnswers > 0;
  return (
    <>
      <p className="text-ui text-fg-2">
        {engineLabel(r.scope.engine)} answered “{r.scope.query}” at {fmtDateTime(r.scope.captured_at, tz)}
      </p>
      <p className="text-ui font-medium text-fg">{r.scope.statement}</p>
      {partial && (
        <div role="alert" className="space-y-1 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
          <p className="flex items-center gap-1.5 font-medium">
            <Icon name="alert" size={13} />
            Partial run.
            {run.status === "partial" && ` Charged ${priceLabel(run.credits_charged)} in full — a partial run is not refunded.`}
          </p>
          <p className="text-xs/inherit">
            {failedAnswers > 0
              ? `${failedAnswers} of ${r.answers!.asked} answers did not come back.`
              : failedEngines.length > 0
                ? `No answer from ${failedEngines.map((e) => engineLabel(e)).join(", ")}.`
                : "The API did not say which part failed."}
          </p>
        </div>
      )}
      {r.entities.length > 0 ? (
        <ol aria-label="Detected entities" className="space-y-2">
          {r.entities.map((e) => (
            <li key={`${e.span.char_start}-${e.name}`} className="rounded-md border border-line px-3 py-2 text-ui">
              <p className="flex flex-wrap items-center gap-x-2 font-medium text-fg">
                <span data-entity>{e.name}</span>
                {e.source_status === "cited" && e.cited_domain !== null ? (
                  <span className="font-normal text-muted">· evidenced by {e.cited_domain}</span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-normal text-fg-2">
                    <Icon name="info" size={12} /> {METRIC_COPY.no_source_cited}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs/inherit text-fg-2">“{e.excerpt}”</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-ui text-fg-2">This capture named no entity. A name that is not listed here was not named in the answer.</p>
      )}
      <p className="text-xs/inherit text-fg-2">{METRIC_COPY.finder_detections_only}</p>
      <Notes notes={run.notes} />
      <ConvertBox run={run} text="Track this site against these competitors — 0 credits once set up." />
    </>
  );
}

type AuxResult = Extract<ToolResult, { tool_key: "aux_audit" }>;

const ACCESS = { allowed: { icon: "check", tone: "text-ok" }, blocked: { icon: "x", tone: "text-critical" }, unknown: { icon: "info", tone: "text-muted" } } as const;
const FILE_STATE = { present: "present", absent: "absent", unreachable: "could not be reached" } as const;
const SEV = { critical: { tone: "critical", icon: "x" }, high: { tone: "warn", icon: "alert" }, medium: { tone: "neutral", icon: "alert" }, low: { tone: "neutral", icon: "info" }, info: { tone: "neutral", icon: "info" } } as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** What the well-known site files let each AI agent do: framed as access, never as a file dump. */
function SiteFilesAccess({ r, tz }: { r: AuxResult; tz: string }) {
  const sf = r.site_files;
  return (
    <section aria-label="AI agent access" className="space-y-2">
      <p className="text-ui font-medium text-fg">{sf.summary}</p>
      <ul aria-label="AI agents" className="divide-y divide-line rounded-md border border-line">
        {sf.agents.map((a) => (
          <li key={a.agent} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-ui">
            <span className={`inline-flex w-36 items-center gap-1.5 font-medium text-fg`}>
              <Icon name={ACCESS[a.access].icon} size={12} className={ACCESS[a.access].tone} />
              <span>{a.agent}</span>
            </span>
            <span className="w-16 text-xs/inherit text-fg-2">{a.access}</span>
            <span className="min-w-0 flex-1 text-xs/inherit text-fg-2">{a.meaning}</span>
          </li>
        ))}
      </ul>
      <ul aria-label="Site files" className="space-y-0.5 text-xs/inherit text-fg-2">
        {sf.files.map((f) => (
          <li key={f.file}>
            <span className="font-mono text-fg">{f.file}</span> {FILE_STATE[f.state]} — {f.meaning}
          </li>
        ))}
      </ul>
      <p className="text-2xs text-muted">Checked {fmtDateTime(sf.checked_at, tz)}</p>
    </section>
  );
}

/** The raw-versus-rendered figure (STORY-095 AC23): both counts and the signed difference, labelled; the sign is a glyph and a word, never colour alone. */
function RawVsRendered({ pages }: { pages: { requested: number; raw_fetched: number; rendered_fetched: number } }) {
  const diff = pages.rendered_fetched - pages.raw_fetched;
  const n = Math.abs(diff);
  return (
    <div role="group" aria-label={RVR.label} className="grid max-w-md grid-cols-3 gap-2">
      {[
        [RVR.raw, `${pages.raw_fetched} of ${plural(pages.requested, "page")}`],
        [RVR.rendered, `${pages.rendered_fetched} of ${plural(pages.requested, "page")}`],
        [RVR.difference, diff === 0 ? "0 pages" : `${diff > 0 ? "+" : "−"}${plural(n, "page")}`],
      ].map(([k, v]) => (
        <dl key={k} className="rounded-md border border-line px-3 py-2">
          <dt className="text-2xs text-muted">{k}</dt>
          <dd className="tnum text-ui font-medium text-fg">{v}</dd>
        </dl>
      ))}
      <p className="col-span-3 text-xs/inherit text-fg-2">{diff === 0 ? RVR.same : diff > 0 ? RVR.more(n) : RVR.fewer(n)}</p>
    </div>
  );
}

/**
 * An AUX Audit tool run (FR-TL-03). Site-files mode is access in terms of AI agents; the full audit adds the score (labelled partial whenever any rule did
 * not run, with the excluded rules and their weight named), the findings (consequence first, patches included at 0 credits) and what could not be reached.
 */
function AuxRun({ run, r, tz }: { run: ToolRunDetail; r: AuxResult; tz: string }) {
  const a = r.audit;
  const charged = run.credits_charged;
  return (
    <>
      <p className="text-ui text-fg-2">
        {r.host} · {r.mode === "site_files" ? "site files" : "full audit"} · {r.domain_verified ? "domain verified" : "domain not verified"}
      </p>
      <SiteFilesAccess r={r} tz={tz} />
      {a && (
        <>
          {a.scope_note && <p className="rounded-md bg-surface-2 px-3 py-2 text-xs/inherit text-fg-2">{a.scope_note}</p>}
          <p aria-label="AUX score" className="text-ui">
            <span className="tnum text-lg font-semibold text-fg">{a.score.value === null ? "—" : Math.round(a.score.value)}</span> <span className="text-muted">/ 100</span>
            {a.score.partial && (
              <Badge tone="warn" className="ml-2">
                <Icon name="alert" size={11} /> partial score
              </Badge>
            )}
            <span className="ml-2 text-fg-2">{a.score.label}</span>
            {a.score.capped && <span className="ml-2 text-critical">capped while a crawler-access failure is open</span>}
          </p>
          {a.score.value === null && <p className="text-xs/inherit text-fg-2">No page was judged, so there is no score — this is not a zero.</p>}
          {a.excluded_rules.length > 0 && (
            <section aria-label="Rules not run" className="space-y-1 rounded-md bg-warn-bg px-3 py-2 text-xs/inherit text-warn">
              <p className="font-medium">
                {plural(a.excluded_rules.length, "rule")} did not run. They carry {a.score.excluded_weight_points} of the 100 points, so this score is partial.
              </p>
              <ul className="space-y-0.5">
                {a.excluded_rules.map((x) => (
                  <li key={x.rule_code}>
                    <span className="font-mono">{x.rule_code}</span> {x.title} — {x.weight_points} points · {x.reason}
                  </li>
                ))}
              </ul>
              <p>{METRIC_COPY.aux_tool_verify_unlocks}</p>
            </section>
          )}
          <p className="tnum text-xs/inherit text-fg-2">
            Fetched {a.pages.raw_fetched} of {plural(a.pages.requested, "page")} raw and {a.pages.rendered_fetched} rendered · {a.pages.judged} judged
          </p>
          <RawVsRendered pages={a.pages} />
          {a.pages.unreachable.length > 0 && (
            <div role="alert" className="space-y-1 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
              <p className="flex items-center gap-1.5 font-medium">
                <Icon name="alert" size={13} />
                {plural(a.pages.unreachable.length, "page")} could not be reached. Charged {priceLabel(charged)} in full — a partial audit is not refunded.
              </p>
              <ul className="space-y-0.5 text-xs/inherit">
                {a.pages.unreachable.map((u) => (
                  <li key={u.url}>
                    {u.url} — {u.failures.map((f) => `${f.stage}: ${f.reason}${f.http_status ? ` (${f.http_status})` : ""}`).join("; ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs/inherit text-fg-2">
            Charged {priceLabel(a.charge.credits)} — {a.charge.band_label}; site files included, not billed separately. {plural(a.patches_included, "copy-ready patch")} included at no additional charge.
          </p>
          <section aria-label="Findings" className="space-y-2">
            <p className="text-xs/inherit text-fg-2">
              {a.findings.length} of {plural(a.findings_total, "finding")}
            </p>
            {a.findings_omitted > 0 && <p className="text-xs/inherit text-warn">{plural(a.findings_omitted, "more finding")} {a.findings_omitted === 1 ? "is" : "are"} not shown here: the stored result is size-limited.</p>}
            <ul className="space-y-2">
              {a.findings.map((f, i) => (
                <li key={`${f.rule_code}-${f.url}-${i}`} data-finding="" className="space-y-1.5 rounded-md border border-line px-3 py-2 text-ui">
                  <div className="flex flex-wrap items-start gap-2">
                    <Badge tone={SEV[f.severity].tone}>
                      <Icon name={SEV[f.severity].icon} size={11} />
                      {f.severity.toUpperCase()}
                    </Badge>
                    <p data-consequence="" className="min-w-0 flex-1 font-medium text-fg">
                      {f.consequence ?? f.title}
                    </p>
                  </div>
                  <p className="text-xs/inherit text-fg-2">
                    {f.title} · <span className="font-mono text-2xs">{f.rule_code}</span>
                    {f.url && ` · ${f.url}`}
                    {f.affected_pages > 1 && ` · ${plural(f.affected_pages, "page")}`}
                  </p>
                  <p className="tnum text-xs/inherit text-fg-2">
                    Measured {f.measured_value ?? "—"} · threshold {f.threshold_value ?? "—"}
                    {typeof f.evidence.snippet === "string" && f.evidence.snippet && <code className="ml-2 font-mono text-2xs">{f.evidence.snippet}</code>}
                  </p>
                  {f.patch && (
                    <div className="space-y-1">
                      <p className="flex items-center gap-1.5 text-xs/inherit font-medium text-ok">
                        <Icon name="check" size={12} /> Patch included — 0 credits
                      </p>
                      <PatchBlock patch={toolPatchView(f.patch, `${f.rule_code}-${i}`)} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {!a && <p className="text-xs/inherit text-fg-2">Free — 0 credits charged. Site-files checks are cached per host.</p>}
      {run.status === "partial" && a?.pages.unreachable.length === 0 && <p role="alert" className="text-xs/inherit text-warn">Partial run. Charged {priceLabel(charged)} in full — a partial audit is not refunded.</p>}
      <Notes notes={run.notes} />
      <ConvertBox run={run} text={`Track ${r.host} with scheduled AUX audits — free, plus post-fix audits.`} />
    </>
  );
}

/** What a stored Compare Runs row holds: only the pair. The comparison itself is read back, free, from the two stored snapshots. */
interface StoredPair {
  base_run_id: string;
  compare_run_id: string;
}

function StoredComparison({ pair, tz }: { pair: StoredPair; tz: string }) {
  const { ws } = useShell();
  const again = useQuery({ queryKey: qk.compareRun(ws ?? "", pair.base_run_id, pair.compare_run_id), queryFn: async () => unwrap(await compareRuns(pair.base_run_id, pair.compare_run_id)), enabled: !!ws, staleTime: Infinity, retry: false });
  if (again.isLoading) return <Skeleton className="h-40 w-full" />;
  if (again.isError) return <ErrorState message={again.error.message} onRetry={() => again.refetch()} />;
  return again.data ? <CompareResultView result={again.data} tz={tz} /> : null;
}

/** A stored run, rendered entirely from its snapshot (FR-SCAN-01e) — the same view as the live result. */
export function RunResult({ run, tz }: { run: ToolRunDetail; tz: string }) {
  const r = run.result;
  if (run.settling)
    return (
      <section aria-label="Result" className="space-y-2 rounded-xl border border-line bg-surface p-5 text-ui">
        <p className="font-semibold text-fg">This run is still settling</p>
        <p className="text-fg-2">The result has not been stored yet and the final charge is not settled. Reopen this run from History in a moment; reopening is free.</p>
        <NotTracked />
      </section>
    );
  if (run.noResult)
    return (
      <section aria-label="Result" className="space-y-2 rounded-xl border border-line bg-surface p-5 text-ui">
        <p className="font-semibold text-fg">{run.status === "failed" ? "This run did not complete" : "No stored result for this run"}</p>
        <p className="text-fg-2">{fmtDateTime(run.created_at, tz)}</p>
        {run.status === "failed" && run.credits_charged === 0 && isPaid(run) ? (
          <p className="font-medium text-ok">Refunded in full. Nothing was captured, so nothing was charged.</p>
        ) : (
          <p className="text-fg-2">Charged {priceLabel(run.credits_charged)}.</p>
        )}
        {run.engines.length === 0 && ENGINE_BACKED.has(run.tool_key) && <p className="text-fg-2">No engine answered.</p>}
        <NotTracked />
      </section>
    );
  return (
    <section aria-label="Result" className="space-y-4 rounded-xl border border-line bg-surface p-5">
      <header className="flex flex-wrap items-center gap-2 text-xs/inherit text-muted">
        <span className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">Result</span>
        <span>· {fmtDateTime(run.created_at, tz)}</span>
        {(r.tool_key === "visibility_scan" || r.tool_key === "prompt_research" || r.tool_key === "competitor_finder") && run.credits_charged === 0 && run.status === "failed" ? (
          <span className="font-medium text-ok">· Refunded in full. Nothing was captured, so nothing was charged.</span>
        ) : (
          <span>· charged {priceLabel(run.credits_charged)}</span>
        )}
        {run.status === "partial" && <Badge tone="warn">partial</Badge>}
        <span className="ml-auto">
          <NotTracked />
        </span>
      </header>

      {r.tool_key === "visibility_scan" && (
        <>
          <p className="text-ui text-fg-2">
            {r.brand} · “{r.query}” · {(r.duration_ms / 1000).toFixed(1)}s · {r.engines.filter((e) => e.cache_layer === "live").length} live, {r.engines.filter((e) => e.cache_layer && e.cache_layer !== "live").length} from cache
            {r.aggregate.engines_failed.length > 0 && ` · no answer from ${r.aggregate.engines_failed.map((e) => engineLabel(e)).join(", ")}`}
          </p>
          <Aggregate a={r.aggregate} />
          <ul className="divide-y divide-line rounded-md border border-line">
            {r.engines.map((e) => (
              <EngineRow key={e.engine} r={e} at={run.created_at} />
            ))}
          </ul>
          <Notes notes={run.notes} />
          <p className="text-xs/inherit text-fg-2">{METRIC_COPY.scan_vs_tracked}</p>
          <ConvertBox run={run} text={`Track ${r.brand} properly: scheduled answers on your plan's engines, trends, AUX, displacement and tasks — 0 credits once set up.`} />
        </>
      )}

      {r.tool_key === "prompt_research" && r.mode === "run" && <ResearchRun run={run} r={r} />}

      {r.tool_key === "prompt_research" && r.mode === "keep" && (
        <>
          <p className="text-ui font-medium text-fg">
            Kept {r.kept_count} prompt{r.kept_count === 1 ? "" : "s"} — charged {priceLabel(run.credits_charged)}
          </p>
          <ul className="space-y-1 text-ui">
            {r.prompts.map((p) => (
              <li key={p} className="flex items-center gap-2 text-fg">
                <Icon name="check" size={12} className="text-ok" />
                {p}
              </li>
            ))}
          </ul>
          <Notes notes={run.notes} />
          <ConvertBox run={run} text="Start a tracking project with the prompts you kept — they are not charged again." />
        </>
      )}

      {r.tool_key === "competitor_finder" && <FinderRun run={run} r={r} tz={tz} />}

      {r.tool_key === "aux_audit" && <AuxRun run={run} r={r} tz={tz} />}

      {(r.tool_key as string) === "compare_runs" && <StoredComparison pair={r as unknown as StoredPair} tz={tz} />}

      {r.tool_key === "schema_builder" && "source" in r && (
        <>
          <SchemaUrlResultView result={r} status={run.status} errorCode={run.error_code ?? null} runId={run.tool_run_id} />
          <Notes notes={run.notes} />
        </>
      )}

      {r.tool_key === "schema_builder" && !("source" in r) && (
        <>
          <p className="text-ui text-fg-2">
            {r.mode === "build" ? `Built ${r.entity_type ?? "markup"} — findings on the composed output` : "Checked in the browser — findings on the markup that was pasted"}. The markup itself was not saved.
          </p>
          {r.findings.length === 0 ? (
            <p className="text-ui text-ok">No structured-data problems were found.</p>
          ) : (
            <ul className="space-y-2">
              {r.findings.map((f, i) => (
                <li key={`${f.rule_code}-${i}`} className="rounded-md border border-line px-3 py-2 text-ui">
                  <p className="font-medium text-fg">{f.consequence}</p>
                  <p className="text-xs/inherit text-muted">
                    {f.severity} · {f.rule_code}
                    {f.field ? ` · ${f.field}` : ""}
                    {f.position ? ` · line ${f.position.line}, column ${f.position.column}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Notes notes={run.notes} />
        </>
      )}
    </section>
  );
}
