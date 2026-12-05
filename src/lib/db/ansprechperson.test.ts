import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fristenAbarbeiten } from "@/lib/fan/fristen";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn, testPruefwert } from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinsvorgang, imVereinszugang } from "./vereinsvorgang";

// Bauschritt 3, A3: Ersetzen, Löschen auf Wunsch, Auskunft und Fristen der Ansprechperson
// (docs/plan-bauschritt-3.md, Abschnitte 1 und 8). Nur erfundene Daten (Regel 2).

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;
async function vereinMitPerson(email = `vorstand-${++nummer}@beispiel.invalid`) {
  const verein = await legeVereinAn(db.sql, `SV Ersetzen ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, verein, email);
  return { verein, person, email };
}

async function anfordern(mail: string): Promise<string> {
  const pruefwert = testPruefwert();
  await imVereinszugang(db.appSql, (tx) => tx`select * from intern.verein_login_anfordern(${mail}, ${pruefwert})`);
  return pruefwert;
}

async function einloesen(link: string, sitzung = testPruefwert()): Promise<Date | null> {
  const [{ ablauf }] = await imVereinszugang(
    db.appSql,
    (tx) => tx`select intern.verein_link_einloesen(${link}, ${sitzung}) as ablauf`,
  );
  return ablauf as Date | null;
}

async function angemeldet() {
  const v = await vereinMitPerson();
  const sitzung = testPruefwert();
  expect(await einloesen(await anfordern(v.email), sitzung)).not.toBeNull();
  return { ...v, sitzung };
}

async function beenden(person: string, entfernen = false): Promise<boolean> {
  const [{ ok }] = await db.sql`select intern.ansprechperson_beenden(${person}, ${entfernen}) as ok`;
  return ok as boolean;
}

async function ersetzen(person: string, email: string, entfernen = false): Promise<string> {
  const [{ neu }] = await db.sql`
    select intern.ansprechperson_ersetzen(${person}, 'Max', 'Beispiel', ${email}, ${entfernen}) as neu`;
  return neu as string;
}

async function auskunftUeberSitzung(sitzung: string) {
  const [{ a }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.verein_auskunft(${sitzung}) as a`);
  return a as Record<string, unknown> | null;
}

async function offeneSitzungen(person: string): Promise<number> {
  const [{ anzahl }] = await db.sql`
    select count(*)::int as anzahl from verein_sitzung where ansprechperson_id = ${person} and beendet_am is null`;
  return anzahl as number;
}

async function offeneLinks(person: string): Promise<number> {
  const [{ anzahl }] = await db.sql`
    select count(*)::int as anzahl from verein_link where ansprechperson_id = ${person} and verbraucht_am is null`;
  return anzahl as number;
}

