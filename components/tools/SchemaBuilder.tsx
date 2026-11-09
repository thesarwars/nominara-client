"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import type { SchemaBuilderBody, SchemaBuilderSaved } from "@/lib/api/contract";
import { saveSchemaFindings } from "@/lib/api/tools";
import { build, buildFindings, check, ENTITY_TYPES, faqIssues, missingRequired, scriptTag, VOCAB_VERSION, type EntityType, type SchemaFinding } from "@/lib/tools/schema";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import { ToolHeader } from "./shared";

const input = "w-full rounded-md border border-line bg-surface px-2.5 text-ui text-fg focus:border-primary focus:outline-none";

const MAX_SAVED_FINDINGS = 50;

/** Findings as the server accepts them: rule, severity, position and field — never the markup, a value from it or a parser message. */
const toSave = (mode: "build" | "check", entity: EntityType | null, findings: SchemaFinding[]): SchemaBuilderBody => ({
  mode,
  entity_type: entity,
  vocab_version: VOCAB_VERSION as SchemaBuilderBody["vocab_version"],
  findings: findings.map((f) => ({ rule_code: f.rule_code, severity: f.severity, position: f.position, field: f.field })),
});

function FindingList({ findings }: { findings: SchemaFinding[] }) {
  return (
    <ul className="space-y-2">
      {findings.map((f, i) => (
        <li key={`${f.rule_code}-${i}`} className="rounded-md border border-line px-3 py-2 text-ui">
          <p className="font-medium text-fg">{f.consequence}</p>
          <p className="text-xs/inherit text-muted">
            {f.rule_code} · {f.detail}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** The explicit Save (decision 78a): sends findings only, free, and says what was and was not kept. */
function SaveFindings({ body }: { body: SchemaBuilderBody }) {
  const qc = useQueryClient();
  const { ws } = useShell();
  const key = useRef<{ body: string; id: string } | null>(null);
  const [saved, setSaved] = useState<{ forBody: string; run: SchemaBuilderSaved } | null>(null);
  const wire = JSON.stringify(body);
  const save = useMutation({
    mutationFn: async () => {
      if (key.current?.body !== wire) key.current = { body: wire, id: `schema-${crypto.randomUUID()}` };
      return unwrap(await saveSchemaFindings(body, key.current.id));
    },
    onSuccess: (run) => {
      setSaved({ forBody: wire, run });
      // A saved run is on the timeline now; the command bar's index follows the list.
      void qc.invalidateQueries({ queryKey: qk.toolRuns(ws ?? "") });
    },
  });
  const tooMany = body.findings.length > MAX_SAVED_FINDINGS;
  const run = saved?.forBody === wire ? saved.run : null;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || tooMany || run !== null} aria-describedby="save-why">
          Save findings — free
        </Button>
        <p id="save-why" className="text-2xs text-muted">
          {tooMany ? `A saved run holds up to ${MAX_SAVED_FINDINGS} findings; this has ${body.findings.length}. Fix some and check again.` : "Sends the findings only to your tool history. The markup stays in this browser."}
        </p>
      </div>
      {save.error instanceof ApiError && <p className="text-ui text-fg-2">{save.error.message}</p>}
      {run && (
        <div className="space-y-1 text-xs/inherit text-fg-2" role="status">
          <p>{run.statement}</p>
          <p>{run.not_tracked_note}</p>
          <p>{run.did_not_check}</p>
          <p>
            Saved to your <Link href={`/tools/runs/${run.id}`} className="underline">tool history</Link>; re-opening it is free.
          </p>
        </div>
      )}
    </div>
  );
}

/** Schema Builder — /tools/schema-builder (FR-TL-04a…e). Always free; Build and Check run in the browser, and only an explicit Save sends anything (findings only). */
export function SchemaBuilder() {
  const push = useToasts((s) => s.push);
  const [tab, setTab] = useState<"build" | "check">("build");
  const [type, setType] = useState<EntityType>("SoftwareApplication");
  const [values, setValues] = useState<Record<string, string>>({});
  const [paste, setPaste] = useState("");
  const [checked, setChecked] = useState<SchemaFinding[] | null>(null);
  const json = useMemo(() => JSON.stringify(build(type, values), null, 2), [type, values]);
  const missing = missingRequired(type, values);
  const recommended = (ENTITY_TYPES[type as EntityType] ?? []).filter((f) => !f.required && !(values[f.key] ?? "").trim());
  const composed = useMemo(() => buildFindings(type, values), [type, values]);
  const faq = type === "FAQPage" ? faqIssues(values.mainEntity ?? "") : null;

  const copy = () =>
    navigator.clipboard?.writeText(scriptTag(json)).then(
      () => push({ title: "JSON-LD copied" }),
      () => push({ title: "Copy failed", body: "Select the text and copy it by hand.", tone: "critical" }),
    );

  return (
    <div className="mx-auto w-full max-w-tool space-y-4 px-6 py-6">
      <ToolHeader title="Schema Builder" question="Will engines show a price and rating, or a sentence?" />
      <div role="tablist" className="inline-flex gap-1 rounded-md bg-surface-2 p-1">
        {(["build", "check"] as const).map((t) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("h-8 rounded px-4 text-ui font-medium", tab === t ? "bg-surface text-fg shadow-sm" : "text-fg-2")}>
            {t === "build" ? "Build" : "Check"}
          </button>
        ))}
      </div>

      {tab === "build" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <label className="block text-ui">
              <span className="mb-1 block text-fg-2">Entity type</span>
              <Select value={type} onChange={(e) => setType(e.target.value as EntityType)} className="w-full">
                {(Object.keys(ENTITY_TYPES) as EntityType[]).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </label>
            {ENTITY_TYPES[type].map((f) => (
              <label key={f.key} className="block text-ui">
                <span className="mb-1 block text-fg-2">
                  {f.label} {f.required ? <span className="text-critical">*</span> : <span className="text-2xs text-muted">recommended</span>}
                </span>
                {f.list ? (
                  <textarea value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} placeholder={f.hint} className={`${input} h-20 py-1.5`} />
                ) : (
                  <input value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} placeholder={f.hint} className={`${input} h-8`} />
                )}
              </label>
            ))}
          </section>
          <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <h2 className="text-ui font-semibold text-fg">JSON-LD</h2>
              <span className="text-2xs text-muted">{VOCAB_VERSION} · empty fields are left out</span>
              <Button size="sm" className="ml-auto" onClick={copy} disabled={missing.length > 0} title={missing.length ? `Required: ${missing.join(", ")}` : undefined}>
                <Icon name="copy" size={13} /> Copy — free
              </Button>
            </div>
            {missing.length > 0 && <p className="text-xs/inherit text-critical">Required before copying: {missing.join(", ")}.</p>}
            <pre className="max-h-120 overflow-auto rounded-md border border-line bg-surface-2 p-3 font-mono text-xs/inherit text-fg">{json}</pre>
            {faq && faq.unanswered + faq.unasked > 0 && (
              <p className="text-xs/inherit text-fg-2">
                {faq.unanswered > 0 && `${faq.unanswered} ${faq.unanswered === 1 ? "line" : "lines"} without an answer ${faq.unanswered === 1 ? "is" : "are"} left out. `}
                {faq.unasked > 0 && `${faq.unasked} ${faq.unasked === 1 ? "line" : "lines"} without a question ${faq.unasked === 1 ? "is" : "are"} left out. `}
                Nothing is filled in for you.
              </p>
            )}
            {recommended.length > 0 && (
              <p className="text-xs/inherit text-fg-2">
                Suggested: {recommended.map((f) => f.label).join(", ")}.{" "}
                {recommended.some((f) => f.key.startsWith("offers")) && "Without a price, engines can name you but cannot show what you cost."}
              </p>
            )}
            {composed.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-ui font-semibold text-fg">What engines will and will not read from this</h3>
                <FindingList findings={composed} />
              </div>
            )}
            <SaveFindings body={toSave("build", type, composed)} />
          </section>
        </div>
      ) : (
        <div className="grid gap-4">
          <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <label htmlFor="paste" className="block text-ui text-fg-2">
              Paste JSON-LD — checked in your browser, nothing is sent
            </label>
            <textarea id="paste" value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false} className={`${input} h-56 py-2 font-mono text-xs/inherit`} />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => setChecked(check(paste))} disabled={!paste.trim()}>
                Check — free
              </Button>
              <Button size="sm" disabled aria-describedby="contradiction-why">
                Run contradiction check
              </Button>
            </div>
            <p id="contradiction-why" className="text-2xs text-muted">
              Unavailable for pasted markup: the contradiction check compares markup with a page an audit in this workspace already fetched, and pasted markup has no page to compare with.
            </p>
            {checked &&
              (checked.length === 0 ? (
                <p className="flex items-center gap-1.5 text-ui text-ok">
                  <Icon name="check" size={13} /> No structured-data problems in this markup.
                </p>
              ) : (
                <FindingList findings={checked} />
              ))}
            {checked && <SaveFindings body={toSave("check", null, checked)} />}
          </section>
        </div>
      )}
    </div>
  );
}
