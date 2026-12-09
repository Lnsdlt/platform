import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import {
  aktionAnlegen,
  aktionenLesen,
  aktionLesen,
  aktionSpeichern,
  aktionsWerte,
  alleEinladen,
  kennungAendern,
  sponsorSpeichern,
  vereinEntfernen,
  vereinHinzufuegen,
  type AktionsFelder,
} from "./aktionen";
import { einladen, rueckzugEintragen, type VereinsAbhaengigkeiten } from "./vereine";
import { betreiberSitzungPruefwert } from "./zugang";

// Sponsor und Aktion anlegen und ändern, Vereine einer Aktion, Kennung und Einladen je Aktion
// (Plan 4a, Abschnitte 3 und 4, Zeile C1) gegen eine echte Testdatenbank. Erfundene Daten (Regel 2).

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
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

function abh(adressen: string[]): VereinsAbhaengigkeiten {
  return {
    sql: db.appSql,
    schluessel: S,
    betreiberSchluessel: BS,
    adressen,
    umgebung: "lokal",
    basisUrl: BASIS,
    sitzungSchluessel: SITZUNG,
  };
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
  return { id: id as string, token, d: abh([mail]), g: { token, origin: BASIS } };
}
type Betreiber = Awaited<ReturnType<typeof betreiber>>;

async function protokollZahl() {
  const [{ n }] = await db.sql`select count(*)::int as n from betreiber_protokoll`;
  return n as number;
}

async function eintraege(betreiberId: string, handlung: string) {
  return (
    await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${betreiberId} and handlung = ${handlung}
      order by zeitpunkt`
  ).map((z) => z.objekte as string[]);
}

/** Werte der Verlosung mit den Testwerten aus Plan 4b, Abschnitt 2. */
const MIT_VERLOSUNG = {
  verlosung: "ja",
  verlosungPreis: "Zwei Karten für ein Heimspiel",
  verlosungGewinner: "1",
  verlosungAntwortTage: "14",
  fristGewinnerTage: "90",
};

/** Formularwerte einer gültigen Aktion, wie aus dem Browser: alles Text. */
function felder(sponsor: string, mehr: Partial<Record<keyof AktionsFelder, unknown>> = {}): AktionsFelder {
  return {
    sponsor,
    titel: `Saisonstart ${++nummer}`,
    region: "Bergstraße",
    hoechstzahl: "30",
    fristFreigabeName: "1095",
    kampagnentyp: "geld_je_teilnahme",
    beginn: "2027-03-01T10:00",
    ende: "2027-04-30T18:00",
    nachfrist: "48",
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
    betrag: "3",
    obergrenze: "500",
    ...mehr,
  };
}

async function sponsor(b: Betreiber, name = `Beispiel Stadtwerke ${++nummer}`) {
  const r = await sponsorSpeichern(b.d, { ...b.g, sponsorId: "", name });
  if (r.art !== "erledigt") throw new Error(r.art);
  return r.sponsorId;
}

async function entwurf(b: Betreiber, mehr: Partial<Record<keyof AktionsFelder, unknown>> = {}) {
  const r = await aktionAnlegen(b.d, { ...b.g, ...felder(await sponsor(b), mehr) });
  if (r.art !== "erledigt") throw new Error(r.art);
  return r.aktionId;
}

async function vereinMitPerson(kurz = `SVB${++nummer}`) {
  const verein = await legeVereinAn(db.sql, `SV Beispiel ${++nummer}`);
  await db.sql`update verein set kurzname = ${kurz} where id = ${verein}`;
  await legeAnsprechpersonAn(db.sql, verein);
  return verein;
}

/** Laufende, freigeschaltete Aktion aus den Testhelfern, für das Hinzufügen nach der Freischaltung. */
async function laufend(hoechstzahlVereine = 30) {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`),
    texte,
    hoechstzahlVereine,
  });
}

