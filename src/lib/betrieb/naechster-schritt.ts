import type { AktionInListe } from "./aktionen";
import { NAECHSTER_SCHRITT, type FreigabeZustand } from "./entwuerfe";

// Spalte „Nächster Schritt“ der Aktionsliste (Entwurf BV5): im Entwurf nach dem Freigabe-Stand,
// nach dem Ende „Abrechnung einfrieren“, sobald es geht, nach der Abrechnung die offenen
// Auszahlungen. Sonst steht kein Schritt an (null, angezeigt als „–“).

export function naechsterSchritt(
  a: Pick<AktionInListe, "zustand" | "einfrieren_ab" | "abgerechnet" | "offene_auszahlungen">,
  freigabe: FreigabeZustand | undefined,
  jetzt: Date,
): string | null {
  if (a.zustand === "entwurf") return NAECHSTER_SCHRITT[freigabe ?? "keine"];
  if (a.zustand !== "beendet") return null;
  if (!a.abgerechnet) return a.einfrieren_ab && jetzt.getTime() >= new Date(a.einfrieren_ab).getTime() ? "Abrechnung einfrieren" : null;
  return a.offene_auszahlungen > 0 ? `Auszahlung: ${a.offene_auszahlungen} offen` : null;
}
