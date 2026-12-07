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
  type AktionsEinstellungen,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imVereinsvorgang } from "@/lib/db/vereinsvorgang";
import { pruefeFormularMarke } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { ladeAktionsseite, type AktionsseitenAbhaengigkeiten } from "./aktionsseite";

// Geldzähler und Aktionsseite gegen eine echte Testdatenbank, gelesen als Rolle der Anwendung.
const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const STUNDE = 3600 * 1000;
const TAG = 24 * STUNDE;

let db: Testdatenbank;
let sponsor: string;
let texte: Texte;
let nummer = 0;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  sponsor = await legeSponsorAn(db.sql, "Beispiel Stadtwerke");
  texte = await legeTexteAn(db.sql);
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

function abh(umgebung: Umgebung = "lokal"): AktionsseitenAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, umgebung };
}

async function seite(einstellungen: Partial<AktionsEinstellungen> = {}, zugesagt = true, aktionId?: string) {
  const aktion = aktionId ?? (await legeAktionAn(db.sql, { sponsorId: sponsor, texte, ...einstellungen }));
  const verein = await legeVereinAn(db.sql, `TSV Beispiel ${++nummer}`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, verein, zugesagt);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  return { aktion, verein, av, kennung: kennung as string };
}

/** Legt bestätigte Teilnahmen mit erfundenen Fans an, auf Wunsch mit festem Zeitpunkt der Bestätigung. */
async function bestaetigte(s: { verein: string; av: string }, anzahl: number, am?: Date) {
  for (let i = 0; i < anzahl; i++) {
    const fan = await legeFanAn(db.sql, s.verein);
    const t = await legeTeilnahmeAn(db.sql, s.av, fan, true);
    if (am) await db.sql`update teilnahme set bestaetigt_am = ${am} where id = ${t}`;
  }
}

async function laufend(kennung: string) {
  const a = await ladeAktionsseite(abh(), kennung);
  if (a.art !== "laeuft") throw new Error(`Erwartet: laeuft, bekommen: ${a.art}`);
  return a;
}

