// Texte und Feldnamen des Betreiberbereichs (Plan 4a, Abschnitt 10). Schlichtes HTML ohne eigene
// Gestaltung. Fehlermeldungen nennen nie Personendaten.

import type { PruefWarnung } from "@/lib/betrieb/ueberblick";
import { FRISTEN_WARNUNG_STUNDEN } from "@/lib/fristen/warnung";

export type LoginAntwort =
  | { art: "angenommen" }
  | { art: "eingabe_fehler" }
  | { art: "abgelehnt" }
  | { art: "gesperrt" }
  | { art: "fehler" };

export const LOGIN_TEXT: Record<LoginAntwort["art"], string> = {
  angenommen: "Danke. Wenn diese Adresse als Betreiber eingetragen ist, kommt in den nächsten Minuten ein Link zum Anmelden.",
  eingabe_fehler: "Bitte gib eine gültige E-Mail-Adresse ein.",
  abgelehnt: "Die Anfrage kam nicht von dieser Seite. Bitte lade die Seite neu und versuch es noch einmal.",
  gesperrt: "Das ist hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

export const LOGIN_FELD = { email: "email", falle: "webseite", marke: "marke" } as const;

export const AUS_TEXT = "Der Betreiberbereich ist hier nicht eingerichtet.";

export type CodeAntwort = {
  art:
    | "angemeldet"
    | "falsch"
    | "eingabe_fehler"
    | "vorsitzung_beendet"
    | "gesperrt_fehlversuche"
    | "nicht_entschluesselbar"
    | "veraltet"
    | "ungueltig"
    | "abgelehnt"
    | "gesperrt"
    | "fehler";
};

export const CODE_TEXT: Record<CodeAntwort["art"], string> = {
  angemeldet: "Angemeldet. Einen Moment …",
  falsch: "Der Code stimmt nicht. Nimm den aktuellen Code aus deiner Authenticator-App.",
  eingabe_fehler: "Bitte gib die sechs Ziffern aus deiner Authenticator-App ein.",
  vorsitzung_beendet: "Zu viele falsche Codes. Fordere einen neuen Link an.",
  gesperrt_fehlversuche:
    "Zu viele falsche Codes. Der Zugang dieser Adresse ist gesperrt, bis Hometurf ihn zurücksetzt.",
  nicht_entschluesselbar:
    "Dein zweiter Faktor lässt sich nicht mehr prüfen. Hometurf muss den Zugang zurücksetzen.",
  veraltet: "Der zweite Faktor hat sich inzwischen geändert. Bitte lade die Seite neu.",
  ungueltig: "Diese Anmeldung gilt nicht mehr. Fordere einen neuen Link an.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const CODE_FELD = { code: "code" } as const;

export type AbmeldeAntwort = "abgemeldet" | "abgelehnt" | "fehler";

export const ABMELDE_TEXT: Record<AbmeldeAntwort, string> = {
  abgemeldet: "Du bist abgemeldet.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  fehler: LOGIN_TEXT.fehler,
};

/** Lesbare Namen der Handlungen im Protokoll. */
export const HANDLUNG_TEXT: Record<string, string> = {
  link_eingeloest: "Link eingelöst",
  totp_eingerichtet: "Zweiter Faktor eingerichtet",
  angemeldet: "Angemeldet",
  vorsitzung_beendet_fehlversuche: "Vorsitzung nach Fehlversuchen beendet",
  gesperrt_fehlversuche: "Nach Fehlversuchen gesperrt",
  entschluesseln_gescheitert: "Entschlüsseln gescheitert",
  abgemeldet: "Abgemeldet",
  entfernt: "Aus der Liste entfernt",
  zurueckgesetzt: "Zurückgesetzt",
  verein_angelegt: "Verein angelegt",
  verein_geaendert: "Verein geändert",
  eingeladen: "Eingeladen",
  ansprechperson_eingesetzt: "Ansprechperson eingesetzt",
  ansprechperson_ersetzt: "Ansprechperson ersetzt",
  ansprechperson_geloescht: "Ansprechperson gelöscht",
  auskunft: "Auskunft heruntergeladen",
  angezeigt: "Personendaten angezeigt",
  zusage_zurueckgezogen: "Zusage zurückgezogen",
  sponsor_angelegt: "Sponsor angelegt",
  sponsor_geaendert: "Sponsor umbenannt",
  aktion_angelegt: "Aktion angelegt",
  aktion_geaendert: "Aktion geändert",
  verein_hinzugefuegt: "Verein zur Aktion hinzugefügt",
  verein_entfernt: "Verein aus der Aktion entfernt",
  kennung_geaendert: "Kennung geändert",
  benachrichtigt: "Benachrichtigung verschickt",
  freigabe_angefragt: "Freigabe beim Sponsor angefragt",
  freigabe_widerrufen: "Freigabe-Anfrage widerrufen",
  freigabe_name_entfernt: "Name in einer Freigabe entfernt",
  aktion_freigeschaltet: "Aktion freigeschaltet",
  teilnahme_gestrichen: "Teilnahme gestrichen",
  streichung_aufgehoben: "Streichung aufgehoben",
  teilnahme_behalten: "Teilnahme geprüft, bleibt",
  pruefansicht_angezeigt: "Prüfansicht angezeigt",
  abrechnung_eingefroren: "Abrechnung eingefroren",
  korrektur_eingetragen: "Korrektur eingetragen",
  auszahlung_vermerkt: "Auszahlung vermerkt",
  ausgelost: "Verlosung ausgelost",
  gewinner_benachrichtigt: "Gewinner benachrichtigt",
  los_verfallen: "Los verfallen",
  preis_uebergeben: "Preis übergeben",
  sponsor_link_erzeugt: "Sponsor-Link erzeugt",
  sponsor_link_widerrufen: "Sponsor-Link widerrufen",
  mail_nachgeholt: "Bestätigungsmail nachgeholt",
};

/** Startseite: Warnung zum Auslosen (Plan 4b, Abschnitt 1). */
export const VERLOSUNG_WARNUNG = {
  bald: "Bitte bald auslosen: Danach löscht die Frist die Fans ohne Werbe-Einwilligung, Auslosen geht dann nicht mehr.",
  vorbei: "Die Löschfrist ist vorbei, Auslosen geht nicht mehr.",
} as const;

/** Startseite: letzter Lauf der Fristen (Plan 4a, Abschnitte 8 und 9). */
export const FRISTEN_TEXT = {
  keinLauf: "Es gab noch keinen Lauf der Fristen.",
  warnung: `Der tägliche Lauf der Fristen fehlt seit mehr als ${FRISTEN_WARNUNG_STUNDEN} Stunden. Bitte die Zeitpläne in Vercel und die Logs von /api/fristen prüfen.`,
  // Startseite: zuerst die Folgen, die Technik nur aufgeklappt.
  folgen: "Fällige Daten werden nicht gelöscht, und Abrechnungen frieren nach der Prüffrist nicht ein.",
  technik: "Zeitplan in Vercel und die Logs von /api/fristen prüfen. Danach den Lauf von Hand anstoßen (docs/umgebungen.md).",
};

/** Zeitpunkt für Anzeigen im Betreiberbereich, ohne Sekunden, immer nach Europe/Berlin (BV5). */
export function zeitpunkt(datum: Date): string {
  return datum.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });
}

