"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import type { Displacement, ReparseDiff } from "@/lib/api/contract";
import { ApiError, problemMessage, unwrap } from "@/lib/api/errors";
import { isSafeRawUrl } from "@/lib/api/safe-url";
import { IS_DEMO } from "@/lib/env";
import { getRawUrl, getResult, reparseResult } from "@/lib/api/prompts";
import { createTask } from "@/lib/api/tasks";
import { engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtPct, fmtUtc } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { SentimentLabel } from "@/components/metrics";
import { useToasts } from "@/components/feedback/toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { HighlightedText } from "./HighlightedText";
import { HIGHLIGHTS_WITHHELD_COPY, HIGHLIGHTS_WITHHELD_FLAG, RAW_EXPIRED_COPY, UNSTABLE_PROMPT_COPY, UNSTABLE_STABILITY_BELOW } from "@/lib/copy/metrics";


const CLASS_WORD: Record<string, string> = { recommendation: "recommendation clause", ranked: "ranked", neutral_list: "neutral list", also_consider: "also consider", caveat: "caveat" };

/**
 * The Live Answer drawer (ui-ux §9, FR-PA-06/08): the verbatim response with entity marks from the
 * stored offset map, per-mention sentiment with its evidence span, every citation, render form,
 * position class and flags — and four actions, all 0 credits and labelled so.
 */
