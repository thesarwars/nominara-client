import { isDemoData } from "@/lib/api/errors";
import { isDemoListed } from "@/lib/api/demo-served";
import { DATA_SOURCE } from "@/lib/env";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { Icon } from "./Icon";

/**
 * NEW-A-16: marks a screen whose data the demo backend produced while the app runs against the real
 * API. Glyph plus words, never colour alone. Two ways to ask, both resolved from the single allow-list:
 *  - `data`: what the screen fetched (the response was flagged demo, see unwrap);
 *  - `listed`: [method, path template] for a screen that renders before any data exists (a tool form).
 * Pure demo mode shows nothing: there the whole app is the demo.
 */
export function DemoDataBadge({ data, listed }: { data?: unknown; listed?: readonly [method: string, template: string] }) {
  const demo = isDemoData(data) || (!!listed && DATA_SOURCE === "api" && isDemoListed(listed[0], listed[1]));
  if (!demo) return null;
  return (
    <span title={METRIC_COPY.data_source_demo} data-demo-data className="inline-flex items-center gap-1 rounded-sm border border-accent-line bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-accent uppercase">
      <Icon name="dot" size={6} />
      Demo data
    </span>
  );
}