/** Zeitpunkt mit Sekunden, für das Protokoll und die Prüfansicht (Serien innerhalb einer Minute). */
export function zeitpunktGenau(datum: Date): string {
  return datum.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "medium" });
}

/** Datum ohne Uhrzeit, nach Europe/Berlin. */
export function datum(d: Date): string {
  return d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" });
}

/**
 * Zustand einer Aktion im Betreiberbereich (BV5): „Geplant · ab …“ statt „freigeschaltet, noch
 * nicht begonnen“, und „beendet“ getrennt in „Abrechnung offen“ und „abgerechnet“.
 */
export function betriebZustand(
  zustand: "entwurf" | "freigeschaltet" | "laeuft" | "beendet",
  beginn: Date,
  abgerechnet: boolean,
): string {
  if (zustand === "entwurf") return "Entwurf";
  if (zustand === "freigeschaltet") return `Geplant · ab ${datum(beginn)}`;
  if (zustand === "laeuft") return "läuft";
  return abgerechnet ? "abgerechnet" : "Abrechnung offen";
}

/** Text der Warnung zur Prüffrist auf der Startseite (Plan 4b, Abschnitt 1), Zeitpunkt nach Europe/Berlin. */
export function pruefWarnungText(w: PruefWarnung, pruefEnde: Date): string {
  const z = zeitpunkt(pruefEnde);
  if (w === "bald") return `Die Prüffrist endet am ${z}. Danach friert der tägliche Lauf die Abrechnung ein.`;
  if (w === "faellig") return `Die Prüffrist endete am ${z}. Der nächste tägliche Lauf friert die Abrechnung ein.`;
  return `Die Prüffrist endete am ${z}, aber die Abrechnung ist nicht eingefroren; der tägliche Lauf ist damit gescheitert. Bitte die Ursache beheben und von Hand einfrieren. Bis dahin bleiben die Prüfmerkmale liegen.`;
}
