import type { Kopf } from "@/lib/aktion/aktionsseite";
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
    "Fast geschafft! Schau in dein Postfach und bestätige deine Teilnahme mit dem Link in der Mail. Erst dann ist sie bestätigt.",
  nicht_offen: "Anmeldungen sind für diese Aktion gerade nicht möglich.",
  gesperrt: "Anmeldungen sind hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
  // Formularmarke (5-C): Es wurde nichts gespeichert, die Angaben bleiben stehen.
  zu_schnell: "Das ging zu schnell. Bitte warte ein paar Sekunden und tippe dann noch einmal auf „Mitmachen“.",
  abgelaufen: "Die Seite war zu lange offen. Bitte warte ein paar Sekunden und tippe dann noch einmal auf „Mitmachen“.",
};

/** Aktionsseite eines zurückgezogenen Vereins während der Laufzeit, ohne Grund (Plan 4a, P4). */
export const ZURUECKGEZOGEN_TEXT = "Hier sind keine Anmeldungen mehr möglich.";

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
    // An der Obergrenze bringt eine weitere Teilnahme kein Geld, also kein Betrag je Teilnahme [H G1].
    teilnahmen: stand.obergrenzeErreicht ? anzahl : `${anzahl}, je Teilnahme ${euro(stand.betragJeTeilnahmeCent)}`,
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

export function vorlaeufig(bis: Date): string {
  return `Das Ergebnis ist vorläufig. Bestätigungen zählen noch bis ${zeitpunkt(bis)}.`;
}

/**
 * Sichtbarer Satz, was zur Verlosung gespeichert wird. Ohne Kopplung nimmt jede Anmeldung teil,
 * mit Kopplung nur eine mit Einwilligung in Werbung (intern.anmelden). Ob das so zulässig ist,
 * klärt der Anwalt (Z4).
 */
export function verlosungSatz(verlosung: { anWerbungGekoppelt: boolean }): string {
  return verlosung.anWerbungGekoppelt
    ? "Mit dem Häkchen bei der Werbung nimmst du auch an der Verlosung teil und akzeptierst ihre Teilnahmebedingungen."
    : "Mit „Mitmachen“ nimmst du an der Verlosung teil und akzeptierst ihre Teilnahmebedingungen.";
}

/** Teilt einen Einwilligungstext für die Anzeige an Leerzeilen. Der Text selbst bleibt (Regel 6). */
export function absaetze(text: string): string[] {
  return text.split(/\r?\n[ \t]*\r?\n/).filter((a) => a.trim() !== "");
}

/**
 * Sichtbarer Satz am Knopf. Mit dem Absenden speichert intern.anmelden eine Einwilligung zur
 * geltenden Fassung des Datenschutztextes. Ob das so richtig ist, klärt der Anwalt mit Z4.
 */
export function datenschutzSatz(): string {
  return "Mit „Mitmachen“ meldest du dich an und akzeptierst die Datenschutzhinweise unten.";
}

export function abschluss(kopf: Kopf): string {
  return `Die Aktion ist beendet. Danke an ${kopf.sponsor} und an alle, die für ${kopf.verein} mitgemacht haben!`;
}

/** Ergebnis nach dem Stichtag (Plan 4b, Abschnitt 6): nur der eingefrorene Betrag, keine Anzahl. */
export function abgerechnet(kopf: Kopf, betragCent: number): string {
  return `${kopf.verein} bekommt aus dieser Aktion ${euro(betragCent)}.`;
}

/** Einleitung der Aktionsseite. Bei erreichter Obergrenze kein Versprechen von Geld je Teilnahme [H G1]. */
export function einleitung(kopf: Kopf, stand: GeldJeTeilnahmeStand): string {
  if (stand.obergrenzeErreicht) {
    return `${kopf.sponsor} hat ${kopf.verein} bis zu ${euro(stand.obergrenzeCent)} für bestätigte Teilnahmen zugesagt. Dieser Betrag ist erreicht.`;
  }
  return `${kopf.sponsor} gibt ${kopf.verein} ${euro(stand.betragJeTeilnahmeCent)} für jede bestätigte Teilnahme, bis zu ${euro(stand.obergrenzeCent)}.`;
}

export function teilenSatz(stand: GeldJeTeilnahmeStand): string {
  return stand.obergrenzeErreicht
    ? "Teil die Aktion trotzdem gern."
    : "Erzähl anderen davon, jede bestätigte Teilnahme zählt.";
}
