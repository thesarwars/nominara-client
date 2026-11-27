"use client";

import { RETENTION_COPY, RETENTION_PURGE_COPY } from "@/lib/copy/metrics";
import { fmtDate, fmtUtc } from "@/lib/format";
import { useCan } from "@/lib/permissions/useCan";
import { Icon } from "@/components/ui/Icon";
import { Section } from "./SettingsShell";
import { RetentionExportPanel } from "./RetentionExportPanel";
import { RetentionPurgeList } from "./RetentionPurgeList";

/**
 * STORY-096 AC1: the windows come from the resolved entitlements, never from copy. AC3: while a shortening is pending
 * (`retention_purge_not_before` on the workspace), the date and the per-project purge list.
 */
export function RetentionSection({ ws, raw, rollups, purgeNotBefore, tz }: { ws: string; raw: number | boolean | string | null | undefined; rollups: number | boolean | string | null | undefined; purgeNotBefore: string | null | undefined; tz: string }) {
  const canSee = useCan("billing:read");
  return (
    <Section title="Retention" subtitle="Set by your plan">
      <p className="text-ui text-fg-2">
        Raw answers are kept {typeof raw === "number" ? `${raw} days` : String(raw ?? "—")}; daily rollups {typeof rollups === "number" ? `${rollups} days` : String(rollups ?? "—").replace(/_/g, " ")}. {RETENTION_COPY.behaviour}
      </p>
      {purgeNotBefore && (
        <div className="mt-4 space-y-3">
          <p role="status" className="flex items-start gap-2 rounded-lg border border-warn-bg bg-warn-bg px-3 py-2 text-ui text-warn">
            <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
            <span title={fmtUtc(purgeNotBefore)}>{RETENTION_PURGE_COPY.pending(fmtDate(purgeNotBefore, tz))}</span>
          </p>
          {canSee.allowed ? (
            <>
              <RetentionPurgeList ws={ws} tz={tz} />
              <RetentionExportPanel ws={ws} tz={tz} />
            </>
          ) : canSee.pending ? null : <p className="text-ui text-muted">{RETENTION_PURGE_COPY.noList}</p>}
        </div>
      )}
    </Section>
  );
}
