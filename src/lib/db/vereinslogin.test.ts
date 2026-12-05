import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAnsprechpersonAn,
  legeAktionAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  legeVereinMitDatenAn,
  testPruefwert,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinsvorgang, imVereinszugang } from "./vereinsvorgang";

// Bauschritt 3, A2: Funktionen des Logins für Vereine gegen eine echte Testdatenbank
// (docs/plan-bauschritt-3.md, Abschnitte 1, 2 und 8). Nur erfundene Daten (Regel 2).

let db: Testdatenbank;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;
function adresse(): string {
  return `vorstand-${++nummer}@beispiel.invalid`;
}

async function vereinMitPerson(email = adresse()) {
  const verein = await legeVereinAn(db.sql, `SV Login ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, verein, email);
  return { verein, person, email };
}

async function anfordern(mail: string, pruefwert = testPruefwert()) {
  const zeilen = await imVereinszugang(
    db.appSql,
    (tx) => tx`select * from intern.verein_login_anfordern(${mail}, ${pruefwert})`,
  );
  return { zeile: zeilen[0] as { email: string; gueltig_minuten: number } | undefined, pruefwert };
}

async function einloesen(link: string, sitzung = testPruefwert()): Promise<Date | null> {
  const [{ ablauf }] = await imVereinszugang(
    db.appSql,
    (tx) => tx`select intern.verein_link_einloesen(${link}, ${sitzung}) as ablauf`,
  );
  return ablauf as Date | null;
}

async function bereich(sitzung: string) {
  const [{ b }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.verein_bereich(${sitzung}) as b`);
  return b as Record<string, unknown> | null;
}

async function angemeldet(email = adresse()) {
  const v = await vereinMitPerson(email);
  const { pruefwert } = await anfordern(email);
  const sitzung = testPruefwert();
  expect(await einloesen(pruefwert, sitzung)).not.toBeNull();
  return { ...v, sitzung };
}

async function ersetze(person: string) {
  await db.sql`update ansprechperson set ersetzt_am = now() where id = ${person}`;
}

