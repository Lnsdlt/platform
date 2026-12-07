import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, vereinLinkPruefwert } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { betreiberSitzungPruefwert } from "./zugang";
import {
  ansprechpersonAuskunft,
  ansprechpersonEinsetzen,
  ansprechpersonErsetzen,
  ansprechpersonLoeschen,
  einladen,
  rueckzugEintragen,
  vereinAendern,
  vereinAnlegen,
  vereineLesen,
  vereinLesen,
  type VereinsAbhaengigkeiten,
} from "./vereine";

// Vereine und Ansprechpersonen im Betreiberbereich (Plan 4a, Abschnitt 3, Zeile B) gegen eine
// echte Testdatenbank. Erfundene Daten (Regel 2), erfundene Schlüssel.

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;
const neueMail = (vorsilbe = "vorstand") => `${vorsilbe}-${++nummer}@beispiel.invalid`;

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

/**
 * Betreiber mit Sitzung und eingerichtetem zweiten Faktor, direkt angelegt. Den Weg dorthin prüft
 * zugang.test.ts. art = "vorsitzung" ergibt eine Vorsitzung ohne zweiten Faktor.
 */
async function betreiber(art: "sitzung" | "vorsitzung" = "sitzung") {
  const mail = neueMail("betrieb");
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, ${art}, now() + interval '1 hour')`;
  return { id: id as string, mail, token, d: abh([mail]) };
}

function person(email = neueMail()) {
  return { vorname: "Erika", nachname: "Beispiel", email };
}

async function protokollZahl() {
  const [{ n }] = await db.sql`select count(*)::int as n from betreiber_protokoll`;
  return n as number;
}

async function eintraege(betreiberId: string, handlung: string) {
  return db.sql`
    select objekte from betreiber_protokoll where betreiber_id = ${betreiberId} and handlung = ${handlung}
    order by zeitpunkt`;
}

async function vereinMitPerson(name = `SV Beispiel ${++nummer}`) {
  const vereinId = await legeVereinAn(db.sql, name);
  const email = neueMail();
  const personId = await legeAnsprechpersonAn(db.sql, vereinId, email);
  return { vereinId, personId, email };
}

/** Laufende Aktion mit Zusage des Vereins. Gibt die aktion_je_verein zurück. */
async function aktionFuer(vereinId: string, e: { ende?: Date; nachfristStunden?: number } = {}) {
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
    texte: await legeTexteAn(db.sql),
    ...(e.ende ? { beginn: new Date(e.ende.getTime() - 10 * 24 * 3600 * 1000) } : {}),
    ...e,
  });
  return legeAktionJeVereinAn(db.sql, aktion, vereinId);
}

function tokenAus(text: string): string {
  const t = /#([A-Za-z0-9_-]{43})/.exec(text)?.[1];
  if (!t) throw new Error("Kein Token in der Mail.");
  return t;
}

describe("Verein anlegen und ändern", () => {
  it("legt Verein und Ansprechperson an, mit Protokolleintrag, ohne Mail", async () => {
    const b = await betreiber();
    const p = person();
    const r = await vereinAnlegen(b.d, { token: b.token, origin: BASIS, name: "TSV Beispiel", kurzname: "TSV", ...p });
    expect(r.art).toBe("erledigt");
    if (r.art !== "erledigt") return;
    const [v] = await db.sql`select name, kurzname from verein where id = ${r.vereinId}`;
    expect(v).toEqual({ name: "TSV Beispiel", kurzname: "TSV" });
    const [a] = await db.sql`select id, email from ansprechperson where verein_id = ${r.vereinId}`;
    expect(a.email).toBe(p.email);
    expect(await eintraege(b.id, "verein_angelegt")).toEqual([{ objekte: [r.vereinId, a.id] }]);
    const [{ n }] = await db.sql`select count(*)::int as n from verein_link where verein_id = ${r.vereinId}`;
    expect(n).toBe(0);
  });

  it("prüft die Zeichen der Schrift und die Eingaben, bevor etwas geschieht", async () => {
    const b = await betreiber();
    const vorher = await protokollZahl();
    const g = { token: b.token, origin: BASIS, ...person() };
    expect(await vereinAnlegen(b.d, { ...g, name: "SV 🦄", kurzname: "SV" })).toEqual({ art: "schriftzeichen" });
    expect(await vereinAnlegen(b.d, { ...g, name: "SV Gut", kurzname: "嗨" })).toEqual({ art: "schriftzeichen" });
    expect(await vereinAnlegen(b.d, { ...g, name: " ", kurzname: "SV" })).toEqual({ art: "eingabe_fehler" });
    expect(await vereinAnlegen(b.d, { ...g, name: "SV", kurzname: "SV", email: "keine-adresse" })).toEqual({
      art: "eingabe_fehler",
    });
    expect(await protokollZahl()).toBe(vorher);
  });

  it("ändert Name und Kurzname mit Zeichenprüfung und Protokolleintrag", async () => {
    const b = await betreiber();
    const { vereinId } = await vereinMitPerson();
    const g = { token: b.token, origin: BASIS, vereinId };
    expect(await vereinAendern(b.d, { ...g, name: "SV Neu 🦄", kurzname: "SV" })).toEqual({ art: "schriftzeichen" });
    expect(await vereinAendern(b.d, { ...g, name: "SV Neu", kurzname: "SVN" })).toEqual({ art: "erledigt" });
    const [v] = await db.sql`select name, kurzname from verein where id = ${vereinId}`;
    expect(v).toEqual({ name: "SV Neu", kurzname: "SVN" });
    expect(await eintraege(b.id, "verein_geaendert")).toEqual([{ objekte: [vereinId] }]);
    expect(
      await vereinAendern(b.d, { ...g, vereinId: "00000000-0000-4000-8000-000000000000", name: "X", kurzname: "X" }),
    ).toEqual({ art: "nicht_gefunden" });
  });
});

describe("Adressen der Ansprechpersonen", () => {
  it("vergibt eine Adresse nur an eine aktive Person, ohne Groß- und Kleinschreibung", async () => {
    const b = await betreiber();
    const { email } = await vereinMitPerson();
    const r = await vereinAnlegen(b.d, {
      token: b.token,
      origin: BASIS,
      name: "SV Doppelt",
      kurzname: "SVD",
      ...person(email.toUpperCase()),
    });
    expect(r).toEqual({ art: "adresse_vergeben" });
    const [{ n }] = await db.sql`select count(*)::int as n from verein where name = 'SV Doppelt'`;
    expect(n).toBe(0);
  });

  it("weist eine Betreiber-Adresse beim Anlegen, Einsetzen und Ersetzen ab", async () => {
    const b = await betreiber();
    const andere = neueMail("betrieb");
    const d = abh([b.mail, andere]);
    const g = { token: b.token, origin: BASIS };
    expect(
      await vereinAnlegen(d, { ...g, name: "SV Betrieb", kurzname: "SVB", ...person(` ${andere.toUpperCase()} `) }),
    ).toEqual({ art: "betreiber_adresse" });
    const ohne = await legeVereinAn(db.sql, `SV Leer ${++nummer}`);
    expect(await ansprechpersonEinsetzen(d, { ...g, vereinId: ohne, ...person(andere) })).toEqual({
      art: "betreiber_adresse",
    });
    const { personId } = await vereinMitPerson();
    expect(
      await ansprechpersonErsetzen(d, { ...g, ansprechpersonId: personId, datenEntfernen: false, ...person(b.mail) }),
    ).toEqual({ art: "betreiber_adresse" });
    const [p] = await db.sql`select ersetzt_am from ansprechperson where id = ${personId}`;
    expect(p.ersetzt_am).toBeNull();
  });
});

describe("Einladen", () => {
  it("legt einen Einladungslink an, das Token steht nur in der Mail, erneutes Einladen gibt einen neuen Link", async () => {
    const b = await betreiber();
    const { vereinId, personId, email } = await vereinMitPerson("SV Einladung");
    const r1 = await einladen(b.d, { token: b.token, origin: BASIS, vereinId });
    const r2 = await einladen(b.d, { token: b.token, origin: BASIS, vereinId });
    if (r1.art !== "erledigt" || r2.art !== "erledigt") throw new Error("nicht eingeladen");
    expect(r1.mail.an).toBe(email);
    expect(r1.mail.text).toContain("SV Einladung");
    expect(r1.mail.text).toContain("/verein/login#");
    const t1 = tokenAus(r1.mail.text);
    expect(t1).not.toBe(tokenAus(r2.mail.text));
    const links = await db.sql`
      select pruefwert, zweck from verein_link where ansprechperson_id = ${personId} order by erstellt_am`;
    expect(links.map((l) => l.zweck)).toEqual(["einladung", "einladung"]);
    expect(links[0].pruefwert).toBe(vereinLinkPruefwert(SITZUNG, t1));
    expect(await eintraege(b.id, "eingeladen")).toEqual([
      { objekte: [vereinId, personId] },
      { objekte: [vereinId, personId] },
    ]);
  });

  it("lehnt ab, wenn der Verein keine aktive Ansprechperson hat", async () => {
    const b = await betreiber();
    const vereinId = await legeVereinAn(db.sql, `SV Ohne ${++nummer}`);
    expect(await einladen(b.d, { token: b.token, origin: BASIS, vereinId })).toEqual({ art: "keine_person" });
    expect(await eintraege(b.id, "eingeladen")).toEqual([]);
  });
});

describe("Ansprechperson einsetzen, ersetzen, löschen", () => {
  it("setzt nur ohne aktive Person ein, mit Einladung und zwei Protokolleinträgen", async () => {
    const b = await betreiber();
    const { vereinId, personId } = await vereinMitPerson();
    const g = { token: b.token, origin: BASIS, vereinId };
    expect(await ansprechpersonEinsetzen(b.d, { ...g, ...person() })).toEqual({ art: "schon_aktiv" });
    expect(await ansprechpersonLoeschen(b.d, { token: b.token, origin: BASIS, ansprechpersonId: personId })).toEqual({
      art: "erledigt",
    });
    const neu = person();
    const r = await ansprechpersonEinsetzen(b.d, { ...g, ...neu });
    if (r.art !== "erledigt") throw new Error(r.art);
    expect(r.mail.an).toBe(neu.email);
    const [a] = await db.sql`select id from ansprechperson where verein_id = ${vereinId} and ersetzt_am is null`;
    expect(await eintraege(b.id, "ansprechperson_eingesetzt")).toEqual([{ objekte: [vereinId, a.id] }]);
    expect(await eintraege(b.id, "eingeladen")).toEqual([{ objekte: [vereinId, a.id] }]);
  });

  it("zwei gleichzeitige Einsetzen ergeben genau eine aktive Person", async () => {
    const b = await betreiber();
    const vereinId = await legeVereinAn(db.sql, `SV Gleichzeitig ${++nummer}`);
    const g = { token: b.token, origin: BASIS, vereinId };
    const r = await Promise.all([
      ansprechpersonEinsetzen(b.d, { ...g, ...person() }),
      ansprechpersonEinsetzen(b.d, { ...g, ...person() }),
    ]);
    expect(r.map((x) => x.art).sort()).toEqual(["erledigt", "schon_aktiv"]);
    const [{ n }] = await db.sql`
      select count(*)::int as n from ansprechperson where verein_id = ${vereinId} and ersetzt_am is null`;
    expect(n).toBe(1);
  });

  it("Ersetzen beendet Sitzungen und offene Links sofort und lädt die neue Person ein", async () => {
    const b = await betreiber();
    const { vereinId, personId } = await vereinMitPerson();
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
      values (${testPruefwert()}, ${personId}, ${vereinId}, now() + interval '1 day')`;
    await db.sql`
      insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
      values (${testPruefwert()}, 'login', ${personId}, ${vereinId}, now() + interval '1 hour')`;
    const neu = person();
    const r = await ansprechpersonErsetzen(b.d, {
      token: b.token,
      origin: BASIS,
      ansprechpersonId: personId,
      datenEntfernen: false,
      ...neu,
    });
    if (r.art !== "erledigt") throw new Error(r.art);
    expect(r.mail.an).toBe(neu.email);
    const [alt] = await db.sql`select ersetzt_am, email from ansprechperson where id = ${personId}`;
    expect(alt.ersetzt_am).not.toBeNull();
    const [{ offen }] = await db.sql`
      select count(*)::int as offen from verein_sitzung where ansprechperson_id = ${personId} and beendet_am is null`;
    expect(offen).toBe(0);
    const [{ links }] = await db.sql`
      select count(*)::int as links from verein_link where ansprechperson_id = ${personId} and verbraucht_am is null`;
    expect(links).toBe(0);
    const [n] = await db.sql`select id from ansprechperson where verein_id = ${vereinId} and ersetzt_am is null`;
    expect(await eintraege(b.id, "ansprechperson_ersetzt")).toEqual([{ objekte: [vereinId, personId, n.id] }]);
    // Eine nicht mehr aktive Person lässt sich nicht noch einmal ersetzen.
    expect(
      await ansprechpersonErsetzen(b.d, {
        token: b.token,
        origin: BASIS,
        ansprechpersonId: personId,
        datenEntfernen: false,
        ...person(),
      }),
    ).toEqual({ art: "nicht_gefunden" });
  });

  it("Löschen entfernt Name und Mail sofort, beendet Sitzungen und Links, Zusagen und Freigaben bleiben ohne Personendaten", async () => {
    const b = await betreiber();
    const { vereinId, personId } = await vereinMitPerson();
    const sponsor = await legeSponsorAn(db.sql);
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte: await legeTexteAn(db.sql) });
    const av = await legeAktionJeVereinAn(db.sql, aktion, vereinId);
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
      values (${testPruefwert()}, ${personId}, ${vereinId}, now() + interval '1 day')`;
    await db.sql`
      insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
      values (${testPruefwert()}, 'login', ${personId}, ${vereinId}, now() + interval '1 hour')`;
    const [vo] = await db.sql`select id, kanal, tonlage, rahmentext from vorlage order by kanal, tonlage limit 1`;
    const [t] = await db.sql`
      insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
      values (${av}, ${vereinId}, ${vo.kanal}, ${vo.tonlage}, ${vo.rahmentext}, 'vorlage', ${vo.id})
      returning id`;
    const [f] = await db.sql`
      insert into textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
      values (${t.id}, ${vereinId}, ${vo.kanal}, 1, ${personId})
      returning id`;
    expect(await ansprechpersonLoeschen(b.d, { token: b.token, origin: BASIS, ansprechpersonId: personId })).toEqual({
      art: "erledigt",
    });
    const [a] = await db.sql`
      select vorname, nachname, email, ersetzt_am, daten_entfernt_am from ansprechperson where id = ${personId}`;
    expect(a).toMatchObject({ vorname: null, nachname: null, email: null });
    expect(a.daten_entfernt_am).not.toBeNull();
    const [{ s }] = await db.sql`select count(*)::int as s from verein_sitzung where ansprechperson_id = ${personId}`;
    expect(s).toBe(0);
    const [{ links }] = await db.sql`
      select count(*)::int as links from verein_link where ansprechperson_id = ${personId} and verbraucht_am is null`;
    expect(links).toBe(0);
    const [z] = await db.sql`select ansprechperson_id from zusage where aktion_je_verein_id = ${av}`;
    expect(z.ansprechperson_id).toBe(personId);
    const [fr] = await db.sql`select ansprechperson_id from textfreigabe where id = ${f.id}`;
    expect(fr.ansprechperson_id).toBe(personId);
    expect(await eintraege(b.id, "ansprechperson_geloescht")).toEqual([{ objekte: [vereinId, personId] }]);
  });
});

describe("Auskunft", () => {
  it("gibt nur die Daten der gewählten Person heraus, mit Protokolleintrag", async () => {
    const b = await betreiber();
    const { vereinId, personId, email } = await vereinMitPerson();
    const neu = person();
    await ansprechpersonErsetzen(b.d, {
      token: b.token,
      origin: BASIS,
      ansprechpersonId: personId,
      datenEntfernen: false,
      ...neu,
    });
    const r = await ansprechpersonAuskunft(b.d, { token: b.token, origin: BASIS, ansprechpersonId: personId });
    if (r.art !== "erledigt") throw new Error(r.art);
    expect(r.auskunft.person.email).toBe(email);
    expect(JSON.stringify(r.auskunft)).not.toContain(neu.email);
    expect(await eintraege(b.id, "auskunft")).toEqual([{ objekte: [vereinId, personId] }]);
  });
});

describe("Lesen", () => {
  it("zeigt in der Liste nur erlaubte Felder ohne Personendaten und ohne Protokolleintrag", async () => {
    const b = await betreiber();
    const { vereinId, email } = await vereinMitPerson();
    const vorher = await protokollZahl();
    const liste = await vereineLesen(b.d, b.token);
    expect(liste).not.toBeNull();
    for (const v of liste!) {
      expect(Object.keys(v).sort()).toEqual(["aktionen", "ansprechperson", "farbe", "id", "kurzname", "name", "wappen"]);
    }
    expect(liste!.find((v) => v.id === vereinId)).toMatchObject({ ansprechperson: true, aktionen: 0 });
    expect(JSON.stringify(liste)).not.toContain(email);
    expect(await protokollZahl()).toBe(vorher);
  });

  it("zeigt auf der Seite eines Vereins Name und Mail nur mit Eintrag „angezeigt“ und nur erlaubte Felder", async () => {
    const b = await betreiber();
    const { vereinId, personId, email } = await vereinMitPerson();
    const seite = await vereinLesen(b.d, b.token, vereinId);
    expect(Object.keys(seite!).sort()).toEqual(["aktionen", "ansprechperson", "fruehere", "id", "kurzname", "name"]);
    expect(Object.keys(seite!.ansprechperson!).sort()).toEqual(["email", "erstellt_am", "id", "nachname", "vorname"]);
    expect(seite!.ansprechperson!.email).toBe(email);
    expect(await eintraege(b.id, "angezeigt")).toEqual([{ objekte: [vereinId, personId] }]);
    // Zwei gleichzeitige Aufrufe (Next.js rendert eine Seite unter Umständen zweimal) ergeben
    // einen Eintrag.
    await Promise.all([vereinLesen(b.d, b.token, vereinId), vereinLesen(b.d, b.token, vereinId)]);
    expect(await eintraege(b.id, "angezeigt")).toHaveLength(1);
    expect(await vereinLesen(b.d, b.token, "keine-uuid")).toBeNull();
    expect(await vereinLesen(b.d, b.token, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("Rückzug", () => {
  it("trägt den Rückzug ein, zeigt ihn auf der Seite des Vereins und lehnt Wiederholung, Unbekanntes und fremde Gründe ab", async () => {
    const b = await betreiber();
    const { vereinId } = await vereinMitPerson();
    const av = await aktionFuer(vereinId);
    const g = { token: b.token, origin: BASIS };
    const vorher = (await vereinLesen(b.d, b.token, vereinId))!.aktionen;
    expect(vorher).toHaveLength(1);
    expect(vorher[0]).toMatchObject({ aktion_je_verein_id: av, zugesagt: true, zurueckgezogen: null, rueckzug_moeglich: true });
    expect(Object.keys(vorher[0]).sort()).toEqual(
      ["aktion_je_verein_id", "kennung", "rueckzug_moeglich", "status", "titel", "zugesagt", "zurueckgezogen"].sort(),
    );
    expect(await rueckzugEintragen(b.d, { ...g, aktionJeVereinId: av, grund: "frei erfunden" })).toEqual({ art: "eingabe_fehler" });
    expect(await rueckzugEintragen(b.d, { ...g, aktionJeVereinId: av, grund: "wunsch_des_vereins" })).toEqual({
      art: "erledigt",
      vereinId,
    });
    expect(await eintraege(b.id, "zusage_zurueckgezogen")).toEqual([{ objekte: [vereinId, av] }]);
    const nachher = (await vereinLesen(b.d, b.token, vereinId))!.aktionen[0];
    expect(nachher).toMatchObject({ zugesagt: true, rueckzug_moeglich: false, zurueckgezogen: { grund: "wunsch_des_vereins" } });
    expect(await rueckzugEintragen(b.d, { ...g, aktionJeVereinId: av, grund: "sonstiges" })).toEqual({
      art: "schon_zurueckgezogen",
    });
    expect(
      await rueckzugEintragen(b.d, { ...g, aktionJeVereinId: "00000000-0000-4000-8000-000000000000", grund: "sonstiges" }),
    ).toEqual({ art: "nicht_gefunden" });
    expect(await rueckzugEintragen(b.d, { ...g, aktionJeVereinId: "keine-uuid", grund: "sonstiges" })).toEqual({
      art: "nicht_gefunden",
    });
  });

  it("lehnt nach Ende plus Nachfrist ab", async () => {
    const b = await betreiber();
    const { vereinId } = await vereinMitPerson();
    const av = await aktionFuer(vereinId, { ende: new Date(Date.now() - 3 * 24 * 3600 * 1000), nachfristStunden: 24 });
    expect((await vereinLesen(b.d, b.token, vereinId))!.aktionen[0].rueckzug_moeglich).toBe(false);
    expect(await rueckzugEintragen(b.d, { token: b.token, origin: BASIS, aktionJeVereinId: av, grund: "sonstiges" })).toEqual({
      art: "zu_spaet",
    });
  });
});

describe("Liste erlaubter Felder", () => {
  /** Schlüssel eines Objekts und aller verschachtelten Objekte, als Pfade. */
  function pfade(wert: unknown, vor = ""): string[] {
    if (Array.isArray(wert)) return wert.length ? pfade(wert[0], `${vor}[]`) : [];
    if (typeof wert !== "object" || wert === null) return [];
    return Object.entries(wert).flatMap(([k, v]) => [`${vor}${k}`, ...pfade(v, `${vor}${k}.`)]).sort();
  }

  it("jede Handlung gibt nur die festgelegten Felder zurück, direkt aus der Datenbank", async () => {
    const b = await betreiber();
    const pw = betreiberSitzungPruefwert(BS, b.token);
    const ad = [b.mail];
    const AUSKUNFT = [
      ...["farben", "freigaben", "links", "person", "sitzungen", "wappen", "zusagen"],
      ...["daten_entfernt_am", "email", "ersetzt_am", "erstellt_am", "nachname", "verein", "vorname"].map((k) => `person.${k}`),
    ].sort();
    const MAIL = ["ansprechperson_id", "email", "gueltig_stunden", "hinweis_text", "hinweis_version", "verein"];
    const p = person();
    const [{ x: angelegt }] = await db.sql`
      select intern.betreiber_verein_anlegen(${pw}, ${ad}, 'SV Felder', 'SVF', ${p.vorname}, ${p.nachname}, ${p.email}) as x`;
    expect(pfade(angelegt)).toEqual(["ansprechperson_id", "verein_id"]);
    const vereinId = (angelegt as { verein_id: string }).verein_id;
    const [{ x: geaendert }] = await db.sql`
      select intern.betreiber_verein_aendern(${pw}, ${ad}, ${vereinId}, 'SV Felder neu', 'SVF') as x`;
    expect(pfade(geaendert)).toEqual(["verein_id"]);
    const [{ x: eingeladen }] = await db.sql`
      select intern.betreiber_einladen(${pw}, ${ad}, ${vereinId}, ${testPruefwert()}) as x`;
    expect(pfade(eingeladen)).toEqual(MAIL);
    const [{ id: alt }] = await db.sql`select id from ansprechperson where verein_id = ${vereinId}`;
    const n = person();
    const [{ x: ersetzt }] = await db.sql`
      select intern.betreiber_ansprechperson_ersetzen(${pw}, ${ad}, ${alt}, ${n.vorname}, ${n.nachname}, ${n.email},
        false, ${testPruefwert()}) as x`;
    expect(pfade(ersetzt)).toEqual(MAIL);
    const [{ x: auskunft }] = await db.sql`select intern.betreiber_ansprechperson_auskunft(${pw}, ${ad}, ${alt}) as x`;
    expect(pfade(auskunft)).toEqual(AUSKUNFT);
    const [{ id: aktiv }] = await db.sql`select id from ansprechperson where verein_id = ${vereinId} and ersetzt_am is null`;
    const [{ x: geloescht }] = await db.sql`select intern.betreiber_ansprechperson_loeschen(${pw}, ${ad}, ${aktiv}) as x`;
    expect(pfade(geloescht)).toEqual(["ansprechperson_id"]);
    const e = person();
    const [{ x: eingesetzt }] = await db.sql`
      select intern.betreiber_ansprechperson_einsetzen(${pw}, ${ad}, ${vereinId}, ${e.vorname}, ${e.nachname}, ${e.email},
        ${testPruefwert()}) as x`;
    expect(pfade(eingesetzt)).toEqual(MAIL);
  });
});

describe("Schutz jeder Handlung", () => {
  async function alleHandlungen(d: VereinsAbhaengigkeiten, token: string, origin: string | null) {
    const { vereinId, personId } = await vereinMitPerson();
    const av = await aktionFuer(vereinId);
    const g = { token, origin };
    return {
      vereinId,
      personId,
      ergebnisse: [
        await vereinAnlegen(d, { ...g, name: "SV Schutz", kurzname: "SVS", ...person() }),
        await vereinAendern(d, { ...g, vereinId, name: "SV Geändert", kurzname: "SVG" }),
        await einladen(d, { ...g, vereinId }),
        await ansprechpersonEinsetzen(d, { ...g, vereinId, ...person() }),
        await ansprechpersonErsetzen(d, { ...g, ansprechpersonId: personId, datenEntfernen: true, ...person() }),
        await ansprechpersonLoeschen(d, { ...g, ansprechpersonId: personId }),
        await ansprechpersonAuskunft(d, { ...g, ansprechpersonId: personId }),
        await rueckzugEintragen(d, { ...g, aktionJeVereinId: av, grund: "sonstiges" }),
      ].map((r) => r.art),
    };
  }

  async function unveraendert(vereinId: string, personId: string) {
    const [v] = await db.sql`select name from verein where id = ${vereinId}`;
    expect(v.name).not.toBe("SV Geändert");
    const [p] = await db.sql`select ersetzt_am from ansprechperson where id = ${personId}`;
    expect(p.ersetzt_am).toBeNull();
    const [{ n }] = await db.sql`select count(*)::int as n from verein_link where verein_id = ${vereinId}`;
    expect(n).toBe(0);
    const [{ r }] = await db.sql`
      select count(*)::int as r from zusage_rueckzug z join aktion_je_verein av on av.id = z.aktion_je_verein_id
      where av.verein_id = ${vereinId}`;
    expect(r).toBe(0);
  }

  for (const [fall, origin] of [
    ["ohne Origin", null],
    ["mit fremdem Origin", "https://boese.invalid"],
  ] as const) {
    it(`lehnt jede Handlung ${fall} ab`, async () => {
      const b = await betreiber();
      const vorher = await protokollZahl();
      const r = await alleHandlungen(b.d, b.token, origin);
      expect(new Set(r.ergebnisse)).toEqual(new Set(["abgelehnt"]));
      await unveraendert(r.vereinId, r.personId);
      expect(await protokollZahl()).toBe(vorher);
    });
  }

  it("lehnt jede Handlung ohne Sitzung, mit Vorsitzung oder mit entfernter Adresse ab", async () => {
    const vor = await betreiber("vorsitzung");
    const sitzung = await betreiber();
    for (const [d, token] of [
      [vor.d, vor.token],
      [sitzung.d, neuesToken()],
      // Adresse nicht mehr in BETREIBER_ADRESSEN: sofort ohne Zugang, auch ohne Abgleich.
      [abh([neueMail("betrieb")]), sitzung.token],
    ] as const) {
      const vorher = await protokollZahl();
      const r = await alleHandlungen(d, token, BASIS);
      expect(new Set(r.ergebnisse)).toEqual(new Set(["ungueltig"]));
      await unveraendert(r.vereinId, r.personId);
      expect(await protokollZahl()).toBe(vorher);
    }
    expect(await vereineLesen(vor.d, vor.token)).toBeNull();
    expect(await vereinLesen(vor.d, vor.token, (await vereinMitPerson()).vereinId)).toBeNull();
  });

  it("ohne Protokolleintrag keine Handlung", async () => {
    const b = await betreiber();
    const { vereinId, personId } = await vereinMitPerson();
    const ohnePerson = await legeVereinAn(db.sql, `SV Ohne Person ${++nummer}`);
    const av = await aktionFuer(vereinId);
    await db.sql.unsafe(`
      create function public.protokoll_verweigern() returns trigger language plpgsql as
        $$ begin raise exception 'kein Eintrag' using errcode = 'HTF99'; end $$;
      create trigger protokoll_verweigern before insert on public.betreiber_protokoll
        for each row execute function public.protokoll_verweigern();`);
    try {
      const g = { token: b.token, origin: BASIS };
      for (const aufruf of [
        () => vereinAnlegen(b.d, { ...g, name: "SV Ohne Eintrag", kurzname: "SOE", ...person() }),
        () => vereinAendern(b.d, { ...g, vereinId, name: "SV Geändert", kurzname: "SVG" }),
        () => einladen(b.d, { ...g, vereinId }),
        () => ansprechpersonEinsetzen(b.d, { ...g, vereinId: ohnePerson, ...person() }),
        () => ansprechpersonErsetzen(b.d, { ...g, ansprechpersonId: personId, datenEntfernen: true, ...person() }),
        () => ansprechpersonLoeschen(b.d, { ...g, ansprechpersonId: personId }),
        () => ansprechpersonAuskunft(b.d, { ...g, ansprechpersonId: personId }),
        () => rueckzugEintragen(b.d, { ...g, aktionJeVereinId: av, grund: "sonstiges" }),
        () => vereinLesen(b.d, b.token, vereinId),
      ]) {
        await expect(aufruf()).rejects.toMatchObject({ code: "HTF99" });
      }
      await unveraendert(vereinId, personId);
      const [{ n }] = await db.sql`select count(*)::int as n from verein where name = 'SV Ohne Eintrag'`;
      expect(n).toBe(0);
      const [{ p }] = await db.sql`select count(*)::int as p from ansprechperson where verein_id = ${ohnePerson}`;
      expect(p).toBe(0);
    } finally {
      await db.sql.unsafe(`
        drop trigger protokoll_verweigern on public.betreiber_protokoll;
        drop function public.protokoll_verweigern();`);
    }
  });

  it("sperrt jede Handlung in Produktion", async () => {
    const b = await betreiber();
    const r = await alleHandlungen({ ...b.d, umgebung: "produktion" }, b.token, BASIS);
    expect(new Set(r.ergebnisse)).toEqual(new Set(["gesperrt"]));
    await unveraendert(r.vereinId, r.personId);
    expect(await vereineLesen({ ...b.d, umgebung: "produktion" }, b.token)).toBeNull();
  });
});
