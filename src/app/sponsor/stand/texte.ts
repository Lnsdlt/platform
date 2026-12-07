import type { SponsorAblehnung } from "@/lib/sponsor/freigabe";

// Texte der Seite für den Sponsor (Plan 4b, Abschnitt 10). Keine Meldung nennt Personendaten.

export const FELD = { token: "token" } as const;

export type StandFehler = SponsorAblehnung | "fehler";

export const STAND_FEHLER_TEXT: Record<StandFehler, string> = {
  gesperrt: "Der Bericht ist zurzeit nicht abrufbar.",
  abgelehnt: "Diese Anfrage wurde abgelehnt. Bitte öffne den Link von Hometurf direkt.",
  zu_viele: "Zu viele Versuche. Bitte warte eine Weile und versuch es dann noch einmal.",
  ungueltig: "Dieser Link gilt nicht mehr: Er ist widerrufen oder abgelaufen. Bitte wende dich an Hometurf.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};
