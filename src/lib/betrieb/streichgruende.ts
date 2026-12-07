// Gründe einer Streichung (Plan 4b, Abschnitt 2): feste Liste ohne Freitext (Regel 2) und ihre
// Texte, eine Quelle für Betreiberbereich, Vereinsbereich und Mails. Ohne Importe: Die Mails an
// Vereine lädt das Skript aktion:freischalten direkt mit Node.

export const STREICH_GRUENDE = ["wegwerf", "haeufung", "muster", "hinweis"] as const;
export type StreichGrund = (typeof STREICH_GRUENDE)[number];

/** Text je Grund. Gespeichert wird nur der Schlüssel. */
export const STREICH_GRUND_TEXT: Record<StreichGrund, string> = {
  wegwerf: "Wegwerf-Adresse",
  haeufung: "Häufung derselben IP",
  muster: "Auffälliges Muster",
  hinweis: "Hinweis von außen",
};
