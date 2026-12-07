import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type AktionsEinstellungen,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { adressPruefwert, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import { fristenAbarbeiten } from "./fristen";
import { imFristenzugang } from "@/lib/db/vereinsvorgang";
import { loeschen } from "./links";
import { anmelden } from "@/lib/anmeldung/anmelden";
import { abh, eingabe, melde, naechste, S, seite as seiteMit } from "./testhilfe";

// Fristen (Plan 4.9). Jede Frist hat einen Test. Fristen gelten über alle Vereine, deshalb
// prüfen die Tests einzelne Zeilen und nicht die Summen im Bericht.

let db: Testdatenbank;
let basis: { sponsor: string; texte: Texte };
const TAG = 24 * 3600 * 1000;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  basis = { sponsor: await legeSponsorAn(db.sql), texte: await legeTexteAn(db.sql) };
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

/** Aktion, die vor der angegebenen Zahl von Tagen geendet hat (negativ: endet noch). */
async function aktionBeendetVor(tage: number, mehr: Partial<AktionsEinstellungen> = {}): Promise<string> {
  const ende = new Date(Date.now() - tage * TAG);
  return legeAktionAn(db.sql, {
    sponsorId: basis.sponsor,
    texte: basis.texte,
    beginn: new Date(ende.getTime() - 30 * TAG),
    ende,
    ...mehr,
  });
}

type Werbung = "keine" | "aktiv" | "widerrufen";

interface Daten {
  verein: string;
  fan: string;
  teilnahme: string;
  email: string;
}

/**
 * Legt Fan, Teilnahme und Nachweise direkt an, wie sie die Anwendung hinterlässt. Für Aktionen,
 * die schon geendet haben und über die Seite nicht mehr erreichbar sind.
 */
async function fanMitTeilnahme(
  aktion: string,
  o: {
    verein?: string;
    fan?: { id: string; email: string };
    email?: string;
    bestaetigt?: boolean;
    werbung?: Werbung;
    angemeldetVorTagen?: number;
  } = {},
): Promise<Daten> {
  const verein = o.verein ?? (await legeVereinAn(db.sql, `SV Frist ${naechste()}`));
  const [vorhanden] = await db.sql`select id from aktion_je_verein where aktion_id = ${aktion} and verein_id = ${verein}`;
  const av = vorhanden?.id ?? (await legeAktionJeVereinAn(db.sql, aktion, verein));
  const email = o.fan?.email ?? o.email ?? `frist-${naechste()}@beispiel.invalid`;
  const fan =
    o.fan?.id ??
    (
      await db.sql`
        insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
        values (${verein}, 'Erika', 'Frist', ${email}, ${email}) returning id`
    )[0].id;
  const bestaetigt = o.bestaetigt ?? true;
  const angemeldet = new Date(Date.now() - (o.angemeldetVorTagen ?? 40) * TAG);
  const [{ id: teilnahme }] = await db.sql`
    insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id, fan_id, fan_neu, angemeldet_am, bestaetigt_am,
                           pruef_domain, pruef_wegwerf, pruef_ip_wert)
    values (${av}, ${aktion}, ${verein}, ${fan}, true, ${angemeldet}, ${bestaetigt ? angemeldet : null},
            'beispiel.invalid', false, 'test-ip-wert')
    returning id`;
  const pruefwert = adressPruefwert(S, aktion, email);
  if (bestaetigt) {
    await db.sql`insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id) values (${aktion}, ${pruefwert}, ${teilnahme})`;
  }
  const ereignis = async (text: string, art: string, zeitpunkt: Date) => {
    await db.sql`
      insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert, zeitpunkt)
      values (${verein}, ${fan}, ${teilnahme}, ${text}, ${art}, ${pruefwert}, ${zeitpunkt})`;
  };
  await ereignis(basis.texte.datenschutz, "erteilt", angemeldet);
  if (bestaetigt) await ereignis(basis.texte.datenschutz, "bestaetigt", angemeldet);
  const werbung = o.werbung ?? "keine";
  if (werbung !== "keine") {
    await ereignis(basis.texte.werbung, "erteilt", angemeldet);
    await ereignis(basis.texte.werbung, "bestaetigt", angemeldet);
    if (werbung === "widerrufen") await ereignis(basis.texte.werbung, "widerrufen", new Date(angemeldet.getTime() + TAG));
  }
  await db.sql`insert into link_token (pruefwert, zweck, verein_id, fan_id)
               values (${randomBytes(32).toString("hex")}, 'loeschen', ${verein}, ${fan})`;
  return { verein, fan, teilnahme, email };
}

async function gibtFan(fan: string): Promise<boolean> {
  return (await db.sql`select 1 from fan where id = ${fan}`).length === 1;
}
async function teilnahme(id: string) {
  const [t] = await db.sql`
    select fan_id, bestaetigt_am, fan_neu, pruef_domain, pruef_wegwerf, pruef_ip_wert from teilnahme where id = ${id}`;
  return t;
}
async function ereignisseZu(teilnahmeId: string) {
  return db.sql`select fan_id, adress_pruefwert from einwilligung_ereignis where teilnahme_id = ${teilnahmeId}`;
}

describe("Frist für unbestätigte Anmeldungen", () => {
  it("löscht die Teilnahme nach der Frist samt Nachweisen, Links und dem nur dafür angelegten Fan", async () => {
    const s = await seiteMit(db, basis);
    const alt = `alt-${naechste()}@beispiel.invalid`;
    const neu = `neu-${naechste()}@beispiel.invalid`;
    await melde(db, s, { email: alt }, false);
    await melde(db, s, { email: neu }, false);
    await db.sql`
      update teilnahme t set angemeldet_am = now() - interval '8 days'
      from fan f where f.id = t.fan_id and f.email_normalisiert = ${alt}`;

    await fristenAbarbeiten(abh(db));

    expect(await db.sql`select 1 from fan where email_normalisiert = ${alt}`).toHaveLength(0);
    const rest = await db.sql`
      select t.id from teilnahme t join fan f on f.id = t.fan_id where f.email_normalisiert = ${neu}`;
    expect(rest).toHaveLength(1);
    expect(await db.sql`select 1 from teilnahme where verein_id = ${s.verein}`).toHaveLength(1);
    expect(
      await db.sql`select 1 from einwilligung_ereignis e where e.verein_id = ${s.verein} and e.teilnahme_id <> ${rest[0].id}`,
    ).toHaveLength(0);
    expect(
      await db.sql`select 1 from link_token l join fan f on f.id = l.fan_id where f.email_normalisiert = ${alt}`,
    ).toHaveLength(0);
  });

  it("beginnt die Frist mit einer erneuten Anmeldung neu", async () => {
    const s = await seiteMit(db, basis);
    const adresse = `erneut-${naechste()}@beispiel.invalid`;
    await melde(db, s, { email: adresse }, false);
    await db.sql`
      update teilnahme t set angemeldet_am = now() - interval '8 days'
      from fan f where f.id = t.fan_id and f.email_normalisiert = ${adresse}`;
    await anmelden(abh(db), eingabe(s.kennung, { email: adresse }));
    await fristenAbarbeiten(abh(db));
    expect(
      await db.sql`select 1 from teilnahme t join fan f on f.id = t.fan_id where f.email_normalisiert = ${adresse}`,
    ).toHaveLength(1);
  });

  it("löscht sie auch nach Ende plus Nachfrist, wenn die eigene Frist noch liefe", async () => {
    const vorbei = await fanMitTeilnahme(await aktionBeendetVor(3), { bestaetigt: false, angemeldetVorTagen: 4 });
    const inNachfrist = await fanMitTeilnahme(await aktionBeendetVor(1), { bestaetigt: false, angemeldetVorTagen: 2 });
    await fristenAbarbeiten(abh(db));
    expect(await teilnahme(vorbei.teilnahme)).toBeUndefined();
    expect(await gibtFan(vorbei.fan)).toBe(false);
    expect(await teilnahme(inNachfrist.teilnahme)).toBeDefined();
    expect(await gibtFan(inNachfrist.fan)).toBe(true);
  });

  it("lässt einen Fan stehen, der noch eine andere Teilnahme hat", async () => {
    const laufend = await aktionBeendetVor(-10);
    const daten = await fanMitTeilnahme(laufend, { angemeldetVorTagen: 2 });
    const zweite = await aktionBeendetVor(-10);
    const offen = await fanMitTeilnahme(zweite, {
      verein: daten.verein,
      fan: { id: daten.fan, email: daten.email },
      bestaetigt: false,
      angemeldetVorTagen: 8,
    });
    await fristenAbarbeiten(abh(db));
    expect(await teilnahme(offen.teilnahme)).toBeUndefined();
    expect(await gibtFan(daten.fan)).toBe(true);
    expect((await teilnahme(daten.teilnahme))?.fan_id).toBe(daten.fan);
  });
});

describe("Löschfrist für Fans ohne Werbe-Einwilligung [P9]", () => {
  // Die Löschfrist ist nie kürzer als die Prüffrist (Plan 4b, Abschnitt 1, [H1]). Damit die
  // Nachweise hier noch zu sehen sind, läuft nur der Teil fans, nicht danach der Teil pruefung.
  const fristen = { pruefFristTage: 30, loeschfristOhneWerbungTage: 30 };
  const nurFans = () => imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('fans')`);

  it("entfernt Name und Adresse nach der Frist, Teilnahme und Nachweis mit Prüfwert bleiben", async () => {
    const aktion = await aktionBeendetVor(31, fristen);
    const ohne = await fanMitTeilnahme(aktion, { werbung: "keine" });
    const abgemeldet = await fanMitTeilnahme(aktion, { werbung: "widerrufen" });
    await nurFans();
    for (const d of [ohne, abgemeldet]) {
      expect(await gibtFan(d.fan)).toBe(false);
      const t = await teilnahme(d.teilnahme);
      expect(t.fan_id).toBeNull();
      expect(t.bestaetigt_am).not.toBeNull();
      expect(t.pruef_domain).toBeNull();
      const e = await ereignisseZu(d.teilnahme);
      expect(e.length).toBeGreaterThan(0);
      for (const z of e) {
        expect(z.fan_id).toBeNull();
        expect(z.adress_pruefwert).toBe(adressPruefwert(S, aktion, d.email));
      }
    }
  });

  it("lässt Fans mit geltender Werbe-Einwilligung und Fans vor Ablauf der Frist stehen", async () => {
    const vorbei = await aktionBeendetVor(31, fristen);
    const mitWerbung = await fanMitTeilnahme(vorbei, { werbung: "aktiv" });
    const nochNicht = await fanMitTeilnahme(await aktionBeendetVor(29, fristen), { werbung: "keine" });
    // Eine Teilnahme ist vorbei, eine andere Aktion beim selben Verein läuft noch.
    const teils = await fanMitTeilnahme(vorbei, { werbung: "keine" });
    await fanMitTeilnahme(await aktionBeendetVor(-5, fristen), {
      verein: teils.verein,
      fan: { id: teils.fan, email: teils.email },
      angemeldetVorTagen: 1,
    });
    await nurFans();
    expect(await gibtFan(mitWerbung.fan)).toBe(true);
    expect(await gibtFan(nochNicht.fan)).toBe(true);
    expect(await gibtFan(teils.fan)).toBe(true);
  });
});

describe("Prüffrist", () => {
  it("löscht danach Prüfwerte der Adressen, Prüfmerkmale und die Nachweise gelöschter Fans", async () => {
    const aktion = await aktionBeendetVor(15, { pruefFristTage: 14, loeschfristOhneWerbungTage: 30 });
    const bleibt = await fanMitTeilnahme(aktion, { werbung: "aktiv" });
    const geloescht = await fanMitTeilnahme(aktion);
    await db.sql`
      update einwilligung_ereignis set fan_id = null where fan_id = ${geloescht.fan}`;
    await db.sql`delete from fan where id = ${geloescht.fan}`;
    const anzahlVorher = (await db.sql`select 1 from teilnahme where aktion_id = ${aktion}`).length;

    await fristenAbarbeiten(abh(db));

    expect(await db.sql`select 1 from adress_pruefwert where aktion_id = ${aktion}`).toHaveLength(0);
    for (const d of [bleibt, geloescht]) {
      const t = await teilnahme(d.teilnahme);
      expect(t.bestaetigt_am).not.toBeNull();
      expect([t.pruef_domain, t.pruef_wegwerf, t.pruef_ip_wert, t.fan_neu]).toEqual([null, null, null, null]);
    }
    // Der Zähler bleibt: Alle Teilnahmen sind noch da.
    expect(await db.sql`select 1 from teilnahme where aktion_id = ${aktion}`).toHaveLength(anzahlVorher);
    expect(await ereignisseZu(geloescht.teilnahme)).toHaveLength(0);
    // Der Nachweis eines eingetragenen Fans bleibt.
    expect((await ereignisseZu(bleibt.teilnahme)).length).toBeGreaterThan(0);
    expect(await gibtFan(bleibt.fan)).toBe(true);
  });

  // Dass die Prüffrist erst nach Ende plus Nachfrist endet, sichert seit Plan 4b die CHECK-Bedingung
  // auf aktion [H1]; getrennt prüfen lässt sich der Fall Nachfrist nicht mehr.
  it("wartet die Prüffrist ab (Regel 15)", async () => {
    const nochNicht = await fanMitTeilnahme(await aktionBeendetVor(13, { pruefFristTage: 14 }), { werbung: "aktiv" });
    // Kürzeste erlaubte Prüffrist bei 48 Stunden Nachfrist: 3 Tage (Prüffrist × 24 > Nachfrist + 1).
    const inNachfrist = await fanMitTeilnahme(
      await aktionBeendetVor(1, { pruefFristTage: 3, nachfristStunden: 48 }),
      { werbung: "aktiv" },
    );
    await fristenAbarbeiten(abh(db));
    for (const d of [nochNicht, inNachfrist]) {
      expect(await db.sql`select 1 from adress_pruefwert where teilnahme_id = ${d.teilnahme}`).toHaveLength(1);
      expect((await teilnahme(d.teilnahme)).pruef_domain).toBe("beispiel.invalid");
    }
  });
});

describe("Prüffrist ohne Abrechnung (Plan 4b, C1b)", () => {
  it("löscht die Prüfmerkmale erst, wenn die Aktion eine Abrechnung hat", async () => {
    const aktion = await aktionBeendetVor(15, { pruefFristTage: 14, loeschfristOhneWerbungTage: 30 });
    const d = await fanMitTeilnahme(aktion, { werbung: "aktiv" });
    // Nachweis eines gelöschten Fans: die dritte Löschstelle des Teils pruefung.
    const geloescht = await fanMitTeilnahme(aktion);
    await db.sql`update einwilligung_ereignis set fan_id = null where fan_id = ${geloescht.fan}`;
    await db.sql`delete from fan where id = ${geloescht.fan}`;
    const nurPruefung = () => imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('pruefung')`);
    await nurPruefung();
    expect(await db.sql`select 1 from adress_pruefwert where teilnahme_id = ${d.teilnahme}`).toHaveLength(1);
    expect((await teilnahme(d.teilnahme)).pruef_domain).toBe("beispiel.invalid");
    expect((await ereignisseZu(geloescht.teilnahme)).length).toBeGreaterThan(0);
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    await nurPruefung();
    expect(await db.sql`select 1 from adress_pruefwert where teilnahme_id = ${d.teilnahme}`).toHaveLength(0);
    expect((await teilnahme(d.teilnahme)).pruef_domain).toBeNull();
    expect(await ereignisseZu(geloescht.teilnahme)).toHaveLength(0);
    expect((await ereignisseZu(d.teilnahme)).length).toBeGreaterThan(0);
  });
});