describe("Ersetzen", () => {
  it("beendet alle Sitzungen, löscht offene Links und setzt eine neue aktive Person ein", async () => {
    const a = await angemeldet();
    await anfordern(a.email);
    expect(await offeneLinks(a.person)).toBe(1);
    const neu = await ersetzen(a.person, `neu-${++nummer}@beispiel.invalid`);

    expect(await offeneSitzungen(a.person)).toBe(0);
    expect(await offeneLinks(a.person)).toBe(0);
    expect(await auskunftUeberSitzung(a.sitzung)).toBeNull();
    const [alt] = await db.sql`select ersetzt_am, vorname, email from ansprechperson where id = ${a.person}`;
    expect(alt.ersetzt_am).not.toBeNull();
    // Ohne Löschen auf Wunsch bleiben Name und Mail bis zur Frist.
    expect(alt.email).toBe(a.email);
    const [n] = await db.sql`select verein_id, ersetzt_am from ansprechperson where id = ${neu}`;
    expect(n).toEqual({ verein_id: a.verein, ersetzt_am: null });
    // Die alte Adresse bekommt keinen Link mehr, sie ist frei für eine andere Person.
    await anfordern(a.email);
    expect(await offeneLinks(a.person)).toBe(0);
  });

  it("lehnt das Ersetzen einer nicht aktiven Person ab und ändert dann nichts", async () => {
    const a = await vereinMitPerson();
    await beenden(a.person);
    await expect(ersetzen(a.person, `neu-${++nummer}@beispiel.invalid`)).rejects.toMatchObject({ code: "P0002" });
    const [{ anzahl }] = await db.sql`select count(*)::int as anzahl from ansprechperson where verein_id = ${a.verein}`;
    expect(anzahl).toBe(1);
  });

  it("meldet für eine unbekannte Kennung nichts gefunden", async () => {
    expect(await beenden("00000000-0000-4000-8000-000000000000")).toBe(false);
  });

  it("hinterlässt nach gleichzeitigem Einlösen und Ersetzen nie eine offene Sitzung", async () => {
    for (let i = 0; i < 8; i++) {
      const v = await vereinMitPerson();
      const link = await anfordern(v.email);
      await Promise.all([einloesen(link), beenden(v.person)]);
      expect(await offeneSitzungen(v.person)).toBe(0);
      expect(await offeneLinks(v.person)).toBe(0);
    }
  });

  it("hinterlässt nach gleichzeitigem Login-Anfordern und Ersetzen nie einen offenen Link", async () => {
    for (let i = 0; i < 8; i++) {
      const v = await vereinMitPerson();
      await Promise.all([anfordern(v.email), ersetzen(v.person, `neu-${++nummer}@beispiel.invalid`)]);
      expect(await offeneLinks(v.person)).toBe(0);
    }
  });
});

describe("Löschen auf Wunsch", () => {
  it("entfernt Name, Mail, Links und Sitzungen sofort und lässt die Zeile als Bezug stehen", async () => {
    const a = await angemeldet();
    await anfordern(a.email);
    expect(await beenden(a.person, true)).toBe(true);
    const [p] = await db.sql`select * from ansprechperson where id = ${a.person}`;
    expect(p).toMatchObject({ vorname: null, nachname: null, email: null, verein_id: a.verein });
    expect(p.ersetzt_am).not.toBeNull();
    expect(p.daten_entfernt_am).not.toBeNull();
    expect(await db.sql`select 1 from verein_link where ansprechperson_id = ${a.person}`).toHaveLength(0);
    expect(await db.sql`select 1 from verein_sitzung where ansprechperson_id = ${a.person}`).toHaveLength(0);
  });

  it("geht auch für eine schon ersetzte Person, vor Ablauf der Frist", async () => {
    const a = await angemeldet();
    await ersetzen(a.person, `neu-${++nummer}@beispiel.invalid`);
    expect(await db.sql`select 1 from verein_sitzung where ansprechperson_id = ${a.person}`).toHaveLength(1);
    expect(await beenden(a.person, true)).toBe(true);
    const [p] = await db.sql`select email, daten_entfernt_am from ansprechperson where id = ${a.person}`;
    expect(p.email).toBeNull();
    expect(p.daten_entfernt_am).not.toBeNull();
    expect(await db.sql`select 1 from verein_sitzung where ansprechperson_id = ${a.person}`).toHaveLength(0);
  });

  it("entfernt beim Ersetzen mit Löschen die Daten der bisherigen Person sofort", async () => {
    const a = await angemeldet();
    await ersetzen(a.person, `neu-${++nummer}@beispiel.invalid`, true);
    const [p] = await db.sql`select email, daten_entfernt_am from ansprechperson where id = ${a.person}`;
    expect(p.email).toBeNull();
    expect(p.daten_entfernt_am).not.toBeNull();
  });

  it("lässt einen Verein nach dem Löschen ohne Ansprechperson, bis eine neue kommt", async () => {
    const a = await vereinMitPerson();
    await beenden(a.person, true);
    const aktive = await db.sql`select 1 from ansprechperson where verein_id = ${a.verein} and ersetzt_am is null`;
    expect(aktive).toHaveLength(0);
    await legeAnsprechpersonAn(db.sql, a.verein, a.email);
  });
});

