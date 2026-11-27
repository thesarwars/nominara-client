"use client";

import { useState } from "react";
import { fmtDateTime } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";

export interface RecentExport {
  export_id: string;
  filename: string;
  format: "pdf" | "csv";
  /** When this export was made (ISO). */
  at: string;
  download_url: string;
  /** Set once the link has been revoked. */
  link_revoked_at: string | null;
}

/**
 * Exports made on this screen, with Revoke link for the report link an export carries (STORY-180).
 * Revoking needs `agency:branding` (owner/admin): without it the action is not rendered at all.
 */
export function RecentExports({ exports, canRevoke, tz, onRevoke }: { exports: RecentExport[]; canRevoke: boolean; tz: string; onRevoke: (e: RecentExport) => void }) {
  const [confirming, setConfirming] = useState<RecentExport | null>(null);
  if (exports.length === 0) return null;
  return (
    <section aria-labelledby="rx-h" className="overflow-hidden rounded-xl border border-line bg-surface">
      <h2 id="rx-h" className="border-b border-line bg-canvas px-4 py-3 font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
        Recent exports
      </h2>
      <ul className="divide-y divide-line text-xs/inherit">
        {exports.map((x) => (
          <li key={x.export_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-fg">{x.filename}</span>
            <span className="tnum font-mono text-fg-2">{fmtDateTime(x.at, tz)}</span>
            {x.link_revoked_at ? (
              <span className="text-fg-2">
                <Icon name="x" size={12} /> Revoked {fmtDateTime(x.link_revoked_at, tz)}
              </span>
            ) : (
              canRevoke && (
                <Button onClick={() => setConfirming(x)} aria-label={`Revoke link for ${x.filename}`}>
                  Revoke link
                </Button>
              )
            )}
          </li>
        ))}
      </ul>
      <Modal open={!!confirming} onOpenChange={(o) => !o && setConfirming(null)} title="Revoke this report link?" description={confirming?.filename}>
        <div className="space-y-3 text-ui">
          <p className="text-fg-2">Anyone who opens the emailed link afterwards sees “This link was revoked.” This can&apos;t be undone. Free.</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirming(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (confirming) onRevoke(confirming);
                setConfirming(null);
              }}
            >
              Revoke link
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
