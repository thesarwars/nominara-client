"use client";

import Link from "next/link";
import type { SchemaUrlResult, SchemaUrlUnreachableReason, ToolRunDetail } from "@/lib/api/pending";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";

/** Why the page could not be read, in plain words (the API sends a short code only). */
const UNREACHABLE: Record<SchemaUrlUnreachableReason, string> = {
  refused: "The site refused the request.",
  unreachable: "The page could not be reached.",
  http_error: "The page answered with an error.",
  not_html: "The address did not return a web page.",
};

/** The run's own error codes (nominara-api src/lib/queue/handlers/schema-builder-url.handler.ts). */
const JOB_FAILED = "schema_builder_job_failed";

export const URL_CHECK_COPY = {
  checking: "Checking the page… this usually takes a few seconds. It is saved to your tool history as it runs.",
  notChecked: "Nothing was checked, and this does not mean the page is fine.",
  failedItself: "The check itself failed, so nothing was checked. Nothing was charged. Try again in a moment.",
  truncated: "The page was cut at the size limit, so structured data after the cut was never seen. A finding that something is missing may be an artefact of the cut.",
  scope: "One page only: the structured data of the page that was fetched, judged by the same rules as the AUX audit. Free, and not scored into any project.",
} as const;

/**
 * A URL-mode Schema Builder run, in words (STORY-083 AC5): pending, checked (findings with their parse position, whether the page was truncated, how many
 * rules ran, how many findings were left out) or unreachable. "Could not look" is never shown as "found nothing wrong", and a free run says nothing is charged.
 */
export function SchemaUrlResultView({ result, status, errorCode, runId }: { result: SchemaUrlResult; status: ToolRunDetail["status"]; errorCode: string | null; runId: string }) {
  if (result.state === "pending") {
    return (
      <div role="status" className="space-y-2" aria-live="polite">
        <p className="text-ui text-fg-2">{URL_CHECK_COPY.checking}</p>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-3/4" />
      </div>
    );
  }
  if (result.state === "unreachable") {
    return (
      <div role="status" className="space-y-1 rounded-md border border-line px-3 py-2 text-ui">
        <p className="inline-flex items-center gap-1.5 font-medium text-critical">
          <Icon name="alert" size={14} /> {errorCode === JOB_FAILED ? "The check failed" : "The page could not be checked"}
        </p>
        <p className="text-fg-2">{errorCode === JOB_FAILED ? URL_CHECK_COPY.failedItself : `${UNREACHABLE[result.reason]} ${URL_CHECK_COPY.notChecked}`}</p>
        {errorCode !== JOB_FAILED && <p className="text-xs/inherit text-muted">Nothing was charged.</p>}
        {status === "failed" && <HistoryLink runId={runId} />}
      </div>
    );
  }
  return (
    <div role="status" className="space-y-3">
      <p className="text-ui text-fg-2">{URL_CHECK_COPY.scope}</p>
      {result.page_truncated && (
        <p className="flex items-start gap-1.5 rounded-md border border-warn-bg bg-warn-bg px-3 py-2 text-ui text-warn">
          <Icon name="alert" size={14} className="mt-0.5 shrink-0" /> {URL_CHECK_COPY.truncated}
        </p>
      )}
      {result.rules_evaluated === 0 ? (
        <p className="text-ui text-fg-2">No rules ran on this page, so this is not a finding that it is fine.</p>
      ) : result.findings.length === 0 ? (
        <p className="flex items-center gap-1.5 text-ui text-ok">
          <Icon name="check" size={13} /> No structured-data problems were found in the part of the page that was read.
        </p>
      ) : (
        <ul className="space-y-2">
          {result.findings.map((f, i) => (
            <li key={`${f.rule_code}-${i}`} className="rounded-md border border-line px-3 py-2 text-ui">
              <p className="font-medium text-fg">{f.consequence}</p>
              <p className="text-xs/inherit text-muted">
                {f.severity} · {f.rule_code}
                {f.field ? ` · ${f.field}` : ""}
                {f.position ? ` · line ${f.position.line}, column ${f.position.column}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {result.findings_omitted > 0 && <p className="text-xs/inherit text-muted">{result.findings_omitted} more finding{result.findings_omitted === 1 ? " is" : "s are"} not shown.</p>}
      <p className="text-xs/inherit text-muted">{result.rules_evaluated > 0 ? `${result.rules_evaluated} rules ran against ${result.vocab_version}.` : `Judged against ${result.vocab_version}.`}</p>
      <HistoryLink runId={runId} />
    </div>
  );
}

function HistoryLink({ runId }: { runId: string }) {
  return (
    <p className="text-xs/inherit text-muted">
      This check is in your <Link href={`/tools/runs/${runId}`} className="underline">tool history</Link>; re-opening it is free.
    </p>
  );
}
