import type { CSSProperties, ReactNode } from "react";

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

/**
 * Seitentitel in Pliant. Laptop 30 px, am Handy höchstens 24 px und so klein, dass das längste
 * Wort in die Breite passt (BV5). Grundlage: ein Großbuchstabe in Pliant bei 125 % Breite ist
 * höchstens etwa 0,9 em breit; 32 px sind der Seitenrand.
 */
export function Seitentitel({ children }: { children: ReactNode }) {
  const laengstes = typeof children === "string" ? Math.max(...children.split(/\s+/).map((w) => w.length)) : 12;
  const groesse = `min(24px, calc((100vw - 32px) / ${(laengstes * 0.9).toFixed(1)}))`;
  return (
    <h1
      style={{ "--titel-handy": groesse } as CSSProperties}
      className="schrift-titel m-0 text-(length:--titel-handy) break-words hyphens-manual lg:text-[30px]"
    >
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

/** Überschrift zweiter Ebene innerhalb einer Seite. */
export const H2 = "m-0 text-[16px] leading-snug font-semibold";

/** Kennung gekürzt auf 8 Zeichen, die volle steht im title (BV5). */
export function Kennung({ id }: { id: string }) {
  return (
    <span title={id} className="tabular-nums">
      {id.slice(0, 8)}
    </span>
  );
}

/** Nebentext in Grau. */
export const META = "text-[13px] leading-snug text-grau";
