// Ohne Laufzeit-Importe über "@/", wie die übrigen Mails.
import { einzeilig, pruefeBasisUrl } from "./bestaetigungsmail.ts";
import type { Mail } from "./versand.ts";
import { ENTWURF_ZEILE } from "./entwurf.ts";

// Mail an einen Gewinner der Verlosung (Plan 4b, Abschnitte 9 und 12). Feste Mail mit Hometurf als
// Absender, keine Kampagnenmail des Vereins. Ohne KI erstellt (Regel 3). Ungeprüfter Entwurf, bis
// der Anwalt ihn freigibt.

/** Was intern.betreiber_gewinner_versand liefert. Die Adresse geht nur in diese Mail. */
export interface GewinnerDaten {
  an: string;
  verein: string;
  aktion: string;
  preis: string;
  antwort_tage: number;
  /** Kurznummer der Teilnahme, bei Gleichstand in der Ziehung mit Rang. */
  bezug: string;
}

export function baueGewinnermail(basisUrl: string, g: GewinnerDaten, links: { abmelden: string; loeschen: string }): Mail {
  const basis = pruefeBasisUrl(basisUrl);
  const verein = einzeilig(g.verein);
  const text = [
    ENTWURF_ZEILE,
    "",
    "Hallo,",
    "",
    `du hast bei der Verlosung der Aktion "${einzeilig(g.aktion)}" für ${verein} gewonnen: ${einzeilig(g.preis)}.`,
    "",
    `Bitte antworte auf diese Mail innerhalb von ${g.antwort_tage} Tagen und gib als Bezug ${g.bezug} an.`,
    "Wir fragen dann per Mail deine Postadresse für den Versand ab und löschen sie danach.",
    "Ohne Antwort in dieser Frist verfällt der Gewinn, und ein Ersatzgewinner rückt nach.",
    "",
    "Hometurf",
    "",
    `Keine Mails mehr von ${verein}: ${basis}/abmelden#${links.abmelden}`,
    `Deine Daten löschen: ${basis}/loeschen#${links.loeschen}`,
  ].join("\n");
  return { an: g.an, absenderName: "Hometurf", betreff: "Du hast gewonnen", text, antwortErwuenscht: true };
}
