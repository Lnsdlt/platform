import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import type { Mail } from "@/lib/mail/versand";
import { benachrichtigungenVersenden } from "./benachrichtigungen";
import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import type { BetriebsAbhaengigkeiten } from "./zugang";

// Freischalten im Betreiberbereich (Plan 4a, Abschnitt 6). Die Hülle prüft Sitzung und zweiten
// Faktor, intern.aktion_freischalten alle Voraussetzungen unter der Sperre der Aktion, und der
// Protokolleintrag entsteht in derselben Transaktion. Danach gehen die offenen Benachrichtigungen
// über denselben Versand wie der Knopf auf der Startseite hinaus. Eine gescheiterte Mail bleibt
// offen, die Freischaltung bleibt bestehen.

/** Fehlercodes von intern.aktion_freischalten, die nur hier vorkommen. */
function freischaltZusatz(code: string): Ablehnung | null {
  if (code === "HTF02") return "schon_freigeschaltet";
  if (code === "HTF03") return "ohne_geld";
  if (code === "HTF04") return "sponsor_geaendert";
  if (code === "HTF24") return "ohne_verein";
  if (code === "HTF25") return "ohne_freigabe";
  return null;
}

/**
 * Schaltet eine Aktion frei und verschickt danach alle offenen Benachrichtigungen. `senden` ist
 * der Mailversand. Ergebnis: Zahl verschickter und gescheiterter Mails.
 */
export async function aktionFreischalten(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown },
  senden: (m: Mail) => Promise<void>,
): Promise<Ergebnis<{ versendet: number; gescheitert: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_aktion_freischalten(${pw}, ${d.adressen}, ${id},
          ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`;
      return x as { uebernommen: number; start: number } | null;
    },
    freischaltZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  if (!r.wert) return { art: "ungueltig" };
  return benachrichtigungenVersenden(d, e, senden);
}
