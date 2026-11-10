"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useMemo, useState } from "react";
import type { BusinessCategory } from "@/lib/api/contract";
import { listBusinessCategories } from "@/lib/api/categories";
import { ApiError, unwrap } from "@/lib/api/errors";
import { qk, STALE } from "@/lib/query/keys";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";

const OTHER = "Other";

/** The taxonomy, read once (the same for every caller) and shared by every picker on the page. */
export function useBusinessCategories() {
  return useQuery({ queryKey: qk.businessCategories(), queryFn: async () => unwrap(await listBusinessCategories()), staleTime: STALE.businessCategories });
}

/** A slug to the name the operator reads; the slug itself only while the list has not loaded. */
export function categoryLabel(categories: BusinessCategory[] | undefined, slug: string | null): string | null {
  if (!slug) return null;
  return categories?.find((c) => c.slug === slug)?.name ?? slug.replace(/_/g, " ");
}

/**
 * STORY-189: a searchable list of the business categories, grouped by parent. One radio group, so the keyboard path is the browser's own (arrow
 * keys within the list, Tab out). It reports a slug and applies nothing: the caller decides when a choice is sent.
 */
export function CategoryPicker({ value, onChange, disabled }: { value: string | null; onChange: (slug: string) => void; disabled?: boolean }) {
  const q = useBusinessCategories();
  const [search, setSearch] = useState("");
  const name = useId();
  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const hit = (c: BusinessCategory) => !needle || [c.name, c.description, c.parent_name ?? "", c.slug].some((t) => t.toLowerCase().includes(needle));
    const out = new Map<string, BusinessCategory[]>();
    for (const c of q.data ?? []) if (hit(c)) out.set(c.parent_name ?? OTHER, [...(out.get(c.parent_name ?? OTHER) ?? []), c]);
    return [...out.entries()];
  }, [q.data, search]);

  if (q.isLoading) return <Skeleton className="h-48 w-full" />;
  if (q.isError) return <ErrorState message={q.error instanceof ApiError ? q.error.message : "The category list did not load."} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-2">
      <input
        type="search"
        aria-label="Search categories"
        placeholder="Search categories"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="h-8 w-full rounded-md border border-line bg-surface px-2.5 text-ui text-fg focus:border-primary focus:outline-none"
      />
      <div className="max-h-72 space-y-3 overflow-auto rounded-md border border-line p-2">
        {groups.length === 0 ? (
          <EmptyState title="No category matches" body="Try a shorter word, or clear the search to see every group." />
        ) : (
          groups.map(([parent, rows]) => (
            <fieldset key={parent} className="space-y-1">
              <legend className="text-2xs font-semibold tracking-wide text-muted uppercase">{parent}</legend>
              {rows.map((c) => (
                <label key={c.slug} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1 text-ui hover:bg-surface-2">
                  <input type="radio" name={name} value={c.slug} checked={value === c.slug} disabled={disabled} onChange={() => onChange(c.slug)} className="mt-1" />
                  <span>
                    <span className="block text-fg">{c.name}</span>
                    <span className="block text-xs/inherit text-muted">{c.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ))
        )}
      </div>
    </div>
  );
}
