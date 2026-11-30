"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Fingerprint } from "@/lib/api/contract";
import { refusalMessage } from "@/lib/api/validation";
import { createProject, fingerprintUrl, generatePrompts, listProjects } from "@/lib/api/projects";
import { activatePrompts, listPrompts, previewPromptActivation } from "@/lib/api/prompts";
import { activateFreeAllowance } from "@/lib/prompts/activate-free";
import { coverageHint } from "@/lib/prompts/coverage-hint";
import { useToasts } from "@/components/feedback/toast";
import { usePrefill, useSeeded } from "@/lib/command/prefill";
import { FINGERPRINT_COPY, PLATFORM_LABEL, unavailableCopy } from "@/lib/onboarding/fingerprint";
import { PROMPTS_PER_GENERATION_PASS } from "@/lib/credits/schedule";
import { usePromptGeneration } from "@/lib/prompts/use-prompt-generation";
import { fmtInt } from "@/lib/format";
import { PLAN_NAME, minPlanFor } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { entNumber, useEntitlements, useWorkspaceId } from "@/lib/session";
import { categoryLabel, CategoryPicker, useBusinessCategories } from "@/components/project/CategoryPicker";
import { useShell } from "@/components/shell/useShell";
import { GenerationStatus } from "@/components/prompts/GenerationStatus";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { Field, FormError, inputCls, OnboardingFrame } from "./Frame";

/**
 * Step 4 — Project (page-inventory §2, FR-ONB-04): just a URL, plus optional name and competitors,
 * and generation passes sized to the remaining prompt slots WITH THE ARITHMETIC SHOWN. URL blur
 * fingerprints inline (STORY-195): what comes back is a suggestion the operator accepts, and neither
 * `status: "unavailable"` nor an empty reading ever blocks submit. The pass count offered never exceeds the slots
 * left, so onboarding cannot end in an entitlement error.
 */
