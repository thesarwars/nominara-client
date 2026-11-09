import type { Problem } from "./contract";

/** The field names a refusal points at, e.g. `["fields", "category", "value"]` -> "category". Wire names only; a screen maps them to its own labels. */
const FIELD_LABEL: Record<string, string> = { category_slug: "category", category: "category", verticals: "verticals", root_url: "website URL", name: "name" };

interface Issue {
  path?: unknown;
  message?: unknown;
}

/**
 * A 422 / 400 `validation_failed` names the field it refused (`details.issues[].path`). This words it: "The category was not accepted: unknown
 * business category." Any other problem is the server's own message. Never a generic failure line after a refusal that said exactly what was wrong.
 */
export function refusalMessage(problem: Problem): string {
  if (problem.code !== "validation_failed") return problem.message;
  const issues = (problem.details as { issues?: Issue[] } | undefined)?.issues;
  if (!Array.isArray(issues) || issues.length === 0) return problem.message;
  const named = issues.map((i) => {
    const path = Array.isArray(i.path) ? i.path.filter((p): p is string => typeof p === "string") : [];
    const field = [...path].reverse().map((p) => FIELD_LABEL[p]).find(Boolean) ?? path.join(".");
    return { field, message: typeof i.message === "string" ? i.message : "" };
  });
  return named.map((n) => `The ${n.field || "value"} was not accepted${n.message ? `: ${n.message}` : ""}.`).join(" ");
}
