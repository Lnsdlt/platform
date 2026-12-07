import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betreiberSitzungPruefwert, sponsorLinkPruefwert } from "@/lib/betrieb/zugang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imBetreiberzugang, imFristenzugang, imZugang, SPONSORROLLE } from "./vereinsvorgang";

// Freigabe durch den Sponsor in der Datenbank (Plan 4a, Abschnitt 5, Zeile D1): Tabellen und ihr
// Schutz, Anfragen, Widerrufen, Freigeben, Prüfwert des Stands, Gleichzeitigkeit, Fristen,
// Auskunft und Entfernen des Namens. Die Seite für den Sponsor folgt in D1b. Erfundene Daten
// (Regel 2).

const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const TAG = 24 * 3600 * 1000;
const FS = 1;
const FM = 1;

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

function warte(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function warteAufSperren(anzahl: number): Promise<void> {
  for (let i = 0; i < 150; i++) {
    const [{ n }] = await db.sql`
      select count(*)::int as n from pg_stat_activity
      where datname = ${db.name} and wait_event_type = 'Lock'`;
    if (n >= anzahl) return;
    await warte(20);
  }
  throw new Error(`Weniger als ${anzahl} Verbindungen warten auf eine Sperre.`);
}

async function betreiber(art: "sitzung" | "vorsitzung" = "sitzung") {
  const mail = `betrieb-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, ${art}, now() + interval '1 hour')`;
  return { id: id as string, pw: betreiberSitzungPruefwert(BS, token), adressen: [mail] };
}
type Betreiber = Awaited<ReturnType<typeof betreiber>>;

let B: Betreiber;
beforeAll(async () => {
  B = await betreiber();
});

async function huelle(name: string, ...rest: unknown[]) {
  return huelleAls(B, name, ...rest);
}

async function huelleAls(b: Betreiber, name: string, ...rest: unknown[]) {
  return imBetreiberzugang(db.appSql, async (tx) => {
    const werte = [b.pw, b.adressen, ...rest] as never[];
    const platz = werte.map((_, i) => `$${i + 1}`).join(", ");
    const [{ x }] = await tx.unsafe(`select intern.${name}(${platz}) as x`, werte);
    return x as Record<string, unknown> | null;
  });
}

async function entwurf(e: { ende?: Date; verlosung?: boolean } = {}): Promise<string> {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`),
    texte,
    verlosung: e.verlosung,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: e.ende ?? new Date(Date.now() + 35 * TAG),
    freischalten: false,
  });
}

/** Fragt an und gibt das Token des Links zurück. */
async function anfragen(aktionId: string, name = "Erika Beispiel", mail = "erika@sponsor.invalid") {
  const token = neuesToken();
  const x = await huelle("betreiber_freigabe_anfragen", aktionId, name, mail, sponsorLinkPruefwert(BS, token));
  return { token, anfrageId: x!.anfrage_id as string, x: x! };
}

async function stand(aktionId: string, fs = FS, fm = FM): Promise<string> {
  const [{ s }] = await db.sql`select intern.aktion_stand(${aktionId}, ${fs}, ${fm}) ->> 'pruefwert' as s`;
  return s as string;
}

async function freigeben(token: string, pruefwert: string, name = "Erika Beispiel", sql = db.appSql) {
  return imZugang(sql, SPONSORROLLE, async (tx) => {
    const [{ x }] = await tx`
      select intern.sponsor_freigeben(${sponsorLinkPruefwert(BS, token)}, ${name}, ${pruefwert}, ${FS}, ${FM}) as x`;
    return x as { freigabe_id: string };
  });
}

async function fehlercode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (fehler) {
    return String((fehler as { code?: unknown }).code);
  }
  return "kein Fehler";
}

async function anfrage(id: string) {
  const [z] = await db.sql`select * from sponsor_freigabe_anfrage where id = ${id}`;
  return z;
}

describe("Datenschutzhinweis für den Sponsor", () => {
  it("hat Version 1 als Entwurf und ist unveränderlich", async () => {
    const [h] = await db.sql`select version, text from datenschutzhinweis_sponsor`;
    expect(h.version).toBe(1);
    expect(h.text).toMatch(/^ENTWURF, nicht rechtsgeprüft\./);
    expect(await fehlercode(db.sql`update datenschutzhinweis_sponsor set text = 'anders'`)).toBe("23001");
    expect(await fehlercode(db.sql`delete from datenschutzhinweis_sponsor`)).toBe("23001");
    expect(await fehlercode(db.sql`truncate datenschutzhinweis_sponsor cascade`)).toBe("23001");
  });
});

describe("Freigabe anfragen", () => {
  it("legt eine Anfrage an, liefert Mail-Daten mit Hinweis und schreibt das Protokoll", async () => {
    const aktion = await entwurf();
    const { anfrageId, x } = await anfragen(aktion);
    expect(Object.keys(x).sort()).toEqual(
      ["aktion", "anfrage_id", "email", "gueltig_bis", "hinweis_text", "hinweis_version", "name", "sponsor"].sort(),
    );
    expect(x.email).toBe("erika@sponsor.invalid");
    expect(x.hinweis_version).toBe(1);
    const a = await anfrage(anfrageId);
    expect(a.aktion_id).toBe(aktion);
    // 14 Tage aus betrieb_einstellung (Testwert).
    const tage = (new Date(a.gueltig_bis).getTime() - new Date(a.erstellt_am).getTime()) / TAG;
    expect(Math.round(tage)).toBe(14);
    const p = await db.sql`select handlung, objekte from betreiber_protokoll where objekte @> ${[anfrageId]}::uuid[]`;
    expect(p.map((z) => ({ ...z }))).toEqual([{ handlung: "freigabe_angefragt", objekte: [aktion, anfrageId] }]);
  });

  it("gibt ohne gültige Sitzung null zurück und legt nichts an", async () => {
    const aktion = await entwurf();
    const x = await imBetreiberzugang(db.appSql, async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_freigabe_anfragen('falsch', ${B.adressen}, ${aktion}, 'Erika', 'e@sponsor.invalid', 'pw') as x`;
      return x;
    });
    expect(x).toBeNull();
    const [{ n }] = await db.sql`select count(*)::int as n from sponsor_freigabe_anfrage where aktion_id = ${aktion}`;
    expect(n).toBe(0);
  });

  it("widerruft eine offene ältere Anfrage und entfernt dort Name und Mail", async () => {
    const aktion = await entwurf();
    const alt = await anfragen(aktion);
    const neu = await anfragen(aktion);
    const a = await anfrage(alt.anfrageId);
    expect(a.widerrufen_am).not.toBeNull();
    expect([a.name, a.mail]).toEqual([null, null]);
    expect((await anfrage(neu.anfrageId)).widerrufen_am).toBeNull();
    expect(await fehlercode(freigeben(alt.token, await stand(aktion)))).toBe("HTF21");
  });

  it("gibt es nur im Entwurf, vor dem Ende und mit allen Werten", async () => {
    const frei = await legeAktionAn(db.sql, { sponsorId: await legeSponsorAn(db.sql, "Sponsor frei"), texte });
    expect(await fehlercode(anfragen(frei))).toBe("HTF15");
    const vorbei = await legeAktionAn(db.sql, {
      sponsorId: await legeSponsorAn(db.sql, "Sponsor vorbei"),
      texte,
      beginn: new Date(Date.now() - 30 * TAG),
      ende: new Date(Date.now() - TAG),
      freischalten: false,
    });
    expect(await fehlercode(anfragen(vorbei))).toBe("HTF16");
    // Absicherung für alte Daten: Aktion ohne Geld-Zeile über den Verwaltungszugang.
    const ohneGeld = await entwurf();
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${ohneGeld}`;
    expect(await fehlercode(anfragen(ohneGeld))).toBe("HTF03");
    expect(await fehlercode(db.sql`select intern.aktion_stand(${ohneGeld}, 1, 1)`)).toBe("HTF03");
    expect(await fehlercode(anfragen("00000000-0000-4000-8000-000000000000"))).toBe("HTF01");
  });

  it("nach einer abgelaufenen und von den Fristen geleerten Anfrage gehen Widerrufen und eine neue Anfrage", async () => {
    const abgelaufen = async (aktion: string) => {
      const [{ id }] = await db.sql`
        insert into sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, erstellt_am, gueltig_bis, hinweis_version)
        values (${aktion}, 'Erika', 'e@sponsor.invalid', ${sponsorLinkPruefwert(BS, neuesToken())},
          now() - interval '15 days', now() - interval '1 day', 1)
        returning id`;
      return id as string;
    };
    const lauf = () => imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('sponsor')`);
    // Widerrufen einer geleerten Anfrage.
    const a = await entwurf();
    const alt = await abgelaufen(a);
    await lauf();
    expect((await anfrage(alt)).name).toBeNull();
    expect(await huelle("betreiber_freigabe_widerrufen", alt)).toEqual({ widerrufen: true });
    // Neue Anfrage widerruft die geleerte, ohne vorherigen Widerruf.
    const b = await entwurf();
    const alt2 = await abgelaufen(b);
    await lauf();
    const neu = await anfragen(b);
    expect((await anfrage(alt2)).widerrufen_am).not.toBeNull();
    await freigeben(neu.token, await stand(b));
  });

  it("die Hüllen verlangen den zweiten Faktor: mit Vorsitzung geschieht nichts", async () => {
    const aktion = await entwurf();
    const vor = await betreiber("vorsitzung");
    const { anfrageId, token } = await anfragen(aktion);
    const { freigabe_id } = await freigeben(token, await stand(aktion));
    const vorher = (await db.sql`select count(*)::int as n from betreiber_protokoll`)[0].n;
    expect(await huelleAls(vor, "betreiber_freigabe_anfragen", aktion, "Erika", "e@sponsor.invalid", "pw-vor")).toBeNull();
    expect(await huelleAls(vor, "betreiber_freigabe_widerrufen", anfrageId)).toBeNull();
    expect(await huelleAls(vor, "betreiber_freigabe_name_entfernen", freigabe_id)).toBeNull();
    expect(await huelleAls(vor, "betreiber_freigabe_auskunft", anfrageId)).toBeNull();
    expect(await huelleAls(vor, "betreiber_freigaben", aktion, FS, FM)).toBeNull();
    expect((await db.sql`select count(*)::int as n from betreiber_protokoll`)[0].n).toBe(vorher);
    expect((await db.sql`select name from sponsor_freigabe where id = ${freigabe_id}`)[0].name).toBe("Erika Beispiel");
  });

  it("zwei gleichzeitige Anfragen laufen nacheinander, danach ist genau eine offen", async () => {
    const aktion = await entwurf();
    await Promise.all([anfragen(aktion), anfragen(aktion)]);
    const [{ n }] = await db.sql`
      select count(*)::int as n from sponsor_freigabe_anfrage
      where aktion_id = ${aktion} and verbraucht_am is null and widerrufen_am is null`;
    expect(n).toBe(1);
  });

  it("prüft Name und Mail in der Tabelle", async () => {
    const aktion = await entwurf();
    for (const [name, mail] of [
      ["", "e@sponsor.invalid"],
      [" Erika", "e@sponsor.invalid"],
      ["Erika\u0007", "e@sponsor.invalid"],
      ["x".repeat(201), "e@sponsor.invalid"],
      ["Erika", "keine-adresse"],
    ]) {
      expect(await fehlercode(anfragen(aktion, name, mail))).toBe("23514");
    }
  });
});

