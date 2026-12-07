import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { baueNeuZusagenMail, baueStartMail, baueUebernahmeMail } from "@/lib/mail/vereinsmail";
import type { Mail } from "@/lib/mail/versand";
import { protokolliereFehler } from "@/lib/server/fehler";
import { istTokenForm } from "@/lib/sicherheit/pruefwerte";
import { huelle, vorpruefung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Benachrichtigungen an Vereine (Plan 4a, Abschnitt 4): "neu_zusagen", "start" und "uebernommen".
// Bewusst einfach: Die Startseite zeigt die offenen, ein Knopf verschickt sie. Verschickt wird
// außerhalb jeder Transaktion, jede erfolgreiche Mail wird danach markiert. Eine gescheiterte
// Mail bleibt offen und geht beim nächsten Klick erneut. Ins Log kommt nur der Fehlercode.

export type Benachrichtigungsart = "neu_zusagen" | "start" | "uebernommen";

/** Eine offene Benachrichtigung auf der Startseite, ohne Personendaten. */
export interface OffeneBenachrichtigung {
  id: string;
  art: Benachrichtigungsart;
  verein: string;
  aktion_id: string;
  aktion: string;
  faellig_seit: string;
  /** Ohne aktive Ansprechperson geht die Mail noch nicht hinaus. */
  wartet_auf_person: boolean;
}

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

/** Offene Benachrichtigungen für die Startseite, oder null ohne gültige Sitzung. */
export async function benachrichtigungenLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
): Promise<OffeneBenachrichtigung[] | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_benachrichtigungen(${pw}, ${d.adressen}) as x`;
    return (x as OffeneBenachrichtigung[] | null) ?? null;
  });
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

/**
 * Verschickt alle offenen Benachrichtigungen, deren Mail noch passt und die eine aktive
 * Ansprechperson haben. `senden` ist der Mailversand. Ergebnis: Zahl verschickter und
 * gescheiterter Mails.
 */
export async function benachrichtigungenVersenden(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage,
  senden: (m: Mail) => Promise<void>,
): Promise<Ergebnis<{ versendet: number; gescheitert: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const offen = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_benachrichtigungen_offen(${pw}, ${d.adressen}) as x`;
    return x as ZuVersenden[] | null;
  });
  if ("ablehnung" in offen) return { art: offen.ablehnung! };
  if (!offen.wert) return { art: "ungueltig" };
  let versendet = 0;
  let gescheitert = 0;
  for (const b of offen.wert) {
    try {
      await senden(benachrichtigungsMail(d.basisUrl, b));
    } catch (fehler) {
      protokolliereFehler("betrieb_benachrichtigung_mail", fehler);
      gescheitert++;
      continue;
    }
    const r = await huelle(d, async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_benachrichtigung_versendet(${pw}, ${d.adressen}, ${b.id}) as x`;
      return x as { versendet: boolean } | null;
    });
    if ("ablehnung" in r) return { art: r.ablehnung! };
    // Sitzung inzwischen abgelaufen: Diese Mail ist hinaus, bleibt aber offen.
    if (!r.wert) return { art: "ungueltig" };
    versendet++;
  }
  return { art: "erledigt", versendet, gescheitert };
}
