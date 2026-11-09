"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { PICKER_FALLBACK } from "@/lib/design/theme-defaults";
import type { AgencyThemeAdmin } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getShareTokenViews, listSchedules, listShareTokens, listThemes, revokeShareToken } from "@/lib/api/reports";
import { saveTheme, uploadThemeAsset } from "@/lib/api/settings";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { checkLogoFile, portalLogoSrc, fieldOfContrastToken, fileToBase64, isThemeAssetType, LOGO_MAX_BYTES } from "@/lib/theme/assets";
import { ent, useWorkspaces, useWorkspaceTimezone } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { blendOfProject } from "@/components/metrics";
import { PortalFrame, PortalKpis } from "@/components/portal/PortalFrame";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { RowMenu } from "@/components/ui/RowMenu";
import { field, Section } from "./SettingsShell";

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
  const [draft, setDraft] = useState<Partial<AgencyThemeAdmin>>({});
  const [contrastError, setContrastError] = useState<{ message: string; suggestion?: string; field: (typeof COLORS)[number]["key"] | null } | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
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
  const base = themes.data?.find((t) => t.is_default) ?? themes.data?.[0];
  const theme = base ? { ...base, ...draft } : null;
  // The API names a stored logo by an authenticated path (`/v1/themes/{id}/assets/logo_light`, a 302 to a signed URL). This app has no
  // such route, so an <img> must never get it: the preview shows only the bytes just uploaded from this browser, else the agency name.
  const previewLogo = portalLogoSrc(logoPreview);
  const save = useMutation({
    mutationFn: async () => unwrap(await saveTheme({ theme_id: base!.theme_id, ...draft })),
    onSuccess: () => {
      setDraft({});
      setContrastError(null);
      qc.invalidateQueries({ queryKey: qk.themes(ws ?? "") });
      push({ title: "Theme saved", body: "The portal, PDFs and emails use it from now on." });
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "validation_failed") {
        const d = e.problem.details as { suggestion?: string; measured_ratio?: number; threshold?: number; token?: string } | undefined;
        const measured = typeof d?.measured_ratio === "number" && typeof d.threshold === "number" ? ` Measured ${d.measured_ratio.toFixed(2)}:1; it needs ${d.threshold}:1.` : "";
        setContrastError({ message: `${e.message}${measured}`, suggestion: d?.suggestion, field: d?.token ? fieldOfContrastToken(d.token) : null });
      } else push({ title: "Couldn't save the theme", body: e.message, tone: "critical" });
    },
  });
  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      if (!isThemeAssetType(file.type)) throw new Error("A logo must be a PNG, JPEG or WebP image.");
      return unwrap(await uploadThemeAsset(base!.theme_id, { slot: "logo_light", content_type: file.type, data_base64: await fileToBase64(file) }));
    },
    onSuccess: (_r, file) => {
      setLogoError(null);
      void fileToBase64(file).then((b64) => setLogoPreview(`data:${file.type};base64,${b64}`));
      qc.invalidateQueries({ queryKey: qk.themes(ws ?? "") });
      push({ title: "Logo uploaded", body: "The portal, PDFs and emails use it from now on." });
    },
    onError: (e: Error) => {
      // The API names the construct it refused (size, dimensions, file type); say which, not just "failed".
      const refused = e instanceof ApiError ? (e.problem.details as { refused?: { construct: string; message: string }[] } | undefined)?.refused : undefined;
      setLogoError(refused?.length ? refused.map((r) => `${r.construct}: ${r.message}`).join("; ") : e.message);
    },
  });
  const revoke = useMutation({ mutationFn: async (id: string) => unwrap(await revokeShareToken(id)), onSuccess: () => qc.invalidateQueries({ queryKey: qk.shareTokens(ws ?? "") }) });
  const canHide = ent(ents.data, "whitelabel.remove_branding") === true;
  const projectName = (id: string) => projects.data?.find((p) => p.id === id)?.name ?? "Project";
  const first = projects.data?.[0];

  return (
    <>
      <Section title="Theme" subtitle="Applies to the client portal, PDF and CSV exports and scheduled emails">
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
                <span className="mb-1 block text-fg-2">Name</span>
                <input value={theme.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                {COLORS.map((c) => (
                  <label key={c.key} className="block">
                    <span className="mb-1 block text-fg-2">{c.label}</span>
                    <span className="flex items-center gap-2">
                      <input type="color" value={theme[c.key] ?? PICKER_FALLBACK[c.key]} onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value })} className="size-8 cursor-pointer rounded border border-line" aria-label={`${c.label} colour`} />
                      <input value={theme[c.key] ?? ""} placeholder="Default" onChange={(e) => setDraft({ ...draft, [c.key]: e.target.value })} className={`${field} font-mono`} aria-label={`${c.label} hex`} />
                    </span>
                  </label>
                ))}
              </div>
              <label className="block">
                <span className="mb-1 block text-fg-2">Logo</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Logo file"
                  disabled={uploadLogo.isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    const refusal = checkLogoFile(file);
                    if (refusal) return setLogoError(refusal);
                    setLogoError(null);
                    uploadLogo.mutate(file);
                  }}
                  className={field}
                />
                <span className="mt-1 block text-xs/inherit text-muted">PNG, JPEG or WebP, up to {LOGO_MAX_BYTES / 1024} KB and 1200 × 400 px. Uploads save immediately.</span>
              </label>
              {logoError && (
                <p role="alert" className="rounded-md bg-critical-bg px-3 py-2 text-critical">
                  {logoError}
                </p>
              )}
              <label className="block">
                <span className="mb-1 block text-fg-2">Email sender name</span>
                <input
                  value={theme.email_from_name ?? ""}
                  onChange={(e) => setDraft({ ...draft, email_from_name: e.target.value.trim() === "" ? null : e.target.value })}
                  placeholder="Your agency's name — shown as the sender of scheduled reports"
                  maxLength={80}
                  className={field}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-fg-2">Email reply-to</span>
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
                <span className={canHide ? "text-fg" : "text-muted"}>Hide Nominara branding{canHide ? "" : ` — requires the ${minPlanFor("whitelabel.remove_branding", (v) => v === true) ?? ""} plan`}</span>
              </label>
              <p className="text-xs/inherit text-muted">The methodology footer stays on every export even with branding hidden.</p>
              {contrastError && (
                <p role="alert" className="rounded-md bg-critical-bg px-3 py-2 text-critical">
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
            <div className="overflow-hidden rounded-lg border border-line" aria-label="Portal preview">
              <PortalFrame landmark={false} theme={{ ...theme, logo_url: previewLogo }} agency={workspaces.data?.find((w) => w.workspace_id === ws)?.name ?? ""} title={`${first?.name ?? "Your client"} — AI visibility`} subtitle="Preview of the client portal" footer={null} tz={tz}>
                <PortalKpis visibility={blendOfProject(first)} withheld="none" delta={null} sentiment={null} citations={null} timeframe="90d" />
              </PortalFrame>
            </div>
          </div>
        )}
      </Section>

      <Section title="Share links" subtitle="Every read-only link in this workspace, with who opened it">
        <table className="w-full text-ui">
          <thead className="border-b border-line text-left text-2xs text-muted">
            <tr>
              <th className="py-1.5 font-medium">Label</th>
              <th className="py-1.5 font-medium">Projects</th>
              <th className="py-1.5 pr-6 text-right font-medium">Views</th>
              <th className="py-1.5 font-medium">Last viewed</th>
              <th className="py-1.5 font-medium">Status</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(tokens.data ?? []).map((t) => (
              <tr key={t.id}>
                <td className="py-2 font-medium text-fg">{t.label}</td>
                <td className="py-2 text-fg-2">{t.scope_project_ids.map(projectName).join(", ")}</td>
                <td className="tnum py-2 pr-6 text-right text-fg-2">{fmtInt(t.view_count)}</td>
                <td className="py-2 text-fg-2">{t.last_viewed_at ? fmtDateTime(t.last_viewed_at, tz) : "never"}</td>
                <td className="py-2">{t.revoked_at ? <Badge>revoked</Badge> : <Badge tone="ok">active</Badge>}</td>
                <td className="py-1.5 text-right">
                  <RowMenu
                    label={`Actions for ${t.label}`}
                    actions={[{ label: "View access log", onSelect: () => setViewsOf(t.id), disabled: t.view_count === 0 }, ...(t.revoked_at ? [] : [{ label: "Revoke now", tone: "critical" as const, onSelect: () => revoke.mutate(t.id) }])]}
                  />
                </td>
              </tr>
            ))}
            {(tokens.data ?? []).length === 0 && (
              <tr>
                <td colSpan={6} className="py-2 text-muted">
                  No share links yet — create one from a project&apos;s Reports page.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {viewsOf && (
          <div className="mt-3">
            {views.isPending ? (
              <div data-testid="share-views-skeleton" className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
              </div>
            ) : views.isError ? (
              <ErrorState message={views.error.message} onRetry={() => void views.refetch()} />
            ) : (
              <>
                <ul className="space-y-1 rounded-md bg-surface-2 px-3 py-2 text-xs/inherit text-fg-2">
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
        <ul className="space-y-1 text-ui">
          {(schedules.data ?? []).map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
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