describe("aktionsWerte", () => {
  const sp = "00000000-0000-4000-8000-000000000000";

  it("prüft die Fristen wie die CHECK-Bedingungen auf aktion [H1]", () => {
    const fr = (pruefFrist: string, nachfrist: string, loeschfristOhneWerbung: string) =>
      aktionsWerte(felder(sp, { pruefFrist, nachfrist, loeschfristOhneWerbung })).art;
    expect(fr("2", "47", "30")).toBe("fristen_fehler");
    expect(fr("2", "46", "30")).toBe("ok");
    expect(fr("0", "0", "30")).toBe("fristen_fehler");
    expect(fr("31", "48", "30")).toBe("fristen_fehler");
    expect(fr("30", "48", "30")).toBe("ok");
  });

  it("rechnet Beträge ohne Gleitkomma in Cent und Zeiten aus Berlin um", () => {
    const w = aktionsWerte(felder(sp, { betrag: "3,5", obergrenze: "1500,25" }));
    expect(w).toMatchObject({
      art: "ok",
      werte: {
        betrag_cent: 350,
        obergrenze_cent: 150025,
        beginn: "2027-03-01T09:00:00.000Z",
        ende: "2027-04-30T16:00:00.000Z",
        kampagnentyp: "geld_je_teilnahme",
        altersabfrage: false,
        mindestalter: null,
        text_verlosung_id: null,
      },
    });
  });

  // Kurzer Entwurf (docs/plan-pilot.md): Pflicht sind nur Sponsor, Titel, Typ, Geld und Zeitraum.
  const PFLICHT = ["sponsor", "titel", "kampagnentyp", "betrag", "obergrenze", "beginn", "ende"];

  it("hat keinen Standardwert: Fehlt ein Pflichtfeld, ist das ein Eingabefehler", () => {
    for (const k of PFLICHT) {
      expect(aktionsWerte(felder(sp, { [k]: "" })), k).toEqual({ art: "eingabe_fehler" });
      expect(aktionsWerte(felder(sp, { [k]: null })), k).toEqual({ art: "eingabe_fehler" });
    }
  });

  it("lässt eine leere Regel als null stehen, nie als Standardwert", () => {
    const regeln = { region: "region", hoechstzahl: "hoechstzahl_vereine", nachfrist: "nachfrist_stunden",
      werbeEinwilligung: "werbe_einwilligung", altersabfrage: "altersabfrage", textWerbung: "text_werbung_id" } as const;
    for (const [feld, spalte] of Object.entries(regeln)) {
      const w = aktionsWerte(felder(sp, { [feld]: "" }));
      expect(w, feld).toMatchObject({ art: "ok" });
      if (w.art === "ok") expect(w.werte[spalte], feld).toBeNull();
    }
  });

  it("weist eine ausgefüllte, aber ungültige Regel weiter ab", () => {
    expect(aktionsWerte(felder(sp, { nachfrist: "-1" }))).toEqual({ art: "eingabe_fehler" });
    expect(aktionsWerte(felder(sp, { werbeEinwilligung: "vielleicht" }))).toEqual({ art: "eingabe_fehler" });
    expect(aktionsWerte(felder(sp, { textWerbung: "keine-kennung" }))).toEqual({ art: "eingabe_fehler" });
  });

  it("verlangt das Mindestalter genau mit der Altersabfrage und den Verlosungstext genau mit der Verlosung", () => {
    expect(aktionsWerte(felder(sp, { altersabfrage: "ja", mindestalter: "" }))).toEqual({ art: "eingabe_fehler" });
    // Ausgeblendete Felder ohne „ja“ werden nicht gelesen (docs/plan-pilot.md, PR 4).
    expect(aktionsWerte(felder(sp, { altersabfrage: "nein", mindestalter: "16" }))).toMatchObject({
      werte: { altersabfrage: false, mindestalter: null },
    });
    expect(aktionsWerte(felder(sp, { altersabfrage: "ja", mindestalter: "16" }))).toMatchObject({
      werte: { altersabfrage: true, mindestalter: 16 },
    });
    expect(aktionsWerte(felder(sp, { verlosung: "ja", textVerlosung: "" }))).toEqual({ art: "eingabe_fehler" });
    expect(aktionsWerte(felder(sp, { verlosung: "nein", textVerlosung: sp }))).toMatchObject({
      werte: { verlosung: false, text_verlosung_id: null },
    });
    // Ohne Verlosung keine Kopplung, auch wenn das ausgeblendete Feld „ja“ hätte; offene Verlosung lässt sie offen.
    expect(aktionsWerte(felder(sp, { verlosung: "nein", gekoppelt: "ja" }))).toMatchObject({
      werte: { verlosung_an_werbung_gekoppelt: false },
    });
    expect(aktionsWerte(felder(sp, { verlosung: "nein", gekoppelt: "" }))).toMatchObject({
      werte: { verlosung_an_werbung_gekoppelt: false },
    });
    expect(aktionsWerte(felder(sp, { verlosung: "", gekoppelt: "" }))).toMatchObject({
      werte: { verlosung: null, verlosung_an_werbung_gekoppelt: null },
    });
  });

  it("verlangt Preis, Gewinnerzahl, Antwortfrist und Frist für Gewinner genau mit der Verlosung (Plan 4b, H2)", () => {
    const mit = { ...MIT_VERLOSUNG, textVerlosung: texte.verlosung };
    expect(aktionsWerte(felder(sp, mit))).toMatchObject({
      art: "ok",
      werte: {
        verlosung: true,
        verlosung_preis: "Zwei Karten für ein Heimspiel",
        verlosung_gewinner: 1,
        verlosung_antwort_tage: 14,
        frist_gewinner_tage: 90,
      },
    });
    expect(aktionsWerte(felder(sp))).toMatchObject({
      werte: { verlosung_preis: null, verlosung_gewinner: null, verlosung_antwort_tage: null, frist_gewinner_tage: null },
    });
    for (const k of ["verlosungPreis", "verlosungGewinner", "verlosungAntwortTage", "fristGewinnerTage"] as const) {
      expect(aktionsWerte(felder(sp, { ...mit, [k]: "" })), k).toEqual({ art: "eingabe_fehler" });
      // Ohne Verlosung sind die Felder ausgeblendet und werden nicht gelesen (docs/plan-pilot.md, PR 4).
      expect(aktionsWerte(felder(sp, { [k]: MIT_VERLOSUNG[k] })), k).toMatchObject({
        art: "ok",
        werte: { verlosung_preis: null, verlosung_gewinner: null, verlosung_antwort_tage: null, frist_gewinner_tage: null },
      });
    }
    for (const g of ["0", "11", "1,5"]) {
      expect(aktionsWerte(felder(sp, { ...mit, verlosungGewinner: g })), g).toEqual({ art: "eingabe_fehler" });
    }
    expect(aktionsWerte(felder(sp, { ...mit, verlosungGewinner: "10" }))).toMatchObject({ art: "ok" });
    expect(aktionsWerte(felder(sp, { ...mit, verlosungPreis: "x".repeat(201) }))).toEqual({ art: "eingabe_fehler" });
    expect(aktionsWerte(felder(sp, { ...mit, verlosungPreis: "Karte\u0000" }))).toEqual({ art: "eingabe_fehler" });
  });

  it("verlangt mit Verlosung eine Löschfrist von mindestens Prüffrist plus 14 Tagen (H1)", () => {
    const mit = { ...MIT_VERLOSUNG, textVerlosung: texte.verlosung };
    expect(aktionsWerte(felder(sp, { ...mit, pruefFrist: "14", loeschfristOhneWerbung: "27" }))).toEqual({
      art: "fristen_fehler",
    });
    expect(aktionsWerte(felder(sp, { ...mit, pruefFrist: "14", loeschfristOhneWerbung: "28" }))).toMatchObject({ art: "ok" });
    // Ohne Verlosung reicht die Prüffrist.
    expect(aktionsWerte(felder(sp, { pruefFrist: "14", loeschfristOhneWerbung: "14" }))).toMatchObject({ art: "ok" });
  });

  it("weist falsche Beträge, eine Obergrenze unter dem Betrag und ein Ende vor dem Beginn ab", () => {
    for (const betrag of ["3,999", "-3", "0"]) {
      expect(aktionsWerte(felder(sp, { betrag })), betrag).toEqual({ art: "eingabe_fehler" });
    }
    expect(aktionsWerte(felder(sp, { betrag: "5", obergrenze: "4,99" }))).toEqual({ art: "betrag_fehler" });
    expect(aktionsWerte(felder(sp, { ende: "2027-03-01T10:00" }))).toEqual({ art: "eingabe_fehler" });
    expect(aktionsWerte(felder(sp, { hoechstzahl: "1001" }))).toEqual({ art: "eingabe_fehler" });
    expect(aktionsWerte(felder(sp, { werbeEinwilligung: "vielleicht" }))).toEqual({ art: "eingabe_fehler" });
  });

  it("weist Zeiten ab, die es wegen der Zeitumstellung nicht oder doppelt gibt", () => {
    expect(aktionsWerte(felder(sp, { beginn: "2027-03-28T02:30" }))).toEqual({ art: "zeit_gibt_es_nicht" });
    expect(aktionsWerte(felder(sp, { ende: "2027-10-31T02:30" }))).toEqual({ art: "zeit_doppelt" });
  });
});

