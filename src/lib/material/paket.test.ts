import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { geldJeTeilnahme } from "@/kampagnentypen/geld-je-teilnahme";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeFreigabeAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { auskunftAnsprechperson, ersetzeAnsprechperson } from "@/lib/verein/ansprechperson";
import type { VereinsAbhaengigkeiten } from "@/lib/verein/zugang";
import { materialLesen, textFreigeben, type Materialpaket } from "./paket";
import { ALLGEMEINE_PLATZHALTER, KANAELE, platzhalterImRahmen, TONLAGEN } from "./texte";
import { unerlaubteZeichen } from "./zeichen";

// Bauschritt 3, D: Materialpaket (docs/plan-bauschritt-3.md, Abschnitte 2, 5 und 8) gegen eine
// echte Testdatenbank. Bausteine aus der Aktion, Vorschau und endgültige Fassung, Freigabe,
// Werbekennzeichnung, Mandantentrennung und Auskunft. Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";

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
interface Verein {
  verein: string;
  name: string;
  person: string;
  token: string;
}

async function verein(): Promise<Verein> {
  const name = `TSV Müßig ${++nummer}`;
  const v = await legeVereinAn(db.sql, name);
  const person = await legeAnsprechpersonAn(db.sql, v);
  return { verein: v, name, person, token: await sitzung(v, person) };
}

