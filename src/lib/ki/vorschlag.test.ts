import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { geldJeTeilnahme } from "@/kampagnentypen/geld-je-teilnahme";
import { anmelden } from "@/lib/anmeldung/anmelden";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { auskunftAnsprechperson } from "@/lib/verein/ansprechperson";
import { materialLesen, textFreigeben, type Materialpaket } from "@/lib/material/paket";
import { ALLGEMEINE_PLATZHALTER, KANAELE, TONLAGEN } from "@/lib/material/texte";
import { formularMarke, neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { ERSATZ_MODELL, ersatzAnbieter } from "./ersatz";
import type { KiAnbieter, KiEingabe } from "./schnittstelle";
import { kiVorschlagen, type KiAbhaengigkeiten } from "./vorschlag";

// Bauschritt 3, E: KI-Textvorschläge (docs/plan-bauschritt-3.md, Abschnitte 2 und 6) gegen eine
// echte Testdatenbank. Erlaubte Felder, Prüfung und Rückfall, Kennzeichnung als KI-Text,
// Freigabe, Begrenzung auch gleichzeitig, Höchstdauer, Anmeldung wartet nicht, Sperre in
// Produktion und Mandantentrennung. Erfundene Daten (Regel 2).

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

function abh(ki: KiAnbieter | null = ersatzAnbieter, umgebung: Umgebung = "lokal"): KiAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung, basisUrl: BASIS, ki };
}

let nummer = 0;
interface Verein {
  verein: string;
  name: string;
  email: string;
  person: string;
  token: string;
}