describe("Sponsor", () => {
  it("legt an und ändert den Namen mit Zeichenprüfung und Protokolleintrag", async () => {
    const b = await betreiber();
    const id = await sponsor(b, "Beispiel Stadtwerke");
    expect(await eintraege(b.id, "sponsor_angelegt")).toEqual([[id]]);
    expect(await sponsorSpeichern(b.d, { ...b.g, sponsorId: id, name: "Beispiel Werke 😀" })).toEqual({
      art: "schriftzeichen",
    });
    expect(await sponsorSpeichern(b.d, { ...b.g, sponsorId: "", name: "Name 😀" })).toEqual({ art: "schriftzeichen" });
    expect(await sponsorSpeichern(b.d, { ...b.g, sponsorId: id, name: "" })).toEqual({ art: "eingabe_fehler" });
    expect(await sponsorSpeichern(b.d, { ...b.g, sponsorId: id, name: "Beispiel Werke Süd" })).toEqual({
      art: "erledigt",
      sponsorId: id,
    });
    const [s] = await db.sql`select name from sponsor where id = ${id}`;
    expect(s.name).toBe("Beispiel Werke Süd");
    expect(await eintraege(b.id, "sponsor_geaendert")).toEqual([[id]]);
    expect(
      await sponsorSpeichern(b.d, { ...b.g, sponsorId: "00000000-0000-4000-8000-000000000000", name: "X" }),
    ).toEqual({ art: "nicht_gefunden" });
  });

  it("lehnt das Umbenennen ab, solange eine freigeschaltete Aktion an ihm hängt", async () => {
    const b = await betreiber();
    const id = await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`);
    await legeAktionAn(db.sql, { sponsorId: id, texte });
    expect(await sponsorSpeichern(b.d, { ...b.g, sponsorId: id, name: "Neuer Name" })).toEqual({
      art: "schon_freigeschaltet",
    });
  });
});

describe("Aktion anlegen und speichern", () => {
  it("legt die Aktion im Entwurf mit Geld-Zeile an und zeigt sie in Liste und Seite", async () => {
    const b = await betreiber();
    const sp = await sponsor(b);
    const r = await aktionAnlegen(b.d, { ...b.g, ...felder(sp, { betrag: "0,29", obergrenze: "10" }) });
    if (r.art !== "erledigt") throw new Error(r.art);
    const [a] = await db.sql`
      select a.status, a.region, a.hoechstzahl_vereine, a.frist_freigabe_name_tage, a.beginn, g.betrag_cent, g.obergrenze_cent
      from aktion a join aktion_geld_je_teilnahme g on g.aktion_id = a.id where a.id = ${r.aktionId}`;
    expect(a).toMatchObject({
      status: "entwurf",
      region: "Bergstraße",
      hoechstzahl_vereine: 30,
      frist_freigabe_name_tage: 1095,
      beginn: new Date("2027-03-01T09:00:00Z"),
      betrag_cent: 29,
      obergrenze_cent: 1000,
    });
    expect(await eintraege(b.id, "aktion_angelegt")).toEqual([[r.aktionId]]);
    const liste = await aktionenLesen(b.d, b.token);
    expect(liste!.aktionen.find((x) => x.id === r.aktionId)).toMatchObject({ zustand: "entwurf", vereine: 0 });
    expect(liste!.sponsoren.some((s) => s.id === sp)).toBe(true);
    expect(liste!.texte.datenschutz.some((t) => t.id === texte.datenschutz)).toBe(true);
    const seite = await aktionLesen(b.d, b.token, r.aktionId);
    expect(seite).toMatchObject({ id: r.aktionId, betrag_cent: 29, obergrenze_cent: 1000, vereine: [] });
  });

  it("speichert die Werte der Verlosung über die Hüllen und zeigt sie auf der Seite der Aktion (H2)", async () => {
    const b = await betreiber();
    const sp = await sponsor(b);
    const mit = { ...MIT_VERLOSUNG, textVerlosung: texte.verlosung };
    const r = await aktionAnlegen(b.d, { ...b.g, ...felder(sp, mit) });
    if (r.art !== "erledigt") throw new Error(r.art);
    expect(await aktionLesen(b.d, b.token, r.aktionId)).toMatchObject({
      verlosung: true,
      verlosung_preis: "Zwei Karten für ein Heimspiel",
      verlosung_gewinner: 1,
      verlosung_antwort_tage: 14,
      frist_gewinner_tage: 90,
    });
    expect(
      await aktionSpeichern(b.d, { ...b.g, aktionId: r.aktionId, ...felder(sp, { ...mit, verlosungGewinner: "3", fristGewinnerTage: "60" }) }),
    ).toMatchObject({ art: "erledigt" });
    expect(await aktionLesen(b.d, b.token, r.aktionId)).toMatchObject({ verlosung_gewinner: 3, frist_gewinner_tage: 60 });
    // Verlosung aus: alle vier Werte leer.
    expect(await aktionSpeichern(b.d, { ...b.g, aktionId: r.aktionId, ...felder(sp) })).toMatchObject({ art: "erledigt" });
    expect(await aktionLesen(b.d, b.token, r.aktionId)).toMatchObject({
      verlosung: false,
      verlosung_preis: null,
      verlosung_gewinner: null,
      verlosung_antwort_tage: null,
      frist_gewinner_tage: null,
    });
  });

  it("wählt Einwilligungstexte nur aus vorhandenen Versionen der passenden Art", async () => {
    const b = await betreiber();
    const sp = await sponsor(b);
    const unbekannt = "00000000-0000-4000-8000-000000000000";
    for (const mehr of [
      { textDatenschutz: texte.werbung },
      { textWerbung: texte.datenschutz },
      { textDatenschutz: unbekannt },
      { ...MIT_VERLOSUNG, textVerlosung: texte.datenschutz },
    ]) {
      expect(await aktionAnlegen(b.d, { ...b.g, ...felder(sp, mehr) }), JSON.stringify(mehr)).toEqual({
        art: "eingabe_fehler",
      });
    }
    expect(await aktionAnlegen(b.d, { ...b.g, ...felder(sp, { ...MIT_VERLOSUNG, textVerlosung: texte.verlosung, gekoppelt: "ja" }) })).toMatchObject({
      art: "erledigt",
    });
    expect(await aktionAnlegen(b.d, { ...b.g, ...felder(unbekannt) })).toEqual({ art: "nicht_gefunden" });
  });

  it("die Datenbank weist auch direkt Verlosungstext ohne Verlosung und Verlosung ohne Text ab", async () => {
    const b = await betreiber();
    const sp = await sponsor(b);
    const w = aktionsWerte(felder(sp));
    if (w.art !== "ok") throw new Error(w.art);
    const pw = betreiberSitzungPruefwert(BS, b.token);
    for (const falsch of [
      { ...w.werte, verlosung: false, text_verlosung_id: texte.verlosung },
      { ...w.werte, verlosung: true, text_verlosung_id: null },
      { ...w.werte, titel: undefined },
    ]) {
      await expect(
        db.appSql.begin(async (tx) => {
          await tx.unsafe("set local role betreiber_zugang");
          return tx`select intern.betreiber_aktion_anlegen(${pw}, ${b.d.adressen}, ${tx.json(falsch as never)})`;
        }),
      ).rejects.toMatchObject({ code: expect.stringMatching(/^23514|23502$/) });
    }
  });

  it("speichert alle Felder im Entwurf, setzt Zusagen bei geänderten Werten zurück und sperrt nach der Freischaltung", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const verein = await vereinMitPerson();
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein, true);
    const [{ sponsor_id }] = await db.sql`select sponsor_id from aktion where id = ${aktion}`;
    // Titel, Region und Fristen gehören nicht zu den zugesagten Werten: Die Zusage bleibt.
    expect(
      await aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder(sponsor_id, { region: "Ried", fristFreigabeName: "10" }) }),
    ).toEqual({ art: "erledigt" });
    let [z] = await db.sql`select zugesagt_am from aktion_je_verein where id = ${av}`;
    expect(z.zugesagt_am).not.toBeNull();
    expect(
      await aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder(sponsor_id, { region: "Odenwald", betrag: "4" }) }),
    ).toEqual({ art: "erledigt" });
    [z] = await db.sql`select zugesagt_am from aktion_je_verein where id = ${av}`;
    expect(z.zugesagt_am).toBeNull();
    const [a] = await db.sql`
      select a.region, g.betrag_cent from aktion a join aktion_geld_je_teilnahme g on g.aktion_id = a.id
      where a.id = ${aktion}`;
    expect(a).toEqual({ region: "Odenwald", betrag_cent: 400 });
    expect(await eintraege(b.id, "aktion_geaendert")).toEqual([[aktion], [aktion]]);

    await freischaltenFuerTests(db.sql, aktion);
    expect(await aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder(sponsor_id) })).toEqual({
      art: "schon_freigeschaltet",
    });
  });

  it("wechselt den Sponsor und lehnt eine unbekannte Aktion ab", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const neu = await sponsor(b);
    expect(await aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder(neu) })).toEqual({ art: "erledigt" });
    const [a] = await db.sql`select sponsor_id from aktion where id = ${aktion}`;
    expect(a.sponsor_id).toBe(neu);
    expect(
      await aktionSpeichern(b.d, { ...b.g, aktionId: "00000000-0000-4000-8000-000000000000", ...felder(neu) }),
    ).toEqual({ art: "nicht_gefunden" });
  });
});

describe("Vereine einer Aktion", () => {
  it("fügt hinzu mit Kennung aus dem Kurznamen und lehnt einen Verein zweimal ab", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const verein = await vereinMitPerson("TSG 1896 Bürstadt");
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: verein })).toEqual({
      art: "erledigt",
      uebernommen: false,
    });
    const [av] = await db.sql`select id, kennung from aktion_je_verein where aktion_id = ${aktion}`;
    expect(av.kennung).toMatch(/^tsg-1896-buerstadt-[a-z0-9]{4}$/);
    expect(await eintraege(b.id, "verein_hinzugefuegt")).toEqual([[aktion, verein, av.id]]);
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: verein })).toEqual({ art: "schon_dabei" });
    const seite = await aktionLesen(b.d, b.token, aktion);
    expect(seite!.vereine).toEqual([
      expect.objectContaining({ aktion_je_verein_id: av.id, kennung: av.kennung, eingeladen: false, zugesagt: false }),
    ]);
    expect(seite!.verfuegbar.some((v) => v.id === verein)).toBe(false);
  });

  it("zieht bei einer Kollision der Kennung neu, höchstens fünfmal", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const v1 = await vereinMitPerson("Gleich");
    const v2 = await vereinMitPerson("Gleich");
    const v3 = await vereinMitPerson("Gleich");
    const immerA = () => 0;
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: v1 }, immerA)).toMatchObject({ art: "erledigt" });
    // Erst fest dieselbe Kennung, beim dritten Versuch eine andere.
    let zug = 0;
    const erstGleich = () => (++zug <= 8 ? 0 : 1);
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: v2 }, erstGleich)).toMatchObject({
      art: "erledigt",
    });
    await expect(vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: v3 }, immerA)).rejects.toThrow(
      /Kennung/,
    );
    const [{ n }] = await db.sql`select count(*)::int as n from aktion_je_verein where verein_id = ${v3}`;
    expect(n).toBe(0);
  });

  it("nach der Freischaltung: bis zur Höchstzahl, mit Übernahme, nicht nach dem Ende", async () => {
    const b = await betreiber();
    // Höchstzahl 3: Der Hilfsverein des Testhelfers zählt mit (Plan 4a, Abschnitt 5).
    const aktion = await laufend(3);
    // Verein mit gültiger Zusage aus einer früheren freigeschalteten Aktion: wird übernommen.
    const mitZusage = await vereinMitPerson();
    const frueher = await laufend();
    await legeAktionJeVereinAn(db.sql, frueher, mitZusage, true);
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: mitZusage })).toEqual({
      art: "erledigt",
      uebernommen: true,
    });
    const [z] = await db.sql`
      select z.art from zusage z join aktion_je_verein av on av.id = z.aktion_je_verein_id
      where av.aktion_id = ${aktion} and av.verein_id = ${mitZusage}`;
    expect(z.art).toBe("uebernommen");
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: await vereinMitPerson() })).toEqual({
      art: "erledigt",
      uebernommen: false,
    });
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: await vereinMitPerson() })).toEqual({
      art: "hoechstzahl",
    });

    const vorbei = await legeAktionAn(db.sql, {
      sponsorId: await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`),
      texte,
      beginn: new Date(Date.now() - 10 * TAG),
      ende: new Date(Date.now() - 1000),
    });
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: vorbei, vereinId: await vereinMitPerson() })).toEqual({
      art: "beendet",
    });
  });

  it("keine Übernahme aus einem zurückgezogenen Verein", async () => {
    const b = await betreiber();
    const verein = await vereinMitPerson();
    const frueher = await laufend();
    const quelle = await legeAktionJeVereinAn(db.sql, frueher, verein, true);
    expect(await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: quelle, grund: "sonstiges" })).toMatchObject({
      art: "erledigt",
    });
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: await laufend(), vereinId: verein })).toEqual({
      art: "erledigt",
      uebernommen: false,
    });
  });

  it("Höchstzahl: nach der Freischaltung zurückgezogene zählen, im Entwurf zurückgezogene nicht", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b, { hoechstzahl: "2" });
    const v1 = await vereinMitPerson();
    const v2 = await vereinMitPerson();
    for (const v of [v1, v2]) await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: v });
    const [a1] = await db.sql`select id from aktion_je_verein where verein_id = ${v1} and aktion_id = ${aktion}`;
    await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: a1.id, grund: "wunsch_des_vereins" });
    // Im Entwurf zurückgezogen: zählt nicht, ein dritter Verein passt.
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: await vereinMitPerson() })).toMatchObject({
      art: "erledigt",
    });
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: await vereinMitPerson() })).toEqual({
      art: "hoechstzahl",
    });
    expect((await aktionLesen(b.d, b.token, aktion))!.vereine_gezaehlt).toBe(2);

    const lauf = await laufend(2);
    const l1 = await legeAktionJeVereinAn(db.sql, lauf, await vereinMitPerson(), true);
    await legeAktionJeVereinAn(db.sql, lauf, await vereinMitPerson(), true);
    await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: l1, grund: "sonstiges" });
    // Nach der Freischaltung zurückgezogen: zählt weiter.
    expect(await vereinHinzufuegen(b.d, { ...b.g, aktionId: lauf, vereinId: await vereinMitPerson() })).toEqual({
      art: "hoechstzahl",
    });
  });

  it("entfernt nur im Entwurf und nur ohne abhängige Zeilen", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const frei = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), false);
    const mitZusage = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), true);
    const mitRueckzug = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), false);
    await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: mitRueckzug, grund: "sonstiges" });
    const mitKi = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), false);
    const [{ verein_id: kiVerein }] = await db.sql`select verein_id from aktion_je_verein where id = ${mitKi}`;
    await db.sql`
      insert into ki_aufruf (aktion_je_verein_id, verein_id, kanal, tonlage, ergebnis)
      values (${mitKi}, ${kiVerein}, 'whatsapp', 'locker', 'laeuft')`;
    const mitText = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), false);
    const [{ verein_id: textVerein }] = await db.sql`select verein_id from aktion_je_verein where id = ${mitText}`;
    const [{ id: vorlage }] = await db.sql`
      insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
      values ('geld_je_teilnahme', 'whatsapp', 'locker', ${1000 + ++nummer}, 'Erfundener Rahmentext') returning id`;
    await db.sql`
      insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
      values (${mitText}, ${textVerein}, 'whatsapp', 'locker', 'Erfundener Rahmentext', 'vorlage', ${vorlage})`;
    expect(await vereinEntfernen(b.d, { ...b.g, aktionJeVereinId: frei })).toEqual({ art: "erledigt" });
    for (const av of [mitZusage, mitRueckzug, mitKi, mitText]) {
      expect(await vereinEntfernen(b.d, { ...b.g, aktionJeVereinId: av }), av).toEqual({ art: "abhaengig" });
    }
    const [{ n }] = await db.sql`select count(*)::int as n from aktion_je_verein where aktion_id = ${aktion}`;
    expect(n).toBe(4);
    expect(await eintraege(b.id, "verein_entfernt")).toEqual([[aktion, expect.any(String), frei]]);
    expect(await vereinEntfernen(b.d, { ...b.g, aktionJeVereinId: frei })).toEqual({ art: "nicht_gefunden" });

    const lauf = await laufend();
    const drin = await legeAktionJeVereinAn(db.sql, lauf, await vereinMitPerson(), false);
    expect(await vereinEntfernen(b.d, { ...b.g, aktionJeVereinId: drin })).toEqual({ art: "schon_freigeschaltet" });
  });
});

