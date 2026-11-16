"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { previewPromptActivation, updatePrompt } from "@/lib/api/prompts";
import { priceLabel } from "@/lib/credits/schedule";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useWalletSink } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { ShortfallPanel, type Shortfall } from "@/components/cost/ShortfallPanel";
import { CostButton } from "@/components/cost/CostButton";
import { Button } from "@/components/ui/Button";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { useCan } from "@/lib/permissions/useCan";
import { Modal } from "@/components/ui/Overlay";
import { activationFailure } from "./activation";

/**
 * Reactivating an archived prompt is an activation, so it is priced like one (STORY-046): the exact figure is
 * quoted (free, or N credits) before the click and echoed as X-Nominara-Confirmed-Credits when above 0. A 409
 * price_changed shows the new figure and needs a new click; a 402 becomes the purchase step.
 */
export function ReactivateDialog({ ws, projectId, prompt, onClose }: { ws: string; projectId: string; prompt: { id: string; text: string } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useCan("prompt:write", { projectId });
  const sink = useWalletSink(ws);
  const push = useToasts((s) => s.push);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [priceChanged, setPriceChanged] = useState<{ shown: number; recomputed: number | null } | null>(null);
  const [shortfall, setShortfall] = useState<Shortfall | null>(null);

  const quote = useQuery({
    queryKey: qk.activationQuote(ws, projectId, prompt ? [prompt.id] : []),
    queryFn: async () => unwrap(await previewPromptActivation(projectId, [prompt!.id]), sink),
    enabled: !!prompt,
    staleTime: 0,
    gcTime: 0,
  });
  const q = quote.data;

  const close = () => {
    setError(null);
    setPriceChanged(null);
    setShortfall(null);
    onClose();
  };

  const confirm = async () => {
    if (!prompt || !q) return;
    const shown = q.credits;
    setBusy(true);
    setError(null);
    const r = await updatePrompt(prompt.id, { status: "active" }, shown);
    setBusy(false);
    if (r.wallet) sink(r.wallet);
    if (!r.ok) {
      const f = activationFailure(r.error, shown);
      if (f.kind === "price_changed") {
        setPriceChanged({ shown, recomputed: f.recomputed });
        void quote.refetch();
        return;
      }
      if (f.kind === "shortfall") return setShortfall(f.shortfall);
      if (f.kind === "superseded") qc.invalidateQueries({ queryKey: qk.prompts(ws, projectId) });
      return setError(f.message);
    }
    qc.invalidateQueries({ queryKey: qk.prompts(ws, projectId) });
    qc.invalidateQueries({ queryKey: qk.matrix(ws, projectId) });
    qc.invalidateQueries({ queryKey: qk.projects(ws) });
    qc.invalidateQueries({ queryKey: qk.wallet(ws) });
    push({ title: "Prompt reactivated", body: `${priceLabel(q.credits)}. It joins the next scheduled scan.` });
    close();
  };

  return (
    <Modal open={!!prompt} onOpenChange={(o) => !o && close()} title="Reactivate this prompt?" description={prompt ? `“${prompt.text}”` : undefined}>
      {shortfall ? (
        <ShortfallPanel shortfall={shortfall} onClose={close} />
      ) : (
        <div className="space-y-3 text-ui">
          {priceChanged && (
            <p role="alert" className="rounded-md bg-warn-bg px-3 py-2 text-warn">
              The price changed{priceChanged.recomputed !== null ? ` from ${priceLabel(priceChanged.shown)} to ${priceLabel(priceChanged.recomputed)}` : ""}. Review it before confirming.
            </p>
          )}
          {quote.isError ? (
            <p role="alert" className="text-critical">
              We couldn’t get the exact price, so nothing can be reactivated yet.{" "}
              <button type="button" className="font-medium underline" onClick={() => void quote.refetch()}>
                Retry
              </button>
            </p>
          ) : !q ? (
            <p className="text-muted">Getting the exact price…</p>
          ) : (
            <p className="tnum text-fg-2" data-testid="reactivate-price">
              Price: <span className="font-medium text-fg">{priceLabel(q.credits)}</span> — {fmtInt(q.prompts.free)} free · {fmtInt(q.prompts.charged)} charged. Scheduled tracking of it is then included at 0 credits.
            </p>
          )}
          {error && (
            <p role="alert" className="text-critical">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={close}>Cancel</Button>
            <PermissionReason id="react-perm-reason" can={write} className="self-center" />
            <CostButton variant="primary" credits={q ? q.credits : null} separator=" — " icon={false} unpriced="…" disabled={!write.allowed || busy || !q || quote.isFetching} onClick={confirm} aria-describedby={reasonId(write, "react-perm-reason")}>
              Confirm
            </CostButton>
          </div>
        </div>
      )}
    </Modal>
  );
}
