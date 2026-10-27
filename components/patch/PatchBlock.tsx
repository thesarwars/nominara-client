"use client";

import { useState } from "react";
import type { Patch } from "@/lib/api/pending";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

const KIND: Record<Patch["kind"], string> = { robots: "robots.txt directive", jsonld: "JSON-LD block", markdown: "Markdown structure", html_fragment: "HTML fragment", llms_txt: "llms.txt file" };

/**
 * A copy-ready patch (FR-AP-UI-06, aux-and-geo-analysis §5): the content, why, the precondition
 * hash and a review warning when it touches a verifiable claim — copying it then needs an explicit
 * acknowledgement (integrations-and-sharing §1). There is no deploy control in v1.
 */
export function PatchBlock({ patch }: { patch: Patch }) {
  const push = useToasts((s) => s.push);
  const [ack, setAck] = useState(false);
  const blocked = patch.requires_human_review && !ack;
  const copy = () =>
    navigator.clipboard?.writeText(patch.content).then(
      () => push({ title: "Patch copied", body: `Apply it to ${patch.target}.` }),
      () => push({ title: "Copy failed", body: "Select the text and copy it by hand.", tone: "critical" }),
    );
  return (
    <div className="space-y-2 rounded-md border border-line bg-surface-2 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs/inherit">
        <span className="font-medium text-fg">{KIND[patch.kind]}</span>
        <span className="truncate text-muted">→ {patch.target}</span>
        <Button size="sm" className="ml-auto h-7 px-2 text-xs/inherit" onClick={copy} disabled={blocked} title={blocked ? "Confirm the values first" : undefined}>
          <Icon name="copy" size={12} /> Copy patch
        </Button>
      </div>
      {patch.requires_human_review && (
        <div className="space-y-1">
          <p className="flex items-start gap-1.5 text-xs/inherit text-warn">
            <Icon name="alert" size={13} className="mt-0.5" /> {patch.review_reason ?? "Confirm the values are accurate before publishing."}
          </p>
          <label className="flex items-center gap-2 text-xs/inherit text-fg">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="size-3.5 accent-[var(--n-primary)]" />
            I&apos;ve checked these values are accurate and current
          </label>
        </div>
      )}
      <pre className="max-h-64 overflow-auto rounded border border-line bg-surface p-2 font-mono text-xs/inherit leading-relaxed text-fg">{patch.content}</pre>
      {patch.explanation && <p className="text-xs/inherit text-fg-2">{patch.explanation}</p>}
      <p className="text-2xs text-muted">
        Produced against <code className="font-mono">{patch.content_before_hash}</code>
        {patch.page_matches === false ? " — your page has changed since; rebuild before applying." : patch.page_matches ? " — your page still matches." : "."} Apply it on your site; Nominara never deploys.
      </p>
    </div>
  );
}
