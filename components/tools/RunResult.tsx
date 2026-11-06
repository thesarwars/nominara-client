"use client";

import { Fragment, useState } from "react";
import type { ScanAggregate, ScanEngineResult, ToolResult, ToolRunDetail } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtInt, fmtPct } from "@/lib/format";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel } from "@/lib/credits/schedule";
import { SentimentLabel } from "@/components/metrics";
import { PatchBlock } from "@/components/patch/PatchBlock";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ConvertModal } from "./ConvertModal";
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
        <table className="w-full text-ui">
          <thead className="border-b border-line text-left text-2xs text-muted">
            <tr>
              <th className="py-1.5 font-medium">#</th>
              <th className="py-1.5 font-medium">Entity</th>
              <th className="py-1.5 text-right font-medium">Share of answer</th>
              <th className="py-1.5 text-right font-medium">Answers named</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {r.entities.map((e, i) => (
              <tr key={e.name}>
                <td className="py-1.5 text-muted">{i + 1}</td>
                <td className="py-1.5 text-fg">{e.name}</td>
                <td className="py-1.5 text-right">{approx(e.share_of_answer)}</td>
                <td className="py-1.5 text-right">{e.answers_named}</td>
              </tr>
            ))}
          </tbody>
        </table>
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

/** A stored run, rendered entirely from its snapshot (FR-SCAN-01e) — the same view as the live result. */
export function RunResult({ run, tz }: { run: ToolRunDetail; tz: string }) {
  const r = run.result;
  if (run.settling)
    return (
      <section aria-label="Result" className="space-y-2 rounded-lg border border-line bg-surface p-4 text-ui">
        <p className="font-semibold text-fg">This run is still settling</p>
        <p className="text-fg-2">The result has not been stored yet and the final charge is not settled. Reopen this run from History in a moment; reopening is free.</p>
        <NotTracked />
      </section>
    );
  if (run.noResult)
    return (
      <section aria-label="Result" className="space-y-2 rounded-lg border border-line bg-surface p-4 text-ui">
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
    <section aria-label="Result" className="space-y-4 rounded-lg border border-line bg-surface p-4">
      <header className="flex flex-wrap items-center gap-2 text-xs/inherit text-muted">
        <span className="text-ui font-semibold text-fg">Result</span>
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

      {r.tool_key === "aux_audit" && (
        <>
          <p className="text-ui text-fg-2">
            {r.domain} · {r.mode === "site_files" ? "site files" : `full audit · ${r.pages} page${r.pages === 1 ? "" : "s"}`} · {r.verified ? "domain verified" : "domain not verified"}
            {r.cached && " · served from the 24-hour cache"}
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {r.site_files.map((f) => (
              <div key={f.file} className="rounded-md border border-line p-3 text-xs/inherit">
                <p className="mb-1 font-mono text-xs/inherit text-fg">
                  {f.file} <span className="text-muted">· {f.status ?? "—"}</span>
                </p>
                {f.verdicts.length > 0 ? (
                  <ul className="space-y-0.5">
                    {f.verdicts.map((v) => (
                      <li key={v.agent} className="flex items-center gap-1.5">
                        <Icon name={v.verdict === "allowed" ? "check" : v.verdict === "blocked" ? "x" : "info"} size={11} className={v.verdict === "allowed" ? "text-ok" : v.verdict === "blocked" ? "text-critical" : "text-muted"} />
                        <span className="text-fg">{v.agent}</span>
                        <span className="text-muted">{v.verdict.replace("_", " ")}</span>
                        {v.line && <code className="ml-auto truncate font-mono text-2xs text-fg-2">{v.line}</code>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-fg-2">{f.note}</p>
                )}
              </div>
            ))}
          </div>
          {r.score && (
            <p className="text-ui">
              <span className="tnum text-lg font-semibold text-fg">{Math.round(r.score.aux_score)}</span> <span className="text-muted">/ 100</span>
              {!r.verified && <span className="ml-2 text-warn">partial score — public surface only</span>}
              {r.score.capped && <span className="ml-2 text-critical">capped at 72 while a crawler-access failure is open</span>}
            </p>
          )}
          {r.raw_vs_rendered && (
            <p className="tnum text-xs/inherit text-fg-2">
              Raw HTML {fmtInt(r.raw_vs_rendered.raw_tokens)} tokens · rendered {fmtInt(r.raw_vs_rendered.rendered_tokens)} tokens — {fmtPct(1 - r.raw_vs_rendered.raw_tokens / r.raw_vs_rendered.rendered_tokens)} visible only after JavaScript
            </p>
          )}
          {r.excluded_rules.length > 0 && <p className="rounded-md bg-warn-bg px-3 py-2 text-xs/inherit text-warn">Not run without verification: {r.excluded_rules.map((x) => `${x.rule_code} ${x.title}`).join(" · ")}</p>}
          {r.findings.length > 0 && (
            <ul className="space-y-2">
              {r.findings.map((f) => (
                <li key={f.finding_id} className="rounded-md border border-line px-3 py-2 text-ui">
                  <p className="font-medium text-fg">{f.consequence}</p>
                  <p className="text-xs/inherit text-fg-2">
                    {f.title} · {f.rule_code} · {f.measured}
                  </p>
                  {f.patch && (
                    <div className="mt-2">
                      <PatchBlock patch={f.patch} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Notes notes={run.notes} />
          <ConvertBox run={run} text={`Track ${r.domain} with scheduled AUX audits — free, plus post-fix audits.`} />
        </>
      )}

      {r.tool_key === "schema_builder" && (
        <>
          <p className="text-ui text-fg-2">Checked {r.url}</p>
          {r.findings.length === 0 ? (
            <p className="text-ui text-ok">No structured-data problems on this page.</p>
          ) : (
            <ul className="space-y-2">
              {r.findings.map((f) => (
                <li key={f.rule_code} className="rounded-md border border-line px-3 py-2 text-ui">
                  <p className="font-medium text-fg">{f.consequence}</p>
                  <p className="text-xs/inherit text-muted">
                    {f.rule_code} · {f.detail}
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
