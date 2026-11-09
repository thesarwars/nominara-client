"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

/**
 * Decision 78(c): the command bar opens a screen "prefilled". The server's prefill arrives as the screen's query string, and this is where
 * a screen reads it. The value seeds the field once per distinct prefill, so a second command to the same screen replaces it, and what the
 * operator types afterwards is theirs. A screen with no matching field reads nothing: the key is never an input it does not have.
 */
export function usePrefill(key: string): string | null {
  return useSearchParams()?.get(key) ?? null;
}

/** State seeded from a prefill: re-seeded when the prefill changes, never on the operator's own edits. */
export function useSeeded(seed: string | null): [string, (v: string) => void] {
  const [value, setValue] = useState(seed ?? "");
  const [seen, setSeen] = useState(seed);
  if (seed !== seen) {
    setSeen(seed);
    if (seed !== null) setValue(seed);
  }
  return [value, setValue];
}

/** The tools take a project as a brand name or as its site. A project id resolves through the workspace's own project list. */
export function useProjectPrefill(projects: readonly { id: string; name: string; root_domain: string }[] | undefined): { name: string | null; site: string | null } {
  const byId = usePrefill("project_id");
  const named = usePrefill("project_name");
  const p = byId ? projects?.find((x) => x.id === byId) : undefined;
  return { name: named ?? p?.name ?? null, site: p ? `https://${p.root_domain}` : null };
}
