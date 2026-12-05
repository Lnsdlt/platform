import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ladeAktionsseite } from "@/lib/aktion/aktionsseite";
import { anmelden } from "@/lib/anmeldung/anmelden";
import { bestaetige } from "@/lib/anmeldung/bestaetigen";
import {
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  type AktionsEinstellungen,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imVereinsvorgang } from "@/lib/db/vereinsvorgang";
import { adressPruefwert, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import { fristenAbarbeiten } from "./fristen";
import { abmelden, istFanLink, loeschen } from "./links";
import { abh, eingabe, melde, naechste, S, seite as seiteMit, tokenAus, type Seite } from "./testhilfe";

// Abmelden und Löschen (Plan 4.7) gegen eine echte Testdatenbank.

let db: Testdatenbank;
let basis: { sponsor: string; texte: Texte };

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  basis = { sponsor: await legeSponsorAn(db.sql), texte: await legeTexteAn(db.sql) };
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

const seite = (e: Partial<AktionsEinstellungen> = {}, aktion?: string) => seiteMit(db, basis, e, aktion);

async function stand(s: Seite): Promise<number> {
  const a = await ladeAktionsseite(abh(db), s.kennung);
  if (a.art !== "laeuft" && a.art !== "beendet") throw new Error(a.art);
  return a.stand.teilnahmen;
}

async function ereignisse(verein: string) {
  return db.sql`
    select e.art, t.art as text_art, e.fan_id, e.adress_pruefwert, e.teilnahme_id
    from einwilligung_ereignis e join einwilligungstext t on t.id = e.einwilligungstext_id
    where e.verein_id = ${verein} order by e.zeitpunkt, e.art`;
}

describe("Abmelden", () => {
  it("widerruft die bestätigte Werbe-Einwilligung, der Zähler bleibt", async () => {
    const s = await seite();
    const links = await melde(db, s, { werbung: true });
    const vorher = await stand(s);
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    const e = await ereignisse(s.verein);
    expect(e.filter((z) => z.art === "widerrufen").map((z) => z.text_art)).toEqual(["werbung"]);
    expect(await stand(s)).toBe(vorher);
  });

  it("zählt einen zweiten Klick nicht noch einmal, und der Link bleibt gültig", async () => {
    const s = await seite();
    const links = await melde(db, s, { werbung: true });
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    expect(await istFanLink(abh(db), links.abmelden, "abmelden")).toBe(true);
    const e = await ereignisse(s.verein);
    expect(e.filter((z) => z.art === "widerrufen")).toHaveLength(1);
  });

  it("gilt wieder nach einer neuen, ausdrücklich bestätigten Werbe-Einwilligung in einer anderen Aktion", async () => {
    const erste = await seite();
    // Zweite Aktion beim selben Verein.
    const beiZweiter = await seiteMit(db, basis, {}, undefined, erste.verein);
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const links = await melde(db, erste, { email: adresse, werbung: true });
    await abmelden(abh(db), links.abmelden);
    await melde(db, beiZweiter, { email: adresse, werbung: true });
    const [{ aktiv }] = await db.sql`
      select intern.werbung_aktiv(f.id) as aktiv from fan f
      where f.verein_id = ${erste.verein} and f.email_normalisiert = ${adresse}`;
    expect(aktiv).toBe(true);
  });

  it("gilt auch, wenn der Fan vor dem Bestätigen abmeldet", async () => {
    const s = await seite();
    const adresse = `vorher-${naechste()}@beispiel.invalid`;
    const links = await melde(db, s, { email: adresse, werbung: true }, false);
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    expect((await bestaetige(abh(db), links.bestaetigen)).ergebnis).toBe("bestaetigt");
    const aktiv = async () =>
      (
        await db.sql`
          select intern.werbung_aktiv(f.id) as aktiv from fan f
          where f.verein_id = ${s.verein} and f.email_normalisiert = ${adresse}`
      )[0].aktiv;
    expect(await aktiv()).toBe(false);
    // Die Teilnahme zählt trotzdem.
    expect(await stand(s)).toBe(1);
    // Ein weiterer Klick schreibt nichts Neues.
    const vorher = (await ereignisse(s.verein)).length;
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    expect(await ereignisse(s.verein)).toHaveLength(vorher);
    expect(await aktiv()).toBe(false);
  });

  it("verliert den Widerruf nicht, wenn eine offene Anmeldung danach verfällt oder schon zählt", async () => {
    for (const weg of ["frist", "schon_dabei"] as const) {
      const x = await seite();
      const y = await seiteMit(db, basis, {}, undefined, x.verein);
      const adresse = `widerruf-${weg}-${naechste()}@beispiel.invalid`;
      const beiX = await melde(db, x, { email: adresse, werbung: true });
      const beiY = await melde(db, y, { email: adresse, werbung: true }, false);
      if (weg === "schon_dabei") {
        // Die Adresse zählt in Aktion Y schon bei einem anderen Verein.
        const anderer = await seiteMit(db, basis, {}, y.aktion);
        await melde(db, anderer, { email: adresse });
      }
      expect(await abmelden(abh(db), beiX.abmelden)).toBe("abgemeldet");
      if (weg === "frist") {
        await db.sql`update teilnahme set angemeldet_am = now() - interval '8 days'
                     where verein_id = ${y.verein} and aktion_id = ${y.aktion}`;
        await fristenAbarbeiten(abh(db));
      } else {
        expect((await bestaetige(abh(db), beiY.bestaetigen)).ergebnis).toBe("schon_dabei");
      }
      const [{ aktiv }] = await db.sql`
        select intern.werbung_aktiv(f.id) as aktiv from fan f
        where f.verein_id = ${x.verein} and f.email_normalisiert = ${adresse}`;
      expect(aktiv, weg).toBe(false);
    }
  });

  it("antwortet ohne Werbe-Einwilligung gleich und schreibt nichts", async () => {
    const s = await seite();
    const links = await melde(db, s, { werbung: false });
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    expect((await ereignisse(s.verein)).filter((z) => z.art === "widerrufen")).toHaveLength(0);
  });

  it("gilt nur für den Verein des Links", async () => {
    const a = await seite();
    const b = await seite();
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const beiA = await melde(db, a, { email: adresse, werbung: true });
    await melde(db, b, { email: adresse, werbung: true });
    await abmelden(abh(db), beiA.abmelden);
    expect((await ereignisse(a.verein)).some((z) => z.art === "widerrufen")).toBe(true);
    expect((await ereignisse(b.verein)).some((z) => z.art === "widerrufen")).toBe(false);
  });

  it("wirkt in der Datenbank nur im Vorgang des Vereins, zu dem der Link gehört", async () => {
    const a = await seite();
    const b = await seite();
    const links = await melde(db, a, { werbung: true });
    const [{ e }] = await imVereinsvorgang(
      db.appSql,
      b.verein,
      (tx) => tx`select intern.abmelden(${tokenPruefwert(S, links.abmelden)}) as e`,
    );
    expect(e).toBe("ungueltig");
    expect((await ereignisse(a.verein)).some((z) => z.art === "widerrufen")).toBe(false);
  });

  it("gilt auch gegen eine Bestätigung, die erst nach Beginn des Abmeldens gespeichert wurde", async () => {
    const s = await seite();
    const links = await melde(db, s, { werbung: true });
    // Simuliert eine Bestätigung, deren Zeitpunkt nach dem Beginn der Abmelde-Transaktion liegt.
    await db.sql`
      update einwilligung_ereignis set zeitpunkt = now() + interval '2 seconds'
      where verein_id = ${s.verein} and art = 'bestaetigt'`;
    expect(await abmelden(abh(db), links.abmelden)).toBe("abgemeldet");
    const [{ aktiv }] = await db.sql`
      select intern.werbung_aktiv(t.fan_id) as aktiv from teilnahme t where t.verein_id = ${s.verein}`;
    expect(aktiv).toBe(false);
  });

  it("nimmt keinen Lösch- oder Bestätigungslink und kein erfundenes Token an", async () => {
    const s = await seite();
    const links = await melde(db, s, { werbung: true });
    expect(await abmelden(abh(db), links.loeschen)).toBe("ungueltig");
    expect(await abmelden(abh(db), links.bestaetigen)).toBe("ungueltig");
    expect(await abmelden(abh(db), "A".repeat(43))).toBe("ungueltig");
    expect(await abmelden(abh(db), ["x"] as unknown as string)).toBe("ungueltig");
    expect(await istFanLink(abh(db), links.loeschen, "abmelden")).toBe(false);
  });

  it("ist in Produktion gesperrt", async () => {
    const s = await seite();
    const links = await melde(db, s, { werbung: true });
    expect(await abmelden(abh(db, "produktion"), links.abmelden)).toBe("gesperrt");
    expect(await istFanLink(abh(db, "produktion"), links.abmelden, "abmelden")).toBe(false);
  });

  it("bleibt abgemeldet, wenn sich der Fan in derselben Aktion noch einmal anmeldet", async () => {
    const s = await seite();
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const erste = await melde(db, s, { email: adresse, werbung: true });
    await abmelden(abh(db), erste.abmelden);
    const zweite = await anmelden(abh(db), eingabe(s.kennung, { email: adresse, werbung: true }));
    // Schon bestätigt: keine neue Mail, die Abmeldung gilt weiter.
    expect(zweite).toEqual({ art: "angenommen", mail: null });
    const [{ aktiv }] = await db.sql`
      select intern.werbung_aktiv(f.id) as aktiv from fan f
      where f.verein_id = ${s.verein} and f.email_normalisiert = ${adresse}`;
    expect(aktiv).toBe(false);
  });
});

describe("Löschen", () => {
  it("entfernt Name und Adresse bei allen Vereinen, auch bei anderer Schreibweise", async () => {
    const a = await seite();
    const b = await seite();
    const fremd = await seite();
    const n = naechste();
    const beiA = await melde(db, a, { email: `erika.${n}@beispiel.invalid` });
    await melde(db, b, { email: `Erika.${n}+verein@beispiel.invalid` });
    const anderer = await melde(db, fremd);
    expect(await loeschen(abh(db), beiA.loeschen)).toBe("geloescht");
    const fans = await db.sql`
      select verein_id from fan where email_normalisiert = ${`erika.${n}@beispiel.invalid`}`;
    expect(fans).toEqual([]);
    // Andere Fans bleiben.
    expect(await istFanLink(abh(db), anderer.loeschen, "loeschen")).toBe(true);
  });

  it("lässt die Zähler aller Vereine unverändert, die Teilnahme bleibt ohne Fan und Domain", async () => {
    const a = await seite();
    const b = await seite({}, a.aktion);
    const c = await seite();
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const beiA = await melde(db, a, { email: adresse });
    await melde(db, c, { email: adresse });
    // Bei B nur angemeldet, nicht bestätigt: Die Adresse zählt in dieser Aktion schon bei A.
    await melde(db, b, { email: adresse }, false);
    const vorher = [await stand(a), await stand(c)];
    expect(await loeschen(abh(db), beiA.loeschen)).toBe("geloescht");
    expect([await stand(a), await stand(c)]).toEqual(vorher);
    const teilnahmen = await db.sql`
      select fan_id, pruef_domain, bestaetigt_am from teilnahme where verein_id in ${db.sql([a.verein, c.verein])}`;
    expect(teilnahmen).toHaveLength(2);
    for (const t of teilnahmen) {
      expect(t.fan_id).toBeNull();
      expect(t.pruef_domain).toBeNull();
      expect(t.bestaetigt_am).not.toBeNull();
    }
    // Die unbestätigte Teilnahme bei B zählte nie und ist ganz weg, samt Ereignissen.
    expect(await db.sql`select 1 from teilnahme where verein_id = ${b.verein}`).toHaveLength(0);
    expect(await db.sql`select 1 from einwilligung_ereignis where verein_id = ${b.verein}`).toHaveLength(0);
  });

  it("lässt die Einwilligungs-Ereignisse als Nachweis mit dem Prüfwert je Aktion stehen [P6]", async () => {
    const a = await seite();
    const c = await seite();
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const beiA = await melde(db, a, { email: adresse, werbung: true });
    await melde(db, c, { email: adresse });
    await loeschen(abh(db), beiA.loeschen);
    for (const s of [a, c]) {
      const e = await ereignisse(s.verein);
      expect(e.length).toBeGreaterThan(0);
      for (const z of e) {
        expect(z.fan_id).toBeNull();
        expect(z.adress_pruefwert).toBe(adressPruefwert(S, s.aktion, adresse));
      }
    }
  });

  it("lässt alle Links der Adresse verfallen, auch abweichende Namen und Schreibweisen", async () => {
    const s = await seite();
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const erste = await melde(db, s, { email: adresse }, false);
    const zweite = await anmelden(
      abh(db),
      eingabe(s.kennung, { email: adresse.replace("@", "+x@"), vorname: "Erik", nachname: "Muster" }),
    );
    if (zweite.art !== "angenommen" || !zweite.mail) throw new Error("Mail fehlt");
    expect(await loeschen(abh(db), erste.loeschen)).toBe("geloescht");
    expect(await db.sql`select 1 from link_token where verein_id = ${s.verein}`).toHaveLength(0);
    expect((await bestaetige(abh(db), tokenAus(zweite.mail.text, "bestaetigen"))).ergebnis).toBe("ungueltig");
    expect(await abmelden(abh(db), erste.abmelden)).toBe("ungueltig");
    expect(await loeschen(abh(db), erste.loeschen)).toBe("ungueltig");
  });

  it("hält die Doppelprüfung der Aktion nach dem Löschen aufrecht (Regel 15)", async () => {
    const a = await seite();
    const b = await seite({}, a.aktion);
    const adresse = `fan-${naechste()}@beispiel.invalid`;
    const beiA = await melde(db, a, { email: adresse });
    await loeschen(abh(db), beiA.loeschen);
    const neu = await anmelden(abh(db), eingabe(b.kennung, { email: adresse }));
    if (neu.art !== "angenommen" || !neu.mail) throw new Error("Mail fehlt");
    expect((await bestaetige(abh(db), tokenAus(neu.mail.text, "bestaetigen"))).ergebnis).toBe("schon_dabei");
  });

  it("nimmt keinen Abmelde- oder Bestätigungslink an und ist in Produktion gesperrt", async () => {
    const s = await seite();
    const links = await melde(db, s);
    expect(await loeschen(abh(db), links.abmelden)).toBe("ungueltig");
    expect(await loeschen(abh(db), links.bestaetigen)).toBe("ungueltig");
    expect(await loeschen(abh(db), "A".repeat(43))).toBe("ungueltig");
    expect(await loeschen(abh(db, "produktion"), links.loeschen)).toBe("gesperrt");
    expect(await istFanLink(abh(db), links.loeschen, "loeschen")).toBe(true);
  });
});
