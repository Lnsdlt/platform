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
export async function istBestaetigungslink(d: BestaetigungsAbhaengigkeiten, token: string): Promise<boolean> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return false;
  return (await vereinDesLinks(d, tokenPruefwert(d.schluessel, token))) !== null;
}

/** Bestätigt per Knopf (POST), nie schon beim Aufruf des Links [P1]. */
export async function bestaetigeTeilnahme(
  d: BestaetigungsAbhaengigkeiten,
  token: string,
): Promise<BestaetigungsErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!istTokenForm(token)) return "ungueltig";
  const link = tokenPruefwert(d.schluessel, token);
  const verein = await vereinDesLinks(d, link);
  if (verein === null) return "ungueltig";

  return imVereinsvorgang(d.sql, verein, async (tx) => {
    // Aktion und Adresse für den Prüfwert. RLS zeigt nur Zeilen dieses Vereins.
    const [z] = await tx`
      select t.aktion_id, f.email_normalisiert
      from link_token l
      join teilnahme t on t.id = l.teilnahme_id
      join fan f on f.id = t.fan_id
      where l.pruefwert = ${link}`;
    if (!z) return "ungueltig";
    const adresse = adressPruefwert(d.schluessel, z.aktion_id, z.email_normalisiert);
    const [{ ergebnis }] = await tx`select intern.bestaetigen(${link}, ${adresse}) as ergebnis`;
    return ergebnis as BestaetigungsErgebnis;
  });
}
