/** DEMO ONLY. Source Citation Index and playbooks (page-inventory §8). */
import { json, problem, projectOf, type Route } from "../http";
import { playbookFor, sourceIndex } from "../sources";

export const sourceRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/sources$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(sourceIndex(p, ctx.url.searchParams.get("timeframe") ?? "30d")) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/sources\/([^/]+)\/playbook$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const d = sourceIndex(p, "30d").domains.find((x) => x.domain === decodeURIComponent(m[2]!));
      if (!d) return problem(404, "not_found", "Domain not in this project's index.");
      if (!d.seedable || (d.gap_severity !== "critical" && d.gap_severity !== "high")) return problem(409, "conflict", "Playbooks exist only for critical and high gaps on seedable domains.");
      return json(playbookFor(p, d.domain));
    },
  ],
];
