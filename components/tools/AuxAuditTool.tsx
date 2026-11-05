"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { auditSite } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Overlay";
import { RunResult } from "./RunResult";
import { Refusal, ToolHeader } from "./shared";

/**
 * AUX Audit — /tools/aux-audit (FR-TL-03a…f). Site files are free; the full audit is priced per page
 * band, the same as the project audit. Verification controls scope, never price.
 */
export function AuxAuditTool() {
  const qc = useQueryClient();
  const { ws } = useShell();
  const sink = useWalletSink(ws);
  const tz = useWorkspaceTimezone();
  const [url, setUrl] = useState("");
  const [repriced, setRepriced] = useState<number | null>(null);
  const band = TOOL_SCHEDULE.find((t) => t.key === "aux_audit")!.parts[1]!;
  const audit = useMutation({
    mutationFn: async (v: { mode: "site_files" | "full"; credits: number }) => unwrap(await auditSite(v.mode, url.trim(), v.credits), sink),
    onSuccess: () => setRepriced(null),
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "price_changed") setRepriced(Number((e.problem.details as { recomputed?: number })?.recomputed));
    },
    onSettled: () => ws && qc.invalidateQueries({ queryKey: qk.toolRuns(ws) }),
  });
  return (
    <div className="mx-auto w-full max-w-tool space-y-4 px-6 py-6">
      <ToolHeader title="AUX Audit" question="Can AI agents fetch, parse, and fit this site?" />
      <form className="space-y-3 rounded-lg border border-line bg-surface p-4" onSubmit={(e) => e.preventDefault()}>
        <label className="block text-ui">
          <span className="mb-1 block text-fg-2">URL</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" required placeholder="https://example.com/pricing" className="h-9 w-full rounded-md border border-line bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none" />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => audit.mutate({ mode: "site_files", credits: 0 })} disabled={audit.isPending || !url.trim()}>
            Site files only — free
          </Button>
          <Button variant="primary" onClick={() => audit.mutate({ mode: "full", credits: band.credits })} disabled={audit.isPending || !url.trim()}>
            Full audit — {priceLabel(band.credits)} up to 25 pages, site files included
          </Button>
          <span className="text-xs/inherit text-muted">34 rules, raw and rendered, every copy-ready patch included. Beyond 25 pages, 1 credit per page — you confirm first.</span>
        </div>
        <p className="text-xs/inherit text-muted">An unverified domain is audited on the URL you give plus its site files, and the rules that need ownership are named. Verifying is free and takes minutes.</p>
      </form>
      {audit.error instanceof ApiError && audit.error.problem.code !== "price_changed" && <Refusal problem={audit.error.problem} tz={tz} />}
      {audit.data && <RunResult run={audit.data} tz={tz} />}
      <Modal open={repriced !== null} onOpenChange={(o) => !o && setRepriced(null)} title="Confirm the price" description="This site has more than 25 key pages.">
        <div className="space-y-3 text-ui">
          <p className="text-fg">The full audit costs {priceLabel(repriced ?? 0)} for this site.</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setRepriced(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => audit.mutate({ mode: "full", credits: repriced ?? 0 })}>
              Confirm — {priceLabel(repriced ?? 0)}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
