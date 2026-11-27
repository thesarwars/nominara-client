"use client";

import { Icon } from "@/components/ui/Icon";
import { SLOT_NAME, THEME_ASSET_TYPES, type ThemeSlot } from "@/lib/theme/assets";

const HINT: Record<ThemeSlot, string> = {
  logo_light: "PNG, JPEG or WebP, up to 256 KB and 1200 × 400 px. Used on light backgrounds.",
  logo_dark: "PNG, JPEG or WebP, up to 256 KB and 1200 × 400 px. Used on dark backgrounds.",
  favicon: "PNG, JPEG or WebP, up to 100 KB and square.",
};

/**
 * One image slot of a theme: what is stored now, and a styled "Choose file" control. The native file input is visually hidden but stays
 * the focusable, labelled control (its label wraps it), so the visible button shows a focus ring and the keyboard path is unchanged.
 * `src` is already vetted by the caller (`editorLogoSrc`): this renders whatever it is given.
 */
export function ThemeAssetField({ slot, title, inputLabel, src, busy, error, onPick }: { slot: ThemeSlot; title: string; inputLabel: string; src: string | null; busy: boolean; error: string | null; onPick: (file: File) => void }) {
  return (
    <div className="space-y-1">
      <span className="block text-fg-2">{title}</span>
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-28 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-canvas px-1">
          {src ? <img src={src} alt={`${title} (current)`} className="max-h-full max-w-full object-contain" /> : <span className="text-2xs text-muted">No {SLOT_NAME[slot]} uploaded</span>}
        </span>
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-ui font-medium whitespace-nowrap text-fg transition-colors hover:bg-surface-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--n-primary)] has-[:disabled]:cursor-not-allowed has-[:disabled]:text-subtle">
          <Icon name="plus" size={14} />
          {busy ? "Uploading…" : src ? "Replace" : "Choose file"}
          <input
            type="file"
            className="sr-only"
            accept={THEME_ASSET_TYPES.join(",")}
            aria-label={inputLabel}
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onPick(file);
            }}
          />
        </label>
      </div>
      <span className="block text-xs/inherit text-muted">{HINT[slot]} Uploads save immediately.</span>
      {error && (
        <p role="alert" className="rounded-lg bg-critical-bg px-3.5 py-2.5 text-critical">
          {error}
        </p>
      )}
    </div>
  );
}
