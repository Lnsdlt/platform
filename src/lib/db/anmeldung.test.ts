import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
  type AktionsEinstellungen,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinsvorgang, imVorgang } from "./vereinsvorgang";

// Anmeldung und Bestätigung in der Datenbank (Abschnitt C). Die Anwendung ruft nur
// diese Funktionen auf, sie schreibt nicht selbst in die Tabellen.

let db: Testdatenbank;
let sponsor: string;
let texte: Texte;
let zaehler = 0;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  sponsor = await legeSponsorAn(db.sql);
  texte = await legeTexteAn(db.sql);
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

interface Fassung {
  aktionId: string;
  vereinId: string;
  avId: string;
  kennung: string;
}

async function legeFassungAn(
  einstellungen: Partial<AktionsEinstellungen> = {},
  optionen: { zugesagt?: boolean; aktionId?: string; vereinId?: string } = {},
): Promise<Fassung> {
  const aktionId =
    optionen.aktionId ?? (await legeAktionAn(db.sql, { sponsorId: sponsor, texte, ...einstellungen }));
  const vereinId = optionen.vereinId ?? (await legeVereinAn(db.sql));
  const avId = await legeAktionJeVereinAn(db.sql, aktionId, vereinId, optionen.zugesagt ?? true);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${avId}`;
  return { aktionId, vereinId, avId, kennung };
}

interface Eingabe {
  email?: string;
  /** Normalisierte Adresse, sonst gleich der Adresse. */
  normalisiert?: string;
  vorname?: string;
  nachname?: string;
  werbung?: boolean;
  alter?: boolean | null;
}

interface Anmeldung {
  ergebnis: string;
  email: string;
  links: { bestaetigen: string; abmelden: string; loeschen: string };
}

function neueAdresse(): string {
  zaehler += 1;
  return `fan-${zaehler}-${testPruefwert().slice(0, 6)}@beispiel.invalid`;
}

async function anmelden(f: Fassung, e: Eingabe = {}, vereinId = f.vereinId): Promise<Anmeldung> {
  const email = e.email ?? neueAdresse();
  const links = {
    bestaetigen: testPruefwert(),
    abmelden: testPruefwert(),
    loeschen: testPruefwert(),
  };
  const [{ ergebnis }] = await imVereinsvorgang(db.appSql, vereinId, (tx) => tx`
    select intern.anmelden(
      ${f.avId}, ${e.vorname ?? "Erika"}, ${e.nachname ?? "Beispiel"}, ${email}, ${e.normalisiert ?? email},
      ${e.werbung ?? false}, ${e.alter ?? null},
      'beispiel.invalid', false, ${testPruefwert()},
      ${links.bestaetigen}, ${links.abmelden}, ${links.loeschen}, ${testPruefwert()}
    ) as ergebnis`);
  return { ergebnis, email, links };
}

async function bestaetigen(f: Fassung, link: string, adresse: string, vereinId = f.vereinId) {
  const [{ ergebnis }] = await imVereinsvorgang(db.appSql, vereinId, (tx) => tx`
    select intern.bestaetigen(${link}, ${adresse}) as ergebnis`);
  return ergebnis as string;
}

async function teilnahmeVon(f: Fassung, email: string) {
  const [t] = await db.sql`
    select t.id, t.bestaetigt_am, t.fan_neu, f.id as fan_id, f.vorname, f.nachname
    from teilnahme t join fan f on f.id = t.fan_id
    where t.aktion_je_verein_id = ${f.avId} and f.email_normalisiert = ${email}`;
  return t;
}

describe("Auflösen der Aktionsseite", () => {
  it("liefert zur Kennung nur Verein, Fassung und Pflichtangaben, für Unbekanntes nichts", async () => {
    const f = await legeFassungAn({ werbeEinwilligung: "pflicht", mindestalter: 16 });
    const treffer = await imVorgang(db.appSql, (tx) => tx`select * from intern.aktionsseite(${f.kennung})`);
    expect(treffer.map((z) => ({ ...z }))).toEqual([
      {
        aktion_je_verein_id: f.avId,
        verein_id: f.vereinId,
        werbung_pflicht: true,
        altersabfrage: true,
        zurueckgezogen: false,
      },
    ]);
    expect(
      await imVorgang(db.appSql, (tx) => tx`select * from intern.aktionsseite('gibt-es-nicht')`),
    ).toEqual([]);
  });
});

describe("Anmelden", () => {
  it("legt Fan, unbestätigte Teilnahme, Links und erteilte Einwilligungen an", async () => {
    const f = await legeFassungAn();
    const a = await anmelden(f, { werbung: true });
    expect(a.ergebnis).toBe("mail");

    const t = await teilnahmeVon(f, a.email);
    expect(t.bestaetigt_am).toBeNull();
    expect(t.fan_neu).toBe(true);
    const links = await db.sql`
      select zweck, ablauf is not null as laeuft_ab from link_token where fan_id = ${t.fan_id}
      order by zweck`;
    expect(links.map((l) => ({ ...l }))).toEqual([
      { zweck: "abmelden", laeuft_ab: false },
      { zweck: "bestaetigen", laeuft_ab: true },
      { zweck: "loeschen", laeuft_ab: false },
    ]);
    const ereignisse = await db.sql`
      select e.art, x.art as text_art from einwilligung_ereignis e
      join einwilligungstext x on x.id = e.einwilligungstext_id
      where e.teilnahme_id = ${t.id} order by x.art`;
    expect(ereignisse.map((z) => `${z.text_art}:${z.art}`)).toEqual([
      "datenschutz:erteilt",
      "werbung:erteilt",
    ]);
  });

  it("legt ohne Werbe-Häkchen keine Werbe-Einwilligung an", async () => {
    const f = await legeFassungAn();
    const a = await anmelden(f, { werbung: false });
    const t = await teilnahmeVon(f, a.email);
    const arten = await db.sql`
      select x.art from einwilligung_ereignis e join einwilligungstext x on x.id = e.einwilligungstext_id
      where e.teilnahme_id = ${t.id}`;
    expect(arten.map((z) => z.art)).toEqual(["datenschutz"]);
  });

  it("verlangt die Werbe-Einwilligung nur, wenn die Aktion sie zur Pflicht macht", async () => {
    const pflicht = await legeFassungAn({ werbeEinwilligung: "pflicht" });
    expect((await anmelden(pflicht, { werbung: false })).ergebnis).toBe("werbung_fehlt");
    expect((await anmelden(pflicht, { werbung: true })).ergebnis).toBe("mail");
    const kuer = await legeFassungAn({ werbeEinwilligung: "kuer" });
    expect((await anmelden(kuer, { werbung: false })).ergebnis).toBe("mail");
  });

  it("fragt das Alter nur ab, wenn die Aktion es verlangt, und speichert die Bestätigung", async () => {
    const mitAlter = await legeFassungAn({ mindestalter: 16 });
    expect((await anmelden(mitAlter, { alter: null })).ergebnis).toBe("alter_fehlt");
    expect((await anmelden(mitAlter, { alter: false })).ergebnis).toBe("alter_fehlt");
    const a = await anmelden(mitAlter, { alter: true });
    expect(a.ergebnis).toBe("mail");
    const t = await teilnahmeVon(mitAlter, a.email);
    const [{ alter }] = await db.sql`
      select bool_and(alter_bestaetigt) as alter from einwilligung_ereignis where teilnahme_id = ${t.id}`;
    expect(alter).toBe(true);

    const ohneAlter = await legeFassungAn({ mindestalter: null });
    const b = await anmelden(ohneAlter, { alter: true });
    const tb = await teilnahmeVon(ohneAlter, b.email);
    const [{ gesetzt }] = await db.sql`
      select count(*)::int as gesetzt from einwilligung_ereignis
      where teilnahme_id = ${tb.id} and alter_bestaetigt is not null`;
    expect(gesetzt).toBe(0);
  });

  it("nimmt an der Verlosung nur teil, wenn sie an ist und, falls gekoppelt, mit Werbe-Einwilligung", async () => {
    const zaehleVerlosung = async (f: Fassung, email: string) => {
      const t = await teilnahmeVon(f, email);
      const [{ n }] = await db.sql`
        select count(*)::int as n from einwilligung_ereignis e
        join einwilligungstext x on x.id = e.einwilligungstext_id
        where e.teilnahme_id = ${t.id} and x.art = 'verlosung'`;
      return n;
    };
    const aus = await legeFassungAn({ verlosung: false });
    expect(await zaehleVerlosung(aus, (await anmelden(aus, { werbung: true })).email)).toBe(0);
    const frei = await legeFassungAn({ verlosung: true, verlosungGekoppelt: false });
    expect(await zaehleVerlosung(frei, (await anmelden(frei, { werbung: false })).email)).toBe(1);
    const gekoppelt = await legeFassungAn({ verlosung: true, verlosungGekoppelt: true });
    expect(await zaehleVerlosung(gekoppelt, (await anmelden(gekoppelt, { werbung: false })).email)).toBe(0);
    expect(await zaehleVerlosung(gekoppelt, (await anmelden(gekoppelt, { werbung: true })).email)).toBe(1);
  });

  it("weist ab, was nicht offen ist: Entwurf, ohne Zusage, vor dem Beginn, nach dem Ende", async () => {
    const tag = 24 * 3600 * 1000;
    const faelle = [
      await legeFassungAn({ freischalten: false }),
      await legeFassungAn({}, { zugesagt: false }),
      await legeFassungAn({ beginn: new Date(Date.now() + tag), ende: new Date(Date.now() + 2 * tag) }),
      await legeFassungAn({ beginn: new Date(Date.now() - 2 * tag), ende: new Date(Date.now() - tag) }),
    ];
    for (const f of faelle) {
      const a = await anmelden(f);
      expect(a.ergebnis).toBe("nicht_offen");
      const [{ n }] = await db.sql`select count(*)::int as n from fan where verein_id = ${f.vereinId}`;
      expect(n).toBe(0);
    }
  });

  it("legt nichts für einen fremden Verein an, auch nicht über dessen Fassung", async () => {
    const a = await legeFassungAn();
    const b = await legeFassungAn({}, { aktionId: a.aktionId });
    const versuch = await anmelden(b, {}, a.vereinId);
    expect(versuch.ergebnis).toBe("nicht_offen");
    const [{ n }] = await db.sql`
      select count(*)::int as n from fan where verein_id in (${a.vereinId}, ${b.vereinId})`;
    expect(n).toBe(0);
  });

  it("überschreibt bei erneuter Anmeldung nichts: neuer Link, abweichender Name nur an diesem Link", async () => {
    const f = await legeFassungAn();
    const erste = await anmelden(f, { vorname: "Erika", nachname: "Beispiel" });
    const zweite = await anmelden(f, { email: erste.email, vorname: "Eri", nachname: "Muster" });
    expect(zweite.ergebnis).toBe("mail");
    const [{ n }] = await db.sql`
      select count(*)::int as n from teilnahme where aktion_je_verein_id = ${f.avId}`;
    expect(n).toBe(1);
    const t = await teilnahmeVon(f, erste.email);
    expect({ vorname: t.vorname, nachname: t.nachname }).toEqual({ vorname: "Erika", nachname: "Beispiel" });
    const links = await db.sql`
      select vorname_neu, nachname_neu from link_token
      where teilnahme_id = ${t.id} and zweck = 'bestaetigen' order by erstellt_am, id`;
    expect(links).toHaveLength(2);
    const [{ v, n: nn }] = await db.sql`
      select vorname_neu as v, nachname_neu as n from link_token
      where pruefwert = ${zweite.links.bestaetigen}`;
    expect({ v, n: nn }).toEqual({ v: "Eri", n: "Muster" });
    const [{ v1 }] = await db.sql`
      select vorname_neu as v1 from link_token where pruefwert = ${erste.links.bestaetigen}`;
    expect(v1).toBeNull();
  });

  it("lässt nach Ablauf der Frist eine erneute Anmeldung wieder zur Bestätigung kommen", async () => {
    const f = await legeFassungAn();
    const erste = await anmelden(f, { werbung: true });
    // Acht Tage später: Teilnahme und erster Link sind über die Frist von sieben Tagen.
    await db.sql`
      update teilnahme set angemeldet_am = now() - interval '8 days'
      where aktion_je_verein_id = ${f.avId}`;
    await db.sql`
      update link_token set ablauf = now() - interval '1 day 1 minute'
      where pruefwert = ${erste.links.bestaetigen}`;
    const zweite = await anmelden(f, { email: erste.email, werbung: false });
    expect(zweite.ergebnis).toBe("mail");
    expect(await bestaetigen(f, erste.links.bestaetigen, testPruefwert())).toBe("abgelaufen");
    expect(await bestaetigen(f, zweite.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const [{ n }] = await db.sql`
      select count(*)::int as n from teilnahme
      where aktion_je_verein_id = ${f.avId} and bestaetigt_am is not null`;
    expect(n).toBe(1);
    // Die Werbe-Einwilligung der ersten, nie bestätigten Anmeldung wird nicht mitbestätigt.
    const bestaetigt = await db.sql`
      select x.art from einwilligung_ereignis e join einwilligungstext x on x.id = e.einwilligungstext_id
      join teilnahme t on t.id = e.teilnahme_id
      where t.aktion_je_verein_id = ${f.avId} and e.art = 'bestaetigt'`;
    expect(bestaetigt.map((z) => z.art)).toEqual(["datenschutz"]);
  });

  it("lässt den Bestätigungslink mit Ende plus Nachfrist ablaufen, wenn das früher ist als die Frist", async () => {
    const f = await legeFassungAn({ ende: new Date(Date.now() + 24 * 3600 * 1000) });
    const a = await anmelden(f);
    const [{ gleich }] = await db.sql`
      select l.ablauf = a.ende + make_interval(hours => a.nachfrist_stunden) as gleich
      from link_token l join aktion a on a.id = ${f.aktionId}
      where l.pruefwert = ${a.links.bestaetigen}`;
    expect(gleich).toBe(true);
  });

  it("beginnt die Frist bei jeder erneuten Anmeldung neu, auch kurz vor ihrem Ablauf", async () => {
    const f = await legeFassungAn();
    const erste = await anmelden(f);
    await db.sql`
      update teilnahme set angemeldet_am = now() - interval '7 days' + interval '2 minutes'
      where aktion_je_verein_id = ${f.avId}`;
    const zweite = await anmelden(f, { email: erste.email });
    const [{ tage }] = await db.sql`
      select extract(epoch from ablauf - now()) / 86400 as tage from link_token
      where pruefwert = ${zweite.links.bestaetigen}`;
    expect(Number(tage)).toBeGreaterThan(6.9);
  });

  it("legt bei gleichzeitigen Anmeldungen derselben neuen Adresse genau einen Fan und eine Teilnahme an", async () => {
    const f = await legeFassungAn();
    const email = neueAdresse();
    const ergebnisse = await Promise.all([1, 2, 3, 4, 5].map(() => anmelden(f, { email })));
    expect(ergebnisse.map((r) => r.ergebnis)).toEqual(["mail", "mail", "mail", "mail", "mail"]);
    const [{ fans, teilnahmen }] = await db.sql`
      select (select count(*)::int from fan where verein_id = ${f.vereinId}) as fans,
             (select count(*)::int from teilnahme where aktion_je_verein_id = ${f.avId}) as teilnahmen`;
    expect({ fans, teilnahmen }).toEqual({ fans: 1, teilnahmen: 1 });
  });

  it("bleibt bestätigbar, wenn die früher begonnene von zwei Anmeldungen als zweite schreibt", async () => {
    const f = await legeFassungAn();
    const email = neueAdresse();
    const erste = await anmelden(f, { email });
    const spaet = { bestaetigen: testPruefwert(), abmelden: testPruefwert(), loeschen: testPruefwert() };
    let mitte: Anmeldung | undefined;
    await imVereinsvorgang(db.appSql, f.vereinId, async (tx) => {
      // Die Transaktion beginnt jetzt (now() steht fest), schreibt aber erst nach einer
      // anderen, später begonnenen Anmeldung.
      await tx`select now()`;
      await new Promise((fertig) => setTimeout(fertig, 30));
      mitte = await anmelden(f, { email });
      await tx`
        select intern.anmelden(
          ${f.avId}, 'Erika', 'Beispiel', ${email}, ${email}, false, null,
          'beispiel.invalid', false, ${testPruefwert()},
          ${spaet.bestaetigen}, ${spaet.abmelden}, ${spaet.loeschen}, ${testPruefwert()}
        )`;
    });
    const adresse = testPruefwert();
    expect(await bestaetigen(f, mitte!.links.bestaetigen, adresse)).toBe("bestaetigt");
    expect(await bestaetigen(f, spaet.bestaetigen, adresse)).toBe("bestaetigt");
    expect(await bestaetigen(f, erste.links.bestaetigen, adresse)).toBe("bestaetigt");
    const [{ n }] = await db.sql`
      select count(*)::int as n from teilnahme
      where aktion_je_verein_id = ${f.avId} and bestaetigt_am is not null`;
    expect(n).toBe(1);
  });

  it("bestätigt nach zwei gleichzeitigen Anmeldungen derselben Adresse über jeden Link genau einmal", async () => {
    for (let runde = 0; runde < 10; runde++) {
      const f = await legeFassungAn();
      const email = neueAdresse();
      const [a, b] = await Promise.all([anmelden(f, { email }), anmelden(f, { email })]);
      const adresse = testPruefwert();
      expect(await bestaetigen(f, a.links.bestaetigen, adresse)).toBe("bestaetigt");
      expect(await bestaetigen(f, b.links.bestaetigen, adresse)).toBe("bestaetigt");
    }
  });

  it("schickt bei einem unbestätigten Fan an die neu eingegebene Adresse und übernimmt sie erst mit dem Klick", async () => {
    const f = await legeFassungAn();
    const echt = neueAdresse();
    const fremd = echt.replace("@", "+fremd@");
    const erste = await anmelden(f, { email: fremd, normalisiert: echt });
    const zweite = await anmelden(f, { email: echt, normalisiert: echt });
    const [{ e1 }] = await db.sql`select email_neu as e1 from link_token where pruefwert = ${erste.links.bestaetigen}`;
    const [{ e2 }] = await db.sql`select email_neu as e2 from link_token where pruefwert = ${zweite.links.bestaetigen}`;
    expect({ e1, e2 }).toEqual({ e1: null, e2: echt });
    const [{ vorher }] = await db.sql`select email as vorher from fan where email_normalisiert = ${echt}`;
    expect(vorher).toBe(fremd);
    expect(await bestaetigen(f, zweite.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const [{ nachher }] = await db.sql`select email as nachher from fan where email_normalisiert = ${echt}`;
    expect(nachher).toBe(echt);
  });

  it("lässt die Adresse eines bestätigten Fans durch eine neue Anmeldung unberührt", async () => {
    const f = await legeFassungAn();
    const echt = neueAdresse();
    const erste = await anmelden(f, { email: echt });
    await bestaetigen(f, erste.links.bestaetigen, testPruefwert());
    const andere = await legeFassungAn({}, { vereinId: f.vereinId });
    const zweite = await anmelden(andere, { email: echt.replace("@", "+x@"), normalisiert: echt });
    const [{ e }] = await db.sql`select email_neu as e from link_token where pruefwert = ${zweite.links.bestaetigen}`;
    expect(e).toBeNull();
    expect(await bestaetigen(andere, zweite.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const [{ email }] = await db.sql`select email from fan where email_normalisiert = ${echt}`;
    expect(email).toBe(echt);
  });

  it("antwortet bei erneuter Anmeldung nach der Bestätigung still, ohne neue Links oder Einwilligungen", async () => {
    const f = await legeFassungAn();
    const erste = await anmelden(f);
    expect(await bestaetigen(f, erste.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const t = await teilnahmeVon(f, erste.email);
    const vorher = await db.sql`
      select (select count(*) from link_token where fan_id = ${t.fan_id})::int as links,
             (select count(*) from einwilligung_ereignis where teilnahme_id = ${t.id})::int as ereignisse`;
    const zweite = await anmelden(f, { email: erste.email, werbung: true });
    expect(zweite.ergebnis).toBe("still");
    const nachher = await db.sql`
      select (select count(*) from link_token where fan_id = ${t.fan_id})::int as links,
             (select count(*) from einwilligung_ereignis where teilnahme_id = ${t.id})::int as ereignisse`;
    expect(nachher).toEqual(vorher);
  });

  it("führt einen beim Verein schon bekannten Fan nicht als neu", async () => {
    const vereinId = await legeVereinAn(db.sql);
    const alt = await legeFassungAn({}, { vereinId });
    const a = await anmelden(alt);
    const neu = await legeFassungAn({}, { vereinId });
    await anmelden(neu, { email: a.email });
    expect((await teilnahmeVon(neu, a.email)).fan_neu).toBe(false);
  });
});

describe("Bestätigen (Regel 11)", () => {
  it("zählt genau einmal, auch beim zweiten Klick, und übernimmt den Namen dieser Anmeldung", async () => {
    const f = await legeFassungAn();
    const erste = await anmelden(f, { vorname: "Erika" });
    const zweite = await anmelden(f, { email: erste.email, vorname: "Eri" });
    const adresse = testPruefwert();
    expect(await bestaetigen(f, zweite.links.bestaetigen, adresse)).toBe("bestaetigt");
    const t1 = await teilnahmeVon(f, erste.email);
    expect(await bestaetigen(f, zweite.links.bestaetigen, adresse)).toBe("bestaetigt");
    const t2 = await teilnahmeVon(f, erste.email);
    expect(t2.bestaetigt_am).toEqual(t1.bestaetigt_am);
    expect(t2.vorname).toBe("Eri");
    const [{ n }] = await db.sql`select count(*)::int as n from adress_pruefwert where teilnahme_id = ${t2.id}`;
    expect(n).toBe(1);
  });

  it("übernimmt beim Klick auf den eigenen Link keinen Namen aus einer späteren fremden Anmeldung", async () => {
    const f = await legeFassungAn();
    const erika = await anmelden(f, { vorname: "Erika", nachname: "Beispiel" });
    await anmelden(f, { email: erika.email, vorname: "Fremd", nachname: "Fremd" });
    expect(await bestaetigen(f, erika.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const t = await teilnahmeVon(f, erika.email);
    expect({ v: t.vorname, n: t.nachname }).toEqual({ v: "Erika", n: "Beispiel" });
  });

  it("bestätigt über zwei Links derselben Teilnahme gleichzeitig ohne Fehler und genau einmal", async () => {
    for (let runde = 0; runde < 8; runde++) {
      const f = await legeFassungAn();
      const erste = await anmelden(f);
      const zweite = await anmelden(f, { email: erste.email });
      const adresse = testPruefwert();
      const ergebnisse = await Promise.all([
        bestaetigen(f, erste.links.bestaetigen, adresse),
        bestaetigen(f, zweite.links.bestaetigen, adresse),
      ]);
      expect(ergebnisse).toEqual(["bestaetigt", "bestaetigt"]);
      const [{ n }] = await db.sql`
        select count(*)::int as n from adress_pruefwert where aktion_id = ${f.aktionId}`;
      expect(n).toBe(1);
    }
  });

  it("bestätigt nur die Einwilligungen derselben Anmeldung", async () => {
    const f = await legeFassungAn();
    const ohneWerbung = await anmelden(f, { werbung: false });
    // Jemand meldet dieselbe Adresse vor der Bestätigung mit Werbe-Häkchen erneut an.
    await anmelden(f, { email: ohneWerbung.email, werbung: true });
    expect(await bestaetigen(f, ohneWerbung.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const t = await teilnahmeVon(f, ohneWerbung.email);
    const bestaetigt = await db.sql`
      select x.art from einwilligung_ereignis e join einwilligungstext x on x.id = e.einwilligungstext_id
      where e.teilnahme_id = ${t.id} and e.art = 'bestaetigt'`;
    expect(bestaetigt.map((z) => z.art)).toEqual(["datenschutz"]);
  });

  it("lässt nach der Bestätigung andere offene Bestätigungslinks nichts mehr bestätigen", async () => {
    const f = await legeFassungAn();
    const erste = await anmelden(f, { werbung: false });
    const zweite = await anmelden(f, { email: erste.email, werbung: true });
    expect(await bestaetigen(f, erste.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    expect(await bestaetigen(f, zweite.links.bestaetigen, testPruefwert())).toBe("bestaetigt");
    const t = await teilnahmeVon(f, erste.email);
    const [{ n }] = await db.sql`
      select count(*)::int as n from einwilligung_ereignis e
      join einwilligungstext x on x.id = e.einwilligungstext_id
      where e.teilnahme_id = ${t.id} and e.art = 'bestaetigt' and x.art = 'werbung'`;
    expect(n).toBe(0);
  });

  it("zählt bei gleichzeitigen Klicks genau einmal", async () => {
    const f = await legeFassungAn();
    const a = await anmelden(f);
    const adresse = testPruefwert();
    const ergebnisse = await Promise.all(
      Array.from({ length: 6 }, () => bestaetigen(f, a.links.bestaetigen, adresse)),
    );
    expect(new Set(ergebnisse)).toEqual(new Set(["bestaetigt"]));
    const [{ n }] = await db.sql`
      select count(*)::int as n from einwilligung_ereignis e join teilnahme t on t.id = e.teilnahme_id
      where t.aktion_je_verein_id = ${f.avId} and e.art = 'bestaetigt'`;
    expect(n).toBe(1);
  });

  it("zählt dieselbe Adresse in einer Aktion nur bei einem Verein, auch gleichzeitig (Regel 15) [P5]", async () => {
    const a = await legeFassungAn();
    const b = await legeFassungAn({}, { aktionId: a.aktionId });
    const email = neueAdresse();
    const beiA = await anmelden(a, { email });
    const beiB = await anmelden(b, { email });
    const adresse = testPruefwert();
    const [ea, eb] = await Promise.all([
      bestaetigen(a, beiA.links.bestaetigen, adresse),
      bestaetigen(b, beiB.links.bestaetigen, adresse),
    ]);
    expect([ea, eb].sort()).toEqual(["bestaetigt", "schon_dabei"]);
    const [{ n }] = await db.sql`
      select count(*)::int as n from teilnahme
      where aktion_id = ${a.aktionId} and bestaetigt_am is not null`;
    expect(n).toBe(1);
    // Was nur für die zweite Anmeldung neu angelegt wurde, ist weg.
    const verlierer = ea === "schon_dabei" ? a : b;
    const [{ fans }] = await db.sql`
      select count(*)::int as fans from fan where verein_id = ${verlierer.vereinId}`;
    expect(fans).toBe(0);
    const [{ teilnahmen }] = await db.sql`
      select count(*)::int as teilnahmen from teilnahme where verein_id = ${verlierer.vereinId}`;
    expect(teilnahmen).toBe(0);
  });

  it("löscht einen nie bestätigten Fan auch nach mehreren Aktionen, die alle schon anderswo zählen [P5]", async () => {
    const a1 = await legeFassungAn();
    const a2 = await legeFassungAn();
    const v = await legeFassungAn({}, { aktionId: a1.aktionId });
    const v2 = await legeFassungAn({}, { aktionId: a2.aktionId, vereinId: v.vereinId });
    const email = neueAdresse();
    const p1 = testPruefwert();
    const p2 = testPruefwert();
    // Beim anderen Verein ist die Adresse in beiden Aktionen schon bestätigt.
    expect(await bestaetigen(a1, (await anmelden(a1, { email })).links.bestaetigen, p1)).toBe("bestaetigt");
    expect(await bestaetigen(a2, (await anmelden(a2, { email })).links.bestaetigen, p2)).toBe("bestaetigt");
    const bei1 = await anmelden(v, { email });
    const bei2 = await anmelden(v2, { email });
    expect(await bestaetigen(v, bei1.links.bestaetigen, p1)).toBe("schon_dabei");
    expect(await bestaetigen(v2, bei2.links.bestaetigen, p2)).toBe("schon_dabei");
    const [{ fans }] = await db.sql`select count(*)::int as fans from fan where verein_id = ${v.vereinId}`;
    expect(fans).toBe(0);
  });

  it("behält einen dem zweiten Verein schon bekannten Fan mit seiner Einwilligung [P5]", async () => {
    const a = await legeFassungAn();
    const vereinB = await legeVereinAn(db.sql);
    const frueher = await legeFassungAn({}, { vereinId: vereinB });
    const email = neueAdresse();
    const alt = await anmelden(frueher, { email });
    await bestaetigen(frueher, alt.links.bestaetigen, testPruefwert());
    const b = await legeFassungAn({}, { aktionId: a.aktionId, vereinId: vereinB });

    const adresse = testPruefwert();
    const beiA = await anmelden(a, { email });
    expect(await bestaetigen(a, beiA.links.bestaetigen, adresse)).toBe("bestaetigt");
    const beiB = await anmelden(b, { email });
    expect(await bestaetigen(b, beiB.links.bestaetigen, adresse)).toBe("schon_dabei");

    const [{ fans }] = await db.sql`
      select count(*)::int as fans from fan where verein_id = ${vereinB} and email_normalisiert = ${email}`;
    expect(fans).toBe(1);
    const [{ teilnahmen }] = await db.sql`
      select count(*)::int as teilnahmen from teilnahme where aktion_je_verein_id = ${b.avId}`;
    expect(teilnahmen).toBe(0);
    const [{ frueheres }] = await db.sql`
      select count(*)::int as frueheres from teilnahme
      where aktion_je_verein_id = ${frueher.avId} and bestaetigt_am is not null`;
    expect(frueheres).toBe(1);
  });

  it("weist abgelaufene, unbekannte und fremde Links ab, ohne etwas zu ändern", async () => {
    const f = await legeFassungAn();
    const a = await anmelden(f);
    expect(await bestaetigen(f, testPruefwert(), testPruefwert())).toBe("ungueltig");
    expect(await bestaetigen(f, a.links.abmelden, testPruefwert())).toBe("ungueltig");
    const fremd = await legeFassungAn();
    expect(await bestaetigen(f, a.links.bestaetigen, testPruefwert(), fremd.vereinId)).toBe("ungueltig");

    await db.sql`
      update link_token set ablauf = now() - interval '1 minute'
      where pruefwert = ${a.links.bestaetigen}`;
    expect(await bestaetigen(f, a.links.bestaetigen, testPruefwert())).toBe("abgelaufen");
    expect((await teilnahmeVon(f, a.email)).bestaetigt_am).toBeNull();
  });

  it("findet den Verein eines Bestätigungslinks, sonst nichts", async () => {
    const f = await legeFassungAn();
    const a = await anmelden(f);
    const verein = async (link: string) =>
      (await imVorgang(db.appSql, (tx) => tx`select intern.bestaetigungslink_verein(${link}) as v`))[0].v;
    expect(await verein(a.links.bestaetigen)).toBe(f.vereinId);
    expect(await verein(a.links.abmelden)).toBeNull();
    expect(await verein(testPruefwert())).toBeNull();
  });
});

describe("Ratenbegrenzung [P10]", () => {
  it("lässt je Schlüssel nur die eingestellte Zahl im Zeitfenster zu", async () => {
    const zaehlen = async (art: string, schluessel: string) =>
      (await imVorgang(db.appSql, (tx) => tx`select intern.rate_zaehlen(${art}, ${schluessel}) as ok`))[0]
        .ok as boolean;
    const adresse = testPruefwert();
    // Testwerte aus legeBetriebseinstellungAn: 3 je Adresse, 20 je IP.
    const ergebnisse = [];
    for (let i = 0; i < 4; i++) ergebnisse.push(await zaehlen("adresse", adresse));
    expect(ergebnisse).toEqual([true, true, true, false]);
    expect(await zaehlen("adresse", testPruefwert())).toBe(true);
    const ip = testPruefwert();
    for (let i = 0; i < 20; i++) expect(await zaehlen("ip", ip)).toBe(true);
    expect(await zaehlen("ip", ip)).toBe(false);
  });

  it("liefert Mindestzeit und Höchstalter des Formulars aus der Betriebseinstellung", async () => {
    const [z] = await imVorgang(db.appSql, (tx) => tx`select * from intern.formular_zeiten()`);
    expect({ ...z }).toEqual({ mindest_sekunden: 3, hoechstalter_minuten: 60 });
  });

  it("lässt ohne Betriebseinstellung nichts zu", async () => {
    const leer = await erzeugeTestdatenbank();
    try {
      const [{ ok }] = await imVorgang(leer.appSql, (tx) => tx`select intern.rate_zaehlen('ip', ${testPruefwert()}) as ok`);
      expect(ok).toBe(false);
      const zeiten = await imVorgang(leer.appSql, (tx) => tx`select * from intern.formular_zeiten()`);
      expect(zeiten).toEqual([]);
    } finally {
      await leer.entfernen();
    }
  });
});
