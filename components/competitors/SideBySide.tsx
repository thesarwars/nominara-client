"use client";

import { useQuery } from "@tanstack/react-query";
import type { Displacement } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getResult } from "@/lib/api/prompts";
import { engineLabel } from "@/lib/engines";
import { RAW_EXPIRED_COPY } from "@/lib/copy/metrics";
import { fmtDateTime } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { HighlightedText } from "@/components/prompts/HighlightedText";
import { Modal } from "@/components/ui/Overlay";
import { ErrorState, Skeleton } from "@/components/ui/States";

/** Both captures, highlighted, so the loss reads as text and not only as a number (FR-CO-05a). */
export function SideBySide({ ws, d, promptText, timeZone, onClose }: { ws: string; d: Displacement | null; promptText: string | null; timeZone: string; onClose: () => void }) {
  const before = useQuery({ queryKey: qk.result(ws, d?.before_result_id ?? ""), queryFn: async () => unwrap(await getResult(d!.before_result_id)), enabled: !!d, staleTime: Infinity });
  const after = useQuery({ queryKey: qk.result(ws, d?.after_result_id ?? ""), queryFn: async () => unwrap(await getResult(d!.after_result_id)), enabled: !!d, staleTime: Infinity });
  const col = (label: string, q: typeof before) => (
    <div className="min-w-0 flex-1 space-y-2">
      <p className="text-xs/inherit font-semibold text-fg">
        {label} {q.data && <span className="font-normal text-muted">· captured {fmtDateTime(q.data.capture.captured_at, timeZone)}</span>}
      </p>
      <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-line bg-canvas p-3">
        {q.isLoading ? <Skeleton className="h-40 w-full" /> : q.isError ? <ErrorState message={q.error.message} /> : q.data?.raw_expired === true ? (
          // STORY-077 R2: the text is past retention; the kept excerpt is shown, as text, with no marks.
          <>
            <p role="note" className="mb-2 text-xs/inherit text-muted">
              {RAW_EXPIRED_COPY.note}
            </p>
            {q.data.raw_response.excerpt ? <HighlightedText text={q.data.raw_response.excerpt} highlights={[]} /> : <p className="text-ui text-muted">{RAW_EXPIRED_COPY.noExcerpt}</p>}
          </>
        ) : q.data ? (
          <HighlightedText text={q.data.raw_response.text} highlights={q.data.highlight_map} />
        ) : null}
      </div>
    </div>
  );
  return (
    <Modal open={!!d} onOpenChange={(o) => !o && onClose()} title="Both answers, side by side" description={d ? `${promptText ? `“${promptText}” on ` : ""}${engineLabel(d.engine_key)}` : undefined} wide>
      <div className="flex flex-col gap-4 md:flex-row">
        {col("Before", before)}
        {col("After", after)}
      </div>
    </Modal>
  );
}
