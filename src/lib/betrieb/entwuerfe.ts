import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import { istTokenForm } from "@/lib/sicherheit/pruefwerte";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Entwürfe mit dem Zustand ihrer Freigabe durch den Sponsor, für „Nächster Schritt“ auf der
// Startseite (Entwurf BV5). Keine Personendaten.

/** "regeln": Im kurzen Entwurf fehlen noch Regeln (docs/plan-pilot.md); vorher geht keine Freigabe. */
export type FreigabeZustand = "freigegeben" | "angefragt" | "veraltet" | "keine" | "regeln";

export interface Entwurf {
  id: string;
  titel: string;
  beginn: string;
  ende: string;
  freigabe: FreigabeZustand;
}

/** Nächster Schritt eines Entwurfs nach dem Zustand seiner Freigabe. */
export const NAECHSTER_SCHRITT: Record<FreigabeZustand, string> = {
  regeln: "Regeln ergänzen",
  keine: "Freigabe anfragen",
  veraltet: "Freigabe neu anfragen",
  angefragt: "Freigabe des Sponsors abwarten",
  freigegeben: "Aktion freischalten",
};

/** Entwürfe, oder null ohne gültige Sitzung. */
export async function entwuerfeLesen(d: BetriebsAbhaengigkeiten, token: string | undefined): Promise<Entwurf[] | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_entwuerfe(${pw}, ${d.adressen}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`;
    return (x as Entwurf[] | null) ?? null;
  });
}
