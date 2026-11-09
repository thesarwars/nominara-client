/** DEMO ONLY. STORY-189: GET /v1/business-categories, the same body for every caller (a global read-only table, ordered by slug). */
import type { BusinessCategories } from "@/lib/api/contract";
import { DEMO_CATEGORIES } from "../categories";
import { json, type Route } from "../http";

export const categoryRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/business-categories$/,
    () => {
      const body: BusinessCategories = { categories: [...DEMO_CATEGORIES].sort((a, b) => a.slug.localeCompare(b.slug)) };
      return json(body);
    },
  ],
];
