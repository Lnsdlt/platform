export type AuskunftsAntwort =
  | { art: "angenommen" }
  | { art: "eingabe_fehler" }
  | { art: "gesperrt" }
  | { art: "fehler" };

export const AUSKUNFT_TEXT: Record<AuskunftsAntwort["art"], string> = {
  angenommen:
    "Danke. Wenn zu genau dieser Adresse Daten gespeichert sind, bekommst du sie in den nächsten Minuten per Mail.",
  eingabe_fehler: "Bitte gib eine gültige E-Mail-Adresse ein.",
  gesperrt: "Das ist hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

export const AUSKUNFT_FELD = { email: "email", falle: "webseite", marke: "marke" } as const;
