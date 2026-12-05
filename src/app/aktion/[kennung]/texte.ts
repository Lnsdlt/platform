import type { GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import type { Feld } from "@/lib/anmeldung/anmelden";
import type { FormularAntwort } from "@/lib/anmeldung/antwort";
import { euro } from "@/lib/geld";

// Texte der Aktionsseite, Anrede Du (Plan 4.1). Ungeprüfte Entwürfe bis zur Freigabe.

export const FELD_TEXT: Record<Feld, string> = {
  vorname: "Bitte gib deinen Vornamen an.",
  nachname: "Bitte gib deinen Nachnamen an.",
  email: "Bitte gib eine gültige E-Mail-Adresse an.",
  werbung: "Für diese Aktion brauchen wir deine Einwilligung in Werbung.",
  alter: "Bitte bestätige dein Alter.",
};

/** Gleiche Antwort für neue, bekannte und schon bestätigte Adressen (Plan 4.2). */
export const ANTWORT_TEXT: Record<Exclude<FormularAntwort["art"], "eingabe_fehler">, string> = {
  angenommen:
    "Fast geschafft! Schau in dein Postfach und bestätige deine Teilnahme mit dem Link in der Mail. Erst dann zählt sie.",
  nicht_offen: "Anmeldungen sind für diese Aktion gerade nicht möglich.",
  gesperrt: "Anmeldungen sind hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

export interface StandZeilen {
  betrag: string;
  teilnahmen: string;
  /** Hinweis, dass der Zähler an der Obergrenze steht, sonst null [H G1]. */
  steht: string | null;
}

/** offen: Die Aktion nimmt noch Anmeldungen an. */
export function standZeilen(stand: GeldJeTeilnahmeStand, verein: string, offen: boolean): StandZeilen {
  const anzahl = stand.teilnahmen === 1 ? "1 bestätigte Teilnahme" : `${stand.teilnahmen} bestätigte Teilnahmen`;
  return {
    betrag: `${euro(stand.erreichtCent)} von ${euro(stand.obergrenzeCent)} für ${verein}`,
    teilnahmen: `${anzahl}, je Teilnahme ${euro(stand.betragJeTeilnahmeCent)}`,
    steht: stand.obergrenzeErreicht
      ? `Die Obergrenze ist erreicht, der Zähler steht.${offen ? " Mitmachen kannst du trotzdem." : ""}`
      : null,
  };
}

const FORMAT = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function zeitpunkt(d: Date): string {
  return `${FORMAT.format(d)} Uhr`;
}
