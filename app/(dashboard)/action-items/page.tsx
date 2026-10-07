"use client";

import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@/lib/api/errors";
import { getActionItems } from "@/lib/api/workspaces";
import { qk } from "@/lib/query/keys";
import { ActionItems } from "@/components/command-center/ActionItems";
import { useShell } from "@/components/shell/useShell";

export default function ActionItemsPage() {
  const { ws } = useShell();
  const items = useQuery({ queryKey: qk.actionItems(ws ?? ""), queryFn: async () => unwrap(await getActionItems(ws!)), enabled: !!ws });
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-6 py-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-fg">Action items</h1>
        <p className="text-[13px] text-muted">Every open task across the projects you can see, in one queue — ranked by severity, then impact.</p>
      </header>
      <ActionItems items={items.data} loading={items.isLoading} error={items.isError ? items.error.message : null} onRetry={() => items.refetch()} />
    </div>
  );
}
