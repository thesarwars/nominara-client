"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useToasts } from "@/components/feedback/toast";
import { useActionItems } from "@/components/command-center/useActionItems";
import { blendRank } from "@/lib/format";
import { ProjectBlend } from "@/components/metrics";
import { personaDefaults } from "@/lib/persona";
import { minPlanFor } from "@/lib/plans/snapshot";
import { useWorkspaces } from "@/lib/session";
import { useWorkspaceStore, type ProjectSort } from "@/lib/stores/useWorkspaceStore";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";
import { BrandMark } from "./BrandMark";
import { useShell, useSignOut, useSwitchWorkspace } from "./useShell";

/**
 * Global left sidebar (ui-ux §1). Workspace-global: it never re-scopes on project navigation.
 * 248px; a 64px rail below 1280px (or when collapsed); a drawer below 900px (see AppShell).
 */
export function Sidebar({ rail = false, onNavigate }: { rail?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { me, ws, projects, zeroProjectTier, projectsMax, tier } = useShell();
  const sort = useWorkspaceStore((s) => s.projectSort);
  const setSort = useWorkspaceStore((s) => s.setProjectSort);
  const items = useActionItems(ws, tier === "normal");
  const label = rail ? "sr-only" : "";
  const defaults = personaDefaults(me.data?.persona);

  const list = [...(projects.data ?? [])].sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : sort === "recency"
        ? b.created_at.localeCompare(a.created_at)
        : sort === "tasks"
          ? b.open_task_count - a.open_task_count
          : blendRank(b) - blendRank(a),
  );
  const atLimit = projectsMax !== null && (projects.data?.length ?? 0) >= projectsMax;

  const nav = (href: string, icon: IconName, text: string, count?: string) => {
    const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
    return (
      <Link
        href={href}
        onClick={onNavigate}
        title={rail ? text : undefined}
        className={cx(
          "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium",
          active ? "bg-primary-soft text-primary-ink" : "text-fg-2 hover:bg-surface-2",
          rail && "justify-center",
        )}
      >
        <Icon name={icon} size={16} />
        <span className={cx("flex-1", label)}>{text}</span>
        {count !== undefined && !rail && <span className="tnum text-[12px] text-muted">{count}</span>}
      </Link>
    );
  };

  return (
    <nav aria-label="Workspace" className="flex h-full flex-col gap-1 px-2.5 py-3">
      <div className={cx("mb-2 px-1", rail && "flex justify-center px-0")}>
        <BrandMark compact={rail} />
      </div>
      <WorkspaceSwitcher rail={rail} />
      <div className="my-2 h-px bg-line" />
      {nav("/", "home", "Command Center")}
      {nav("/tools", "tools", "Tools")}
      {!zeroProjectTier && nav("/action-items", "tasks", "Action Items", items.items ? `${items.items.length}${items.hasMore ? "+" : ""}` : undefined)}
      {!zeroProjectTier && (
        <>
          <div className="my-2 h-px bg-line" />
          <div className={cx("flex items-center justify-between px-2.5 pb-1", rail && "sr-only")}>
            <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">Projects</span>
            <label className="sr-only" htmlFor="project-sort">
              Sort projects
            </label>
            <Select id="project-sort" size="xs" bare value={sort} onChange={(e) => setSort(e.target.value as ProjectSort)}>
              <option value="visibility">Visibility</option>
              <option value="name">Name</option>
              <option value="recency">Recency</option>
              <option value="tasks">Pending tasks</option>
            </Select>
          </div>
          <ul className="flex flex-col gap-0.5">
            {list.map((p) => {
              const active = pathname.startsWith(`/p/${p.slug}`);
              const spark = (Array.isArray(p.sparkline_30d) ? (p.sparkline_30d as (number | null)[]) : []).slice(-6);
              return (
                <li key={p.id}>
                  <Link
                    href={`/p/${p.slug}/${defaults.projectLandingTab}`}
                    onClick={onNavigate}
                    title={rail ? p.name : undefined}
                    className={cx("flex min-h-9 items-center gap-2 rounded-md px-2.5 py-1 text-[13px]", active ? "bg-primary-soft text-primary-ink" : "text-fg-2 hover:bg-surface-2", rail && "justify-center")}
                  >
                    <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded bg-surface-2 text-[10px] font-semibold text-fg-2">
                      {p.name.slice(0, 1)}
                    </span>
                    <span className={cx("min-w-0 flex-1", label)}>
                      <span className="block truncate">{p.name}</span>
                      {!rail && <ProjectBlend row={p} className="block text-xs text-fg" />}
                    </span>
                    {!rail && <MicroSpark values={spark} />}
                  </Link>
                </li>
              );
            })}
          </ul>
          {atLimit ? (
            <span className={cx("px-2.5 py-1 text-[12px] text-muted", rail && "sr-only")} title="Project limit reached">
              <Icon name="plus" size={13} className="mr-1 inline align-[-2px]" />
              New project — {projectsMax} of {projectsMax} used ·{" "}
              <Link href="/settings/plan" className="text-primary-ink hover:underline">
                {minPlanFor("projects.max", (v) => typeof v === "number" && v > (projectsMax ?? 0)) ? "upgrade or add a project" : "add a project"}
              </Link>
            </span>
          ) : (
            nav("/onboarding/project", "plus", "New project")
          )}
        </>
      )}
      <div className="flex-1" />
      {defaults.whiteLabelNav && nav("/settings/whitelabel", "layers", "White-label")}
      {nav("/settings/workspace", "settings", "Settings")}
      <UserMenu rail={rail} name={me.data?.user.name ?? ""} email={me.data?.user.email ?? ""} />
    </nav>
  );
}

