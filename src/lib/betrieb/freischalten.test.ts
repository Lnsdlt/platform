import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  bereiteFreischaltenVor,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFreigabeAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import type { Mail } from "@/lib/mail/versand";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { aktionFreischalten } from "./freischalten";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Freischalten im Betreiberbereich (Plan 4a, Abschnitt 6, Zeile D2) gegen eine echte
// Testdatenbank: Schutz der Handlung, Protokolleintrag, Versand der Benachrichtigungen und je
// Voraussetzung eine eigene Ablehnung. Die Prüfungen selbst testet src/lib/db/freischaltung.test.ts.
// Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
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

function abh(adressen: string[], umgebung: "lokal" | "produktion" = "lokal"): BetriebsAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, betreiberSchluessel: BS, adressen, umgebung, basisUrl: BASIS };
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
  return { id: id as string, d: abh([mail]), g: { token, origin: BASIS } };
}

async function entwurf(o: { hoechstzahl?: number; beginn?: Date; ende?: Date } = {}): Promise<string> {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
    texte,
    beginn: o.beginn,
    ende: o.ende,
    hoechstzahlVereine: o.hoechstzahl,
    freischalten: false,
  });
}

/** Verein mit Ansprechperson und Zusage zur Aktion. Gibt die Mail-Adresse der Person zurück. */
async function vereinMitZusage(aktionId: string): Promise<string> {
  const verein = await legeVereinAn(db.sql, `TSV Beispiel ${++nummer}`);
  const email = `vorstand-${nummer}@beispiel.invalid`;
  await db.sql`
    insert into ansprechperson (verein_id, vorname, nachname, email) values (${verein}, 'Erika', 'Beispiel', ${email})`;
  await legeAktionJeVereinAn(db.sql, aktionId, verein, true);
  return email;
}

function postfach() {
  const mails: Mail[] = [];
  return { mails, senden: async (m: Mail) => void mails.push(m) };
}

async function protokoll(betreiberId: string) {
  return db.sql`
    select handlung, objekte from betreiber_protokoll where betreiber_id = ${betreiberId} order by zeitpunkt`;
}

