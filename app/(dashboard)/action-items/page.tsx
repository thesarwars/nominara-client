"use client";

import Link from "next/link";
import { ActionItems } from "@/components/command-center/ActionItems";
import { useActionItems } from "@/components/command-center/useActionItems";
import { useShell } from "@/components/shell/useShell";
import { EmptyState } from "@/components/ui/States";

export default function ActionItemsPage() {
  const { ws, tier } = useShell();
  const items = useActionItems(ws, tier === "normal");
  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <header className="flex flex-col gap-1.5">
        <p className="font-mono text-2xs tracking-widest text-muted uppercase">Action items · across your projects</p>
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-fg">Action items</h1>
        <p className="text-ui text-fg-2">Every open task across the projects you can see, in one queue — ranked by impact, then severity, then age.</p>
      </header>
      {tier === "zero" ? (
        // Nothing was asked, so nothing may be reported as found: no "Nothing to act on", no count.
        <section
          aria-label="Cross-project action items"
          className="overflow-hidden rounded-xl border border-line bg-surface"
        >
          <EmptyState
            title="No projects yet"
            body="Action items come from projects, and this workspace has none. Run a tool to see what it finds."
            action={
              <Link
                href="/tools"
                className="inline-flex h-8 items-center rounded-lg border border-line-input px-3 text-xs/inherit font-medium text-fg hover:bg-surface-2"
              >
                Go to Tools
              </Link>
            }
          />
        </section>
      ) : (
        <ActionItems
          items={items.items}
          loading={items.loading || tier === "unknown"}
          error={items.error}
          onRetry={items.retry}
          hasMore={items.hasMore}
          loadingMore={items.loadingMore}
          onLoadMore={items.loadMore}
        />
      )}
    </div>
  );
}
