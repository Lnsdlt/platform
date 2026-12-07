// Kalendertage als Text (Plan 4b, Abschnitt 8): ein Ort für Anzeige, CSV und Eingabe.

const BERLIN = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });

/** Tag eines Zeitpunkts in Europe/Berlin als "JJJJ-MM-TT". */
export function berlinTag(zeit: Date): string {
  return BERLIN.format(zeit);
}

/** "JJJJ-MM-TT" als "TT.MM.JJJJ". */
export function tagText(iso: string): string {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
}