async function verein(): Promise<Verein> {
  const name = `SV Grünwiese ${++nummer}`;
  const v = await legeVereinAn(db.sql, name);
  const email = `vorstand-ki-${nummer}@beispiel.invalid`;
  const person = await legeAnsprechpersonAn(db.sql, v, email);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${v}, now() + interval '7 days')`;
  return { verein: v, name, email, person, token };
}

async function aktion(
  v: Verein,
  o: { zugesagt?: boolean; ende?: Date; freischalten?: boolean } = {},
): Promise<{ av: string; kennung: string; sponsor: string }> {
  const sponsor = `Beispiel Energie ${nummer}`;
  const a = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, sponsor),
    texte,
    betragCent: 250,
    obergrenzeCent: 40_000,
    freischalten: false,
    ende: o.ende,
  });
  const av = await legeAktionJeVereinAn(db.sql, a, v.verein, o.zugesagt ?? true);
  if (o.freischalten ?? true) await freischaltenFuerTests(db.sql, a);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  return { av, kennung, sponsor };
}

function vorschlagen(
  v: Verein,
  av: string,
  o: { kanal?: string; tonlage?: string; ki?: KiAnbieter | null; umgebung?: Umgebung; origin?: string | null } = {},
) {
  return kiVorschlagen(abh(o.ki === undefined ? ersatzAnbieter : o.ki, o.umgebung), {
    sitzungToken: v.token,
    origin: o.origin === undefined ? BASIS : o.origin,
    aktionJeVereinId: av,
    kanal: o.kanal ?? "whatsapp",
    tonlage: o.tonlage ?? "locker",
  });
}

async function paket(v: Verein, av: string): Promise<Materialpaket> {
  const p = await materialLesen(abh(), v.token, av);
  if (p === null || p === "keine_zusage") throw new Error(`Kein Material: ${String(p)}`);
  return p;
}

async function aufrufe(av: string) {
  return db.sql`select kanal, tonlage, ergebnis from ki_aufruf where aktion_je_verein_id = ${av} order by zeitpunkt`;
}

async function kiTexte(av: string) {
  return db.sql`
    select kanal, tonlage, rahmentext, quelle, ki_modell, ki_zeitpunkt, pruefergebnis, vorlage_id
    from textvorschlag where aktion_je_verein_id = ${av} and quelle = 'ki'`;
}

/** Anbieter mit fester Antwort, der seine Eingaben mitschreibt. */
function anbieter(antwort: (e: KiEingabe, s: AbortSignal) => Promise<string>, modell = "test-modell") {
  const eingaben: KiEingabe[] = [];
  const ki: KiAnbieter = {
    modell,
    textvorschlagen: (e, s) => {
      eingaben.push(e);
      return antwort(e, s);
    },
  };
  return { ki, eingaben };
}

async function setzeHoechstdauer(sekunden: number) {
  await db.sql`update betrieb_einstellung set ki_hoechstdauer_sekunden = ${sekunden}`;
}

describe("Eingabe an die KI", () => {
  it("enthält nur Kanal, Tonlage und Platzhalter aus festen Wertelisten (Regel 3)", async () => {
    const v = await verein();
    const a = await aktion(v);
    const { ki, eingaben } = anbieter(ersatzAnbieter.textvorschlagen);
    for (const kanal of KANAELE) {
      for (const tonlage of TONLAGEN) expect(await vorschlagen(v, a.av, { kanal, tonlage, ki })).toBe("vorgeschlagen");
    }
    const erlaubtePlatzhalter = [...ALLGEMEINE_PLATZHALTER, ...geldJeTeilnahme.platzhalterNamen];
    expect(eingaben).toHaveLength(6);
    for (const e of eingaben) {
      expect(Object.keys(e).sort()).toEqual(["kanal", "platzhalter", "tonlage"]);
      expect(KANAELE).toContain(e.kanal);
      expect(TONLAGEN).toContain(e.tonlage);
      expect([...e.platzhalter].sort()).toEqual([...erlaubtePlatzhalter].sort());
      const alsText = JSON.stringify(e);
      for (const geheim of [v.name, v.email, a.sponsor, a.kennung, v.token, BASIS]) {
        expect(alsText).not.toContain(geheim);
      }
    }
  });

  it("ruft die KI nicht auf ohne Zusage, für eine fremde Aktion, ohne Origin und in Produktion", async () => {
    const v = await verein();
    const fremd = await verein();
    const ohneZusage = await aktion(v, { zugesagt: false });
    const fremdeAktion = await aktion(fremd);
    const eigene = await aktion(v);
    const { ki, eingaben } = anbieter(ersatzAnbieter.textvorschlagen);
    expect(await vorschlagen(v, ohneZusage.av, { ki })).toBe("keine_zusage");
    expect(await vorschlagen(v, fremdeAktion.av, { ki })).toBe("ungueltig");
    expect(await vorschlagen(v, eigene.av, { ki, origin: null })).toBe("abgelehnt");
    expect(await vorschlagen(v, eigene.av, { ki, origin: "https://fremd.beispiel.invalid" })).toBe("abgelehnt");
    expect(await vorschlagen(v, eigene.av, { ki, umgebung: "produktion" })).toBe("gesperrt");
    expect(await vorschlagen(v, eigene.av, { ki, kanal: "telefon" })).toBe("ungueltig");
    expect(await vorschlagen(v, eigene.av, { ki, tonlage: "laut" })).toBe("ungueltig");
    expect(await vorschlagen(v, eigene.av, { ki: null })).toBe("nicht_verfuegbar");
    expect(eingaben).toHaveLength(0);
    for (const av of [ohneZusage.av, fremdeAktion.av, eigene.av]) expect(await aufrufe(av)).toHaveLength(0);
  });

  it("ruft die KI für eine beendete Aktion nicht auf", async () => {
    const v = await verein();
    const a = await aktion(v, { ende: new Date(Date.now() + 1500) });
    await warte(1600);
    const { ki, eingaben } = anbieter(ersatzAnbieter.textvorschlagen);
    expect(await vorschlagen(v, a.av, { ki })).toBe("beendet");
    expect(eingaben).toHaveLength(0);
    expect(await aufrufe(a.av)).toHaveLength(0);
  });
});

describe("Vorschlag, Kennzeichnung und Freigabe", () => {
  it("speichert einen geprüften Vorschlag als KI-Text mit Modell, Zeitpunkt und Prüfergebnis", async () => {
    const v = await verein();
    const a = await aktion(v);
    expect(await vorschlagen(v, a.av, { kanal: "aushang", tonlage: "sachlich" })).toBe("vorgeschlagen");
    const [t] = await kiTexte(a.av);
    expect(t).toMatchObject({
      kanal: "aushang",
      tonlage: "sachlich",
      quelle: "ki",
      ki_modell: ERSATZ_MODELL,
      pruefergebnis: "bestanden",
      vorlage_id: null,
    });
    expect(t.ki_zeitpunkt).toBeInstanceOf(Date);
    expect(await aufrufe(a.av)).toEqual([{ kanal: "aushang", tonlage: "sachlich", ergebnis: "ok" }]);
  });

  it("zeigt den KI-Text erst nach der Freigabe im Material, mit Kennzeichnung und Modell", async () => {
    const v = await verein();
    const a = await aktion(v);
    await vorschlagen(v, a.av, { kanal: "instagram", tonlage: "locker" });
    let p = await paket(v, a.av);
    let insta = p.kanaele.find((k) => k.kanal === "instagram")!;
    expect(insta.kiVorschlaege).toHaveLength(1);
    const vorschlag = insta.kiVorschlaege[0];
    expect(vorschlag).toMatchObject({ tonlage: "locker", modell: ERSATZ_MODELL, freigegeben: false });
    // Die Fakten setzt der Code ein.
    expect(vorschlag.inhalt).toContain("2,50 €");
    expect(vorschlag.inhalt).toContain("400,00 €");
    expect(vorschlag.inhalt).toContain(`${BASIS}/aktion/${a.kennung}`);
    expect(vorschlag.inhalt).toContain(v.name);
    expect(vorschlag.inhalt).not.toMatch(/\{[a-z_]+\}/);
    // Auch die Vorschau eines KI-Vorschlags trägt die Werbekennzeichnung.
    expect(vorschlag.text).toBe(`#Werbung\n\n${vorschlag.inhalt}`);
    expect(insta.freigabe).toBeNull();
    expect(insta.endgueltig).toBe(false);

    expect(
      await textFreigeben(abh(), {
        sitzungToken: v.token,
        origin: BASIS,
        aktionJeVereinId: a.av,
        textvorschlagId: vorschlag.id,
        kennzeichnungVersion: String(insta.kennzeichnung.version),
      }),
    ).toBe("freigegeben");
    p = await paket(v, a.av);
    insta = p.kanaele.find((k) => k.kanal === "instagram")!;
    expect(insta.endgueltig).toBe(true);
    expect(insta.freigabe).toMatchObject({ quelle: "ki", kiModell: ERSATZ_MODELL, tonlage: "locker" });
    expect(insta.freigabe!.text).toBe(`#Werbung\n\n${vorschlag.inhalt}`);
    expect(insta.kiVorschlaege[0].freigegeben).toBe(true);
    expect(insta.vorschlaege.every((x) => !x.freigegeben)).toBe(true);
    // Auskunft der Ansprechperson: Die Freigabe erscheint als KI-Text.
    const auskunft = await auskunftAnsprechperson(db.sql, v.person);
    expect(auskunft!.freigaben).toEqual([
      expect.objectContaining({ kanal: "instagram", tonlage: "locker", quelle: "ki", vorlage_version: null }),
    ]);
  });

  it("trägt auch auf einem KI-Text immer die geltende Werbekennzeichnung", async () => {
    const v = await verein();
    const a = await aktion(v);
    await vorschlagen(v, a.av, { kanal: "aushang", tonlage: "locker" });
    let p = await paket(v, a.av);
    const k = p.kanaele.find((x) => x.kanal === "aushang")!;
    await textFreigeben(abh(), {
      sitzungToken: v.token,
      origin: BASIS,
      aktionJeVereinId: a.av,
      textvorschlagId: k.kiVorschlaege[0].id,
      kennzeichnungVersion: String(k.kennzeichnung.version),
    });
    const [{ version }] =
      await db.sql`select max(version) + 1 as version from werbekennzeichnung where kanal = 'aushang'`;
    await db.sql`insert into werbekennzeichnung (kanal, version, text) values ('aushang', ${version}, 'Werbeanzeige')`;
    // Die Tabelle ist unveränderlich; die neue Version bleibt. Spätere Tests lesen die Version.
    p = await paket(v, a.av);
    const aushang = p.kanaele.find((x) => x.kanal === "aushang")!;
    expect(aushang.freigabe!.quelle).toBe("ki");
    expect(aushang.freigabe!.text.startsWith("Werbeanzeige\n\n")).toBe(true);
    expect(aushang.freigabe!.kennzeichnungVersionBeiFreigabe).toBe(Number(version) - 1);
  });

  it("lehnt die Freigabe fremder oder falsch zugeordneter KI-Texte ab", async () => {
    const a = await verein();
    const b = await verein();
    const aktionA = await aktion(a);
    const zweiteA = await aktion(a);
    const aktionB = await aktion(b);
    await vorschlagen(a, aktionA.av);
    const [{ id }] =
      await db.sql`select id from textvorschlag where aktion_je_verein_id = ${aktionA.av} and quelle = 'ki'`;
    const freigeben = (v: Verein, av: string, textvorschlagId: unknown) =>
      textFreigeben(abh(), {
        sitzungToken: v.token,
        origin: BASIS,
        aktionJeVereinId: av,
        textvorschlagId,
        kennzeichnungVersion: "1",
      });
    expect(await freigeben(b, aktionB.av, id)).toBe("ungueltig");
    expect(await freigeben(b, aktionA.av, id)).toBe("ungueltig");
    expect(await freigeben(a, zweiteA.av, id)).toBe("ungueltig");
    // Eine Vorlage ist kein KI-Text.
    const [{ id: vorlage }] = await db.sql`select id from vorlage limit 1`;
    expect(await freigeben(a, aktionA.av, vorlage)).toBe("ungueltig");
    // Vorlage und KI-Text zugleich ist ungültig.
    expect(
      await textFreigeben(abh(), {
        sitzungToken: a.token,
        origin: BASIS,
        aktionJeVereinId: aktionA.av,
        vorlageId: vorlage,
        textvorschlagId: id,
        kennzeichnungVersion: "1",
      }),
    ).toBe("ungueltig");
    expect(await freigeben(a, aktionA.av, id)).toBe("freigegeben");
    expect(await freigeben(a, aktionA.av, id)).toBe("unveraendert");
    const [{ n }] = await db.sql`select count(*)::int as n from textfreigabe where textvorschlag_id = ${id}`;
    expect(n).toBe(1);
  });

  async function kiFreigeben(v: Verein, av: string, textvorschlagId: string, version = "1") {
    return textFreigeben(abh(), {
      sitzungToken: v.token,
      origin: BASIS,
      aktionJeVereinId: av,
      textvorschlagId,
      kennzeichnungVersion: version,
    });
  }

  async function kiTextId(av: string): Promise<string> {
    const [{ id }] = await db.sql`select id from textvorschlag where aktion_je_verein_id = ${av} and quelle = 'ki'`;
    return id;
  }

  it("gibt einen KI-Text nur mit Zusage, vor dem Ende und mit geltender Kennzeichnung frei", async () => {
    const v = await verein();
    // Zusage im Entwurf: Eine geänderte Nachfrist setzt sie zurück (B1).
    const entwurf = await aktion(v, { freischalten: false });
    expect(await vorschlagen(v, entwurf.av)).toBe("vorgeschlagen");
    await db.sql`update aktion set nachfrist_stunden = nachfrist_stunden + 1
                 where id = (select aktion_id from aktion_je_verein where id = ${entwurf.av})`;
    expect(await kiFreigeben(v, entwurf.av, await kiTextId(entwurf.av))).toBe("keine_zusage");

    const kurz = await aktion(v, { ende: new Date(Date.now() + 1500) });
    expect(await vorschlagen(v, kurz.av)).toBe("vorgeschlagen");
    await warte(1600);
    expect(await kiFreigeben(v, kurz.av, await kiTextId(kurz.av))).toBe("beendet");

    const offen = await aktion(v);
    expect(await vorschlagen(v, offen.av)).toBe("vorgeschlagen");
    const id = await kiTextId(offen.av);
    expect(await kiFreigeben(v, offen.av, id, "2")).toBe("veraltet");
    expect(await kiFreigeben(v, offen.av, id, "0")).toBe("veraltet");
    expect(
      await db.sql`select 1 from textfreigabe where textvorschlag_id in (
      select id from textvorschlag where verein_id = ${v.verein})`,
    ).toHaveLength(0);
    expect(await kiFreigeben(v, offen.av, id, "1")).toBe("freigegeben");
  });

  it("erlaubt KI-Vorschlag und Freigabe bei vorgemerkter Zusage", async () => {
    const v = await verein();
    await aktion(v);
    const vorgemerkt = await aktion(v, { freischalten: false, zugesagt: false });
    expect(await vorschlagen(v, vorgemerkt.av)).toBe("vorgeschlagen");
    expect(await kiFreigeben(v, vorgemerkt.av, await kiTextId(vorgemerkt.av))).toBe("freigegeben");
  });

  it("behandelt einen Vorschlag aus einer Vorlage nie als KI-Text", async () => {
    const v = await verein();
    const a = await aktion(v);
    let p = await paket(v, a.av);
    const wa = p.kanaele.find((k) => k.kanal === "whatsapp")!;
    expect(
      await textFreigeben(abh(), {
        sitzungToken: v.token,
        origin: BASIS,
        aktionJeVereinId: a.av,
        vorlageId: wa.vorschlaege[0].vorlageId,
        kennzeichnungVersion: String(wa.kennzeichnung.version),
      }),
    ).toBe("freigegeben");
    const [{ id }] =
      await db.sql`select id from textvorschlag where aktion_je_verein_id = ${a.av} and quelle = 'vorlage'`;
    // Im Material erscheint er nicht unter den KI-Vorschlägen …
    p = await paket(v, a.av);
    expect(p.kanaele.every((k) => k.kiVorschlaege.length === 0)).toBe(true);
    // … und die Freigabe für KI-Texte nimmt ihn nicht an.
    expect(await kiFreigeben(v, a.av, id)).toBe("ungueltig");
  });

  it("zeigt KI-Texte nur dem eigenen Verein", async () => {
    const a = await verein();
    const b = await verein();
    const aktionA = await aktion(a);
    await vorschlagen(a, aktionA.av);
    expect(await materialLesen(abh(), b.token, aktionA.av)).toBeNull();
    const p = await paket(a, aktionA.av);
    expect(p.kanaele.find((k) => k.kanal === "whatsapp")!.kiVorschlaege).toHaveLength(1);
  });
});

