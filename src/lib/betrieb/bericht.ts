import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { istTokenForm, neuesToken } from "@/lib/sicherheit/pruefwerte";
import { berichtAufbereiten, type Bericht, type BerichtRoh } from "@/lib/sponsor/bericht";
import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, sponsorStandPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Bericht im Betreiberbereich und Sponsor-Link (Plan 4b, Abschnitte 6 und 10). Derselbe Bericht
// wie für den Sponsor. Der Link wird einmal angezeigt, gespeichert wird nur der Prüfwert des Tokens.

export interface FreigeschalteterBericht {
  aktion_id: string;
  freigeschaltet: true;
  bericht: Bericht;
  /** Bis wann ein Sponsor-Link gilt: 90 Tage nach dem Stichtag, vorher null (kein Ablauf). */
  gueltig_bis: string | null;
  /** Ob der Sponsor den Bericht noch abrufen kann. */
  abrufbar: boolean;
  /** Der gültige Sponsor-Link, ohne Token. */
  link: { erstellt_am: string } | null;
  /** Zeitpunkt des zuletzt erzeugten Links, auch wenn er widerrufen ist. */
  letzter_link_am: string | null;
}

/** Vor der Freischaltung gibt es weder Bericht noch Link. */
export type BerichtSeite = FreigeschalteterBericht | { aktion_id: string; freigeschaltet: false };

/** Bericht einer Aktion. Null ohne gültige Sitzung, für eine unbekannte Aktion oder bei Sperre. */
export async function berichtLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  aktionId: unknown,
): Promise<BerichtSeite | null> {
  const id = kennung(aktionId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  const roh = await imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_bericht(${pw}, ${d.adressen}, ${id}) as x`;
    return x as
      | (BerichtRoh & Omit<FreigeschalteterBericht, "bericht">)
      | { aktion_id: string; freigeschaltet: false }
      | null;
  });
  if (!roh || !roh.freigeschaltet) return roh;
  return {
    aktion_id: roh.aktion_id,
    freigeschaltet: true,
    bericht: berichtAufbereiten(roh),
    gueltig_bis: roh.gueltig_bis,
    abrufbar: roh.abrufbar,
    link: roh.link,
    letzter_link_am: roh.letzter_link_am,
  };
}

function linkZusatz(code: string): Ablehnung | null {
  if (code === "HTF26") return "nicht_gefunden";
  if (code === "HTF42") return "nicht_freigeschaltet";
  if (code === "HTF43") return "bericht_vorbei";
  return null;
}

/** Adresse des Links. Das Token steht im Fragment und damit in keinem Zugriffsprotokoll. */
export function sponsorStandLink(basisUrl: string, token: string): string {
  return `${basisUrl}/sponsor/stand#${token}`;
}

/** Neuer Sponsor-Link. Widerruft den alten. Der Link kommt nur in dieser Antwort vor. */
export async function sponsorLinkErzeugen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown },
): Promise<Ergebnis<{ link: string }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const token = neuesToken();
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_sponsor_link_erzeugen(${pw}, ${d.adressen}, ${id},
          ${sponsorStandPruefwert(d.betreiberSchluessel, token)}) as x`;
      return x as { id: string } | null;
    },
    linkZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", link: sponsorStandLink(d.basisUrl, token) } : { art: "ungueltig" };
}

/** Widerruft den gültigen Sponsor-Link der Aktion. Ohne gültigen Link: "nicht_gefunden". */
export async function sponsorLinkWiderrufen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_sponsor_link_widerrufen(${pw}, ${d.adressen}, ${id}) as x`;
    return x as { widerrufen: boolean } | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  if (!r.wert) return { art: "ungueltig" };
  return r.wert.widerrufen ? { art: "erledigt" } : { art: "nicht_gefunden" };
}
