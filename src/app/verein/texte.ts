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