describe("Kennung ändern", () => {
  it("ändert bis zur Freischaltung mit derselben Prüfung, danach nicht mehr", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const av = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), false);
    const andere = await legeAktionJeVereinAn(db.sql, aktion, await vereinMitPerson(), false);
    const [{ kennung: vergeben }] = await db.sql`select kennung from aktion_je_verein where id = ${andere}`;
    const neu = `tsg-neu-${++nummer}`;
    expect(await kennungAendern(b.d, { ...b.g, aktionJeVereinId: av, kennung: neu })).toEqual({ art: "erledigt" });
    expect(await eintraege(b.id, "kennung_geaendert")).toEqual([[aktion, av]]);
    for (const falsch of ["-abc", "ab", "a".repeat(61), "Gross", "mit leer", "muster-vorschau"]) {
      expect(await kennungAendern(b.d, { ...b.g, aktionJeVereinId: av, kennung: falsch }), falsch).toEqual({
        art: "eingabe_fehler",
      });
    }
    expect(await kennungAendern(b.d, { ...b.g, aktionJeVereinId: av, kennung: vergeben })).toEqual({
      art: "kennung_vergeben",
    });
    await freischaltenFuerTests(db.sql, aktion);
    expect(await kennungAendern(b.d, { ...b.g, aktionJeVereinId: av, kennung: `spaeter-${nummer}` })).toEqual({
      art: "schon_freigeschaltet",
    });
    // Auch direkt in der Datenbank: Der Trigger lehnt ab.
    await expect(db.sql`update aktion_je_verein set kennung = ${`direkt-${nummer}`} where id = ${av}`).rejects.toThrow(
      /unveränderlich/,
    );
    const [k] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
    expect(k.kennung).toBe(neu);
  });

  it("die Datenbank vergibt muster-vorschau nie", async () => {
    const aktion = await legeAktionAn(db.sql, { sponsorId: await legeSponsorAn(db.sql), texte, freischalten: false });
    await expect(
      db.sql`insert into aktion_je_verein (aktion_id, verein_id, kennung) values (${aktion}, ${await vereinMitPerson()}, 'muster-vorschau')`,
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("Einladen je Aktion", () => {
  it("nennt die Aktion in der Mail, trägt die Kennung ins Protokoll und zeigt „eingeladen“", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const verein = await vereinMitPerson();
    await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: verein });
    const [av] = await db.sql`select id from aktion_je_verein where aktion_id = ${aktion}`;
    const r = await einladen(b.d, { ...b.g, vereinId: verein, aktionJeVereinId: av.id });
    if (r.art !== "erledigt") throw new Error(r.art);
    const [{ titel }] = await db.sql`select titel from aktion where id = ${aktion}`;
    expect(r.mail.text).toContain(titel);
    const [eintrag] = await eintraege(b.id, "eingeladen");
    expect(eintrag[2]).toBe(av.id);
    expect((await aktionLesen(b.d, b.token, aktion))!.vereine[0].eingeladen).toBe(true);
    // verein_link bleibt ohne Bezug zur Aktion.
    const spalten = await db.sql`
      select column_name from information_schema.columns where table_name = 'verein_link' and column_name like '%aktion%'`;
    expect(spalten).toHaveLength(0);
    // Eine aktion_je_verein eines anderen Vereins wird abgelehnt.
    const fremd = await vereinMitPerson();
    expect(await einladen(b.d, { ...b.g, vereinId: fremd, aktionJeVereinId: av.id })).toEqual({ art: "nicht_gefunden" });
  });

  it("lädt alle noch nicht eingeladenen ein, ohne zurückgezogene und ohne Vereine ohne Person", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const schon = await vereinMitPerson();
    const offen1 = await vereinMitPerson();
    const offen2 = await vereinMitPerson();
    const zurueck = await vereinMitPerson();
    const ohnePerson = await vereinMitPerson();
    await db.sql`update ansprechperson set ersetzt_am = now() where verein_id = ${ohnePerson}`;
    for (const v of [schon, offen1, offen2, zurueck, ohnePerson]) {
      await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: v });
    }
    const ids = Object.fromEntries(
      (await db.sql`select verein_id, id from aktion_je_verein where aktion_id = ${aktion}`).map((z) => [z.verein_id, z.id]),
    );
    await einladen(b.d, { ...b.g, vereinId: schon, aktionJeVereinId: ids[schon] });
    await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: ids[zurueck], grund: "sonstiges" });
    // Die Vorschau zeigt alle Vereine der Aktion; geschickt wird nur, wer noch offen ist.
    const alle = Object.values(ids) as string[];
    const r = await alleEinladen(b.d, { ...b.g, aktionId: aktion, auswahl: alle });
    if (r.art !== "erledigt") throw new Error(r.art);
    expect(r.mails).toHaveLength(2);
    const eingeladen = (await eintraege(b.id, "eingeladen")).map((o) => o[2]);
    expect(eingeladen.sort()).toEqual([ids[schon], ids[offen1], ids[offen2]].sort());
    const zweites = await alleEinladen(b.d, { ...b.g, aktionId: aktion, auswahl: alle });
    expect(zweites).toEqual({ art: "erledigt", mails: [], unvollstaendig: false });
  });

  it("lädt genau die Vereine aus der Vorschau ein, keinen später hinzugekommenen; leere Auswahl ist ein Fehler", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const gezeigt = await vereinMitPerson();
    const spaeter = await vereinMitPerson();
    await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: gezeigt });
    const [{ id: av }] = await db.sql`select id from aktion_je_verein where aktion_id = ${aktion}`;
    await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: spaeter });
    const r = await alleEinladen(b.d, { ...b.g, aktionId: aktion, auswahl: [av] });
    expect(r).toMatchObject({ art: "erledigt" });
    expect((r as { mails: unknown[] }).mails).toHaveLength(1);
    expect((await eintraege(b.id, "eingeladen")).map((o) => o[2])).toEqual([av]);
    expect(await alleEinladen(b.d, { ...b.g, aktionId: aktion, auswahl: [] })).toEqual({ art: "eingabe_fehler" });
    expect(await alleEinladen(b.d, { ...b.g, aktionId: aktion, auswahl: ["keine-kennung"] })).toEqual({ art: "eingabe_fehler" });
  });

  it("bricht „alle einladen“ unterwegs ab, gehen die Mails der schon Eingeladenen trotzdem hinaus", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    for (let i = 0; i < 3; i++) await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: await vereinMitPerson() });
    // Der zweite Eintrag „eingeladen“ dieses Betreibers scheitert unerwartet.
    await db.sql.unsafe(`
      create function public.zweite_einladung_verweigern() returns trigger language plpgsql as $$
      begin
        if new.handlung = 'eingeladen' and exists (
          select 1 from public.betreiber_protokoll p where p.betreiber_id = new.betreiber_id and p.handlung = 'eingeladen') then
          raise exception 'kein zweiter Eintrag' using errcode = 'HTF99';
        end if;
        return new;
      end $$;
      create trigger zweite_einladung_verweigern before insert on public.betreiber_protokoll
        for each row execute function public.zweite_einladung_verweigern();`);
    const alle = (await db.sql`select id from aktion_je_verein where aktion_id = ${aktion}`).map((z) => z.id as string);
    try {
      const r = await alleEinladen(b.d, { ...b.g, aktionId: aktion, auswahl: alle });
      expect(r).toMatchObject({ art: "erledigt", unvollstaendig: true });
      expect((r as { mails: unknown[] }).mails).toHaveLength(1);
      expect(await eintraege(b.id, "eingeladen")).toHaveLength(1);
    } finally {
      await db.sql.unsafe(`
        drop trigger zweite_einladung_verweigern on public.betreiber_protokoll;
        drop function public.zweite_einladung_verweigern();`);
    }
  });

  it("lädt einen zurückgezogenen Verein nicht im Rahmen der Aktion ein", async () => {
    const b = await betreiber();
    const verein = await vereinMitPerson();
    const av = await legeAktionJeVereinAn(db.sql, await laufend(), verein, true);
    await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: av, grund: "sonstiges" });
    expect(await einladen(b.d, { ...b.g, vereinId: verein, aktionJeVereinId: av })).toEqual({
      art: "schon_zurueckgezogen",
    });
  });
});

