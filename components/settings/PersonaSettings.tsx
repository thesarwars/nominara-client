"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Persona } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { savePersona } from "@/lib/api/session";
import { personaDefaults } from "@/lib/persona";
import { qk } from "@/lib/query/keys";
import { useMe } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { QUESTIONS } from "@/components/onboarding/PersonaStep";
import { Button } from "@/components/ui/Button";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Section } from "./SettingsShell";
import { SentimentAlertsSettings } from "./SentimentAlertsSettings";

type Answers = Pick<Persona, "org_type" | "volume" | "focus">;
const MIXED: Persona = { org_type: null, volume: null, focus: null, skipped: true };

/** Preferences (STORY-088, FR-ONB-02): the defaults the onboarding persona set are shown in full and can be changed or reset here. */
export function PersonaSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const me = useMe();
  const [draft, setDraft] = useState<Answers | null>(null);
  const saved = me.data?.persona ?? null;
  const answers: Answers = draft ?? { org_type: saved?.org_type ?? null, volume: saved?.volume ?? null, focus: saved?.focus ?? null };
  const complete = !!(answers.org_type && answers.volume && answers.focus);
  const shown = draft ? personaDefaults({ ...answers, skipped: false }) : personaDefaults(saved);

  const save = useMutation({
    mutationFn: async (persona: Persona) => unwrap(await savePersona(persona)),
    onSuccess: () => {
      setDraft(null);
      qc.invalidateQueries({ queryKey: qk.me() });
      push({ title: "Defaults saved" });
    },
    onError: (e: Error) => push({ title: "Couldn't save your defaults", body: e.message, tone: "critical" }),
  });

  if (me.isLoading) return <Skeleton className="h-64 w-full" />;
  // Without the saved persona the form would be empty and "Save defaults" would overwrite it: show the error, offer no save.
  if (me.isError) return <ErrorState message="We couldn't load your defaults." onRetry={() => me.refetch()} />;

  return (
    <>
      <Section title="Defaults from your onboarding answers" subtitle="Nothing here is permanent. Change an answer and save, or reset to the mixed defaults.">
        <div className="space-y-5">
          {QUESTIONS.map((q) => (
            <fieldset key={q.key}>
              <legend className="mb-1.5 text-ui font-medium text-fg">{q.label}</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {q.options.map((o) => (
                  <label key={o.value} className="inline-flex items-center gap-2 text-ui text-fg-2">
                    <input type="radio" name={q.key} value={o.value} checked={answers[q.key] === o.value} onChange={() => setDraft({ ...answers, [q.key]: o.value })} />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <ul className="space-y-1 rounded-md border border-line bg-surface-2 p-3 text-ui text-fg-2" aria-label="What these answers set">
            <li>White-label and client reporting in your navigation: {shown.whiteLabelNav ? "on" : "off"}</li>
            <li>Projects open on: {shown.projectLandingTab === "aux" ? "AUX (site readiness)" : "Overview"}</li>
          </ul>
          <div className="flex items-center justify-between">
            <Button variant="ghost" onClick={() => save.mutate(MIXED)} disabled={save.isPending}>
              Reset to mixed defaults
            </Button>
            <Button variant="primary" onClick={() => save.mutate({ ...answers, skipped: false })} disabled={!draft || !complete || save.isPending}>
              Save defaults
            </Button>
          </div>
        </div>
      </Section>
    <SentimentAlertsSettings />
    </>
  );
}
