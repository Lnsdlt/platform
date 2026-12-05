import type { Sql } from "postgres";
import { normalisiereAdresse } from "@/lib/anmeldung/adresse";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVorgang } from "@/lib/db/vereinsvorgang";
import { baueAuskunftsmail, type AuskunftDaten } from "@/lib/mail/auskunftsmail";
import type { Mail } from "@/lib/mail/versand";
import { neuesToken, pruefeFormularMarke, ratenIp, ratenPruefwert, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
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
  basisUrl: string;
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
    // Neue Links zum Abmelden (je Verein) und Löschen für die Mail (Plan 4.7). Im Klartext
    // stehen sie nur in der Mail.
    const [{ anzahl }] = await tx`select intern.auskunft_anzahl(${adresse}) as anzahl`;
    const abmelden = Array.from({ length: anzahl as number }, () => neuesToken());
    const loeschen = neuesToken();
    const [{ daten: gefunden }] = await tx`
      select intern.auskunft(
        ${adresse},
        ${abmelden.map((t) => tokenPruefwert(d.schluessel, t))}::text[],
        ${tokenPruefwert(d.schluessel, loeschen)}
      ) as daten`;
    if (!gefunden) return null;
    return { daten: gefunden as AuskunftDaten, links: { abmelden, loeschen } };
  });
  if (!daten) return NEUTRAL;
  return { art: "angenommen", mail: baueAuskunftsmail(adresse, daten.daten, d.basisUrl, daten.links) };
}
