import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { benachrichtigungsMail, type Benachrichtigungsart, type ZuVersenden } from "@/lib/mail/benachrichtigungsmail";
import { istStoerung, type Mail } from "@/lib/mail/versand";
import { protokolliereFehler } from "@/lib/server/fehler";
import { istTokenForm } from "@/lib/sicherheit/pruefwerte";
import { huelle, vorpruefung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Benachrichtigungen an Vereine (Plan 4a, Abschnitt 4): "neu_zusagen", "start" und "uebernommen",
// seit Plan 4b (C2) "abrechnung".
// Bewusst einfach: Die Startseite zeigt die offenen, ein Knopf verschickt sie. Verschickt wird
// außerhalb jeder Transaktion, jede erfolgreiche Mail wird danach markiert. Eine gescheiterte
// Mail bleibt offen und geht beim nächsten Klick erneut. Ins Log kommt nur der Fehlercode.

export type { Benachrichtigungsart };

/** Eine offene Benachrichtigung auf der Startseite, ohne Personendaten. */
export interface OffeneBenachrichtigung {
  id: string;
  art: Benachrichtigungsart;
  verein_id: string;
  verein: string;
  aktion_id: string;
  aktion: string;
  faellig_seit: string;
  /** Ohne aktive Ansprechperson geht die Mail noch nicht hinaus. */
  wartet_auf_person: boolean;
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
      // Bei einer Störung von Brevo nicht jede weitere Mail bis zum Zeitlimit versuchen: Die
      // übrigen bleiben offen, der nächste Klick versucht sie erneut.
      if (istStoerung(fehler)) {
        gescheitert += offen.wert.length - versendet - gescheitert;
        break;
      }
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
