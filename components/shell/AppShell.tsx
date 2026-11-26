"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/errors";
import { useCommandBar } from "@/lib/stores/useCommandBar";
import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { CommandBar } from "./CommandBar";
import { RealtimeBridge } from "./RealtimeBridge";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { usePlanHint } from "@/lib/plans/use-plan-hint";
import { useShell } from "./useShell";

export function AppShell({ children }: { children: ReactNode }) {
  const { me, ws, ents } = useShell();
  // Decision 78(b): the plan key alone, for /pricing to mark the current plan. No API request is made from there.
  usePlanHint(ents.data?.plan_key);
  const collapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const cmd = useCommandBar((s) => s.open);
  const setCmd = useCommandBar((s) => s.setOpen);
  const toggleCmd = useCommandBar((s) => s.toggle);
  const [drawer, setDrawer] = useState(false);
  const qc = useQueryClient();
  const router = useRouter();
  // The proxy only checks that a session cookie exists, so a cookie whose session has expired, been
  // revoked, or (in demo mode) died with a dev-server restart still gets here. Clear it and sign in again.
  const signedOut = me.error instanceof ApiError && me.error.status === 401;

  useEffect(() => {
    if (!signedOut) return;
    const here = `${window.location.pathname}${window.location.search}`;
    void fetch("/api/auth/logout", { method: "POST" }).finally(() => {
      qc.clear();
      router.replace(`/onboarding/auth?mode=sign_in${here === "/" ? "" : `&next=${encodeURIComponent(here)}`}`);
    });
  }, [signedOut, qc, router]);

  // ⌘K / Ctrl+K from anywhere, in the capture phase so surfaces that capture keys cannot swallow it (FR-CMD-01).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        e.stopPropagation();
        toggleCmd();
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [toggleCmd]);

  if (signedOut) return null;
  if (me.isError) return <ErrorState message="Your session could not be loaded." onRetry={() => me.refetch()} />;

  return (
    <div className="flex min-h-dvh">
      <aside className={cx("sticky top-0 hidden h-dvh shrink-0 border-r border-sidebar-line bg-sidebar shell:block", collapsed ? "w-16" : "w-16 xl:w-62")}>
        <div className={cx("h-full", !collapsed && "xl:hidden")}>
          <Sidebar rail />
        </div>
        {!collapsed && (
          <div className="hidden h-full xl:block">
            <Sidebar />
          </div>
        )}
      </aside>
      <Dialog.Root open={drawer} onOpenChange={setDrawer}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim shell:hidden" />
          <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-70 bg-sidebar shadow-pop shell:hidden">
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Description className="sr-only">Workspace navigation</Dialog.Description>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenCommand={() => setCmd(true)} onOpenMenu={() => setDrawer(true)} />
        {ws && <RealtimeBridge ws={ws} />}
        <main className="flex min-w-0 flex-1 flex-col">
          {me.isLoading ? (
            <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
            children
          )}
        </main>
      </div>
      <CommandBar open={cmd} onOpenChange={setCmd} />
    </div>
  );
}
