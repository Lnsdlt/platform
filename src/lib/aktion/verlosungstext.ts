// Teilnahmebedingungen der Verlosung mit Platzhaltern (Plan 4b, Abschnitt 12). Der Text ist für
// alle Aktionen gleich und unveränderlich (Regel 6). Die Seite füllt ihn aus der Aktion. Diese
// Werte sind nach der Freischaltung gesperrt, also belegen Textversion und Aktion zusammen, was
// der Fan gesehen hat. Ältere Versionen ohne Platzhalter bleiben unverändert.

export interface Verlosungswerte {
  sponsor: string;
  preis: string;
  gewinner: number;
  antwortTage: number;
  beginn: Date;
  ende: Date;
  /** Ende plus Nachfrist: Bis dahin muss die Anmeldung bestätigt sein, sonst fehlt das Los. */
  bestaetigtBis: Date;
}

export const VERLOSUNG_PLATZHALTER = ["sponsor", "preis", "gewinner", "antwortfrist", "beginn", "ende", "bestaetigt_bis"] as const;

const MUSTER = new RegExp(`\\{(${VERLOSUNG_PLATZHALTER.join("|")})\\}`, "g");

const DATUM = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Setzt die Werte der Aktion in die Platzhalter. Ein Wert wird nie selbst als Platzhalter gelesen. */
export function verlosungstextFuellen(text: string, w: Verlosungswerte): string {
  const werte: Record<(typeof VERLOSUNG_PLATZHALTER)[number], string> = {
    sponsor: w.sponsor,
    preis: w.preis,
    gewinner: String(w.gewinner),
    antwortfrist: String(w.antwortTage),
    beginn: `${DATUM.format(w.beginn)} Uhr`,
    ende: `${DATUM.format(w.ende)} Uhr`,
    bestaetigt_bis: `${DATUM.format(w.bestaetigtBis)} Uhr`,
  };
  return text.replace(MUSTER, (_, n: keyof typeof werte) => werte[n]);
}
