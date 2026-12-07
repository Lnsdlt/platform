import type { FreigabeAntwort, SponsorAblehnung } from "@/lib/sponsor/freigabe";

// Texte der Freigabeseite für den Sponsor (Plan 4a, Abschnitt 5). Keine Meldung nennt Personendaten.

export const FELD = { token: "token", name: "name", stand: "stand" } as const;

export type VorschauFehler = SponsorAblehnung | "fehler";

export const VORSCHAU_FEHLER_TEXT: Record<VorschauFehler, string> = {
  gesperrt: "Die Freigabe ist zurzeit nicht möglich.",
  abgelehnt: "Diese Anfrage wurde abgelehnt. Bitte öffne den Link aus der Mail direkt.",
  zu_viele: "Zu viele Versuche. Bitte warte eine Weile und versuch es dann noch einmal.",
  ungueltig:
    "Dieser Link gilt nicht mehr: Er ist schon benutzt, widerrufen oder abgelaufen, oder die Aktion ist schon freigeschaltet. Bitte wende dich an Hometurf.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

export const FREIGABE_TEXT: Record<FreigabeAntwort | "fehler", string> = {
  freigegeben: "Danke. Die Aktion ist in diesem Stand freigegeben. Der Link ist damit verbraucht.",
  eingabe_fehler: "Bitte tippe deinen Namen ein: 1 bis 200 Zeichen, ohne Steuer- oder Formatzeichen.",
  stand_geaendert:
    "Die Aktion wurde inzwischen geändert. Oben steht jetzt der neue Stand. Bitte prüfe ihn und gib dann erneut frei.",
  ...VORSCHAU_FEHLER_TEXT,
};