describe("Aktionsseite: welche Seite", () => {
  it("kennt eine unbekannte Kennung nicht", async () => {
    expect(await ladeAktionsseite(abh(), "gibt-es-nicht")).toEqual({ art: "unbekannt" });
  });

  it("prüft die Form der Kennung vor der Datenbank", async () => {
    expect(await ladeAktionsseite(abh(), "A'; drop table fan; --")).toEqual({ art: "unbekannt" });
    expect(await ladeAktionsseite(abh(), "x".repeat(200))).toEqual({ art: "unbekannt" });
  });

  it("ist in Produktion gesperrt, bevor die Datenbank gefragt wird", async () => {
    const s = await seite();
    expect(await ladeAktionsseite(abh("produktion"), s.kennung)).toEqual({ art: "gesperrt" });
  });

  it("zeigt eine nicht freigeschaltete Aktion nicht, auch nicht Sponsor oder Titel", async () => {
    const s = await seite({ freischalten: false });
    expect(await ladeAktionsseite(abh(), s.kennung)).toEqual({ art: "nicht_offen" });
  });

  it("zeigt eine Aktion ohne Zusage des Vereins nicht", async () => {
    const s = await seite({}, false);
    expect(await ladeAktionsseite(abh(), s.kennung)).toEqual({ art: "nicht_offen" });
  });

  it("zeigt vor dem Beginn Kopf und Beginn, aber kein Formular", async () => {
    const beginn = new Date(Date.now() + 2 * TAG);
    const s = await seite({ beginn, ende: new Date(Date.now() + 30 * TAG) });
    const a = await ladeAktionsseite(abh(), s.kennung);
    expect(a.art).toBe("vor_beginn");
    if (a.art !== "vor_beginn") return;
    expect(a.beginn.getTime()).toBe(beginn.getTime());
    expect(a.kopf.sponsor).toBe("Beispiel Stadtwerke");
    expect(a).not.toHaveProperty("formular");
  });

  it("zeigt im Zeitraum Kopf, Stand und Formular nach den Einstellungen der Aktion", async () => {
    const s = await seite({ werbeEinwilligung: "pflicht", mindestalter: 16, verlosung: true, verlosungGekoppelt: true });
    const a = await laufend(s.kennung);
    expect(a.kopf).toMatchObject({ sponsor: "Beispiel Stadtwerke", verein: `TSV Beispiel ${nummer}` });
    expect(a.kopf.titel).toMatch(/^Beispielaktion /);
    expect(a.formular).toMatchObject({
      werbungPflicht: true,
      mindestalter: 16,
      verlosung: { anWerbungGekoppelt: true },
    });
    const [t] = await db.sql`select text from einwilligungstext where id = ${texte.datenschutz}`;
    expect(a.formular.texte.datenschutz).toBe(t.text);
    expect(a.formular.texte.verlosung).toMatch(/verlosung/);
  });

  it("füllt die Platzhalter der Teilnahmebedingungen mit den Werten der Aktion (Plan 4b, Abschnitt 12)", async () => {
    const [mit] = await db.sql`
      select id, text from einwilligungstext where art = 'verlosung' and text like '%{preis}%' order by version desc limit 1`;
    const s = await seite({ verlosung: true, verlosungGewinner: 3, texte: { ...texte, verlosung: mit.id } });
    const a = await laufend(s.kennung);
    const text = a.formular.texte.verlosung!;
    expect(text).not.toMatch(/\{[a-z_]+\}/);
    expect(text).toMatch(/die Anmeldung bis zum \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr per Mail bestätigt/);
    expect(text).toContain("Zu gewinnen: Zwei Karten für ein Heimspiel.");
    expect(text).toContain("Ausgelost werden 3 Gewinner.");
    expect(text).toContain("innerhalb von 14 Tagen");
    expect(text).toContain("Den Gewinn stellt Beispiel Stadtwerke.");
    expect(text).toMatch(/vom \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr bis zum \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr/);
  });

  it("zeigt ohne Verlosung und Altersabfrage keine Felder dafür", async () => {
    const s = await seite({ werbeEinwilligung: "kuer", mindestalter: null, verlosung: false });
    const a = await laufend(s.kennung);
    expect(a.formular).toMatchObject({ werbungPflicht: false, mindestalter: null, verlosung: null });
    expect(a.formular.texte.verlosung).toBeNull();
  });

  it("gibt eine gültige, an die Kennung gebundene Formularmarke mit", async () => {
    const s = await seite();
    const a = await laufend(s.kennung);
    const spaeter = new Date(Date.now() + 10_000);
    const zeiten = { mindestSekunden: 3, hoechstalterMinuten: 60 };
    expect(pruefeFormularMarke(S, a.formular.marke, s.kennung, zeiten, spaeter)).toBe(true);
    expect(pruefeFormularMarke(S, a.formular.marke, "andere-kennung", zeiten, spaeter)).toBe(false);
  });
});

