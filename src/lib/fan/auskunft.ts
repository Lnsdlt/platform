import type { Sql } from "postgres";
import { normalisiereAdresse } from "@/lib/anmeldung/adresse";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVorgang } from "@/lib/db/vereinsvorgang";
import { baueAuskunftsmail, type AuskunftDaten } from "@/lib/mail/auskunftsmail";
import type { Mail } from "@/lib/mail/versand";
import { pruefeFormularMarke, ratenIp, ratenPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";

// Auskunft an die betroffene Person (Plan 4.8, P11): Die Daten gehen direkt per Mail an die
// eingegebene Adresse. Die Antwort ist immer gleich, ob es Daten gibt oder nicht.

/**
 * Kennung in der Formularmarke der Auskunftsseite. Mit "/" kann sie keine Kennung einer
 * Aktionsseite sein, deren Marken gelten hier also nicht.
 */
export const AUSKUNFT_KENNUNG = "/auskunft";

export interface AuskunftsAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  umgebung: Umgebung;
}

export interface AuskunftsEingabe {
  email: string;
  /** Verstecktes Feld gegen Bots [P3]. */
  falle: string;
  marke: string;
  ip: string | null;
}

export type AuskunftsErgebnis =
  | { art: "angenommen"; mail: Mail | null }
  | { art: "eingabe_fehler" }
  | { art: "gesperrt" };

const NEUTRAL: AuskunftsErgebnis = { art: "angenommen", mail: null };
const MAX_ADRESSE = 254;

export async function auskunft(d: AuskunftsAbhaengigkeiten, e: AuskunftsEingabe): Promise<AuskunftsErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  // Server Actions lassen sich mit beliebigen Werten aufrufen, nicht nur mit Text.
  if (typeof e.email !== "string") return { art: "eingabe_fehler" };
  const adresse = e.email.trim().normalize("NFC");
  const normalisiert = [...adresse].length <= MAX_ADRESSE ? normalisiereAdresse(adresse) : null;
  if (!normalisiert) return { art: "eingabe_fehler" };

  const zeiten = await imVorgang(d.sql, async (tx) => {
    const [z] = await tx`select * from intern.formular_zeiten()`;
    return z;
  });
  if (e.falle !== "" || typeof e.marke !== "string" || !zeiten) return NEUTRAL;
  const fenster = {
    mindestSekunden: zeiten.mindest_sekunden as number,
    hoechstalterMinuten: zeiten.hoechstalter_minuten as number,
  };
  if (!pruefeFormularMarke(d.schluessel, e.marke, AUSKUNFT_KENNUNG, fenster, new Date())) return NEUTRAL;

  // Ratenbegrenzung je IP und je Adresse [P10]. Der Zähler je Adresse ist derselbe wie bei der
  // Anmeldung, denn er begrenzt die Mails an eine Adresse.
  const daten = await imVorgang(d.sql, async (tx) => {
    const ip = ratenPruefwert(d.schluessel, "ip", ratenIp(e.ip));
    const [{ ok: ipOk }] = await tx`select intern.rate_zaehlen('ip', ${ip}) as ok`;
    if (!ipOk) return null;
    const wert = ratenPruefwert(d.schluessel, "adresse", normalisiert);
    const [{ ok }] = await tx`select intern.rate_zaehlen('adresse', ${wert}) as ok`;
    if (!ok) return null;
    const [{ daten: gefunden }] = await tx`select intern.auskunft(${adresse}) as daten`;
    return gefunden as AuskunftDaten | null;
  });
  if (!daten) return NEUTRAL;
  return { art: "angenommen", mail: baueAuskunftsmail(adresse, daten) };
}