describe("Gleichzeitig mit Löschen", () => {
  it("verklemmt sich nicht mit einer Löschung über mehrere Vereine", async () => {
    // Zwei Fans derselben Adresse: einer fällig für die Löschfrist, einer mit abgelaufener
    // unbestätigter Teilnahme. Fristen und Löschen laufen gleichzeitig, mehrmals.
    for (let runde = 0; runde < 5; runde++) {
      const email = `gleichzeitig-${naechste()}@beispiel.invalid`;
      const alt = await fanMitTeilnahme(await aktionBeendetVor(31, { pruefFristTage: 30, loeschfristOhneWerbungTage: 30 }), { email });
      const offen = await fanMitTeilnahme(await aktionBeendetVor(-10), { email, bestaetigt: false, angemeldetVorTagen: 8 });
      // Löschlink mit bekanntem Token für den zweiten Fan.
      const klartext = randomBytes(32).toString("base64url");
      await db.sql`insert into link_token (pruefwert, zweck, verein_id, fan_id)
                   values (${tokenPruefwert(S, klartext)}, 'loeschen', ${offen.verein}, ${offen.fan})`;
      const ergebnisse = await Promise.allSettled([fristenAbarbeiten(abh(db)), loeschen(abh(db), klartext)]);
      for (const e of ergebnisse) expect(e.status).toBe("fulfilled");
      expect(await gibtFan(alt.fan)).toBe(false);
      expect(await gibtFan(offen.fan)).toBe(false);
    }
  });
});

