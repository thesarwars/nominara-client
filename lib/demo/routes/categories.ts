/** DEMO ONLY. STORY-189: GET /v1/business-categories, the same body for every caller (a global read-only table, ordered by slug). STORY-176: GET /v1/projects/{id}/benchmark. */
import type { BusinessCategories, ProjectBenchmark } from "@/lib/api/contract";
import { DEMO_CATEGORIES } from "../categories";
import { PLAN_ENGINES } from "../plans";
import { hash, rng } from "../random";
import { json, problem, projectOf, workspaceOf, type Route } from "../http";

/** The categories the demo treats as having 20+ contributing workspaces. Any other category has no published aggregate: `engines: null`, never zeros (decision 91). */
const PUBLISHED = new Set(["crm", "help_desk", "analytics", "ecommerce_platform", "accounting", "b2b_software"]);
const SOURCES = ["g2.com", "reddit.com", "capterra.com", "wikipedia.org", "trustpilot.com", "youtube.com", "forbes.com", "gartner.com"];

/** The demo's metric date: the day before the demo clock's today, as the nightly batch would have written it. */
const metricDate = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

export const categoryRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/business-categories$/,
    () => {
      const body: BusinessCategories = { categories: [...DEMO_CATEGORIES].sort((a, b) => a.slug.localeCompare(b.slug)) };
      return json(body);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/benchmark$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx);
      if (!p || !ws) return problem(404, "not_found", "Project not found.");
      const slug = p.categorySlug ?? null;
      const body: ProjectBenchmark = { project_id: p.id, category_slug: slug, engines: null };
      if (slug !== null && PUBLISHED.has(slug) && PLAN_ENGINES[ws.plan].length > 0) {
        // Whole numbers only, a band for the workspace count, and sources in order with no weight (decision 93).
        body.engines = PLAN_ENGINES[ws.plan].map((engine) => {
          const r = rng(hash(`${slug}|${engine}`));
          const median = 40 + Math.floor(r() * 30);
          const from = Math.floor(r() * 3);
          return {
            engine_key: engine,
            metric_date: metricDate(),
            workspace_count_band: "20+" as const,
            median_visibility: median,
            p25_visibility: median - 8 - Math.floor(r() * 6),
            p75_visibility: median + 8 + Math.floor(r() * 6),
            median_aux_score: 55 + Math.floor(r() * 25),
            top_source_domains: SOURCES.slice(from, from + 3 + Math.floor(r() * 3)).map((domain) => ({ domain })),
          };
        });
      }
      return json(body);
    },
  ],
];