export function ProjectStep() {
  const router = useRouter();
  const qc = useQueryClient();
  const ws = useWorkspaceId();
  const ents = useEntitlements(ws);
  const { projects } = useShell();
  const [url, setUrl] = useState("");
  const [name, setName] = useSeeded(usePrefill("name"));
  const [competitors, setCompetitors] = useState<string[]>([]);
  const [compDraft, setCompDraft] = useState("");
  const [fp, setFp] = useState<{ state: "idle" | "running" | "done" | "unavailable"; data?: Fingerprint }>({ state: "idle" });
  const [verticals, setVerticals] = useState<string[]>([]);
  /** The category the operator accepted from the suggestion. Never set by the fingerprint itself. */
  const [category, setCategory] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const cats = useBusinessCategories();
  const [passes, setPasses] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set once the project exists and its first prompts are being written (decision 95a: generation is a background job). */
  const [created, setCreated] = useState<string | null>(null);
  const gen = usePromptGeneration(ws);
  const pushToast = useToasts((s) => s.push);
  const opened = useRef(false);

  const perProject = entNumber(ents.data, "prompts.max_per_project") ?? 0;
  const total = entNumber(ents.data, "prompts.max_total");
  const freeAtCreation = entNumber(ents.data, "prompts.free_at_creation") ?? 0;
  const compCap = entNumber(ents.data, "competitors.max_per_project") ?? 0;
  const projectsMax = entNumber(ents.data, "projects.max");
  const used = (projects.data ?? []).reduce((a, p) => a + p.prompts_active, 0);
  const slots = Math.max(0, Math.min(perProject, total === null ? perProject : total - used));
  const maxPasses = Math.floor(slots / PROMPTS_PER_GENERATION_PASS);
  const chosen = Math.min(passes, maxPasses);
  const atLimit = projectsMax !== null && (projects.data?.length ?? 0) >= projectsMax;

  // Only the newest request may write: an answer for an address that has since changed is dropped.
  const fpSeq = useRef(0);
  const onBlur = async () => {
    if (!/^https?:\/\/\S+\.\S+/.test(url)) return;
    const mine = ++fpSeq.current;
    setFp({ state: "running" });
    setCategory(null);
    const r = await fingerprintUrl(url);
    if (mine !== fpSeq.current) return;
    if (r.ok) {
      setFp({ state: "done", data: r.data });
      setVerticals(r.data.verticals.map((v) => v.value));
    } else setFp({ state: "unavailable" });
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    const made = await createProject({
      root_url: url.trim(),
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(category ? { category_slug: category } : {}),
      ...(verticals.length ? { verticals } : {}),
      ...(competitors.length ? { competitors: competitors.map((c) => ({ name: c })) } : {}),
    });
    if (!made.ok) {
      setBusy(false);
      // A 422 names the field it refused (STORY-189 AC2): say which, not a generic failure.
      return setError(refusalMessage(made.error));
    }
    if (chosen > 0) {
      setCreated(made.data.project_id);
      return void gen.start(made.data.project_id, () => generatePrompts(made.data.project_id, chosen));
    }
    await openProject(made.data.project_id);
  };

  const openProject = async (projectId: string) => {
    const list = await listProjects();
    const slug = list.ok ? list.data.find((p) => p.id === projectId)?.slug : undefined;
    if (ws) qc.invalidateQueries({ queryKey: qk.projects(ws) });
    router.push(`/p/${slug ?? projectId}/overview?onboarding=first-results${chosen === 0 ? "&free=discovery" : ""}`);
  };

  // The first results open once the prompts exist, so the first scan has something to run.
  useEffect(() => {
    if (gen.state.phase !== "succeeded" || !created || opened.current) return;
    opened.current = true;
    const hint = gen.state.result ? coverageHint(gen.state.result.coverage) : null;
    if (hint) pushToast({ title: "Some question types are not covered yet", body: hint.text }, 15000);
    // "The first N start tracking now": generation activates nothing, so the free allowance is activated here (free only).
    void activateFreeAllowance(created, freeAtCreation, {
      list: listPrompts,
      preview: (ids) => previewPromptActivation(created, ids),
      activate: (ids) => activatePrompts(created, ids),
    }).finally(() => void openProject(created));
    // openProject reads only what the step already holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gen.state.phase, created]);

  if (created)
    return (
      <OnboardingFrame step={3} title="Setting up your project" subtitle="Your project exists. We are writing its first prompts." wide>
        <GenerationStatus state={gen.state} subject="your first prompts" onRetry={() => void gen.retry()} onCheckAgain={gen.checkAgain}>
          <Button
            onClick={() => {
              opened.current = true;
              void openProject(created);
            }}
          >
            Continue without these prompts
          </Button>
        </GenerationStatus>
      </OnboardingFrame>
    );

  if (ents.isLoading || projects.isLoading)
    return (
      <OnboardingFrame step={3} title="Add your first project" wide>
        <Skeleton className="h-64 w-full" />
      </OnboardingFrame>
    );

  if (atLimit) {
    const plan = minPlanFor("projects.max", (v) => typeof v === "number" && v > (projectsMax ?? 0));
    return (
      <OnboardingFrame step={3} title="Project limit reached" wide>
        <p className="text-sm text-fg-2">
          Your plan includes {projectsMax} project{projectsMax === 1 ? "" : "s"}, and all are in use. {plan ? `The ${PLAN_NAME[plan]} plan includes more.` : ""}
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="primary" onClick={() => router.push("/settings/plan")}>
            See plan comparison
          </Button>
          <Button onClick={() => router.push("/")}>Back to Command Center</Button>
        </div>
      </OnboardingFrame>
    );
  }

  return (
    <OnboardingFrame step={3} title="Add your first project" subtitle="Just a URL. We discover the rest — brand, category, competitors and your first prompts." wide>
      <div className="space-y-6">
        <div className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <Field label="Website URL" htmlFor="p-url" live hint={fp.state === "running" ? FINGERPRINT_COPY.running : "The site root we crawl, audit and treat as yours."}>
            <input id="p-url" type="url" inputMode="url" className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} onBlur={onBlur} placeholder="https://hubspot.com" />
          </Field>
          <Field label="Name (optional)" htmlFor="p-name" hint="Leave blank and we use the brand name we find.">
            <input id="p-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="HubSpot CRM" />
          </Field>
          <Field label={`Competitors (optional, up to ${compCap})`} htmlFor="p-comp" hint="Leave blank and discovery proposes them for your review.">
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface px-2 py-1.5 focus-within:border-primary">
              {competitors.map((c) => (
                <span key={c} className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5 text-xs/inherit text-fg-2">
                  {c}
                  <button type="button" aria-label={`Remove ${c}`} onClick={() => setCompetitors((x) => x.filter((y) => y !== c))}>
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
              <input
                id="p-comp"
                className="h-7 min-w-40 flex-1 bg-transparent text-sm outline-none"
                value={compDraft}
                disabled={competitors.length >= compCap}
                placeholder={competitors.length >= compCap ? `Limit of ${compCap} reached` : "Type a name, press Enter"}
                onChange={(e) => setCompDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && compDraft.trim()) {
                    e.preventDefault();
                    if (!competitors.includes(compDraft.trim())) setCompetitors((x) => [...x, compDraft.trim()]);
                    setCompDraft("");
                  }
                }}
              />
            </div>
          </Field>
          {/* Below the fields, never above them: what arrives later must not move a control the operator is already aiming at. */}
          {fp.state === "unavailable" && <p className="text-xs/inherit text-muted">{FINGERPRINT_COPY.failed}</p>}
          {fp.state === "done" && fp.data && <Suggestions fp={fp.data} category={category} onCategory={setCategory} verticals={verticals} onVerticals={setVerticals} categoryName={(slug) => categoryLabel(cats.data, slug) ?? slug} />}
          {fp.state !== "idle" && fp.state !== "running" && (
            <div className="space-y-2 text-ui">
              <p className="text-fg-2">
                Category (optional): <span className="font-medium text-fg">{categoryLabel(cats.data, category) ?? "none chosen — discovery proposes one"}</span>
              </p>
              {picking ? (
                <CategoryPicker
                  value={category}
                  onChange={(c) => {
                    setCategory(c);
                    setPicking(false);
                  }}
                />
              ) : (
                <Button size="sm" onClick={() => setPicking(true)}>
                  {category ? "Change category" : fp.data?.category ? "Choose a different category" : "Choose a category"}
                </Button>
              )}
            </div>
          )}
        </div>

        <fieldset className="rounded-xl border border-line bg-surface p-5">
          <legend className="sr-only">Prompt generation</legend>
          <p className="text-ui font-semibold text-fg">First prompts</p>
          <p className="text-xs/inherit text-muted">
            Each generation pass writes {PROMPTS_PER_GENERATION_PASS} buyer-style prompts. You have {fmtInt(slots)} prompt slot{slots === 1 ? "" : "s"} for this project.
          </p>
          {maxPasses === 0 ? (
            <p className="mt-3 text-ui text-fg-2">Not enough free slots for a full pass — discovery still writes your first {freeAtCreation} prompts.</p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {Array.from({ length: maxPasses }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPasses(n)}
                  aria-pressed={chosen === n}
                  className={cx("h-9 rounded-lg border px-3 text-ui font-medium", chosen === n ? "border-primary bg-primary-soft text-primary-ink" : "border-line text-fg-2 hover:bg-surface-2")}
                >
                  {n} pass{n === 1 ? "" : "es"}
                </button>
              ))}
              <span className="tnum ml-2 text-ui text-fg">
                {chosen} pass{chosen === 1 ? "" : "es"} × {PROMPTS_PER_GENERATION_PASS} prompts = {chosen * PROMPTS_PER_GENERATION_PASS} of your {slots} slots
              </span>
            </div>
          )}
          <p className="mt-3 text-xs/inherit text-muted">
            Generating is free. The first {freeAtCreation} start tracking now; review and activate the rest in Prompts, where each one shows its price before you activate it.
          </p>
        </fieldset>

        <FormError>{error}</FormError>
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => router.back()}>
            Back
          </Button>
          <Button variant="primary" onClick={submit} disabled={!url || busy}>
            Create project — free
          </Button>
        </div>
      </div>
    </OnboardingFrame>
  );
}

