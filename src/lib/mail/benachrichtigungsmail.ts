// Ohne Laufzeit-Importe über "@/": Das Skript aktion:freischalten lädt diese Datei direkt mit Node.
import { baueNeuZusagenMail, baueStartMail, baueUebernahmeMail } from "./vereinsmail.ts";
import type { Mail } from "./versand.ts";

// Mails zu Benachrichtigungen an Vereine (Plan 4a, Abschnitt 4), gemeinsam für den
// Betreiberbereich und das lokale Skript aktion:freischalten.

export type Benachrichtigungsart = "neu_zusagen" | "start" | "uebernommen";

/** Was intern.benachrichtigungen_offen je Zeile liefert. */
export interface ZuVersenden {
  id: string;
  art: Benachrichtigungsart;
  email: string;
  verein: string;
  aktion: string;
  sponsor: string;
  quelle_aktion: string | null;
  betrag_cent: number | null;
  obergrenze_cent: number | null;
  beginn: string | null;
  ende: string | null;
  nachfrist_stunden: number | null;
}

/** Die Mail zu einer Benachrichtigung, je Art. */
export function benachrichtigungsMail(basisUrl: string, b: ZuVersenden): Mail {
  const hinweis = { an: b.email, verein: b.verein, aktion: b.aktion, sponsor: b.sponsor, basisUrl };
  if (b.art === "neu_zusagen") return baueNeuZusagenMail(hinweis);
  if (b.art === "start") return baueStartMail(hinweis);
  if (
    b.quelle_aktion === null || b.betrag_cent === null || b.obergrenze_cent === null ||
    b.beginn === null || b.ende === null || b.nachfrist_stunden === null
  ) {
    // Nach heutiger Logik unerreichbar: "uebernommen" passt nur mit gesetzter Zusage, und nach
    // der Freischaltung wird nichts zurückgesetzt. Sonst bliebe die Zeile offen.
    throw new Error("Zur Übernahme fehlen die Werte der Zusage.");
  }
  return baueUebernahmeMail({
    ...hinweis,
    quelleAktion: b.quelle_aktion,
    betragCent: b.betrag_cent,
    obergrenzeCent: b.obergrenze_cent,
    beginn: new Date(b.beginn),
    ende: new Date(b.ende),
    nachfristStunden: b.nachfrist_stunden,
  });
}
