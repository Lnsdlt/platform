import Link from "next/link";
import type { ReactNode } from "react";

// Tabelle nach docs/design.md (Vorbild v5-tbl). Klassen statt eigener Tabellenkomponente,
// damit die Seiten ihre Tabellen wie gewohnt als HTML schreiben.

export const TABELLE = "w-full border-collapse text-[14px] leading-snug tabular-nums";
/** Spaltenkopf (thead th). */
export const KOPF =
  "border-b-[1.5px] border-schwarz px-2.5 py-2 text-left align-bottom text-[12px] leading-tight font-semibold text-grau";
/** Zelle (td). */
export const ZELLE = "border-b border-linie px-2.5 py-2 align-middle";
/** Zeilenkopf (tbody th scope="row"). */
export const ZEILENKOPF = "border-b border-linie px-2.5 py-2 text-left align-middle text-[14px] font-semibold text-schwarz";
/** Rechtsbündig für Zahlen. */
export const RECHTS = "text-right";

/**
 * Namens- oder Titellink in Tabellen und Listen. 13 px Polsterung oben und unten machen das
 * Klickziel 44 px hoch, ohne die Zeile zu verschieben (inline).
 */
export function NamensLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="py-[13px] font-semibold [overflow-wrap:anywhere] text-inherit underline decoration-[1.5px] underline-offset-[3px]"
    >
      {children}
    </Link>
  );
}

/** Eigenständiger Textlink, mindestens 44 px hoch. leise: grau und dünn unterstrichen. */
export function Textlink({ href, children, leise }: { href: string; children: ReactNode; leise?: boolean }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className={`relative inline-flex min-h-11 items-center underline underline-offset-[3px] ${
        leise ? "font-normal text-grau decoration-1" : "font-semibold text-inherit decoration-[1.5px]"
      }`}
    >
      {children}
    </Link>
  );
}