/** What the fingerprint read, each item a suggestion with its confidence. Unavailable and empty are answers, said in words. */
function Suggestions({ fp, category, onCategory, verticals, onVerticals, categoryName }: { fp: Fingerprint; categoryName: (slug: string) => string; category: string | null; onCategory: (c: string | null) => void; verticals: string[]; onVerticals: (v: string[]) => void }) {
  if (fp.status === "unavailable") return <p className="rounded-md border border-line bg-surface-2 p-3 text-ui text-fg-2">{unavailableCopy(fp.reason)}</p>;
  const nothing = !fp.category && !fp.platform && fp.verticals.length === 0;
  return (
    <div className="space-y-2 rounded-md border border-line bg-surface-2 p-3 text-ui">
      <p className="text-ui font-semibold text-fg">{FINGERPRINT_COPY.heading}</p>
      <p className="text-xs/inherit text-fg-2">{FINGERPRINT_COPY.note}</p>
      {nothing && <p className="text-fg-2">{FINGERPRINT_COPY.nothing}</p>}
      {fp.category ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-fg-2">
            Suggested category: <span className="font-medium text-fg">{categoryName(fp.category.value)}</span> <span className="tnum text-xs/inherit text-fg-2">{Math.round(fp.category.confidence * 100)}%</span>
          </span>
          <Button size="sm" aria-pressed={category === fp.category.value} onClick={() => onCategory(category === fp.category!.value ? null : fp.category!.value)}>
            {category === fp.category.value ? <Icon name="check" size={13} /> : null} Use this category
          </Button>
        </div>
      ) : (
        fp.not_derived.includes("category") && <p className="text-fg-2">{FINGERPRINT_COPY.categoryNotDerived}</p>
      )}
      {fp.verticals.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-fg-2">Verticals:</span>
          {fp.verticals.map((v) => (
            <label key={v.value} className="inline-flex items-center gap-1.5 rounded border border-line bg-surface px-2 py-0.5 text-xs/inherit">
              <input type="checkbox" checked={verticals.includes(v.value)} onChange={(e) => onVerticals(e.target.checked ? [...verticals, v.value] : verticals.filter((y) => y !== v.value))} />
              {v.value}
            </label>
          ))}
        </div>
      )}
      {fp.platform && (
        <p className="text-fg-2">
          Detected platform: <span className="font-medium text-fg">{PLATFORM_LABEL[fp.platform.value]}</span> <span className="tnum text-xs/inherit text-fg-2">{Math.round(fp.platform.confidence * 100)}%</span> ·{" "}
          <span className="text-fg-2">{FINGERPRINT_COPY.platformLater}</span>
        </p>
      )}
    </div>
  );
}
