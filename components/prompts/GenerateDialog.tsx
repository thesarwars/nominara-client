"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { PromptGenerationResult } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { activatePrompts, generateBatch, previewPromptActivation } from "@/lib/api/prompts";
import { requiresConfirmation } from "@/lib/credits/escalation";
import { priceLabel } from "@/lib/credits/schedule";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useWalletSink } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { CoverageHint } from "./CoverageHint";
import { inputCls } from "@/components/onboarding/Frame";
import { ShortfallPanel, type Shortfall } from "@/components/cost/ShortfallPanel";
import { Badge } from "@/components/ui/Badge";
import { CostButton } from "@/components/cost/CostButton";
import { Button } from "@/components/ui/Button";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { useCan } from "@/lib/permissions/useCan";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { usePromptGeneration } from "@/lib/prompts/use-prompt-generation";
import { activationFailure } from "./activation";
import { GenerationStatus } from "./GenerationStatus";

type Variant = PromptGenerationResult["variants"][number];

/** Breadth first: one per archetype family before any second pick (FR-CRD-07). */
export function preselect(variants: Variant[], slots: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of variants) {
    if (out.length < slots && !seen.has(v.intent_archetype)) {
      out.push(v.prompt_id);
      seen.add(v.intent_archetype);
    }
  }
  for (const v of variants) if (out.length < slots && !out.includes(v.prompt_id)) out.push(v.prompt_id);
  return out;
}

/**
 * Generate → review → activate (FR-PA-03a, plans §10; STORY-046). Generating and rejecting are free.
 * Activation is priced by the server: the quote (POST /prompts/activate/preview) is shown on the control
 * before the click, echoed back as X-Nominara-Confirmed-Credits when above 0, and a 409 price_changed
 * re-quotes and waits for a new click — it is never retried with the new number on its own.
 */
