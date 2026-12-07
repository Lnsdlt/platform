import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { aktionLesen, type AktionSeite } from "./aktionen";
import { aktionUeberblick, pruefWarnung, sortierungLesen, vereinsZeilen, type StartAktion } from "./ueberblick";
import { betreiberSitzungPruefwert, betriebsStartseite, type BetriebsAbhaengigkeiten } from "./zugang";

// Überblick während der Laufzeit (Plan 4b, Abschnitt 3, Zeile A) gegen eine echte
// Testdatenbank und als reine Rechnung. Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const TAG = 24 * 3600 * 1000;
const STUNDE = 3600 * 1000;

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

let nummer = 0;

async function betreiber() {
  const mail = `betrieb-ueberblick-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  const d = {
    sql: db.appSql,
    schluessel: S,
    betreiberSchluessel: BS,
    adressen: [mail],
    umgebung: "lokal",
    basisUrl: "http://localhost:3000",
    sitzungSchluessel: "test-sitzung-schluessel-nur-fuer-tests-0000004",
  } as unknown as BetriebsAbhaengigkeiten;
  return { token, d };
}

/** Bestätigte Teilnahme mit festem Zeitpunkt der Bestätigung. */
async function teilnahme(av: string, verein: string, bestaetigt: Date | null) {
  const id = await legeTeilnahmeAn(db.sql, av, await legeFanAn(db.sql, verein), false);
  if (bestaetigt) await db.sql`update teilnahme set bestaetigt_am = ${bestaetigt} where id = ${id}`;
  return id;
}

describe("intern.zaehlende_teilnahme_ids", () => {
  it("liefert genau die zählenden Teilnahmen, und die Zahl ist count(*) dieser Menge", async () => {
    const sponsor = await legeSponsorAn(db.sql);
    const jetzt = Date.now();
    const aktion = await legeAktionAn(db.sql, {
      sponsorId: sponsor,
      texte,
      beginn: new Date(jetzt - 10 * TAG),
      ende: new Date(jetzt - 1 * TAG),
      nachfristStunden: 48,
    });
    const a = await legeVereinAn(db.sql, `TSV Zählung A ${++nummer}`);
    const b = await legeVereinAn(db.sql, `TSV Zählung B ${nummer}`);
    const avA = await legeAktionJeVereinAn(db.sql, aktion, a);
    const avB = await legeAktionJeVereinAn(db.sql, aktion, b);
    const drin = [
      await teilnahme(avA, a, new Date(jetzt - 5 * TAG)),
      await teilnahme(avA, a, new Date(jetzt - 2 * 3600 * 1000)), // in der Nachfrist
    ];
    await teilnahme(avA, a, null); // unbestätigt
    await teilnahme(avA, a, new Date(jetzt - 11 * TAG)); // vor dem Beginn
    await teilnahme(avB, b, new Date(jetzt - 3 * TAG)); // anderer Verein
    const ids = (await db.sql`select intern.zaehlende_teilnahme_ids(${avA}) as id`).map((z) => z.id as string);
    expect(ids.sort()).toEqual([...drin].sort());
    const [{ n }] = await db.sql`select intern.zaehlende_teilnahmen(${avA}) as n`;
    expect(n).toBe(2);
    const [{ m }] = await db.sql`select intern.zaehlende_teilnahmen(${avB}) as m`;
    expect(m).toBe(1);
  });

  it("trennt Aktionen und Vereine: derselbe Verein in zwei Aktionen, anderer Verein derselben Aktion", async () => {
    const sponsor = await legeSponsorAn(db.sql);
    const verein = await legeVereinAn(db.sql, `TSV Zwei Aktionen ${++nummer}`);
    const andere = await legeVereinAn(db.sql, `TSV Fremd ${nummer}`);
    const eins = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const zwei = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const av1 = await legeAktionJeVereinAn(db.sql, eins, verein);
    const av2 = await legeAktionJeVereinAn(db.sql, zwei, verein);
    const avFremd = await legeAktionJeVereinAn(db.sql, eins, andere);
    const t1 = await teilnahme(av1, verein, new Date());
    await teilnahme(av2, verein, new Date());
    await teilnahme(av2, verein, new Date());
    // Eine Teilnahme mit fremder verein_id verhindert schon der Fremdschlüssel auf
    // (aktion_je_verein_id, aktion_id, verein_id); die Teilnahme des anderen Vereins zählt nicht.
    await teilnahme(avFremd, andere, new Date());
    const ids = (await db.sql`select intern.zaehlende_teilnahme_ids(${av1}) as id`).map((z) => z.id as string);
    expect(ids).toEqual([t1]);
    const [{ n }] = await db.sql`select intern.zaehlende_teilnahmen(${av2}) as n`;
    expect(n).toBe(2);
  });

  it("ist für keine Rolle der Anwendung aufrufbar", async () => {
    for (const rolle of [
      "anon", "authenticated", "service_role", "hometurf_server",
      "fan_vorgang", "verein_zugang", "betreiber_zugang", "sponsor_zugang", "fristen_zugang",
    ]) {
      const [{ darf }] = await db.sql`
        select has_function_privilege(${rolle}, 'intern.zaehlende_teilnahme_ids(uuid)', 'execute') as darf`;
      expect(darf, rolle).toBe(false);
    }
  });
});

describe("Aktion im Betreiberbereich", () => {
  it("zeigt je Verein letzte Teilnahme und Teilnahmen der letzten 7 Tage, nur aus zählenden Teilnahmen", async () => {
    const b = await betreiber();
    const sponsor = await legeSponsorAn(db.sql);
    const jetzt = Date.now();
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, beginn: new Date(jetzt - 20 * TAG) });
    const a = await legeVereinAn(db.sql, `TSV Spalten A ${++nummer}`);
    const leer = await legeVereinAn(db.sql, `TSV Spalten B ${nummer}`);
    const avA = await legeAktionJeVereinAn(db.sql, aktion, a);
    await legeAktionJeVereinAn(db.sql, aktion, leer);
    await teilnahme(avA, a, new Date(jetzt - 10 * TAG));
    await teilnahme(avA, a, new Date(jetzt - 3 * TAG));
    const letzte = new Date(jetzt - 1 * TAG);
    await teilnahme(avA, a, letzte);
    await teilnahme(avA, a, null);
    const seite = (await aktionLesen(b.d, b.token, aktion))!;
    const va = seite.vereine.find((v) => v.verein_id === a)!;
    const vl = seite.vereine.find((v) => v.verein_id === leer)!;
    expect(va.teilnahmen).toBe(3);
    expect(va.teilnahmen_7_tage).toBe(2);
    expect(new Date(va.letzte_teilnahme!).getTime()).toBe(letzte.getTime());
    expect(vl.teilnahmen).toBe(0);
    expect(vl.teilnahmen_7_tage).toBe(0);
    expect(vl.letzte_teilnahme).toBeNull();
  });
});

describe("Startseite", () => {
  it("zeigt freigeschaltete Aktionen mit Teilnahmen je Verein, ohne Personendaten", async () => {
    const b = await betreiber();
    const sponsor = await legeSponsorAn(db.sql);
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, betragCent: 300, obergrenzeCent: 600 });
    const entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
    const a = await legeVereinAn(db.sql, `TSV Start A ${++nummer}`);
    const av = await legeAktionJeVereinAn(db.sql, aktion, a);
    await teilnahme(av, a, new Date());
    const [{ email }] = await db.sql`select email from fan where verein_id = ${a} limit 1`;
    const seite = (await betriebsStartseite(b.d, b.token))!;
    const eintrag = seite.aktionen.find((x) => x.id === aktion)!;
    expect(eintrag).toBeDefined();
    expect(seite.aktionen.some((x) => x.id === entwurf)).toBe(false);
    // Freischalten für Tests legt eine eigene Fassung ohne Teilnahmen an.
    expect([...eintrag.teilnahmen].sort()).toEqual([0, 1]);
    expect(eintrag.betrag_cent).toBe(300);
    expect(eintrag.obergrenze_cent).toBe(600);
    expect(JSON.stringify(seite.aktionen)).not.toContain(email as string);
    expect(Object.keys(eintrag).sort()).toEqual(
      [
        "beginn", "ende", "id", "kampagnentyp", "nachfrist_stunden", "obergrenze_cent", "betrag_cent",
        "pruef_frist_tage", "teilnahmen", "titel",
      ].sort(),
    );
  });

  it("zeigt Aktionen mit Abrechnung nicht mehr", async () => {
    const b = await betreiber();
    const sponsor = await legeSponsorAn(db.sql);
    const aktion = await legeAktionAn(db.sql, {
      sponsorId: sponsor, texte, beginn: new Date(Date.now() - 10 * TAG), ende: new Date(Date.now() - 3 * TAG), nachfristStunden: 24,
    });
    expect((await betriebsStartseite(b.d, b.token))!.aktionen.some((x) => x.id === aktion)).toBe(true);
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    expect((await betriebsStartseite(b.d, b.token))!.aktionen.some((x) => x.id === aktion)).toBe(false);
  });
});

describe("Warnung zur Prüffrist", () => {
  it("genau ab 7 Tagen vor dem Ende der Prüffrist, danach fällig bis zum nächsten Lauf, dann gescheitert", () => {
    const a = { ende: "2027-04-30T16:00:00Z", pruef_frist_tage: 14 };
    const pruefEnde = Date.parse("2027-05-14T16:00:00Z");
    const laufVorher = new Date(pruefEnde - 1);
    expect(pruefWarnung(a, new Date(pruefEnde - 7 * TAG - 1), laufVorher)).toBeNull();
    expect(pruefWarnung(a, new Date(pruefEnde - 7 * TAG), laufVorher)).toBe("bald");
    expect(pruefWarnung(a, new Date(pruefEnde - 1), laufVorher)).toBe("bald");
    // Nach dem Ende, aber noch kein Lauf danach: kein Fehler, nur fällig.
    expect(pruefWarnung(a, new Date(pruefEnde), laufVorher)).toBe("faellig");
    expect(pruefWarnung(a, new Date(pruefEnde + TAG), null)).toBe("faellig");
    // Ein Lauf, eingetragen kurz nach dem Ende, kann vor dem Ende begonnen haben: noch fällig.
    expect(pruefWarnung(a, new Date(pruefEnde + TAG), new Date(pruefEnde + STUNDE - 1))).toBe("faellig");
    // Ab einer Stunde danach hätte er einfrieren müssen.
    expect(pruefWarnung(a, new Date(pruefEnde + TAG), new Date(pruefEnde + STUNDE))).toBe("vorbei");
  });

  it("rechnet wie intern.pruef_ende in Tagen zu 24 Stunden, auch über die Zeitumstellung", async () => {
    // Ende vor der Umstellung auf Winterzeit, Prüffrist darüber hinweg.
    const sponsor = await legeSponsorAn(db.sql);
    const ende = new Date("2027-10-20T16:00:00Z");
    const aktion = await legeAktionAn(db.sql, {
      sponsorId: sponsor, texte, beginn: new Date("2027-10-01T08:00:00Z"), ende, pruefFristTage: 14, freischalten: false,
    });
    const [{ pe }] = await db.sql`select intern.pruef_ende(${aktion}) as pe`;
    // Gleiches Ergebnis in jeder Zeitzone der Sitzung.
    for (const zone of ["Europe/Berlin", "America/New_York"]) {
      const [{ z }] = await db.sql.begin(async (tx) => {
        await tx`select set_config('timezone', ${zone}, true)`;
        return tx`select intern.pruef_ende(${aktion}) as z`;
      });
      expect(z.getTime()).toBe(pe.getTime());
    }
    expect(pe.getTime()).toBe(ende.getTime() + 14 * TAG);
    expect(pruefWarnung({ ende: ende.toISOString(), pruef_frist_tage: 14 }, pe, null)).toBe("faellig");
    expect(pruefWarnung({ ende: ende.toISOString(), pruef_frist_tage: 14 }, new Date(pe.getTime() - 1), null)).toBe("bald");
  });
});

describe("Rechnung des Überblicks", () => {
  const basis: StartAktion = {
    id: "a",
    titel: "Saisonstart",
    kampagnentyp: "geld_je_teilnahme",
    beginn: "2027-03-01T09:00:00Z",
    ende: "2027-04-30T16:00:00Z",
    nachfrist_stunden: 48,
    pruef_frist_tage: 14,
    betrag_cent: 300,
    obergrenze_cent: 600,
    teilnahmen: [1, 5, 0],
  };

  it("summiert Teilnahmen und Betrag mit Obergrenze je Verein", () => {
    const u = aktionUeberblick(basis, new Date("2027-04-01T00:00:00Z"));
    expect(u.teilnahmen).toBe(6);
    expect(u.betragCent).toBe(300 + 600 + 0);
  });

  it("nennt als nächste Frist Ende, dann Nachfrist, dann Prüffrist, dann keine", () => {
    expect(aktionUeberblick(basis, new Date("2027-04-01T00:00:00Z")).naechsteFrist).toEqual({
      art: "ende",
      zeitpunkt: new Date("2027-04-30T16:00:00Z"),
    });
    expect(aktionUeberblick(basis, new Date("2027-05-01T00:00:00Z")).naechsteFrist).toEqual({
      art: "nachfrist",
      zeitpunkt: new Date("2027-05-02T16:00:00Z"),
    });
    expect(aktionUeberblick(basis, new Date("2027-05-03T00:00:00Z")).naechsteFrist).toEqual({
      art: "pruefung",
      zeitpunkt: new Date("2027-05-14T16:00:00Z"),
    });
    expect(aktionUeberblick(basis, new Date("2027-05-15T00:00:00Z")).naechsteFrist).toBeNull();
  });

  const seite = {
    kampagnentyp: "geld_je_teilnahme",
    betrag_cent: 300,
    obergrenze_cent: 600,
    vereine: [
      { verein_id: "b", name: "Beta", teilnahmen: 2, teilnahmen_7_tage: 0, letzte_teilnahme: "2027-04-01T12:00:00Z" },
      { verein_id: "a", name: "Alpha", teilnahmen: 1, teilnahmen_7_tage: 1, letzte_teilnahme: "2027-04-09T12:00:00Z" },
      { verein_id: "c", name: "Gamma", teilnahmen: 0, teilnahmen_7_tage: 0, letzte_teilnahme: null },
    ],
  } as unknown as AktionSeite;

  it("rechnet Tage seit der letzten Teilnahme und ob die Obergrenze erreicht ist", () => {
    const z = vereinsZeilen(seite, "name", new Date("2027-04-10T00:00:00Z"));
    expect(z.map((x) => x.v.verein_id)).toEqual(["a", "b", "c"]);
    expect(z.map((x) => x.tageSeitLetzter)).toEqual([0, 8, null]);
    expect(z.map((x) => x.obergrenzeErreicht)).toEqual([false, true, false]);
  });

  it("sortiert nach Teilnahmen, letzter Teilnahme und letzten 7 Tagen, absteigend, Gleichstand nach Name", () => {
    const jetzt = new Date("2027-04-10T00:00:00Z");
    expect(vereinsZeilen(seite, "teilnahmen", jetzt).map((x) => x.v.verein_id)).toEqual(["b", "a", "c"]);
    expect(vereinsZeilen(seite, "letzte", jetzt).map((x) => x.v.verein_id)).toEqual(["a", "b", "c"]);
    expect(vereinsZeilen(seite, "sieben_tage", jetzt).map((x) => x.v.verein_id)).toEqual(["a", "b", "c"]);
  });

  it("liest die Sortierung aus der Adresse und fällt sonst auf den Namen zurück", () => {
    expect(sortierungLesen("teilnahmen")).toBe("teilnahmen");
    expect(sortierungLesen("letzte")).toBe("letzte");
    expect(sortierungLesen("sieben_tage")).toBe("sieben_tage");
    expect(sortierungLesen(["teilnahmen", "x"])).toBe("name");
    expect(sortierungLesen("drop table")).toBe("name");
    expect(sortierungLesen(undefined)).toBe("name");
  });
});
