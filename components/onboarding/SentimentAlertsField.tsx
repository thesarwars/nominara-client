import { SENTIMENT_ALERTS_COPY } from "@/lib/onboarding/sentiment-choice";

/** The sentiment-alerts checkbox with its two plain sentences: what it does, and that it only affects the person choosing (decision 96a). Controlled. */
export function SentimentAlertsField({ checked, onChange, disabled, note }: { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; note?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-ui">
      <input type="checkbox" className="mt-0.5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block font-medium text-fg">{SENTIMENT_ALERTS_COPY.label}</span>
        <span className="block text-fg-2">{SENTIMENT_ALERTS_COPY.what}</span>
        <span className="block text-xs/inherit text-muted">{SENTIMENT_ALERTS_COPY.onlyYou}</span>
        {note && <span className="mt-2 block text-xs/inherit text-muted">{note}</span>}
      </span>
    </label>
  );
}
