import type { KampagnentypName } from "@/kampagnentypen";
import type { AktionsAblehnung, AktionsFelder, Zustand } from "@/lib/betrieb/aktionen";
import { ABLEHNUNG_TEXT } from "../vereine/texte";

// Texte der Aktionen im Betreiberbereich (Plan 4a, Abschnitt 4). Keine Meldung nennt Personendaten.

export type AktionsAntwort =
  | "erledigt"
  | AktionsAblehnung
  | "nicht_versandt"
  | "unvollstaendig"
  | "teilweise"
  | "unbestaetigt"
  | "fehler";

const ABLEHNUNG: Record<Exclude<AktionsAntwort, "erledigt">, string> = {
  ...ABLEHNUNG_TEXT,
  eingabe_fehler:
    "Bitte prüfe die Eingaben: alle Pflichtfelder ausfüllen, Beträge mit höchstens zwei Nachkommastellen, Ende nach dem Beginn, Mindestalter nur mit Altersabfrage, Verlosungstext, Kopplung, Preis, Gewinnerzahl (1 bis 10) und Fristen der Verlosung genau mit Verlosung.",
  schriftzeichen: "Der Name enthält Zeichen, die im Material nicht darstellbar sind.",
  zeit_gibt_es_nicht: "Diese Uhrzeit gibt es wegen der Umstellung auf Sommerzeit nicht. Bitte wähle eine andere.",
  zeit_doppelt: "Diese Uhrzeit gibt es wegen der Umstellung auf Winterzeit zweimal. Bitte wähle eine andere.",
  betrag_fehler: "Die Obergrenze darf nicht unter dem Betrag je Teilnahme liegen.",
  fristen_fehler:
    "Die Prüffrist muss länger sein als Nachfrist plus eine Stunde, und die Löschfrist ohne Werbe-Einwilligung mindestens so lang wie die Prüffrist, mit Verlosung mindestens Prüffrist plus 14 Tage.",
  unvollstaendig:
    "Nur ein Teil ist eingeladen, dann brach es ab. Die Mails der Eingeladenen sind verschickt. Bitte lade die Seite neu und versuch es noch einmal.",
  nicht_versandt:
    "Eingetragen, aber mindestens eine Mail ging nicht hinaus. Bitte lade mit dem Knopf „Einladen“ in der Zeile des Vereins erneut ein.",
  unbestaetigt: "Bitte bestätige den Schritt zuerst. Er lässt sich nicht zurücknehmen.",
  teilweise:
    "Freigeschaltet, aber nicht alle Benachrichtigungen gingen hinaus. Sie bleiben offen und gehen mit dem Knopf auf der Startseite erneut.",
};

function texte(erledigt: string): Record<AktionsAntwort, string> {
  return { erledigt, ...ABLEHNUNG };
}

export const SPONSOR_ANGELEGT = texte("Der Sponsor ist angelegt.");
export const SPONSOR_GEAENDERT = texte("Der Name des Sponsors ist geändert.");
export const AKTION_ANGELEGT = texte("Die Aktion ist im Entwurf angelegt.");
export const AKTION_GESPEICHERT = texte("Gespeichert.");
export const HINZUGEFUEGT = texte("Hinzugefügt. Eingeladen wird erst per Knopf.");
export const ENTFERNT = texte("Der Verein ist aus der Aktion entfernt.");
export const KENNUNG_GEAENDERT = texte("Die Kennung ist geändert.");
export const EINGELADEN = texte("Eingeladen. Die Mail mit dem Link ist verschickt.");
export const ALLE_EINGELADEN = texte("Alle noch nicht eingeladenen Vereine mit Ansprechperson sind eingeladen.");
export const FREIGABE_ANGEFRAGT = {
  ...texte("Angefragt. Die Mail mit dem Link ist verschickt. Eine ältere offene Anfrage ist, falls es eine gab, widerrufen."),
  nicht_versandt: "Angefragt, aber die Mail ging nicht hinaus. Bitte frag noch einmal an, das widerruft diese Anfrage.",
};
export const FREIGABE_WIDERRUFEN = texte("Die Anfrage ist widerrufen. Name und Mail sind entfernt.");
export const NAME_ENTFERNT = texte("Der Name ist entfernt. Die Freigabe bleibt als Nachweis.");
export const FREISCHALTEN_HINWEIS =
  "Freischalten geht nur mit mindestens einem Verein, höchstens der Höchstzahl und einer Freigabe des Sponsors zum aktuellen Stand. Danach lässt sich die Aktion nicht mehr ändern. Die Vereine mit Zusage bekommen eine Mail.";
