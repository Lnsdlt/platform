import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import type { VereinsAbhaengigkeiten } from "./zugang";
import { vereinsAktionen, zusagen, zusagetextFuellen, zustand } from "./zusage";

// Zusage des Vereins (Plan 3, Abschnitt 3) über die Anwendung, gegen eine echte Testdatenbank.
// Die Regeln in der Datenbank prüft src/lib/db/zusage.test.ts. Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";
const TAG = 24 * 3600 * 1000;

let db: Testdatenbank;
let texte: Texte;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

function abh(umgebung: Umgebung = "lokal"): VereinsAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung, basisUrl: BASIS };
}

let nummer = 0;

async function angemeldeterVerein() {
  const sponsor = await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`);
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: sponsor,
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: new Date(Date.now() + 35 * TAG),
    betragCent: 250,
    obergrenzeCent: 150_000,
    freischalten: false,
  });
  const verein = await legeVereinAn(db.sql, `SV Zusage ${++nummer}`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, verein, false);
  const person = await legeAnsprechpersonAn(db.sql, verein);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${verein}, now() + interval '7 days')`;
  return { sponsor, aktion, verein, av, token };
}

describe("Zustand", () => {
  const jetzt = new Date("2027-03-10T12:00:00Z");
  const beginn = new Date("2027-03-01T00:00:00Z");
  const ende = new Date("2027-04-01T00:00:00Z");
  const basis = { beginn, ende, jetzt, zusageMoeglich: true };

  it("unterscheidet offen, fehlende Einstellungen, wartend, vor Beginn, laufend und beendet", () => {
    expect(zustand({ ...basis, status: "entwurf", zugesagt: false })).toBe("zusage_offen");
    expect(zustand({ ...basis, status: "entwurf", zugesagt: false, zusageMoeglich: false })).toBe(
      "einstellungen_fehlen",
    );
    expect(zustand({ ...basis, status: "entwurf", zugesagt: true })).toBe("wartet_auf_freischaltung");
    expect(zustand({ ...basis, status: "freigeschaltet", zugesagt: true, jetzt: new Date("2027-02-01") })).toBe(
      "vor_beginn",
    );
    expect(zustand({ ...basis, status: "freigeschaltet", zugesagt: true })).toBe("laeuft");
    expect(zustand({ ...basis, status: "freigeschaltet", zugesagt: false })).toBe("zusage_offen");
    expect(zustand({ ...basis, status: "freigeschaltet", zugesagt: true, jetzt: ende })).toBe("beendet");
    expect(zustand({ ...basis, status: "entwurf", zugesagt: false, jetzt: ende })).toBe("beendet_ohne_zusage");
  });

  it("zeigt einen Rückzug während der Laufzeit, danach wie jede beendete Aktion (Plan 4a, P4)", () => {
    for (const status of ["entwurf", "freigeschaltet"] as const) {
      expect(zustand({ ...basis, status, zugesagt: true, zurueckgezogen: true })).toBe("zurueckgezogen");
      expect(zustand({ ...basis, status, zugesagt: false, zurueckgezogen: true })).toBe("zurueckgezogen");
    }
    expect(zustand({ ...basis, status: "freigeschaltet", zugesagt: true, zurueckgezogen: true, jetzt: ende })).toBe(
      "beendet",
    );
  });

  it("zeigt eine vorgemerkte Übernahme als wartend, nur im Entwurf", () => {
    expect(zustand({ ...basis, status: "entwurf", zugesagt: false, vorgemerkt: true })).toBe(
      "wartet_auf_freischaltung",
    );
    expect(zustand({ ...basis, status: "freigeschaltet", zugesagt: false, vorgemerkt: true })).toBe("zusage_offen");
    expect(zustand({ ...basis, status: "entwurf", zugesagt: false, vorgemerkt: true, jetzt: ende })).toBe(
      "beendet_ohne_zusage",
    );
  });
});

