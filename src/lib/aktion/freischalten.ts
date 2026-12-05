// Ohne Laufzeit-Importe über "@/": Das Skript aktion:freischalten lädt diese Datei direkt mit Node.
import type { Sql } from "postgres";
import { baueUebernahmeMail } from "../mail/vereinsmail.ts";
import type { Mail } from "../mail/versand.ts";
import { UUID } from "../verein/einladen.ts";

// Freischalten einer Aktion mit Übernahme der Zusagen (Plan 3, Abschnitt 3). Bis Schritt 4 nur
// über das lokale Skript, danach über eine Funktion für den Betreiber.

export interface Freischaltung {
  /** Was auf die Konsole darf: nur Kennungen und Zahlen. */
  zusammenfassung: { aktionId: string; uebernommen: string[] };
  /** Je übernommener Zusage eine Mail an die aktive Ansprechperson (P5). */
  mails: Mail[];
}

interface Uebernahme {
  aktion_je_verein_id: string;
  zusage_id: string;
  ansprechperson_id: string;
}

/**
 * Schaltet die Aktion in einer Transaktion frei und baut danach die Mails zu den übernommenen
 * Zusagen. Die Werte der Mail stammen aus der Momentaufnahme der neuen Zusage. Verschickt wird
 * erst nach dem Speichern, durch den Aufrufer.
 */
export async function freischalteAktion(sql: Sql, o: { aktionId: string; basisUrl: string }): Promise<Freischaltung> {
  if (!UUID.test(o.aktionId)) throw new Error("Die Kennung der Aktion ist keine UUID.");
  return (await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [{ ergebnis }] = await t`select intern.aktion_freischalten(${o.aktionId}) as ergebnis`;
    const uebernommen = (ergebnis as { uebernommen: Uebernahme[] }).uebernommen;
    const mails: Mail[] = [];
    for (const u of uebernommen) {
      const [z] = await t`
        select p.email, v.name as verein, a.titel as aktion, z.sponsor_name, qa.titel as quelle_aktion,
               g.betrag_cent, g.obergrenze_cent, z.beginn, z.ende, z.nachfrist_stunden
        from zusage z
        join ansprechperson p on p.id = z.ansprechperson_id
        join verein v on v.id = z.verein_id
        join aktion a on a.id = z.aktion_id
        join zusage q on q.id = z.quelle_zusage_id
        join aktion qa on qa.id = q.aktion_id
        join zusage_geld_je_teilnahme g on g.zusage_id = z.id
        where z.id = ${u.zusage_id}`;
      mails.push(
        baueUebernahmeMail({
          an: z.email,
          verein: z.verein,
          aktion: z.aktion,
          sponsor: z.sponsor_name,
          quelleAktion: z.quelle_aktion,
          betragCent: z.betrag_cent,
          obergrenzeCent: z.obergrenze_cent,
          beginn: z.beginn,
          ende: z.ende,
          nachfristStunden: z.nachfrist_stunden,
          basisUrl: o.basisUrl,
        }),
      );
    }
    return {
      zusammenfassung: { aktionId: o.aktionId, uebernommen: uebernommen.map((u) => u.aktion_je_verein_id) },
      mails,
    };
  })) as Freischaltung;
}
