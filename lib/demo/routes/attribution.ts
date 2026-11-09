/** DEMO ONLY. Outcome attribution (api-specification §3 Integrations). */
import { attributionConfig, attributionOf, disableAttribution, enableAttribution, hasAttribution } from "../attribution";
import { json, problem, projectOf, type Route } from "../http";

export const attributionRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/attribution\/config$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json({ config: attributionConfig(p) }) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/attribution\/config$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const b = ctx.body as { method?: string; allowed_origins?: unknown } | null;
      const origins = Array.isArray(b?.allowed_origins) ? b.allowed_origins.filter((o): o is string => typeof o === "string") : [];
      if (b?.method !== "script" || origins.length === 0) return problem(422, "validation_failed", "method \"script\" with at least one allowed origin is required.");
      if (hasAttribution(p)) return problem(409, "conflict", "this project already has an active attribution configuration");
      return json(enableAttribution(p, origins), 201);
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
      return json(attributionOf(p, ctx.url.searchParams.get("timeframe") ?? "30d"));
    },
  ],
];