describe("Geldzähler (Regel 10, Regel 14)", () => {
  it("startet bei null", async () => {
    const s = await seite();
    expect((await laufend(s.kennung)).stand).toEqual({
      teilnahmen: 0,
      erreichtCent: 0,
      betragJeTeilnahmeCent: 300,
      obergrenzeCent: 50_000,
      obergrenzeErreicht: false,
    });
  });

  it("zählt nur bestätigte Teilnahmen", async () => {
    const s = await seite();
    await bestaetigte(s, 3);
    const fan = await legeFanAn(db.sql, s.verein);
    await legeTeilnahmeAn(db.sql, s.av, fan, false);
    expect((await laufend(s.kennung)).stand).toMatchObject({ teilnahmen: 3, erreichtCent: 900 });
  });

  it("zählt nur Teilnahmen dieses Vereins, nicht die anderer Vereine derselben Aktion", async () => {
    const a = await seite();
    const b = await seite({}, true, a.aktion);
    await bestaetigte(a, 2);
    await bestaetigte(b, 5);
    expect((await laufend(a.kennung)).stand.teilnahmen).toBe(2);
    expect((await laufend(b.kennung)).stand.teilnahmen).toBe(5);
  });

  it("zählt eine Teilnahme ohne Fan weiter, etwa nach dem Löschen", async () => {
    const s = await seite();
    await bestaetigte(s, 2);
    await db.sql`update teilnahme set fan_id = null where aktion_je_verein_id = ${s.av}`;
    expect((await laufend(s.kennung)).stand.teilnahmen).toBe(2);
  });

  it("rechnet aus den Datensätzen, ohne eigenes Feld (Regel 10)", async () => {
    // Geldbeträge stehen nur als Einstellung der Aktion, nie als hochgezählter Stand.
    const cent = await db.sql`
      select table_name || '.' || column_name as spalte from information_schema.columns
      where table_schema = 'public' and column_name like '%cent%' order by 1`;
    expect(cent.map((z) => z.spalte)).toEqual([
      // Eingefrorene Auszahlungsgrundlage (Plan 4b, Abschnitt 5): einmal aus den Datensätzen
      // gerechnet und nur angefügt (Regel 12), kein hochgezählter Stand.
      "abrechnung_korrektur.betrag_cent",
      "abrechnung_verein.grundbetrag_cent",
      "aktion_geld_je_teilnahme.betrag_cent",
      "aktion_geld_je_teilnahme.obergrenze_cent",
      // Korrekturen und Vermerke zur Auszahlung (Plan 4b, Abschnitte 7 und 8): je ein neuer
      // Eintrag, nur angefügt; Summe und offen werden immer daraus gerechnet (Regel 10).
      "auszahlung_vermerk.betrag_cent",
      // Unveränderliche Momentaufnahme der Einstellung in der Zusage (Plan 3, B1), kein Stand.
      "zusage_geld_je_teilnahme.betrag_cent",
      "zusage_geld_je_teilnahme.obergrenze_cent",
    ]);
    // Verein, Fassung je Verein und Teilnahme haben keine Zahlenspalte, die mitzählen könnte.
    const zahlen = await db.sql`
      select table_name || '.' || column_name as spalte from information_schema.columns
      where table_schema = 'public'
        and table_name in ('verein', 'aktion_je_verein', 'teilnahme')
        and data_type in ('integer', 'bigint', 'smallint', 'numeric', 'real', 'double precision')`;
    expect(zahlen).toEqual([]);
  });

  it("deckelt bei der Obergrenze, das Formular bleibt offen und der Stand zeigt das", async () => {
    const s = await seite({ betragCent: 300, obergrenzeCent: 1_000 });
    await bestaetigte(s, 3);
    let a = await laufend(s.kennung);
    expect(a.stand).toMatchObject({ teilnahmen: 3, erreichtCent: 900, obergrenzeErreicht: false });
    await bestaetigte(s, 1);
    a = await laufend(s.kennung);
    expect(a.stand).toMatchObject({ teilnahmen: 4, erreichtCent: 1_000, obergrenzeErreicht: true });
    expect(a.formular).toBeDefined();
    await bestaetigte(s, 2);
    expect((await laufend(s.kennung)).stand).toMatchObject({ teilnahmen: 6, erreichtCent: 1_000 });
  });

  it("liefert Beträge als ganze Zahlen in Cent", async () => {
    const s = await seite({ betragCent: 333, obergrenzeCent: 100_000 });
    await bestaetigte(s, 3);
    const { stand } = await laufend(s.kennung);
    expect(stand.erreichtCent).toBe(999);
    for (const wert of [stand.erreichtCent, stand.betragJeTeilnahmeCent, stand.obergrenzeCent, stand.teilnahmen]) {
      expect(Number.isSafeInteger(wert)).toBe(true);
    }
  });
});

