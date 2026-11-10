"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { getNotificationPreferences, updateSentimentAlerts } from "@/lib/api/notifications";
import { qk } from "@/lib/query/keys";
import { useWorkspaceId } from "@/lib/session";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { useToasts } from "@/components/feedback/toast";
import { Section } from "./SettingsShell";
import { SentimentAlertsField } from "@/components/onboarding/SentimentAlertsField";

/** Settings > Preferences: the member's own sentiment-alerts setting (STORY-195 AC5, decision 96a). Read from the server, written alone, and said to affect only them. */
export function SentimentAlertsSettings() {
  const ws = useWorkspaceId();
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const key = ws ?? "";
  const prefs = useQuery({ queryKey: qk.notificationPreferences(key), queryFn: async () => unwrap(await getNotificationPreferences(key)), enabled: ws !== null });
  /** What the box shows while a write is in flight: the choice just made, so it answers the click at once. A failure puts the server's value back. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const save = useMutation({
    mutationFn: async (enabled: boolean) => unwrap(await updateSentimentAlerts(key, enabled)),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notificationPreferences(key) }),
    onSettled: () => setChosen(null),
    onError: (e: Error) => push({ title: "Couldn’t save your alert setting", body: e.message, tone: "critical" }),
  });

  return (
    <Section title="Alerts" subtitle="Your own alert settings in this workspace.">
      {prefs.isLoading || ws === null ? (
        <Skeleton className="h-16 w-full" />
      ) : prefs.isError ? (
        // Without the saved value a toggle would show a guess: error and retry, no control.
        <ErrorState message="We couldn’t load your alert settings." onRetry={() => void prefs.refetch()} />
      ) : (
        <div className="space-y-2">
          <SentimentAlertsField
            checked={chosen ?? prefs.data!.sentiment_alerts}
            onChange={(on) => {
              setChosen(on);
              save.mutate(on);
            }}
            disabled={save.isPending}
          />
          {save.isError && (
            <p role="alert" className="text-ui text-critical">
              Couldn’t save that: {save.error instanceof Error ? save.error.message : "try again"}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