async function sitzung(v: string, person: string): Promise<string> {
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${v}, now() + interval '7 days')`;
  return token;
}

/** Aktion mit Aktion je Verein. Erst Zusage, dann Freischaltung, wie im echten Ablauf. */
async function aktion(
  v: Verein,
  o: { freischalten?: boolean; zugesagt?: boolean; ende?: Date } = {},
): Promise<{ aktion: string; av: string; kennung: string; sponsor: string }> {
  const sponsor = `Beispiel Stadtwerke ${nummer}`;
  const sponsorId = await legeSponsorAn(db.sql, sponsor);
  const a = await legeAktionAn(db.sql, {
    sponsorId,
    texte,
    betragCent: 305,
    obergrenzeCent: 123_456,
    freischalten: false,
    ende: o.ende,
  });
  const av = await legeAktionJeVereinAn(db.sql, a, v.verein, o.zugesagt ?? true);
  if (o.freischalten ?? true) await freischaltenFuerTests(db.sql, a);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  return { aktion: a, av, kennung, sponsor };
}

async function paket(v: Verein, av: string): Promise<Materialpaket> {
  const p = await materialLesen(abh(), v.token, av);
  if (p === null || p === "keine_zusage") throw new Error(`Kein Material: ${String(p)}`);
  return p;
}

function vorlageId(p: Materialpaket, kanal: string, tonlage: string): string {
  const v = p.kanaele.find((k) => k.kanal === kanal)!.vorschlaege.find((x) => x.tonlage === tonlage);
  if (!v) throw new Error("Vorlage fehlt.");
  return v.vorlageId;
}

async function freigeben(v: Verein, av: string, vorlage: string, version: unknown = "1", token = v.token) {
  return textFreigeben(abh(), {
    sitzungToken: token,
    origin: BASIS,
    aktionJeVereinId: av,
    vorlageId: vorlage,
    kennzeichnungVersion: version,
  });
}

/** Legt für die ganze Testdatenbank eine neue Version einer Vorlage an und gibt sie zurück. */
async function neueVorlage(kanal: string, tonlage: string): Promise<number> {
  const [{ version }] = await db.sql`
    insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
    select 'geld_je_teilnahme', ${kanal}, ${tonlage}, max(version) + 1,
           '{verein} und {sponsor}: {betrag}, höchstens {obergrenze}. {link}'
    from vorlage where kampagnentyp = 'geld_je_teilnahme' and kanal = ${kanal} and tonlage = ${tonlage}
    returning version`;
  return version;
}

async function wappenUndFarbe(v: Verein): Promise<void> {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  await db.sql`
    insert into vereinsbild (verein_id, png, breite, hoehe, rechte_bestaetigt_am, hochgeladen_von)
    values (${v.verein}, ${png}, 4, 4, now(), ${v.person})`;
  await db.sql`
    insert into vereinsfarbe (verein_id, farbe, schriftfarbe, gesetzt_von)
    values (${v.verein}, '#123456', 'weiss', ${v.person})`;
}

describe("Vorlagen und Werbekennzeichnung aus der Migration", () => {
  it("hat je Kanal mindestens zwei Tonlagen mit bekannten Platzhaltern und Zeichen aus der Schrift", async () => {
    const vorlagen = await db.sql`select kanal, tonlage, version, rahmentext from vorlage order by kanal, tonlage`;
    const erlaubt = new Set<string>([...ALLGEMEINE_PLATZHALTER, ...geldJeTeilnahme.platzhalterNamen]);
    for (const kanal of KANAELE) {
      expect(vorlagen.filter((v) => v.kanal === kanal).map((v) => v.tonlage)).toEqual([...TONLAGEN]);
    }
    for (const v of vorlagen) {
      const namen = platzhalterImRahmen(v.rahmentext);
      expect(
        namen.filter((n) => !erlaubt.has(n)),
        `${v.kanal} ${v.tonlage}`,
      ).toEqual([]);
      for (const pflicht of ["verein", "sponsor", "betrag", "obergrenze", "link"]) {
        expect(namen, `${v.kanal} ${v.tonlage}: ${pflicht}`).toContain(pflicht);
      }
      expect(unerlaubteZeichen(v.rahmentext), `${v.kanal} ${v.tonlage}`).toEqual([]);
    }
    const kennzeichnungen = await db.sql`select kanal, version, text from werbekennzeichnung order by kanal`;
    expect(kennzeichnungen.map((k) => `${k.kanal}:${k.version}:${k.text}`)).toEqual([
      "aushang:1:Anzeige",
      "instagram:1:#Werbung",
      "whatsapp:1:#Werbung",
    ]);
  });

  it("sperrt Ändern, Löschen und Leeren und verlangt eine höhere Version", async () => {
    await expect(db.sql`update vorlage set rahmentext = 'x'`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`delete from vorlage`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`truncate vorlage cascade`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`update werbekennzeichnung set text = 'x'`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`delete from werbekennzeichnung`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`truncate werbekennzeichnung cascade`).rejects.toThrow(/unveränderlich/);
    await expect(
      db.sql`insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
             values ('geld_je_teilnahme', 'whatsapp', 'locker', 1, 'x')`,
    ).rejects.toThrow(/höher/);
    await expect(
      db.sql`insert into werbekennzeichnung (kanal, version, text) values ('aushang', 1, 'Werbung')`,
    ).rejects.toThrow(/höher/);
  });
});

describe("Materialpaket", () => {
  it("setzt die Bausteine aus der Aktion ein, Beträge aus Cent als Euro", async () => {
    const v = await verein();
    const a = await aktion(v);
    const [z] = await db.sql`select beginn, ende from aktion where id = ${a.aktion}`;
    const p = await paket(v, a.av);
    const link = `${BASIS}/aktion/${a.kennung}`;
    expect(p.link).toBe(link);
    expect(p.werte).toMatchObject({
      verein: v.name,
      sponsor: a.sponsor,
      betrag: "3,05 €",
      obergrenze: "1.234,56 €",
      link,
    });
    expect(p.werte.zeitraum).toMatch(/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr bis \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr$/);
    expect(new Date(z.ende).getTime()).toBeGreaterThan(new Date(z.beginn).getTime());
    for (const k of p.kanaele) {
      expect(k.vorschlaege.map((x) => x.tonlage)).toEqual([...TONLAGEN]);
      for (const x of k.vorschlaege) {
        for (const baustein of [v.name, a.sponsor, "3,05 €", "1.234,56 €", link]) expect(x.text).toContain(baustein);
        expect(x.text).not.toMatch(/[{}]/);
      }
    }
  });

  it("zeigt die Vorschau schon vor der Freischaltung und erlaubt die Freigabe", async () => {
    const v = await verein();
    const a = await aktion(v, { freischalten: false });
    const p = await paket(v, a.av);
    expect(p.fassung).toBe("vorschau");
    expect(await freigeben(v, a.av, vorlageId(p, "whatsapp", "locker"))).toBe("freigegeben");
    const danach = await paket(v, a.av);
    const whatsapp = danach.kanaele.find((k) => k.kanal === "whatsapp")!;
    expect(whatsapp.freigabe?.tonlage).toBe("locker");
    expect(whatsapp.endgueltig).toBe(false);
    expect(danach.aushang.endgueltig).toBe(false);
    expect(danach.bild.endgueltig).toBe(false);
  });

  it("zeigt die Vorschau auch bei vorgemerkter Zusage", async () => {
    const v = await verein();
    await aktion(v);
    const b = await aktion(v, { freischalten: false, zugesagt: false });
    const p = await paket(v, b.av);
    expect(p.fassung).toBe("vorschau");
    expect(await freigeben(v, b.av, vorlageId(p, "aushang", "sachlich"))).toBe("freigegeben");
  });

  it("gibt ohne Zusage kein Material und keine Freigabe", async () => {
    const v = await verein();
    const a = await aktion(v, { freischalten: false, zugesagt: false });
    expect(await materialLesen(abh(), v.token, a.av)).toBe("keine_zusage");
    const [vorlage] = await db.sql`select id from vorlage where kanal = 'whatsapp' and tonlage = 'locker'`;
    expect(await freigeben(v, a.av, vorlage.id)).toBe("keine_zusage");
    expect(await db.sql`select 1 from textvorschlag where aktion_je_verein_id = ${a.av}`).toHaveLength(0);
  });

  it("ist endgültig nur mit Freischaltung, gültiger Zusage und Freigabe, Bilder nur mit Wappen und Farbe", async () => {
    const v = await verein();
    const a = await aktion(v);
    let p = await paket(v, a.av);
    expect(p.fassung).toBe("endgueltig");
    expect(p.kanaele.every((k) => !k.endgueltig && k.freigabe === null)).toBe(true);
    expect(p.aushang).toEqual({ endgueltig: false, fehlt: ["wappen", "farbe", "aushangtext"] });
    expect(p.bild).toMatchObject({ endgueltig: false, fehlt: ["wappen", "farbe"] });

    expect(await freigeben(v, a.av, vorlageId(p, "whatsapp", "sachlich"))).toBe("freigegeben");
    expect(await freigeben(v, a.av, vorlageId(p, "aushang", "locker"))).toBe("freigegeben");
    p = await paket(v, a.av);
    expect(p.kanaele.map((k) => `${k.kanal}:${k.endgueltig}`)).toEqual([
      "whatsapp:true",
      "instagram:false",
      "aushang:true",
    ]);
    expect(p.aushang).toEqual({ endgueltig: false, fehlt: ["wappen", "farbe"] });

    await wappenUndFarbe(v);
    p = await paket(v, a.av);
    expect(p.aushang).toEqual({ endgueltig: true, fehlt: [] });
    expect(p.bild).toMatchObject({ endgueltig: true, fehlt: [] });
  });

  it("gibt einer freigeschalteten Aktion ohne Zusage kein Material, auch nicht endgültig", async () => {
    const v = await verein();
    await wappenUndFarbe(v);
    const a = await aktion(v, { zugesagt: false });
    const [z] = await db.sql`select a.status, av.zugesagt_am from aktion_je_verein av
      join aktion a on a.id = av.aktion_id where av.id = ${a.av}`;
    expect(z).toEqual({ status: "freigeschaltet", zugesagt_am: null });
    expect(await materialLesen(abh(), v.token, a.av)).toBe("keine_zusage");
  });

  it("speichert eine Wiederholung nicht erneut, und je Kanal gilt die jüngste Freigabe", async () => {
    const v = await verein();
    const a = await aktion(v);
    const p = await paket(v, a.av);
    const locker = vorlageId(p, "instagram", "locker");
    const sachlich = vorlageId(p, "instagram", "sachlich");
    expect(await freigeben(v, a.av, locker)).toBe("freigegeben");
    expect(await freigeben(v, a.av, locker)).toBe("unveraendert");
    expect(await freigeben(v, a.av, sachlich)).toBe("freigegeben");
    expect((await paket(v, a.av)).kanaele.find((k) => k.kanal === "instagram")!.freigabe?.tonlage).toBe("sachlich");
    expect(await freigeben(v, a.av, locker)).toBe("freigegeben");
    const instagram = (await paket(v, a.av)).kanaele.find((k) => k.kanal === "instagram")!;
    expect(instagram.freigabe?.tonlage).toBe("locker");
    expect(instagram.vorschlaege.map((x) => `${x.tonlage}:${x.freigegeben}`)).toEqual([
      "locker:true",
      "sachlich:false",
    ]);
    expect(await db.sql`select 1 from textvorschlag where aktion_je_verein_id = ${a.av}`).toHaveLength(2);
    expect(
      await db.sql`
        select 1 from textfreigabe f join textvorschlag t on t.id = f.textvorschlag_id
        where t.aktion_je_verein_id = ${a.av}`,
    ).toHaveLength(3);
  });

  it("weist eine unbekannte Vorlage, eine fremde Herkunft und eine beendete Aktion ab", async () => {
    const v = await verein();
    const a = await aktion(v, { ende: new Date(Date.now() + 1500) });
    const p = await paket(v, a.av);
    const vorlage = vorlageId(p, "whatsapp", "locker");
    expect(await freigeben(v, a.av, "00000000-0000-4000-8000-000000000000")).toBe("ungueltig");
    expect(await freigeben(v, a.av, "keine-uuid")).toBe("ungueltig");
    expect(await freigeben(v, a.av, vorlage, "0")).toBe("veraltet");
    expect(await freigeben(v, a.av, vorlage, 1)).toBe("veraltet");
    expect(
      await textFreigeben(abh(), {
        sitzungToken: v.token,
        origin: "https://fremd.invalid",
        aktionJeVereinId: a.av,
        vorlageId: vorlage,
        kennzeichnungVersion: "1",
      }),
    ).toBe("abgelehnt");
    expect(
      await textFreigeben(abh("produktion"), {
        sitzungToken: v.token,
        origin: BASIS,
        aktionJeVereinId: a.av,
        vorlageId: vorlage,
        kennzeichnungVersion: "1",
      }),
    ).toBe("gesperrt");
    expect(await materialLesen(abh("produktion"), v.token, a.av)).toBeNull();
    await new Promise((r) => setTimeout(r, 1600));
    expect(await freigeben(v, a.av, vorlage)).toBe("beendet");
  });
});

describe("Mandantentrennung", () => {
  it("liefert Wappen und Farbe nur des eigenen Vereins", async () => {
    const a = await verein();
    const b = await verein();
    await wappenUndFarbe(b);
    const x = await aktion(a);
    const p = await paket(a, x.av);
    expect(p.wappen).toBeNull();
    expect(p.farbe).toBeNull();
    expect(p.bild.fehlt).toEqual(["wappen", "farbe"]);
    const y = await aktion(b);
    expect((await paket(b, y.av)).farbe).toEqual({ farbe: "#123456", schriftfarbe: "weiss" });
  });

  it("zeigt eine Freigabe nur bei der Aktion, für die sie erteilt wurde", async () => {
    const v = await verein();
    const eins = await aktion(v);
    const zwei = await aktion(v);
    const p = await paket(v, eins.av);
    expect(await freigeben(v, eins.av, vorlageId(p, "whatsapp", "locker"))).toBe("freigegeben");
    expect((await paket(v, eins.av)).kanaele.find((k) => k.kanal === "whatsapp")!.endgueltig).toBe(true);
    const andere = await paket(v, zwei.av);
    expect(andere.kanaele.every((k) => k.freigabe === null && !k.endgueltig)).toBe(true);
    expect(andere.kanaele.flatMap((k) => k.vorschlaege).some((x) => x.freigegeben)).toBe(false);
  });

  it("liefert nichts mit einer abgelaufenen Sitzung", async () => {
    const v = await verein();
    const x = await aktion(v);
    const vorlage = vorlageId(await paket(v, x.av), "whatsapp", "locker");
    const abgelaufen = neuesToken();
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, erstellt_am, laeuft_ab)
      values (${sitzungPruefwert(SITZUNG, abgelaufen)}, ${v.person}, ${v.verein},
              now() - interval '8 days', now() - interval '1 day')`;
    expect(await materialLesen(abh(), abgelaufen, x.av)).toBeNull();
    expect(await freigeben(v, x.av, vorlage, "1", abgelaufen)).toBe("ungueltig");
  });

  it("liefert und ändert nichts für eine fremde Aktion oder ohne gültige Sitzung", async () => {
    const a = await verein();
    const b = await verein();
    const x = await aktion(a);
    const vorlage = vorlageId(await paket(a, x.av), "whatsapp", "locker");
    expect(await materialLesen(abh(), b.token, x.av)).toBeNull();
    expect(await freigeben(b, x.av, vorlage)).toBe("ungueltig");
    expect(await materialLesen(abh(), neuesToken(), x.av)).toBeNull();
    expect(await materialLesen(abh(), undefined, x.av)).toBeNull();
    expect(await materialLesen(abh(), a.token, "keine-uuid")).toBeNull();

    await db.sql`update verein_sitzung set beendet_am = now() where ansprechperson_id = ${a.person}`;
    expect(await materialLesen(abh(), a.token, x.av)).toBeNull();
    expect(await freigeben(a, x.av, vorlage)).toBe("ungueltig");
    expect(await db.sql`select 1 from textfreigabe where verein_id in (${a.verein}, ${b.verein})`).toHaveLength(0);
  });

  it("verhindert über zusammengesetzte Schlüssel Vorschläge und Freigaben über Vereinsgrenzen", async () => {
    const a = await verein();
    const b = await verein();
    const x = await aktion(a);
    const p = await paket(a, x.av);
    expect(await freigeben(a, x.av, vorlageId(p, "whatsapp", "locker"))).toBe("freigegeben");
    const [t] = await db.sql`select id from textvorschlag where aktion_je_verein_id = ${x.av}`;
    const [vo] = await db.sql`select id, rahmentext from vorlage where kanal = 'whatsapp' and tonlage = 'sachlich'`;
    // Vorschlag für die Aktion von A, aber mit Verein B.
    await expect(
      db.sql`
        insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
        values (${x.av}, ${b.verein}, 'whatsapp', 'sachlich', ${vo.rahmentext}, 'vorlage', ${vo.id})`,
    ).rejects.toThrow(/foreign key/);
    // Kanal passt nicht zur Vorlage.
    await expect(
      db.sql`
        insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
        values (${x.av}, ${a.verein}, 'instagram', 'sachlich', ${vo.rahmentext}, 'vorlage', ${vo.id})`,
    ).rejects.toThrow(/foreign key/);
    // Rahmentext weicht von der Vorlage ab.
    await expect(
      db.sql`
        insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
        values (${x.av}, ${a.verein}, 'whatsapp', 'sachlich', 'Anderer Text', 'vorlage', ${vo.id})`,
    ).rejects.toThrow(/Rahmentext/);
    // Freigabe mit Verein B, mit der Person von B, mit der Kennzeichnung eines anderen Kanals.
    await expect(
      db.sql`
        insert into textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
        values (${t.id}, ${b.verein}, 'whatsapp', 1, ${b.person})`,
    ).rejects.toThrow(/foreign key/);
    await expect(
      db.sql`
        insert into textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
        values (${t.id}, ${a.verein}, 'whatsapp', 1, ${b.person})`,
    ).rejects.toThrow(/foreign key/);
    await expect(
      db.sql`
        insert into textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
        values (${t.id}, ${a.verein}, 'aushang', 1, ${a.person})`,
    ).rejects.toThrow(/foreign key/);
    // Eine Version der Kennzeichnung, die es nicht gibt.
    await expect(
      db.sql`
        insert into textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
        values (${t.id}, ${a.verein}, 'whatsapp', 99, ${a.person})`,
    ).rejects.toThrow(/werbekennzeichnung/);
    // Nur anfügen.
    await expect(db.sql`update textvorschlag set tonlage = 'sachlich' where id = ${t.id}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`delete from textvorschlag where id = ${t.id}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate textvorschlag cascade`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`update textfreigabe set kanal = kanal`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`delete from textfreigabe`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate textfreigabe`).rejects.toThrow(/nur angefügt/);
  });
});

