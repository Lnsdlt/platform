import Link from "next/link";
import type { ReactNode } from "react";

// Knöpfe nach docs/design.md (Vorbilder v5-btn, v5-btn2, v5-ib). Mindestens 44 px hoch.
// Ein Hauptknopf je Ansicht, nur wo ein Schritt ansteht.

export const KNOPF_HAUPT =
  "relative inline-flex max-w-full min-h-11 cursor-pointer items-center gap-2.5 rounded-full bg-orange py-1.5 pr-1.5 pl-[18px] text-left text-[15px] leading-tight font-bold text-schwarz no-underline disabled:cursor-not-allowed disabled:opacity-60";
export const KNOPF_NEBEN =
  "relative inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-transparent px-4 text-[14px] leading-tight font-semibold whitespace-nowrap text-schwarz no-underline shadow-[inset_0_0_0_1.5px_var(--color-schwarz)] disabled:cursor-not-allowed disabled:opacity-60";
const SYMBOL =
  "inline-grid size-11 cursor-pointer place-items-center rounded-full bg-transparent p-0 text-inherit hover:bg-creme";

/** Pfeil in der schwarzen Marke des Hauptknopfs. Rein dekorativ. */
export function Marke() {
  return (
    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-schwarz text-orange">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2">
        <path d="M3 8h9M8.5 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

type KnopfEigenschaften = { children: ReactNode; href?: string; disabled?: boolean; name?: string; value?: string };

/** Orangefarbener Hauptknopf: als Link mit href, sonst als Absendeknopf eines Formulars. */
export function Hauptknopf({ children, href, disabled, name, value }: KnopfEigenschaften) {
  const inhalt = (
    <>
      <span>{children}</span>
      <Marke />
    </>
  );
  if (href)
    return (
      <Link href={href} prefetch={false} className={KNOPF_HAUPT}>
        {inhalt}
      </Link>
    );
  return (
    <button type="submit" disabled={disabled} name={name} value={value} className={KNOPF_HAUPT}>
      {inhalt}
    </button>
  );
}

/** Nebenknopf mit Rand: als Link mit href, sonst als Absendeknopf eines Formulars. */
export function Nebenknopf({ children, href, disabled, name, value }: KnopfEigenschaften) {
  if (href)
    return (
      <Link href={href} prefetch={false} className={KNOPF_NEBEN}>
        {children}
      </Link>
    );
  return (
    <button type="submit" disabled={disabled} name={name} value={value} className={KNOPF_NEBEN}>
      {children}
    </button>
  );
}

/** Klassen für Elemente, die wie ein Symbolknopf aussehen sollen (etwa summary im Menü). */
export const SYMBOLKNOPF = SYMBOL;