describe("Schutz der Tabellen", () => {
  it("Anfrage: nur verbrauchen, widerrufen und Name und Mail entfernen", async () => {
    const aktion = await entwurf();
    const { anfrageId } = await anfragen(aktion);
    for (const satz of [
      db.sql`update sponsor_freigabe_anfrage set gueltig_bis = gueltig_bis + interval '1 day' where id = ${anfrageId}`,
      db.sql`update sponsor_freigabe_anfrage set name = 'Andere Person' where id = ${anfrageId}`,
      db.sql`update sponsor_freigabe_anfrage set pruefwert = 'anders' where id = ${anfrageId}`,
      db.sql`delete from sponsor_freigabe_anfrage where id = ${anfrageId}`,
      db.sql`truncate sponsor_freigabe_anfrage cascade`,
    ]) {
      expect(await fehlercode(satz)).toBe("23001");
    }
    // Name ohne Mail zu entfernen verletzt die Prüfregel.
    expect(await fehlercode(db.sql`update sponsor_freigabe_anfrage set name = null where id = ${anfrageId}`)).toBe("23514");
    await db.sql`update sponsor_freigabe_anfrage set widerrufen_am = now(), name = null, mail = null
      where id = ${anfrageId}`;
    expect(await fehlercode(db.sql`update sponsor_freigabe_anfrage set widerrufen_am = now() where id = ${anfrageId}`)).toBe("23001");
    expect(await fehlercode(db.sql`update sponsor_freigabe_anfrage set verbraucht_am = now() where id = ${anfrageId}`)).toBe("23514");
  });

  it("Freigabe und ihre Vorlagen: nur anfügen, nur der Name wird entfernt", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const { freigabe_id: f } = await freigeben(token, await stand(aktion));
    for (const satz of [
      db.sql`update sponsor_freigabe set stand_pruefwert = ${"0".repeat(64)} where id = ${f}`,
      db.sql`update sponsor_freigabe set name = 'Andere Person' where id = ${f}`,
      db.sql`update sponsor_freigabe set zeitpunkt = now() where id = ${f}`,
      db.sql`delete from sponsor_freigabe where id = ${f}`,
      db.sql`truncate sponsor_freigabe cascade`,
      db.sql`update freigabe_vorlage set tonlage = 'locker' where freigabe_id = ${f}`,
      db.sql`delete from freigabe_vorlage where freigabe_id = ${f}`,
      db.sql`truncate freigabe_vorlage`,
    ]) {
      expect(await fehlercode(satz)).toBe("23001");
    }
    await db.sql`update sponsor_freigabe set name = null, name_entfernt_am = now() where id = ${f}`;
    expect(await fehlercode(db.sql`update sponsor_freigabe set name_entfernt_am = now() where id = ${f}`)).toBe("23001");
  });

  it("sponsor_freigabe_id setzt nur das Freischalten, und nur mit einer Freigabe derselben Aktion", async () => {
    const a = await entwurf();
    const b = await entwurf();
    const fa = (await freigeben((await anfragen(a)).token, await stand(a))).freigabe_id;
    const fb = (await freigeben((await anfragen(b)).token, await stand(b))).freigabe_id;
    expect(await fehlercode(db.sql`update aktion set sponsor_freigabe_id = ${fa} where id = ${a}`)).toBe("23001");
    const mitFreischaltung = (id: string, f: string) =>
      db.sql.begin(async (tx) => {
        await tx`select set_config('hometurf.freischaltung', 'an', true)`;
        await tx`update aktion set sponsor_freigabe_id = ${f} where id = ${id}`;
      });
    expect(await fehlercode(mitFreischaltung(a, fb))).toBe("23503");
    await mitFreischaltung(a, fa);
    const [{ s }] = await db.sql`select sponsor_freigabe_id as s from aktion where id = ${a}`;
    expect(s).toBe(fa);
  });
});