describe("Prüfung und Rückfall", () => {
  const FALSCH = [
    "Für {verein} gibt es 5 Euro von {sponsor}: {betrag}, bis {obergrenze}, {zeitraum}, {link}",
    "{verein} {sponsor} {betrag} {obergrenze} {zeitraum} {link} und noch einmal {betrag}",
    "{verein} {sponsor} {betrag} {obergrenze} {zeitraum}",
    "{verein} {sponsor} {betrag} {obergrenze} {zeitraum} {link} {telefon}",
    "{verein} {sponsor} {betrag} {obergrenze} {zeitraum} {link} #mitmachen",
    "{verein} {sponsor} {betrag} {obergrenze} {zeitraum} Infos auf www.beispiel.invalid",
  ];

  it("fällt bei falscher Zahl, falschen Platzhaltern oder Links auf die Vorlage zurück und speichert nichts", async () => {
    const v = await verein();
    const a = await aktion(v);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const antwort of FALSCH) {
      const { ki } = anbieter(async () => antwort);
      expect(await vorschlagen(v, a.av, { ki }), antwort).toBe("rueckfall");
    }
    // Im Log steht nur der Grund, nie die Antwort der KI.
    const geschrieben = JSON.stringify(log.mock.calls);
    log.mockRestore();
    expect(geschrieben).toContain("KI-Vorschlag abgelehnt");
    for (const antwort of FALSCH) expect(geschrieben).not.toContain(antwort.slice(0, 20));
    expect(await kiTexte(a.av)).toHaveLength(0);
    expect((await aufrufe(a.av)).map((r) => r.ergebnis)).toEqual(FALSCH.map(() => "abgelehnt"));
  });

  it("fällt bei einem Fehler der KI auf die Vorlage zurück und zählt den Aufruf", async () => {
    const v = await verein();
    const a = await aktion(v);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ki } = anbieter(async () => {
      throw new Error("Dienst nicht erreichbar: Antwort von Erika Beispiel");
    });
    expect(await vorschlagen(v, a.av, { ki })).toBe("rueckfall");
    // Im Log steht nur der Ort und kein Fehlertext der KI.
    const geschrieben = JSON.stringify(log.mock.calls);
    log.mockRestore();
    expect(geschrieben).toContain("ki_vorschlag");
    expect(geschrieben).not.toContain("Erika");
    const { ki: keinText } = anbieter(async () => 42 as unknown as string);
    expect(await vorschlagen(v, a.av, { ki: keinText })).toBe("rueckfall");
    expect((await aufrufe(a.av)).map((r) => r.ergebnis)).toEqual(["fehler", "abgelehnt"]);
    expect(await kiTexte(a.av)).toHaveLength(0);
    const p = await paket(v, a.av);
    expect(p.ki).toEqual({ verbraucht: 2, grenze: 10 });
  });

  it("bricht nach der Höchstdauer ab und speichert eine späte Antwort nicht", async () => {
    const v = await verein();
    const a = await aktion(v);
    await setzeHoechstdauer(1);
    try {
      let abgebrochen = false;
      const { ki } = anbieter(
        (e, signal) =>
          new Promise((fertig) => {
            signal.addEventListener("abort", () => (abgebrochen = true));
            // Antwortet erst nach der Höchstdauer, ohne das Signal zu beachten.
            setTimeout(() => fertig(ersatzAnbieter.textvorschlagen(e, signal)), 1500);
          }),
      );
      const beginn = Date.now();
      expect(await vorschlagen(v, a.av, { ki })).toBe("rueckfall");
      expect(Date.now() - beginn).toBeLessThan(1400);
      expect(abgebrochen).toBe(true);
      await warte(300);
      expect(await kiTexte(a.av)).toHaveLength(0);
      expect((await aufrufe(a.av)).map((r) => r.ergebnis)).toEqual(["fehler"]);
    } finally {
      await setzeHoechstdauer(60);
    }
  });
});

