"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getGscPromptCandidates } from "@/lib/api/gsc";
import { createPrompt } from "@/lib/api/prompts";
import { GSC_CANDIDATES_COPY as COPY } from "@/lib/copy/metrics";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { ent, useEntitlements } from "@/lib/session";
import { Button } from "@/components/ui/Button";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";

const SETTINGS = "/settings/integrations";

/**
 * Search Console queries as prompt candidates (STORY-091 AC13, FR-PA-04). Each is labelled with the API's own "real Google query", so it is never mistaken for a
 * generated prompt, and carries Google's measured impressions and clicks. No volume estimate exists anywhere. Adding one is the free manual path (0 credits); the
 * prompt is then a manual prompt, because the create call carries no source. Every state is shown: gated by plan, loading, failed, not connected, access problem, empty.
 */
export function GscCandidates({
  ws,
  projectId,
  timeframe,
  canWrite,
  slots,
  existing,
  onAdded,
  unlockPlan,
}: {
  ws: string;
  projectId: string;
  timeframe: string;
  canWrite: boolean;
  /** Free prompt slots left under the plan's cap. */
  slots: number;
  /** The texts the project already tracks, so a query that is already a prompt is not offered again. */
  existing: string[];
  onAdded: () => void;
  /** The plan that unlocks Search Console, named on the gate. */
  unlockPlan?: string;
}) {
  const ents = useEntitlements(ws);
  const entitled = ent(ents.data, "integrations.gsc") === true;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.gscCandidates(ws, projectId, timeframe), queryFn: async () => unwrap(await getGscPromptCandidates(projectId, timeframe)), enabled: entitled, placeholderData: (p) => p });
  const [added, setAdded] = useState<string[]>([]);
  const [addError, setAddError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async (text: string) => unwrap(await createPrompt(projectId, text)),
    onSuccess: (_r, text) => {
      setAdded((a) => [...a, text]);
      setAddError(null);
      qc.invalidateQueries({ queryKey: qk.gscCandidates(ws, projectId, timeframe) });
      onAdded();
    },
    onError: (e: Error) => setAddError(e instanceof ApiError ? e.message : "The prompt could not be added."),
  });

  if (!entitled) {
    return (
      <section aria-labelledby="gsc-cand-h" className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface px-4 py-3 text-ui">
        <Icon name="search" size={15} className="text-muted" />
        <h2 id="gsc-cand-h" className="sr-only">
          {COPY.heading}
        </h2>
        <span className="flex-1 text-fg-2">Real Google queries from Search Console appear here as candidates, labelled “real Google query” — never as estimated AI prompt volume.</span>
        <span className="text-xs/inherit text-muted">Requires the {unlockPlan ?? "Growth"} plan</span>
      </section>
    );
  }

  const d = q.data;
  const known = new Set(existing.map((t) => t.trim().toLowerCase()));
  const blocked = !canWrite ? COPY.noPermission : slots <= 0 ? COPY.noSlot : null;
  const access = d?.health_status === "revoked" ? COPY.access.revoked : d?.health_status === "unauthorized" ? COPY.access.unauthorized : null;

  return (
    <section aria-labelledby="gsc-cand-h" className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <Icon name="search" size={15} className="text-muted" />
        <h2 id="gsc-cand-h" className="text-ui font-semibold text-fg">
          {COPY.heading}
        </h2>
        <span className="text-xs/inherit text-muted">{COPY.intro}</span>
      </header>
      <div className="space-y-3 p-4">
        {q.isLoading ? (
          <div aria-busy="true" className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
        ) : d && !d.connected ? (
          <p className="flex flex-wrap items-center gap-2 text-ui text-fg-2">
            {COPY.notConnected}{" "}
            <Link href={SETTINGS} className="inline-flex items-center gap-1 font-medium text-primary-ink hover:underline">
              Connect Search Console <Icon name="arrowRight" size={12} />
            </Link>
          </p>
        ) : d ? (
          <>
            {access && (
              <p role="note" className="flex flex-wrap items-center gap-2 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
                <Icon name="alert" size={13} /> {access}{" "}
                <Link href={SETTINGS} className="font-medium underline">
                  Reconnect
                </Link>
              </p>
            )}
            {d.candidates.length === 0 ? (
              <p className="text-ui text-fg-2">
                {COPY.empty}{" "}
                <Link href={SETTINGS} className="font-medium text-primary-ink hover:underline">
                  Search Console settings
                </Link>
              </p>
            ) : (
              <>
                {blocked && (
                  <p id="gsc-cand-blocked" className="text-xs/inherit text-muted">
                    {blocked}
                  </p>
                )}
                {addError && (
                  <p role="alert" className="text-ui text-critical">
                    {addError}
                  </p>
                )}
                <ul aria-label="Search Console prompt candidates" className="divide-y divide-line rounded-md border border-line">
                  {d.candidates.map((c) => {
                    const isAdded = added.includes(c.text);
                    const isKnown = known.has(c.text.trim().toLowerCase());
                    return (
                      <li key={c.text} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-ui">
                        <span className="min-w-0 flex-1 text-fg">“{c.text}”</span>
                        <span className="rounded-sm bg-info-bg px-1.5 py-0.5 text-2xs font-medium text-info">{c.label}</span>
                        <span className="tnum text-xs/inherit text-muted">
                          {fmtInt(c.impressions)} impressions · {fmtInt(c.clicks)} clicks
                        </span>
                        {isAdded || isKnown ? (
                          <span className="inline-flex items-center gap-1 text-xs/inherit text-ok">
                            <Icon name="check" size={12} /> {isAdded ? COPY.addedPrompt : COPY.alreadyPrompt}
                          </span>
                        ) : (
                          <Button size="sm" disabled={blocked !== null || add.isPending} aria-describedby={blocked ? "gsc-cand-blocked" : undefined} onClick={() => add.mutate(c.text)}>
                            <Icon name="plus" size={12} /> Add as prompt — free
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            <div className="space-y-0.5 text-xs/inherit text-muted">
              <p>{COPY.measure}</p>
              <p>{d.frontier_note}</p>
              <p>{d.limits_note}</p>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
