import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DemoDataBadge } from "@/components/ui/DemoDataBadge";
import { AuxAuditTool } from "@/components/tools/AuxAuditTool";
import { CompareRuns } from "@/components/tools/CompareRuns";
import { CompetitorFinder } from "@/components/tools/CompetitorFinder";
import { PromptResearch } from "@/components/tools/PromptResearch";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import { VisibilityScan } from "@/components/tools/VisibilityScan";

/** `route`: the API route a tool runs on while it is still on the demo allow-list (lib/api/demo-served.ts); none when the API serves it. */
const TOOLS = {
  "visibility-scan": { title: "Visibility Scan", C: VisibilityScan, route: ["POST", "/v1/tools/visibility-scan"] },
  "prompt-research": { title: "Prompt Research", C: PromptResearch, route: ["POST", "/v1/tools/prompt-research/discover"] },
  "competitor-finder": { title: "Competitor Finder", C: CompetitorFinder, route: ["POST", "/v1/tools/competitor-finder"] },
  "aux-audit": { title: "AUX Audit", C: AuxAuditTool, route: ["POST", "/v1/tools/aux-audit"] },
  "schema-builder": { title: "Schema Builder", C: SchemaBuilder, route: ["POST", "/v1/tools/schema-builder"] },
  "compare-runs": { title: "Compare Runs", C: CompareRuns, route: ["POST", "/v1/tools/compare-runs"] },
} as const;

export async function generateMetadata({ params }: { params: Promise<{ tool: string }> }) {
  const t = TOOLS[(await params).tool as keyof typeof TOOLS];
  return { title: t?.title ?? "Tools" };
}

export default async function ToolPage({ params }: { params: Promise<{ tool: string }> }) {
  const t = TOOLS[(await params).tool as keyof typeof TOOLS];
  if (!t) notFound();
  return (
    <Suspense>
      {t.route && (
        <div className="mx-auto w-full max-w-[1600px] px-6 pt-4">
          <DemoDataBadge listed={t.route} />
        </div>
      )}
      <t.C />
    </Suspense>
  );
}
