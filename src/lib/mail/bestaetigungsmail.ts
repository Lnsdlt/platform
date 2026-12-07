// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei direkt mit Node.
import { KonfigurationsFehler } from "../konfiguration.ts";
import type { Mail } from "./versand.ts";
import { ENTWURF_ZEILE } from "./entwurf.ts";

export interface BestaetigungsmailDaten {
  an: string;
  verein: string;
  sponsor: string;
  aktion: string;
  basisUrl: string;
  links: { bestaetigen: string; abmelden: string; loeschen: string };
  /** Was mit dieser Anmeldung zusätzlich zur Teilnahme erteilt wurde. */
  einwilligungen: { werbung: boolean; verlosung: boolean };
  /** Name dieser Anmeldung. Ihn übernimmt der Klick, deshalb steht er in der Mail. */
  angemeldetAls: { vorname: string; nachname: string };
}

/** Eine Zeile ohne Steuerzeichen, damit Namen keine Kopfzeilen der Mail einschleusen. */
export function einzeilig(wert: string): string {
  return wert.replace(/[\p{Cc}\p{Cf}]+/gu, " ").trim();
}

/** Prüft APP_BASIS_URL: nur http(s), nur Herkunft ohne Pfad. */
export function pruefeBasisUrl(basisUrl: string): string {
  let url: URL;
  try {
    url = new URL(basisUrl);
  } catch {
    throw new KonfigurationsFehler("APP_BASIS_URL ist keine gültige Adresse.");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== basisUrl.replace(/\/$/, "")) {
    throw new KonfigurationsFehler("APP_BASIS_URL muss http(s)://host[:port] ohne Pfad sein.");
  }
  return url.origin;
}

/**
 * Bestätigungsmail (Double-Opt-in). Ohne KI erstellt (Regel 3). Der Text ist ein
 * ungeprüfter Entwurf, bis der Anwalt ihn freigibt.
 */
export function baueBestaetigungsmail(d: BestaetigungsmailDaten): Mail {
  const basis = pruefeBasisUrl(d.basisUrl);
  const verein = einzeilig(d.verein);
  const sponsor = einzeilig(d.sponsor);
  const punkte = [
    `die Teilnahme an der Aktion für ${verein}`,
    ...(d.einwilligungen.werbung ? [`deine Einwilligung in Werbung von ${verein}`] : []),
    ...(d.einwilligungen.verlosung ? ["deine Teilnahme an der Verlosung"] : []),
  ];
  const text = [
    ENTWURF_ZEILE,
    "",
    "Hallo,",
    "",
    `du hast dich bei der Aktion "${d.aktion}" für ${verein} angemeldet,`,
    `mit dem Namen ${einzeilig(d.angemeldetAls.vorname)} ${einzeilig(d.angemeldetAls.nachname)}.`,
    "Mit dem Klick auf diesen Link bestätigst du:",
    ...punkte.map((p) => `- ${p}`),
    `${basis}/bestaetigen/${d.links.bestaetigen}`,
    "",
    "Wenn du dich nicht angemeldet hast, musst du nichts tun. Ohne Bestätigung zählt nichts.",
    "",
    `Keine Mails mehr von ${verein}: ${basis}/abmelden/${d.links.abmelden}`,
    `Deine Daten löschen: ${basis}/loeschen/${d.links.loeschen}`,
  ].join("\n");
  return {
    an: d.an,
    absenderName: `${verein} x ${sponsor}`,
    betreff: `Bitte bestätige deine Teilnahme für ${verein}`,
    text,
  };
}
