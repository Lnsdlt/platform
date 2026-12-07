import type { Sql } from "postgres";
import { imVereinsvorgang, imVorgang } from "@/lib/db/vereinsvorgang";
import { adressPruefwert, istTokenForm, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { istGesperrt } from "./sperre";

export interface BestaetigungsAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  umgebung: Umgebung;
}

export type BestaetigungsErgebnis =
  | "bestaetigt"
  | "schon_dabei"
  /** Der Verein ist aus der Aktion zurückgezogen. Nichts wurde gespeichert (Plan 4a, Abschnitt 7). */
  | "zurueckgezogen"
  | "abgelaufen"
  | "ungueltig"
  | "gesperrt"
  /** Nur in der Server Action bei einem unerwarteten Fehler. */
  | "fehler";

async function vereinDesLinks(d: BestaetigungsAbhaengigkeiten, pruefwert: string): Promise<string | null> {
  const [{ verein }] = await imVorgang(
    d.sql,
    (tx) => tx`select intern.bestaetigungslink_verein(${pruefwert}) as verein`,
  );
  return verein;
}

/** Für die Seite hinter dem Link: Zeigt sie den Knopf zum Bestätigen? [P1] */
export async function istBestaetigungslink(d: BestaetigungsAbhaengigkeiten, token: unknown): Promise<boolean> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return false;
  return (await vereinDesLinks(d, tokenPruefwert(d.schluessel, token))) !== null;
}

export interface Bestaetigung {
  ergebnis: BestaetigungsErgebnis;
  /** Kennung der Aktionsseite des Links, für die Seite danach mit dem neuen Stand (Plan 4.4). */
  kennung: string | null;
}

/** Bestätigt per Knopf (POST), nie schon beim Aufruf des Links [P1]. */
export async function bestaetige(d: BestaetigungsAbhaengigkeiten, token: unknown): Promise<Bestaetigung> {
  const ohne = (ergebnis: BestaetigungsErgebnis): Bestaetigung => ({ ergebnis, kennung: null });
  if (istGesperrt(d.umgebung)) return ohne("gesperrt");
  if (!istTokenForm(token)) return ohne("ungueltig");
  const link = tokenPruefwert(d.schluessel, token);
  const verein = await vereinDesLinks(d, link);
  if (verein === null) return ohne("ungueltig");

  return imVereinsvorgang(d.sql, verein, async (tx) => {
    // Aktion, Kennung und Adresse für den Prüfwert. RLS zeigt nur Zeilen dieses Vereins.
    // Die Kennung wird vorher gelesen: Bei "schon dabei" verschwindet die Teilnahme samt Link.
    const [z] = await tx`
      select t.aktion_id, av.kennung, f.email_normalisiert
      from link_token l
      join teilnahme t on t.id = l.teilnahme_id
      join aktion_je_verein av on av.id = t.aktion_je_verein_id
      join fan f on f.id = t.fan_id
      where l.pruefwert = ${link}`;
    if (!z) return ohne("ungueltig");
    const adresse = adressPruefwert(d.schluessel, z.aktion_id, z.email_normalisiert);
    const [{ ergebnis }] = await tx`select intern.bestaetigen(${link}, ${adresse}) as ergebnis`;
    const e = ergebnis as BestaetigungsErgebnis;
    return { ergebnis: e, kennung: e === "bestaetigt" || e === "schon_dabei" ? (z.kennung as string) : null };
  });
}

export async function bestaetigeTeilnahme(
  d: BestaetigungsAbhaengigkeiten,
  token: string,
): Promise<BestaetigungsErgebnis> {
  return (await bestaetige(d, token)).ergebnis;
}