describe("Freigeben", () => {
  it("speichert Name, Stand, Fassungen, Hinweis und die Vorlagen aus demselben Stand", async () => {
    const aktion = await entwurf();
    const { token, anfrageId } = await anfragen(aktion);
    const pw = await stand(aktion);
    const { freigabe_id } = await freigeben(token, pw, "  Erika Beispiel  ".trim());
    const [f] = await db.sql`select * from sponsor_freigabe where id = ${freigabe_id}`;
    expect({ ...f, id: undefined, zeitpunkt: undefined }).toEqual({
      id: undefined,
      zeitpunkt: undefined,
      aktion_id: aktion,
      anfrage_id: anfrageId,
      name: "Erika Beispiel",
      name_entfernt_am: null,
      stand_pruefwert: pw,
      fassung_seite: FS,
      fassung_material: FM,
      datenschutzhinweis_version: 1,
    });
    // Die Version stammt aus der Anfrage, also aus der Mail.
    expect((await anfrage(anfrageId)).hinweis_version).toBe(1);
    const vorlagen = await db.sql`
      select fv.vorlage_id, v.kanal, v.tonlage from freigabe_vorlage fv join vorlage v on v.id = fv.vorlage_id
      where fv.freigabe_id = ${freigabe_id} order by v.kanal, v.tonlage`;
    const [{ erwartet }] = await db.sql`select intern.aktion_stand(${aktion}, ${FS}, ${FM}) -> 'vorlagen' as erwartet`;
    expect(vorlagen.map((v) => v.vorlage_id)).toEqual((erwartet as { vorlage_id: string }[]).map((v) => v.vorlage_id));
    expect(vorlagen).toHaveLength(6);
    // Link verbraucht, Name und Mail der Anfrage entfernt.
    const a = await anfrage(anfrageId);
    expect(a.verbraucht_am).not.toBeNull();
    expect([a.name, a.mail]).toEqual([null, null]);
    expect(await fehlercode(freigeben(token, pw))).toBe("HTF21");
  });

  it("gibt es nur im Entwurf: eine noch offene Anfrage zu einer freigeschalteten Aktion gibt HTF15", async () => {
    // Freischalten widerruft offene Anfragen. Hier setzt der Verwaltungszugang den Status direkt,
    // damit die Anfrage offen bleibt und die Prüfung auf den Entwurf greift.
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    await db.sql.begin(async (tx) => {
      await tx`select set_config('hometurf.freischaltung', 'an', true)`;
      await tx`update aktion set status = 'freigeschaltet' where id = ${aktion}`;
    });
    expect(await fehlercode(freigeben(token, pw))).toBe("HTF15");
  });

  it("lehnt unbekannte, widerrufene und abgelaufene Links ab", async () => {
    const aktion = await entwurf();
    const pw = await stand(aktion);
    expect(await fehlercode(freigeben(neuesToken(), pw))).toBe("HTF21");
    const w = await anfragen(aktion);
    await huelle("betreiber_freigabe_widerrufen", w.anfrageId);
    expect(await fehlercode(freigeben(w.token, pw))).toBe("HTF21");
    const token = neuesToken();
    await db.sql`
      insert into sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, erstellt_am, gueltig_bis, hinweis_version)
      values (${aktion}, 'Erika', 'e@sponsor.invalid', ${sponsorLinkPruefwert(BS, token)}, now() - interval '15 days',
        now() - interval '1 day', 1)`;
    expect(await fehlercode(freigeben(token, pw))).toBe("HTF21");
  });

  it("lehnt einen geänderten Stand ab: Geld, Sponsorname, Titel und neue Vorlage mit gleichem Text", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    expect(await fehlercode(freigeben(token, "0".repeat(64)))).toBe("HTF22");
    await db.sql`update aktion_geld_je_teilnahme set obergrenze_cent = obergrenze_cent + 1 where aktion_id = ${aktion}`;
    expect(await fehlercode(freigeben(token, pw))).toBe("HTF22");
    const pw2 = await stand(aktion);
    await db.sql`update sponsor set name = name || ' neu' where id = (select sponsor_id from aktion where id = ${aktion})`;
    expect(await fehlercode(freigeben(token, pw2))).toBe("HTF22");
    const pw3 = await stand(aktion);
    await db.sql`update aktion set titel = titel || ' neu' where id = ${aktion}`;
    expect(await fehlercode(freigeben(token, pw3))).toBe("HTF22");
    const pw4 = await stand(aktion);
    await db.sql`
      insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
      select kampagnentyp, kanal, tonlage, version + 1, rahmentext from vorlage
      where kanal = 'aushang' and tonlage = 'sachlich' order by version desc limit 1`;
    expect(await stand(aktion)).not.toBe(pw4);
    expect(await fehlercode(freigeben(token, pw4))).toBe("HTF22");
    // Der Link bleibt bis zum Erfolg gültig.
    await freigeben(token, await stand(aktion));
  });

  it("ein Token von Aktion A gibt mit dem Stand von Aktion B nichts frei", async () => {
    const a = await entwurf();
    const b = await entwurf();
    const { token } = await anfragen(a);
    expect(await fehlercode(freigeben(token, await stand(b)))).toBe("HTF22");
    const [{ n }] = await db.sql`select count(*)::int as n from sponsor_freigabe where aktion_id in (${a}, ${b})`;
    expect(n).toBe(0);
  });

  it("gibt es nur im Entwurf: Das Freischalten widerruft offene Anfragen", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    await freischaltenFuerTests(db.sql, aktion);
    expect(await fehlercode(freigeben(token, pw))).toBe("HTF21");
  });

  it("prüft den eingetippten Namen", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    for (const name of ["", " Erika", "Erika\u0007", "Erika\u200b", "Erika\u202e", "x".repeat(201)]) {
      expect(await fehlercode(freigeben(token, pw, name))).toBe("23514");
    }
  });

  it("zweimal gleichzeitig ergibt genau eine Freigabe", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    const ergebnisse = await Promise.allSettled([freigeben(token, pw), freigeben(token, pw)]);
    expect(ergebnisse.filter((e) => e.status === "fulfilled")).toHaveLength(1);
    const abgelehnt = ergebnisse.find((e) => e.status === "rejected") as PromiseRejectedResult;
    expect((abgelehnt.reason as { code: string }).code).toBe("HTF21");
    const [{ n }] = await db.sql`select count(*)::int as n from sponsor_freigabe where aktion_id = ${aktion}`;
    expect(n).toBe(1);
  });

  it("gleichzeitig mit einer Änderung der Geld-Zeile: ohne Deadlock und ohne veralteten Stand", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    // Die Änderung hält die Geld-Zeile, das Freigeben wartet und sieht danach den neuen Stand.
    const aenderung = db.sql.begin(async (tx) => {
      await tx`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktion}`;
      await warteAufSperren(1);
    });
    await warte(50);
    const f = fehlercode(freigeben(token, pw));
    await aenderung;
    expect(await f).toBe("HTF22");
  });

  it("gleichzeitig mit einer Änderung des Sponsornamens: ohne Deadlock und ohne veralteten Stand", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    const aenderung = db.sql.begin(async (tx) => {
      await tx`update sponsor set name = name || ' x' where id = (select sponsor_id from aktion where id = ${aktion})`;
      await warteAufSperren(1);
    });
    await warte(50);
    const f = fehlercode(freigeben(token, pw));
    await aenderung;
    expect(await f).toBe("HTF22");
  });

  it("eine Änderung während des Freigebens wartet und sieht danach die Freigabe", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    let f!: Promise<unknown>;
    // Freigeben hält Sponsor, Geld-Zeile und Aktion; die Änderung der Geld-Zeile wartet.
    const freigabe = db.appSql.begin(async (tx) => {
      await tx.unsafe(`set local role ${SPONSORROLLE}`);
      await tx`select intern.sponsor_freigeben(${sponsorLinkPruefwert(BS, token)}, 'Erika', ${pw}, ${FS}, ${FM})`;
      f = db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktion}`.execute();
      await warteAufSperren(1);
    });
    await freigabe;
    await f;
    const [{ passt }] = await db.sql`
      select f.stand_pruefwert = intern.aktion_stand(${aktion}, ${FS}, ${FM}) ->> 'pruefwert' as passt
      from sponsor_freigabe f where f.aktion_id = ${aktion}`;
    // Die Freigabe galt dem Stand vor der Änderung, danach passt sie nicht mehr.
    expect(passt).toBe(false);
  });

  async function speichernMitNeuemSponsor(aktion: string, tx = db.appSql) {
    const neu = await legeSponsorAn(db.sql, `Beispiel Sponsor neu ${++nummer}`);
    const [{ w }] = await db.sql`
      select to_jsonb(a) || jsonb_build_object('sponsor_id', ${neu}::uuid, 'betrag_cent', g.betrag_cent,
        'obergrenze_cent', g.obergrenze_cent) as w
      from aktion a join aktion_geld_je_teilnahme g on g.aktion_id = a.id where a.id = ${aktion}`;
    return { neu, w, tx };
  }

  it("gleichzeitig mit Speichern über die Hülle und Sponsorwechsel: ohne Deadlock, Freigeben sieht den neuen Stand", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    const { neu, w } = await speichernMitNeuemSponsor(aktion);
    let f!: Promise<string>;
    await db.appSql.begin(async (tx) => {
      await tx.unsafe("set local role betreiber_zugang");
      await tx`select intern.betreiber_aktion_speichern(${B.pw}, ${B.adressen}, ${aktion}, ${tx.json(w as never)})`;
      f = fehlercode(freigeben(token, pw));
      await warteAufSperren(1);
    });
    expect(await f).toBe("HTF22");
    expect((await db.sql`select sponsor_id from aktion where id = ${aktion}`)[0].sponsor_id).toBe(neu);
  });

  it("Speichern über die Hülle während des Freigebens wartet und gelingt danach", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    const { neu, w } = await speichernMitNeuemSponsor(aktion);
    let speichern!: Promise<unknown>;
    await db.appSql.begin(async (tx) => {
      await tx.unsafe(`set local role ${SPONSORROLLE}`);
      await tx`select intern.sponsor_freigeben(${sponsorLinkPruefwert(BS, token)}, 'Erika', ${pw}, ${FS}, ${FM})`;
      speichern = huelle("betreiber_aktion_speichern", aktion, w);
      await warteAufSperren(1);
    });
    await speichern;
    expect((await db.sql`select sponsor_id from aktion where id = ${aktion}`)[0].sponsor_id).toBe(neu);
    const [{ passt }] = await db.sql`
      select f.stand_pruefwert = intern.aktion_stand(${aktion}, ${FS}, ${FM}) ->> 'pruefwert' as passt
      from sponsor_freigabe f where f.aktion_id = ${aktion}`;
    expect(passt).toBe(false);
  });

  it("gleichzeitig mit einer neuen Vorlage: Stand und Vorlagen passen zusammen", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const pw = await stand(aktion);
    const neueVorlage = db.sql.begin(async (tx) => {
      await tx`
        insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
        select kampagnentyp, kanal, tonlage, version + 1, rahmentext || ' neu' from vorlage
        where kanal = 'whatsapp' and tonlage = 'locker' order by version desc limit 1`;
      // Freigeben sieht die noch nicht bestätigte Vorlage nicht.
      const { freigabe_id } = await freigeben(token, pw);
      const [{ gleich }] = await db.sql`
        select array_agg(fv.vorlage_id order by fv.kanal, fv.tonlage)
          = array(select (v ->> 'vorlage_id')::uuid from jsonb_array_elements(
              (select intern.aktion_stand(${aktion}, ${FS}, ${FM}) -> 'vorlagen')) v) as gleich
        from freigabe_vorlage fv where fv.freigabe_id = ${freigabe_id}`;
      expect(gleich).toBe(true);
    });
    await neueVorlage;
    const [{ passt }] = await db.sql`
      select f.stand_pruefwert = intern.aktion_stand(${aktion}, ${FS}, ${FM}) ->> 'pruefwert' as passt
      from sponsor_freigabe f where f.aktion_id = ${aktion}`;
    expect(passt).toBe(false);
  });
});

describe("Prüfwert des Stands", () => {
  // Bestandteile und Ausnahmen (Plan 4a, Abschnitt 5). Eine neue Spalte muss einer Liste
  // zugeordnet werden, sonst schlägt der Abgleich fehl.
  const BESTANDTEILE = [
    "sponsor_id", "titel", "kampagnentyp", "beginn", "ende", "nachfrist_stunden", "frist_unbestaetigt_tage",
    "werbe_einwilligung", "altersabfrage", "mindestalter", "verlosung", "verlosung_an_werbung_gekoppelt",
    "text_datenschutz_id", "text_datenschutz_art", "text_werbung_id", "text_werbung_art", "text_verlosung_id",
    "text_verlosung_art", "hoechstzahl_vereine",
    // Plan 4b, H2: stehen in den Teilnahmebedingungen.
    "verlosung_preis", "verlosung_gewinner", "verlosung_antwort_tage",
  ];
  const AUSNAHMEN = [
    "id", "erstellt_am", "status", "region", "sponsor_freigabe_id",
    "pruef_frist_tage", "loeschfrist_ohne_werbung_tage", "frist_freigabe_name_tage",
    // Plan 4b, H2: Löschfrist für gezogene Lose, außerhalb des Stands.
    "frist_gewinner_tage",
  ];
  const GELD_BESTANDTEILE = ["betrag_cent", "obergrenze_cent"];
  const GELD_AUSNAHMEN = ["aktion_id"];

  it("gleicht die Spalten von aktion und aktion_geld_je_teilnahme mit den Listen ab", async () => {
    const spalten = async (t: string) =>
      (await db.sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = ${t}`)
        .map((z) => z.column_name as string)
        .sort();
    expect(await spalten("aktion")).toEqual([...BESTANDTEILE, ...AUSNAHMEN].sort());
    expect(await spalten("aktion_geld_je_teilnahme")).toEqual([...GELD_BESTANDTEILE, ...GELD_AUSNAHMEN].sort());
    // Zeitpunkte stehen in UTC im Stand. Kommt eine neue Spalte mit Zeitpunkt dazu, muss sie
    // ebenso behandelt werden.
    const zeit = await db.sql`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'aktion' and data_type like 'timestamp%' order by column_name`;
    expect(zeit.map((z) => z.column_name)).toEqual(["beginn", "ende", "erstellt_am"]);
  });

  it("ändert sich mit jedem Bestandteil und nicht mit den Ausnahmen", async () => {
    const aktion = await entwurf();
    const aendern = async (satz: () => Promise<unknown>) => {
      const vorher = await stand(aktion);
      await satz();
      return (await stand(aktion)) !== vorher;
    };
    expect(await aendern(() => db.sql`update aktion set titel = titel || 'x' where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set nachfrist_stunden = nachfrist_stunden + 1 where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set frist_unbestaetigt_tage = frist_unbestaetigt_tage + 1 where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set hoechstzahl_vereine = hoechstzahl_vereine + 1 where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set ende = ende + interval '1 second' where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set region = region || 'x' where id = ${aktion}`)).toBe(false);
    expect(await aendern(() => db.sql`update aktion set pruef_frist_tage = pruef_frist_tage + 1 where id = ${aktion}`)).toBe(false);
    expect(await aendern(() => db.sql`update aktion set loeschfrist_ohne_werbung_tage = loeschfrist_ohne_werbung_tage + 1 where id = ${aktion}`)).toBe(false);
    expect(await aendern(() => db.sql`update aktion set frist_freigabe_name_tage = frist_freigabe_name_tage + 1 where id = ${aktion}`)).toBe(false);
    expect(await aendern(() => db.sql`
      insert into werbekennzeichnung (kanal, version, text)
      select kanal, version + 1, text || ' neu' from werbekennzeichnung where kanal = 'aushang' order by version desc limit 1`)).toBe(false);
  });

  it("ändert sich mit Preis, Gewinnerzahl und Antwortfrist der Verlosung, nicht mit der Frist für Gewinner", async () => {
    const aktion = await entwurf({ verlosung: true });
    const aendern = async (satz: () => Promise<unknown>) => {
      const vorher = await stand(aktion);
      await satz();
      return (await stand(aktion)) !== vorher;
    };
    expect(await aendern(() => db.sql`update aktion set verlosung_preis = verlosung_preis || 'x' where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set verlosung_gewinner = 2 where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set verlosung_antwort_tage = 21 where id = ${aktion}`)).toBe(true);
    expect(await aendern(() => db.sql`update aktion set frist_gewinner_tage = 120 where id = ${aktion}`)).toBe(false);
  });

  it("hängt von beiden Fassungen ab, nicht aber von der Zeitzone der Sitzung", async () => {
    const aktion = await entwurf();
    const pw = await stand(aktion);
    expect(await stand(aktion, FS + 1, FM)).not.toBe(pw);
    expect(await stand(aktion, FS, FM + 1)).not.toBe(pw);
    const inZone = async (zone: string) =>
      db.sql.begin(async (tx) => {
        await tx`select set_config('timezone', ${zone}, true)`;
        const [{ s }] = await tx`select intern.aktion_stand(${aktion}, ${FS}, ${FM}) ->> 'pruefwert' as s`;
        return s;
      });
    expect(await inZone("Pacific/Auckland")).toBe(pw);
    expect(await inZone("America/New_York")).toBe(pw);
  });

  it("enthält die Höchstsumme als ganze Cent ohne Überlauf", async () => {
    const aktion = await entwurf();
    await db.sql`update aktion set hoechstzahl_vereine = 1000 where id = ${aktion}`;
    await db.sql`update aktion_geld_je_teilnahme set obergrenze_cent = 2147483647 where aktion_id = ${aktion}`;
    const [{ h }] = await db.sql`
      select (intern.stand_geld_je_teilnahme(a) ->> 'hoechstsumme_cent') as h from aktion a where a.id = ${aktion}`;
    expect(h).toBe("2147483647000");
  });
});