describe("Zähler der Ratenbegrenzung [P10]", () => {
  it("löscht Zähler nach der Löschfrist", async () => {
    const alt = randomBytes(32).toString("hex");
    const neu = randomBytes(32).toString("hex");
    await db.sql`
      insert into anfrage_zaehler (art, schluessel, fenster_beginn, anzahl) values
        ('ip', ${alt}, now() - interval '25 hours', 1),
        ('ip', ${neu}, now() - interval '1 hour', 1)`;
    await fristenAbarbeiten(abh(db));
    expect(await db.sql`select 1 from anfrage_zaehler where schluessel = ${alt}`).toHaveLength(0);
    expect(await db.sql`select 1 from anfrage_zaehler where schluessel = ${neu}`).toHaveLength(1);
  });
});

describe("Bericht", () => {
  it("enthält nur Zahlen und ist beim zweiten Lauf leer", async () => {
    await fanMitTeilnahme(await aktionBeendetVor(3), { bestaetigt: false, angemeldetVorTagen: 4 });
    const erster = await fristenAbarbeiten(abh(db));
    for (const wert of Object.values(erster)) expect(typeof wert).toBe("number");
    expect(erster.unbestaetigteTeilnahmen).toBeGreaterThan(0);
    const zweiter = await fristenAbarbeiten(abh(db));
    expect(Object.values(zweiter).every((w) => w === 0)).toBe(true);
  });

  it("kennt nur die vorgesehenen Teile", async () => {
    await expect(
      db.appSql.begin(async (tx) => {
        await tx.unsafe("set local role fristen_zugang");
        return tx`select intern.fristen('alles')`;
      }),
    ).rejects.toThrow(/Unbekannter Teil/);
  });

  it("läuft auch in Produktion, denn Löschen nach Frist ist Pflicht", async () => {
    const r = await fristenAbarbeiten(abh(db, "produktion"));
    expect(typeof r.fans).toBe("number");
  });
});
