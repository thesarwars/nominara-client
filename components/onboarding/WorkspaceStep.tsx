"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { updateSentimentAlerts } from "@/lib/api/notifications";
import { createWorkspace, inviteMember, startCheckout } from "@/lib/api/workspaces";
import { takeHeldSentimentOff } from "@/lib/onboarding/sentiment-choice";
import { fmtInt, slugify } from "@/lib/format";
import { isReservedWorkspaceSlug } from "@/lib/api/reserved-slugs";
import { slugRefusalMessage, slugToSend, slugTyped } from "@/lib/onboarding/workspace-slug";
import { PLAN_NAME, planValue, TIERS, type Tier } from "@/lib/plans/snapshot";
import { useMe } from "@/lib/session";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";
import { Field, FormError, inputCls, OnboardingFrame } from "./Frame";

type Role = "admin" | "manager" | "analyst" | "viewer";
const SELECTABLE: Tier[] = TIERS.filter((t) => t !== "enterprise");

const ENGINES: Record<string, string> = { none_tools_only: "Tools only", "3_core": "3 engines", "4": "4 engines", "6": "All 6 engines", all_6_plus_private: "All 6 + private" };
const SCANS: Record<string, string> = { "4": "4 scans per cycle", "8": "8 scans per cycle", "4_full_plus_26_priority": "4 full + 26 priority scans per cycle", negotiated: "Negotiated" };

function planFacts(t: Tier) {
  const price = planValue(t, "price.monthly_usd");
  const projects = planValue(t, "projects.max");
  const credits = planValue(t, "credits.included_per_cycle");
  const scans = planValue(t, "scan.runs_per_cycle");
  return {
    price: typeof price === "number" ? (price === 0 ? "Free" : `$${price}/mo`) : "Custom",
    lines: [
      projects === 0 ? "Tools only — no tracked projects" : `${projects} tracked project${projects === 1 ? "" : "s"}`,
      projects === 0 ? `Tools use ${planValue(t, "tools.engine_set")} engines` : (ENGINES[String(planValue(t, "engines.enabled"))] ?? ""),
      scans === null ? "No scheduled scans" : (SCANS[String(scans)] ?? String(scans)),
      typeof credits === "number" ? `${fmtInt(credits)} credits per cycle` : "",
      `${planValue(t, "seats.max")} seat${planValue(t, "seats.max") === 1 ? "" : "s"}`,
    ].filter(Boolean),
  };
}

/**
 * Step 3 — Workspace (page-inventory §2, FR-ONB-03): name, slug, a ONE-WAY region choice, team
 * invites with a role picker, and the plan. A zero-project plan skips step 4 and lands on Tools.
 */
