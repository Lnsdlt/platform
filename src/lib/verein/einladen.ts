// Ohne Laufzeit-Importe über "@/": scripts/verein-einladen.ts lädt diese Datei direkt mit Node.
import type { Sql } from "postgres";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFreigabeAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
} from "../db/testdaten.ts";
import { pruefeSchriftzeichen } from "../material/zeichen.ts";
import { baueEinladungsmail } from "../mail/vereinsmail.ts";
import type { Mail } from "../mail/versand.ts";
import { neuesToken, vereinLinkPruefwert } from "../sicherheit/pruefwerte.ts";

// Einladung eines Vereins bis Schritt 4 (Plan 3, Abschnitt 1): nur lokal, nur erfundene Daten.
// Das Token steht nur in der Mail, nie im Ergebnis für die Konsole.

export interface EinladungsOptionen {
  /** Bestehende Aktion. Fehlt sie, entstehen Sponsor, Aktion, Geldwerte und Texte neu. */
  aktionId?: string;
  vereinName?: string;
  email?: string;
  sitzungSchluessel: string;
  basisUrl: string;
}

export interface Einladung {
  /** Was auf die Konsole darf: nur Kennungen, kein Token. */
  zusammenfassung: {
    aktionId: string;
    vereinId: string;
    aktionJeVereinId: string;
    ansprechpersonId: string;
    betriebseinstellungAngelegt: boolean;
  };
  mail: Mail;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Erfundener Zusatz, damit Namen und Adressen bei mehreren Läufen verschieden sind. */
function zufall(): string {
  return neuesToken().replace(/[^a-z0-9]/gi, "").slice(0, 6).toLowerCase();
}

/**
 * Legt den Einladungslink für eine Ansprechperson an und baut die Mail. Läuft in der
 * Transaktion des Aufrufers. Das Token steht nur in der Mail.
 */
export async function einladungAnlegen(
  t: Sql,
  e: {
    ansprechpersonId: string;
    vereinId: string;
    vereinName: string;
    email: string;
    sitzungSchluessel: string;
    basisUrl: string;
  },
): Promise<Mail> {
  const [b] = await t`select verein_einladung_gueltig_stunden as stunden from betrieb_einstellung`;
  if (!b) throw new Error("Es gibt keine Betriebseinstellung.");
  const token = neuesToken();
  await t`
    insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
    values (
      ${vereinLinkPruefwert(e.sitzungSchluessel, token)}, 'einladung', ${e.ansprechpersonId}, ${e.vereinId},
      now() + make_interval(hours => ${b.stunden as number})
    )`;
  const [hinweis] = await t`select version, text from datenschutzhinweis_verein order by version desc limit 1`;
  if (!hinweis) throw new Error("Es gibt keinen Datenschutzhinweis für Vereine.");
  return baueEinladungsmail({
    an: e.email,
    verein: e.vereinName,
    basisUrl: e.basisUrl,
    token,
    gueltigStunden: b.stunden as number,
    datenschutzhinweis: { version: hinweis.version as number, text: hinweis.text as string },
  });
}

export async function ladeEin(sql: Sql, o: EinladungsOptionen): Promise<Einladung> {
  if (o.aktionId !== undefined && !UUID.test(o.aktionId)) {
    throw new Error("Die Kennung der Aktion ist keine UUID.");
  }
  // Namen erscheinen im Material als Bild. Zeichen außerhalb der Schrift werden schon beim
  // Anlegen abgewiesen, damit sie nie das fertige Material blockieren (Plan 3, Abschnitt 5).
  if (o.vereinName !== undefined) pruefeSchriftzeichen(o.vereinName, "Der Vereinsname");
  return (await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    let betriebseinstellungAngelegt = false;
    const [b] = await t`select 1 from betrieb_einstellung`;
    if (!b) {
      // Nur lokal: die Testwerte aus den Plänen. Auf Supabase setzt der Inhaber sie selbst.
      await legeBetriebseinstellungAn(t);
      betriebseinstellungAngelegt = true;
    }

    let aktionId = o.aktionId;
    if (aktionId === undefined) {
      const sponsorId = await legeSponsorAn(t, `Beispiel Sponsor ${zufall()}`);
      aktionId = await legeAktionAn(t, { sponsorId, texte: await legeTexteAn(t), freischalten: false });
      // Nur lokal: eine erfundene Freigabe des Sponsors, damit aktion:freischalten geht (Plan 4a).
      await legeFreigabeAn(t, aktionId);
    } else {
      const [vorhanden] = await t`
        select s.name as sponsor from aktion a join sponsor s on s.id = a.sponsor_id where a.id = ${aktionId}`;
      if (!vorhanden) throw new Error("Eine Aktion mit dieser Kennung gibt es nicht.");
      pruefeSchriftzeichen(vorhanden.sponsor as string, "Der Sponsorname der Aktion");
    }

    const vereinName = o.vereinName ?? `SV Beispiel ${zufall()}`;
    const vereinId = await legeVereinAn(t, vereinName);
    const aktionJeVereinId = await legeAktionJeVereinAn(t, aktionId, vereinId, false);
    const email = o.email ?? `vorstand-${zufall()}@beispiel.invalid`;
    const [{ id: ansprechpersonId }] = await t`
      insert into ansprechperson (verein_id, vorname, nachname, email)
      values (${vereinId}, 'Erika', 'Beispiel', ${email})
      returning id`;

    const mail = await einladungAnlegen(t, {
      ansprechpersonId,
      vereinId,
      vereinName,
      email,
      sitzungSchluessel: o.sitzungSchluessel,
      basisUrl: o.basisUrl,
    });
    return {
      zusammenfassung: { aktionId, vereinId, aktionJeVereinId, ansprechpersonId, betriebseinstellungAngelegt },
      mail,
    };
  })) as Einladung;
}
