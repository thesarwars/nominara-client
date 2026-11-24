"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { trackCompetitor } from "@/lib/api/competitors";
import { ApiError, unwrap } from "@/lib/api/errors";
import { confirmProposedCompetitors, getDiscovery } from "@/lib/api/projects";
import { qk } from "@/lib/query/keys";
import { inputCls } from "@/components/onboarding/Frame";
import { Button } from "@/components/ui/Button";

/** A refusal in plain words: a duplicate is named; the cap and plan refusals already arrive worded (lib/api/errors). */
function refusal(e: Error, name: string): string {
  if (e instanceof ApiError && e.status === 409) return `${name} is already tracked.`;
  return e.message;
}

/**
 * Add a competitor by name (POST /projects/{id}/competitors), and accept discovery's proposals (STORY-044 AC5:
 * confirming through discovery creates the tracked rows up to the cap). A new project has no scan yet, so without
 * this the page offers nothing to track. `tracked` is the lower-cased names already tracked: their proposals are hidden.
 */
export function AddCompetitor({ ws, projectId, tracked, onTracked }: { ws: string; projectId: string; tracked: string[]; onTracked: (name: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const discovery = useQuery({ queryKey: qk.discovery(ws, projectId), queryFn: async () => unwrap(await getDiscovery(projectId)) });

  const add = useMutation({
    mutationFn: async (v: { name: string; domain: string }) => unwrap(await trackCompetitor(projectId, v.name, v.domain || null)),
    onSuccess: (_r, v) => {
      setName("");
      setDomain("");
      setError(null);
      onTracked(v.name);
    },
    onError: (e: Error, v) => setError(refusal(e, v.name)),
  });
  const accept = useMutation({
    mutationFn: async (n: string) => unwrap(await confirmProposedCompetitors(projectId, [{ name: n }])),
    onSuccess: (_r, n) => {
      setError(null);
      qc.invalidateQueries({ queryKey: qk.discovery(ws, projectId) });
      onTracked(n);
    },
    onError: (e: Error, n) => setError(refusal(e, n)),
  });

  const taken = new Set(tracked.map((t) => t.toLowerCase()));
  const proposed = (discovery.data?.competitors_proposed ?? []).filter((c) => !taken.has(c.name.toLowerCase()));

  return (
    <div data-testid="add-competitor" className="mt-4 space-y-3 border-t border-line pt-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (n) add.mutate({ name: n, domain: domain.trim() });
        }}
      >
        <label className="min-w-48 flex-1 text-xs/inherit font-medium text-fg-2">
          Competitor name
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Profound" />
        </label>
        <label className="min-w-48 flex-1 text-xs/inherit font-medium text-fg-2">
          Website (optional)
          <input className={inputCls} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" />
        </label>
        <Button type="submit" disabled={add.isPending}>
          Add competitor
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-ui text-critical">
          {error}
        </p>
      ) : null}
      {proposed.length > 0 ? (
        <div>
          <p className="text-xs/inherit font-medium text-fg-2">Suggested from your site</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {proposed.map((c) => (
              <li key={c.name} className="inline-flex items-center gap-2 rounded-md border border-line px-2 py-1 text-ui">
                <span className="text-fg">{c.name}</span>
                <span className="text-2xs text-muted">{c.basis}</span>
                <Button size="sm" aria-label={`Accept ${c.name}`} onClick={() => accept.mutate(c.name)} disabled={accept.isPending}>
                  Accept
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