function MicroSpark({ values }: { values: (number | null)[] }) {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return <span className="w-10" />;
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const pts = values
    .map((v, i) => (v === null ? null : `${(i / (values.length - 1)) * 40},${14 - ((v - lo) / Math.max(hi - lo, 0.1)) * 12}`))
    .filter(Boolean)
    .join(" ");
  return (
    <svg width="40" height="16" viewBox="0 0 40 16" aria-hidden className="shrink-0">
      <polyline points={pts} fill="none" stroke="var(--n-ramp-1)" strokeWidth="1.4" />
    </svg>
  );
}

export function WorkspaceSwitcher({ rail }: { rail: boolean }) {
  const { ws } = useShell();
  const list = useWorkspaces();
  const switchTo = useSwitchWorkspace();
  const push = useToasts((t) => t.push);
  const current = list.data?.find((w) => w.workspace_id === ws);
  return (
    <Menu.Root>
      <Menu.Trigger className={cx("flex h-10 w-full items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-left hover:bg-surface-2", rail && "justify-center px-0")}>
        <span className="grid size-6 shrink-0 place-items-center rounded bg-fg text-[11px] font-semibold text-surface">{(current?.name ?? "W").slice(0, 1)}</span>
        <span className={cx("min-w-0 flex-1", rail && "sr-only")}>
          <span className="block truncate text-[13px] font-semibold text-fg">{current?.name ?? "Workspace"}</span>
          <span className="block text-[11px] text-muted capitalize">{current ? `${current.plan_key} plan` : ""}</span>
        </span>
        {!rail && <Icon name="chevronDown" size={14} className="text-muted" />}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="start" sideOffset={6} className="z-50 min-w-[240px] rounded-lg border border-line bg-surface p-1 shadow-pop">
          <Menu.Label className="px-2 py-1.5 text-[11px] font-semibold text-muted uppercase">Workspaces</Menu.Label>
          {list.data?.map((w) => (
            <Menu.Item
              key={w.workspace_id}
              onSelect={async () => {
                if (w.workspace_id === ws) return;
                // The menu closes on select, so a refusal is told through a toast (role=alert), never an inline error in a closed menu.
                if (!(await switchTo(w.workspace_id)))
                  push({ title: `Couldn't switch to ${w.name}`, body: `You are still in ${current?.name ?? "your current workspace"}.`, tone: "critical" });
              }}
              className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[highlighted]:bg-surface-2"
            >
              <span>
                {w.name} <span className="text-muted">· {w.relationship}</span>
              </span>
              {w.workspace_id === ws && <Icon name="check" size={14} className="text-primary" />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function UserMenu({ rail, name, email }: { rail: boolean; name: string; email: string }) {
  const signOut = useSignOut();
  const push = useToasts((t) => t.push);
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <Menu.Root>
      <Menu.Trigger className={cx("mt-1 flex w-full items-center gap-2 rounded-md border-t border-line px-1.5 pt-3 pb-1 text-left", rail && "justify-center")}>
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold text-fg-2">{initials || "·"}</span>
        <span className={cx("min-w-0 flex-1", rail && "sr-only")}>
          <span className="block truncate text-[13px] font-medium text-fg">{name}</span>
          <span className="block truncate text-[11px] text-muted">{email}</span>
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content side="top" align="start" sideOffset={6} className="z-50 min-w-[200px] rounded-lg border border-line bg-surface p-1 shadow-pop">
          <Menu.Item
            onSelect={async () => {
              if (!(await signOut())) push({ title: "Couldn't sign out", body: "You are still signed in. Try again.", tone: "critical" });
            }}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[highlighted]:bg-surface-2">
            <Icon name="logout" size={14} /> Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
