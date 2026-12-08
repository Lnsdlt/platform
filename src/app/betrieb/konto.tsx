"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { MENUEPUNKT } from "@/app/_bausteine/menue";
import type { AbmeldeAntwort } from "./texte";
import { ABMELDE_TEXT } from "./texte";

// Kontomenü (Entwurf BV5): Sitzungszeile, Betriebseinstellungen, Abmelden. Über <details>, damit
// es ohne JavaScript aufgeht. Abmelden ist ein Formular mit Server Action.

function Abmelden({ aktion }: { aktion: () => Promise<AbmeldeAntwort> }) {
  const [ergebnis, ausfuehren, laeuft] = useActionState<AbmeldeAntwort | null>(aktion, null);
  if (ergebnis === "abgemeldet")
    return (
      <p role="status" className="px-3 py-2 text-[14px]">
        {ABMELDE_TEXT.abgemeldet} <Link href="/betrieb/anmelden">Neu anmelden</Link>
      </p>
    );
  return (
    <form action={ausfuehren}>
      {ergebnis && (
        <p role="alert" className="px-3 py-2 text-[14px]">
          {ABMELDE_TEXT[ergebnis]}
        </p>
      )}
      <button type="submit" disabled={laeuft} className={MENUEPUNKT}>
        Abmelden
      </button>
    </form>
  );
}

export function Kontomenue({
  sitzungszeile,
  abmelden,
}: {
  sitzungszeile: string;
  abmelden: () => Promise<AbmeldeAntwort>;
}) {
  // Mit JavaScript schließt das Menü beim Seitenwechsel und mit Escape.
  const menue = useRef<HTMLDetailsElement>(null);
  const pfad = usePathname();
  useEffect(() => {
    if (menue.current) menue.current.open = false;
  }, [pfad]);
  return (
    <details
      ref={menue}
      onKeyDown={(e) => {
        if (e.key === "Escape" && menue.current?.open) {
          menue.current.open = false;
          menue.current.querySelector("summary")?.focus();
        }
      }}
      className="relative [&>summary::-webkit-details-marker]:hidden"
    >
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full px-3.5 text-[14px] leading-none font-semibold text-creme shadow-[inset_0_0_0_1.5px_var(--color-grau)]">
        Konto
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2.5 4.5 6 8l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="absolute top-[calc(100%+6px)] right-0 z-30 flex w-[min(320px,calc(100vw-32px))] flex-col rounded-xl bg-weiss p-1.5 text-schwarz shadow-[0_0_0_1px_var(--color-linie-stark)] auf-hell">
        <p className="px-3 py-2 text-[13px] leading-snug text-grau">{sitzungszeile}</p>
        <Link href="/betrieb/einstellungen" prefetch={false} className={MENUEPUNKT}>
          Betriebseinstellungen
        </Link>
        <Abmelden aktion={abmelden} />
      </div>
    </details>
  );
}
