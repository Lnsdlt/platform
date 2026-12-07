import type { Benachrichtigungsart } from "@/lib/betrieb/benachrichtigungen";
import { ABLEHNUNG_TEXT, type HandlungsAntwort } from "../vereine/texte";

// Texte der Benachrichtigungen auf der Startseite (Plan 4a, Abschnitte 4 und 8). Keine Meldung
// nennt Personendaten.

// "teilweise": Mindestens eine Mail ging nicht hinaus. Sie bleibt offen.
export type VersandAntwort = HandlungsAntwort | "teilweise";

export const VERSAND_TEXT: Record<VersandAntwort, string> = {
  ...ABLEHNUNG_TEXT,
  erledigt: "Verschickt. Die Liste zeigt, was noch offen ist.",
  teilweise: "Nicht alle Mails gingen hinaus. Sie bleiben offen. Bitte versuch es später noch einmal.",
};

export const ART_TEXT: Record<Benachrichtigungsart, string> = {
  neu_zusagen: "Bitte neu zusagen",
  start: "Aktion freigeschaltet",
  uebernommen: "Zusage übernommen",
  abrechnung: "Abrechnung",
};
