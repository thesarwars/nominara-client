"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";

export interface RowAction {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Why it is disabled (shown under the label and read out with it). */
  reason?: string;
  tone?: "default" | "critical";
}

/** "More actions" menu for a table row. */
export function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg" aria-label={label}>
        <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden fill="currentColor">
          <circle cx="5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="19" cy="12" r="1.6" />
        </svg>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} className="z-50 min-w-[180px] rounded-lg border border-line bg-surface p-1 shadow-pop">
          {actions.map((a) => (
            <Menu.Item
              key={a.label}
              disabled={a.disabled}
              onSelect={a.onSelect}
              className={`flex cursor-pointer items-center rounded-md px-2 py-1.5 text-[13px] outline-none data-[disabled]:cursor-not-allowed data-[disabled]:text-subtle data-[highlighted]:bg-surface-2 ${a.tone === "critical" ? "text-critical" : "text-fg"}`}
            >
              <span className="flex flex-col">
                {a.label}
                {a.disabled && a.reason && <span className="text-[11px] font-normal text-muted">{a.reason}</span>}
              </span>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

