import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { baueBestaetigungsmail } from "@/lib/mail/bestaetigungsmail";
import { istStoerung, type Mail } from "@/lib/mail/versand";
import { protokolliereFehler } from "@/lib/server/fehler";
import { istTokenForm, neuesToken, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import { huelle, vorpruefung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Offene Bestätigungsmails nachholen (Plan Bauschritt 5, 5-D2). Ein Eintrag "Mail offen" bleibt,
// wenn die Funktion nach der Anmeldung abbrach oder der Versand scheiterte. Der Betreiber sieht nur
// die Anzahl und holt alle per Knopf nach: Die Links bekommen neue Tokens, die Mail geht neu
// hinaus, danach ist der Eintrag erledigt. Ist die Teilnahme inzwischen bestätigt oder der Link
// abgelaufen, entfällt der Eintrag ohne Mail. Adressen stehen nie im Log (Regel 2).

/** Höchstens so viele Mails je Klick, damit der Klick unter der Höchstdauer einer Funktion bleibt. */
export const NACHHOLEN_JE_KLICK = 50;

type Daten = {
  art: "mail";
  an: string;
  vorname: string;
  nachname: string;
  verein: string;
  sponsor: string;
  aktion: string;
  arten: string[];
};

/** Anzahl offener Mails (älter als 10 Minuten) oder null ohne gültige Sitzung. */
export async function mailsOffenLesen(d: BetriebsAbhaengigkeiten, token: string | undefined): Promise<number | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_mails_offen(${pw}, ${d.adressen}) as x`;
    return x ? (x.ids as string[]).length : null;
  });
}

export async function mailsNachholen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage,
  senden: (m: Mail) => Promise<void>,
): Promise<Ergebnis<{ nachgeholt: number; entfallen: number; gescheitert: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const offen = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_mails_offen(${pw}, ${d.adressen}) as x`;
    return (x?.ids as string[] | undefined) ?? null;
  });
  if ("ablehnung" in offen) return { art: offen.ablehnung! };
  if (!offen.wert) return { art: "ungueltig" };

  let nachgeholt = 0;
  let entfallen = 0;
  let gescheitert = 0;
  const stapel = offen.wert.slice(0, NACHHOLEN_JE_KLICK);
  for (const [i, id] of stapel.entries()) {
    const links = { bestaetigen: neuesToken(), abmelden: neuesToken(), loeschen: neuesToken() };
    const r = await huelle(d, async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_mail_erneuern(${pw}, ${d.adressen}, ${id},
          ${tokenPruefwert(d.schluessel, links.bestaetigen)},
          ${tokenPruefwert(d.schluessel, links.abmelden)},
          ${tokenPruefwert(d.schluessel, links.loeschen)}) as x`;
      return x as Daten | { art: "erledigt" | "spaeter" } | null;
    });
    if ("ablehnung" in r) return { art: r.ablehnung! };
    if (!r.wert) return { art: "ungueltig" };
    if (r.wert.art === "spaeter") continue;
    if (r.wert.art !== "mail") {
      entfallen++;
      continue;
    }
    const daten = r.wert;
    try {
      await senden(
        baueBestaetigungsmail({
          an: daten.an,
          verein: daten.verein,
          sponsor: daten.sponsor,
          aktion: daten.aktion,
          basisUrl: d.basisUrl,
          links,
          einwilligungen: { werbung: daten.arten.includes("werbung"), verlosung: daten.arten.includes("verlosung") },
          angemeldetAls: { vorname: daten.vorname, nachname: daten.nachname },
        }),
      );
    } catch (fehler) {
      protokolliereFehler("betrieb_mail_nachholen", fehler);
      gescheitert++;
      // Bei einer Störung von Brevo die übrigen nicht bis zum Zeitlimit versuchen (wie 5-D1).
      if (istStoerung(fehler)) {
        gescheitert += stapel.length - i - 1;
        break;
      }
      continue;
    }
    const n = await huelle(d, async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_mail_nachgeholt(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { nachgeholt: boolean } | null;
    });
    if ("ablehnung" in n) return { art: n.ablehnung! };
    if (!n.wert) return { art: "ungueltig" };
    nachgeholt++;
  }
  return { art: "erledigt", nachgeholt, entfallen, gescheitert };
}