describe("Auskunft, Ersetzen und Löschen", () => {
  it("behält beim Ersetzen ohne sofortiges Entfernen die Freigabe, ohne sie der Nachfolgerin zuzuordnen", async () => {
    const v = await verein();
    const a = await aktion(v);
    const p = await paket(v, a.av);
    expect(await freigeben(v, a.av, vorlageId(p, "instagram", "locker"))).toBe("freigegeben");
    const e = await ersetzeAnsprechperson(db.sql, {
      ansprechpersonId: v.person,
      neu: { vorname: "Max", nachname: "Muster", email: `ersetzt-${nummer}@beispiel.invalid` },
      datenEntfernen: false,
      sitzungSchluessel: SITZUNG,
      basisUrl: BASIS,
    });
    const [f] = await db.sql`select ansprechperson_id from textfreigabe where verein_id = ${v.verein}`;
    expect(f.ansprechperson_id).toBe(v.person);
    expect((await auskunftAnsprechperson(db.sql, v.person))?.freigaben).toHaveLength(1);
    expect((await auskunftAnsprechperson(db.sql, e.zusammenfassung.neueId!))?.freigaben).toEqual([]);
  });

  it("nennt die Freigaben der Person; nach dem Löschen bleiben sie ohne Personendaten", async () => {
    const v = await verein();
    const a = await aktion(v);
    const p = await paket(v, a.av);
    expect(await freigeben(v, a.av, vorlageId(p, "aushang", "sachlich"))).toBe("freigegeben");
    const auskunft = await auskunftAnsprechperson(db.sql, v.person);
    const [titel] = await db.sql`select titel from aktion where id = ${a.aktion}`;
    expect(auskunft?.freigaben).toEqual([
      {
        aktion: titel.titel,
        zeitpunkt: expect.any(String),
        kanal: "aushang",
        tonlage: "sachlich",
        quelle: "vorlage",
        vorlage_version: 1,
        werbekennzeichnung_version: 1,
      },
    ]);

    const e = await ersetzeAnsprechperson(db.sql, {
      ansprechpersonId: v.person,
      neu: { vorname: "Max", nachname: "Muster", email: `neu-${nummer}@beispiel.invalid` },
      datenEntfernen: true,
      sitzungSchluessel: SITZUNG,
      basisUrl: BASIS,
    });
    // Die Freigabe bleibt als Nachweis mit der Kennung der Person, ohne Name und Mail.
    const [f] = await db.sql`
      select f.ansprechperson_id, a.vorname, a.nachname, a.email from textfreigabe f
      join ansprechperson a on a.id = f.ansprechperson_id where f.verein_id = ${v.verein}`;
    expect(f).toEqual({ ansprechperson_id: v.person, vorname: null, nachname: null, email: null });
    expect((await auskunftAnsprechperson(db.sql, v.person))?.freigaben).toHaveLength(1);
    // Die Nachfolgerin sieht die Freigaben ihrer Vorgängerin nicht in ihrer Auskunft.
    expect((await auskunftAnsprechperson(db.sql, e.zusammenfassung.neueId!))?.freigaben).toEqual([]);
    // Die alte Sitzung gilt nicht mehr, die neue Person sieht das Material ihres Vereins.
    expect(await materialLesen(abh(), v.token, a.av)).toBeNull();
    const neu = { ...v, person: e.zusammenfassung.neueId!, token: await sitzung(v.verein, e.zusammenfassung.neueId!) };
    const danach = await paket(neu, a.av);
    expect(danach.kanaele.find((k) => k.kanal === "aushang")!.freigabe?.tonlage).toBe("sachlich");
  });
});

