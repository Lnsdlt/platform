// Eingaben der Aktion im Betreiberbereich (Plan 4a, Abschnitt 4). Beträge ohne Gleitkomma in
// ganze Cent (Regel 14), Zeiten als Ortszeit in Europe/Berlin.

/** Größter Wert der Spalte integer. */
const GROESSTER_CENT_WERT = 2 ** 31 - 1;

/** "3", "3,5" oder "3,00" Euro in ganze Cent. Null bei allem anderen, auch bei 0. */
export function euroInCent(wert: unknown): number | null {
  if (typeof wert !== "string") return null;
  const t = /^(\d{1,8})(?:,(\d{1,2}))?$/.exec(wert.trim());
  if (!t) return null;
  const cent = Number(t[1]) * 100 + Number((t[2] ?? "").padEnd(2, "0"));
  return cent >= 1 && cent <= GROESSTER_CENT_WERT ? cent : null;
}

/** Ganze Zahl aus Ziffern im Bereich, sonst null. */
export function ganzzahl(wert: unknown, min: number, max: number): number | null {
  if (typeof wert !== "string" || !/^\d{1,7}$/.test(wert.trim())) return null;
  const n = Number(wert.trim());
  return n >= min && n <= max ? n : null;
}

const BERLIN = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Zeitpunkt als Eingabewert für datetime-local in Berlin, etwa 2027-07-15T10:00. */
export function berlinAnzeige(zeit: Date): string {
  return BERLIN.format(zeit).replace(" ", "T");
}

export type BerlinZeit = { art: "ok"; zeit: Date } | { art: "gibt_es_nicht" | "doppelt" | "ungueltig" };

/**
 * Liest "JJJJ-MM-TTTHH:MM" als Ortszeit in Berlin. Berlin liegt eine oder zwei Stunden vor UTC.
 * Passen beide Möglichkeiten, gibt es die Zeit doppelt (Oktober); passt keine, gibt es sie
 * nicht (März). Beides wird abgewiesen.
 */
export function berlinZeit(wert: unknown): BerlinZeit {
  if (typeof wert !== "string") return { art: "ungueltig" };
  const t = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wert.trim());
  if (!t) return { art: "ungueltig" };
  const [j, mo, ta, h, mi] = t.slice(1).map(Number);
  const alsUtc = Date.UTC(j, mo - 1, ta, h, mi);
  const probe = new Date(alsUtc);
  if (probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== ta || probe.getUTCHours() !== h) {
    return { art: "ungueltig" };
  }
  const passend = [1, 2]
    .map((stunden) => new Date(alsUtc - stunden * 3600_000))
    .filter((z) => berlinAnzeige(z) === wert.trim());
  if (passend.length === 0) return { art: "gibt_es_nicht" };
  if (passend.length === 2) return { art: "doppelt" };
  return { art: "ok", zeit: passend[0] };
}

/** Gespeicherte Cent als Eingabewert in Euro, etwa 350 als "3,50". Ohne Gleitkomma. */
export function centAlsEingabe(cent: number): string {
  return `${Math.trunc(cent / 100)},${String(cent % 100).padStart(2, "0")}`;
}

/**
 * Betrag mit Vorzeichen in Euro, etwa "-3,50" oder "+12", in ganze Cent (Plan 4b, Abschnitte 7
 * und 8). Null bei allem anderen, auch bei 0. Erlaubt ist auch das typografische Minus.
 */
export function euroMitVorzeichenInCent(wert: unknown): number | null {
  if (typeof wert !== "string") return null;
  const t = /^([+\-−]?)\s*(.*)$/.exec(wert.trim())!;
  const cent = euroInCent(t[2]);
  if (cent === null) return null;
  return t[1] === "-" || t[1] === "−" ? -cent : cent;
}

/** Datum aus einem Feld type="date", "JJJJ-MM-TT", das es im Kalender gibt. Sonst null. */
export function datum(wert: unknown): string | null {
  if (typeof wert !== "string") return null;
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(wert.trim());
  if (!t) return null;
  const [j, m, ta] = t.slice(1).map(Number);
  const probe = new Date(Date.UTC(j, m - 1, ta));
  return probe.getUTCFullYear() === j && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === ta ? t[0] : null;
}
