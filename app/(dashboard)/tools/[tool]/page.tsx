import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuxAuditTool } from "@/components/tools/AuxAuditTool";
import { CompareRuns } from "@/components/tools/CompareRuns";
import { CompetitorFinder } from "@/components/tools/CompetitorFinder";
import { PromptResearch } from "@/components/tools/PromptResearch";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import { VisibilityScan } from "@/components/tools/VisibilityScan";

const TOOLS = {
  "visibility-scan": { title: "Visibility Scan", C: VisibilityScan },
  "prompt-research": { title: "Prompt Research", C: PromptResearch },
  "competitor-finder": { title: "Competitor Finder", C: CompetitorFinder },
  "aux-audit": { title: "AUX Audit", C: AuxAuditTool },
  "schema-builder": { title: "Schema Builder", C: SchemaBuilder },
  "compare-runs": { title: "Compare Runs", C: CompareRuns },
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
      <t.C />
    </Suspense>
  );
}
