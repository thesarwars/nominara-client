import Link from "next/link";

export function BrandMark({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  return (
    <Link href="/" className={onDark ? "flex items-center gap-2 text-sidebar-fg" : "flex items-center gap-2 text-fg"} aria-label="Nominara home">
      <svg viewBox="0 0 24 24" width={22} height={22} aria-hidden>
        <rect width="24" height="24" rx="6" fill={onDark ? "var(--n-sidebar-fg)" : "var(--n-primary)"} />
        <path d="M7 17V7l10 10V7" fill="none" stroke={onDark ? "var(--n-sidebar)" : "var(--n-on-primary)"} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && <span className="text-title font-semibold tracking-tight">Nominara</span>}
    </Link>
  );
}
