import { KonfigurationsFehler } from "@/lib/konfiguration";
import type { Kampagnentyp } from "./typ";

/** Fester Betrag je bestätigter Teilnahme für den Verein, mit Obergrenze, ohne Schwelle. */
export interface GeldJeTeilnahmeEinstellungen {
  betragCent: number;
  obergrenzeCent: number;
}

export interface GeldJeTeilnahmeStand {
  /** Zählende Teilnahmen, auch über der Obergrenze. */
  teilnahmen: number;
  /** Erreichter Betrag, höchstens die Obergrenze. */
  erreichtCent: number;
  betragJeTeilnahmeCent: number;
  obergrenzeCent: number;
  /** Der Zähler steht. Das Formular bleibt trotzdem offen [H G1]. */
  obergrenzeErreicht: boolean;
}

function centWert(roh: unknown, name: string): number {
  if (typeof roh !== "number" || !Number.isSafeInteger(roh) || roh <= 0) {
    throw new KonfigurationsFehler(`${name} muss eine positive ganze Zahl in Cent sein.`);
  }
  return roh;
}

export const geldJeTeilnahme: Kampagnentyp<GeldJeTeilnahmeEinstellungen, GeldJeTeilnahmeStand> = {
  name: "geld_je_teilnahme",

  einstellungenPruefen(roh) {
    if (typeof roh !== "object" || roh === null) {
      throw new KonfigurationsFehler("Einstellungen für Geld je Teilnahme fehlen.");
    }
    const r = roh as Record<string, unknown>;
    const betragCent = centWert(r.betragCent, "Betrag je Teilnahme");
    const obergrenzeCent = centWert(r.obergrenzeCent, "Obergrenze je Verein");
    if (obergrenzeCent < betragCent) {
      throw new KonfigurationsFehler("Die Obergrenze je Verein liegt unter dem Betrag je Teilnahme.");
    }
    return { betragCent, obergrenzeCent };
  },

  stand({ betragCent, obergrenzeCent }, teilnahmen) {
    if (!Number.isSafeInteger(teilnahmen) || teilnahmen < 0) {
      throw new RangeError("Die Zahl der Teilnahmen muss eine nicht negative ganze Zahl sein.");
    }
    // Ab dieser Zahl ist die Obergrenze erreicht. So wird nie ein Produkt über der Obergrenze
    // gebildet und nichts kann überlaufen.
    const bisGrenze = Math.ceil(obergrenzeCent / betragCent);
    const obergrenzeErreicht = teilnahmen >= bisGrenze;
    return {
      teilnahmen,
      erreichtCent: obergrenzeErreicht ? obergrenzeCent : teilnahmen * betragCent,
      betragJeTeilnahmeCent: betragCent,
      obergrenzeCent,
      obergrenzeErreicht,
    };
  },
};