// Neue Versionen gelten für die ganze Testdatenbank. Deshalb stehen diese Tests am Ende.
describe("Neue Versionen von Kennzeichnung und Vorlage", () => {
  it("trägt auf jeder Fassung die geltende Kennzeichnung, auch nach einer Freigabe mit der alten", async () => {
    const v = await verein();
    const a = await aktion(v);
    const p = await paket(v, a.av);
    for (const k of p.kanaele) {
      for (const x of k.vorschlaege) expect(x.text.startsWith(`${k.kennzeichnung.text}\n\n`)).toBe(true);
    }
    expect(await freigeben(v, a.av, vorlageId(p, "whatsapp", "locker"))).toBe("freigegeben");
    await db.sql`insert into werbekennzeichnung (kanal, version, text) values ('whatsapp', 2, 'Werbung:')`;

    const danach = await paket(v, a.av);
    const whatsapp = danach.kanaele.find((k) => k.kanal === "whatsapp")!;
    expect(whatsapp.kennzeichnung).toEqual({ version: 2, text: "Werbung:" });
    expect(whatsapp.freigabe?.kennzeichnungVersionBeiFreigabe).toBe(1);
    expect(whatsapp.endgueltig).toBe(true);
    expect(whatsapp.freigabe?.text.startsWith("Werbung:\n\n")).toBe(true);
    expect(whatsapp.freigabe?.text).not.toContain("#Werbung");
    // Eine Freigabe mit der gezeigten alten Version ist veraltet; mit der neuen gilt sie neu.
    expect(await freigeben(v, a.av, vorlageId(danach, "whatsapp", "locker"), "1")).toBe("veraltet");
    expect(await freigeben(v, a.av, vorlageId(danach, "whatsapp", "locker"), "2")).toBe("freigegeben");
    const [g] = await db.sql`
      select werbekennzeichnung_version as v from textfreigabe where verein_id = ${v.verein} order by nummer desc limit 1`;
    expect(g.v).toBe(2);
  });

  // Vor der Freischaltung gilt die höchste Version (Plan 4a, Abschnitt 5, Eingefrorene Vorlagen).
  it("bietet vor der Freischaltung nur die höchste Vorlage an; eine frühere Freigabe bleibt bestehen", async () => {
    const v = await verein();
    const a = await aktion(v, { freischalten: false });
    const p = await paket(v, a.av);
    const alt = vorlageId(p, "instagram", "sachlich");
    expect(await freigeben(v, a.av, alt)).toBe("freigegeben");
    const version = await neueVorlage("instagram", "sachlich");
    const danach = await paket(v, a.av);
    expect(danach.fassung).toBe("vorschau");
    const instagram = danach.kanaele.find((k) => k.kanal === "instagram")!;
    const neu = instagram.vorschlaege.find((x) => x.tonlage === "sachlich")!;
    expect(neu.version).toBe(version);
    expect(neu.freigegeben).toBe(false);
    expect(instagram.freigabe).toMatchObject({ tonlage: "sachlich", vorlageVersion: version - 1 });
    expect(instagram.neuFreigeben).toBe(false);
    expect(await freigeben(v, a.av, alt)).toBe("veraltet");
    expect(await freigeben(v, a.av, neu.vorlageId)).toBe("freigegeben");
  });

  it("ändert das Material nach der Freischaltung nicht durch eine neue Vorlage", async () => {
    const v = await verein();
    const a = await aktion(v);
    const vorher = await paket(v, a.av);
    const eingefroren = vorlageId(vorher, "instagram", "sachlich");
    const aushang = vorlageId(vorher, "aushang", "sachlich");
    // Eine Freigabe der eingefrorenen Vorlage vor der neuen Version bleibt endgültig.
    expect(await freigeben(v, a.av, aushang)).toBe("freigegeben");
    await neueVorlage("aushang", "sachlich");
    const version = await neueVorlage("instagram", "sachlich");
    const danach = await paket(v, a.av);
    const vorlagen = (p: Materialpaket) => p.kanaele.flatMap((k) => k.vorschlaege.map((x) => [x.vorlageId, x.text]));
    expect(vorlagen(danach)).toEqual(vorlagen(vorher));
    expect(vorlageId(danach, "instagram", "sachlich")).toBe(eingefroren);
    expect(danach.kanaele.find((k) => k.kanal === "aushang")).toMatchObject({ neuFreigeben: false, endgueltig: true });
    expect(await freigeben(v, a.av, aushang)).toBe("unveraendert");
    // Die neue Version weist die Freigabe für diese Aktion ab, die eingefrorene gilt auch danach.
    const [{ id: neu }] = await db.sql`
      select id from vorlage where kanal = 'instagram' and tonlage = 'sachlich' and version = ${version}`;
    expect(await freigeben(v, a.av, neu)).toBe("veraltet");
    expect(await freigeben(v, a.av, eingefroren)).toBe("freigegeben");
    const instagram = (await paket(v, a.av)).kanaele.find((k) => k.kanal === "instagram")!;
    expect(instagram.freigabe?.vorlageVersion).toBe(version - 1);
    expect(instagram.endgueltig).toBe(true);
    // Eine neue Aktion friert die neue Version ein.
    const b = await aktion(v);
    expect(vorlageId(await paket(v, b.av), "instagram", "sachlich")).toBe(neu);
  });

  it("macht eine ältere Freigabe als die eingefrorene Vorlage nicht endgültig", async () => {
    const v = await verein();
    await wappenUndFarbe(v);
    const a = await aktion(v, { freischalten: false });
    const alt = vorlageId(await paket(v, a.av), "aushang", "sachlich");
    expect(await freigeben(v, a.av, alt)).toBe("freigegeben");
    // Eine erste Freigabe des Sponsors mit der alten Version, dann eine neue Version und eine
    // zweite Freigabe mit ihr. Freigeschaltet wird mit der zweiten, nur sie zählt im Material.
    const erste = await legeFreigabeAn(db.sql, a.aktion);
    const version = await neueVorlage("aushang", "sachlich");
    await freischaltenFuerTests(db.sql, a.aktion);
    const [{ f }] = await db.sql`select sponsor_freigabe_id as f from aktion where id = ${a.aktion}`;
    expect(f).not.toBe(erste);
    const p = await paket(v, a.av);
    expect(p.fassung).toBe("endgueltig");
    const aushang = p.kanaele.find((k) => k.kanal === "aushang")!;
    expect(aushang.freigabe?.vorlageVersion).toBe(version - 1);
    expect(aushang.neuFreigeben).toBe(true);
    expect(aushang.endgueltig).toBe(false);
    expect(p.aushang).toEqual({ endgueltig: false, fehlt: ["aushangtext"] });
    expect(await freigeben(v, a.av, alt)).toBe("veraltet");
    expect(await freigeben(v, a.av, vorlageId(p, "aushang", "sachlich"))).toBe("freigegeben");
    const danach = await paket(v, a.av);
    const neu = danach.kanaele.find((k) => k.kanal === "aushang")!;
    expect(neu.neuFreigeben).toBe(false);
    expect(neu.endgueltig).toBe(true);
    expect(danach.aushang).toEqual({ endgueltig: true, fehlt: [] });
  });
});
