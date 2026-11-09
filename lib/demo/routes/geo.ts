/** DEMO ONLY. GEO Insights and the alignment session (api-specification §3 Analytics, §8). */
import type { GeoSlug } from "@/lib/api/contract";
import { alignmentTargets, geoAnalysis, geoDigest, alignmentFor, editAlignment, openAlignment, patchAlignment, readAlignment } from "../geo";
import { json, problem, projectOf, workspaceOf, type Ctx, type Route } from "../http";
import { planValue } from "../plans";
import { state } from "../state";

const SLUGS: GeoSlug[] = ["alignment", "entity", "structure", "divergence", "topics", "sentiment", "freshness"];

function projectOfAlignment(ctx: Ctx, id: string) {
  for (const p of state().projects.values()) if (p.workspaceId === ctx.workspaceId && alignmentFor(p, id)) return p;
  return null;
}

export const geoRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/geo-insights$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(geoDigest(p, workspaceOf(ctx)!.plan)) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/geo-insights\/([a-z]+)$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      if (!SLUGS.includes(m[2] as GeoSlug)) return problem(404, "not_found", "Unknown analysis.");
      return json(geoAnalysis(p, workspaceOf(ctx)!.plan, m[2] as GeoSlug));
    },
  ],
  [
    "GET",
    /^\/v1\/geo\/alignment\/targets$/,
    (ctx) => {
      const id = ctx.url.searchParams.get("project_id");
      const p = id ? projectOf(ctx, id) : null;
      if (!p) return problem(404, "not_found", "Project not found.");
      if (planValue(workspaceOf(ctx)!.plan, "optimizer.enabled") !== true) return problem(403, "feature_not_in_plan", "The optimizer is not in your plan.", { key: "optimizer.enabled" });
      return json(alignmentTargets(p));
    },
  ],
  [
    "POST",
    /^\/v1\/geo\/alignment$/,
    (ctx) => {
      const b = ctx.body as { project_id?: string; target_url?: string; prompt_cluster_id?: string };
      const p = b.project_id ? projectOf(ctx, b.project_id) : null;
      if (!p) return problem(404, "not_found", "Project not found.");
      const a = openAlignment(p, b.target_url ?? "", b.prompt_cluster_id ?? "");
      return a ? json(a, 202) : problem(422, "validation_failed", "That URL and prompt cluster are not one of this project's analysed pages.");
    },
  ],
  [
    "GET",
    /^\/v1\/geo\/alignment\/([^/]+)$/,
    (ctx, m) => {
      const p = projectOfAlignment(ctx, m[1]!);
      return p ? json(readAlignment(p, m[1]!)) : problem(404, "not_found", "Alignment not found.");
    },
  ],
  [
    "PATCH",
    /^\/v1\/geo\/alignment\/([^/]+)$/,
    (ctx, m) => {
      const p = projectOfAlignment(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Alignment not found.");
      const draft = (ctx.body as { draft_content_md?: string }).draft_content_md;
      if (typeof draft !== "string" || draft.length > 200_000) return problem(400, "validation_failed", "draft_content_md must be a string under 200 KB.");
      const a = editAlignment(p, m[1]!, draft);
      return a ? json(a) : problem(409, "conflict", "The session is not ready: a draft can be saved once its analysis is final.");
    },
  ],
  [
    "POST",
    /^\/v1\/geo\/alignment\/([^/]+)\/patch$/,
    (ctx, m) => {
      const p = projectOfAlignment(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Alignment not found.");
      const patch = patchAlignment(p, m[1]!);
      return patch ? json(patch, 201) : problem(409, "conflict", "There is no measured draft to cut a patch from.");
    },
  ],
];
