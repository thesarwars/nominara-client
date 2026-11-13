"use client";

import { useMutation } from "@tanstack/react-query";
import { exportAttributionSection } from "@/lib/api/attribution";
import { unwrap } from "@/lib/api/errors";
import { ATTRIBUTION_COPY } from "@/lib/copy/metrics";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent, useEntitlements } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { exportFailureBody, openDownload } from "@/components/reports/exportDownload";

/**
 * STORY-116 AC19: export this section. Rendered inside the MeasuredFloor frame, beside the caveat the file carries. The price is on the
 * control and it is free (0 credits; a PDF counts toward the plan's export allowance, a CSV does not). A format the plan lacks is a
 * disabled control naming the plan that unlocks it. The artifact's caveat and methodology footer are stamped in by the API.
 */
export function SectionExport({ projectId, timeframe, ws }: { projectId: string; timeframe: "7d" | "30d" | "90d"; ws: string }) {
  const push = useToasts((s) => s.push);
  const ents = useEntitlements(ws);
  const pdfEnt = ent(ents.data, "exports.pdf_per_cycle");
  const pdfOk = pdfEnt !== undefined && pdfEnt !== 0 && pdfEnt !== false;
  const csvOk = ent(ents.data, "exports.csv") === true;
  const run = useMutation({
    mutationFn: async (format: "pdf" | "csv") => unwrap(await exportAttributionSection(projectId, { format, timeframe })),
    onSuccess: (r) => {
      openDownload(r.export_id);
      push({ title: `${r.format.toUpperCase()} ready`, body: r.format === "pdf" && r.pdf.cap !== null ? `${r.pdf.used} of ${r.pdf.cap} PDF exports used this cycle. Free.` : "Free — exports never cost credits." });
    },
    onError: (e: Error) => push({ title: "Export failed", body: exportFailureBody(e), tone: "critical" }),
  });
  return (
    <div role="group" aria-label="Export this section" className="space-y-1.5 border-t border-line pt-3">
      <div className="flex flex-wrap items-start gap-2">
        {pdfOk ? (
          <Button size="sm" onClick={() => run.mutate("pdf")} disabled={run.isPending}>
            <Icon name="download" size={13} /> PDF — free
          </Button>
        ) : (
          <EntitlementGate plan={minPlanFor("exports.pdf_per_cycle", (v) => (typeof v === "number" ? v > 0 : v === "unlimited"))}>
            <Icon name="download" size={13} /> PDF
          </EntitlementGate>
        )}
        {csvOk ? (
          <Button size="sm" onClick={() => run.mutate("csv")} disabled={run.isPending}>
            <Icon name="download" size={13} /> CSV — free
          </Button>
        ) : (
          <EntitlementGate plan={minPlanFor("exports.csv", (v) => v === true)}>
            <Icon name="download" size={13} /> CSV
          </EntitlementGate>
        )}
      </div>
      <p className="text-xs/inherit text-muted">{ATTRIBUTION_COPY.exportCarries}</p>
    </div>
  );
}
