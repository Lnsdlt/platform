import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betreiberSitzungPruefwert } from "@/lib/betrieb/zugang";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFreigabeAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imBetreiberzugang } from "./vereinsvorgang";

// Daten der Startseite „Offen“ (Entwurf BV5, PR 6): Entwürfe mit Freigabe-Zustand und die
// Kennung des Vereins an offenen Benachrichtigungen. Nur mit gültiger Sitzung. Erfundene Daten.

const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);

let db: Testdatenbank;
let texte: Texte;
let sponsor: string;
let pw: string;
let adressen: string[];

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
  sponsor = await legeSponsorAn(db.sql);
  const mail = "betrieb-offen@beispiel.invalid";
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now()) returning id`;
  const token = neuesToken();
  pw = betreiberSitzungPruefwert(BS, token);
  adressen = [mail];
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${pw}, ${id}, 'sitzung', now() + interval '1 hour')`;
});
afterAll(async () => {
  await db.entfernen();
});

async function entwuerfe(sitzung = pw) {
  return imBetreiberzugang(db.appSql, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_entwuerfe(${sitzung}, ${adressen}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`;
    return x as { id: string; freigabe: string }[] | null;
  });
}

async function zustand(aktion: string) {
  return (await entwuerfe())!.find((e) => e.id === aktion)?.freigabe;
}

describe("intern.betreiber_entwuerfe", () => {
  it("gibt ohne gültige Sitzung null", async () => {
    expect(await entwuerfe(testPruefwert())).toBeNull();
  });

  it("listet nur Entwürfe, nicht freigeschaltete Aktionen", async () => {
    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    const frei = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const ids = (await entwuerfe())!.map((e) => e.id);
    expect(ids).toContain(entwurf);
    expect(ids).not.toContain(frei);
  });

  it("unterscheidet keine, angefragt, freigegeben und veraltet", async () => {
    const a = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    expect(await zustand(a)).toBe("keine");

    await db.sql`
      insert into sponsor_freigabe_anfrage (aktion_id, pruefwert, gueltig_bis, hinweis_version)
      values (${a}, ${testPruefwert()}, now() + interval '1 day', 1)`;
    expect(await zustand(a)).toBe("angefragt");

    await legeFreigabeAn(db.sql, a);
    expect(await zustand(a)).toBe("freigegeben");

    // Eine Änderung am Stand macht die Freigabe veraltet; die offene Anfrage geht dann vor.
    await db.sql`update aktion set titel = ${"Geänderter Titel"} where id = ${a}`;
    expect(await zustand(a)).toBe("angefragt");
    await db.sql`update sponsor_freigabe_anfrage set widerrufen_am = now() where aktion_id = ${a} and verbraucht_am is null`;
    expect(await zustand(a)).toBe("veraltet");
  });

  it("kommt ohne Betrag und Obergrenze ohne Fehler aus", async () => {
    const a = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${a}`;
    expect(await zustand(a)).toBe("keine");
  });
});

describe("intern.betreiber_benachrichtigungen", () => {
  it("trägt die Kennung des Vereins", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const verein = await legeVereinAn(db.sql, "TSV Offenbeispiel");
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    await db.sql`insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, 'start')`;
    const liste = await imBetreiberzugang(db.appSql, async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_benachrichtigungen(${pw}, ${adressen}) as x`;
      return x as { verein_id: string; verein: string }[];
    });
    expect(liste.find((b) => b.verein === "TSV Offenbeispiel")?.verein_id).toBe(verein);
  });
});

describe("intern.betreiber_aktionen (Nächster Schritt, PR 9)", () => {
  async function liste() {
    return imBetreiberzugang(db.appSql, async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_aktionen(${pw}, ${adressen}) as x`;
      return x as {
        aktionen: { id: string; abgerechnet: boolean; offene_auszahlungen: number; einfrieren_ab: string }[];
        sponsoren: { id: string; gesperrt: boolean }[];
      };
    });
  }

  it("liefert Einfrieren-ab, Abrechnung und offene Auszahlungen", async () => {
    const a = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    const z = (await liste()).aktionen.find((x) => x.id === a)!;
    expect(z).toMatchObject({ abgerechnet: false, offene_auszahlungen: 0 });
    expect(typeof z.einfrieren_ab).toBe("string");
  });

  it("sperrt nur Sponsoren mit freigeschalteter Aktion", async () => {
    const frei = await legeSponsorAn(db.sql, "Beispiel Brauerei Frei");
    const gesperrt = await legeSponsorAn(db.sql, "Beispiel Brauerei Gesperrt");
    await legeAktionAn(db.sql, { sponsorId: frei, texte, freischalten: false });
    await legeAktionAn(db.sql, { sponsorId: gesperrt, texte });
    const s = (await liste()).sponsoren;
    expect(s.find((x) => x.id === frei)?.gesperrt).toBe(false);
    expect(s.find((x) => x.id === gesperrt)?.gesperrt).toBe(true);
  });
});
