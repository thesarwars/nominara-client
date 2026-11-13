"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { type ReactNode, useRef } from "react";
import { Icon } from "./Icon";

/** Right-side panel (Live Answer, displacement detail, task detail). */
export function Drawer({ open, onOpenChange, title, subtitle, children, footer }: { open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  // The drawers here are opened by URL state, so there is no Dialog.Trigger for Radix to hand focus back to (it focuses
  // `triggerRef`, which is empty, and focus fell to <body>). Remember the element focused when the drawer opens and return to it.
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Content
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(e) => {
            const el = opener.current;
            opener.current = null;
            if (el?.isConnected) {
              e.preventDefault();
              el.focus();
            }
          }}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-180 flex-col border-l border-line bg-surface shadow-pop">
          <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="text-title font-semibold text-fg">{title}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs/inherit text-muted">{subtitle ?? ""}</Dialog.Description>
            </div>
            <Dialog.Close className="rounded-md p-1 text-muted hover:bg-surface-2" aria-label="Close">
              <Icon name="x" size={16} />
            </Dialog.Close>
          </header>
          {/* Focusable so a keyboard user can scroll it when it holds nothing else focusable (axe scrollable-region-focusable). */}
          <div role="region" aria-label={`${typeof title === "string" ? title : "Drawer"} content`} tabIndex={0} className="flex-1 overflow-y-auto px-5 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
            {children}
          </div>
          {footer && <footer className="border-t border-line px-5 py-3">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
