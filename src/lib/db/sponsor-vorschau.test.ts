import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betreiberSitzungPruefwert, sponsorLinkPruefwert } from "@/lib/betrieb/zugang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imBetreiberzugang, imZugang, SPONSORROLLE } from "./vereinsvorgang";

// Vorschau für den Sponsor in der Datenbank (Plan 4a, Abschnitt 5, Zeile D1b): Sie gilt nur mit
// gültigem Link, verbraucht ihn nicht, liefert genau den Stand, den Freigeben prüft, und enthält
// keine Vereinsnamen, keine Teilnahmen und keine Personendaten. Erfundene Daten (Regel 2).

const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const TAG = 24 * 3600 * 1000;
const FS = 2;
const FM = 2;

let db: Testdatenbank;
let texte: Texte;
let B: { pw: string; adressen: string[] };
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
  const mail = "betrieb-vorschau@beispiel.invalid";
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  const pw = betreiberSitzungPruefwert(BS, token);
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${pw}, ${id}, 'sitzung', now() + interval '1 hour')`;
  B = { pw, adressen: [mail] };
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

async function entwurf(): Promise<string> {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`),
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: new Date(Date.now() + 35 * TAG),
    freischalten: false,
  });
}

async function anfragen(aktionId: string, name = "Erika Beispiel", mail = "erika@sponsor.invalid") {
  const token = neuesToken();
  const x = await imBetreiberzugang(db.appSql, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_freigabe_anfragen(
        ${B.pw}, ${B.adressen}, ${aktionId}, ${name}, ${mail}, ${sponsorLinkPruefwert(BS, token)}) as x`;
    return x as { anfrage_id: string };
  });
  return { token, anfrageId: x.anfrage_id };
}

type Roh = Record<string, unknown> & { pruefwert: string };

async function vorschau(token: string, fs = FS, fm = FM): Promise<Roh | null> {
  return imZugang(db.appSql, SPONSORROLLE, async (tx) => {
    const [{ x }] = await tx`select intern.sponsor_vorschau(${sponsorLinkPruefwert(BS, token)}, ${fs}, ${fm}) as x`;
    return x as Roh | null;
  });
}

async function stand(aktionId: string): Promise<string> {
  const [{ s }] = await db.sql`select intern.aktion_stand(${aktionId}, ${FS}, ${FM}) ->> 'pruefwert' as s`;
  return s as string;
}

async function freigeben(token: string, pruefwert: string) {
  return imZugang(db.appSql, SPONSORROLLE, async (tx) => {
    const [{ x }] = await tx`
      select intern.sponsor_freigeben(${sponsorLinkPruefwert(BS, token)}, 'Erika Beispiel', ${pruefwert}, ${FS}, ${FM}) as x`;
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

describe("Vorschau für den Sponsor", () => {
  it("liefert den Stand, den Freigeben prüft, und verbraucht den Link nicht", async () => {
    const aktion = await entwurf();
    const { token, anfrageId } = await anfragen(aktion);
    const v1 = await vorschau(token);
    const v2 = await vorschau(token);
    expect(v1).not.toBeNull();
    expect(v1!.pruefwert).toBe(await stand(aktion));
    expect(v2!.pruefwert).toBe(v1!.pruefwert);
    const [a] = await db.sql`select verbraucht_am from sponsor_freigabe_anfrage where id = ${anfrageId}`;
    expect(a.verbraucht_am).toBeNull();
    await freigeben(token, v1!.pruefwert);
    // Nach dem Freigeben gilt der Link nicht mehr.
    expect(await vorschau(token)).toBeNull();
  });

  it("der Prüfwert hängt an den Fassungen", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    expect((await vorschau(token, FS + 1, FM))!.pruefwert).not.toBe((await vorschau(token))!.pruefwert);
  });

  it("enthält Eckdaten, Texte, genau die Vorlagen des Stands, Kennzeichnungen und den Hinweis der Anfrage", async () => {
    const aktion = await entwurf();
    const { token } = await anfragen(aktion);
    const v = (await vorschau(token))!;
    expect(Object.keys(v).sort()).toEqual(
      ["aktion", "gueltig_bis", "hinweis", "kennzeichnungen", "pruefwert", "sponsor", "texte", "typ", "vorlagen"].sort(),
    );
    expect(v.typ).toMatchObject({ betrag_cent: 300, obergrenze_cent: 50_000 });
    expect(v.sponsor).toMatch(/^Beispiel Sponsor /);
    const [{ ids }] = await db.sql`
      select array(select (e ->> 'vorlage_id') from jsonb_array_elements(
        intern.aktion_stand(${aktion}, ${FS}, ${FM}) -> 'vorlagen') e order by 1) as ids`;
    expect((v.vorlagen as { id: string }[]).map((x) => x.id).sort()).toEqual(ids);
    expect((v.vorlagen as unknown[]).length).toBe(6);
    expect((v.kennzeichnungen as unknown[]).length).toBe(3);
    expect(v.hinweis).toMatchObject({ version: 1 });
    expect((v.texte as { datenschutz: string }).datenschutz).toEqual(expect.any(String));
  });

  it("enthält keine Vereinsnamen, keine Kennung, keine Teilnahmen und keine Personendaten der Anfrage", async () => {
    const aktion = await entwurf();
    const verein = await legeVereinAn(db.sql, "TSV Geheimstadt Vorschau");
    await legeAktionJeVereinAn(db.sql, aktion, verein);
    const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where aktion_id = ${aktion}`;
    const { token } = await anfragen(aktion, "Hedwig Unsichtbar", "hedwig@sponsor.invalid");
    const text = JSON.stringify(await vorschau(token));
    for (const geheim of ["TSV Geheimstadt Vorschau", kennung as string, "Hedwig", "hedwig@sponsor.invalid", verein]) {
      expect(text).not.toContain(geheim);
    }
    // Kein Schlüssel mit Zahlen zu Teilnahmen oder Vereinen.
    expect(text).not.toMatch(/"(teilnahmen|anzahl|bestaetigt|vereine|verein_id|kennung)"/);
  });

  it("ist null für unbekannte, widerrufene, abgelaufene und verbrauchte Links und außerhalb des Entwurfs", async () => {
    expect(await vorschau(neuesToken())).toBeNull();

    const a1 = await entwurf();
    const alt = await anfragen(a1);
    // Eine neue Anfrage widerruft die ältere.
    const neu = await anfragen(a1);
    expect(await vorschau(alt.token)).toBeNull();
    expect(await vorschau(neu.token)).not.toBeNull();

    const a2 = await entwurf();
    const abgelaufen = neuesToken();
    await db.sql`
      insert into sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, erstellt_am, gueltig_bis, hinweis_version)
      values (${a2}, 'Erika', 'e@sponsor.invalid', ${sponsorLinkPruefwert(BS, abgelaufen)}, now() - interval '15 days',
        now() - interval '1 day', 1)`;
    expect(await vorschau(abgelaufen)).toBeNull();

    const a3 = await entwurf();
    const fr = await anfragen(a3);
    await freigeben(fr.token, (await vorschau(fr.token))!.pruefwert);
    expect(await vorschau(fr.token)).toBeNull();
    await db.sql`select intern.aktion_freischalten(${a3})`;
    expect(await vorschau(fr.token)).toBeNull();
  });

  it("ein Token von Aktion A zeigt nie Aktion B", async () => {
    const a = await entwurf();
    const b = await entwurf();
    const ta = await anfragen(a);
    await anfragen(b);
    const v = (await vorschau(ta.token))!;
    expect(v.pruefwert).toBe(await stand(a));
    expect(v.pruefwert).not.toBe(await stand(b));
    expect(await fehlercode(freigeben(ta.token, await stand(b)))).toBe("HTF22");
  });

  it("die Kennung der Vorschau wird nie an einen Verein vergeben", async () => {
    const aktion = await entwurf();
    const verein = await legeVereinAn(db.sql, "TSV Beispiel Muster");
    expect(
      await fehlercode(db.sql`
        insert into aktion_je_verein (aktion_id, verein_id, kennung) values (${aktion}, ${verein}, 'muster-vorschau')`),
    ).toBe("23514");
  });

  it("nur sponsor_zugang darf die Vorschau aufrufen", async () => {
    for (const rolle of ["anon", "authenticated", "betreiber_zugang", "fristen_zugang"]) {
      const code = await fehlercode(
        db.sql.begin(async (tx) => {
          await tx.unsafe(`set local role ${rolle}`);
          await tx`select intern.sponsor_vorschau('x', 1, 1)`;
        }),
      );
      expect(code, rolle).toBe("42501");
    }
  });
});