describe("Fristen für den Vereinszugang", () => {
  async function ersetztVor(tage: number) {
    const verein = await legeVereinAn(db.sql, `SV Frist ${++nummer}`);
    const email = `frist-${++nummer}@beispiel.invalid`;
    const [{ id }] = await db.sql`
      insert into ansprechperson (verein_id, vorname, nachname, email, erstellt_am)
      values (${verein}, 'Erika', 'Beispiel', ${email}, now() - interval '200 days') returning id`;
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, erstellt_am, laeuft_ab, beendet_am)
      values (${testPruefwert()}, ${id}, ${verein}, now() - interval '150 days', now() + interval '1 day',
              now() - interval '149 days')`;
    await db.sql`update ansprechperson set ersetzt_am = now() - make_interval(days => ${tage}) where id = ${id}`;
    return id as string;
  }

  it("entfernt Name und Mail ersetzter Personen erst nach der Frist (90 Tage)", async () => {
    const vorher = await ersetztVor(89);
    const nachher = await ersetztVor(91);
    const bericht = await fristenAbarbeiten({ sql: db.appSql });
    expect(bericht.verein).toBeGreaterThanOrEqual(1);
    const [v] = await db.sql`select email, daten_entfernt_am from ansprechperson where id = ${vorher}`;
    expect(v.email).not.toBeNull();
    expect(v.daten_entfernt_am).toBeNull();
    const [n] = await db.sql`select vorname, nachname, email, daten_entfernt_am from ansprechperson where id = ${nachher}`;
    expect(n).toMatchObject({ vorname: null, nachname: null, email: null });
    expect(n.daten_entfernt_am).not.toBeNull();
    expect(await db.sql`select 1 from verein_sitzung where ansprechperson_id = ${nachher}`).toHaveLength(0);
    expect(await db.sql`select 1 from verein_sitzung where ansprechperson_id = ${vorher}`).toHaveLength(1);
  });

  it("lässt aktive Personen unberührt, auch wenn sie lange da sind", async () => {
    const verein = await legeVereinAn(db.sql, `SV Lange ${++nummer}`);
    const email = `lange-${++nummer}@beispiel.invalid`;
    const [{ id }] = await db.sql`
      insert into ansprechperson (verein_id, vorname, nachname, email, erstellt_am)
      values (${verein}, 'Erika', 'Beispiel', ${email}, now() - interval '400 days') returning id`;
    await fristenAbarbeiten({ sql: db.appSql });
    const [p] = await db.sql`select email from ansprechperson where id = ${id}`;
    expect(p.email).toBe(email);
  });

  it("löscht abgelaufene Links und Sitzungen und lässt gültige stehen", async () => {
    const a = await angemeldet();
    const offen = await anfordern(a.email);
    const alterLink = testPruefwert();
    const alteSitzung = testPruefwert();
    await db.sql`
      insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, erstellt_am, gueltig_bis)
      values (${alterLink}, 'login', ${a.person}, ${a.verein}, now() - interval '2 hours', now() - interval '1 hour')`;
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, erstellt_am, laeuft_ab)
      values (${alteSitzung}, ${a.person}, ${a.verein}, now() - interval '8 days', now() - interval '1 day')`;
    await fristenAbarbeiten({ sql: db.appSql });
    expect(await db.sql`select 1 from verein_link where pruefwert = ${alterLink}`).toHaveLength(0);
    expect(await db.sql`select 1 from verein_sitzung where pruefwert = ${alteSitzung}`).toHaveLength(0);
    expect(await db.sql`select 1 from verein_link where pruefwert = ${offen}`).toHaveLength(1);
    expect(await db.sql`select 1 from verein_sitzung where pruefwert = ${a.sitzung}`).toHaveLength(1);
  });

  it("weist unbekannte Teile weiter ab und behält die Teile aus Schritt 2", async () => {
    await expect(
      imVereinsvorgang(db.appSql, await legeVereinAn(db.sql, "SV Teil"), (tx) => tx`select intern.fristen('gibtsnicht')`),
    ).rejects.toThrow(/Unbekannter Teil/);
    await expect(
      imVereinsvorgang(db.appSql, await legeVereinAn(db.sql, "SV Teil leer"), (tx) => tx`select intern.fristen(null)`),
    ).rejects.toThrow(/Unbekannter Teil/);
    const bericht = await fristenAbarbeiten({ sql: db.appSql });
    expect(Object.keys(bericht).sort()).toEqual(["fans", "pruefung", "unbestaetigteTeilnahmen", "verein", "zaehler"]);
  });
});

