import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  legeZusageAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { VersandFehler, type Mail } from "@/lib/mail/versand";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { benachrichtigungenLesen, benachrichtigungenVersenden } from "./benachrichtigungen";
import { rueckzugEintragen, type VereinsAbhaengigkeiten } from "./vereine";
import { betreiberSitzungPruefwert } from "./zugang";

// Versand der Benachrichtigungen an Vereine (Plan 4a, Abschnitt 4, Zeile C2) gegen eine echte
// Testdatenbank: Prüfung je Art, gescheiterte Mail bleibt offen, ohne aktive Person keine Mail,
// Schutz jeder Handlung. Erfundene Daten (Regel 2).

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

function abh(adressen: string[], umgebung: "lokal" | "produktion" = "lokal"): VereinsAbhaengigkeiten {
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
  const mail = `betrieb-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  return { id: id as string, token, d: abh([mail]), g: { token, origin: BASIS } };
}

/** Sammelt Mails, wie der Speicherversand. */
function sammler(scheitertAn: (m: Mail) => boolean = () => false) {
  const mails: Mail[] = [];
  return {
    mails,
    senden: async (m: Mail) => {
      if (scheitertAn(m)) throw Object.assign(new Error("Versand gescheitert"), { code: "ECONNREFUSED" });
      mails.push(m);
    },
  };
}

async function aktion(freischalten = false, ende = new Date(Date.now() + 35 * TAG)) {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende,
    freischalten,
  });
}

async function vereinIn(aktionId: string, zugesagt = true, mitPerson = true) {
  const name = `SV Hinweis ${++nummer}`;
  const verein = await legeVereinAn(db.sql, name);
  const email = `vorstand-${nummer}@beispiel.invalid`;
  if (mitPerson) await legeAnsprechpersonAn(db.sql, verein, email);
  const av = await legeAktionJeVereinAn(db.sql, aktionId, verein, zugesagt);
  return { verein, av, name, email };
}

async function offen(av: string, art: string) {
  const [{ id }] = await db.sql`
    insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, ${art}) returning id`;
  return id as string;
}

async function zustand(id: string) {
  const [{ z }] = await db.sql`select zustand as z from benachrichtigung where id = ${id}`;
  return z as string;
}

/** Ruft den Versand eines frischen Betreibers auf. */
async function versenden(s = sammler()) {
  const b = await betreiber();
  const r = await benachrichtigungenVersenden(b.d, b.g, s.senden);
  return { r, s, b };
}

/** Nur die Mails an diese Adresse, damit Zeilen anderer Tests nicht stören. */
function an(s: ReturnType<typeof sammler>, email: string) {
  return s.mails.filter((m) => m.an === email);
}

describe("Versand je Art", () => {
  it("neu_zusagen geht ohne Zusage hinaus, wird markiert und nennt Aktion und Sponsor", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
    const [{ id }] = await db.sql`select id from benachrichtigung where aktion_je_verein_id = ${v.av}`;
    const { r, s, b } = await versenden();
    expect(r).toMatchObject({ art: "erledigt" });
    const [m] = an(s, v.email);
    expect(m.betreff).toContain("Bitte neu zusagen");
    expect(m.text).toContain(v.name);
    expect(m.text).toContain(`${BASIS}/verein/anmelden`);
    expect(await zustand(id)).toBe("versendet");
    const [eintrag] = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'benachrichtigt'
        and ${id}::uuid = any(objekte)`;
    expect(eintrag.objekte).toEqual([v.verein, v.av, id]);
    // Ein zweiter Klick verschickt sie nicht noch einmal.
    const zweiter = await versenden();
    expect(an(zweiter.s, v.email)).toEqual([]);
  });

  it("nach neuer Zusage vor dem Versand keine Mail neu_zusagen", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
    await legeZusageAn(db.sql, v.av);
    const [{ id }] = await db.sql`select id from benachrichtigung where aktion_je_verein_id = ${v.av}`;
    const { s } = await versenden();
    expect(an(s, v.email)).toEqual([]);
    expect(await zustand(id)).toBe("ohne_mail");
  });

  it("neu_zusagen nach dem Ende der Aktion geht nicht hinaus", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId, false);
    const id = await offen(v.av, "neu_zusagen");
    await db.sql`update aktion set beginn = now() - interval '3 days', ende = now() - interval '1 day' where id = ${aktionId}`;
    const { s } = await versenden();
    expect(an(s, v.email)).toEqual([]);
    expect(await zustand(id)).toBe("ohne_mail");
  });

  it("start geht bei gesetzter Zusage hinaus, start und uebernommen ohne Zusage nicht", async () => {
    const aktionId = await aktion();
    const mit = await vereinIn(aktionId);
    const ohne = await vereinIn(aktionId, false);
    const a = await offen(mit.av, "start");
    const c = await offen(ohne.av, "start");
    const u = await offen(ohne.av, "uebernommen");
    const { s } = await versenden();
    expect(an(s, mit.email)).toHaveLength(1);
    expect(an(s, mit.email)[0].betreff).toContain("freigeschaltet");
    expect(an(s, ohne.email)).toEqual([]);
    expect(await zustand(a)).toBe("versendet");
    expect(await zustand(c)).toBe("ohne_mail");
    expect(await zustand(u)).toBe("ohne_mail");
  });

  it("uebernommen nennt die endgültigen Werte aus der übernommenen Zusage", async () => {
    const quelle = await aktion();
    const v = await vereinIn(quelle);
    await freischaltenFuerTests(db.sql, quelle);
    const ziel = await aktion();
    await vereinIn(ziel);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = 450, obergrenze_cent = 70000 where aktion_id = ${ziel}`;
    await freischaltenFuerTests(db.sql, ziel);
    // Die Start-Mail der Quelle aus dem Freischalten gehört nicht zu diesem Test.
    await db.sql`
      update benachrichtigung set zustand = 'ohne_mail', erledigt_am = clock_timestamp()
      where zustand = 'offen' and art = 'start'`;
    const b = await betreiber();
    await db.sql`
      select intern.betreiber_verein_hinzufuegen(
        ${betreiberSitzungPruefwert(BS, b.token)}, ${b.d.adressen}, ${ziel}, ${v.verein}, ${"hinzu-" + ++nummer})`;
    const s = sammler();
    await benachrichtigungenVersenden(b.d, b.g, s.senden);
    const [m] = an(s, v.email);
    expect(m.betreff).toContain("macht bei");
    expect(m.text).toContain("4,50 €");
    expect(m.text).toContain("700,00 €");
    expect(m.text).toContain("Rückzug");
  });

  it("start und uebernommen gehen nach einem Rückzug nicht hinaus, der Rückzug schließt sie", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    const a = await offen(v.av, "start");
    const c = await offen(v.av, "uebernommen");
    const b = await betreiber();
    expect(await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: v.av, grund: "sonstiges" })).toMatchObject({
      art: "erledigt",
    });
    const { s } = await versenden();
    expect(an(s, v.email)).toEqual([]);
    expect(await zustand(a)).toBe("ohne_mail");
    expect(await zustand(c)).toBe("ohne_mail");
  });
});

describe("Gescheiterte Mail und fehlende Person", () => {
  it("hört bei einer Störung von Brevo nach der ersten Mail auf, alle bleiben offen (5-D)", async () => {
    const aktionId = await aktion();
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push(await offen((await vereinIn(aktionId)).av, "start"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let versuche = 0;
    try {
      const { r } = await versenden({
        mails: [],
        senden: async () => {
          versuche++;
          throw new VersandFehler(503);
        },
      });
      expect(r).toMatchObject({ art: "erledigt", versendet: 0 });
      expect((r as { gescheitert: number }).gescheitert).toBeGreaterThanOrEqual(3);
    } finally {
      log.mockRestore();
    }
    expect(versuche).toBe(1);
    for (const id of ids) expect(await zustand(id)).toBe("offen");
  });

  it("eine gescheiterte Mail bleibt offen, nur ihr Code kommt ins Log, der nächste Klick versucht es erneut", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    const andere = await vereinIn(aktionId);
    const id = await offen(v.av, "start");
    const anderes = await offen(andere.av, "start");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { r } = await versenden(sammler((m) => m.an === v.email));
      expect(r).toMatchObject({ art: "erledigt" });
      expect((r as { gescheitert: number }).gescheitert).toBeGreaterThanOrEqual(1);
      expect(await zustand(id)).toBe("offen");
      expect(await zustand(anderes)).toBe("versendet");
      const ausgabe = log.mock.calls.flat().join(" ");
      expect(ausgabe).toContain("betrieb_benachrichtigung_mail");
      expect(ausgabe).not.toContain(v.email);
    } finally {
      log.mockRestore();
    }
    const { s } = await versenden();
    expect(an(s, v.email)).toHaveLength(1);
    expect(await zustand(id)).toBe("versendet");
  });

  it("ohne aktive Ansprechperson keine Mail, die Zeile bleibt offen und die Liste sagt das", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId, false, false);
    const id = await offen(v.av, "neu_zusagen");
    const { s, b } = await versenden();
    expect(s.mails.filter((m) => m.text.includes(v.name))).toEqual([]);
    expect(await zustand(id)).toBe("offen");
    const liste = await benachrichtigungenLesen(b.d, b.token);
    expect(liste?.find((x) => x.id === id)).toMatchObject({
      art: "neu_zusagen",
      verein: v.name,
      aktion_id: aktionId,
      wartet_auf_person: true,
    });
  });
});

describe("Liste erlaubter Felder und Markieren", () => {
  it("die Hüllen geben genau diese Felder heraus, Mail-Daten nur im Versand", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    const id = await offen(v.av, "start");
    const b = await betreiber();
    const pw = betreiberSitzungPruefwert(BS, b.token);
    const { imBetreiberzugang } = await import("@/lib/db/vereinsvorgang");
    const [liste, zuVersenden] = await imBetreiberzugang(db.appSql, async (tx) => {
      const [{ l }] = await tx`select intern.betreiber_benachrichtigungen(${pw}, ${b.d.adressen}) as l`;
      const [{ o }] = await tx`select intern.betreiber_benachrichtigungen_offen(${pw}, ${b.d.adressen}) as o`;
      return [l as Record<string, unknown>[], o as Record<string, unknown>[]];
    });
    expect(Object.keys(liste.find((x) => x.id === id)!).sort()).toEqual(
      ["aktion", "aktion_id", "art", "faellig_seit", "id", "verein", "verein_id", "wartet_auf_person"].sort(),
    );
    expect(Object.keys(zuVersenden.find((x) => x.id === id)!).sort()).toEqual(
      // "abrechnung" seit Plan 4b (C2), nur bei dieser Art gefüllt.
      ["abrechnung", "aktion", "art", "beginn", "betrag_cent", "email", "ende", "id", "nachfrist_stunden", "obergrenze_cent", "quelle_aktion", "sponsor", "verein"].sort(),
    );
    const versendet = () =>
      imBetreiberzugang(db.appSql, async (tx) => {
        const [{ x }] = await tx`select intern.betreiber_benachrichtigung_versendet(${pw}, ${b.d.adressen}, ${id}) as x`;
        return x;
      });
    expect(await versendet()).toEqual({ versendet: true });
    // Schon erledigt: kein zweites Markieren, kein zweiter Eintrag.
    expect(await versendet()).toEqual({ versendet: false });
    const [{ n }] = await db.sql`
      select count(*)::int as n from betreiber_protokoll where handlung = 'benachrichtigt' and ${id}::uuid = any(objekte)`;
    expect(n).toBe(1);
  });

  it("eine zwischen Lesen und Markieren zurückgezogene Zeile bleibt ohne_mail", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    const id = await offen(v.av, "start");
    const b = await betreiber();
    const r = await benachrichtigungenVersenden(b.d, b.g, async (m) => {
      if (m.an === v.email) await rueckzugEintragen(b.d, { ...b.g, aktionJeVereinId: v.av, grund: "sonstiges" });
    });
    expect(r).toMatchObject({ art: "erledigt" });
    expect(await zustand(id)).toBe("ohne_mail");
  });
});

describe("Liste für die Startseite", () => {
  it("zeigt nur offene, noch passende Benachrichtigungen ohne Personendaten", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    const passt = await offen(v.av, "start");
    const passtNicht = await offen(v.av, "neu_zusagen");
    const b = await betreiber();
    const liste = (await benachrichtigungenLesen(b.d, b.token)) ?? [];
    const ids = liste.map((x) => x.id);
    expect(ids).toContain(passt);
    expect(ids).not.toContain(passtNicht);
    expect(JSON.stringify(liste)).not.toContain("@");
    // Lesen ändert nichts.
    expect(await zustand(passtNicht)).toBe("offen");
  });

  it("ohne gültige Sitzung null", async () => {
    const b = await betreiber();
    expect(await benachrichtigungenLesen(b.d, neuesToken())).toBeNull();
    expect(await benachrichtigungenLesen(b.d, undefined)).toBeNull();
  });
});

describe("Schutz jeder Handlung", () => {
  it("lehnt ohne Herkunft, ohne Sitzung und in Produktion ab, ohne zu senden oder zu markieren", async () => {
    const aktionId = await aktion();
    const v = await vereinIn(aktionId);
    const id = await offen(v.av, "start");
    const b = await betreiber();
    const s = sammler();
    expect(await benachrichtigungenVersenden(b.d, { ...b.g, origin: "https://fremd.invalid" }, s.senden)).toEqual({
      art: "abgelehnt",
    });
    expect(await benachrichtigungenVersenden(b.d, { ...b.g, origin: null }, s.senden)).toEqual({ art: "abgelehnt" });
    expect(await benachrichtigungenVersenden(b.d, { ...b.g, token: neuesToken() }, s.senden)).toEqual({
      art: "ungueltig",
    });
    expect(await benachrichtigungenVersenden(b.d, { ...b.g, token: "kaputt" }, s.senden)).toEqual({ art: "ungueltig" });
    // Nur Vorsitzung (ohne zweiten Faktor) und eine Adresse, die nicht mehr in der Liste steht.
    const vor = neuesToken();
    await db.sql`
      insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
      values (${betreiberSitzungPruefwert(BS, vor)}, ${b.id}, 'vorsitzung', now() + interval '10 minutes')`;
    expect(await benachrichtigungenVersenden(b.d, { ...b.g, token: vor }, s.senden)).toEqual({ art: "ungueltig" });
    const c = await betreiber();
    expect(await benachrichtigungenVersenden({ ...c.d, adressen: ["andere@beispiel.invalid"] }, c.g, s.senden)).toEqual({
      art: "ungueltig",
    });
    expect(
      await benachrichtigungenVersenden({ ...b.d, umgebung: "produktion" }, b.g, s.senden),
    ).toEqual({ art: "gesperrt" });
    expect(s.mails).toEqual([]);
    expect(await zustand(id)).toBe("offen");
  });

  it("die Funktionen ohne Hülle sind für betreiber_zugang nicht aufrufbar", async () => {
    const { imBetreiberzugang } = await import("@/lib/db/vereinsvorgang");
    await expect(
      imBetreiberzugang(db.appSql, (tx) => tx`select intern.benachrichtigungen_offen()`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      imBetreiberzugang(db.appSql, (tx) => tx`select intern.benachrichtigung_versendet(gen_random_uuid())`),
    ).rejects.toThrow(/permission denied/);
  });
});