describe("ki_aufruf in der Datenbank", () => {
  async function laufend(av: string, verein: string, vorSekunden: number): Promise<string> {
    const [{ id }] = await db.sql`
      insert into ki_aufruf (aktion_je_verein_id, verein_id, kanal, tonlage, zeitpunkt)
      values (${av}, ${verein}, 'whatsapp', 'locker', now() - make_interval(secs => ${vorSekunden}))
      returning id`;
    return id;
  }

  async function abschliessen(v: Verein, aufruf: string, ergebnis: string, text: string | null) {
    const [{ e }] = await imVereinszugang(
      db.appSql,
      (tx) => tx`
        select intern.verein_ki_abschliessen(${sitzungPruefwert(SITZUNG, v.token)}, ${aufruf}, ${ergebnis},
          ${text}, ${"test-modell"}) as e`,
    );
    return e;
  }

  const GUT = "{verein} {sponsor} {betrag} {obergrenze} {zeitraum} {link}";

  it("nimmt nach der Höchstdauer keine Antwort mehr an und setzt den Aufruf auf fehler", async () => {
    const v = await verein();
    const a = await aktion(v);
    const alt = await laufend(a.av, v.verein, 61);
    expect(await abschliessen(v, alt, "ok", GUT)).toBe("abgelaufen");
    expect(await kiTexte(a.av)).toHaveLength(0);
    const [{ ergebnis }] = await db.sql`select ergebnis from ki_aufruf where id = ${alt}`;
    expect(ergebnis).toBe("fehler");
    // Auch direkt ist nach der Höchstdauer nur noch fehler erlaubt.
    const zweiter = await laufend(a.av, v.verein, 61);
    await expect(db.sql`update ki_aufruf set ergebnis = 'ok' where id = ${zweiter}`).rejects.toThrow(/Höchstdauer/);
    await db.sql`update ki_aufruf set ergebnis = 'fehler' where id = ${zweiter}`;
  });

  it("wechselt nur einmal von laeuft auf einen Endwert und wird nie gelöscht", async () => {
    const v = await verein();
    const a = await aktion(v);
    const id = await laufend(a.av, v.verein, 0);
    expect(await abschliessen(v, id, "ok", GUT)).toBe("gespeichert");
    expect(await abschliessen(v, id, "ok", GUT)).toBe("ungueltig");
    await expect(db.sql`update ki_aufruf set ergebnis = 'fehler' where id = ${id}`).rejects.toThrow(/nur einmal/);
    await expect(db.sql`update ki_aufruf set kanal = 'aushang' where id = ${id}`).rejects.toThrow(/nur einmal/);
    await expect(db.sql`delete from ki_aufruf where id = ${id}`).rejects.toThrow(/nicht gelöscht/);
    await expect(db.sql`truncate ki_aufruf`).rejects.toThrow(/nicht gelöscht/);
    await expect(
      db.sql`insert into ki_aufruf (aktion_je_verein_id, verein_id, kanal, tonlage, ergebnis)
             values (${a.av}, ${v.verein}, 'whatsapp', 'locker', 'ok')`,
    ).rejects.toThrow(/beginnt immer/);
    expect(await kiTexte(a.av)).toHaveLength(1);
  });

  it("schließt keinen Aufruf eines fremden Vereins ab", async () => {
    const a = await verein();
    const b = await verein();
    const aktionA = await aktion(a);
    const id = await laufend(aktionA.av, a.verein, 0);
    expect(await abschliessen(b, id, "ok", GUT)).toBe("ungueltig");
    expect(await abschliessen(a, id, "unbekannt", GUT)).toBe("ungueltig");
    expect(await abschliessen(a, id, null as unknown as string, GUT)).toBe("ungueltig");
    const [{ ergebnis }] = await db.sql`select ergebnis from ki_aufruf where id = ${id}`;
    expect(ergebnis).toBe("laeuft");
  });

  it("speichert einen KI-Text nur mit Modell, Zeitpunkt und Prüfergebnis", async () => {
    const v = await verein();
    const a = await aktion(v);
    await expect(
      db.sql`insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle)
             values (${a.av}, ${v.verein}, 'whatsapp', 'locker', ${GUT}, 'ki')`,
    ).rejects.toThrow(/textvorschlag_ki_check/);
    await expect(
      db.sql`insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle,
               ki_modell, ki_zeitpunkt, pruefergebnis)
             values (${a.av}, ${v.verein}, 'whatsapp', 'locker', ${GUT}, 'ki', 'm', now(), 'durchgefallen')`,
    ).rejects.toThrow(/check constraint/);
  });
});

