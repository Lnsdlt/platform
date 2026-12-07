import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { anmelden } from "@/lib/anmeldung/anmelden";
import { bestaetige } from "@/lib/anmeldung/bestaetigen";
import { bestaetigungsmailVersenden } from "@/lib/anmeldung/mail-offen";
import { legeBetriebseinstellungAn, legeSponsorAn, legeTexteAn, type Texte } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { abh as fanAbh, BASIS, eingabe, S, seite, tokenAus } from "@/lib/fan/testhilfe";
import { loeschen } from "@/lib/fan/links";
import { SpeicherVersand, VersandFehler, type Mail } from "@/lib/mail/versand";
import { neuesToken, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import { mailsNachholen, mailsOffenLesen } from "./mails-offen";
import type { VereinsAbhaengigkeiten } from "./vereine";
import { betreiberSitzungPruefwert } from "./zugang";

// "Mail offen" und Nachholen (Plan Bauschritt 5, 5-D2) gegen eine echte Testdatenbank:
// Eintrag bei der Anmeldung, erledigt nach dem Versand, überholt bei neuer Anmeldung, Bestätigung,
// Ablauf und Löschen, Nachholen mit neuen Links, Abbruch bei Störung. Erfundene Daten (Regel 2).

const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);

let db: Testdatenbank;
let basis: { sponsor: string; texte: Texte };
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  basis = { sponsor: await legeSponsorAn(db.sql, "Beispiel Stadtwerke"), texte: await legeTexteAn(db.sql) };
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;
function babh(adressen: string[], umgebung: "lokal" | "produktion" = "lokal"): VereinsAbhaengigkeiten {
  return {
    sql: db.appSql,
    schluessel: S,
    betreiberSchluessel: BS,
    adressen,
    umgebung,
    basisUrl: BASIS,
    sitzungSchluessel: "test-sitzung-schluessel-nur-fuer-tests-0000004",
  };
}

