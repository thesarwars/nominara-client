"use client";

import Link from "next/link";
import { Fragment } from "react";
import type { GeoDetail } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { fmtPct } from "@/lib/format";
import { SentimentLabel } from "@/components/metrics";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

type D<S extends GeoDetail["slug"]> = Extract<GeoDetail, { slug: S }>;

export const FORM_LABEL: Record<string, string> = {
  comparison_table: "Comparison table",
  ranked_list: "Ranked list",
  single_recommendation: "Single recommendation",
  neutral_enumeration: "Neutral enumeration",
  narrative: "Narrative",
};
const POSITION_LABEL: Record<string, string> = {
  recommendation: "Recommendation clause",
  ranked: "Ranked position",
  neutral_list: "Neutral list",
  also_consider: "“Also consider” tail",
  caveat: "Caveat",
};
const OUTCOME_LABEL = (o: number) => (o >= 1 ? "recommends" : o >= 0.7 ? "ranks" : o > 0 ? "lists" : "omits");

function H({ children }: { children: string }) {
  return <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-muted uppercase">{children}</h3>;
}

function Bar({ value, tone = "primary" }: { value: number; tone?: "primary" | "muted" }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <span className={cx("block h-full rounded-full", tone === "primary" ? "bg-primary" : "bg-line-strong")} style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }} />
    </span>
  );
}