describe("Begrenzung je Verein und Aktion [H4]", () => {
  it("lässt 10 Aufrufe zu, zählt alle Ergebnisse und danach gibt es nur Vorlagen", async () => {
    const v = await verein();
    const a = await aktion(v);
    const zweite = await aktion(v);
    const { ki: fehler } = anbieter(async () => {
      throw new Error("aus");
    });
    for (let i = 0; i < 3; i++) expect(await vorschlagen(v, a.av, { ki: fehler })).toBe("rueckfall");
    for (let i = 0; i < 7; i++) expect(await vorschlagen(v, a.av)).toBe("vorgeschlagen");
    const { ki, eingaben } = anbieter(ersatzAnbieter.textvorschlagen);
    expect(await vorschlagen(v, a.av, { ki })).toBe("begrenzt");
    expect(eingaben).toHaveLength(0);
    expect(await aufrufe(a.av)).toHaveLength(10);
    expect((await paket(v, a.av)).ki).toEqual({ verbraucht: 10, grenze: 10 });
    // Je Aktion getrennt.
    expect(await vorschlagen(v, zweite.av)).toBe("vorgeschlagen");
  });

  it("hält die Grenze auch bei gleichzeitigen Aufrufen", async () => {
    const v = await verein();
    const a = await aktion(v);
    for (let i = 0; i < 9; i++) await vorschlagen(v, a.av);
    let ergebnisse: Promise<string[]> | undefined;
    await db.sql.begin(async (tx) => {
      await tx`select 1 from aktion_je_verein where id = ${a.av} for no key update`;
      ergebnisse = Promise.all([vorschlagen(v, a.av), vorschlagen(v, a.av), vorschlagen(v, a.av)]);
      await warteAufSperren(3);
    });
    expect((await ergebnisse!).sort()).toEqual(["begrenzt", "begrenzt", "vorgeschlagen"]);
    expect(await aufrufe(a.av)).toHaveLength(10);
  });

  it("hält während des KI-Aufrufs keine Sperre: ein zweiter Aufruf wartet nicht", async () => {
    const v = await verein();
    const a = await aktion(v);
    const zweite: string[] = [];
    const { ki } = anbieter(async (e, signal) => {
      // Läuft der erste Aufruf noch in der Reservierungs-Transaktion, wartet der zweite auf die Sperre.
      zweite.push(await Promise.race([vorschlagen(v, a.av), warte(3000).then(() => "wartet")]));
      return ersatzAnbieter.textvorschlagen(e, signal);
    });
    expect(await vorschlagen(v, a.av, { ki })).toBe("vorgeschlagen");
    expect(zweite).toEqual(["vorgeschlagen"]);
  });

  it("lässt eine Anmeldung nicht auf eine laufende Reservierung warten", async () => {
    const v = await verein();
    const a = await aktion(v);
    let zweite: Promise<string> | undefined;
    let anmeldung: Awaited<ReturnType<typeof anmelden>> | undefined;
    await db.sql.begin(async (tx) => {
      // Reservierung in einer offenen Transaktion: Sie hält die Zeile in aktion_je_verein.
      await tx`select intern.verein_ki_reservieren(${sitzungPruefwert(SITZUNG, v.token)}, ${a.av}, 'whatsapp', 'locker')`;
      // Ein zweiter KI-Aufruf wartet auf die Sperre …
      zweite = vorschlagen(v, a.av);
      await warteAufSperren(1);
      // … eine Anmeldung nicht.
      anmeldung = await Promise.race([
        anmelden(
          { sql: db.appSql, schluessel: S, umgebung: "lokal", basisUrl: BASIS },
          {
            kennung: a.kennung,
            vorname: "Erika",
            nachname: "Beispiel",
            email: `fan-ki-${nummer}@beispiel.invalid`,
            werbung: false,
            alter: false,
            falle: "",
            marke: formularMarke(S, a.kennung, new Date(Date.now() - 10_000)),
            ip: "203.0.113.90",
          },
        ),
        warte(5000).then(() => {
          throw new Error("Die Anmeldung wartet auf die Reservierung.");
        }),
      ]);
    });
    expect(anmeldung!.art).toBe("angenommen");
    const [{ n }] = await db.sql`select count(*)::int as n from teilnahme where aktion_je_verein_id = ${a.av}`;
    expect(n).toBe(1);
    expect(await zweite!).toBe("vorgeschlagen");
  });
});