async function betreiber() {
  const mail = `betrieb-mo-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  return { id: id as string, token, d: babh([mail]), g: { token, origin: BASIS } };
}

/** Meldet an, ohne die Mail zu versenden: Der Eintrag bleibt offen. */
async function angemeldet(mehr: Parameters<typeof eingabe>[1] = {}, s?: Awaited<ReturnType<typeof seite>>) {
  const ort = s ?? (await seite(db, basis));
  const r = await anmelden(fanAbh(db), eingabe(ort.kennung, mehr));
  if (r.art !== "angenommen" || !r.mail || !r.kennung) throw new Error(`Keine Mail: ${r.art}`);
  return { ort, mail: r.mail, kennung: r.kennung, bestaetigen: tokenAus(r.mail.text, "bestaetigen") };
}

async function eintraege(av: string) {
  return db.sql`
    select m.id, m.erledigt from mail_offen m
    join link_token l on l.id = m.link_bestaetigen_id
    join teilnahme t on t.id = l.teilnahme_id
    where t.aktion_je_verein_id = ${av} order by m.erstellt_am, m.id`;
}

/** Alle offenen Einträge über die 10-Minuten-Grenze schieben. */
async function altern() {
  await db.sql`update mail_offen set erstellt_am = now() - interval '11 minutes' where erledigt_am is null`;
}

/** Erledigt alle offenen Einträge anderer Tests, damit Zählungen eindeutig sind. */
async function aufraeumen() {
  await db.sql`update mail_offen set erledigt_am = now(), erledigt = 'versendet' where erledigt_am is null`;
}

function sammler(scheitert: (m: Mail) => unknown = () => undefined) {
  const mails: Mail[] = [];
  return {
    mails,
    senden: async (m: Mail) => {
      const f = scheitert(m);
      if (f) throw f;
      mails.push(m);
    },
  };
}

describe("Mail offen bei der Anmeldung", () => {
  it("legt einen offenen Eintrag an und erledigt ihn nach dem Versand", async () => {
    const a = await angemeldet();
    expect(await eintraege(a.ort.av)).toEqual([expect.objectContaining({ erledigt: null })]);
    const versand = new SpeicherVersand();
    await bestaetigungsmailVersenden({ sql: db.appSql, versand }, a.mail, a.kennung);
    expect(versand.gesendet).toHaveLength(1);
    expect(await eintraege(a.ort.av)).toEqual([expect.objectContaining({ erledigt: "versendet" })]);
  });

  it("lässt den Eintrag offen, wenn der Versand scheitert", async () => {
    const a = await angemeldet();
    const versand = { senden: vi.fn().mockRejectedValue(new VersandFehler(503)) };
    await expect(bestaetigungsmailVersenden({ sql: db.appSql, versand }, a.mail, a.kennung)).rejects.toThrow();
    expect(await eintraege(a.ort.av)).toEqual([expect.objectContaining({ erledigt: null })]);
  });

  it("überholt bei einer neuen Anmeldung derselben Teilnahme den alten Eintrag", async () => {
    const email = `fan-mo-${++nummer}@beispiel.invalid`;
    const a = await angemeldet({ email });
    await angemeldet({ email }, a.ort);
    expect((await eintraege(a.ort.av)).map((z) => z.erledigt)).toEqual(["ueberholt", null]);
  });

  it("legt für eine schon bestätigte Adresse keinen neuen Eintrag an", async () => {
    const email = `fan-mo-${++nummer}@beispiel.invalid`;
    const a = await angemeldet({ email });
    await bestaetige(fanAbh(db), a.bestaetigen);
    const r = await anmelden(fanAbh(db), eingabe(a.ort.kennung, { email }));
    expect(r.art === "angenommen" && r.mail).toBeFalsy();
    expect((await eintraege(a.ort.av)).map((z) => z.erledigt)).toEqual([null]);
  });

  it("kann den Eintrag nur über den Vorgang erledigen, nicht direkt lesen oder ändern", async () => {
    await expect(db.appSql`select * from mail_offen`).rejects.toThrow(/permission denied/);
  });
});

describe("mailsNachholen", () => {
  it("zählt nur Einträge, die älter als 10 Minuten sind, und nur mit gültiger Sitzung", async () => {
    await aufraeumen();
    const b = await betreiber();
    await angemeldet();
    expect(await mailsOffenLesen(b.d, b.token)).toBe(0);
    await altern();
    expect(await mailsOffenLesen(b.d, b.token)).toBe(1);
    expect(await mailsOffenLesen(b.d, neuesToken())).toBeNull();
    expect(await mailsOffenLesen(babh(b.d.adressen, "produktion"), b.token)).toBeNull();
  });

  it("schickt die Mail mit neuen Links: alte gelten nicht mehr, neue schon", async () => {
    await aufraeumen();
    const b = await betreiber();
    const a = await angemeldet({ werbung: true });
    await altern();
    const s = sammler();
    expect(await mailsNachholen(b.d, b.g, s.senden)).toEqual({
      art: "erledigt",
      nachgeholt: 1,
      entfallen: 0,
      gescheitert: 0,
    });
    expect(s.mails).toHaveLength(1);
    expect(s.mails[0].an).toBe(a.mail.an);
    expect(s.mails[0].text).toMatch(/Werbung|werbung|Neuigkeiten/);
    const neu = tokenAus(s.mails[0].text, "bestaetigen");
    expect(neu).not.toBe(a.bestaetigen);
    expect((await bestaetige(fanAbh(db), a.bestaetigen)).ergebnis).toBe("ungueltig");
    expect((await bestaetige(fanAbh(db), neu)).ergebnis).toBe("bestaetigt");
    expect((await eintraege(a.ort.av)).map((z) => z.erledigt)).toEqual(["nachgeholt"]);
    const [p] = await db.sql`
      select handlung, objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'mail_nachgeholt'`;
    expect(p.objekte).toEqual([a.ort.verein, (await eintraege(a.ort.av))[0].id]);
    expect(await mailsOffenLesen(b.d, b.token)).toBe(0);
  });

  it("schickt keine Mail für bestätigte, abgelaufene oder gelöschte Teilnahmen", async () => {
    await aufraeumen();
    const b = await betreiber();
    const bestaetigt = await angemeldet();
    await bestaetige(fanAbh(db), bestaetigt.bestaetigen);
    const abgelaufen = await angemeldet();
    await db.sql`
      update link_token set ablauf = now() - interval '1 second'
      where id = (select link_bestaetigen_id from mail_offen where id = ${(await eintraege(abgelaufen.ort.av))[0].id})`;
    const geloescht = await angemeldet();
    expect(await loeschen(fanAbh(db), tokenAus(geloescht.mail.text, "loeschen"))).toBe("geloescht");
    await altern();
    const s = sammler();
    const r = await mailsNachholen(b.d, b.g, s.senden);
    expect(s.mails).toHaveLength(0);
    expect(r).toEqual(expect.objectContaining({ art: "erledigt", nachgeholt: 0, gescheitert: 0 }));
    expect(await mailsOffenLesen(b.d, b.token)).toBe(0);
    expect((await eintraege(bestaetigt.ort.av)).map((z) => z.erledigt)).toEqual(["ueberholt"]);
    expect((await eintraege(abgelaufen.ort.av)).map((z) => z.erledigt)).toEqual(["ueberholt"]);
  });

  it("bricht bei einer Störung ab, lässt alles offen und loggt keine Adresse", async () => {
    await aufraeumen();
    const b = await betreiber();
    await angemeldet();
    await angemeldet();
    await angemeldet();
    await altern();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const senden = vi.fn().mockRejectedValue(new VersandFehler(503));
    const r = await mailsNachholen(b.d, b.g, senden);
    expect(senden).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ art: "erledigt", nachgeholt: 0, entfallen: 0, gescheitert: 3 });
    // Der versuchte Eintrag wartet wieder 10 Minuten, die übrigen zwei bleiben sichtbar.
    expect(await mailsOffenLesen(b.d, b.token)).toBe(2);
    await altern();
    expect(await mailsOffenLesen(b.d, b.token)).toBe(3);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/@beispiel\.invalid/);
    log.mockRestore();
  });

  it("macht ohne gültige Sitzung, mit fremder Herkunft oder in Produktion nichts", async () => {
    await aufraeumen();
    const b = await betreiber();
    await angemeldet();
    await altern();
    const s = sammler();
    expect((await mailsNachholen(b.d, { token: neuesToken(), origin: BASIS }, s.senden)).art).not.toBe("erledigt");
    expect((await mailsNachholen(b.d, { token: b.token, origin: "https://fremd.invalid" }, s.senden)).art).not.toBe(
      "erledigt",
    );
    expect((await mailsNachholen(babh(b.d.adressen, "produktion"), b.g, s.senden)).art).not.toBe("erledigt");
    expect(s.mails).toHaveLength(0);
    expect(await mailsOffenLesen(b.d, b.token)).toBe(1);
  });
});

describe("mailsNachholen bei Doppelklick und vielen Einträgen", () => {
  it("schickt bei einem zweiten Klick direkt danach keine weitere Mail, auch wenn das Erledigen fehlte", async () => {
    await aufraeumen();
    const b = await betreiber();
    const a = await angemeldet();
    await altern();
    const s = sammler();
    await mailsNachholen(b.d, b.g, s.senden);
    // Erledigen nachträglich rückgängig machen, als wäre es gescheitert.
    await db.sql`update mail_offen set erledigt_am = null, erledigt = null where erledigt = 'nachgeholt'`;
    await mailsNachholen(b.d, b.g, s.senden);
    expect(s.mails).toHaveLength(1);
    expect((await bestaetige(fanAbh(db), tokenAus(s.mails[0].text, "bestaetigen"))).ergebnis).toBe("bestaetigt");
    expect((await eintraege(a.ort.av)).map((z) => z.erledigt)).toEqual([null]);
  });

  it("überspringt in der Datenbank einen Eintrag, den ein anderer Klick gerade erneuert hat", async () => {
    await aufraeumen();
    const b = await betreiber();
    const a = await angemeldet();
    await altern();
    const [{ id }] = await eintraege(a.ort.av);
    const pw = betreiberSitzungPruefwert(BS, b.token);
    const erneuern = async () => {
      const t = () => tokenPruefwert(S, neuesToken());
      const [{ x }] = await db.sql`
        select intern.betreiber_mail_erneuern(${pw}, ${b.d.adressen}, ${id}, ${t()}, ${t()}, ${t()}) as x`;
      return x.art as string;
    };
    expect(await erneuern()).toBe("mail");
    expect(await erneuern()).toBe("spaeter");
  });

  it("holt höchstens 50 je Klick nach, der Rest bleibt offen", async () => {
    await aufraeumen();
    const b = await betreiber();
    const ort = await seite(db, basis);
    for (let i = 0; i < 52; i++) await angemeldet({}, ort);
    await altern();
    const s = sammler();
    expect(await mailsNachholen(b.d, b.g, s.senden)).toEqual(expect.objectContaining({ nachgeholt: 50 }));
    expect(await mailsOffenLesen(b.d, b.token)).toBe(2);
  });
});
