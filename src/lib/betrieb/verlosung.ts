import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { baueGewinnermail, type GewinnerDaten } from "@/lib/mail/gewinnermail";
import type { Mail } from "@/lib/mail/versand";
import { protokolliereFehler } from "@/lib/server/fehler";
import { istTokenForm, neuesToken, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import { WARNUNG_TAGE } from "./ueberblick";
import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Verlosung (Plan 4b, Abschnitt 9): Auslosen, Gewinner benachrichtigen, Verfallen, Übergeben.
// Gezogen und gezählt wird nur in Postgres. Der Betreiber sieht je Los nur Rang und Kurznummer.
// Die Adresse eines Gewinners geht nur in die Mail, nie an die Seite und nie ins Log.

/** "abgelaufen": wäre aktiv, aber die Frist für Gewinner ist vorbei. Übergeben geht dann noch. */
export type LosZustand = "aktiv" | "abgelaufen" | "wartend" | "verfallen" | "uebergeben";

export interface Los {
  id: string;
  rang: number;
  kurznummer: string;
  zustand: LosZustand;
  daten_geloescht: boolean;
  benachrichtigt_am: string | null;
  antwort_bis: string | null;
  erledigt_am: string | null;
}

export interface Verlosung {
  aktion_id: string;
  titel: string;
  verlosung: boolean;
  preis: string | null;
  gewinner: number | null;
  antwort_tage: number | null;
  frist_gewinner_tage: number | null;
  eingefroren: boolean;
  auslosen_bis: string;
  jetzt: string;
  ziehung: {
    zeitpunkt: string;
    lose: number;
    frist_bis: string;
    /** Plätze ohne aktives oder übergebenes Los: "Kein Gewinner mehr". */
    ohne_gewinner: number;
    gezogen: Los[];
  } | null;
}

/** Verlosung einer Aktion. Null ohne gültige Sitzung, für eine unbekannte Aktion oder bei Sperre. */
export async function verlosungLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  aktionId: unknown,
): Promise<Verlosung | null> {
  const id = kennung(aktionId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_verlosung(${pw}, ${d.adressen}, ${id}) as x`;
    return x as Verlosung | null;
  });
}

/**
 * Warnung zum Auslosen auf der Startseite (Abschnitt 1): "bald" ab 7 Tagen vor dem Ende der
 * Löschfrist, "vorbei" danach. Nur für Verlosungen, die noch nicht ausgelost sind.
 */
export function auslosenWarnung(v: { ausgelost: boolean; auslosen_bis: string }, jetzt: Date): "bald" | "vorbei" | null {
  if (v.ausgelost) return null;
  const bis = new Date(v.auslosen_bis).getTime();
  if (jetzt.getTime() >= bis) return "vorbei";
  return jetzt.getTime() >= bis - WARNUNG_TAGE * 24 * 3600 * 1000 ? "bald" : null;
}

function verlosungZusatz(code: string): Ablehnung | null {
  if (code === "HTF26") return "nicht_gefunden";
  if (code === "HTF33") return "keine_verlosung";
  if (code === "HTF34") return "nicht_eingefroren";
  if (code === "HTF35") return "schon_ausgelost";
  if (code === "HTF36") return "auslosen_vorbei";
  if (code === "HTF37") return "los_nicht_aktiv";
  if (code === "HTF38") return "frist_gewinner_vorbei";
  if (code === "HTF39") return "daten_geloescht";
  if (code === "HTF40") return "antwortfrist_laeuft";
  if (code === "HTF41") return "schon_benachrichtigt";
  return null;
}

/** Zieht Gewinner und 3 Ersatzlose, genau einmal je Aktion. */
export async function auslosen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown },
): Promise<Ergebnis<{ lose: number; gezogen: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_auslosen(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { lose: number; gezogen: number } | null;
    },
    verlosungZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", lose: r.wert.lose, gezogen: r.wert.gezogen } : { art: "ungueltig" };
}

/**
 * Schickt einem aktiven Los die Gewinnermail. Neue Abmelde- und Löschlinks je Mail, gespeichert
 * nur als Prüfwert. Verschickt wird außerhalb der Transaktion; erst nach Erfolg entsteht der
 * Eintrag "benachrichtigt". Eine gescheiterte Mail bleibt offen und geht beim nächsten Klick,
 * eine erfolgreiche geht kein zweites Mal hinaus (ihre Antwortfrist läuft ab der ersten).
 */
export async function gewinnerBenachrichtigen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { losId: unknown },
  senden: (m: Mail) => Promise<void>,
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.losId);
  if (!id) return { art: "nicht_gefunden" };
  const links = { abmelden: neuesToken(), loeschen: neuesToken() };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_gewinner_versand(
          ${pw}, ${d.adressen}, ${id},
          ${tokenPruefwert(d.schluessel, links.abmelden)}, ${tokenPruefwert(d.schluessel, links.loeschen)}
        ) as x`;
      return x as GewinnerDaten | null;
    },
    verlosungZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  if (!r.wert) return { art: "ungueltig" };
  try {
    await senden(baueGewinnermail(d.basisUrl, r.wert, links));
  } catch (fehler) {
    protokolliereFehler("betrieb_gewinner_mail", fehler);
    return { art: "mail_fehler" };
  }
  const v = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_gewinner_benachrichtigt(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { id: string } | null;
    },
    verlosungZusatz,
  );
  if ("ablehnung" in v) return { art: v.ablehnung! };
  // Sitzung inzwischen abgelaufen: Die Mail ist hinaus, der Eintrag fehlt. Der nächste Klick
  // schickt sie erneut, die Antwortfrist beginnt dann mit dieser.
  return v.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

async function losBeenden(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { losId: unknown },
  art: "verfallen" | "uebergeben",
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.losId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] =
        art === "verfallen"
          ? await tx`select intern.betreiber_los_verfallen(${pw}, ${d.adressen}, ${id}) as x`
          : await tx`select intern.betreiber_preis_uebergeben(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { id: string } | null;
    },
    verlosungZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/** Los verfällt: sofort bei gelöschten Daten oder ohne erfolgreichen Versand, sonst nach der Antwortfrist. */
export function losVerfallen(d: BetriebsAbhaengigkeiten, e: Grundlage & { losId: unknown }): Promise<Ergebnis> {
  return losBeenden(d, e, "verfallen");
}

/** Preis übergeben: endgültig, auch wenn der Fan danach seine Daten löscht. */
export function preisUebergeben(d: BetriebsAbhaengigkeiten, e: Grundlage & { losId: unknown }): Promise<Ergebnis> {
  return losBeenden(d, e, "uebergeben");
}
