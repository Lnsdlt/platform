import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import type { BetriebsAbhaengigkeiten } from "./zugang";

// Einfrieren am Stichtag (Plan 4b, Abschnitt 5). Die Hülle prüft Sitzung und zweiten Faktor,
// intern.abrechnung_einfrieren alles Übrige unter der Sperre der Aktion und schreibt das Protokoll.
// Gerechnet wird nur in der Datenbank; nur diese Zahl gilt für das Geld.

/** Fehlercodes des Einfrierens, die nur hier vorkommen. HTF29 heißt auch beim Streichen: eingefroren. */
export function abrechnungZusatz(code: string): Ablehnung | null {
  if (code === "HTF26") return "nicht_gefunden";
  if (code === "HTF29") return "schon_eingefroren";
  if (code === "HTF30") return "einfrieren_zu_frueh";
  return null;
}

/** Friert die Abrechnung einer Aktion von Hand ein. Ergebnis: Zahl der Vereine in der Abrechnung. */
export async function abrechnungEinfrieren(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown },
): Promise<Ergebnis<{ vereine: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_abrechnung_einfrieren(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { vereine: number } | null;
    },
    abrechnungZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", vereine: r.wert.vereine } : { art: "ungueltig" };
}
