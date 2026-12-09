import type { Ablehnung } from "@/lib/betrieb/vereine";

// Texte der Vereinsverwaltung im Betreiberbereich (Plan 4a, Abschnitt 3). Keine Meldung nennt
// Personendaten.

// "nicht_versandt": Die Handlung ist eingetragen, nur die Mail ging nicht hinaus.
export type HandlungsAntwort = "erledigt" | Ablehnung | "nicht_versandt" | "fehler";

export const ABLEHNUNG_TEXT: Record<Exclude<HandlungsAntwort, "erledigt">, string> = {
  gesperrt: "Das ist hier noch nicht möglich.",
  abgelehnt: "Die Anfrage kam nicht von dieser Seite. Bitte lade die Seite neu und versuch es noch einmal.",
  ungueltig: "Deine Sitzung gilt nicht mehr. Bitte melde dich neu an.",
  eingabe_fehler: "Bitte prüfe die Eingaben: alle Felder ausfüllen, Mail-Adresse vollständig.",
  schriftzeichen: "Name oder Kurzname enthält Zeichen, die im Material nicht darstellbar sind.",
  betreiber_adresse: "Diese Adresse ist als Betreiber eingetragen und kann keine Ansprechperson sein.",
  adresse_vergeben: "Diese Adresse gehört schon zu einer aktiven Ansprechperson.",
  schon_aktiv: "Der Verein hat schon eine aktive Ansprechperson. Nutze Ersetzen.",
  keine_person: "Der Verein hat keine aktive Ansprechperson. Setze zuerst eine ein.",
  nicht_gefunden: "Das gibt es nicht oder nicht mehr. Bitte lade die Seite neu.",
  schon_zurueckgezogen: "Der Verein ist aus dieser Aktion schon zurückgezogen.",
  zu_spaet: "Nach Ende und Nachfrist der Aktion ist kein Rückzug mehr möglich.",
  schon_freigeschaltet: "Die Aktion ist freigeschaltet. Das lässt sich nicht mehr ändern.",
  sponsor_geaendert: "Die Aktion hat sich gerade geändert. Bitte lade die Seite neu.",
  beendet: "Die Aktion ist beendet. Es kommen keine Vereine mehr hinzu.",
  hoechstzahl: "Die Höchstzahl der Vereine dieser Aktion ist erreicht.",
  schon_dabei: "Der Verein ist schon in dieser Aktion.",
  abhaengig: "Der Verein hat in dieser Aktion schon Zusage, Texte oder Rückzug. Entfernen geht nicht mehr.",
  kennung_vergeben: "Diese Kennung ist schon vergeben.",
  ohne_geld: "Ohne Betrag und Obergrenze lässt sich die Aktion nicht freischalten.",
  ohne_verein: "Ohne Verein lässt sich die Aktion nicht freischalten.",
  ohne_freigabe:
    "Es gibt keine Freigabe des Sponsors zum aktuellen Stand. Bitte frag die Freigabe an und schalte danach frei.",
  entwurf:
    "In Produktion lässt sich nicht freischalten, solange ein Einwilligungstext, der Zusagetext, ein Datenschutzhinweis, eine Mail, das Impressum oder die Datenschutzerklärung noch als Entwurf gekennzeichnet ist.",
  zu_frueh: "Das geht erst ab dem Beginn einer freigeschalteten Aktion.",
  schon_eingefroren: "Die Abrechnung dieser Aktion ist eingefroren. Das lässt sich nicht mehr ändern.",
  einfrieren_zu_frueh: "Einfrieren geht erst eine Stunde nach Ende und Nachfrist einer freigeschalteten Aktion.",
  summe_negativ: "Mit dieser Korrektur fiele die Summe des Vereins unter 0 €.",
  datum_fehler: "Das Datum darf nicht vor dem Tag des Einfrierens und nicht nach heute liegen.",
  keine_verlosung: "Diese Aktion hat keine Verlosung.",
  nicht_eingefroren: "Ausgelost wird erst nach dem Einfrieren der Abrechnung.",
  schon_ausgelost: "Diese Aktion ist schon ausgelost.",
  auslosen_vorbei: "Die Löschfrist ist vorbei. Auslosen geht nicht mehr, sonst wären nur noch Fans mit Werbe-Einwilligung im Lostopf.",
  los_nicht_aktiv: "Dieses Los ist nicht aktiv.",
  frist_gewinner_vorbei: "Die Frist für Gewinner ist abgelaufen. Es rückt niemand mehr nach und es geht keine Mail mehr hinaus.",
  daten_geloescht: "Die Daten dieses Gewinners sind gelöscht. Setz das Los auf „Verfallen“ oder vermerk die Übergabe.",
  antwortfrist_laeuft: "Die Antwortfrist läuft noch.",
  mail_fehler: "Die Mail ging gerade nicht hinaus. Bitte versuch es gleich noch einmal.",
  schon_benachrichtigt: "Dieser Gewinner ist schon benachrichtigt. Die Antwortfrist läuft ab der ersten Mail.",
  nicht_freigeschaltet: "Einen Sponsor-Link gibt es erst nach der Freischaltung der Aktion.",
  bericht_vorbei: "Der Bericht ist für den Sponsor nicht mehr abrufbar: 90 Tage nach dem Stichtag sind vorbei.",
  stand_geaendert: "Nicht gespeichert: Inzwischen kam ein Eintrag dazu. Bitte die Liste ansehen und neu prüfen.",
  regeln_fehlen: "Dafür braucht die Aktion zuerst alle Regeln. Ergänze sie unter „Einstellungen“.",
  regeln_gesperrt: "Vereine oder eine Freigabe hängen schon an der Aktion. Regeln lassen sich ändern, aber nicht mehr leeren.",
  passt_nicht: "Die Auswahl passt nicht mehr zum Stand, etwa weil schon gestrichen. Die Seite zeigt jetzt den aktuellen Stand.",
  nicht_versandt:
    "Eingetragen, aber die Mail ging nicht hinaus. Bitte lade mit dem Knopf „Einladen“ auf der Seite des Vereins erneut ein.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

export function texte(erledigt: string): Record<HandlungsAntwort, string> {
  return { erledigt, ...ABLEHNUNG_TEXT };
}

export const ANGELEGT = texte("Der Verein ist angelegt. Eingeladen wird erst per Knopf auf seiner Seite.");
export const GEAENDERT = texte("Gespeichert.");
export const EINGELADEN = texte("Eingeladen. Die Mail mit dem Link ist verschickt.");
export const EINGESETZT = texte("Die Person ist eingesetzt und eingeladen. Die Mail ist verschickt.");
export const ERSETZT = texte("Ersetzt. Die neue Person ist eingeladen, die bisherige hat keinen Zugang mehr.");
export const GELOESCHT = texte("Name und Mail sind gelöscht, Sitzungen und Links beendet.");
export const ZURUECKGEZOGEN = texte(
  "Rückzug eingetragen. Die Aktionsseite nimmt keine Anmeldungen mehr an, bis dahin bestätigte Teilnahmen bleiben gezählt.",
);

/** Gründe eines Rückzugs, wie sie die Oberfläche zeigt. Gespeichert wird nur der Schlüssel. */
export const RUECKZUG_GRUND_TEXT = {
  wunsch_des_vereins: "Wunsch des Vereins",
  verein_nicht_erreichbar: "Verein nicht erreichbar",
  sonstiges: "Sonstiges",
} as const;

export const FELD = {
  verein: "verein",
  ansprechperson: "ansprechperson",
  name: "name",
  kurzname: "kurzname",
  vorname: "vorname",
  nachname: "nachname",
  email: "email",
  datenEntfernen: "daten_entfernen",
  bestaetigt: "bestaetigt",
  aktionJeVerein: "aktion_je_verein",
  grund: "grund",
} as const;
