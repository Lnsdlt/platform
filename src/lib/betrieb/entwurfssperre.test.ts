import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFreigabeAn,
  legeSponsorAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { aktionFreischalten, entwuerfeGesperrt } from "./freischalten";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Sperre gegen Entwürfe beim Freischalten (Plan Bauschritt 5, 5-A) gegen eine echte
// Testdatenbank. Die Sperre für Produktion (src/lib/anmeldung/sperre.ts) ist hier aufgehoben,
// damit der Weg nach der Abnahme prüfbar ist. Ob die Mails im Entwurf sind, steuert der Test.
// Erfundene Daten (Regel 2).

const zustand = vi.hoisted(() => ({ mailsImEntwurf: true, rechtstexteImEntwurf: true }));
vi.mock("@/lib/anmeldung/sperre", () => ({ istGesperrt: () => false }));
vi.mock("@/lib/rechtstexte/texte", () => ({
  get RECHTSTEXTE_IM_ENTWURF() {
    return zustand.rechtstexteImEntwurf;
  },
}));
vi.mock("@/lib/mail/entwurf", () => ({
  ENTWURF_ZEILE: "ENTWURF, nicht rechtsgeprüft.",
  get MAILTEXTE_IM_ENTWURF() {
    return zustand.mailsImEntwurf;
  },
}));

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
/** Die Texte aus der Migration, nicht aus den Testdaten. */
let migriert: Texte;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  const zeilen = await db.sql`select art, id from einwilligungstext order by art, version`;
  migriert = Object.fromEntries(zeilen.map((z) => [z.art, z.id])) as unknown as Texte;
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

