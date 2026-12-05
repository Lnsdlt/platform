import type { AbmeldeErgebnis } from "@/lib/fan/links";

export type AbmeldeAntwort = AbmeldeErgebnis | "fehler";

export const ABMELDE_TEXT: Record<AbmeldeAntwort, string> = {
  abgemeldet: "Erledigt. Du bekommst von diesem Verein keine Werbung mehr. Deine Teilnahme zählt weiter.",
  ungueltig: "Dieser Link ist ungültig. Vielleicht sind deine Daten schon gelöscht.",
  gesperrt: "Das ist hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};
