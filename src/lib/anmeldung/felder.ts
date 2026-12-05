// Feldnamen des Anmeldeformulars. Formular und Server Action nutzen dieselben Namen.
export const FELD = {
  vorname: "vorname",
  nachname: "nachname",
  email: "email",
  werbung: "werbung",
  alter: "alter",
  /** Verstecktes Feld gegen Bots [P3]. */
  falle: "webseite",
  marke: "marke",
} as const;

/** Wert einer angehakten Checkbox. */
export const JA = "ja";