describe("Datenschutzhinweis für die Ansprechperson", () => {
  it("hat eine erste Version als Entwurf", async () => {
    const [h] = await db.sql`select version, text, pruefsumme from datenschutzhinweis_verein order by version`;
    expect(h.version).toBe(1);
    expect((h.text as string).startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    expect(h.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ist unveränderlich: Ändern, Löschen und Leeren scheitern, eine neue Version geht", async () => {
    await expect(db.sql`update datenschutzhinweis_verein set text = 'x'`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`delete from datenschutzhinweis_verein`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`truncate datenschutzhinweis_verein`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`insert into datenschutzhinweis_verein (version, text) values (1, 'x')`).rejects.toThrow(
      /duplicate key/,
    );
  });

  it("hat RLS an und erzwungen und ist weder für die Anwendung noch für ihre Rollen lesbar", async () => {
    const [t] = await db.sql`
      select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.datenschutzhinweis_verein'::regclass`;
    expect(t).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    await expect(db.appSql`select * from datenschutzhinweis_verein`).rejects.toThrow(/permission denied/);
    await expect(
      imVereinszugang(db.appSql, (tx) => tx`select * from public.datenschutzhinweis_verein`),
    ).rejects.toThrow(/permission denied/);
    const verein = await legeVereinAn(db.sql, "SV Hinweis");
    await expect(
      imVereinsvorgang(db.appSql, verein, (tx) => tx`select * from public.datenschutzhinweis_verein`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("Login anfordern", () => {
  it("findet die Adresse exakt, nur ohne Groß- und Kleinschreibung, und gibt die gespeicherte zurück", async () => {
    const { person, email } = await vereinMitPerson();
    const { zeile, pruefwert } = await anfordern(email.toUpperCase());
    expect(zeile).toEqual({ email, gueltig_minuten: 30 });
    const [link] = await db.sql`select * from verein_link where pruefwert = ${pruefwert}`;
    expect(link.zweck).toBe("login");
    expect(link.ansprechperson_id).toBe(person);
    expect(link.verbraucht_am).toBeNull();
    const minuten = (link.gueltig_bis.getTime() - link.erstellt_am.getTime()) / 60_000;
    expect(minuten).toBeCloseTo(30, 5);
  });

  it("gibt Varianten der Adresse keinen Link, auch nicht name+x oder mit Leerzeichen", async () => {
    const { verein } = await vereinMitPerson(`kassenwart-${++nummer}@beispiel.invalid`);
    const [{ email }] = await db.sql`select email from ansprechperson where verein_id = ${verein}`;
    const [name, domain] = (email as string).split("@");
    for (const variante of [`${name}+x@${domain}`, ` ${email}`, `${name}@${domain}.`, `${name.replace("-", "")}@${domain}`]) {
      expect((await anfordern(variante)).zeile, variante).toBeUndefined();
    }
    const [{ anzahl }] = await db.sql`select count(*)::int as anzahl from verein_link where verein_id = ${verein}`;
    expect(anzahl).toBe(0);
  });

  it("gibt einer unbekannten oder ersetzten Person keinen Link", async () => {
    expect((await anfordern("niemand@beispiel.invalid")).zeile).toBeUndefined();
    const { person, email } = await vereinMitPerson();
    await ersetze(person);
    expect((await anfordern(email)).zeile).toBeUndefined();
    const [{ anzahl }] = await db.sql`select count(*)::int as anzahl from verein_link where ansprechperson_id = ${person}`;
    expect(anzahl).toBe(0);
  });

  it("weist einen Prüfwert in falscher Form ab", async () => {
    const { email } = await vereinMitPerson();
    expect((await anfordern(email, "kein-pruefwert")).zeile).toBeUndefined();
  });
});

describe("Link einlösen", () => {
  it("legt genau eine Sitzung mit festem Ablauf an und verbraucht den Link", async () => {
    const { person, verein, email } = await vereinMitPerson();
    const { pruefwert } = await anfordern(email);
    const sitzung = testPruefwert();
    const ablauf = await einloesen(pruefwert, sitzung);
    expect(ablauf).toBeInstanceOf(Date);
    const [s] = await db.sql`select * from verein_sitzung where pruefwert = ${sitzung}`;
    expect(s.ansprechperson_id).toBe(person);
    expect(s.verein_id).toBe(verein);
    expect(s.beendet_am).toBeNull();
    expect((s.laeuft_ab.getTime() - s.erstellt_am.getTime()) / 86_400_000).toBeCloseTo(7, 5);
    const [l] = await db.sql`select verbraucht_am from verein_link where pruefwert = ${pruefwert}`;
    expect(l.verbraucht_am).not.toBeNull();
  });

  it("zählt einen Link genau einmal, auch beim zweiten Klick", async () => {
    const { email } = await vereinMitPerson();
    const { pruefwert } = await anfordern(email);
    expect(await einloesen(pruefwert)).not.toBeNull();
    expect(await einloesen(pruefwert)).toBeNull();
  });

  it("zählt einen Link genau einmal, auch bei gleichzeitigem Einlösen", async () => {
    const { person, email } = await vereinMitPerson();
    const { pruefwert } = await anfordern(email);
    const ergebnisse = await Promise.all(Array.from({ length: 6 }, () => einloesen(pruefwert)));
    expect(ergebnisse.filter((e) => e !== null)).toHaveLength(1);
    const [{ anzahl }] = await db.sql`
      select count(*)::int as anzahl from verein_sitzung where ansprechperson_id = ${person}`;
    expect(anzahl).toBe(1);
  });

  it("weist einen abgelaufenen, unbekannten oder fremd geformten Link ab", async () => {
    const { person, verein } = await vereinMitPerson();
    const abgelaufen = testPruefwert();
    await db.sql`
      insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, erstellt_am, gueltig_bis)
      values (${abgelaufen}, 'login', ${person}, ${verein}, now() - interval '2 hours', now() - interval '1 second')`;
    expect(await einloesen(abgelaufen)).toBeNull();
    expect(await einloesen(testPruefwert())).toBeNull();
    expect(await einloesen("kein-pruefwert")).toBeNull();
    const [{ anzahl }] = await db.sql`
      select count(*)::int as anzahl from verein_sitzung where ansprechperson_id = ${person}`;
    expect(anzahl).toBe(0);
  });

  it("löst auch Einladungen ein, aber nicht für eine ersetzte Person", async () => {
    const { person, verein } = await vereinMitPerson();
    const einladung = testPruefwert();
    await db.sql`
      insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
      values (${einladung}, 'einladung', ${person}, ${verein}, now() + interval '7 days')`;
    const zweite = await vereinMitPerson();
    const { pruefwert } = await anfordern(zweite.email);
    await ersetze(zweite.person);
    expect(await einloesen(pruefwert)).toBeNull();
    expect(await einloesen(einladung)).not.toBeNull();
  });
});

describe("Sitzung", () => {
  it("zeigt im Bereich nur den eigenen Verein, die eigene Person und den Datenschutzhinweis", async () => {
    const a = await angemeldet();
    await angemeldet();
    const b = await bereich(a.sitzung);
    const [{ name }] = await db.sql`select name from verein where id = ${a.verein}`;
    expect(b).toEqual({
      verein: name,
      ansprechperson: { vorname: "Erika", nachname: "Beispiel", email: a.email },
      sitzung_laeuft_ab: expect.any(String),
      datenschutzhinweis: { version: 1, text: expect.stringMatching(/^ENTWURF, nicht rechtsgeprüft\./) },
      // Wappen und Farbe (C) sind noch nicht gesetzt.
      wappen: null,
      farbe: null,
    });
  });

  it("gibt einer fremden, abgelaufenen oder beendeten Sitzung nichts", async () => {
    expect(await bereich(testPruefwert())).toBeNull();
    const a = await angemeldet();
    const abgelaufen = testPruefwert();
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, erstellt_am, laeuft_ab)
      values (${abgelaufen}, ${a.person}, ${a.verein}, now() - interval '8 days', now() - interval '1 second')`;
    expect(await bereich(abgelaufen)).toBeNull();
    const [{ ende }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.verein_abmelden(${a.sitzung}) as ende`);
    expect(ende).toBe(true);
    expect(await bereich(a.sitzung)).toBeNull();
    const [{ nochmal }] = await imVereinszugang(
      db.appSql,
      (tx) => tx`select intern.verein_abmelden(${a.sitzung}) as nochmal`,
    );
    expect(nochmal).toBe(false);
  });

  it("gibt einer Sitzung nichts mehr, sobald ihre Ansprechperson ersetzt ist", async () => {
    const a = await angemeldet();
    expect(await bereich(a.sitzung)).not.toBeNull();
    await ersetze(a.person);
    expect(await bereich(a.sitzung)).toBeNull();
  });

  it("zeigt keine Daten von Fans", async () => {
    const sponsor = await legeSponsorAn(db.sql);
    const texte = await legeTexteAn(db.sql);
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const v = await legeVereinMitDatenAn(db.sql, aktion, texte, "SV Mit Fans");
    // Die Zusage aus den Testdaten hat schon eine aktive Ansprechperson angelegt.
    const [{ email }] = await db.sql`
      select email from ansprechperson where verein_id = ${v.vereinId} and ersetzt_am is null`;
    const { pruefwert } = await anfordern(email);
    const sitzung = testPruefwert();
    await einloesen(pruefwert, sitzung);
    const b = await bereich(sitzung);
    expect(Object.keys(b ?? {}).sort()).toEqual([
      "ansprechperson",
      "datenschutzhinweis",
      "farbe",
      "sitzung_laeuft_ab",
      "verein",
      "wappen",
    ]);
    const [fan] = await db.sql`select email from fan where verein_id = ${v.vereinId}`;
    expect(JSON.stringify(b)).not.toContain(fan.email);
  });
});

describe("Links und Sitzungen ändern sich nur einmal", () => {
  it("lässt einen verbrauchten Link nicht wieder öffnen und sonst nichts ändern", async () => {
    const { person, email } = await vereinMitPerson();
    const { pruefwert } = await anfordern(email);
    await expect(db.sql`update verein_link set gueltig_bis = now() + interval '1 year' where pruefwert = ${pruefwert}`)
      .rejects.toThrow(/nur einmal/);
    await expect(db.sql`update verein_link set zweck = 'einladung' where pruefwert = ${pruefwert}`).rejects.toThrow(
      /nur einmal/,
    );
    await einloesen(pruefwert);
    await expect(db.sql`update verein_link set verbraucht_am = null where pruefwert = ${pruefwert}`).rejects.toThrow(
      /nur einmal/,
    );
    await expect(db.sql`update verein_link set verbraucht_am = now() where pruefwert = ${pruefwert}`).rejects.toThrow(
      /nur einmal/,
    );
    const zweite = await vereinMitPerson();
    await expect(
      db.sql`update verein_link set ansprechperson_id = ${zweite.person}, verein_id = ${zweite.verein}
             where ansprechperson_id = ${person}`,
    ).rejects.toThrow(/nur einmal/);
  });

  it("lässt eine beendete Sitzung nicht wieder beleben und ihren Ablauf nicht verschieben", async () => {
    const a = await angemeldet();
    await expect(
      db.sql`update verein_sitzung set laeuft_ab = now() + interval '1 year' where pruefwert = ${a.sitzung}`,
    ).rejects.toThrow(/nur einmal/);
    await imVereinszugang(db.appSql, (tx) => tx`select intern.verein_abmelden(${a.sitzung})`);
    await expect(db.sql`update verein_sitzung set beendet_am = null where pruefwert = ${a.sitzung}`).rejects.toThrow(
      /nur einmal/,
    );
  });

  it("lässt Ersetzen nicht vor der Anlage liegen", async () => {
    const { person } = await vereinMitPerson();
    await expect(
      db.sql`update ansprechperson set ersetzt_am = erstellt_am - interval '1 second' where id = ${person}`,
    ).rejects.toThrow(/ansprechperson_ersetzt_nach_anlage/);
  });
});

describe("Ratenbegrenzung des Logins", () => {
  async function zaehle(art: string, schluessel: string): Promise<boolean> {
    const [{ ok }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.rate_zaehlen(${art}, ${schluessel}) as ok`);
    return ok as boolean;
  }

  it("hat eigene Grenzwerte je Adresse (3) und je IP (20)", async () => {
    const adresse = testPruefwert();
    const ergebnisse = [];
    for (let i = 0; i < 4; i++) ergebnisse.push(await zaehle("verein_login_adresse", adresse));
    expect(ergebnisse).toEqual([true, true, true, false]);
    const ip = testPruefwert();
    const ips = [];
    for (let i = 0; i < 21; i++) ips.push(await zaehle("verein_login_ip", ip));
    expect(ips.filter(Boolean)).toHaveLength(20);
    expect(ips[20]).toBe(false);
  });

  it("trennt die Zähler von Fans und Vereinen, auch bei gleichem Schlüssel", async () => {
    const ip = testPruefwert();
    // 20 Fan-Anmeldungen aus demselben WLAN schöpfen die Grenze der Fans aus.
    for (let i = 0; i < 20; i++) {
      await imVereinsvorgang(db.appSql, await legeVereinAn(db.sql, `SV Rate ${i}`), (tx) =>
        tx`select intern.rate_zaehlen('ip', ${ip})`,
      );
    }
    expect(await zaehle("verein_login_ip", ip)).toBe(true);
    const adresse = testPruefwert();
    for (let i = 0; i < 3; i++) await zaehle("verein_login_adresse", adresse);
    expect(await zaehle("verein_login_adresse", adresse)).toBe(false);
    const [{ ok }] = await imVereinsvorgang(db.appSql, await legeVereinAn(db.sql, "SV Rate Fan"), (tx) =>
      tx`select intern.rate_zaehlen('adresse', ${adresse}) as ok`,
    );
    expect(ok).toBe(true);
  });

  it("lehnt unbekannte Arten ab", async () => {
    await expect(zaehle("verein_login_sonstwas", testPruefwert())).rejects.toThrow(/anfrage_zaehler_art_check/);
  });
});

describe("Rechte der Funktionen", () => {
  it("lässt fan_vorgang keine Funktion des Vereinszugangs ausführen", async () => {
    const verein = await legeVereinAn(db.sql, "SV Fremde Rolle");
    for (const aufruf of [
      `select intern.verein_login_anfordern('x@beispiel.invalid', '${testPruefwert()}')`,
      `select intern.verein_link_einloesen('${testPruefwert()}', '${testPruefwert()}')`,
      `select intern.verein_bereich('${testPruefwert()}')`,
      `select intern.verein_abmelden('${testPruefwert()}')`,
      `select * from intern.verein_sitzung_gueltig('${testPruefwert()}')`,
    ]) {
      await expect(imVereinsvorgang(db.appSql, verein, (tx) => tx.unsafe(aufruf)), aufruf).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lässt verein_zugang den inneren Baustein der Sitzungsprüfung nicht direkt aufrufen", async () => {
    await expect(
      imVereinszugang(db.appSql, (tx) => tx`select * from intern.verein_sitzung_gueltig(${testPruefwert()})`),
    ).rejects.toThrow(/permission denied/);
  });
});