describe("Auskunft der Ansprechperson", () => {
  it("zeigt über die Sitzung alle eigenen Daten: Person, Links und Sitzungen", async () => {
    const a = await angemeldet();
    await anfordern(a.email);
    const auskunft = await auskunftUeberSitzung(a.sitzung);
    const [{ name }] = await db.sql`select name from verein where id = ${a.verein}`;
    expect(auskunft).toMatchObject({
      person: { vorname: "Erika", nachname: "Beispiel", email: a.email, verein: name, ersetzt_am: null },
      links: [
        { zweck: "login", verbraucht_am: expect.any(String) },
        { zweck: "login", verbraucht_am: null },
      ],
      sitzungen: [{ beendet_am: null }],
    });
    // Keine Prüfwerte, keine Kennungen anderer Zeilen.
    expect(JSON.stringify(auskunft)).not.toContain(a.sitzung);
  });

  it("zeigt der neuen Person nichts von der Vorgängerin", async () => {
    const a = await angemeldet();
    const neueMail = `neu-${++nummer}@beispiel.invalid`;
    await ersetzen(a.person, neueMail);
    const sitzung = testPruefwert();
    expect(await einloesen(await anfordern(neueMail), sitzung)).not.toBeNull();
    const auskunft = await auskunftUeberSitzung(sitzung);
    const text = JSON.stringify(auskunft);
    expect(text).toContain(neueMail);
    expect(text).not.toContain(a.email);
    expect((auskunft?.sitzungen as unknown[]).length).toBe(1);
    expect((auskunft?.links as unknown[]).length).toBe(1);
  });

  it("gibt für eine frühere Person nur deren Daten heraus, ohne Zugang über die Anwendung", async () => {
    const a = await angemeldet();
    const neueMail = `neu-${++nummer}@beispiel.invalid`;
    await ersetzen(a.person, neueMail);
    const [{ auskunft }] = await db.sql`select intern.ansprechperson_auskunft(${a.person}) as auskunft`;
    expect(auskunft.person.email).toBe(a.email);
    expect(auskunft.person.ersetzt_am).not.toBeNull();
    expect(JSON.stringify(auskunft)).not.toContain(neueMail);
    const [{ leer }] = await db.sql`
      select intern.ansprechperson_auskunft('00000000-0000-4000-8000-000000000000') as leer`;
    expect(leer).toBeNull();
  });

  it("lässt die Anwendung die Funktionen für Ersetzen, Löschen und Auskunft per Kennung nicht ausführen", async () => {
    const a = await vereinMitPerson();
    const aufrufe = [
      `select intern.ansprechperson_beenden('${a.person}', true)`,
      `select intern.ansprechperson_ersetzen('${a.person}', 'X', 'Y', 'x@beispiel.invalid', false)`,
      `select intern.ansprechperson_auskunft('${a.person}')`,
      `select intern.ansprechperson_daten_entfernen('${a.person}')`,
      `select intern.fristen_schritt2('zaehler')`,
    ];
    for (const aufruf of aufrufe) {
      await expect(imVereinszugang(db.appSql, (tx) => tx.unsafe(aufruf)), aufruf).rejects.toThrow(/permission denied/);
      await expect(imVereinsvorgang(db.appSql, a.verein, (tx) => tx.unsafe(aufruf)), aufruf).rejects.toThrow(
        /permission denied/,
      );
    }
    const [p] = await db.sql`select ersetzt_am from ansprechperson where id = ${a.person}`;
    expect(p.ersetzt_am).toBeNull();
  });
});
