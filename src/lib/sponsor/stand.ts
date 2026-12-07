import { sponsorStandPruefwert } from "@/lib/betrieb/zugang";
import { imZugang, SPONSORROLLE } from "@/lib/db/vereinsvorgang";
import { berichtAufbereiten, type Bericht, type BerichtRoh } from "./bericht";
import { vorpruefen, type SponsorAbhaengigkeiten, type SponsorAblehnung, type SponsorEingabe } from "./freigabe";

// Zwischenstand und Abschlussbericht für den Sponsor (Plan 4b, Abschnitt 10). Das Token aus dem
// Link ist der einzige Ausweis. Sperre, Herkunft und Ratenbegrenzung je IP wie bei der Freigabe.
// Ein unbekannter, widerrufener oder abgelaufener Link heißt für den Sponsor gleich: ungültig.

export type StandAntwort = { art: "bericht"; bericht: Bericht; gueltigBis: string | null } | { art: SponsorAblehnung };

export async function standLaden(d: SponsorAbhaengigkeiten, e: SponsorEingabe): Promise<StandAntwort> {
  const pw = await vorpruefen(d, e, sponsorStandPruefwert);
  if (pw === "gesperrt" || pw === "abgelehnt" || pw === "zu_viele" || pw === "ungueltig") return { art: pw };
  const roh = await imZugang(d.sql, SPONSORROLLE, async (tx) => {
    const [{ x }] = await tx`select intern.sponsor_stand(${pw}) as x`;
    return x as (BerichtRoh & { gueltig_bis: string | null }) | null;
  });
  if (!roh) return { art: "ungueltig" };
  return { art: "bericht", bericht: berichtAufbereiten(roh), gueltigBis: roh.gueltig_bis };
}