describe("Widerrufen, Name entfernen, Auskunft und Liste", () => {
  it("widerruft nur offene Anfragen, entfernt sofort Name und Mail und protokolliert", async () => {
    const aktion = await entwurf();
    const { anfrageId } = await anfragen(aktion);
    expect(await huelle("betreiber_freigabe_widerrufen", anfrageId)).toEqual({ widerrufen: true });
    const a = await anfrage(anfrageId);
    expect([a.name, a.mail]).toEqual([null, null]);
    expect(await huelle("betreiber_freigabe_widerrufen", anfrageId)).toEqual({ widerrufen: false });
    const p = await db.sql`select handlung from betreiber_protokoll where objekte @> ${[anfrageId]}::uuid[] order by zeitpunkt`;
    expect(p.map((z) => z.handlung)).toEqual(["freigabe_angefragt", "freigabe_widerrufen"]);
    expect(await fehlercode(huelle("betreiber_freigabe_widerrufen", "00000000-0000-4000-8000-000000000000"))).toBe("HTF23");
  });

  it("entfernt den Namen einer Freigabe sofort, die Freigabe bleibt", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const { freigabe_id } = await freigeben(token, await stand(aktion));
    expect(await huelle("betreiber_freigabe_name_entfernen", freigabe_id)).toEqual({ entfernt: true });
    const [f] = await db.sql`select name, name_entfernt_am, stand_pruefwert from sponsor_freigabe where id = ${freigabe_id}`;
    expect(f.name).toBeNull();
    expect(f.name_entfernt_am).not.toBeNull();
    expect(f.stand_pruefwert).toMatch(/^[0-9a-f]{64}$/);
    expect(await huelle("betreiber_freigabe_name_entfernen", freigabe_id)).toEqual({ entfernt: false });
    const [{ n }] = await db.sql`
      select count(*)::int as n from betreiber_protokoll where handlung = 'freigabe_name_entfernt' and objekte @> ${[freigabe_id]}::uuid[]`;
    expect(n).toBe(1);
    expect(await fehlercode(huelle("betreiber_freigabe_name_entfernen", "00000000-0000-4000-8000-000000000000"))).toBe("HTF23");
  });

  it("Auskunft nennt nur diese Anfrage und ihre Freigabe und schreibt das Protokoll", async () => {
    const aktion = await entwurf();
    // Erste Anfrage derselben Aktion wird freigegeben, ihr Name bleibt in der Freigabe gespeichert.
    const erste = await anfragen(aktion, "Erika Beispiel", "erika@sponsor.invalid");
    await freigeben(erste.token, await stand(aktion), "Erika Beispiel");
    // Fremde Anfrage einer anderen Aktion mit vorhandenen Personendaten.
    const fremd = await anfragen(await entwurf(), "Fremde Person", "fremd@sponsor.invalid");
    const zweite = await anfragen(aktion, "Max Muster", "max@sponsor.invalid");
    // Gegenprobe: Diese Daten sind zur Zeit der Auskunft noch gespeichert.
    expect((await db.sql`select name from sponsor_freigabe where anfrage_id = ${erste.anfrageId}`)[0].name).toBe("Erika Beispiel");
    expect((await anfrage(fremd.anfrageId)).name).toBe("Fremde Person");
    const x = (await huelle("betreiber_freigabe_auskunft", zweite.anfrageId)) as {
      anfrage: Record<string, unknown>;
      freigabe: unknown;
    };
    expect(x.anfrage.name).toBe("Max Muster");
    expect(x.anfrage.mail).toBe("max@sponsor.invalid");
    expect(x.freigabe).toBeNull();
    expect(JSON.stringify(x)).not.toMatch(/Erika|erika@|Fremde|fremd@/);
    await freigeben(zweite.token, await stand(aktion), "Max Muster");
    const y = (await huelle("betreiber_freigabe_auskunft", zweite.anfrageId)) as { freigabe: Record<string, unknown> };
    expect(y.freigabe.name).toBe("Max Muster");
    expect(JSON.stringify(y)).not.toMatch(/Erika|Fremde/);
    expect(Object.keys(y.freigabe).sort()).toEqual(
      ["datenschutzhinweis_version", "fassung_material", "fassung_seite", "name", "name_entfernt_am", "stand_pruefwert", "zeitpunkt"],
    );
    const p = await db.sql`
      select count(*)::int as n from betreiber_protokoll where handlung = 'auskunft' and objekte = ${[aktion, zweite.anfrageId]}::uuid[]`;
    expect(p[0].n).toBe(2);
  });

  it("die Liste der Aktion enthält keine Personendaten und sagt, ob eine Freigabe passt", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    await freigeben(token, await stand(aktion));
    await anfragen(aktion);
    const x = (await huelle("betreiber_freigaben", aktion, FS, FM)) as {
      anfragen: Record<string, unknown>[];
      freigaben: Record<string, unknown>[];
    };
    expect(JSON.stringify(x)).not.toMatch(/Erika|sponsor\.invalid/);
    expect(x.anfragen.map((a) => a.zustand)).toEqual(["offen", "verbraucht"]);
    expect(Object.keys(x.anfragen[0]).sort()).toEqual(["erstellt_am", "gueltig_bis", "id", "zustand"]);
    expect(Object.keys(x.freigaben[0]).sort()).toEqual(["anfrage_id", "id", "name_vorhanden", "passt", "zeitpunkt"]);
    expect(x.freigaben[0].passt).toBe(true);
    expect(((await huelle("betreiber_freigaben", aktion, FS + 1, FM)) as typeof x).freigaben[0].passt).toBe(false);
    // Ohne Protokolleintrag (reines Lesen).
    const [{ n }] = await db.sql`select count(*)::int as n from betreiber_protokoll where handlung = 'angezeigt' and objekte @> ${[aktion]}::uuid[]`;
    expect(n).toBe(0);
  });
});

