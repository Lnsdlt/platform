// Gründe einer Korrektur nach dem Stichtag (Plan 4b, Abschnitte 2 und 7): feste Liste ohne
// Freitext (Regel 2) und ihre Texte, eine Quelle für Betreiberbereich und Vereinsbereich. Ohne
// Importe wie streichgruende.ts.

export const KORREKTUR_GRUENDE = ["nachzahlung", "rueckforderung", "fehler_abrechnung", "sonstiges"] as const;
export type KorrekturGrund = (typeof KORREKTUR_GRUENDE)[number];

/** Text je Grund. Gespeichert wird nur der Schlüssel. */
export const KORREKTUR_GRUND_TEXT: Record<KorrekturGrund, string> = {
  nachzahlung: "Nachzahlung",
  rueckforderung: "Rückforderung",
  fehler_abrechnung: "Fehler in der Abrechnung",
  sonstiges: "Sonstiges",
};
