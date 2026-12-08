"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Ergebnis-Banner nach docs/design.md (Vorbild v5-banner). Erfolg mit role="status", Teilerfolg
// und Fehler mit role="alert". Der Fokus springt beim Erscheinen auf das Banner.
// „Meldung ausblenden“ erscheint nur mit JavaScript, weil es ohne nichts bewirken könnte.

export type BannerArt = "erfolg" | "achtung";

export function Banner({ art, children }: { art: BannerArt; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const [weg, setWeg] = useState(false);
  useEffect(() => {
    ref.current?.focus();
    if (knopf.current) knopf.current.hidden = false;
  }, []);
  if (weg) return null;
  const flaeche =
    art === "erfolg"
      ? "bg-weiss shadow-[inset_0_0_0_1.5px_var(--color-schwarz)]"
      : "bg-creme shadow-[inset_0_0_0_1.5px_var(--color-schwarz)]";
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={art === "erfolg" ? "status" : "alert"}
      className={`grid grid-cols-[24px_minmax(0,1fr)_auto] items-start gap-3 rounded-xl py-3 pr-2 pl-4 ${flaeche}`}
    >
      <span
        aria-hidden="true"
        className={`mt-px grid size-6 place-items-center rounded-full text-[14px] font-extrabold ${
          art === "erfolg" ? "bg-schwarz text-creme" : "bg-orange text-schwarz"
        }`}
      >
        {art === "erfolg" ? "✓" : "!"}
      </span>
      <div className="min-w-0 text-[15px] leading-snug">{children}</div>
      <button
          ref={knopf}
          hidden
          type="button"
          aria-label="Meldung ausblenden"
          onClick={() => setWeg(true)}
          className="-my-2 size-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent not-[[hidden]]:inline-grid hover:bg-creme"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="2">
            <path d="M2 2l10 10M12 2L2 12" strokeLinecap="round" />
          </svg>
        </button>
    </div>
  );
}