describe("Fristen, Teil sponsor", () => {
  async function fristen() {
    return imFristenzugang(db.appSql, async (tx) => {
      const [{ n }] = await tx`select intern.fristen('sponsor') as n`;
      return n as number;
    });
  }

  it("entfernt Name und Mail abgelaufener Anfragen, offene bleiben", async () => {
    const aktion = await entwurf();
    const offen = await anfragen(aktion);
    const andere = await entwurf();
    const token = neuesToken();
    const [{ id: abgelaufen }] = await db.sql`
      insert into sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, erstellt_am, gueltig_bis, hinweis_version)
      values (${andere}, 'Erika', 'e@sponsor.invalid', ${sponsorLinkPruefwert(BS, token)}, now() - interval '15 days',
        now() - interval '1 day', 1)
      returning id`;
    expect(await fristen()).toBeGreaterThanOrEqual(1);
    const a = await anfrage(abgelaufen);
    expect([a.name, a.mail]).toEqual([null, null]);
    expect((await anfrage(offen.anfrageId)).name).toBe("Erika Beispiel");
  });

  it("entfernt den eingetippten Namen erst nach Ende und Frist", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const { freigabe_id } = await freigeben(token, await stand(aktion));
    await fristen();
    const name = async () => (await db.sql`select name from sponsor_freigabe where id = ${freigabe_id}`)[0].name;
    expect(await name()).toBe("Erika Beispiel");
    // Ende vorbei, Frist von 1095 Tagen noch nicht.
    await db.sql`update aktion set beginn = now() - interval '40 days', ende = now() - interval '2 days' where id = ${aktion}`;
    await fristen();
    expect(await name()).toBe("Erika Beispiel");
    await db.sql`update aktion set frist_freigabe_name_tage = 1 where id = ${aktion}`;
    await fristen();
    expect(await name()).toBeNull();
  });

  it("läuft nur über fristen_zugang", async () => {
    expect(
      await fehlercode(imBetreiberzugang(db.appSql, (tx) => tx`select intern.fristen('sponsor')`)),
    ).toBe("42501");
    expect(await fehlercode(imZugang(db.appSql, SPONSORROLLE, (tx) => tx`select intern.fristen_bis_d1('sponsor')`))).toBe("42501");
  });
});

