// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei direkt mit Node.
import type { Sql } from "postgres";
import type { Mail } from "../mail/versand.ts";
import { einladungAnlegen, UUID } from "./einladen.ts";

// Ersetzen, Löschen auf Wunsch und Auskunft der Ansprechperson (Plan 3, Abschnitt 8). Bis
// Schritt 4 nur über lokale Skripte, danach über eine Funktion für den Betreiber.

export interface ErsetzenOptionen {
  ansprechpersonId: string;
  /** Neue Ansprechperson. Fehlt sie, wird die bisherige nur beendet (etwa beim Löschen). */
  neu?: { vorname: string; nachname: string; email: string };
  /** Name, Mail, Links und Sitzungen der bisherigen Person sofort entfernen (Löschen auf Wunsch). */
  datenEntfernen: boolean;
  sitzungSchluessel: string;
  basisUrl: string;
}

export interface Ersetzung {
  /** Was auf die Konsole darf: nur Kennungen. */
  zusammenfassung: { bisherigeId: string; neueId: string | null };
  /** Einladung für die neue Person, sonst null. */
  mail: Mail | null;
}

function pruefeKennung(id: string): void {
  if (!UUID.test(id)) throw new Error("Die Kennung der Ansprechperson ist keine UUID.");
}

/**
 * Ersetzt oder beendet eine Ansprechperson in einer Transaktion. Ihre Sitzungen enden sofort,
 * offene Links werden gelöscht. Zusagen und Freigaben bleiben als Nachweis mit ihrer Kennung.
 */
export async function ersetzeAnsprechperson(sql: Sql, o: ErsetzenOptionen): Promise<Ersetzung> {
  pruefeKennung(o.ansprechpersonId);
  return (await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    if (!o.neu) {
      const [{ gefunden }] = await t`
        select intern.ansprechperson_beenden(${o.ansprechpersonId}, ${o.datenEntfernen}) as gefunden`;
      if (!gefunden) throw new Error("Eine Ansprechperson mit dieser Kennung gibt es nicht.");
      return { zusammenfassung: { bisherigeId: o.ansprechpersonId, neueId: null }, mail: null };
    }
    const [{ neu }] = await t`
      select intern.ansprechperson_ersetzen(
        ${o.ansprechpersonId}, ${o.neu.vorname}, ${o.neu.nachname}, ${o.neu.email}, ${o.datenEntfernen}
      ) as neu`;
    const [v] = await t`
      select v.id, v.name from ansprechperson a join verein v on v.id = a.verein_id where a.id = ${neu}`;
    const mail = await einladungAnlegen(t, {
      ansprechpersonId: neu,
      vereinId: v.id,
      vereinName: v.name,
      email: o.neu.email,
      sitzungSchluessel: o.sitzungSchluessel,
      basisUrl: o.basisUrl,
    });
    return { zusammenfassung: { bisherigeId: o.ansprechpersonId, neueId: neu as string }, mail };
  })) as Ersetzung;
}

export interface AnsprechpersonAuskunft {
  person: {
    vorname: string | null;
    nachname: string | null;
    email: string | null;
    verein: string;
    erstellt_am: string;
    ersetzt_am: string | null;
    daten_entfernt_am: string | null;
  };
  links: { zweck: "einladung" | "login"; erstellt_am: string; gueltig_bis: string; verbraucht_am: string | null }[];
  sitzungen: { erstellt_am: string; laeuft_ab: string; beendet_am: string | null }[];
  /** Zusagen dieser Person mit ihrer Momentaufnahme (B1). */
  zusagen: {
    aktion: string;
    zeitpunkt: string;
    art: "erteilt" | "uebernommen";
    zusagetext_version: number;
    sponsor: string;
    beginn: string;
    ende: string;
    nachfrist_stunden: number;
    betrag_cent: number | null;
    obergrenze_cent: number | null;
  }[];
  /** Von dieser Person hochgeladene Wappen, ohne das Bild selbst (C). */
  wappen: { hochgeladen_am: string; rechte_bestaetigt_am: string; breite: number; hoehe: number; pruefsumme: string }[];
  /** Von dieser Person gesetzte Farben (C). */
  farben: { gesetzt_am: string; farbe: string; schriftfarbe: "schwarz" | "weiss" }[];
  /** Freigaben von Texten durch diese Person (D). */
  freigaben: {
    aktion: string;
    zeitpunkt: string;
    kanal: "whatsapp" | "instagram" | "aushang";
    tonlage: "locker" | "sachlich";
    quelle: "vorlage" | "ki";
    vorlage_version: number | null;
    werbekennzeichnung_version: number;
  }[];
}

/** Auskunft für eine Ansprechperson, auch eine frühere ohne Zugang. Null, wenn es sie nicht gibt. */
export async function auskunftAnsprechperson(sql: Sql, id: string): Promise<AnsprechpersonAuskunft | null> {
  pruefeKennung(id);
  const [{ auskunft }] = await sql`select intern.ansprechperson_auskunft(${id}) as auskunft`;
  return (auskunft as AnsprechpersonAuskunft | null) ?? null;
}