export function GenerateDialog({
  open,
  onOpenChange,
  ws,
  projectId,
  slots,
  cap,
  available,
  slug,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ws: string;
  projectId: string;
  slots: number;
  cap: number;
  available: number;
  slug?: string;
}) {
  const qc = useQueryClient();
  const write = useCan("prompt:write", { projectId });
  const sink = useWalletSink(ws);
  const push = useToasts((s) => s.push);
  const [hint, setHint] = useState("");
  const gen = usePromptGeneration(ws);
  const batch: PromptGenerationResult | null = gen.state.phase === "succeeded" ? gen.state.result : null;
  /** The pass whose candidates are already pre-selected: a finished pass is taken once. */
  const [taken, setTaken] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [priceChanged, setPriceChanged] = useState<{ shown: number; recomputed: number | null } | null>(null);
  const [shortfall, setShortfall] = useState<Shortfall | null>(null);

  const over = picked.length > slots;
  const quote = useQuery({
    queryKey: qk.activationQuote(ws, projectId, picked),
    queryFn: async () => unwrap(await previewPromptActivation(projectId, picked), sink),
    enabled: !!batch && picked.length > 0 && !over,
    staleTime: 0,
    gcTime: 0,
  });
  const q = quote.data;
  const price = q?.credits ?? 0;
  const needsConfirm = useMemo(() => requiresConfirmation({ debit: price, available, zeroProjectTier: false }), [price, available]);

  const reset = () => {
    gen.reset();
    setTaken(null);
    setPicked([]);
    setConfirming(false);
    setError(null);
    setPriceChanged(null);
    setShortfall(null);
  };
  const pick = (next: (x: string[]) => string[]) => {
    setPicked(next);
    setConfirming(false);
    setPriceChanged(null);
    setShortfall(null);
    setError(null);
  };

  // Generating is a background job (decision 95a): the dialog asks, follows the pass, and takes its `result` once it succeeds.
  const generate = () => {
    setError(null);
    return gen.start(projectId, async () => {
      const r = await generateBatch(projectId, hint || undefined);
      if (r.wallet) sink(r.wallet);
      return r;
    });
  };
  if (batch && batch.generation_batch_id !== taken) {
    setTaken(batch.generation_batch_id);
    setPicked(preselect(batch.variants, slots));
  }
  useEffect(() => {
    if (batch) qc.invalidateQueries({ queryKey: qk.prompts(ws, projectId) });
    // Once per finished pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch?.generation_batch_id]);

  const activate = async () => {
    if (!q) return;
    if ((needsConfirm || priceChanged) && !confirming) return setConfirming(true);
    const shown = q.credits;
    setBusy(true);
    setError(null);
    const r = await activatePrompts(projectId, picked, shown);
    setBusy(false);
    if (r.wallet) sink(r.wallet);
    if (!r.ok) {
      setConfirming(false);
      const f = activationFailure(r.error, shown);
      if (f.kind === "price_changed") {
        setPriceChanged({ shown, recomputed: f.recomputed });
        setConfirming(true); // the new figure is shown first, and a fresh click is what spends it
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
    push({ title: `${r.data.summary.activated} prompts activated`, body: `${priceLabel(r.data.credits_charged)}. They join the next scheduled scan.` });
    reset();
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title="Generate prompts"
      description="15 buyer-style prompts per batch, one per intent archetype. Generating and discarding are free."
      wide
    >
      {!batch ? (
        <div className="space-y-4">
          <label className="block text-ui font-medium text-fg-2" htmlFor="gen-hint">
            Topic hint (optional)
          </label>
          <input id="gen-hint" className={inputCls} value={hint} onChange={(e) => setHint(e.target.value)} placeholder="lead management" />
          {gen.state.phase === "idle" ? null : <GenerationStatus state={gen.state} subject="your prompts" rows={5} onRetry={() => void generate()} onCheckAgain={gen.checkAgain} />}
          <div className="flex justify-end gap-2">
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void generate()} disabled={gen.state.phase === "starting" || gen.state.phase === "generating" || !write.allowed} aria-describedby={reasonId(write, "gen-perm-reason")}>
              <Icon name="spark" size={14} /> Generate 15 prompts — free
            </Button>
            <PermissionReason id="gen-perm-reason" can={write} className="self-center" />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-ui text-fg-2">
            This batch generated {batch.variants.length} conversational prompts. You have <span className="font-semibold text-fg">{slots}</span> of {cap} slots left.{" "}
            {slots > 0 ? `We've pre-selected ${Math.min(slots, batch.variants.length)} that keep the widest buyer-intent coverage.` : "Free up slots before activating any."}
          </p>
          <CoverageHint coverage={batch.coverage} slug={slug} />
          <div className="flex items-center gap-2">
            <Badge tone="info">
              coverage {picked.length} activated / {batch.variants.length} generated
            </Badge>
            <span className="text-xs/inherit text-muted">Prompts you don't activate are kept as candidates — never deleted.</span>
          </div>
          <ul className="max-h-[42vh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {batch.variants.map((v) => (
              <li key={v.prompt_id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-ui hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={picked.includes(v.prompt_id)}
                    onChange={(e) => pick((x) => (e.target.checked ? [...x, v.prompt_id] : x.filter((y) => y !== v.prompt_id)))}
                  />
                  <span className="flex-1 text-fg">{v.text}</span>
                  <span className="text-2xs text-muted">
                    {v.intent_archetype.replace(/_/g, " ")} · {v.funnel_stage}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {priceChanged && (
            <p role="alert" className="rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
              The price changed{priceChanged.recomputed !== null ? ` from ${priceLabel(priceChanged.shown)} to ${priceLabel(priceChanged.recomputed)}` : ""}. Review it before confirming.
            </p>
          )}
          {q && (
            <p className="tnum text-xs/inherit text-fg-2" data-testid="activation-split">
              {fmtInt(q.prompts.free)} free · {fmtInt(q.prompts.charged)} charged{q.prompts.already_active > 0 ? ` · ${fmtInt(q.prompts.already_active)} already active` : ""} — total {priceLabel(q.credits)}
            </p>
          )}
          {confirming && q && !shortfall && (
            <p role="alert" className="rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
              Activate {picked.length} prompts for {priceLabel(price)}? Wallet {fmtInt(available)} → {fmtInt(Math.max(0, available - price))}. Scheduled tracking of them is then included at 0 credits.
            </p>
          )}
          {over && <p className="text-ui text-critical">You picked {picked.length}, but only {slots} slots are left.</p>}
          {quote.isError && !over && (
            <p role="alert" className="text-ui text-critical">
              We couldn’t get the exact price, so nothing can be activated yet.{" "}
              <button type="button" className="font-medium underline" onClick={() => void quote.refetch()}>
                Retry
              </button>
            </p>
          )}
          {error && <p role="alert" className="text-ui text-critical">{error}</p>}
          {shortfall ? (
            <ShortfallPanel shortfall={shortfall} onClose={() => setShortfall(null)} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-3 text-xs/inherit">
                <button type="button" onClick={() => onOpenChange(false)} className="font-medium text-primary-ink hover:underline">
                  Free up slots
                </button>
                <Link href="/settings/billing?addon=extra_project" className="font-medium text-primary-ink hover:underline">
                  Add a project
                </Link>
                <Link href="/settings/plan" className="font-medium text-primary-ink hover:underline">
                  Upgrade
                </Link>
              </div>
              <PermissionReason id="act-perm-reason" can={write} className="self-center" />
              <CostButton variant="primary" credits={price} separator=" — " icon={false} busy={!q && picked.length > 0 && !over ? "Getting the exact price…" : undefined} onClick={activate} disabled={!write.allowed || busy || picked.length === 0 || over || !q || quote.isFetching} aria-describedby={reasonId(write, "act-perm-reason")}>
                {`${confirming ? "Confirm — " : "Activate "}${picked.length}`}
              </CostButton>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