describe("Zusagetext füllen", () => {
  const werte = {
    sponsor: "Beispiel Stadtwerke",
    betragCent: 250,
    obergrenzeCent: 150_000,
    beginn: new Date("2027-03-01T08:00:00Z"),
    ende: new Date("2027-04-01T20:30:00Z"),
    nachfristStunden: 48,
  };

  it("setzt alle Platzhalter mit Euro und deutscher Zeit ein", () => {
    const t = zusagetextFuellen("{sponsor}: {betrag} bis {obergrenze}, {beginn} bis {ende}, {nachfrist} h", werte);
    expect(t).toBe("Beispiel Stadtwerke: 2,50 € bis 1.500,00 €, 01.03.2027, 09:00 Uhr bis 01.04.2027, 22:30 Uhr, 48 h");
  });

  it("ersetzt keinen Platzhalter, der erst durch einen Wert entsteht", () => {
    expect(zusagetextFuellen("{sponsor} / {ende}", { ...werte, sponsor: "{betrag}" })).toBe(
      "{betrag} / 01.04.2027, 22:30 Uhr",
    );
  });
});

describe("Aktionen des Vereins", () => {
  it("zeigt die offene Zusage mit gefülltem Text und Prüfwert, danach den Zustand", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    expect(a.zustand).toBe("zusage_offen");
    expect(a.bitteNeuZusagen).toBe(false);
    expect(a.zusage?.text).toContain("2,50 €");
    expect(a.zusage?.text).toContain("1.500,00 €");
    expect(a.zusage?.text).not.toMatch(/\{(sponsor|betrag|obergrenze|beginn|ende|nachfrist)\}/);
    expect(
      await zusagen(abh(), {
        sitzungToken: v.token,
        aktionJeVereinId: a.aktionJeVereinId,
        pruefwert: a.zusage!.pruefwert,
        origin: BASIS,
      }),
    ).toBe("zugesagt");
    const [nachher] = (await vereinsAktionen(abh(), v.token))!;
    expect(nachher.zustand).toBe("wartet_auf_freischaltung");
    expect(nachher.zusage).toBeNull();
    expect(nachher.zugesagtAm).toBeInstanceOf(Date);
  });

  it("zeigt nach einer Änderung „bitte neu zusagen“", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    await zusagen(abh(), {
      sitzungToken: v.token,
      aktionJeVereinId: a.aktionJeVereinId,
      pruefwert: a.zusage!.pruefwert,
      origin: BASIS,
    });
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = 300 where aktion_id = ${v.aktion}`;
    const [nachher] = (await vereinsAktionen(abh(), v.token))!;
    expect(nachher.zustand).toBe("zusage_offen");
    expect(nachher.bitteNeuZusagen).toBe(true);
    expect(nachher.zusage?.text).toContain("3,00 €");
  });

  it("zeigt den Stand in Zahlen erst nach Zusage und Freischaltung", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    expect(a.stand).toBeNull();
    await zusagen(abh(), {
      sitzungToken: v.token,
      aktionJeVereinId: a.aktionJeVereinId,
      pruefwert: a.zusage!.pruefwert,
      origin: BASIS,
    });
    expect((await vereinsAktionen(abh(), v.token))![0].stand).toBeNull();
    await db.sql`select intern.aktion_freischalten(${v.aktion})`;
    // Bestätigt vor Beginn zählt nicht (Regel 10), die Aktion beginnt erst in sieben Tagen.
    await legeTeilnahmeAn(db.sql, v.av, await legeFanAn(db.sql, v.verein), true);
    const [nachher] = (await vereinsAktionen(abh(), v.token))!;
    expect(nachher.zustand).toBe("vor_beginn");
    expect(nachher.stand).toEqual({
      teilnahmen: 0,
      erreichtCent: 0,
      betragJeTeilnahmeCent: 250,
      obergrenzeCent: 150_000,
      obergrenzeErreicht: false,
    });
  });

  it("zeigt eine vorgemerkte Übernahme ohne Zusageformular", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    await zusagen(abh(), {
      sitzungToken: v.token,
      aktionJeVereinId: a.aktionJeVereinId,
      pruefwert: a.zusage!.pruefwert,
      origin: BASIS,
    });
    await db.sql`select intern.aktion_freischalten(${v.aktion})`;
    const zweite = await legeAktionAn(db.sql, { sponsorId: v.sponsor, texte, freischalten: false });
    const av2 = await legeAktionJeVereinAn(db.sql, zweite, v.verein, false);
    const b = (await vereinsAktionen(abh(), v.token))!.find((x) => x.aktionJeVereinId === av2)!;
    expect(b.vorgemerkt).toBe(true);
    expect(b.zustand).toBe("wartet_auf_freischaltung");
    expect(b.zusage).toBeNull();
    expect(b.stand).toBeNull();
  });

  it("liefert ohne gültige Sitzung und in Produktion nichts", async () => {
    const v = await angemeldeterVerein();
    expect(await vereinsAktionen(abh(), undefined)).toBeNull();
    expect(await vereinsAktionen(abh(), "kurz")).toBeNull();
    expect(await vereinsAktionen(abh("produktion"), v.token)).toBeNull();
    expect(await vereinsAktionen(abh(), neuesToken())).toEqual([]);
  });
});

describe("Zusagen über die Anwendung", () => {
  it("ist in Produktion gesperrt und schreibt nichts", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    const e = {
      sitzungToken: v.token,
      aktionJeVereinId: a.aktionJeVereinId,
      pruefwert: a.zusage!.pruefwert,
      origin: BASIS,
    };
    expect(await zusagen(abh("produktion"), e)).toBe("gesperrt");
    const [{ n }] = await db.sql`select count(*)::int as n from zusage where aktion_je_verein_id = ${v.av}`;
    expect(n).toBe(0);
  });

  it("lehnt fremde oder fehlende Herkunft ab", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    for (const origin of [null, "https://boese.invalid", "http://localhost:3001"]) {
      expect(
        await zusagen(abh(), {
          sitzungToken: v.token,
          aktionJeVereinId: a.aktionJeVereinId,
          pruefwert: a.zusage!.pruefwert,
          origin,
        }),
      ).toBe("abgelehnt");
    }
    const [{ n }] = await db.sql`select count(*)::int as n from zusage where aktion_je_verein_id = ${v.av}`;
    expect(n).toBe(0);
  });

  it("weist Eingaben in falscher Form ab, ohne die Datenbank zu fragen", async () => {
    const v = await angemeldeterVerein();
    const [a] = (await vereinsAktionen(abh(), v.token))!;
    const gut = {
      sitzungToken: v.token,
      aktionJeVereinId: a.aktionJeVereinId,
      pruefwert: a.zusage!.pruefwert,
      origin: BASIS,
    };
    expect(await zusagen(abh(), { ...gut, sitzungToken: undefined })).toBe("ungueltig");
    expect(await zusagen(abh(), { ...gut, aktionJeVereinId: "keine-uuid" })).toBe("ungueltig");
    expect(await zusagen(abh(), { ...gut, aktionJeVereinId: null })).toBe("ungueltig");
    expect(await zusagen(abh(), { ...gut, pruefwert: "abc" })).toBe("geaendert");
    expect(await zusagen(abh(), { ...gut, pruefwert: null })).toBe("geaendert");
    expect(await zusagen(abh(), gut)).toBe("zugesagt");
  });

  it("sagt nur für den eigenen Verein zu", async () => {
    const a = await angemeldeterVerein();
    const b = await angemeldeterVerein();
    const [fremd] = (await vereinsAktionen(abh(), a.token))!;
    expect(
      await zusagen(abh(), {
        sitzungToken: b.token,
        aktionJeVereinId: fremd.aktionJeVereinId,
        pruefwert: fremd.zusage!.pruefwert,
        origin: BASIS,
      }),
    ).toBe("ungueltig");
  });
});