/** A2 — nodes, sameAs, disambiguation, co-occurrence (FR-GEO-A2a…d). */
export function EntityPanel({ d, base }: { d: D<"entity">; base: string }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <section>
        <H>Authoritative nodes</H>
        <table className="w-full text-[13px]">
          <thead className="text-left text-[11px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1.5 font-medium">Node</th>
              <th className="py-1.5 text-right font-medium">Weight</th>
              <th className="py-1.5 pl-4 font-medium">Status</th>
              <th className="py-1.5 font-medium">Fix</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.nodes.map((n) => (
              <tr key={n.key}>
                <td className="py-2 pr-3 font-medium whitespace-nowrap text-fg">{n.label}</td>
                <td className="tnum py-2 text-right text-fg-2">{n.weight.toFixed(2)}</td>
                <td className="py-2 pr-3 pl-4 whitespace-nowrap">
                  <span className={cx("inline-flex items-center gap-1", n.status === "complete" ? "text-ok" : n.status === "incomplete" ? "text-warn" : "text-critical")}>
                    <Icon name={n.status === "complete" ? "check" : n.status === "incomplete" ? "alert" : "x"} size={13} />
                    {n.status}
                  </span>
                </td>
                <td className="py-2 text-[12px] text-fg-2">{n.fix}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="space-y-5">
        <section>
          <H>sameAs coverage</H>
          <p className="text-[13px] text-fg">
            <span className="tnum font-semibold">{d.same_as.present}</span> of {d.same_as.total} profiles you hold are linked from your own schema.
          </p>
          {d.same_as.missing.length > 0 && <p className="mt-1 text-[12px] text-muted">Not linked: {d.same_as.missing.join(", ")}</p>}
          {d.same_as.finding_href && (
            <Link href={`${base}/${d.same_as.finding_href}`} className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium text-primary-ink hover:underline">
              AUX-R-034 · copy-ready patch <Icon name="arrowRight" size={12} />
            </Link>
          )}
        </section>
        <section>
          <H>Disambiguation risk</H>
          <p className="flex items-center gap-2 text-[13px]">
            <Badge tone={d.disambiguation.risk === "high" ? "critical" : d.disambiguation.risk === "medium" ? "warn" : "ok"}>{d.disambiguation.risk}</Badge>
            <span className="text-fg-2">{fmtPct(d.disambiguation.ratio)} of name matches are about something else</span>
          </p>
          {d.disambiguation.risk === "high" && <p className="mt-1 text-[12px] text-muted">The authority score is withheld until aliases are tuned — a score over false matches would mislead.</p>}
        </section>
        <section>
          <H>Category co-occurrence</H>
          <ul className="space-y-1.5">
            {d.cooccurrence.map((c) => (
              <li key={c.label} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-[13px]">
                <span className={cx("truncate", c.is_brand ? "font-medium text-fg" : "text-fg-2")}>{c.label}</span>
                <Bar value={c.value} tone={c.is_brand ? "primary" : "muted"} />
                <span className="tnum text-right text-fg-2">{c.value.toFixed(2)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** A3 — answer form, position class and its movement (FR-GEO-A3a…d). */
export function StructurePanel({ d }: { d: D<"structure"> }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section>
        <H>How engines answer in this category</H>
        <ul className="space-y-2">
          {d.forms.map((f) => (
            <li key={f.form} className="grid grid-cols-[11rem_1fr_5.5rem] items-center gap-3 text-[13px]">
              <span className="text-fg-2">{FORM_LABEL[f.form]}</span>
              <Bar value={d.total ? f.count / d.total : 0} />
              <span className="tnum text-right text-fg-2">
                {f.count} / {d.total}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-fg-2">
          Your page: <span className="font-medium text-fg">{d.page_forms.join(", ")}</span>
        </p>
        {d.template && (
          <div className="mt-3 rounded-md border border-line bg-surface-2 p-3">
            <p className="mb-2 text-[12px] text-fg-2">{d.rationale}</p>
            <pre className="overflow-x-auto font-mono text-[12px] text-fg">{d.template}</pre>
            <p className="mt-2 text-[11px] text-muted">A shape to fill with your own facts — never prose.</p>
          </div>
        )}
      </section>
      <section>
        <H>Where you sit in the answer</H>
        <table className="w-full text-[13px]">
          <thead className="text-left text-[11px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1.5 font-medium">Position class</th>
              <th className="py-1.5 text-right font-medium">Now</th>
              <th className="py-1.5 text-right font-medium">Prior window</th>
              <th className="py-1.5 text-right font-medium">Move</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {d.position.map((p) => {
              const move = p.prior === null ? null : Math.round((p.share - p.prior) * 100);
              const bad = move !== null && ((p.cls === "recommendation" && move < 0) || ((p.cls === "also_consider" || p.cls === "caveat") && move > 0));
              return (
                <tr key={p.cls}>
                  <td className="py-2 text-fg">{POSITION_LABEL[p.cls]}</td>
                  <td className="py-2 text-right font-medium text-fg">{fmtPct(p.share)}</td>
                  <td className="py-2 text-right text-fg-2">{fmtPct(p.prior)}</td>
                  <td className={cx("py-2 text-right", move === null || move === 0 ? "text-muted" : bad ? "text-critical" : "text-ok")}>{move === null ? "—" : move === 0 ? "▬ 0pt" : `${move > 0 ? "▲ +" : "▼ −"}${Math.abs(move)}pt`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-[12px] text-muted">A caveat-tail mention counts as present but is a loss — this is the movement mention counts miss.</p>
      </section>
    </div>
  );
}

/** A4 — divergent prompts with the citation sets behind them, and engine-source affinity. */
export function DivergencePanel({ d, base }: { d: D<"divergence">; base: string }) {
  return (
    <div className="space-y-6">
      <p className="text-[13px] text-fg-2">
        Project divergence <span className="tnum font-semibold text-fg">{d.project_divergence.toFixed(2)}</span> over {d.qualifying_prompts} prompts answered live by at least two engines. Unstable prompts are discounted — they diverge for their own reasons.
      </p>
      {d.prompts.length === 0 ? (
        <p className="text-[13px] text-fg-2">No prompt diverges by 0.5 or more.</p>
      ) : (
        <section>
          <H>{`${d.prompts.length} divergent prompts`}</H>
          <ul className="divide-y divide-line rounded-md border border-line">
            {d.prompts.slice(0, 8).map((p) => (
              <li key={p.prompt_id} className="space-y-2 px-3 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`${base}/prompts?prompt=${p.prompt_id}&engine=${p.loser}`} className="min-w-0 flex-1 text-[13px] font-medium text-fg hover:underline">
                    “{p.text}”
                  </Link>
                  <span className="tnum text-[12px] text-muted">divergence {p.divergence.toFixed(2)}</span>
                </div>
                <p className="text-[13px] text-fg-2">
                  <span className="font-medium text-fg">{engineLabel(p.winner)}</span> {OUTCOME_LABEL(p.outcomes.find((o) => o.engine === p.winner)?.outcome ?? 0)} you. <span className="font-medium text-fg">{engineLabel(p.loser)}</span> {OUTCOME_LABEL(p.outcomes.find((o) => o.engine === p.loser)?.outcome ?? 0)} you. Same question.
                </p>
                <div className="grid gap-1 text-[12px] sm:grid-cols-2">
                  <p className="text-fg-2">
                    {engineLabel(p.winner)} cites{" "}
                    {p.winner_domains.map((x, i) => (
                      <Fragment key={x.domain}>
                        {i > 0 && ", "}
                        <span className="text-fg">{x.domain}</span>
                      </Fragment>
                    ))}{" "}
                    <span className="text-ok">(you are present)</span>
                  </p>
                  <p className="text-fg-2">
                    {engineLabel(p.loser)} cites{" "}
                    {p.loser_domains.map((x, i) => (
                      <Fragment key={x.domain}>
                        {i > 0 && ", "}
                        <Link href={`${base}/sources?playbook=${x.domain}`} className="text-primary-ink hover:underline">
                          {x.domain}
                        </Link>
                      </Fragment>
                    ))}{" "}
                    <span className="text-critical">(you are absent)</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {d.prompts.length > 8 && <p className="mt-2 text-[12px] text-muted">{d.prompts.length - 8} more in the Prompts matrix — filter by stability and engine.</p>}
        </section>
      )}
      <section>
        <H>Which sources each engine leans on here</H>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <tbody className="divide-y divide-line">
              {d.affinity.map((a) => (
                <tr key={a.engine}>
                  <td className="w-36 py-2 font-medium text-fg">{engineLabel(a.engine)}</td>
                  <td className="py-2">
                    <div className="flex h-5 overflow-hidden rounded">
                      {a.classes.map((c, i) => (
                        <span key={c.source_class} title={`${c.source_class} ${fmtPct(c.share)}`} className={cx("flex items-center overflow-hidden px-1.5 text-[11px] whitespace-nowrap", ["bg-primary text-on-primary", "bg-primary-soft text-primary-ink", "bg-accent-soft text-accent", "bg-surface-2 text-fg-2"][i % 4])} style={{ width: `${c.share * 100}%` }}>
                          {c.source_class} {fmtPct(c.share)}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] text-muted">Learned from this project&apos;s own captures, not a general rule.</p>
      </section>
    </div>
  );
}

/** A5 — topic × engine heat map, ownership and ranked gaps (FR-GEO-A5a…c). */
export function TopicsPanel({ d }: { d: D<"topics"> }) {
  return (
    <div className="space-y-6">
      <section className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="text-left text-[11px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1.5 font-medium">Topic</th>
              <th className="py-1.5 text-right font-medium">Intent</th>
              {d.engines.map((e) => (
                <th key={e} className="w-[10%] px-1 py-1.5 text-center font-medium">
                  {engineLabel(e)}
                </th>
              ))}
              <th className="py-1.5 pl-3 font-medium">Owner</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {d.rows.map((r) => (
              <tr key={r.topic_id} className="border-b border-line last:border-0">
                <td className="py-1.5 pr-3 font-medium text-fg">{r.label}</td>
                <td className="py-1.5 text-right text-fg-2">{r.intent_weight.toFixed(1)}</td>
                {d.engines.map((e) => {
                  const v = r.cells[e];
                  return (
                    <td key={e} className="px-1 py-1">
                      <span className="block rounded py-1 text-center text-fg" style={{ background: v === null || v === undefined ? undefined : `color-mix(in oklab, var(--n-primary) ${Math.round(v * 0.45)}%, transparent)` }}>
                        {v ?? "—"}
                      </span>
                    </td>
                  );
                })}
                <td className="py-1.5 pl-3">
                  <span className={cx("inline-flex items-center gap-1", r.leader.is_brand ? "font-medium text-ok" : "text-fg-2")}>
                    {r.leader.is_brand ? <Icon name="check" size={12} /> : null}
                    {r.leader.is_brand ? "You" : r.leader.label}
                    <span className="text-muted">by {Math.round(r.margin * 100)} pts</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <H>Topical gaps worth winning</H>
        {d.gaps.length === 0 ? (
          <p className="text-[13px] text-fg-2">No topic has both a commercial reason and a realistic basis to win.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {d.gaps.map((g) => (
              <li key={g.topic_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-[13px]">
                <span className="font-medium text-fg">{g.label}</span>
                <span className="tnum text-fg-2">priority {g.gap_priority.toFixed(2)}</span>
                <span className="tnum text-fg-2">achievability {fmtPct(g.achievability)}</span>
                <span className="text-fg-2">needs: {g.concepts.join(", ")} · {g.structure}</span>
              </li>
            ))}
          </ul>
        )}
        {d.withheld > 0 && <p className="mt-2 text-[12px] text-muted">{d.withheld} lost topic{d.withheld > 1 ? "s are" : " is"} not recommended: your content has no realistic basis to win {d.withheld > 1 ? "them" : "it"} yet.</p>}
      </section>
    </div>
  );
}

function Marked({ text, cues }: { text: string; cues: string[] }) {
  const lower = text.toLowerCase();
  const marks: [number, number][] = [];
  for (const c of cues) {
    const i = lower.indexOf(c.toLowerCase());
    if (i >= 0) marks.push([i, i + c.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const [s, e] of marks) {
    if (s < at) continue;
    out.push(text.slice(at, s), <mark key={s} className="rounded-sm bg-negative-bg px-0.5 text-negative">{text.slice(s, e)}</mark>);
    at = e;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

/** A6 — every non-positive mention with its span, cues, reason and source (FR-GEO-A6a…d). */
export function SentimentPanel({ d }: { d: D<"sentiment"> }) {
  const errors = d.mentions.filter((m) => m.factual_error);
  return (
    <div className="space-y-6">
      {d.clusters.map((c) => (
        <p key={c.url} className="flex flex-wrap items-center gap-2 rounded-md bg-warn-bg px-3 py-2 text-[13px] text-warn">
          <Icon name="flag" size={14} />
          <span>
            <span className="font-semibold">
              {c.count} of {c.of_total}
            </span>{" "}
            non-positive mentions across {c.engines.map((e) => engineLabel(e)).join(" and ")} trace to one source:{" "}
            <a href={c.url} target="_blank" rel="noreferrer noopener" className="underline">
              {c.url.replace("https://", "")}
            </a>
          </span>
        </p>
      ))}
      {errors.length > 0 && (
        <section>
          <H>Factual errors</H>
          <ul className="space-y-2">
            {errors.map((m) => (
              <li key={m.mention_id} className="rounded-md border border-critical/30 bg-critical-bg px-3 py-2 text-[13px]">
                <p className="text-fg">“{m.span}”</p>
                <p className="mt-1 text-[12px] text-critical">Contradicts your own verified schema · {engineLabel(m.engine)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <H>Non-positive mentions</H>
        <ul className="divide-y divide-line rounded-md border border-line">
          {d.mentions
            .filter((m) => !m.factual_error)
            .map((m) => (
              <li key={m.mention_id} className="space-y-1 px-3 py-2.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <SentimentLabel label={m.label} />
                  <span className="text-[12px] text-muted">{engineLabel(m.engine)}</span>
                  <span className="truncate text-[12px] text-muted">· “{m.prompt_text}”</span>
                  <Badge className="ml-auto">{m.reason.replace(/_/g, " ")}</Badge>
                </div>
                <p className="text-fg">
                  “<Marked text={m.span} cues={m.cues} />”
                </p>
                {m.citation && (
                  <p className="text-[12px] text-fg-2">
                    Traces to{" "}
                    <a href={m.citation.url} target="_blank" rel="noreferrer noopener" className="text-primary-ink hover:underline">
                      {m.citation.url.replace("https://", "")}
                    </a>
                  </p>
                )}
              </li>
            ))}
        </ul>
        <p className="mt-2 text-[12px] text-muted">Negative cell rate {fmtPct(d.negative_cell_rate, 1)} — an alert fires at 5% with at least 30 answers.</p>
      </section>
    </div>
  );
}
