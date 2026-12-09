import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrechnungEinfrieren } from "@/lib/betrieb/abrechnung";
import { aktionAnlegen, aktionSpeichern, sponsorSpeichern, type AktionsFelder } from "@/lib/betrieb/aktionen";
import { auszahlungslisteLesen } from "@/lib/betrieb/auszahlung";
import { berichtLesen } from "@/lib/betrieb/bericht";
import { berlinAnzeige } from "@/lib/betrieb/eingaben";
import { freigabeAnfragen, freigabenLesen } from "@/lib/betrieb/freigabe";
import { aktionFreischalten } from "@/lib/betrieb/freischalten";
import type { VereinsAbhaengigkeiten } from "@/lib/betrieb/vereine";
import { betreiberSitzungPruefwert } from "@/lib/betrieb/zugang";
import {
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import type { Mail } from "@/lib/mail/versand";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { standFreigeben, vorschauLaden, type SponsorAbhaengigkeiten } from "@/lib/sponsor/freigabe";
import { vereinsAktionen, zusagen } from "@/lib/verein/zusage";

// Kritischer Fall aus dem Pilot-Feedback (docs/plan-pilot.md, PR 8): Der Sponsor gibt 3 € je
// Teilnahme frei, danach ändert der Betreiber den Betrag. Durchgespielt über die Funktionen der
// Oberflächen bis zur Auszahlung. Erwartet: Die alte Freigabe passt nicht mehr, Freischalten geht
// erst mit neuer Zusage und neuer Freigabe, danach zeigen Verein, Bericht und Auszahlung denselben
// Betrag. Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const BASIS = "http://localhost:3000";
const TAG = 24 * 3600 * 1000;

let db: Testdatenbank;
let texte: Texte;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
}, 30_000);
afterAll(async () => {
  await db.entfernen();
});

const abh = (adressen: string[]): VereinsAbhaengigkeiten => ({
  sql: db.appSql,
  schluessel: S,
  betreiberSchluessel: BS,
  adressen,
  umgebung: "lokal",
  basisUrl: BASIS,
  sitzungSchluessel: SITZUNG,
});
const sponsorAbh = (): SponsorAbhaengigkeiten => ({
  sql: db.appSql,
  schluessel: S,
  betreiberSchluessel: BS,
  umgebung: "lokal",
  basisUrl: BASIS,
});
let ipNummer = 0;
const ip = () => `192.0.2.${++ipNummer}`;

async function betreiber() {
  const mail = "betrieb-pilot8@beispiel.invalid";
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  return { token, d: abh([mail]), g: { token, origin: BASIS } };
}

