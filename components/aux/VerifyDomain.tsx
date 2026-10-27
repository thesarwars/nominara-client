"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { VerificationMethod, VerificationState } from "@/lib/api/contract";
import { checkDomainVerification, getDomainVerification, startDomainVerification } from "@/lib/api/aux";
import { unwrap } from "@/lib/api/errors";
import { fmtDateTime } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { cx } from "@/components/ui/cx";

const METHODS: { key: VerificationMethod; label: string }[] = [
  { key: "dns_txt", label: "DNS TXT record" },
  { key: "well_known_file", label: "File on your site" },
  { key: "meta_tag", label: "Meta tag" },
];

const FAILURE: Record<NonNullable<VerificationState["failure_reason"]>, string> = {
  record_absent: "We couldn't find the TXT record yet. DNS can take up to an hour.",
  record_present_but_wrong: "A TXT record exists but its value doesn't match.",
  file_absent: "The file wasn't found at that address.",
  file_redirected: "The file redirected. It must return 200 directly.",
  file_wrong_content: "The file exists but its content doesn't match.",
  tag_absent: "The meta tag wasn't found on the home page.",
  tag_wrong_value: "The meta tag exists but its value doesn't match.",
  dns_lookup_failed: "The DNS lookup failed. Try again in a few minutes.",
  fetch_refused: "Your site refused the request.",
};

/**
 * Domain verification (contract: /projects/{id}/domain-verification). Verification controls an
 * audit's SCOPE, never its price; until it succeeds, audits cover the public surface only.
 */
export function VerifyDomain({ open, onOpenChange, projectId, ws, tz }: { open: boolean; onOpenChange: (o: boolean) => void; projectId: string; ws: string; tz: string }) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<VerificationMethod>("dns_txt");
  const status = useQuery({ queryKey: qk.verification(ws, projectId), queryFn: async () => unwrap(await getDomainVerification(projectId)), enabled: open });
  const state = status.data?.methods.find((m) => m.method === method) ?? null;
  const refresh = () => qc.invalidateQueries({ queryKey: qk.verification(ws, projectId) });
  const start = useMutation({ mutationFn: async () => unwrap(await startDomainVerification(projectId, method)), onSuccess: refresh });
  const check = useMutation({
    mutationFn: async () => unwrap(await checkDomainVerification(projectId, method)),
    onSuccess: (r) => {
      refresh();
      if (r.verified) {
        qc.invalidateQueries({ queryKey: qk.auxAudit(ws, projectId) });
      }
    },
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Verify your domain" description={status.data ? `Prove you control ${status.data.domain} so audits can run at full scope.` : undefined}>
      {status.data?.verified ? (
        <div className="space-y-3 text-ui">
          <p className="flex items-center gap-2 rounded-md bg-ok-bg px-3 py-2 text-ok">
            <Icon name="check" size={14} /> {status.data.domain} is verified. The next audit runs at full scope — scheduled audits are free.
          </p>
          <div className="flex justify-end">
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4 text-ui">
          <div role="tablist" className="flex gap-1 rounded-md bg-surface-2 p-1">
            {METHODS.map((m) => (
              <button
                key={m.key}
                role="tab"
                type="button"
                aria-selected={method === m.key}
                onClick={() => setMethod(m.key)}
                className={cx("h-8 flex-1 rounded px-2 text-xs/inherit font-medium", method === m.key ? "bg-surface text-fg shadow-sm" : "text-fg-2 hover:text-fg")}
              >
                {m.label}
              </button>
            ))}
          </div>
          {!state ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-fg-2">We&apos;ll give you a one-time value to publish.</p>
              <Button variant="primary" size="sm" onClick={() => start.mutate()} disabled={start.isPending}>
                Get instructions
              </Button>
            </div>
          ) : (
            <>
              <p className="rounded-md border border-line bg-surface-2 px-3 py-2 font-mono text-xs/inherit break-all text-fg">{state.instructions}</p>
              {state.failure_reason && (
                <p role="alert" className="flex items-start gap-1.5 text-xs/inherit text-warn">
                  <Icon name="alert" size={13} className="mt-0.5" /> {FAILURE[state.failure_reason]}
                </p>
              )}
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs/inherit text-muted">{state.last_checked_at ? `Last checked ${fmtDateTime(state.last_checked_at, tz)}` : "Not checked yet"}</span>
                <Button variant="primary" size="sm" onClick={() => check.mutate()} disabled={check.isPending}>
                  {check.isPending ? "Checking…" : "Check now"}
                </Button>
              </div>
            </>
          )}
          <p className="text-2xs text-muted">Verification limits what we may crawl; it never changes what an audit costs.</p>
        </div>
      )}
    </Modal>
  );
}