export function LiveAnswerDrawer({
  ws,
  projectId,
  projectSlug,
  resultId,
  displacement,
  timeZone,
  stability,
  onClose,
}: {
  ws: string;
  projectId: string;
  projectSlug: string;
  resultId: string | null;
  displacement: Displacement | null;
  timeZone: string;
  /** The prompt's stability score (0..1, 1 = identical every time); null until a stability window exists. */
  stability?: number | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const [diff, setDiff] = useState<ReparseDiff | null>(null);
  const doc = useQuery({ queryKey: qk.result(ws, resultId ?? ""), queryFn: async () => unwrap(await getResult(resultId!)), enabled: !!resultId, staleTime: Infinity });
  const reparse = useMutation({ mutationFn: async () => unwrap(await reparseResult(resultId!)), onSuccess: setDiff });
  const task = useMutation({
    mutationFn: async () => unwrap(await createTask(projectId, { title: `Recover: "${doc.data!.prompt.text}" on ${doc.data!.engine.display_name}`})),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: qk.tasks(ws, projectId) });
      qc.invalidateQueries({ queryKey: qk.actionItems(ws) });
      push({ title: `Task created — ${t.short_ref}`, body: t.title, href: `/p/${projectSlug}/plan?task=${t.task_id}` });
    },
  });
  const [rawBusy, setRawBusy] = useState(false);
  const rawFailed = (title: string, body?: string) => push({ title, body, tone: "critical" });
  const raw = async () => {
    if (rawBusy) return;
    setRawBusy(true);
    try {
      const r = await getRawUrl(resultId!);
      if (!r.ok) {
        const title = r.status === 404 ? "No raw response is stored for this answer" : r.status === 507 ? "This answer is past your plan’s retention" : "The raw response could not be opened";
        return rawFailed(title, problemMessage(r.error));
      }
      const url = r.data.url;
      if (!isSafeRawUrl(url, IS_DEMO)) return rawFailed("The raw response could not be opened", "The link was not a safe address.");
      const w = window.open(url, "_blank");
      if (w) w.opener = null;
      // Popup blocking after the round trip: a click on the toast is a fresh gesture, so the retry is allowed.
      else push({ title: "Your browser blocked the new tab", action: { label: "Open raw response", run: () => void window.open(url, "_blank") } }, 15000);
    } catch {
      rawFailed("The raw response could not be opened");
    } finally {
      setRawBusy(false);
    }
  };

  const d = doc.data;
  // evidence_char_start/end are HALF-OPEN (api/src/lib/parser/normalize.ts Span: what String.prototype.slice takes), so end === text.length is valid.
  // A span that does not fit the answer is not quoted: a negative start would slice from the END of the text, a false quote.
  const evidence = (start: number | null, end: number | null) =>
    d && start !== null && end !== null && Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= d.raw_response.text.length ? d.raw_response.text.slice(start, end).trim() || null : null;
  const cached = d && d.cache.layer !== "live";
  // The API withholds highlights it cannot vouch for (stale normalizer): show the text whole, never marks from offsets that may not fit.
  const withheld = !!d && d.flags.includes(HIGHLIGHTS_WITHHELD_FLAG);
  // STORY-077 R2: past the plan's raw retention the API keeps the facts and a short excerpt but not the text. `char_count` 0 then means "not available".
  // An API that does not send the flag is read as not expired.
  const expired = d?.raw_expired === true;

  return (
    <Drawer
      open={!!resultId}
      onOpenChange={(o) => !o && onClose()}
      title={d ? d.prompt.text : "Loading answer…"}
      subtitle={
        d ? (
          <span title={fmtUtc(d.capture.captured_at)}>
            {d.engine.display_name} · {cached ? `cached — captured ${fmtDateTime(d.capture.captured_at, timeZone)}` : `live — captured ${fmtDateTime(d.capture.captured_at, timeZone)}`} · {d.engine.capture_mode}
          </span>
        ) : undefined
      }
      footer={
        d && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={raw} disabled={rawBusy || expired} aria-describedby={expired ? "raw-expired-why" : undefined}>
              <Icon name="download" size={13} /> Raw — free
            </Button>
            <Button size="sm" onClick={() => reparse.mutate()} disabled={reparse.isPending || expired} aria-describedby={expired ? "raw-expired-why" : undefined}>
              <Icon name="refresh" size={13} /> Re-parse — free
            </Button>
            {expired && (
              <span id="raw-expired-why" className="text-2xs text-muted">
                {RAW_EXPIRED_COPY.unavailable}
              </span>
            )}
            {displacement && (
              <Link href={`/p/${projectSlug}/competitors?displacement=${displacement.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-ui font-medium text-fg hover:bg-surface-2">
                <Icon name="flag" size={13} /> Diagnose displacement — free
              </Link>
            )}
            <Button size="sm" onClick={() => task.mutate()} disabled={task.isPending}>
              <Icon name="tasks" size={13} /> Create task — free
            </Button>
          </div>
        )
      }
    >
      {doc.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : doc.isError ? (
        <ErrorState message={doc.error.message} onRetry={() => doc.refetch()} />
      ) : d ? (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ["Mentioned", d.metrics.brand_present === null ? "—" : d.metrics.brand_present ? "Yes" : "No"],
              ["Rank", d.metrics.brand_rank_position ?? "—"],
              ["Share of voice", fmtPct(d.metrics.share_of_voice)],
              ["Citations", `${d.metrics.citation_count} (${d.metrics.owned_citation_count} owned)`],
              ["Sentiment", <SentimentLabel key="s" label={d.metrics.sentiment_label} />],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-md border border-line px-3 py-2">
                <dt className="text-2xs text-muted">{k}</dt>
                <dd className="tnum text-ui font-medium text-fg">{v}</dd>
              </div>
            ))}
          </dl>

          {stability !== null && stability !== undefined && stability < UNSTABLE_STABILITY_BELOW && (
            <p role="note" className="flex items-start gap-1.5 rounded-md border border-line bg-surface-2 px-3 py-2 text-ui text-fg-2">
              <Icon name="alert" size={13} className="mt-0.5 text-warn" />
              <span>
                <span className="font-medium text-fg">{UNSTABLE_PROMPT_COPY.drawerLead}</span>{UNSTABLE_PROMPT_COPY.drawerBody(stability.toFixed(2))}
              </span>
            </p>
          )}

          {reparse.isError && (
            <p role="alert" className="flex items-start gap-1.5 rounded-md bg-surface-2 px-3 py-2 text-ui text-critical">
              <Icon name="alert" size={13} className="mt-0.5" /> {reparse.error instanceof ApiError && reparse.error.problem.code === "forbidden" ? "Only a workspace owner or admin can re-parse a stored answer." : reparse.error.message}
            </p>
          )}
          {diff && (
            <p role="status" className="rounded-md bg-surface-2 px-3 py-2 text-ui text-fg-2">
              Re-parsed from the stored capture with scoring {diff.scoring_version}: {diff.changed ? "the result changed — see the values above." : "no change."}
            </p>
          )}

          <section aria-labelledby="ans-h">
            <h3 id="ans-h" className="mb-2 text-xs/inherit font-semibold tracking-wide text-muted uppercase">
              Verbatim answer
            </h3>
            {expired ? (
              <>
                <p role="note" className="mb-2 flex items-start gap-1.5 rounded-md border border-line bg-surface-2 px-3 py-2 text-ui text-fg-2">
                  <Icon name="clock" size={13} className="mt-0.5 shrink-0" />
                  <span>{RAW_EXPIRED_COPY.note}</span>
                </p>
                <div className="rounded-lg border border-line bg-canvas p-4">
                  <p className="mb-1 text-2xs text-muted">{RAW_EXPIRED_COPY.excerptLabel}</p>
                  {d.raw_response.excerpt ? <HighlightedText text={d.raw_response.excerpt} highlights={[]} /> : <p className="text-ui text-muted">{RAW_EXPIRED_COPY.noExcerpt}</p>}
                </div>
                <p role="note" className="mt-2 text-xs/inherit text-muted">
                  {RAW_EXPIRED_COPY.noHighlights}
                </p>
              </>
            ) : (
              <div className="rounded-lg border border-line bg-canvas p-4">
                <HighlightedText text={d.raw_response.text} highlights={withheld ? [] : d.highlight_map} />
              </div>
            )}
            {withheld && !expired && (
              <p role="note" className="mt-2 text-xs/inherit text-muted">
                {HIGHLIGHTS_WITHHELD_COPY}
              </p>
            )}
          </section>

          <section aria-labelledby="ent-h">
            <h3 id="ent-h" className="mb-2 text-xs/inherit font-semibold tracking-wide text-muted uppercase">
              Entities
            </h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {d.entities.map((e) => (
                <li key={`${e.label}-${e.rank_position}`} className="space-y-1 px-3 py-2.5 text-ui">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-fg">{e.label}</span>
                    <Badge tone={e.entity_type === "brand" ? "primary" : e.entity_type === "competitor" ? "warn" : "neutral"}>{e.entity_type === "brand" ? "you" : e.entity_type}</Badge>
                    <span className="tnum text-muted">#{e.rank_position ?? "—"}</span>
                    <span className="text-muted">· {CLASS_WORD[e.position_class] ?? e.position_class}</span>
                    <span className="text-muted">
                      · render {e.render.form.replace("_", " ")}
                      {e.render.attrs.length ? ` (${e.render.attrs.join(", ")})` : ""}
                    </span>
                    <span className="ml-auto">
                      <SentimentLabel label={e.sentiment.label} />
                    </span>
                  </div>
                  {evidence(e.sentiment.evidence_char_start, e.sentiment.evidence_char_end) && <p className="text-xs/inherit text-muted italic">“{evidence(e.sentiment.evidence_char_start, e.sentiment.evidence_char_end)}”</p>}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="cit-h">
            <h3 id="cit-h" className="mb-2 text-xs/inherit font-semibold tracking-wide text-muted uppercase">
              Citations
            </h3>
            <ol className="divide-y divide-line rounded-lg border border-line">
              {d.citations.map((c) => (
                <li key={c.slot_index} className="flex flex-wrap items-center gap-2 px-3 py-2 text-ui">
                  <span className="tnum w-5 text-muted">{c.slot_index}</span>
                  <span className="font-medium text-fg">{c.domain}</span>
                  <span className="truncate text-muted">{c.path}</span>
                  {c.is_owned && <Badge tone="ok">owned</Badge>}
                  {c.is_competitor && <Badge tone="warn">competitor</Badge>}
                  {c.source_class && <span className="text-xs/inherit text-muted">{c.source_class.replace(/_/g, " ")}</span>}
                </li>
              ))}
            </ol>
          </section>

          {d.flags.length > 0 && (
            <section aria-labelledby="flag-h">
              <h3 id="flag-h" className="mb-2 text-xs/inherit font-semibold tracking-wide text-muted uppercase">
                Flags
              </h3>
              <div className="flex flex-wrap gap-2">
                {d.flags.map((f) => (
                  <Badge key={f} tone="info">
                    {f.replace(/_/g, " ")}
                  </Badge>
                ))}
              </div>
            </section>
          )}
          <p className="text-xs/inherit text-muted">
            {engineLabel(d.engine.key, d.engine.display_name)} · adapter {d.engine.adapter_version} · scoring {d.metrics.scoring_version} · {expired ? RAW_EXPIRED_COPY.characters : `${d.capture.response_chars.toLocaleString("en-US")} characters`}
          </p>
        </div>
      ) : null}
    </Drawer>
  );
}
