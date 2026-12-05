import type { Mail } from "./versand";

export interface BestaetigungsmailDaten {
  an: string;
  verein: string;
  sponsor: string;
  aktion: string;
  basisUrl: string;
  links: { bestaetigen: string; abmelden: string; loeschen: string };
}

/** Prüft APP_BASIS_URL: nur http(s), nur Herkunft ohne Pfad. */
export function pruefeBasisUrl(basisUrl: string): string {
  let url: URL;
  try {
    url = new URL(basisUrl);
  } catch {
    throw new Error("APP_BASIS_URL ist keine gültige Adresse.");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== basisUrl.replace(/\/$/, "")) {
    throw new Error("APP_BASIS_URL muss http(s)://host[:port] ohne Pfad sein.");
  }
  return url.origin;
}

/**
 * Bestätigungsmail (Double-Opt-in). Ohne KI erstellt (Regel 3). Der Text ist ein
 * ungeprüfter Entwurf, bis der Anwalt ihn freigibt.
 */
export function baueBestaetigungsmail(d: BestaetigungsmailDaten): Mail {
  const basis = pruefeBasisUrl(d.basisUrl);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `du hast dich bei der Aktion "${d.aktion}" für ${d.verein} angemeldet.`,
    "Bitte bestätige deine Teilnahme über diesen Link:",
    `${basis}/bestaetigen/${d.links.bestaetigen}`,
    "",
    "Wenn du dich nicht angemeldet hast, musst du nichts tun. Ohne Bestätigung zählt nichts.",
    "",
    `Keine Mails mehr von ${d.verein}: ${basis}/abmelden/${d.links.abmelden}`,
    `Deine Daten löschen: ${basis}/loeschen/${d.links.loeschen}`,
  ].join("\n");
  return {
    an: d.an,
    absenderName: `${d.verein} x ${d.sponsor}`,
    betreff: `Bitte bestätige deine Teilnahme für ${d.verein}`,
    text,
  };
}
