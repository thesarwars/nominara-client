"use client";

import Link from "next/link";
import type { PromptGenerationResult } from "@/lib/api/contract";
import { coverageHint } from "@/lib/prompts/coverage-hint";

/** Decision 112(b): after a pass, say which question types it could not cover and what to add. Links only where the input is set today. */
export function CoverageHint({ coverage, slug }: { coverage: PromptGenerationResult["coverage"] | undefined; slug?: string }) {
  const hint = coverageHint(coverage);
  if (!hint) return null;
  return (
    <p role="note" data-testid="coverage-hint" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-ui text-fg-2">
      {hint.text}
      {slug && hint.needs.includes("competitors") ? (
        <>
          {" "}
          <Link href={`/p/${slug}/competitors`} className="font-medium text-primary-ink hover:underline">
            Add competitors
          </Link>
        </>
      ) : null}
      {slug && hint.needs.includes("category") ? (
        <>
          {" "}
          <Link href={`/p/${slug}/overview`} className="font-medium text-primary-ink hover:underline">
            Set the category
          </Link>
        </>
      ) : null}
    </p>
  );
}