describe("Geldzähler über intern.geldzaehler (Plan 2)", () => {
  async function zaehler(alsVerein: string, av: string) {
    return imVereinsvorgang(db.appSql, alsVerein, async (tx) => {
      const [{ n }] = await tx`select intern.geldzaehler(${av}) as n`;
      return n;
    });
  }

  it("gibt dem eigenen Verein nur eine Zahl zurück", async () => {
    const s = await seite();
    await bestaetigte(s, 2);
    expect(await zaehler(s.verein, s.av)).toBe(2);
  });

  it("gibt einem fremden Verein nichts heraus, auch nicht null Teilnahmen", async () => {
    const a = await seite();
    const b = await seite({}, true, a.aktion);
    await bestaetigte(a, 2);
    expect(await zaehler(b.verein, a.av)).toBeNull();
  });

  it("trennt zwei Aktionen desselben Vereins", async () => {
    const a = await seite();
    const aktion2 = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const av2 = await legeAktionJeVereinAn(db.sql, aktion2, a.verein);
    await bestaetigte(a, 1);
    await bestaetigte({ verein: a.verein, av: av2 }, 4);
    expect(await zaehler(a.verein, a.av)).toBe(1);
    expect(await zaehler(a.verein, av2)).toBe(4);
  });

  it("gibt ohne gesetzten Verein nichts heraus", async () => {
    const s = await seite();
    await bestaetigte(s, 1);
    const n = await db.appSql.begin(async (tx) => {
      await tx.unsafe("set local role fan_vorgang");
      const [{ n }] = await tx`select intern.geldzaehler(${s.av}) as n`;
      return n;
    });
    expect(n).toBeNull();
  });

  it("ist für andere Rollen nicht aufrufbar", async () => {
    const [{ rechte }] = await db.sql`
      select array_agg(r.rolname order by r.rolname) as rechte from pg_roles r
      where has_function_privilege(r.oid, 'intern.geldzaehler(uuid)', 'execute')
        and r.rolname in ('anon', 'authenticated', 'service_role', 'hometurf_server', 'fan_vorgang')`;
    expect(rechte).toEqual(["fan_vorgang"]);
  });
});

describe("Geldzähler: Zeitraum und Nachfrist", () => {
  it("zählt Bestätigungen vor dem Beginn nicht", async () => {
    const beginn = new Date(Date.now() - TAG);
    const s = await seite({ beginn });
    await bestaetigte(s, 1, new Date(beginn.getTime() - 1));
    await bestaetigte(s, 1, beginn);
    expect((await laufend(s.kennung)).stand.teilnahmen).toBe(1);
  });

  it("zählt nach dem Ende Bestätigungen in der Nachfrist, danach nicht mehr", async () => {
    // Testdaten: Nachfrist 48 Stunden.
    const ende = new Date(Date.now() - 3 * TAG);
    const s = await seite({ beginn: new Date(ende.getTime() - 10 * TAG), ende });
    const grenze = new Date(ende.getTime() + 48 * STUNDE);
    await bestaetigte(s, 1, new Date(ende.getTime() - 1));
    await bestaetigte(s, 1, new Date(ende.getTime() + STUNDE));
    await bestaetigte(s, 1, new Date(grenze.getTime() - 1));
    await bestaetigte(s, 1, grenze);
    await bestaetigte(s, 1, new Date(grenze.getTime() + STUNDE));
    const a = await ladeAktionsseite(abh(), s.kennung);
    expect(a.art).toBe("beendet");
    if (a.art !== "beendet") return;
    expect(a.stand).toMatchObject({ teilnahmen: 3, erreichtCent: 900 });
  });
});

