"use client";

import Link from "next/link";
import { ActionItems } from "@/components/command-center/ActionItems";
import { useActionItems } from "@/components/command-center/useActionItems";
import { useShell } from "@/components/shell/useShell";
import { EmptyState } from "@/components/ui/States";

export default function ActionItemsPage() {
  const { ws, zeroProjectTier } = useShell();
  const items = useActionItems(ws, !zeroProjectTier);
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-6 py-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-fg">
          Action items
        </h1>
        <p className="text-[13px] text-muted">
          Every open task across the projects you can see, in one queue — ranked
          by impact, then severity, then age.
        </p>
      </header>
      {zeroProjectTier ? (
        // Nothing was asked, so nothing may be reported as found: no "Nothing to act on", no count.
        <section
          aria-label="Cross-project action items"
          className="rounded-lg border border-line bg-surface"
        >
          <EmptyState
            title="No projects yet"
            body="Action items come from projects, and this workspace has none. Run a tool to see what it finds."
            action={
              <Link
                href="/tools"
                className="inline-flex h-8 items-center rounded-md border border-line px-3 text-[12px] font-medium text-fg-2 hover:bg-surface-2"
              >
                Go to Tools
              </Link>
            }
          />
        </section>
      ) : (
        <ActionItems
          items={items.items}
          loading={items.loading}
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