async function angemeldeterVerein(aktion: string) {
  const verein = await legeVereinAn(db.sql, "SV Beispielstadt");
  const av = await legeAktionJeVereinAn(db.sql, aktion, verein, false);
  const person = await legeAnsprechpersonAn(db.sql, verein);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${verein}, now() + interval '7 days')`;
  return { verein, av, token };
}

describe("Betrag nach der Freigabe geändert (docs/plan-pilot.md, PR 8)", () => {
  it("alte Freigabe veraltet, neue Zusage und Freigabe nötig; danach überall derselbe Betrag", async () => {
    const b = await betreiber();
    const s = await sponsorSpeichern(b.d, { ...b.g, sponsorId: "", name: "Beispiel Stadtwerke" });
    if (s.art !== "erledigt") throw new Error(s.art);
    // Zeiten einmal festlegen: Sonst ändert ein Minutenwechsel Beginn und Ende mit, und das setzt
    // Zusage und Freigabe auch ohne Betragsänderung zurück. 10:00 UTC liegt nie in der doppelten
    // Stunde der Zeitumstellung.
    const mittag = (tage: number) => {
      const t = new Date(Date.now() + tage * TAG);
      t.setUTCHours(10, 0, 0, 0);
      return berlinAnzeige(t);
    };
    const beginn = mittag(-1);
    const ende = mittag(10);
    const felder = (betrag: string): AktionsFelder => ({
      sponsor: s.sponsorId,
      titel: "Saisonstart Beispiel",
      region: "Beispielregion",
      hoechstzahl: "30",
      fristFreigabeName: "1095",
      kampagnentyp: "geld_je_teilnahme",
      beginn,
      ende,
      nachfrist: "24",
      fristUnbestaetigt: "7",
      pruefFrist: "14",
      loeschfristOhneWerbung: "30",
      werbeEinwilligung: "kuer",
      altersabfrage: "nein",
      mindestalter: "",
      verlosung: "nein",
      gekoppelt: "nein",
      textDatenschutz: texte.datenschutz,
      textWerbung: texte.werbung,
      textVerlosung: "",
      verlosungPreis: "",
      verlosungGewinner: "",
      verlosungAntwortTage: "",
      fristGewinnerTage: "",
      betrag,
      obergrenze: "500",
    });
    const angelegt = await aktionAnlegen(b.d, { ...b.g, ...felder("3") });
    if (angelegt.art !== "erledigt") throw new Error(angelegt.art);
    const aktion = angelegt.aktionId;
    const v = await angemeldeterVerein(aktion);

    /** Der Verein sagt zu dem Betrag zu, den er gezeigt bekommt. */
    async function vereinSagtZu(erwartet: string) {
      const [a] = (await vereinsAktionen(abh([]), v.token))!;
      expect(a.zusage?.text).toContain(erwartet);
      expect(
        await zusagen(abh([]), {
          sitzungToken: v.token,
          aktionJeVereinId: a.aktionJeVereinId,
          pruefwert: a.zusage!.pruefwert,
          origin: BASIS,
        }),
      ).toBe("zugesagt");
    }
    /** Anfrage an den Sponsor; er sieht den Betrag und gibt genau diesen Stand frei. */
    /** Anfrage stellen und Vorschau laden; gibt Token und gezeigten Stand zurück. */
    async function anfrageMitVorschau(erwartet: string) {
      const r = await freigabeAnfragen(b.d, { ...b.g, aktionId: aktion, name: "Erika Beispiel", email: "erika@sponsor.invalid" });
      if (r.art !== "erledigt") throw new Error(r.art);
      const token = (r.mail as Mail).text.match(/\/sponsor\/freigabe#([A-Za-z0-9_-]+)/)![1];
      const e = { token, origin: BASIS, ip: ip() };
      const vorschau = await vorschauLaden(sponsorAbh(), e);
      if (vorschau.art !== "vorschau") throw new Error(vorschau.art);
      expect(vorschau.vorschau.eckdaten.map((x) => x.wert).join(" | ")).toContain(erwartet);
      return { token, stand: vorschau.vorschau.stand };
    }
    const freigeben = (x: { token: string; stand: string }) =>
      standFreigeben(sponsorAbh(), { token: x.token, origin: BASIS, ip: ip(), name: "Erika Beispiel", stand: x.stand });
    async function sponsorGibtFrei(erwartet: string) {
      const x = await anfrageMitVorschau(erwartet);
      expect(await freigeben(x)).toBe("freigegeben");
      return x;
    }
    /** Passt je Freigabe zum aktuellen Stand, älteste zuerst. */
    const freigaben = async () =>
      (await freigabenLesen(b.d, b.token, aktion))!.freigaben
        .toSorted((x, y) => x.zeitpunkt.localeCompare(y.zeitpunkt))
        .map((f) => f.passt);
    const freischalten = () => aktionFreischalten(b.d, { ...b.g, aktionId: aktion }, async () => {});

    // 1. Zusage und Freigabe zu 3 €.
    await vereinSagtZu("3,00 €");
    const erste = await sponsorGibtFrei("3,00 €");
    expect(await freigaben()).toEqual([true]);
    // Eine zweite Anfrage ist offen, der Sponsor hat die Vorschau mit 3 € vor sich.
    const offen = await anfrageMitVorschau("3,00 €");

    // 2. Betrag geändert: Zusage zurückgesetzt, Freigabe passt nicht mehr, Freischalten abgelehnt.
    expect(await aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder("4") })).toEqual({ art: "erledigt" });
    const [nachAenderung] = (await vereinsAktionen(abh([]), v.token))!;
    expect(nachAenderung.bitteNeuZusagen).toBe(true);
    expect(nachAenderung.zugesagtAm).toBeNull();
    expect(await freigaben()).toEqual([false]);
    expect((await freischalten()).art).toBe("ohne_freigabe");
    // Die offene Vorschau mit 3 € lässt sich nicht mehr freigeben, der erste Link gar nicht mehr.
    expect(await freigeben(offen)).toBe("stand_geaendert");
    expect(await freigeben(erste)).toBe("ungueltig");
    expect(await freigaben()).toEqual([false]);

    // 3. Verein sagt neu zu. Ohne neue Freigabe geht es weiter nicht.
    await vereinSagtZu("4,00 €");
    expect((await freischalten()).art).toBe("ohne_freigabe");

    // 4. Neue Freigabe zu 4 €, dann Freischalten mit genau dieser Freigabe.
    await sponsorGibtFrei("4,00 €");
    expect(await freigaben()).toEqual([false, true]);
    expect(await freischalten()).toMatchObject({ art: "erledigt" });
    const [{ sponsor_freigabe_id }] = await db.sql`select sponsor_freigabe_id from aktion where id = ${aktion}`;
    const [{ neueste }] = await db.sql`
      select id as neueste from sponsor_freigabe where aktion_id = ${aktion} order by zeitpunkt desc limit 1`;
    expect(sponsor_freigabe_id).toBe(neueste);

    // 5. Nach der Freischaltung lässt sich der Betrag nicht mehr ändern.
    expect(await aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder("5") })).toEqual({
      art: "schon_freigeschaltet",
    });

    // 6. Drei bestätigte Teilnahmen. Verein und Bericht zeigen 4 € je Teilnahme.
    for (let i = 0; i < 3; i++) await legeTeilnahmeAn(db.sql, v.av, await legeFanAn(db.sql, v.verein), true);
    const [laufend] = (await vereinsAktionen(abh([]), v.token))!;
    expect(laufend.stand).toMatchObject({ teilnahmen: 3, betragJeTeilnahmeCent: 400, erreichtCent: 1200 });
    const zwischen = (await berichtLesen(b.d, b.token, aktion))!;
    if (!("bericht" in zwischen) || zwischen.bericht.art !== "zwischenstand") throw new Error("kein Zwischenstand");
    expect(zwischen.bericht.summe).toEqual({ bestaetigt: 3, betrag_cent: 1200 });

    // 7. Zeit vorspulen, dann einfrieren. Nur im Test: Der Verwaltungszugang schaltet für diese
    // Transaktion die Sperr-Trigger ab; keine Rolle der Anwendung kann das.
    await db.sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update teilnahme set bestaetigt_am = now() - interval '5 days' where aktion_je_verein_id = ${v.av}`;
      await tx`update aktion set beginn = now() - interval '20 days', ende = now() - interval '3 days' where id = ${aktion}`;
    });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });

    // 8. Verein, Bericht und Auszahlung zeigen denselben Stand: 3 Teilnahmen, 12 €.
    const [abgerechnet] = (await vereinsAktionen(abh([]), v.token))!;
    expect(abgerechnet.abrechnung).toMatchObject({ gezaehlt: 3, grundbetragCent: 1200, summeCent: 1200, offenCent: 1200 });
    const abschluss = (await berichtLesen(b.d, b.token, aktion))!;
    if (!("bericht" in abschluss) || abschluss.bericht.art !== "abschluss") throw new Error("kein Abschluss");
    expect(abschluss.bericht.summe).toMatchObject({ gezaehlt: 3, grundbetrag_cent: 1200, korrekturen_cent: 0 });
    const liste = (await auszahlungslisteLesen(b.d, b.token, aktion))!;
    expect(liste.vereine).toHaveLength(1);
    expect(liste.vereine![0]).toMatchObject({ gezaehlt: 3, summe_cent: 1200, offen_cent: 1200 });
  }, 60_000);
});
