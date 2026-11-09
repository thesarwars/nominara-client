"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

/**
 * Decision 78(c): the command bar opens a screen "prefilled". The server's prefill arrives as the screen's query string, and this is where
 * a screen reads it. The value seeds the field once per distinct prefill, so a second command to the same screen replaces it, and what the
 * operator types afterwards is theirs. A screen with no matching field reads nothing: the key is never an input it does not have.
 */
export function usePrefill(key: string): string | null {
  return validPrefill(key, useSearchParams()?.get(key) ?? null);
}

const MAX = 200;
/** A prefill is a suggestion from the address bar: bounded, free of control characters, and an email must look like one. Anything else is dropped, never repaired. */
export function validPrefill(key: string, v: string | null): string | null {
  if (v === null) return null;
  // eslint-disable-next-line no-control-regex
  if (v.trim() === "" || v.length > MAX || /[\u0000-\u001f\u007f]/.test(v)) return null;
  if (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return null;
  return v;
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