describe("Abschlussseite (F7)", () => {
  it("zeigt nach dem Ende das Ergebnis ohne Formular", async () => {
    const ende = new Date(Date.now() - 3 * TAG);
    const s = await seite({ beginn: new Date(ende.getTime() - 10 * TAG), ende });
    await bestaetigte(s, 2, new Date(ende.getTime() - TAG));
    const a = await ladeAktionsseite(abh(), s.kennung);
    expect(a).toMatchObject({ art: "beendet", stand: { erreichtCent: 600 }, zaehltNochBis: null });
    expect(a).not.toHaveProperty("formular");
    if (a.art === "beendet") expect(a.kopf.sponsor).toBe("Beispiel Stadtwerke");
  });

  it("nennt während der Nachfrist, bis wann noch Bestätigungen zählen", async () => {
    const ende = new Date(Date.now() - STUNDE);
    const s = await seite({ beginn: new Date(ende.getTime() - 10 * TAG), ende });
    const a = await ladeAktionsseite(abh(), s.kennung);
    expect(a.art).toBe("beendet");
    if (a.art !== "beendet") return;
    expect(a.zaehltNochBis?.getTime()).toBe(ende.getTime() + 48 * STUNDE);
  });

  it("zeigt auch nach dem Ende keine Aktion ohne Zusage", async () => {
    const ende = new Date(Date.now() - STUNDE);
    const s = await seite({ beginn: new Date(ende.getTime() - 10 * TAG), ende }, false);
    expect(await ladeAktionsseite(abh(), s.kennung)).toEqual({ art: "nicht_offen" });
  });
});

describe("Rückzug des Vereins (Plan 4a, P4)", () => {
  /** Trägt den Rückzug direkt ein. Den Weg über den Betreiberbereich prüft src/lib/db/rueckzug.test.ts. */
  async function zurueckziehen(av: string) {
    const [{ id }] = await db.sql`
      insert into betreiber (mail, totp_schluessel, eingerichtet_am)
      values (${`betrieb-${++nummer}@beispiel.invalid`}, 'v1.erfunden', now()) returning id`;
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${av}, true, 'wunsch_des_vereins', ${id})`;
  }

  it("zeigt während der Laufzeit und davor nur den neutralen Hinweis, ohne Kopf, Stand und Formular", async () => {
    const s = await seite();
    await bestaetigte(s, 2);
    await zurueckziehen(s.av);
    expect(await ladeAktionsseite(abh(), s.kennung)).toEqual({ art: "zurueckgezogen" });
    const vorher = await seite({ beginn: new Date(Date.now() + TAG), ende: new Date(Date.now() + 10 * TAG) });
    await zurueckziehen(vorher.av);
    expect(await ladeAktionsseite(abh(), vorher.kennung)).toEqual({ art: "zurueckgezogen" });
  });

  it("zeigt nach dem Ende die Abschlussseite mit den bis dahin gezählten Teilnahmen, ohne Hinweis auf die Nachfrist", async () => {
    const s = await seite({ beginn: new Date(Date.now() - 10 * TAG), ende: new Date(Date.now() - STUNDE), nachfristStunden: 48 });
    await bestaetigte(s, 2, new Date(Date.now() - 5 * TAG));
    await zurueckziehen(s.av);
    const a = await ladeAktionsseite(abh(), s.kennung);
    expect(a.art).toBe("beendet");
    if (a.art === "beendet") expect({ teilnahmen: a.stand.teilnahmen, zaehltNochBis: a.zaehltNochBis }).toEqual({
      teilnahmen: 2,
      zaehltNochBis: null,
    });
  });

  it("zeigt auch nach einem Rückzug ohne Zusage vor dem Ende den Text aus P4", async () => {
    const s = await seite();
    await db.sql`update aktion_je_verein set zugesagt_am = null where id = ${s.av}`;
    await zurueckziehen(s.av);
    expect(await ladeAktionsseite(abh(), s.kennung)).toEqual({ art: "zurueckgezogen" });
  });
});
