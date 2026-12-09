import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import {
  bereiteFreischaltenVor,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";

let db: Testdatenbank;
let sponsor: string;
let texte: Texte;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  sponsor = await legeSponsorAn(db.sql);
  texte = await legeTexteAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

describe("Einwilligungstexte (Regel 6)", () => {
  it("speichert eine Prüfsumme des Textes", async () => {
    const [zeile] = await db.sql`
      select pruefsumme, encode(sha256(convert_to(text, 'UTF8')), 'hex') as erwartet
      from einwilligungstext where id = ${texte.datenschutz}`;
    expect(zeile.pruefsumme).toBe(zeile.erwartet);
  });

  // Die Eigentümerin (Migrationsrolle) könnte den Trigger abschalten. Das lässt sich in
  // Postgres nicht verhindern, siehe docs/umgebungen.md.
  it("lässt sich weder ändern noch löschen noch leeren, auch nicht von der Eigentümerin, solange der Trigger an ist", async () => {
    for (const sql of [db.sql, db.migrationsSql]) {
      await expect(
        sql`update einwilligungstext set text = 'geändert' where id = ${texte.werbung}`,
      ).rejects.toThrow(/unveränderlich/);
      await expect(sql`delete from einwilligungstext where id = ${texte.werbung}`).rejects.toThrow(
        /unveränderlich/,
      );
    }
  });

  it("lässt sich nicht leeren, auch nicht mit cascade", async () => {
    // Nur die Meldung der Textsperre zählt. Ein Treffer der Aktionssperre oder des
    // Fremdschlüssels würde verdecken, dass die Textsperre fehlt.
    for (const sql of [db.sql, db.migrationsSql]) {
      await expect(sql`truncate einwilligungstext cascade`).rejects.toThrow(/unveränderlich/);
    }
  });

  it("verlangt eine neue Version statt einer Änderung", async () => {
    await expect(
      db.sql`insert into einwilligungstext (art, version, text) values ('werbung', 1, 'doppelt')`,
    ).rejects.toThrow(/duplicate key/);
  });

  it("lässt in einer Aktion nur Texte der passenden Art zu", async () => {
    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    await expect(
      db.sql`update aktion set text_datenschutz_id = ${texte.werbung} where id = ${entwurf}`,
    ).rejects.toThrow(/foreign key/);
  });
});

describe("Aktion und Einstellungen", () => {
  it("verlangt bei Verlosung einen Text für die Teilnahmebedingungen und umgekehrt", async () => {
    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    await expect(
      db.sql`update aktion set verlosung = true where id = ${entwurf}`,
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.sql`update aktion set verlosung_an_werbung_gekoppelt = true where id = ${entwurf}`,
    ).rejects.toThrow(/check constraint/);
  });

  it("verlangt die Altersabfrage ausdrücklich, passend zum Mindestalter", async () => {
    const id = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    const [{ altersabfrage }] = await db.sql`select altersabfrage from aktion where id = ${id}`;
    expect(altersabfrage).toBe(false);
    // Im Entwurf darf die Altersabfrage leer sein (kurzer Entwurf, docs/plan-pilot.md); freigeschaltet
    // nie. Einen Standardwert gibt es nicht.
    await db.sql`update aktion set altersabfrage = null where id = ${id}`;
    // Die Sperre gegen direktes Freischalten (Plan 2) wird hier geöffnet, damit die CHECK-Bedingung
    // selbst greift und nicht schon der Trigger.
    await expect(
      db.sql.begin(async (tx) => {
        await tx`select set_config('hometurf.freischaltung', 'an', true)`;
        await tx`update aktion set status = 'freigeschaltet' where id = ${id}`;
      }),
    ).rejects.toThrow(/aktion_frei_nur_vollstaendig/);
    await db.sql`update aktion set altersabfrage = false where id = ${id}`;
    await expect(
      db.sql`update aktion set altersabfrage = true where id = ${id}`,
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.sql`update aktion set mindestalter = 16 where id = ${id}`,
    ).rejects.toThrow(/check constraint/);
    await db.sql`update aktion set altersabfrage = true, mindestalter = 16 where id = ${id}`;
  });

  it("verlangt ein Ende nach dem Beginn", async () => {
    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    await expect(db.sql`update aktion set ende = beginn where id = ${entwurf}`).rejects.toThrow(
      /check constraint/,
    );
  });

  it("speichert Geld nur als ganze Cent, Obergrenze mindestens ein Betrag (Regel 14)", async () => {
    const spalten = await db.sql`
      select table_name, column_name, data_type from information_schema.columns
      where table_schema = 'public' and column_name like '%cent%'`;
    expect(spalten.length).toBeGreaterThan(0);
    for (const s of spalten) expect(["integer", "bigint"]).toContain(s.data_type);

    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    for (const [betrag, grenze] of [[0, 100], [-1, 100], [300, 299]]) {
      await expect(
        db.sql`update aktion_geld_je_teilnahme set betrag_cent = ${betrag}, obergrenze_cent = ${grenze}
               where aktion_id = ${entwurf}`,
      ).rejects.toThrow(/check constraint/);
    }
    // Achtung: Postgres rundet 2.5 beim Speichern in integer still auf. Gegen Bruchteile
    // schützt deshalb erst die Prüfung im Code, der Beträge entgegennimmt.
  });

  it("hat kein Feld für Bankverbindungen (Regel 13)", async () => {
    const spalten = await db.sql`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'
        and column_name ~* '(iban|bic|bank|konto|kontoinhaber|swift)'`;
    expect(spalten).toEqual([]);
  });

  it("lässt eine Aktion ohne Betrag und Obergrenze nicht freischalten", async () => {
    const [{ id }] = await db.sql`
      insert into aktion (
        sponsor_id, titel, region, hoechstzahl_vereine, frist_freigabe_name_tage, kampagnentyp, beginn, ende,
        nachfrist_stunden, frist_unbestaetigt_tage,
        pruef_frist_tage, loeschfrist_ohne_werbung_tage, werbe_einwilligung, altersabfrage,
        verlosung, verlosung_an_werbung_gekoppelt, text_datenschutz_id, text_werbung_id
      ) values (
        ${sponsor}, 'Ohne Geld', 'Beispielregion', 30, 1095, 'geld_je_teilnahme', now(), now() + interval '1 day', 48, 7, 14, 30,
        'kuer', false, false, false, ${texte.datenschutz}, ${texte.werbung}
      ) returning id`;
    await expect(
      db.sql`select intern.aktion_freischalten(${id}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG})`,
    ).rejects.toThrow(/Betrag und Obergrenze/);
    // Auch der direkte Weg scheitert, schon am Freischaltweg.
    await expect(db.sql`update aktion set status = 'freigeschaltet' where id = ${id}`).rejects.toThrow(
      /nur über intern.aktion_freischalten/,
    );
  });

  it("ändert Betrag und Obergrenze nicht, während die Aktion gerade freigeschaltet wird", async () => {
    const id = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    await bereiteFreischaltenVor(db.sql, id);
    const freischalten = await db.sql.reserve();
    const aendern = await db.sql.reserve();
    try {
      await freischalten`begin`;
      await freischalten`select intern.aktion_freischalten(${id}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG})`;
      // Die Änderung muss auf die Freischaltung warten, statt den alten Stand zu sehen.
      await aendern`begin`;
      await aendern`set local lock_timeout = '300ms'`;
      await expect(
        aendern`update aktion_geld_je_teilnahme set betrag_cent = 1 where aktion_id = ${id}`,
      ).rejects.toThrow(/lock timeout/);
      await aendern`rollback`;
      await freischalten`commit`;
      await expect(
        db.sql`update aktion_geld_je_teilnahme set betrag_cent = 1 where aktion_id = ${id}`,
      ).rejects.toThrow(/freigeschaltet/);
    } finally {
      await freischalten`rollback`.catch(() => {});
      await aendern`rollback`.catch(() => {});
      freischalten.release();
      aendern.release();
    }
  });

  it("schaltet nicht frei, wenn gleichzeitig Betrag und Obergrenze entfernt werden, auch unter REPEATABLE READ", async () => {
    for (const stufe of ["read committed", "repeatable read"]) {
      const id = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
      await bereiteFreischaltenVor(db.sql, id);
      const entfernen = await db.sql.reserve();
      const freischalten = await db.sql.reserve();
      try {
        await freischalten.unsafe(`begin isolation level ${stufe}`);
        await freischalten`select 1`; // Schnappschuss festlegen
        await entfernen`begin`;
        await entfernen`delete from aktion_geld_je_teilnahme where aktion_id = ${id}`;
        const versuch = freischalten`select intern.aktion_freischalten(${id}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG})`;
        const erwartung = expect(versuch).rejects.toThrow(
          /Betrag und Obergrenze|could not serialize/,
        );
        await new Promise((r) => setTimeout(r, 200));
        await entfernen`commit`;
        await erwartung;
        await freischalten`rollback`;
      } finally {
        // Offene Transaktionen schließen, damit die Verbindungen sauber in den Pool zurückgehen.
        await entfernen`rollback`.catch(() => {});
        await freischalten`rollback`.catch(() => {});
        entfernen.release();
        freischalten.release();
      }
      const [{ status }] = await db.sql`select status from aktion where id = ${id}`;
      expect(status).toBe("entwurf");
    }
  });

  it("lässt eine Aktion im Entwurf ändern", async () => {
    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    await db.sql`update aktion set titel = 'Neuer Titel', nachfrist_stunden = 24 where id = ${entwurf}`;
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = 200 where aktion_id = ${entwurf}`;
    const [zeile] = await db.sql`
      select a.titel, g.betrag_cent from aktion a join aktion_geld_je_teilnahme g on g.aktion_id = a.id
      where a.id = ${entwurf}`;
    expect(zeile).toEqual({ titel: "Neuer Titel", betrag_cent: 200 });
  });

  it("sperrt eine freigeschaltete Aktion mit allen Einstellungen (Regeln 10 und 12)", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const versuche = [
      db.migrationsSql`update aktion set titel = 'Anders' where id = ${aktion}`,
      db.migrationsSql`update aktion set ende = ende + interval '1 day' where id = ${aktion}`,
      db.migrationsSql`update aktion set status = 'entwurf' where id = ${aktion}`,
      db.migrationsSql`delete from aktion where id = ${aktion}`,
      db.migrationsSql`update aktion_geld_je_teilnahme set betrag_cent = 500 where aktion_id = ${aktion}`,
      db.migrationsSql`update aktion_geld_je_teilnahme set obergrenze_cent = 99999 where aktion_id = ${aktion}`,
      db.migrationsSql`delete from aktion_geld_je_teilnahme where aktion_id = ${aktion}`,
      db.migrationsSql`truncate aktion_geld_je_teilnahme`,
    ];
    for (const versuch of versuche) await expect(versuch).rejects.toThrow(/gesperrt|geleert/);
    const [zeile] = await db.sql`
      select g.betrag_cent, g.obergrenze_cent from aktion_geld_je_teilnahme g where g.aktion_id = ${aktion}`;
    expect(zeile).toEqual({ betrag_cent: 300, obergrenze_cent: 50_000 });
  });

  it("prüft die Form der Kennung in der Adresse", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const verein = await legeVereinAn(db.sql);
    for (const kennung of ["A", "mit leerzeichen", "-vorne", "hinten-", "../pfad", "x".repeat(61)]) {
      await expect(
        db.sql`insert into aktion_je_verein (aktion_id, verein_id, kennung)
               values (${aktion}, ${verein}, ${kennung})`,
      ).rejects.toThrow(/check constraint/);
    }
  });

  it("hat genau eine Zeile Betriebseinstellung", async () => {
    await db.sql`
      insert into betrieb_einstellung (raten_mails_je_adresse, raten_anmeldungen_je_ip,
        raten_fenster_minuten, raten_loeschfrist_stunden, mindestzeit_ausfuellen_sekunden,
        formular_hoechstalter_minuten, verein_einladung_gueltig_stunden,
        verein_login_gueltig_minuten, verein_sitzung_tage, raten_verein_login_je_adresse,
        raten_verein_login_je_ip, frist_ersetzte_ansprechperson_tage, uploads_je_verein_tag,
        frist_alte_wappen_tage, ki_aufrufe_je_verein_aktion, ki_hoechstdauer_sekunden,
        betreiber_login_gueltig_minuten, betreiber_sitzung_stunden, betreiber_vorsitzung_minuten,
        betreiber_totp_fehlversuche, raten_betreiber_login_je_adresse, raten_betreiber_login_je_ip,
        raten_sponsor_je_ip, sponsor_freigabe_gueltig_tage, frist_entfernter_betreiber_tage)
      values (3, 20, 60, 24, 3, 60, 168, 30, 7, 3, 20, 90, 10, 30, 10, 60, 15, 8, 10, 10, 3, 20, 20, 14, 90)`;
    await expect(
      db.sql`
        insert into betrieb_einstellung (id, raten_mails_je_adresse, raten_anmeldungen_je_ip,
          raten_fenster_minuten, raten_loeschfrist_stunden, mindestzeit_ausfuellen_sekunden,
          formular_hoechstalter_minuten, verein_einladung_gueltig_stunden,
          verein_login_gueltig_minuten, verein_sitzung_tage, raten_verein_login_je_adresse,
          raten_verein_login_je_ip, frist_ersetzte_ansprechperson_tage, uploads_je_verein_tag,
          frist_alte_wappen_tage, ki_aufrufe_je_verein_aktion, ki_hoechstdauer_sekunden,
        betreiber_login_gueltig_minuten, betreiber_sitzung_stunden, betreiber_vorsitzung_minuten,
        betreiber_totp_fehlversuche, raten_betreiber_login_je_adresse, raten_betreiber_login_je_ip,
        raten_sponsor_je_ip, sponsor_freigabe_gueltig_tage, frist_entfernter_betreiber_tage)
        values (false, 3, 20, 60, 24, 3, 60, 168, 30, 7, 3, 20, 90, 10, 30, 10, 60, 15, 8, 10, 10, 3, 20, 20, 14, 90)`,
    ).rejects.toThrow(/check constraint/);
  });
});

describe("Zusammenhalt der Vereine", () => {
  let aktion: string;
  let vereinA: string;
  let vereinB: string;
  let avA: string;
  let avB: string;

  beforeAll(async () => {
    aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    vereinA = await legeVereinAn(db.sql, "TSV Beispielstadt");
    vereinB = await legeVereinAn(db.sql, "FC Musterdorf");
    avA = await legeAktionJeVereinAn(db.sql, aktion, vereinA);
    avB = await legeAktionJeVereinAn(db.sql, aktion, vereinB);
  });

  it("lässt keine Teilnahme zu, deren Verein nicht zur Fassung der Aktion passt", async () => {
    await expect(
      db.sql`insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id)
             values (${avA}, ${aktion}, ${vereinB})`,
    ).rejects.toThrow(/foreign key/);
  });

  it("lässt keinen Fan eines anderen Vereins an einer Teilnahme zu", async () => {
    const fanB = await legeFanAn(db.sql, vereinB);
    await expect(legeTeilnahmeAn(db.sql, avA, fanB)).rejects.toThrow(/foreign key/);
  });

  it("lässt keinen Nachweis mit Fan eines anderen Vereins zu", async () => {
    const fanB = await legeFanAn(db.sql, vereinB);
    await expect(
      db.sql`insert into einwilligung_ereignis (verein_id, fan_id, einwilligungstext_id, art)
             values (${vereinA}, ${fanB}, ${texte.datenschutz}, 'erteilt')`,
    ).rejects.toThrow(/foreign key/);
  });

  it("führt dieselbe Adresse je Verein nur einmal, bei verschiedenen Vereinen getrennt", async () => {
    const email = "doppelt@beispiel.invalid";
    const anlegen = (verein: string) => db.sql`
      insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
      values (${verein}, 'Erika', 'Beispiel', ${email}, ${email})`;
    await anlegen(vereinA);
    await anlegen(vereinB);
    await expect(anlegen(vereinA)).rejects.toThrow(/duplicate key/);
  });

  it("lässt je Fassung und Fan auch bei gleichzeitigem Absenden nur eine Teilnahme zu", async () => {
    const fan = await legeFanAn(db.sql, vereinA);
    const ergebnisse = await Promise.allSettled(
      Array.from({ length: 5 }, () => legeTeilnahmeAn(db.sql, avA, fan)),
    );
    expect(ergebnisse.filter((e) => e.status === "fulfilled")).toHaveLength(1);
  });

  it("zählt einen Prüfwert je Aktion nur einmal, über alle Vereine (Regel 15)", async () => {
    const pruefwert = testPruefwert();
    const tA = await legeTeilnahmeAn(db.sql, avA, await legeFanAn(db.sql, vereinA), true);
    const tB = await legeTeilnahmeAn(db.sql, avB, await legeFanAn(db.sql, vereinB), true);
    await db.sql`insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id) values (${aktion}, ${pruefwert}, ${tA})`;
    await expect(
      db.sql`insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id) values (${aktion}, ${pruefwert}, ${tB})`,
    ).rejects.toThrow(/duplicate key/);

    const andereAktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const avAnders = await legeAktionJeVereinAn(db.sql, andereAktion, vereinB);
    const tAnders = await legeTeilnahmeAn(db.sql, avAnders, await legeFanAn(db.sql, vereinB), true);
    await db.sql`insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id) values (${andereAktion}, ${pruefwert}, ${tAnders})`;
  });

  it("lässt einen Prüfwert nur an einer Teilnahme derselben Aktion hängen", async () => {
    const andereAktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const t = await legeTeilnahmeAn(db.sql, avA, await legeFanAn(db.sql, vereinA), true);
    await expect(
      db.sql`insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id)
             values (${andereAktion}, ${testPruefwert()}, ${t})`,
    ).rejects.toThrow(/foreign key/);
  });
});

describe("Prüfungen an Links und Nachweisen (gelten auch für die Funktionen)", () => {
  let verein: string;
  let fan: string;
  let teilnahme: string;
  const inStunden = (h: number) => new Date(Date.now() + h * 3600 * 1000);

  beforeAll(async () => {
    // Ende in 24 Stunden, Nachfrist 48 Stunden, Frist für unbestätigte 7 Tage.
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, ende: inStunden(24) });
    verein = await legeVereinAn(db.sql);
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    fan = await legeFanAn(db.sql, verein);
    teilnahme = await legeTeilnahmeAn(db.sql, av, fan);
  });

  const link = (ablauf: Date, fanId = fan) =>
    db.sql`insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
           values (${testPruefwert()}, 'bestaetigen', ${verein}, ${teilnahme}, ${fanId}, ${ablauf})`;

  it("begrenzt den Ablauf eines Bestätigungslinks auf das Frühere aus Frist und Ende plus Nachfrist", async () => {
    await expect(link(new Date(Date.UTC(9999, 11, 31)))).rejects.toThrow(/Ablauf/);
    await expect(link(inStunden(8 * 24))).rejects.toThrow(/Ablauf/);
    // Ende plus Nachfrist (72 Stunden) liegt hier vor der Frist (7 Tage).
    await expect(link(inStunden(96))).rejects.toThrow(/Ablauf/);
    await expect(link(inStunden(70))).resolves.toBeDefined();
  });

  it("verlangt bei Links und Nachweisen den Fan der Teilnahme", async () => {
    const andererFan = await legeFanAn(db.sql, verein);
    await expect(link(inStunden(1), andererFan)).rejects.toThrow(/Fan gehört nicht zur Teilnahme/);
    await expect(
      db.sql`insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
             values (${verein}, ${andererFan}, ${teilnahme}, ${texte.datenschutz}, 'erteilt')`,
    ).rejects.toThrow(/Fan gehört nicht zur Teilnahme/);
  });

  it("nimmt in Nachweisen nur Einwilligungstexte der Aktion", async () => {
    const fremderText = (await legeTexteAn(db.sql)).werbung;
    await expect(
      db.sql`insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
             values (${verein}, ${fan}, ${teilnahme}, ${fremderText}, 'erteilt')`,
    ).rejects.toThrow(/Einwilligungstext gehört nicht zur Aktion/);
  });
});

describe("Löschen eines Fans", () => {
  it("lässt Bestätigungslinks nur mit Fan und Ablauf zu, damit sie mit dem Fan verfallen", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const verein = await legeVereinAn(db.sql);
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    const fan = await legeFanAn(db.sql, verein);
    const teilnahme = await legeTeilnahmeAn(db.sql, av, fan);
    const morgen = new Date(Date.now() + 24 * 3600 * 1000);
    await expect(
      db.sql`insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, ablauf)
             values (${testPruefwert()}, 'bestaetigen', ${verein}, ${teilnahme}, ${morgen})`,
    ).rejects.toThrow(/null value in column "fan_id"/);
    await expect(
      db.sql`insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id)
             values (${testPruefwert()}, 'bestaetigen', ${verein}, ${teilnahme}, ${fan})`,
    ).rejects.toThrow(/check constraint/);
    await db.sql`insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
                 values (${testPruefwert()}, 'bestaetigen', ${verein}, ${teilnahme}, ${fan}, ${morgen})`;

    await db.sql`delete from fan where id = ${fan}`;
    const links = await db.sql`select 1 from link_token where verein_id = ${verein}`;
    expect(links).toHaveLength(0);
  });

  it("lässt jeden Link nur mit Fan zu und Auskunftslinks nur mit Ablauf", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const verein = await legeVereinAn(db.sql);
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    const fan = await legeFanAn(db.sql, verein);
    const teilnahme = await legeTeilnahmeAn(db.sql, av, fan);
    for (const zweck of ["abmelden", "loeschen", "auskunft"]) {
      await expect(
        db.sql`insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, ablauf)
               values (${testPruefwert()}, ${zweck}, ${verein}, ${teilnahme}, ${new Date(Date.now() + 3600 * 1000)})`,
      ).rejects.toThrow(/null value|check constraint/);
    }
    await expect(
      db.sql`insert into link_token (pruefwert, zweck, verein_id, fan_id)
             values (${testPruefwert()}, 'auskunft', ${verein}, ${fan})`,
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.sql`insert into link_token (pruefwert, zweck, verein_id, fan_id, ablauf)
             values (${testPruefwert()}, 'bestaetigen', ${verein}, ${fan}, ${new Date(Date.now() + 3600 * 1000)})`,
    ).rejects.toThrow(/check constraint/);
  });

  it("behält die Teilnahme als anonyme Zahl und entfernt Links", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const verein = await legeVereinAn(db.sql);
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    const fan = await legeFanAn(db.sql, verein);
    const teilnahme = await legeTeilnahmeAn(db.sql, av, fan, true);
    await db.sql`insert into link_token (pruefwert, zweck, verein_id, fan_id)
                 values (${testPruefwert()}, 'loeschen', ${verein}, ${fan})`;

    await db.sql`delete from fan where id = ${fan}`;

    const [t] = await db.sql`select fan_id, bestaetigt_am is not null as bestaetigt from teilnahme where id = ${teilnahme}`;
    expect(t).toEqual({ fan_id: null, bestaetigt: true });
    const links = await db.sql`select 1 from link_token where verein_id = ${verein}`;
    expect(links).toHaveLength(0);
  });

  it("verhindert das Löschen, solange ein Nachweis noch keinen Prüfwert hat [P6]", async () => {
    const verein = await legeVereinAn(db.sql);
    const fan = await legeFanAn(db.sql, verein);
    const [{ id }] = await db.sql`
      insert into einwilligung_ereignis (verein_id, fan_id, einwilligungstext_id, art)
      values (${verein}, ${fan}, ${texte.werbung}, 'erteilt') returning id`;
    await expect(db.sql`delete from fan where id = ${fan}`).rejects.toThrow(/check constraint/);

    await db.sql`update einwilligung_ereignis set adress_pruefwert = ${testPruefwert()} where id = ${id}`;
    await db.sql`delete from fan where id = ${fan}`;
    const [e] = await db.sql`select fan_id, adress_pruefwert is not null as mit_pruefwert from einwilligung_ereignis where id = ${id}`;
    expect(e).toEqual({ fan_id: null, mit_pruefwert: true });
  });
});