describe("Rollen", () => {
  it("sponsor_zugang und betreiber_zugang lesen keine der neuen Tabellen", async () => {
    for (const rolle of [SPONSORROLLE, "betreiber_zugang"] as const) {
      for (const t of ["datenschutzhinweis_sponsor", "sponsor_freigabe_anfrage", "sponsor_freigabe", "freigabe_vorlage"]) {
        expect(await fehlercode(imZugang(db.appSql, rolle, (tx) => tx.unsafe(`select 1 from public.${t}`)))).toBe("42501");
      }
    }
  });

  it("betreiber_zugang kann nicht selbst freigeben, sponsor_zugang nicht anfragen", async () => {
    expect(
      await fehlercode(imBetreiberzugang(db.appSql, (tx) => tx`select intern.sponsor_freigeben('a', 'b', 'c', 1, 1)`)),
    ).toBe("42501");
    expect(
      await fehlercode(
        imZugang(db.appSql, SPONSORROLLE, (tx) =>
          tx`select intern.betreiber_freigabe_anfragen('a', array['b'], gen_random_uuid(), 'c', 'd', 'e')`),
      ),
    ).toBe("42501");
    expect(await fehlercode(imZugang(db.appSql, SPONSORROLLE, (tx) => tx`select intern.aktion_stand(gen_random_uuid(), 1, 1)`))).toBe("42501");
  });
});