describe("Liste erlaubter Felder", () => {
  it("Lesefunktionen geben keine Personendaten heraus und schreiben kein Protokoll", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const verein = await vereinMitPerson();
    await vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: verein });
    const [{ email }] = await db.sql`select email from ansprechperson where verein_id = ${verein}`;
    const vorher = await protokollZahl();
    const liste = await aktionenLesen(b.d, b.token);
    const seite = await aktionLesen(b.d, b.token, aktion);
    expect(await protokollZahl()).toBe(vorher);
    expect(JSON.stringify([liste, seite])).not.toContain(email);
    expect(Object.keys(liste!).sort()).toEqual(["aktionen", "sponsoren", "texte"]);
    expect(Object.keys(liste!.aktionen[0]).sort()).toEqual(
      ["abgerechnet", "beginn", "einfrieren_ab", "ende", "id", "offene_auszahlungen", "region", "sponsor", "titel", "vereine", "zustand"].sort(),
    );
    expect(Object.keys(seite!.vereine[0]).sort()).toEqual(
      [
        "abrechnung", "aktion_je_verein_id", "ansprechperson", "auffaellig", "eingeladen", "kennung", "letzte_teilnahme", "name", "teilnahmen",
        "teilnahmen_7_tage", "verein_id", "zugesagt", "zurueckgezogen",
      ].sort(),
    );
    expect(Object.keys(seite!.verfuegbar[0]).sort()).toEqual(["id", "kurzname", "name"]);
    expect(await aktionLesen(b.d, b.token, "keine-uuid")).toBeNull();
    expect(await aktionLesen(b.d, b.token, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("Schutz jeder Handlung", () => {
  async function alleHandlungen(b: Betreiber, d: VereinsAbhaengigkeiten, g: { token: string; origin: string | null }) {
    const aktion = await entwurf(b);
    const sp = (await db.sql`select sponsor_id from aktion where id = ${aktion}`)[0].sponsor_id as string;
    const verein = await vereinMitPerson();
    const avVerein = await vereinMitPerson();
    const av = await legeAktionJeVereinAn(db.sql, aktion, avVerein, false);
    const vorher = await zustand(aktion, sp);
    const ergebnisse = [
      await sponsorSpeichern(d, { ...g, sponsorId: "", name: "Sponsor Schutz" }),
      await sponsorSpeichern(d, { ...g, sponsorId: sp, name: "Sponsor Geändert" }),
      await aktionAnlegen(d, { ...g, ...felder(sp, { titel: "Aktion Schutz" }) }),
      await aktionSpeichern(d, { ...g, aktionId: aktion, ...felder(sp, { titel: "Aktion Geändert" }) }),
      await vereinHinzufuegen(d, { ...g, aktionId: aktion, vereinId: verein }),
      await vereinEntfernen(d, { ...g, aktionJeVereinId: av }),
      await kennungAendern(d, { ...g, aktionJeVereinId: av, kennung: `geaendert-${++nummer}` }),
      await einladen(d, { ...g, vereinId: avVerein, aktionJeVereinId: av }),
      await alleEinladen(d, { ...g, aktionId: aktion, auswahl: [av] }),
    ].map((r) => r.art);
    return { ergebnisse, unveraendert: async () => expect(await zustand(aktion, sp)).toEqual(vorher) };
  }

  async function zustand(aktion: string, sp: string) {
    return {
      sponsor: (await db.sql`select name from sponsor where id = ${sp}`)[0].name,
      titel: (await db.sql`select titel from aktion where id = ${aktion}`)[0].titel,
      vereine: (await db.sql`select id, kennung from aktion_je_verein where aktion_id = ${aktion} order by id`).map((z) => ({ ...z })),
      schutz: (await db.sql`select count(*)::int as n from aktion where titel = 'Aktion Schutz'`)[0].n,
      sponsorSchutz: (await db.sql`select count(*)::int as n from sponsor where name = 'Sponsor Schutz'`)[0].n,
      links: (await db.sql`select count(*)::int as n from verein_link`)[0].n,
    };
  }

  for (const [fall, origin] of [
    ["ohne Origin", null],
    ["mit fremdem Origin", "https://boese.invalid"],
  ] as const) {
    it(`lehnt jede Handlung ${fall} ab`, async () => {
      const b = await betreiber();
      const vorher = await protokollZahl();
      const r = await alleHandlungen(b, b.d, { token: b.token, origin });
      expect(new Set(r.ergebnisse)).toEqual(new Set(["abgelehnt"]));
      await r.unveraendert();
      expect(await protokollZahl()).toBe(vorher + 2);
    });
  }

  it("lehnt jede Handlung ohne Sitzung, mit Vorsitzung oder mit entfernter Adresse ab", async () => {
    const vor = await betreiber("vorsitzung");
    const b = await betreiber();
    for (const [d, token] of [
      [vor.d, vor.token],
      [b.d, neuesToken()],
      [abh([`entfernt-${++nummer}@beispiel.invalid`]), b.token],
    ] as const) {
      const r = await alleHandlungen(b, d, { token, origin: BASIS });
      expect(new Set(r.ergebnisse)).toEqual(new Set(["ungueltig"]));
      await r.unveraendert();
    }
    expect(await aktionenLesen(vor.d, vor.token)).toBeNull();
  });

  it("ohne Protokolleintrag keine Handlung", async () => {
    const b = await betreiber();
    const aktion = await entwurf(b);
    const sp = (await db.sql`select sponsor_id from aktion where id = ${aktion}`)[0].sponsor_id as string;
    const verein = await vereinMitPerson();
    const avVerein = await vereinMitPerson();
    const av = await legeAktionJeVereinAn(db.sql, aktion, avVerein, false);
    const vorher = {
      vereine: (await db.sql`select id, kennung from aktion_je_verein where aktion_id = ${aktion} order by id`).map((z) => ({ ...z })),
      aktionen: (await db.sql`select count(*)::int as n from aktion`)[0].n,
      sponsoren: (await db.sql`select count(*)::int as n from sponsor`)[0].n,
    };
    await db.sql.unsafe(`
      create function public.protokoll_verweigern() returns trigger language plpgsql as
        $$ begin raise exception 'kein Eintrag' using errcode = 'HTF99'; end $$;
      create trigger protokoll_verweigern before insert on public.betreiber_protokoll
        for each row execute function public.protokoll_verweigern();`);
    try {
      for (const aufruf of [
        () => sponsorSpeichern(b.d, { ...b.g, sponsorId: "", name: "Sponsor Ohne Eintrag" }),
        () => sponsorSpeichern(b.d, { ...b.g, sponsorId: sp, name: "Sponsor Ohne Eintrag" }),
        () => aktionAnlegen(b.d, { ...b.g, ...felder(sp) }),
        () => aktionSpeichern(b.d, { ...b.g, aktionId: aktion, ...felder(sp, { region: "Ohne Eintrag" }) }),
        () => vereinHinzufuegen(b.d, { ...b.g, aktionId: aktion, vereinId: verein }),
        () => vereinEntfernen(b.d, { ...b.g, aktionJeVereinId: av }),
        () => kennungAendern(b.d, { ...b.g, aktionJeVereinId: av, kennung: `ohne-eintrag-${++nummer}` }),
        () => einladen(b.d, { ...b.g, vereinId: verein }),
        () => einladen(b.d, { ...b.g, vereinId: avVerein, aktionJeVereinId: av }),
      ]) {
        await expect(aufruf()).rejects.toMatchObject({ code: "HTF99" });
      }
      expect({
        vereine: (await db.sql`select id, kennung from aktion_je_verein where aktion_id = ${aktion} order by id`).map((z) => ({ ...z })),
        aktionen: (await db.sql`select count(*)::int as n from aktion`)[0].n,
        sponsoren: (await db.sql`select count(*)::int as n from sponsor`)[0].n,
      }).toEqual(vorher);
      const [{ region }] = await db.sql`select region from aktion where id = ${aktion}`;
      expect(region).not.toBe("Ohne Eintrag");
    } finally {
      await db.sql.unsafe(`
        drop trigger protokoll_verweigern on public.betreiber_protokoll;
        drop function public.protokoll_verweigern();`);
    }
  });

  it("sperrt jede Handlung in Produktion", async () => {
    const b = await betreiber();
    const r = await alleHandlungen(b, { ...b.d, umgebung: "produktion" }, b.g);
    expect(new Set(r.ergebnisse)).toEqual(new Set(["gesperrt"]));
    await r.unveraendert();
    expect(await aktionenLesen({ ...b.d, umgebung: "produktion" }, b.token)).toBeNull();
  });
});

describe("Keine Bankverbindung (Regel 13)", () => {
  it("kein Feld der Aktion und keine neue Spalte heißt nach Bank, IBAN, BIC oder Konto", async () => {
    const namen = Object.keys(felder("x")).join(" ").toLowerCase();
    expect(namen).not.toMatch(/iban|bic|konto|bank/);
    const spalten = await db.sql`
      select column_name from information_schema.columns
      where table_schema = 'public' and column_name ~* '(iban|bic|konto|bank)'`;
    expect(spalten).toHaveLength(0);
    expect(testPruefwert()).toMatch(/^[0-9a-f]{64}$/);
  });
});
