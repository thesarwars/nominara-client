/** DEMO ONLY. Outcome attribution (api-specification §3 Integrations). */
import { attributionConfig, attributionOf, disableAttribution, enableAttribution } from "../attribution";
import { json, problem, projectOf, type Route } from "../http";

export const attributionRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/attribution\/config$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(attributionConfig(p)) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/attribution\/config$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(enableAttribution(p), 201) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "DELETE",
    /^\/v1\/projects\/([^/]+)\/attribution\/config$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      disableAttribution(p);
      return new Response(null, { status: 204 });
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/attribution$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const a = attributionOf(p, ctx.url.searchParams.get("timeframe") ?? "30d");
      return a ? json(a) : problem(409, "conflict", "AI referral tracking is not set up for this project.", { setup: "/attribution/config" });
    },
  ],
];
