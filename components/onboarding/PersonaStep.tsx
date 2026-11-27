"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Persona } from "@/lib/api/contract";
import { updateSentimentAlerts } from "@/lib/api/notifications";
import { savePersona } from "@/lib/api/session";
import { clearHeldSentiment, holdSentimentOff } from "@/lib/onboarding/sentiment-choice";
import { useMe, useWorkspaceId } from "@/lib/session";
import { personaDefaults } from "@/lib/persona";
import { qk } from "@/lib/query/keys";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { FormError, OnboardingFrame } from "./Frame";
import { SentimentAlertsField } from "./SentimentAlertsField";

export const QUESTIONS = [
  {
    key: "org_type",
    label: "Who are you tracking for?",
    options: [
      { value: "in_house", label: "Our own brand", hint: "An in-house marketing, SEO or comms team" },
      { value: "agency", label: "Clients", hint: "An agency managing several brands" },
    ],
  },
  {
    key: "volume",
    label: "How many brands will you track?",
    options: [
      { value: "one", label: "One" },
      { value: "2_5", label: "2–5" },
      { value: "6_20", label: "6–20" },
      { value: "gt_20", label: "More than 20" },
    ],
  },
  {
    key: "focus",
    label: "What matters most right now?",
    options: [
      { value: "ecommerce", label: "Products and pricing in answers" },
      { value: "technical_seo", label: "Whether AI crawlers can read our site" },
      { value: "corporate_pr", label: "How answers describe our reputation" },
      { value: "mixed", label: "A bit of everything" },
    ],
  },
] as const;

/** Step 2 — Persona: three single-select questions; answers set visible, reversible defaults. */
export function PersonaStep() {
  const router = useRouter();
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Pick<Persona, "org_type" | "volume" | "focus">>({ org_type: null, volume: null, focus: null });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** On is the default for every member (decision 96a: null means on), so only an "off" is ever written. */
  const [sentiment, setSentiment] = useState(true);
  const activeWs = useWorkspaceId();
  const me = useMe();
  const defaults = personaDefaults({ ...answers, skipped: false });

  const save = async (skipped: boolean) => {
    setBusy(true);
    setError(null);
    const persona: Persona = skipped ? { org_type: null, volume: null, focus: null, skipped: true } : { ...answers, skipped: false };
    const r = await savePersona(persona);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    // The sentiment-alerts setting belongs to a member of a workspace. With one already, write it now; with none (a new account) hold an "off" for the workspace step.
    if (!sentiment) {
      // The account may still be loading if the person answered quickly: wait for it rather than refuse.
      const known = me.data ?? (await me.refetch()).data;
      const userId = known?.user.user_id ?? null;
      const activeWs = known?.active_workspace_id ?? null;
      if (activeWs) {
        const w = await updateSentimentAlerts(activeWs, false);
        if (!w.ok) return setError(`Your answers were saved, but your sentiment-alerts choice was not: ${w.error.message}. You can turn it off in Settings › Preferences.`);
      } else if (userId) holdSentimentOff(userId);
      else return setError("Your answers were saved, but your sentiment-alerts choice could not be kept for the next step. You can turn it off in Settings › Preferences.");
    } else clearHeldSentiment();
    qc.invalidateQueries({ queryKey: qk.me() });
    router.push("/onboarding/workspace");
  };

  const complete = answers.org_type && answers.volume && answers.focus;

  return (
    <OnboardingFrame step={1} title="Tell us about you" subtitle="Three quick questions. They set a few defaults you can change any time in Settings." wide>
      <div className="space-y-6">
        {QUESTIONS.map((q) => (
          <fieldset key={q.key}>
            <legend className="mb-2 text-ui font-semibold text-fg">{q.label}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {q.options.map((o) => {
                const checked = answers[q.key] === o.value;
                return (
                  <label
                    key={o.value}
                    className={cx("flex cursor-pointer items-start gap-3 rounded-xl border bg-surface p-3", checked ? "border-primary ring-2 ring-primary-soft" : "border-line hover:border-line-strong")}
                  >
                    <input type="radio" name={q.key} value={o.value} checked={checked} onChange={() => setAnswers((a) => ({ ...a, [q.key]: o.value }))} className="mt-0.5 accent-[var(--n-primary)]" />
                    <span>
                      <span className="block text-ui font-medium text-fg">{o.label}</span>
                      {"hint" in o && <span className="block text-xs/inherit text-muted">{o.hint}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}

        <div className="rounded-xl border border-line bg-surface p-4 text-ui">
          <p className="font-semibold text-fg">What this sets</p>
          <ul className="mt-2 space-y-1 text-fg-2">
            <li className="flex items-center gap-2">
              <Icon name={defaults.whiteLabelNav ? "check" : "x"} size={14} className={defaults.whiteLabelNav ? "text-ok" : "text-subtle"} />
              White-label and client reporting in your navigation
            </li>
            <li className="flex items-center gap-2">
              <Icon name="check" size={14} className="text-ok" />
              Projects open on {defaults.projectLandingTab === "aux" ? "AUX (site readiness)" : "Overview"}
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <SentimentAlertsField checked={sentiment} onChange={setSentiment} disabled={busy} note={activeWs ? "This applies to your current workspace." : "This applies to the workspace you create next."} />
        </div>

        <FormError>{error}</FormError>
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => save(true)} disabled={busy}>
            Skip — use mixed defaults
          </Button>
          <Button variant="primary" onClick={() => save(false)} disabled={!complete || busy}>
            Continue
          </Button>
        </div>
      </div>
    </OnboardingFrame>
  );
}