describe("Aktion freischalten im Betreiberbereich", () => {
  it("schaltet frei, schreibt das Protokoll und verschickt die Start-Mail", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const an = await vereinMitZusage(aktionId);
    const freigabe = await legeFreigabeAn(db.sql, aktionId);
    const p = postfach();

    const r = await aktionFreischalten(b.d, { ...b.g, aktionId }, p.senden);
    expect(r).toEqual({ art: "erledigt", versendet: 1, gescheitert: 0 });
    const [a] = await db.sql`select status, sponsor_freigabe_id from aktion where id = ${aktionId}`;
    expect(a).toEqual({ status: "freigeschaltet", sponsor_freigabe_id: freigabe });
    expect(p.mails.map((m) => m.an)).toEqual([an]);
    expect(await protokoll(b.id)).toContainEqual({ handlung: "aktion_freigeschaltet", objekte: [aktionId, freigabe] });
    const [{ offen }] = await db.sql`
      select count(*)::int as offen from benachrichtigung n
      join aktion_je_verein av on av.id = n.aktion_je_verein_id
      where av.aktion_id = ${aktionId} and n.zustand = 'offen'`;
    expect(offen).toBe(0);
  });

  it("bleibt freigeschaltet, wenn eine Mail scheitert; sie bleibt offen", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await vereinMitZusage(aktionId);
    await legeFreigabeAn(db.sql, aktionId);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await aktionFreischalten(b.d, { ...b.g, aktionId }, async () => {
      throw new Error("Versand gestört");
    });
    log.mockRestore();
    expect(r).toMatchObject({ art: "erledigt", versendet: 0 });
    expect((r as { gescheitert: number }).gescheitert).toBeGreaterThanOrEqual(1);
    const [a] = await db.sql`select status from aktion where id = ${aktionId}`;
    expect(a.status).toBe("freigeschaltet");
    const [{ offen }] = await db.sql`
      select count(*)::int as offen from benachrichtigung n
      join aktion_je_verein av on av.id = n.aktion_je_verein_id
      where av.aktion_id = ${aktionId} and n.zustand = 'offen'`;
    expect(offen).toBe(1);
    // Aufräumen: Der Versand der übrigen Tests soll sie nicht mitnehmen.
    await db.sql`
      update benachrichtigung set zustand = 'versendet', erledigt_am = clock_timestamp()
      where zustand = 'offen' and aktion_je_verein_id in (select id from aktion_je_verein where aktion_id = ${aktionId})`;
  });

  it("nennt je Voraussetzung eine eigene Ablehnung und ändert nichts", async () => {
    const b = await betreiber();
    const senden = postfach().senden;
    const fall = async (aktionId: string) => {
      const r = await aktionFreischalten(b.d, { ...b.g, aktionId }, senden);
      const [a] = await db.sql`select status from aktion where id = ${aktionId}`;
      return { art: r.art, status: a?.status };
    };

    // Ohne Verein.
    expect(await fall(await entwurf())).toEqual({ art: "ohne_verein", status: "entwurf" });
    // Ohne Freigabe.
    const ohneFreigabe = await entwurf();
    await vereinMitZusage(ohneFreigabe);
    expect(await fall(ohneFreigabe)).toEqual({ art: "ohne_freigabe", status: "entwurf" });
    // Ohne Betrag und Obergrenze.
    const ohneGeld = await entwurf();
    await bereiteFreischaltenVor(db.sql, ohneGeld);
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${ohneGeld}`;
    expect(await fall(ohneGeld)).toEqual({ art: "ohne_geld", status: "entwurf" });
    // Mehr Vereine als die Höchstzahl.
    const voll = await entwurf({ hoechstzahl: 1 });
    await vereinMitZusage(voll);
    await vereinMitZusage(voll);
    await legeFreigabeAn(db.sql, voll);
    expect(await fall(voll)).toEqual({ art: "hoechstzahl", status: "entwurf" });
    // Schon freigeschaltet.
    const frei = await entwurf();
    await bereiteFreischaltenVor(db.sql, frei);
    expect((await aktionFreischalten(b.d, { ...b.g, aktionId: frei }, senden)).art).toBe("erledigt");
    expect(await fall(frei)).toEqual({ art: "schon_freigeschaltet", status: "freigeschaltet" });
    // Unbekannte Aktion.
    expect(await fall("00000000-0000-4000-8000-000000000000")).toEqual({ art: "nicht_gefunden", status: undefined });
    expect((await aktionFreischalten(b.d, { ...b.g, aktionId: "keine" }, senden)).art).toBe("nicht_gefunden");
    // Nur die eine erfolgreiche Freischaltung steht im Protokoll.
    const eintraege = (await protokoll(b.id)).filter((e) => e.handlung === "aktion_freigeschaltet");
    expect(eintraege.map((e) => e.objekte[0])).toEqual([frei]);
  });

  it("lehnt eine beendete Aktion ab", async () => {
    const b = await betreiber();
    const aktionId = await entwurf({ beginn: new Date(Date.now() - 35 * TAG), ende: new Date(Date.now() - 7 * TAG) });
    await bereiteFreischaltenVor(db.sql, aktionId);
    expect(await aktionFreischalten(b.d, { ...b.g, aktionId }, postfach().senden)).toEqual({ art: "beendet" });
  });

  it("ist ohne Sitzung, mit Vorsitzung, mit fremder Herkunft und in Produktion abgelehnt", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await bereiteFreischaltenVor(db.sql, aktionId);
    const senden = vi.fn(async () => {});
    // Vorsitzung: Anmeldung ohne zweiten Faktor.
    const vor = await betreiber("vorsitzung");
    expect(await aktionFreischalten(vor.d, { ...vor.g, aktionId }, senden)).toEqual({ art: "ungueltig" });
    expect(await aktionFreischalten(b.d, { ...b.g, aktionId, token: neuesToken() }, senden)).toEqual({ art: "ungueltig" });
    expect(await aktionFreischalten(b.d, { ...b.g, aktionId, token: undefined }, senden)).toEqual({ art: "ungueltig" });
    expect(await aktionFreischalten(b.d, { ...b.g, aktionId, origin: "https://boese.invalid" }, senden)).toEqual({
      art: "abgelehnt",
    });
    expect(await aktionFreischalten(b.d, { ...b.g, aktionId, origin: null }, senden)).toEqual({ art: "abgelehnt" });
    const prod = { ...b.d, umgebung: "produktion" as const };
    expect(await aktionFreischalten(prod, { ...b.g, aktionId }, senden)).toEqual({ art: "gesperrt" });
    // Eine Adresse, die nicht mehr in BETREIBER_ADRESSEN steht, gilt nicht.
    expect(await aktionFreischalten(abh(["andere@beispiel.invalid"]), { ...b.g, aktionId }, senden)).toEqual({
      art: "ungueltig",
    });
    expect(senden).not.toHaveBeenCalled();
    const [a] = await db.sql`select status from aktion where id = ${aktionId}`;
    expect(a.status).toBe("entwurf");
  });
});