export const FREIGESCHALTET = texte(
  "Die Aktion ist freigeschaltet. Die Vereine mit Zusage und Ansprechperson sind benachrichtigt, zusammen mit allen anderen offenen Benachrichtigungen. Was noch offen ist, zeigt die Startseite.",
);

export const KAMPAGNENTYP_TEXT: Record<KampagnentypName, string> = {
  geld_je_teilnahme: "Geld je Teilnahme",
};

export const ZUSTAND_TEXT: Record<Zustand, string> = {
  entwurf: "Entwurf",
  freigeschaltet: "freigeschaltet, noch nicht begonnen",
  laeuft: "läuft",
  beendet: "beendet",
};

/** Namen der Formularfelder einer Aktion. Gleich den Schlüsseln von AktionsFelder. */
export const AKTIONSFELDER = [
  "sponsor",
  "titel",
  "region",
  "kampagnentyp",
  "hoechstzahl",
  "fristFreigabeName",
  "beginn",
  "ende",
  "nachfrist",
  "fristUnbestaetigt",
  "pruefFrist",
  "loeschfristOhneWerbung",
  "werbeEinwilligung",
  "altersabfrage",
  "mindestalter",
  "verlosung",
  "gekoppelt",
  "textDatenschutz",
  "textWerbung",
  "textVerlosung",
  "verlosungPreis",
  "verlosungGewinner",
  "verlosungAntwortTage",
  "fristGewinnerTage",
  "betrag",
  "obergrenze",
] as const satisfies readonly (keyof AktionsFelder)[];

export const FELD = {
  aktion: "aktion",
  sponsorId: "sponsor_id",
  name: "name",
  verein: "verein",
  aktionJeVerein: "aktion_je_verein",
  kennung: "kennung",
  email: "email",
  anfrage: "anfrage",
  freigabe: "freigabe",
  teilnahme: "teilnahme",
  grund: "grund",
  abrechnungVerein: "abrechnung_verein",
  betrag: "betrag",
  datum: "datum",
  los: "los",
  /** Bestätigung vor Freischalten und Einfrieren (Entwurf BV5), Wert "ja". */
  bestaetigt: "bestaetigt",
} as const;

export const GESTRICHEN = texte(
  "Gestrichen. Der sichtbare Zähler bleibt bis zum Stichtag gleich, die Streichung wirkt in der Abrechnung.",
);
export const AUFGEHOBEN = texte("Die Streichung ist aufgehoben.");
export const BEHALTEN = texte("Als geprüft vermerkt. Die Teilnahmen zählen weiter; offen auffällig sind sie nicht mehr.");
export const EINGEFROREN = texte(
  "Die Abrechnung ist eingefroren. Streichen und Aufheben gehen nicht mehr; Korrekturen kommen als neue Einträge.",
);
export const KORREKTUR_EINGETRAGEN = {
  ...texte("Die Korrektur ist eingetragen. Der Verein sieht sie mit Grund in seinem Stand."),
  eingabe_fehler: "Bitte gib einen Betrag ungleich 0 mit höchstens zwei Nachkommastellen und einen Grund aus der Liste an.",
};
export const VERMERKT = {
  ...texte("Der Vermerk ist eingetragen."),
  eingabe_fehler: "Bitte gib ein Datum und einen Betrag ungleich 0 mit höchstens zwei Nachkommastellen an.",
};
export const AUSZAHLUNG_HINWEIS =
  "Hometurf zahlt von Hand aus. Ein Vermerk ist nur ein Eintrag mit Datum und Betrag, keine Zahlung: plus für ausgezahlt, minus für zurückerhalten oder als Gegenbuchung zu einem Tippfehler. Nichts lässt sich ändern oder löschen, jeder Eintrag kommt neu dazu.";
