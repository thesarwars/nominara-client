"use client";

import { ActionItems } from "@/components/command-center/ActionItems";
import { useActionItems } from "@/components/command-center/useActionItems";
import { useShell } from "@/components/shell/useShell";

export default function ActionItemsPage() {
  const { ws, zeroProjectTier } = useShell();
  const items = useActionItems(ws, !zeroProjectTier);
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-6 py-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-fg">Action items</h1>
        <p className="text-[13px] text-muted">Every open task across the projects you can see, in one queue — ranked by impact, then severity, then age.</p>
      </header>
      <ActionItems
        items={items.items}
        loading={items.loading}
        error={items.error}
        onRetry={items.retry}
        hasMore={items.hasMore}
        loadingMore={items.loadingMore}
        onLoadMore={items.loadMore}
      />
    </div>
  );
}
