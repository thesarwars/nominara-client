import { notFound } from "next/navigation";
import { DATA_SOURCE } from "@/lib/env";
import { GrowthMapChart } from "@/lib/charts/GrowthMapChart";
import { GROWTH_MAP_VISUAL_FIXTURE } from "./fixture";

/**
 * DEMO ONLY — STORY-066 scenario 5's visual-regression fixture (e2e/growth-map-visual.spec.ts). The real
 * GrowthMapChart over a FIXED payload, so the screenshot baseline does not move with the clock the way the overview's
 * demo data does. 404 outside demo mode, like app/api/demo/*; the portal build never compiles it (`*.portal.tsx` only).
 */
export const dynamic = "force-dynamic";

export default function GrowthMapVisualFixture() {
  if (DATA_SOURCE !== "demo") notFound();
  return (
    <main className="bg-canvas p-6">
      <div data-testid="growth-map-visual" className="w-[960px] rounded-lg border border-line bg-surface p-4">
        <GrowthMapChart data={GROWTH_MAP_VISUAL_FIXTURE} describedBy="gm-visual-desc" timeZone={GROWTH_MAP_VISUAL_FIXTURE.timeframe.timezone} />
        <p id="gm-visual-desc" className="sr-only">
          Fixture: thirty days with a two-day gap.
        </p>
      </div>
    </main>
  );
}