export function WorkspaceStep() {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const [name, setName] = useState("");
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const slug = customSlug ?? slugify(name);
  /** What is sent, and checked against the addresses the API keeps (decision 96c) before the person asks. */
  const sendSlug = slugToSend(slug);
  const reserved = sendSlug !== "" && isReservedWorkspaceSlug(sendSlug);
  const [regionChoice, setRegion] = useState<"us-east-1" | "eu-central-1">("us-east-1");
  const [plan, setPlan] = useState<Tier>("growth");
  const [invites, setInvites] = useState<{ email: string; role: Role }[]>([]);
  const [draft, setDraft] = useState<{ email: string; role: Role }>({ email: "", role: "analyst" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const euAllowed = ["us_or_eu", "any_supported"].includes(String(planValue(plan, "residency.region_choice")));
  const region = euAllowed ? regionChoice : "us-east-1";

  const seats = planValue(plan, "seats.max");
  const seatCap = typeof seats === "number" ? seats - 1 : Infinity;
  const canInvite = invites.length < seatCap;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const ws = await createWorkspace({
      name,
      slug: sendSlug,
      org_type: me.data?.persona?.org_type ?? undefined,
      region,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    if (!ws.ok) {
      setBusy(false);
      const owned = ws.error.details?.owned_workspace_name;
      const slugProblem = slugRefusalMessage(ws.error, sendSlug);
      if (slugProblem) return setError(slugProblem);
      return setError(ws.error.code === "workspace_limit_reached" && owned ? `You already own “${String(owned)}”. You can own one workspace; join others by invitation.` : ws.error.message);
    }
    await fetch(`/api/auth/switch/${ws.data.id}`, { method: "POST" });
    // An "off" chosen on the persona step (before this workspace existed) is written for this member now that it does, and before any checkout redirect.
    const notes: string[] = [];
    if (takeHeldSentimentOff(me.data?.user.user_id)) {
      const a = await updateSentimentAlerts(ws.data.id, false);
      if (!a.ok) notes.push("Your sentiment alerts choice was not saved. You can turn them off in Settings › Preferences.");
    }
    let next = "/tools";
    if (plan !== "free") {
      const c = await startCheckout(plan);
      if (!c.ok) {
        setBusy(false);
        return setError(c.error.message);
      }
      next = c.data.checkout_url;
    }
    const failed: string[] = [];
    for (const inv of invites) {
      const r = await inviteMember(ws.data.id, inv);
      if (!r.ok) failed.push(`${inv.email}: ${r.error.message}`);
    }
    qc.clear();
    if (failed.length || notes.length) {
      setBusy(false);
      setError(["Workspace created.", failed.length ? `These invitations were not sent — ${failed.join("; ")}` : "", ...notes].filter(Boolean).join(" "));
      setTimeout(() => router.push(next), 2500);
      return;
    }
    if (next.startsWith("http")) {
      window.location.assign(next);
    } else {
      router.push(next);
      router.refresh();
    }
  };

  return (
    <OnboardingFrame step={2} title="Set up your workspace" subtitle="Your team, your plan, and where your data lives." wide>
      <div className="space-y-6">
        <div className="grid gap-4 rounded-xl border border-line bg-surface p-5 sm:grid-cols-2">
          <Field label="Workspace name" htmlFor="ws-name">
            <input id="ws-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Apex Marketing Group" />
          </Field>
          <Field label="Workspace slug" htmlFor="ws-slug" hint="Used for SSO sign-in and links. Lowercase letters, numbers and dashes.">
            <input
              id="ws-slug"
              className={inputCls}
              value={slug}
              onChange={(e) => setCustomSlug(slugTyped(e.target.value))}
              aria-describedby={reserved ? "ws-slug-reserved" : undefined}
              placeholder="apex-marketing"
            />
            {reserved && (
              <p id="ws-slug-reserved" className="flex items-start gap-1.5 text-xs/inherit text-warn">
                <Icon name="alert" size={13} className="mt-0.5 shrink-0" />
                “{sendSlug}” is kept by Nominara and can’t be used for a workspace. Choose another address.
              </p>
            )}
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-ui font-medium text-fg-2">Data region</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["us-east-1", "United States", "us-east-1"],
                  ["eu-central-1", "European Union", "eu-central-1"],
                ] as const
              ).map(([value, label, code]) => {
                const disabled = value === "eu-central-1" && !euAllowed;
                return (
                  <label
                    key={value}
                    className={cx(
                      "flex items-start gap-3 rounded-xl border p-3",
                      disabled ? "cursor-not-allowed bg-surface-2 text-subtle" : "cursor-pointer",
                      region === value ? "border-primary ring-2 ring-primary-soft" : "border-line",
                    )}
                  >
                    <input type="radio" name="region" value={value} checked={region === value} disabled={disabled} onChange={() => setRegion(value)} className="mt-0.5" />
                    <span>
                      <span className="block text-ui font-medium">{label}</span>
                      <span className="block text-xs/inherit text-muted">{disabled ? "Requires the Business plan" : code}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-2 flex items-start gap-1.5 rounded-md bg-warn-bg px-3 py-2 text-xs/inherit text-warn">
              <Icon name="alert" size={13} className="mt-0.5 shrink-0" />
              The region is permanent. It can’t be changed after the workspace is created, because your data never moves between regions.
            </p>
          </fieldset>
        </div>

        <fieldset>
          <legend className="mb-2 text-ui font-semibold text-fg">Plan</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {SELECTABLE.map((t) => {
              const f = planFacts(t);
              return (
                <label key={t} className={cx("flex cursor-pointer flex-col gap-2 rounded-xl border bg-surface p-3", plan === t ? "border-primary ring-2 ring-primary-soft" : "border-line hover:border-line-strong")}>
                  <span className="flex items-center justify-between">
                    <span className="text-ui font-semibold text-fg">{PLAN_NAME[t]}</span>
                    <input type="radio" name="plan" checked={plan === t} onChange={() => setPlan(t)} />
                  </span>
                  <span className="text-lg font-semibold text-fg">{f.price}</span>
                  <ul className="space-y-1 text-xs/inherit text-fg-2">
                    {f.lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-xs/inherit text-muted">Enterprise pricing is custom — talk to sales from Settings › Plan after setup.</p>
        </fieldset>

        <div className="rounded-xl border border-line bg-surface p-5">
          <p className="text-ui font-semibold text-fg">Invite your team</p>
          <p className="text-xs/inherit text-muted">Optional. Invitations send as soon as the workspace exists and show as pending until accepted.</p>
          {invites.length > 0 && (
            <ul className="mt-3 divide-y divide-line rounded-md border border-line">
              {invites.map((i, idx) => (
                <li key={i.email} className="flex items-center justify-between px-3 py-2 text-ui">
                  <span>
                    {i.email} <span className="text-muted capitalize">· {i.role} · pending</span>
                  </span>
                  <button type="button" aria-label={`Remove ${i.email}`} onClick={() => setInvites((x) => x.filter((_, j) => j !== idx))} className="rounded p-1 text-muted hover:bg-surface-2">
                    <Icon name="x" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-50 flex-1">
              <Field label="Email" htmlFor="inv-email">
                <input id="inv-email" type="email" className={inputCls} value={draft.email} onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))} disabled={!canInvite} placeholder="teammate@company.com" />
              </Field>
            </div>
            <Field label="Role" htmlFor="inv-role">
              <Select id="inv-role" size="md" className="w-36" value={draft.role} onChange={(e) => setDraft((d) => ({ ...d, role: e.target.value as Role }))} disabled={!canInvite}>
                <option value="admin">Admin</option>
                <option value="manager">Manager</option>
                <option value="analyst">Analyst</option>
                <option value="viewer">Viewer</option>
              </Select>
            </Field>
            <Button onClick={() => (setInvites((x) => [...x, draft]), setDraft({ email: "", role: draft.role }))} disabled={!canInvite || !/^\S+@\S+\.\S+$/.test(draft.email)}>
              <Icon name="plus" size={14} /> Add
            </Button>
          </div>
          {!canInvite && <p className="mt-2 text-xs/inherit text-muted">{seatCap <= 0 ? `The ${PLAN_NAME[plan]} plan includes 1 seat — choose Starter or above to invite teammates.` : `The ${PLAN_NAME[plan]} plan includes ${seats} seats.`}</p>}
        </div>

        <FormError>{error}</FormError>
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => router.push("/onboarding/persona")}>
            Back
          </Button>
          <Button variant="primary" onClick={submit} disabled={!name.trim() || !sendSlug || reserved || busy}>
            {plan === "free" ? "Create workspace" : `Create workspace on ${PLAN_NAME[plan]}`}
          </Button>
        </div>
      </div>
    </OnboardingFrame>
  );
}
