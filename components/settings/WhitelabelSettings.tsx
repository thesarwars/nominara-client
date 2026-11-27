"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { PICKER_FALLBACK } from "@/lib/design/theme-defaults";
import type { AgencyThemeAdmin, AgencyThemeSaved } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getShareTokenViews, listSchedules, listShareTokens, listThemes, revokeShareToken } from "@/lib/api/reports";
import { saveTheme, uploadThemeAsset } from "@/lib/api/settings";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { checkAssetDimensions, checkAssetFile, editorLogoSrc, fieldOfContrastToken, fileToBase64, portalLogoSrc, readImageSize, SLOT_NAME, type ThemeSlot } from "@/lib/theme/assets";
import { CSS_COLOUR_TOKENS, DESIGN_SYSTEM_CLASSES, MAX_CUSTOM_CSS_LENGTH, MAX_EMAIL_FOOTER_LENGTH } from "@/lib/theme/style";
import { ent, useWorkspaces, useWorkspaceTimezone } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { RowMenu } from "@/components/ui/RowMenu";
import { field, Section } from "./SettingsShell";
import { ThemeAssetField } from "./ThemeAssetField";
import { ThemePreview } from "./ThemePreview";

const COLORS: { key: "color_primary" | "color_accent" | "color_bg" | "color_fg"; label: string }[] = [
  { key: "color_primary", label: "Primary" },
  { key: "color_accent", label: "Accent" },
  { key: "color_bg", label: "Background" },
  { key: "color_fg", label: "Text" },
];

/**
 * White-label (page-inventory §15): one stored theme for the portal, PDFs and emails; contrast is
 * validated on save by the server; the preview is the portal's own frame.
 */
