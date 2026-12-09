import { ABLEHNUNG_TEXT, type HandlungsAntwort } from "../vereine/texte";

// Texte zum Nachholen offener Bestätigungsmails auf der Startseite (Plan Bauschritt 5, 5-D2).
// Keine Meldung nennt Personendaten.

// "teilweise": Mindestens eine Mail ging nicht hinaus. Sie bleibt offen.
export type NachholAntwort = HandlungsAntwort | "teilweise";

export const NACHHOL_TEXT: Record<NachholAntwort, string> = {
  ...ABLEHNUNG_TEXT,
  erledigt: "Nachgeholt, höchstens 50 je Klick. Die Anzahl zeigt, was noch offen ist.",
  teilweise: "Nicht alle Mails gingen hinaus. Sie bleiben offen. Bitte versuch es später noch einmal.",
};
