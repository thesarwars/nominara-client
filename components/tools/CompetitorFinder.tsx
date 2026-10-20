"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { findCompetitors } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { engineLabel, TOOLS_ENGINE_ORDER } from "@/lib/engines";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { RunResult } from "./RunResult";
import { Refusal, ToolHeader } from "./shared";

/** Competitor Finder — /tools/competitor-finder (FR-TL-02a…d): who AI puts in my category, evidenced. */
export function CompetitorFinder() {
  const qc = useQueryClient();
  const { ws } = useShell();
  const sink = useWalletSink(ws);
  const tz = useWorkspaceTimezone();
  const [url, setUrl] = useState("");
  const price = TOOL_SCHEDULE.find((t) => t.key === "competitor_finder")!.parts[0]!.credits;
  const find = useMutation({
    mutationFn: async () => unwrap(await findCompetitors(url.trim(), price), sink),
    onSettled: () => ws && qc.invalidateQueries({ queryKey: qk.toolRuns(ws) }),
  });
  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-4 px-6 py-6">
      <ToolHeader title="Competitor Finder" question="Who does AI put in my category?" />
      <form
        className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          find.mutate();
        }}
      >
        <label className="block min-w-64 flex-1 text-[13px]">
          <span className="mb-1 block text-fg-2">Your site</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" required placeholder="https://example.com" className="h-9 w-full rounded-md border border-line bg-surface px-3 text-[13px] text-fg focus:border-primary focus:outline-none" />
        </label>
        <Button type="submit" variant="primary" disabled={find.isPending || !url.trim()}>
          {find.isPending ? "Asking…" : `Find competitors — ${priceLabel(price)}`}
        </Button>
        <p className="w-full text-[12px] text-muted">One capture on {engineLabel(TOOLS_ENGINE_ORDER[0])}. Every name returned comes from that answer, with the source that evidenced it.</p>
      </form>
      {find.error instanceof ApiError && <Refusal problem={find.error.problem} tz={tz} />}
      {find.data && <RunResult run={find.data} tz={tz} />}
    </div>
  );
}
