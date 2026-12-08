import type { ReactNode } from "react";
import { SYMBOLKNOPF } from "./knoepfe";

// ⋯-Menü nach docs/design.md (Vorbild v5-pop). Über <details>, damit es ohne JavaScript aufgeht.
// Einträge sind Links oder Formulare; Klasse MENUEPUNKT gibt ihnen 44 px Höhe.

const PUNKT =
  "flex min-h-11 w-full cursor-pointer items-center rounded-md border-0 bg-transparent px-3 text-left text-[14px] leading-tight font-medium whitespace-nowrap no-underline hover:bg-creme";
export const MENUEPUNKT = `${PUNKT} text-schwarz`;
/** Zerstörende Handlung wie „Entfernen“. Eigene Farbe statt Überschreiben: Tailwind ordnet nicht nach Reihenfolge. */
export const MENUEPUNKT_ZERSTOEREND = `${PUNKT} text-fehler`;

/** label: etwa „Weitere Handlungen für TuS Felsberg“. */
export function Menue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="relative [&>summary::-webkit-details-marker]:hidden">
      <summary aria-label={label} className={SYMBOLKNOPF}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
          <circle cx="4" cy="10" r="1.8" />
          <circle cx="10" cy="10" r="1.8" />
          <circle cx="16" cy="10" r="1.8" />
        </svg>
      </summary>
      <div className="absolute top-[calc(100%+4px)] right-0 z-30 flex min-w-[200px] flex-col rounded-xl bg-weiss p-1.5 shadow-[0_0_0_1px_var(--color-linie-stark)]">
        {children}
      </div>
    </details>
  );
}