export function WhitelabelSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, projects } = useShell();
  const workspaces = useWorkspaces();
  const tz = useWorkspaceTimezone();
  const themes = useQuery({ queryKey: qk.themes(ws ?? ""), queryFn: async () => unwrap(await listThemes()), enabled: !!ws });
  const tokens = useQuery({ queryKey: qk.shareTokens(ws ?? ""), queryFn: async () => unwrap(await listShareTokens()), enabled: !!ws });
  const schedules = useQuery({ queryKey: qk.schedules(ws ?? ""), queryFn: async () => unwrap(await listSchedules()), enabled: !!ws });
  // Several themes can be open for editing: the one being looked at, and an unsaved draft kept per theme so switching never loses typed work.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Partial<AgencyThemeAdmin>>>({});
  const [contrastError, setContrastError] = useState<{ message: string; suggestion?: string; field: (typeof COLORS)[number]["key"] | null } | null>(null);
  // What each slot looked like when it was last uploaded from THIS browser (a data: URL, shown at once), and the last refusal per slot. Keyed by theme.
  const [uploadedSrc, setUploadedSrc] = useState<Record<string, string>>({});
  const [assetError, setAssetError] = useState<Record<string, string | null>>({});
  // What the last save left out of the style override and the footer, and what a refused save named: the API's own report, shown until the next edit.
  const [dropped, setDropped] = useState<AgencyThemeSaved["dropped"] | null>(null);
  const [refused, setRefused] = useState<{ construct: string; message: string }[] | null>(null);
  const [viewsOf, setViewsOf] = useState<string | null>(null);
  // The access log can outgrow any page: one page at a time, "Load more" follows the cursor.
  const views = useInfiniteQuery({
    queryKey: qk.shareViews(ws ?? "", viewsOf ?? ""),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const r = await getShareTokenViews(viewsOf!, pageParam);
      return { rows: unwrap(r), next: r.ok ? (r.pagination?.cursor_next ?? null) : null };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: !!viewsOf,
  });
  const ordered = [...(themes.data ?? [])].sort((a, b) => Number(b.is_default) - Number(a.is_default));
  const base = ordered.find((t) => t.theme_id === selectedId) ?? ordered[0];
  const draft = (base && drafts[base.theme_id]) || {};
  const setDraft = (d: Partial<AgencyThemeAdmin>) => base && setDrafts((m) => ({ ...m, [base.theme_id]: d }));
  const theme = base ? { ...base, ...draft } : null;
  const cssPending = "custom_css" in draft && (draft.custom_css ?? null) !== (base?.custom_css ?? null);
  const slotKey = (slot: ThemeSlot) => `${base?.theme_id}:${slot}`;
  const setSlotError = (slot: ThemeSlot, message: string | null) => setAssetError((e) => ({ ...e, [slotKey(slot)]: message }));
  // A stored image is shown from the path the API names for it (`GET /v1/themes/{id}/assets/{slot}`, served on this origin with the session cookie);
  // `editorLogoSrc` lets through that exact path for this theme and slot, a data: URL, and nothing else.
  const storedUrl = (slot: ThemeSlot) => (slot === "logo_light" ? base?.logo_url : slot === "logo_dark" ? base?.logo_dark_url : base?.favicon_url);
  const srcOf = (slot: ThemeSlot) => (base ? editorLogoSrc(uploadedSrc[slotKey(slot)] ?? storedUrl(slot), base.theme_id, slot) : null);
  const previewLogo = portalLogoSrc(uploadedSrc[slotKey("logo_light")] ?? null);
  const save = useMutation({
    mutationFn: async () => unwrap(await saveTheme({ theme_id: base!.theme_id, ...draft })),
    onSuccess: (saved) => {
      setDrafts((m) => ({ ...m, [saved.theme_id]: {} }));
      setContrastError(null);
      setRefused(null);
      setDropped(saved.dropped);
      qc.invalidateQueries({ queryKey: qk.themes(ws ?? "") });
      push({ title: "Theme saved", body: "The portal, PDFs and emails use it from now on." });
    },
    onError: (e: Error) => {
      const refusals = e instanceof ApiError ? (e.problem.details as { refused?: { construct: string; message: string }[] } | undefined)?.refused : undefined;
      if (refusals?.length) {
        // A style override or footer the API refused: nothing was stored. Name each construct; the typed text stays in the box.
        setContrastError(null);
        setRefused(refusals);
      } else if (e instanceof ApiError && e.problem.code === "validation_failed") {
        setRefused(null);
        const d = e.problem.details as { suggestion?: string; measured_ratio?: number; threshold?: number; token?: string } | undefined;
        const measured = typeof d?.measured_ratio === "number" && typeof d.threshold === "number" ? ` Measured ${d.measured_ratio.toFixed(2)}:1; it needs ${d.threshold}:1.` : "";
        setContrastError({ message: `${e.message}${measured}`, suggestion: d?.suggestion, field: d?.token ? fieldOfContrastToken(d.token) : null });
      } else push({ title: "Couldn't save the theme", body: e.message, tone: "critical" });
    },
  });
  const create = useMutation({
    mutationFn: async () => unwrap(await saveTheme({ name: "New theme" })),
    onSuccess: (made) => {
      setSelectedId(made.theme_id);
      qc.invalidateQueries({ queryKey: qk.themes(ws ?? "") });
    },
    onError: (e: Error) => push({ title: "Couldn't create the theme", body: e.message, tone: "critical" }),
  });
  const makeDefault = useMutation({
    mutationFn: async (id: string) => unwrap(await saveTheme({ theme_id: id, is_default: true })),
    onSuccess: (made) => {
      qc.invalidateQueries({ queryKey: qk.themes(ws ?? "") });
      push({ title: "Default theme changed", body: `${made.name} now applies to links, exports and emails that do not pin a theme.` });
    },
    onError: (e: Error) => push({ title: "Couldn't change the default", body: e.message, tone: "critical" }),
  });
  const upload = useMutation({
    mutationFn: async ({ slot, file }: { slot: ThemeSlot; file: File }) => {
      const body = { slot, content_type: file.type as "image/png" | "image/jpeg" | "image/webp", data_base64: await fileToBase64(file) };
      await unwrap(await uploadThemeAsset(base!.theme_id, body));
      return body;
    },
    onSuccess: (body, { slot }) => {
      setSlotError(slot, null);
      setUploadedSrc((u) => ({ ...u, [slotKey(slot)]: `data:${body.content_type};base64,${body.data_base64}` }));
      qc.invalidateQueries({ queryKey: qk.themes(ws ?? "") });
      push({ title: `${SLOT_NAME[slot][0]!.toUpperCase()}${SLOT_NAME[slot].slice(1)} uploaded`, body: "The portal, PDFs and emails use it from now on." });
    },
    onError: (e: Error, { slot }) => {
      // The API names the construct it refused (size, dimensions, file type); say which, not just "failed".
      const refused = e instanceof ApiError ? (e.problem.details as { refused?: { construct: string; message: string }[] } | undefined)?.refused : undefined;
      setSlotError(slot, refused?.length ? refused.map((r) => `${r.construct}: ${r.message}`).join("; ") : e.message);
    },
  });
  /** The editor's own checks first (type, size, then the pixels), each naming the limit; the API re-checks the bytes and is the authority. */
  const pickAsset = async (slot: ThemeSlot, file: File) => {
    const refusal = checkAssetFile(slot, file);
    if (refusal) return setSlotError(slot, refusal);
    const size = await readImageSize(file);
    if (size === "unreadable") return setSlotError(slot, `The ${SLOT_NAME[slot]} could not be read as an image.`);
    const wrong = size ? checkAssetDimensions(slot, size) : null;
    if (wrong) return setSlotError(slot, wrong);
    setSlotError(slot, null);
    upload.mutate({ slot, file });
  };
  const revoke = useMutation({ mutationFn: async (id: string) => unwrap(await revokeShareToken(id)), onSuccess: () => qc.invalidateQueries({ queryKey: qk.shareTokens(ws ?? "") }) });
  const canHide = ent(ents.data, "whitelabel.remove_branding") === true;
  const removeBrandingPlan = minPlanFor("whitelabel.remove_branding", (v) => v === true);
  const projectName = (id: string) => projects.data?.find((p) => p.id === id)?.name ?? "Project";

  return (
    <>
      <Section title="Theme" subtitle="Applies to the client portal, PDF and CSV exports and scheduled emails">
        {base && (
          <div role="group" aria-label="Themes" className="mb-4 flex flex-wrap items-center gap-2">
            {ordered.map((t) => (
              <button
                key={t.theme_id}
                type="button"
                aria-pressed={t.theme_id === base.theme_id}
                onClick={() => {
                  setSelectedId(t.theme_id);
                  setDropped(null);
                  setRefused(null);
                  setContrastError(null);
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-ui ${t.theme_id === base.theme_id ? "border-primary bg-primary-soft font-semibold text-fg" : "border-line bg-surface text-fg-2 hover:bg-surface-2"}`}
              >
                {t.name}
                {t.is_default && <Badge tone="ok">default</Badge>}
              </button>
            ))}
            <Button size="sm" onClick={() => create.mutate()} disabled={create.isPending}>
              New theme
            </Button>
            <Button size="sm" onClick={() => makeDefault.mutate(base.theme_id)} disabled={base.is_default || makeDefault.isPending}>
              Make default
            </Button>
            {base.is_default && <span className="text-xs/inherit text-muted">This is the default theme.</span>}
          </div>
        )}
        {!theme ? null : (
          <div className="grid gap-6 xl:grid-cols-[minmax(280px,360px)_1fr]">
            <form
              className="space-y-3 text-ui"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <label className="block">
                <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Name</span>
                <input value={theme.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                {COLORS.map((c) => (
                  <label key={c.key} className="block">
                    <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">{c.label}</span>
                    <span className="flex items-center gap-2">
                      <input type="color" value={theme[c.key] ?? PICKER_FALLBACK[c.key]} onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value })} className="size-8 cursor-pointer rounded border border-line-input" aria-label={`${c.label} colour`} />
                      <input value={theme[c.key] ?? ""} placeholder="Default" onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value })} className={`${field} font-mono`} aria-label={`${c.label} hex`} />
                    </span>
                  </label>
                ))}
              </div>
              {([["logo_light", "Logo", "Logo file"], ["logo_dark", "Dark logo", "Dark logo file"], ["favicon", "Favicon", "Favicon file"]] as const).map(([slot, title, inputLabel]) => (
                <ThemeAssetField key={slot} slot={slot} title={title} inputLabel={inputLabel} src={srcOf(slot)} busy={upload.isPending && upload.variables?.slot === slot} error={assetError[slotKey(slot)] ?? null} onPick={(file) => void pickAsset(slot, file)} />
              ))}
              <div>
              <label className="block">
                <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Custom CSS</span>
                <textarea
                  value={theme.custom_css ?? ""}
                  onChange={(e) => {
                    setDropped(null);
                    setRefused(null);
                    setDraft({ ...draft, custom_css: e.target.value.trim() === "" ? null : e.target.value });
                  }}
                  maxLength={MAX_CUSTOM_CSS_LENGTH}
                  rows={6}
                  spellCheck={false}
                  placeholder={".nm-card { border-radius: 12px; }"}
                  className={`${field} h-auto py-1.5 font-mono`}
                />
                </label>
                <span className="mt-1 block text-xs/inherit text-muted">
                  {cssPending && <strong className="block text-fg-2">Save to preview your CSS. The preview shows only what the API has checked and stored.</strong>}
                  Selectors may name only {DESIGN_SYSTEM_CLASSES.map((c) => `.${c}`).join(", ")}. Colours are {CSS_COLOUR_TOKENS.map((t) => `var(${t})`).join(", ")} only. No url(), @import, content or position: fixed. Anything else is left out and listed after you save.
                </span>
              </div>
              {dropped && <DroppedReport title="Left out of your custom CSS" items={dropped.custom_css.map((d) => ({ construct: d.construct, reason: d.reason, kind: d.kind }))} />}
              <div>
              <label className="block">
                <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Email footer</span>
                <textarea
                  value={theme.email_footer_html ?? ""}
                  onChange={(e) => {
                    setDropped(null);
                    setRefused(null);
                    setDraft({ ...draft, email_footer_html: e.target.value.trim() === "" ? null : e.target.value });
                  }}
                  maxLength={MAX_EMAIL_FOOTER_LENGTH}
                  rows={3}
                  spellCheck={false}
                  placeholder="<p>Apex Agency · 12 Example Street</p>"
                  className={`${field} h-auto py-1.5 font-mono`}
                />
                </label>
                <span className="mt-1 block text-xs/inherit text-muted">Appended to scheduled report emails. Plain text with p, br, strong, em, small, ul, li and links; anything else is removed and listed after you save.</span>
              </div>
              {dropped && <DroppedReport title="Removed from your email footer" items={dropped.email_footer_html.map((d) => ({ construct: d.construct, reason: d.reason }))} />}
              {refused && (
                <div role="alert" className="rounded-lg bg-critical-bg px-3.5 py-2.5 text-critical">
                  <p className="font-medium">Refused — nothing was saved.</p>
                  <ul className="mt-1 list-disc pl-4">
                    {refused.map((x, i) => (
                      <li key={i}>
                        <span className="font-mono">{x.construct}</span>: {x.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <label className="block">
                <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Email sender name</span>
                <input
                  value={theme.email_from_name ?? ""}
                  onChange={(e) => setDraft({ ...draft, email_from_name: e.target.value.trim() === "" ? null : e.target.value })}
                  placeholder="Your agency's name — shown as the sender of scheduled reports"
                  maxLength={80}
                  className={field}
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Email reply-to</span>
                <input
                  type="email"
                  value={theme.email_reply_to ?? ""}
                  onChange={(e) => setDraft({ ...draft, email_reply_to: e.target.value.trim() === "" ? null : e.target.value })}
                  placeholder="Replies go here; left empty, no Reply-To is set"
                  maxLength={254}
                  className={field}
                />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={theme.hide_nominara_brand} disabled={!canHide} onChange={(e) => setDraft({ ...draft, hide_nominara_brand: e.target.checked })} className="size-4 accent-[var(--n-primary)]" />
                <span className={canHide ? "text-fg" : "text-muted"}>Hide Nominara branding{canHide ? "" : ` — requires ${removeBrandingPlan ? `the ${PLAN_NAME[removeBrandingPlan]} plan` : "a higher plan"}`}</span>
              </label>
              <p className="text-xs/inherit text-muted">The methodology footer stays on every export even with branding hidden.</p>
              {contrastError && (
                <p role="alert" className="rounded-lg bg-critical-bg px-3.5 py-2.5 text-critical">
                  {contrastError.message}
                  {contrastError.suggestion && contrastError.field && (
                    <button type="button" className="ml-1 underline" onClick={() => contrastError.field && setDraft({ ...draft, [contrastError.field]: contrastError.suggestion })}>
                      Use {contrastError.suggestion}
                    </button>
                  )}
                </p>
              )}
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={Object.keys(draft).length === 0 || save.isPending}>
                  Save theme
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setDraft({});
                    setContrastError(null);
                  }}
                  disabled={Object.keys(draft).length === 0}
                >
                  Discard
                </Button>
              </div>
            </form>
            <ThemePreview theme={{ ...theme, logo_url: previewLogo ?? theme.logo_url, custom_css: base?.custom_css ?? null }} cssPending={cssPending} agency={workspaces.data?.find((w) => w.workspace_id === ws)?.name ?? ""} />
          </div>
        )}
      </Section>

      <Section flush title="Share links" subtitle="Every read-only link in this workspace, with who opened it">
        <div className="overflow-x-auto">
        <table className="w-full min-w-208 text-ui">
          <thead className="bg-canvas text-left font-mono text-2xs tracking-widest text-muted uppercase">
            <tr>
              <th scope="col" className="px-5 py-2.5 font-medium">Label</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Projects</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Theme</th>
              <th scope="col" className="px-2 py-2.5 pr-6 text-right font-medium">Views</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Last viewed</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Status</th>
              <th scope="col" className="w-12 px-5 py-2.5"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(tokens.data ?? []).map((t) => (
              <tr key={t.id}>
                <td className="px-5 py-2.5 font-medium text-fg">{t.label}</td>
                <td className="px-2 py-2.5 text-fg-2">{t.scope_project_ids.map(projectName).join(", ")}</td>
                <td className="px-2 py-2.5 text-fg-2">{t.theme_id ? (themes.data?.find((x) => x.theme_id === t.theme_id)?.name ?? "Pinned theme") : "Default theme"}</td>
                <td className="tnum px-2 py-2.5 pr-6 text-right font-mono text-fg-2">{fmtInt(t.view_count)}</td>
                <td className="px-2 py-2.5 font-mono text-xs/inherit text-fg-2">{t.last_viewed_at ? fmtDateTime(t.last_viewed_at, tz) : "never"}</td>
                <td className="px-2 py-2.5">{t.revoked_at ? <Badge>revoked</Badge> : <Badge tone="ok">active</Badge>}</td>
                <td className="px-5 py-1.5 text-right">
                  <RowMenu
                    label={`Actions for ${t.label}`}
                    actions={[{ label: "View access log", onSelect: () => setViewsOf(t.id), disabled: t.view_count === 0 }, ...(t.revoked_at ? [] : [{ label: "Revoke now", tone: "critical" as const, onSelect: () => revoke.mutate(t.id) }])]}
                  />
                </td>
              </tr>
            ))}
            {(tokens.data ?? []).length === 0 && (
              <tr>
                <td colSpan={7} className="px-5 py-3 text-muted">
                  No share links yet — create one from a project&apos;s Reports page.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        {viewsOf && (
          <div className="border-t border-line p-5">
            {views.isPending ? (
              <div data-testid="share-views-skeleton" className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
              </div>
            ) : views.isError ? (
              <ErrorState message={views.error.message} onRetry={() => void views.refetch()} />
            ) : (
              <>
                <ul className="space-y-1 rounded-lg bg-canvas px-3.5 py-2.5 text-xs/inherit text-fg-2">
                  {views.data.pages
                    .flatMap((p) => p.rows)
                    .map((v, i) => (
                      <li key={i}>
                        {fmtDateTime(v.at, tz)} · {v.geo ?? "—"} · {v.user_agent ?? "—"} · {v.pages === null ? "—" : `${v.pages} pages`} · {v.duration_s === null ? "—" : `${Math.round(v.duration_s / 60)} min`}
                      </li>
                    ))}
                </ul>
                {views.hasNextPage && (
                  <div className="mt-2">
                    <Button size="sm" onClick={() => void views.fetchNextPage()} disabled={views.isFetchingNextPage}>
                      {views.isFetchingNextPage ? "Loading…" : "Load more"}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Section>

      <Section title="Scheduled reports">
        <ul className="text-ui">
          {(schedules.data ?? []).map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 border-b border-line py-2.5 first:pt-0 last:border-b-0 last:pb-0">
              <span className="font-medium text-fg">{s.label}</span>
              <span className="text-fg-2">
                {s.cadence} · {s.format.toUpperCase()} · {s.paused ? "paused" : `next ${fmtDate(s.next_run_at, tz)}`}
              </span>
              {s.deliveries[0] && (s.deliveries[0].status === "failed" || s.deliveries[0].status === "skipped_cap") && <Badge tone="critical">last run {s.deliveries[0].status.replace("_", " ")}</Badge>}
              {projects.data?.find((p) => p.id === s.project_ids[0]) && (
                <Link href={`/p/${projects.data.find((p) => p.id === s.project_ids[0])!.slug}/reports`} className="text-xs/inherit text-primary-ink hover:underline">
                  Manage
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** The API's report of input it did not keep. An empty report is said in words: silence would read as "nothing happened". */
function DroppedReport({ title, items }: { title: string; items: { construct: string; reason: string; kind?: string }[] }) {
  if (items.length === 0)
    return (
      <p className="text-xs/inherit text-muted">
        {title.startsWith("Left") ? "Custom CSS saved: nothing was left out." : "Email footer saved: nothing was removed."}
      </p>
    );
  return (
    <section aria-label={title} className="rounded-lg bg-canvas px-3.5 py-2.5 text-xs/inherit text-fg-2">
      <p className="font-medium text-fg">
        {title} ({items.length})
      </p>
      <ul className="mt-1 space-y-0.5">
        {items.map((d, i) => (
          <li key={i}>
            <span className="font-mono">{d.construct}</span> — {d.reason}
            {d.kind ? ` (${d.kind.replace("_", "-")})` : ""}
          </li>
        ))}
      </ul>
    </section>
  );
}