export const KORREKTUR_HINWEIS =
  "Korrektur nach dem Stichtag: plus oder minus, mit Grund. Die Obergrenze gilt hier nicht, die Summe des Vereins fällt aber nie unter 0 €. Der Verein sieht Betrag und Grund in seinem Stand, eine Mail bekommt er nicht.";
/** Anfang von EINFRIEREN_HINWEIS für den Bestätigungsdialog (BV5). */
export const EINFRIEREN_KURZ =
  "Einfrieren rechnet je Verein mit Zusage gezählte und gestrichene Teilnahmen und den Grundbetrag. Danach lässt sich nichts mehr streichen.";
export const EINFRIEREN_HINWEIS =
  "Einfrieren rechnet je Verein mit Zusage gezählte und gestrichene Teilnahmen und den Grundbetrag. Danach lässt sich nichts mehr streichen. Hast du bis zum Ende der Prüffrist nicht eingefroren, friert der tägliche Lauf ein.";

// ---- Verlosung (Plan 4b, Abschnitt 9) ----

export const VERLOSUNG_HINWEIS =
  "Ausgelost wird einmal unter den gezählten, nicht gestrichenen Teilnahmen mit bestätigter Einwilligung zur Verlosung, deren Fan seine Daten nicht gelöscht hat, auch aus zurückgezogenen Vereinen. Gezogen werden die Gewinner und 3 Ersatzgewinner in fester Reihenfolge. Du siehst nur Rang und Kurznummer.";
export const GEWINNER_HINWEIS =
  "Die Plattform schickt dem Gewinner eine feste Mail von Hometurf mit Preis, Antwortfrist und Kurznummer als Bezug. Seine Antwort kommt ins Postfach von Hometurf. Die Postadresse fragst du dort ab und löschst sie nach dem Versand. Nach Ablauf der Antwortfrist setzt du das Los auf „Verfallen“, dann rückt der nächste Ersatzgewinner nach.";
export const AUSGELOST = texte("Ausgelost. Die Gewinner stehen unten, benachrichtigt wird je Los per Knopf.");
export const GEWINNER_BENACHRICHTIGT = texte("Die Gewinnermail ist verschickt. Die Antwortfrist läuft ab der ersten Mail.");
export const LOS_VERFALLEN = texte("Das Los ist verfallen. Rückt ein Ersatzgewinner nach, steht er jetzt als aktiv da.");
export const PREIS_UEBERGEBEN = texte("Die Übergabe ist vermerkt. Das bleibt so, auch wenn der Fan später seine Daten löscht.");

// ---- Sponsor-Link und Bericht (Plan 4b, Abschnitt 10) ----

export const SPONSOR_LINK_HINWEIS =
  "Ein Link je Aktion für Zwischenstand und Abschlussbericht. Er wird nur einmal angezeigt, gespeichert ist nur ein Prüfwert. Schick ihn selbst an den Sponsor. Ein neuer Link macht den alten ungültig. Nach dem Stichtag gilt er noch 90 Tage.";
export const SPONSOR_LINK_ERZEUGT = texte(
  "Der Link ist erzeugt und steht unten. Kopier ihn jetzt, er wird nicht noch einmal angezeigt. Ein älterer Link gilt nicht mehr.",
);
export const SPONSOR_LINK_WIDERRUFEN = {
  ...texte("Der Link ist widerrufen. Der Sponsor kann den Bericht damit nicht mehr abrufen."),
  nicht_gefunden: "Es gibt keinen gültigen Link mehr zum Widerrufen.",
};
