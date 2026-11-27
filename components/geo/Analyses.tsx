"use client";

import Link from "next/link";
import { Fragment } from "react";
import { ENTITY_NODE_LABEL } from "@/lib/api/geo-detail";
import type { GeoDivergenceDetail, GeoEntityDetail, GeoSentimentDetail, GeoStructureDetail, GeoTopicsDetail } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { fmtPct } from "@/lib/format";
import { SentimentLabel } from "@/components/metrics";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";

/** Absence is not zero: a null, an unchecked node or an unmet minimum is "not measured yet", with the reason the API gave. */
const NOT_MEASURED = "Not measured yet";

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

function H({ children }: { children: string }) {
  return <h3 className="mb-2 font-mono text-2xs font-medium tracking-widest text-muted uppercase">{children}</h3>;
}

function Bar({ value, tone = "primary" }: { value: number; tone?: "primary" | "muted" }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <span className={cx("block h-full rounded-full", tone === "primary" ? "bg-primary" : "bg-line-strong")} style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }} />
    </span>
  );
}

/** A2 — nodes, sameAs, authority, disambiguation, co-occurrence (FR-GEO-A2a…d). Renders `GeoEntityDetail` as the API builds it. */
export function EntityPanel({ d }: { d: GeoEntityDetail }) {
  const linkGaps = d.nodes.filter((n) => n.link_gap).map((n) => ENTITY_NODE_LABEL[n.node]);
  const dis = d.disambiguation;
  return (
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <section>
        <H>Authoritative nodes</H>
        <table className="w-full text-ui">
          <thead className="bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
            <tr className="border-b border-line">
              <th scope="col" className="py-2.5 font-medium">Node</th>
              <th scope="col" className="py-2.5 text-right font-medium">Weight</th>
              <th scope="col" className="py-2.5 pl-4 font-medium">Status</th>
              <th scope="col" className="py-2.5 font-medium">Fix</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.nodes.map((n) => (
              <tr key={n.node}>
                <td className="py-2 pr-3 font-medium whitespace-nowrap text-fg">{ENTITY_NODE_LABEL[n.node]}</td>
                <td className="tnum py-2 text-right font-mono text-fg-2">{n.weight.toFixed(2)}</td>
                <td className="py-2 pr-3 pl-4 whitespace-nowrap">
                  <span className={cx("inline-flex items-center gap-1", n.status === "complete" ? "text-ok" : n.status === "thin" ? "text-warn" : n.status === "absent" ? "text-critical" : "text-muted")}>
                    <Icon name={n.status === "complete" ? "check" : n.status === "thin" ? "alert" : n.status === "absent" ? "x" : "clock"} size={13} />
                    {n.status === "unchecked" ? "not checked yet" : n.status}
                  </span>
                </td>
                <td className="py-2 text-xs/inherit text-fg-2">{n.fix_path ?? (n.status === "unchecked" ? NOT_MEASURED : n.status === "complete" ? "Complete — keep it current." : "—")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="space-y-5">
        <section>
          <H>Entity authority</H>
          {d.authority.suppressed || d.authority.score === null ? (
            <p className="text-ui text-fg-2">
              <span className="font-medium text-fg">Score withheld.</span> {d.authority.reason ?? NOT_MEASURED}
            </p>
          ) : (
            <p className="text-ui text-fg">
              <span className="tnum font-mono text-2xl font-semibold">{Math.round(d.authority.score)}</span> / 100{d.authority.reason && <span className="mt-1 block text-xs/inherit text-muted">{d.authority.reason}</span>}
            </p>
          )}
        </section>
        <section>
          <H>sameAs coverage</H>
          {d.sameas_coverage === null ? (
            <p className="text-ui text-fg-2">{NOT_MEASURED}: it needs every authoritative node checked and at least one present.</p>
          ) : (
            <p className="text-ui text-fg">
              <span className="tnum font-mono text-2xl font-semibold">{fmtPct(d.sameas_coverage)}</span> of the profiles you hold are linked from your own schema.
            </p>
          )}
          {linkGaps.length > 0 && <p className="mt-1 text-xs/inherit text-muted">Not linked: {linkGaps.join(", ")}</p>}
        </section>
        <section>
          <H>Disambiguation risk</H>
          {dis.risk === null ? (
            <p className="flex flex-wrap items-center gap-2 text-ui">
              <Badge>{dis.level === "unmeasured" ? NOT_MEASURED : dis.level}</Badge>
              <span className="text-fg-2">
                {dis.name_matches} of the {dis.minimum_matches} name matches it needs have been seen.
              </span>
            </p>
          ) : (
            <p className="flex items-center gap-2 text-ui">
              <Badge tone={dis.level === "high" ? "critical" : dis.level === "medium" ? "warn" : "ok"}>{dis.level}</Badge>
              <span className="text-fg-2">{fmtPct(dis.risk)} of name matches are about something else</span>
            </p>
          )}
          {dis.unjudged > 0 && <p className="mt-1 text-xs/inherit text-muted">{dis.unjudged} name matches could not be read and are not counted either way.</p>}
        </section>
        <section>
          <H>Category co-occurrence</H>
          {!d.cooccurrence.sufficient ? (
            <p className="text-ui text-fg-2">
              {NOT_MEASURED}. {d.cooccurrence.reason ?? ""}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {d.cooccurrence.entities.map((c) => (
                <li key={c.name} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-ui">
                  <span className={cx("truncate", c.is_brand ? "font-medium text-fg" : "text-fg-2")}>{c.name}</span>
                  {c.rate === null ? <span className="text-muted">{NOT_MEASURED}</span> : <Bar value={c.rate} tone={c.is_brand ? "primary" : "muted"} />}
                  <span className="tnum text-right text-fg-2">{c.rate === null ? "—" : c.rate.toFixed(2)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** A3 — answer form, position class and its movement (FR-GEO-A3a…d). Renders `GeoStructureDetail` as the API builds it. */
export function StructurePanel({ d }: { d: GeoStructureDetail }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section>
        <H>How engines answer in this category</H>
        <ul className="space-y-2">
          {d.forms.map((f) => (
            <li key={f.form} className="grid grid-cols-[11rem_1fr_5.5rem] items-center gap-3 text-ui">
              <span className="text-fg-2">{FORM_LABEL[f.form] ?? f.form}</span>
              <Bar value={d.total ? f.count / d.total : 0} />
              <span className="tnum text-right text-fg-2">
                {f.count} / {d.total}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-ui text-fg-2">
          Your page: {d.page_forms.length > 0 ? <span className="font-medium text-fg">{d.page_forms.join(", ")}</span> : <span className="text-muted">{NOT_MEASURED}</span>}
        </p>
        {(d.template || d.rationale) && (
          <div className="mt-3 rounded-lg border border-line bg-canvas p-3">
            {d.rationale && <p className="text-xs/inherit text-fg-2">{d.rationale}</p>}
            {d.template && (
              <>
                <pre className="mt-2 overflow-x-auto font-mono text-xs/inherit text-fg">{d.template}</pre>
                <p className="mt-2 text-2xs text-muted">A shape to fill with your own facts — never prose.</p>
              </>
            )}
          </div>
        )}
      </section>
      <section>
        <H>Where you sit in the answer</H>
        {d.position.length === 0 ? (
          <p className="text-ui text-fg-2">{NOT_MEASURED}: your brand was in no answer in this window, so there is no position to report.</p>
        ) : (
          <table className="w-full text-ui">
            <thead className="bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
              <tr className="border-b border-line">
                <th scope="col" className="py-2.5 font-medium">Position class</th>
                <th scope="col" className="py-2.5 text-right font-medium">Now</th>
                <th scope="col" className="py-2.5 text-right font-medium">Prior window</th>
                <th scope="col" className="py-2.5 text-right font-medium">Move</th>
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {d.position.map((p) => {
                const move = p.prior === null ? null : Math.round((p.share - p.prior) * 100);
                const bad = move !== null && ((p.cls === "recommendation" && move < 0) || ((p.cls === "also_consider" || p.cls === "caveat") && move > 0));
                return (
                  <tr key={p.cls}>
                    <td className="py-2 text-fg">{POSITION_LABEL[p.cls] ?? p.cls}</td>
                    <td className="py-2 text-right font-mono font-medium text-fg">{fmtPct(p.share)}</td>
                    <td className="py-2 text-right font-mono text-fg-2">{fmtPct(p.prior)}</td>
                    <td className={cx("py-2 text-right font-mono", move === null || move === 0 ? "text-muted" : bad ? "text-critical" : "text-ok")}>{move === null ? "—" : move === 0 ? "▬ 0pt" : `${move > 0 ? "▲ +" : "▼ −"}${Math.abs(move)}pt`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-xs/inherit text-muted">A caveat-tail mention counts as present but is a loss — this is the movement mention counts miss.</p>
      </section>
    </div>
  );
}

/** A4 — divergent prompts with the domains behind them, and engine-source affinity. Renders `GeoDivergenceDetail` as the API builds it. */
export function DivergencePanel({ d, base }: { d: GeoDivergenceDetail; base: string }) {
  return (
    <div className="space-y-6">
      <p className="text-ui text-fg-2">
        {d.project_divergence === null ? (
          <>
            {NOT_MEASURED}: no prompt was answered live by at least two engines, so there is nothing to compare.
          </>
        ) : (
          <>
            Project divergence <span className="tnum font-semibold text-fg">{d.project_divergence.toFixed(2)}</span> over {d.qualifying_prompts} prompts answered live by at least two engines. Unstable prompts are discounted — they diverge for their own reasons.
          </>
        )}
      </p>
      {d.prompts.length === 0 ? (
        <p className="text-ui text-fg-2">{d.project_divergence === null ? "No prompt qualified to be listed." : "No prompt diverges enough to list."}</p>
      ) : (
        <section>
          <H>{`${d.prompts.length} divergent prompts`}</H>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {d.prompts.slice(0, 8).map((p) => (
              <li key={p.prompt_id} className="space-y-2 px-3 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`${base}/prompts?prompt=${p.prompt_id}&engine=${p.losing_engine}`} className="min-w-0 flex-1 text-ui font-medium text-fg hover:underline">
                    {engineLabel(p.winning_engine)} and {engineLabel(p.losing_engine)} answer this prompt differently
                  </Link>
                  <span className="tnum text-xs/inherit text-muted">
                    divergence {p.divergence.toFixed(2)} · stability {p.stability_score.toFixed(2)}
                  </span>
                </div>
                <p className="text-xs/inherit text-fg-2">
                  {p.missing_domains.length > 0 ? (
                    <>
                      {engineLabel(p.winning_engine)} cites, and {engineLabel(p.losing_engine)} does not:{" "}
                      {p.missing_domains.map((x, i) => (
                        <Fragment key={x.domain}>
                          {i > 0 && ", "}
                          <Link href={`${base}/sources?playbook=${x.domain}`} className="text-primary-ink hover:underline">
                            {x.domain}
                          </Link>
                        </Fragment>
                      ))}
                    </>
                  ) : (
                    <>{engineLabel(p.losing_engine)} cited every domain {engineLabel(p.winning_engine)} did.</>
                  )}
                </p>
              </li>
            ))}
          </ul>
          {d.prompts.length > 8 && <p className="mt-2 text-xs/inherit text-muted">{d.prompts.length - 8} more in the Prompts matrix — filter by stability and engine.</p>}
        </section>
      )}
      <section>
        <H>Which sources each engine leans on here</H>
        {d.affinity.length === 0 ? (
          <p className="text-ui text-fg-2">{NOT_MEASURED}: no engine has live answers in this window.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-140 text-ui">
              <tbody className="divide-y divide-line">
                {d.affinity.map((a) => (
                  <tr key={a.engine}>
                    <td className="w-36 py-2 font-medium text-fg">{engineLabel(a.engine)}</td>
                    <td className="py-2">
                      <div className="flex h-5 overflow-hidden rounded">
                        {a.source_classes.map((c, i) => (
                          <span key={c.source_class} title={`${c.source_class} ${fmtPct(c.share)}`} className={cx("flex items-center overflow-hidden px-1.5 text-2xs whitespace-nowrap", ["bg-primary text-on-primary", "bg-primary-soft text-primary-ink", "bg-accent-soft text-accent", "bg-surface-2 text-fg-2"][i % 4])} style={{ width: `${Math.min(1, Math.max(0, c.share)) * 100}%` }}>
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
        )}
        <p className="mt-2 text-xs/inherit text-muted">Learned from this project&apos;s own captures, not a general rule.</p>
      </section>
    </div>
  );
}

/** A5 — topic authority, ownership and ranked gaps (FR-GEO-A5a…c). Renders `GeoTopicsDetail` as the API builds it. */
export function TopicsPanel({ d }: { d: GeoTopicsDetail }) {
  const byCluster = new Map(d.topics.map((t) => [t.cluster_id, t]));
  const notRecommended = d.topics.filter((t) => !t.recommended && t.owner.entity_type !== "brand" && t.not_recommended_reason);
  return (
    <div className="space-y-6">
      <section className="overflow-x-auto">
        <table className="w-full min-w-120 text-ui">
          <thead className="bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
            <tr className="border-b border-line">
              <th scope="col" className="py-2.5 font-medium">Topic</th>
              <th scope="col" className="py-2.5 text-right font-medium">Intent</th>
              <th scope="col" className="w-[22%] px-1 py-2.5 text-center font-medium">Your authority</th>
              <th scope="col" className="py-2.5 pl-3 font-medium">Owner</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {d.topics.map((t) => {
              const brandOwns = t.owner.entity_type === "brand";
              // Parsed JSON: the owner is a copy of one authorities entry, never the same object, so match on identity of the entity, not the reference.
              const others = t.authorities.filter((a) => !(a.entity_type === t.owner.entity_type && a.entity_label === t.owner.entity_label));
              const margin = brandOwns ? (others.length ? t.owner.authority - Math.max(...others.map((a) => a.authority)) : null) : t.owner.authority - t.brand_authority;
              return (
                <tr key={t.cluster_id} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-3 font-medium text-fg">{t.label}</td>
                  <td className="py-1.5 text-right font-mono text-fg-2">{t.commercial_intent.toFixed(1)}</td>
                  <td className="px-1 py-1">
                    <span className="block rounded py-1 text-center text-fg" style={{ background: `color-mix(in oklab, var(--n-primary) ${Math.round(Math.min(1, Math.max(0, t.brand_authority)) * 45)}%, transparent)` }}>
                      {Math.round(t.brand_authority * 100)}
                    </span>
                  </td>
                  <td className="py-1.5 pl-3">
                    <span className={cx("inline-flex items-center gap-1", brandOwns ? "font-medium text-ok" : "text-fg-2")}>
                      {brandOwns ? <Icon name="check" size={12} /> : null}
                      {brandOwns ? "You" : t.owner.entity_label}
                      {margin !== null && <span className="text-muted">by {Math.round(margin * 100)} pts</span>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section>
        <H>Topical gaps worth winning</H>
        {d.gaps.length === 0 ? (
          <p className="text-ui text-fg-2">No topic has both a commercial reason and a realistic basis to win.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {d.gaps.map((g) => {
              const t = byCluster.get(g.cluster_id);
              return (
                <li key={g.cluster_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-ui">
                  <span className="font-medium text-fg">{g.label}</span>
                  <span className="tnum text-fg-2">priority {t?.gap_priority == null ? NOT_MEASURED.toLowerCase() : t.gap_priority.toFixed(2)}</span>
                  <span className="tnum text-fg-2">achievability {t?.achievability == null ? NOT_MEASURED.toLowerCase() : fmtPct(t.achievability)}</span>
                  <span className="text-fg-2">
                    needs: {g.required_concepts.length > 0 ? g.required_concepts.map((c) => c.phrase).join(", ") : "—"}
                    {g.structure ? ` · ${g.structure}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {notRecommended.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs/inherit text-muted">
            {notRecommended.map((t) => (
              <li key={t.cluster_id}>
                {t.label}: not recommended. {t.not_recommended_reason}
              </li>
            ))}
          </ul>
        )}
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

/** A6 — every non-positive mention with its sentence, cues, reason and source (FR-GEO-A6a…d). Renders `GeoSentimentDetail` as the API builds it. */
export function SentimentPanel({ d }: { d: GeoSentimentDetail }) {
  const rate = d.threshold?.negative_cell_rate ?? null;
  return (
    <div className="space-y-6">
      {d.clusters.map((c) => (
        <p key={c.domain} className="flex flex-wrap items-center gap-2 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
          <Icon name="flag" size={14} />
          <span>
            <span className="font-semibold">
              {c.mention_count} of {d.non_positive_mentions}
            </span>{" "}
            non-positive mentions across {c.engines.map((e) => engineLabel(e)).join(" and ")} trace to one source: <span className="underline">{c.domain}</span>
          </span>
        </p>
      ))}
      <section>
        <H>Non-positive mentions</H>
        {d.mentions.length === 0 ? (
          <p className="text-ui text-fg-2">No non-positive mention of the brand in this window.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {d.mentions.map((m) => (
              <li key={m.result_id} className="space-y-1 px-3 py-2.5 text-ui">
                <div className="flex flex-wrap items-center gap-2">
                  <SentimentLabel label={m.label} />
                  <span className="text-xs/inherit text-muted">{engineLabel(m.engine)}</span>
                  <Badge className="ml-auto">{m.reason ? m.reason.replace(/_/g, " ") : "unclassified"}</Badge>
                </div>
                <p className="text-fg">{m.evidence_text === null ? <span className="text-muted">The sentence is no longer held for this capture.</span> : <>“<Marked text={m.evidence_text} cues={m.cues} />”</>}</p>
                {m.citation && (
                  <p className="text-xs/inherit text-fg-2">
                    Traces to{" "}
                    <a href={m.citation.url} target="_blank" rel="noreferrer noopener" className="text-primary-ink hover:underline">
                      {m.citation.url.replace("https://", "")}
                    </a>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {d.unattributed_mentions > 0 && <p className="mt-2 text-xs/inherit text-muted">{d.unattributed_mentions} mentions have no source that could be located; none is guessed.</p>}
        <p className="mt-2 text-xs/inherit text-muted">{d.factual_error_reason}</p>
        <p className="mt-2 text-xs/inherit text-muted">
          Negative cell rate {rate === null ? NOT_MEASURED.toLowerCase() : fmtPct(rate, 1)}
          {d.threshold ? ` — an alert fires at ${fmtPct(d.threshold.rate_threshold)} with at least ${d.threshold.min_cells} answers.` : "."}
        </p>
      </section>
    </div>
  );
}
