// Texte und Feldnamen des Vereinsbereichs. Schlichtes HTML ohne eigene Gestaltung [P4].

export type LoginAntwort =
  | { art: "angenommen" }
  | { art: "eingabe_fehler" }
  | { art: "abgelehnt" }
  | { art: "gesperrt" }
  | { art: "fehler" };

export const LOGIN_TEXT: Record<LoginAntwort["art"], string> = {
  angenommen:
    "Danke. Wenn diese Adresse bei einem Verein eingetragen ist, kommt in den nächsten Minuten ein Link zum Anmelden.",
  eingabe_fehler: "Bitte gib eine gültige E-Mail-Adresse ein.",
  abgelehnt: "Die Anfrage kam nicht von dieser Seite. Bitte lade die Seite neu und versuch es noch einmal.",
  gesperrt: "Das ist hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

export const LOGIN_FELD = { email: "email", falle: "webseite", marke: "marke" } as const;

export type EinloeseAntwort = { art: "ungueltig" | "abgelehnt" | "gesperrt" | "fehler" };

export const EINLOESE_TEXT: Record<EinloeseAntwort["art"], string> = {
  ungueltig: "Dieser Link gilt nicht mehr. Er ist schon benutzt oder abgelaufen. Fordere einen neuen an.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const EINLOESE_FELD = { token: "token" } as const;

export type AbmeldeAntwort = "abgemeldet" | "abgelehnt" | "fehler";

export const ABMELDE_TEXT: Record<AbmeldeAntwort, string> = {
  abgemeldet: "Du bist abgemeldet.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  fehler: LOGIN_TEXT.fehler,
};

/** Rückzug einer Zusage (Plan 4a, Abschnitt 7). Der Verein behält Zugang und Zahlen. */
export const ZURUECKGEZOGEN_TEXT =
  "Euer Verein ist aus dieser Aktion zurückgezogen. Zusage, Freigaben, KI-Vorschläge und Material gibt es dafür nicht mehr.";

export type ZusageAntwort =
  | "zugesagt"
  | "schon_zugesagt"
  | "geaendert"
  | "beendet"
  | "zurueckgezogen"
  | "keine_einstellungen"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt"
  | "fehler";

export const ZUSAGE_TEXT: Record<ZusageAntwort, string> = {
  zugesagt: "Danke, die Zusage ist gespeichert.",
  schon_zugesagt: "Für diese Aktion liegt schon eine Zusage vor.",
  geaendert: "Die Werte haben sich geändert, bitte neu lesen. Die Seite zeigt jetzt die aktuellen Werte.",
  beendet: "Die Aktion ist beendet. Eine Zusage ist nicht mehr möglich.",
  zurueckgezogen: ZURUECKGEZOGEN_TEXT,
  keine_einstellungen: "Für diese Aktion fehlen noch Einstellungen. Eine Zusage ist noch nicht möglich.",
  ungueltig: "Du bist nicht mehr angemeldet, oder die Aktion gehört nicht zu deinem Verein.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const ZUSAGE_FELD = { aktionJeVerein: "aktion_je_verein", pruefwert: "pruefwert" } as const;

export const ZUSTAND_TEXT = {
  zusage_offen: "Noch keine Zusage.",
  einstellungen_fehlen: "Noch keine Zusage. Hometurf trägt die Werte der Aktion noch ein.",
  wartet_auf_freischaltung: "Zugesagt. Die Aktion wartet auf die Freischaltung durch Hometurf.",
  vor_beginn: "Zugesagt und freigeschaltet. Die Aktion hat noch nicht begonnen.",
  laeuft: "Zugesagt. Die Aktion läuft.",
  beendet: "Die Aktion ist beendet.",
  zurueckgezogen: "Euer Verein ist aus dieser Aktion zurückgezogen. Neue Teilnahmen sind nicht mehr möglich, bis dahin bestätigte bleiben gezählt.",
  beendet_ohne_zusage: "Die Aktion ist beendet. Dein Verein hat nicht zugesagt.",
} as const;

export const NEU_ZUSAGEN_TEXT =
  "Bitte neu zusagen: Seit der Zusage eures Vereins haben sich Werte der Aktion oder der Zusagetext geändert.";

export const VORGEMERKT_TEXT =
  "Euer Verein hat einer früheren Aktion dieser Art zugestimmt. Diese Zusage gilt auch hier, sobald Hometurf die Aktion freischaltet. Du bekommst dann eine Mail mit den endgültigen Werten.";

export const OBERGRENZE_TEXT = "Die Obergrenze ist erreicht. Weitere Teilnahmen bringen kein zusätzliches Geld.";

export type WappenAntwort =
  | "gespeichert"
  | "unveraendert"
  | "zu_gross"
  | "format"
  | "rechte_fehlen"
  | "eingabe_fehler"
  | "begrenzt"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt"
  | "fehler";

export const WAPPEN_TEXT: Record<WappenAntwort, string> = {
  gespeichert: "Danke, das Wappen ist gespeichert.",
  unveraendert: "Dieses Wappen ist schon gespeichert.",
  zu_gross: "Die Datei ist größer als 2 MB.",
  format: "Bitte lade ein PNG- oder JPEG-Bild hoch, das sich öffnen lässt.",
  rechte_fehlen: "Bitte bestätige, dass ihr das Wappen für die Aktion nutzen dürft.",
  eingabe_fehler: "Bitte wähle eine Datei aus.",
  begrenzt: "Heute sind keine weiteren Uploads möglich. Morgen geht es wieder.",
  ungueltig: "Du bist nicht mehr angemeldet.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const RECHTE_TEXT = "Wir dürfen dieses Wappen für die Aktion nutzen.";

export type FarbAntwort =
  | "gespeichert"
  | "unveraendert"
  | "eingabe_fehler"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt"
  | "fehler";

export const FARB_TEXT: Record<FarbAntwort, string> = {
  gespeichert: "Danke, die Farbe ist gespeichert.",
  unveraendert: "Diese Farbe ist schon gespeichert.",
  eingabe_fehler: "Bitte gib eine Farbe in der Form #rrggbb an.",
  ungueltig: "Du bist nicht mehr angemeldet.",
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const FARB_FELD = { farbe: "farbe" } as const;

export type FreigabeAntwort =
  | "freigegeben"
  | "unveraendert"
  | "veraltet"
  | "keine_zusage"
  | "beendet"
  | "zurueckgezogen"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt"
  | "fehler";

export const FREIGABE_TEXT: Record<FreigabeAntwort, string> = {
  freigegeben: "Danke, der Text ist freigegeben.",
  unveraendert: "Dieser Text ist schon freigegeben.",
  veraltet:
    "Der Text oder die Kennzeichnung als Werbung hat sich geändert. Die Seite zeigt jetzt die aktuelle Fassung.",
  keine_zusage: "Texte kann euer Verein erst nach der Zusage freigeben.",
  beendet: "Die Aktion ist beendet. Eine Freigabe ist nicht mehr möglich.",
  zurueckgezogen: ZURUECKGEZOGEN_TEXT,
  ungueltig: ZUSAGE_TEXT.ungueltig,
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const FREIGABE_FELD = {
  aktionJeVerein: "aktion_je_verein",
  vorlage: "vorlage",
  textvorschlag: "textvorschlag",
  kennzeichnung: "kennzeichnung",
} as const;

export type KiAntwort =
  | "vorgeschlagen"
  | "rueckfall"
  | "begrenzt"
  | "nicht_verfuegbar"
  | "keine_zusage"
  | "beendet"
  | "zurueckgezogen"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt"
  | "fehler";

/** Antworten auf "KI-Vorschlag holen" (Plan 3, Abschnitt 6). */
export const KI_TEXT: Record<KiAntwort, string> = {
  vorgeschlagen: "Die KI hat einen Vorschlag gemacht. Er gilt erst, wenn ihr ihn freigebt.",
  rueckfall: "Vorschlag nicht verfügbar, hier die Vorlage.",
  begrenzt: "Für diese Aktion gibt es keine weiteren KI-Vorschläge. Es gelten die festen Vorlagen.",
  nicht_verfuegbar: "KI-Vorschläge sind gerade ausgeschaltet. Es gelten die festen Vorlagen.",
  keine_zusage: "KI-Vorschläge gibt es erst nach der Zusage.",
  beendet: "Die Aktion ist beendet. Es gibt keine KI-Vorschläge mehr.",
  zurueckgezogen: ZURUECKGEZOGEN_TEXT,
  ungueltig: ZUSAGE_TEXT.ungueltig,
  abgelehnt: LOGIN_TEXT.abgelehnt,
  gesperrt: LOGIN_TEXT.gesperrt,
  fehler: LOGIN_TEXT.fehler,
};

export const KI_FELD = {
  aktionJeVerein: "aktion_je_verein",
  kanal: "kanal",
  tonlage: "tonlage",
} as const;

export const FEHLT_TEXT = {
  wappen: "Es fehlt noch das Wappen.",
  farbe: "Es fehlt noch die Vereinsfarbe.",
  aushangtext: "Es ist noch kein Aushangtext freigegeben.",
} as const;

export const MATERIAL_TEXT = {
  vorschau:
    "Vorschau. Herunterladen und Kopieren gehen erst, wenn euer Verein zugesagt hat und Hometurf die Aktion freigeschaltet hat.",
  endgueltig: "Endgültige Fassung. Nur freigegebene Texte erscheinen hier.",
  keinText: "Noch kein Text freigegeben.",
  neuFreigeben:
    "Bitte Text neu freigeben. Eure bisherige Freigabe gehört zu einer anderen Vorlage als der, die der Sponsor freigegeben hat.",
} as const;
