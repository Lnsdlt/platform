import type { LoeschErgebnis } from "@/lib/fan/links";

export type LoeschAntwort = LoeschErgebnis | "fehler";

export const LOESCH_TEXT: Record<LoeschAntwort, string> = {
  geloescht: "Erledigt. Dein Name und deine E-Mail-Adresse sind gelöscht.",
  ungueltig: "Dieser Link ist ungültig. Vielleicht sind deine Daten schon gelöscht.",
  gesperrt: "Das ist hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};
