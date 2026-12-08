import type { ReactNode } from "react";

// Chips, Seitentitel, Schlüsselzahl und Panel nach docs/design.md.

export type ChipArt = "neutral" | "achtung" | "erledigt";

const CHIP: Record<ChipArt, string> = {
  neutral: "bg-creme text-schwarz shadow-[inset_0_0_0_1px_var(--color-chip-rand)]",
  achtung: "bg-orange text-schwarz",
  erledigt: "bg-transparent text-schwarz shadow-[inset_0_0_0_1.5px_var(--color-schwarz)]",
};

const ZEICHEN: Record<ChipArt, string | null> = { neutral: null, achtung: "!", erledigt: "✓" };

/** Chip: neutral, Achtung (nur Blockierendes und Fälliges) oder erledigt. Das Zeichen ist Schmuck, der Text trägt die Bedeutung. */
export function Chip({ art = "neutral", children }: { art?: ChipArt; children: ReactNode }) {
  const zeichen = ZEICHEN[art];
  return (
    <span
      className={`inline-flex max-w-full min-h-6 items-center gap-[5px] rounded-full px-2.5 py-0.5 text-[13px] leading-tight font-semibold whitespace-nowrap ${CHIP[art]}`}
    >
      {zeichen && (
        <span aria-hidden="true" className="font-extrabold">
          {zeichen}
        </span>
      )}
      {children}
    </span>
  );
}

/** Seitentitel in Pliant. Laptop 30 px, Handy höchstens 24 px; lange Wörter trennt der Browser (lang="de"). */
export function Seitentitel({ children }: { children: ReactNode }) {
  return (
    <h1 className="schrift-titel m-0 text-[clamp(18px,6.2vw,24px)] break-words hyphens-auto lg:text-[30px]">
      {children}
    </h1>
  );
}

/** Die eine Schlüsselzahl einer Ansicht in Pliant. Laptop 44 px, Handy höchstens 40 px. */
export function Schluesselzahl({ children }: { children: ReactNode }) {
  return <span className="schrift-zahl block text-[clamp(28px,10vw,40px)] lg:text-[44px]">{children}</span>;
}

/** Cremefarbene Fläche, etwa für den nächsten Schritt. */
export function Panel({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className="rounded-xl bg-creme p-5">
      {children}
    </section>
  );
}

/** Nebentext in Grau. */
export const META = "text-[13px] leading-snug text-grau";
