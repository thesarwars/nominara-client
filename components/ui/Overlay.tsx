"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

export function Pop({
  trigger,
  children,
  align = "start",
  className,
  open,
  onOpenChange,
  contentProps,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
  /** Controlled mode, for popovers that also open on hover (the content stays reachable: WCAG 1.4.13). */
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
  contentProps?: ComponentProps<typeof Popover.Content>;
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} sideOffset={6} className={cx("z-50 max-w-xs rounded-lg border border-line bg-surface p-3 text-[13px] text-fg-2 shadow-pop", className)} {...contentProps}>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide,
  initialFocus,
  fallbackFocus,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
  /** Where focus lands on open, instead of the first control. Focus still returns to whatever opened the dialog. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Where focus goes on close when the opener is gone or disabled (it may no longer be actionable), so it never falls to <body>. */
  fallbackFocus?: () => HTMLElement | null;
}) {
  // Radix returns focus only to a <Dialog.Trigger>; these dialogs are opened by a plain button, so remember what had focus.
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            if (!initialFocus?.current) return;
            e.preventDefault();
            initialFocus.current.focus();
          }}
          onCloseAutoFocus={(e) => {
            const back = opener.current;
            opener.current = null;
            const usable = back?.isConnected && back !== document.body && !(back as HTMLButtonElement).disabled;
            const target = usable ? back : (fallbackFocus?.() ?? null);
            if (!target) return;
            e.preventDefault();
            target.focus();
          }}
          className={cx("fixed top-1/2 left-1/2 z-50 w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface p-5 shadow-pop", wide ? "max-w-2xl" : "max-w-lg")}
        >
          <div className="mb-3 flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-[15px] font-semibold text-fg">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-0.5 text-[13px] text-muted">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close className="rounded-md p-1 text-muted hover:bg-surface-2" aria-label="Close">
              <Icon name="x" size={16} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