async function betreiber(umgebung: "lokal" | "test" | "produktion") {
  const mail = `betrieb-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  const d: BetriebsAbhaengigkeiten = {
    sql: db.appSql,
    schluessel: S,
    betreiberSchluessel: BS,
    adressen: [mail],
    umgebung,
    basisUrl: BASIS,
  };
  return { id: id as string, d, g: { token, origin: BASIS } };
}

/** Aktion mit Verein, Zusage und Freigabe, bereit zum Freischalten. */
async function bereit(texte: Texte, verlosung = false): Promise<string> {
  const aktionId = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
    texte,
    verlosung,
    freischalten: false,
  });
  const verein = await legeVereinAn(db.sql, `TSV Beispiel ${++nummer}`);
  await db.sql`
    insert into ansprechperson (verein_id, vorname, nachname, email)
    values (${verein}, 'Erika', 'Beispiel', ${`vorstand-${nummer}@beispiel.invalid`})`;
  await legeAktionJeVereinAn(db.sql, aktionId, verein, true);
  await legeFreigabeAn(db.sql, aktionId);
  return aktionId;
}

const senden = async () => {};

async function status(aktionId: string): Promise<string> {
  const [a] = await db.sql`select status from aktion where id = ${aktionId}`;
  return a.status;
}

describe("Einwilligungstexte für Fans aus der Migration", () => {
  it("gibt es auf einer frischen Datenbank je einmal, als Entwurf gekennzeichnet und unveränderlich", async () => {
    const zeilen = await db.sql`select art, version, text from einwilligungstext order by art`;
    expect(zeilen.map((z) => z.art)).toEqual(["datenschutz", "verlosung", "werbung"]);
    for (const z of zeilen) expect(z.text.startsWith("ENTWURF, nicht rechtsgeprüft."), z.art).toBe(true);
    await expect(db.sql`update einwilligungstext set text = 'geändert' where art = 'werbung'`).rejects.toThrow();
  });

  it("reichen, um auf einer frischen Datenbank eine Aktion anzulegen und in Test freizuschalten", async () => {
    const b = await betreiber("test");
    const aktionId = await bereit(migriert, true);
    expect(await aktionFreischalten(b.d, { ...b.g, aktionId }, senden)).toMatchObject({ art: "erledigt" });
    expect(await status(aktionId)).toBe("freigeschaltet");
  });
});

describe("Sperre gegen Entwürfe beim Freischalten", () => {
  it("gilt nur in Produktion", () => {
    expect(entwuerfeGesperrt("produktion")).toBe(true);
    expect(entwuerfeGesperrt("test")).toBe(false);
    expect(entwuerfeGesperrt("lokal")).toBe(false);
  });

  it("lehnt in Produktion ab, solange eine Mail im Entwurf ist, ohne die Datenbank zu fragen", async () => {
    const b = await betreiber("produktion");
    // Eine unbekannte Aktion: Fragte die Anwendung die Datenbank, käme "nicht_gefunden".
    const unbekannt = { ...b.g, aktionId: "00000000-0000-4000-8000-000000000000" };
    expect(await aktionFreischalten(b.d, unbekannt, senden)).toEqual({ art: "entwurf" });
    zustand.mailsImEntwurf = false;
    zustand.rechtstexteImEntwurf = false;
    try {
      expect(await aktionFreischalten(b.d, unbekannt, senden)).not.toEqual({ art: "entwurf" });
    } finally {
      zustand.mailsImEntwurf = true;
      zustand.rechtstexteImEntwurf = true;
    }
  });

  it("lehnt in Produktion ab, solange Impressum oder Datenschutzerklärung im Entwurf sind (5-E)", async () => {
    zustand.mailsImEntwurf = false;
    try {
      const b = await betreiber("produktion");
      const unbekannt = { ...b.g, aktionId: "00000000-0000-4000-8000-000000000000" };
      expect(await aktionFreischalten(b.d, unbekannt, senden)).toEqual({ art: "entwurf" });
      const t = await betreiber("test");
      expect(await aktionFreischalten(t.d, { ...t.g, aktionId: unbekannt.aktionId }, senden)).not.toEqual({
        art: "entwurf",
      });
    } finally {
      zustand.mailsImEntwurf = true;
    }
  });

  it("lehnt in Produktion ab, solange ein Text der Aktion im Entwurf ist, und ändert nichts", async () => {
    zustand.mailsImEntwurf = false;
    zustand.rechtstexteImEntwurf = false;
    try {
      const b = await betreiber("produktion");
      const aktionId = await bereit(migriert);
      expect(await aktionFreischalten(b.d, { ...b.g, aktionId }, senden)).toEqual({ art: "entwurf" });
      expect(await status(aktionId)).toBe("entwurf");
      const protokoll = await db.sql`select handlung from betreiber_protokoll where betreiber_id = ${b.id}`;
      expect(protokoll.map((p) => p.handlung)).not.toContain("aktion_freigeschaltet");
    } finally {
      zustand.mailsImEntwurf = true;
      zustand.rechtstexteImEntwurf = true;
    }
  });

  it("nennt in der Datenbank genau die Texte im Entwurf, die zur Verlosung nur mit Verlosung", async () => {
    const ohne = await bereit(migriert, false);
    const mit = await bereit(migriert, true);
    const [{ e: e1 }] = await db.sql`select intern.entwurfstexte(${ohne}) as e`;
    const [{ e: e2 }] = await db.sql`select intern.entwurfstexte(${mit}) as e`;
    const hinweise = ["datenschutzhinweis_sponsor", "datenschutzhinweis_verein"];
    expect(e1).toEqual([...hinweise, "einwilligung_datenschutz", "einwilligung_werbung", "zusagetext"]);
    expect(e2).toEqual([
      ...hinweise,
      "einwilligung_datenschutz",
      "einwilligung_verlosung",
      "einwilligung_werbung",
      "zusagetext",
    ]);
  });

  it("wertet in der Hülle null wie gesetzt", async () => {
    const b = await betreiber("produktion");
    const aktionId = await bereit(migriert);
    const pw = betreiberSitzungPruefwert(BS, b.g.token);
    await expect(
      db.appSql.begin(async (tx) => {
        await tx`set local role betreiber_zugang`;
        await tx`select intern.betreiber_aktion_freischalten(${pw}, ${b.d.adressen}, ${aktionId},
          ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}, null)`;
      }),
    ).rejects.toMatchObject({ code: "HTF44" });
    expect(await status(aktionId)).toBe("entwurf");
  });

});

// Eigene Datenbank: Neue Fassungen ohne Entwurf ändern die geltenden Texte für alle Aktionen.
describe("Freischalten ohne Entwürfe", () => {
  let vorher: Testdatenbank;
  beforeAll(async () => {
    vorher = db;
    db = await erzeugeTestdatenbank();
    await legeBetriebseinstellungAn(db.sql);
  });
  afterAll(async () => {
    await db.entfernen();
    db = vorher;
  });

  it("schaltet in Produktion frei, wenn weder Texte noch Mails im Entwurf sind", async () => {
    zustand.mailsImEntwurf = false;
    zustand.rechtstexteImEntwurf = false;
    try {
      const geprueft = "Geprüfter Beispieltext";
      const texte = {} as Record<keyof Texte, string>;
      for (const art of ["datenschutz", "werbung", "verlosung"] as const) {
        const [{ id }] = await db.sql`
          insert into einwilligungstext (art, version, text)
          values (${art}, (select max(version) + 1 from einwilligungstext where art = ${art}), ${`${geprueft} ${art}`})
          returning id`;
        texte[art] = id;
      }
      await db.sql`
        insert into zusagetext (kampagnentyp, version, text)
        values ('geld_je_teilnahme', (select max(version) + 1 from zusagetext), ${geprueft})`;
      await db.sql`
        insert into datenschutzhinweis_verein (version, text)
        values ((select max(version) + 1 from datenschutzhinweis_verein), ${geprueft})`;
      await db.sql`
        insert into datenschutzhinweis_sponsor (version, text)
        values ((select max(version) + 1 from datenschutzhinweis_sponsor), ${geprueft})`;

      const b = await betreiber("produktion");
      const aktionId = await bereit(texte as Texte, true);
      const [{ e }] = await db.sql`select intern.entwurfstexte(${aktionId}) as e`;
      expect(e).toEqual([]);
      expect(await aktionFreischalten(b.d, { ...b.g, aktionId }, senden)).toMatchObject({ art: "erledigt" });
      expect(await status(aktionId)).toBe("freigeschaltet");
    } finally {
      zustand.mailsImEntwurf = true;
      zustand.rechtstexteImEntwurf = true;
    }
  });
});
