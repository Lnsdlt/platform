import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anmelden } from "@/lib/anmeldung/anmelden";
import { legeBetriebseinstellungAn, legeSponsorAn, legeTexteAn, type Texte } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import { auskunft, AUSKUNFT_KENNUNG, type AuskunftsEingabe } from "./auskunft";
import { abmelden, loeschen } from "./links";
import { abh, eingabe, melde, naechste, S, seite as seiteMit, tokenAus } from "./testhilfe";

// Auskunft an die betroffene Person (Plan 4.8, P11) gegen eine echte Testdatenbank.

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

const seite = (verein?: string) => seiteMit(db, basis, {}, undefined, verein);

function anfrage(email: string, mehr: Partial<AuskunftsEingabe> = {}): AuskunftsEingabe {
  const n = naechste();
  return {
    email,
    falle: "",
    marke: formularMarke(S, AUSKUNFT_KENNUNG, new Date(Date.now() - 10_000)),
    ip: `198.51.${n % 250}.${(n >> 8) % 250}`,
    ...mehr,
  };
}

async function vereinsname(verein: string): Promise<string> {
  const [{ name }] = await db.sql`select name from verein where id = ${verein}`;
  return name as string;
}

describe("Auskunft", () => {
  it("schickt die Daten aller Vereine an genau die eingegebene Adresse", async () => {
    const a = await seite();
    const b = await seite();
    const adresse = `auskunft-${naechste()}@beispiel.invalid`;
    await melde(db, a, { email: adresse, vorname: "Erika", nachname: "Auskunft", werbung: true });
    await melde(db, b, { email: adresse, vorname: "Erika", nachname: "Auskunft" }, false);

    const r = await auskunft(abh(db), anfrage(adresse.toUpperCase()));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    expect(r.mail.an).toBe(adresse.toUpperCase());
    expect(r.mail.absenderName).toBe("Hometurf");
    expect(r.mail.text.startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    for (const erwartet of [await vereinsname(a.verein), await vereinsname(b.verein), "Erika", "Auskunft", adresse]) {
      expect(r.mail.text).toContain(erwartet);
    }
    expect(r.mail.text).toContain("bestätigt");
    expect(r.mail.text).toContain("nicht bestätigt");
    expect(r.mail.text).toMatch(/werbung, Fassung \d+: erteilt/i);
    expect(r.mail.text).toContain("beispiel.invalid");
    // Keine Prüfwerte, Tokens oder Kennungen der Datenbank in der Mail.
    expect(r.mail.text).not.toMatch(/[0-9a-f]{64}/);
    expect(r.mail.text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("enthält Links zum Abmelden je Verein und zum Löschen, die funktionieren (Plan 4.7)", async () => {
    const a = await seite();
    const b = await seite();
    const adresse = `links-${naechste()}@beispiel.invalid`;
    await melde(db, a, { email: adresse, werbung: true });
    await melde(db, b, { email: adresse, werbung: true });
    const r = await auskunft(abh(db), anfrage(adresse));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    const abmeldelinks = [...r.mail.text.matchAll(/\/abmelden\/([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    expect(abmeldelinks).toHaveLength(2);
    for (const t of abmeldelinks) expect(await abmelden(abh(db), t)).toBe("abgemeldet");
    const widerrufen = await db.sql`
      select distinct verein_id from einwilligung_ereignis
      where art = 'widerrufen' and verein_id in ${db.sql([a.verein, b.verein])}`;
    expect(widerrufen).toHaveLength(2);
    expect(await loeschen(abh(db), tokenAus(r.mail.text, "loeschen"))).toBe("geloescht");
    expect(await db.sql`select 1 from fan where email_normalisiert = ${adresse}`).toHaveLength(0);
  });

  it("nennt keine Daten anderer Fans, auch nicht beim selben Verein", async () => {
    const s = await seite();
    const meine = `meine-${naechste()}@beispiel.invalid`;
    await melde(db, s, { email: meine, vorname: "Erika", nachname: "Eigen" });
    await melde(db, s, { vorname: "Max", nachname: "Fremd" });
    const r = await auskunft(abh(db), anfrage(meine));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    expect(r.mail.text).toContain("Eigen");
    expect(r.mail.text).not.toContain("Fremd");
  });

  it("schickt einer anderen Schreibweise derselben Adresse nur, was mit ihr angemeldet wurde [P2]", async () => {
    const s = await seite();
    const n = naechste();
    const original = `erika.${n}@beispiel.invalid`;
    const variante = `erika.${n}+x@beispiel.invalid`;
    await melde(db, s, { email: original, vorname: "Erika", nachname: "Original" }, false);
    // Erneute Anmeldung mit einer Variante, noch unbestätigt: Sie hängt am neuen Link.
    const zweite = await anmelden(
      abh(db),
      eingabe(s.kennung, { email: variante, vorname: "Erik", nachname: "Variante" }),
    );
    expect(zweite.art).toBe("angenommen");

    const r = await auskunft(abh(db), anfrage(variante));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    expect(r.mail.text).toContain("Variante");
    expect(r.mail.text).not.toContain("Original");
    expect(r.mail.text).not.toContain(original);

    const ohne = await auskunft(abh(db), anfrage(`erika.${n}+y@beispiel.invalid`));
    expect(ohne).toEqual({ art: "angenommen", mail: null });
  });

  it("verrät einer anderen Schreibweise weder den Namen des Fans noch erledigte Anmeldungen [P2]", async () => {
    const s = await seite();
    const n = naechste();
    const original = `anna.${n}@beispiel.invalid`;
    const variante = `anna.${n}+x@beispiel.invalid`;
    await melde(db, s, { email: original, vorname: "Anna", nachname: "Alt" }, false);
    // Variante mit demselben Namen: Am Link steht kein eigener Name.
    await anmelden(abh(db), eingabe(s.kennung, { email: variante, vorname: "Anna", nachname: "Alt" }));
    // Das Original meldet sich mit neuem Namen an und bestätigt.
    await melde(db, s, { email: original, vorname: "Anna", nachname: "Geheimname" });

    const r = await auskunft(abh(db), anfrage(variante));
    // Der Link der Variante ist mit der Bestätigung verbraucht: nichts mehr zu berichten.
    expect(r).toEqual({ art: "angenommen", mail: null });
  });

  it("nennt bei einer offenen Anmeldung einer anderen Schreibweise ohne eigenen Namen keinen Namen", async () => {
    const s = await seite();
    const n = naechste();
    const original = `bert.${n}@beispiel.invalid`;
    const variante = `bert.${n}+x@beispiel.invalid`;
    await melde(db, s, { email: original, vorname: "Bert", nachname: "Bekannt" }, false);
    await anmelden(abh(db), eingabe(s.kennung, { email: variante, vorname: "Bert", nachname: "Bekannt" }));
    const r = await auskunft(abh(db), anfrage(variante));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    expect(r.mail.text).toContain(variante);
    expect(r.mail.text).not.toContain("Bekannt");
  });

  it("antwortet ohne Daten gleich und schickt keine Mail", async () => {
    const r = await auskunft(abh(db), anfrage(`unbekannt-${naechste()}@beispiel.invalid`));
    expect(r).toEqual({ art: "angenommen", mail: null });
  });

  it("hat nach dem Löschen nichts mehr zu berichten", async () => {
    const s = await seite();
    const adresse = `geloescht-${naechste()}@beispiel.invalid`;
    const links = await melde(db, s, { email: adresse });
    await loeschen(abh(db), links.loeschen);
    expect(await auskunft(abh(db), anfrage(adresse))).toEqual({ art: "angenommen", mail: null });
  });

  it("weist Bots neutral ab: Falle, fehlende, fremde oder zu frische Marke", async () => {
    const s = await seite();
    const adresse = `bot-${naechste()}@beispiel.invalid`;
    await melde(db, s, { email: adresse });
    const neutral = { art: "angenommen", mail: null };
    expect(await auskunft(abh(db), anfrage(adresse, { falle: "https://beispiel.invalid" }))).toEqual(neutral);
    expect(await auskunft(abh(db), anfrage(adresse, { marke: "" }))).toEqual(neutral);
    expect(
      await auskunft(abh(db), anfrage(adresse, { marke: formularMarke(S, s.kennung, new Date(Date.now() - 10_000)) })),
    ).toEqual(neutral);
    expect(await auskunft(abh(db), anfrage(adresse, { marke: formularMarke(S, AUSKUNFT_KENNUNG, new Date()) }))).toEqual(
      neutral,
    );
  });

  it("begrenzt die Mails je Adresse gemeinsam mit der Anmeldung [P10]", async () => {
    const s = await seite();
    const adresse = `rate-${naechste()}@beispiel.invalid`;
    await melde(db, s, { email: adresse }); // 1. Mail an die Adresse
    const zweite = await auskunft(abh(db), anfrage(adresse));
    const dritte = await auskunft(abh(db), anfrage(adresse));
    const vierte = await auskunft(abh(db), anfrage(adresse));
    expect(zweite.art === "angenommen" && zweite.mail).toBeTruthy();
    expect(dritte.art === "angenommen" && dritte.mail).toBeTruthy();
    expect(vierte).toEqual({ art: "angenommen", mail: null });
  });

  it("begrenzt die Anfragen je IP", async () => {
    const ip = `192.0.2.${naechste() % 250}`;
    const antworten = [];
    for (let i = 0; i < 21; i++) {
      antworten.push(await auskunft(abh(db), anfrage(`ip-${naechste()}@beispiel.invalid`, { ip })));
    }
    // Die 21. Anfrage zählt nicht mehr, auch wenn es Daten gäbe.
    const s = await seite();
    const adresse = `ip-daten-${naechste()}@beispiel.invalid`;
    await melde(db, s, { email: adresse });
    expect(await auskunft(abh(db), anfrage(adresse, { ip }))).toEqual({ art: "angenommen", mail: null });
    expect(antworten.every((a) => a.art === "angenommen")).toBe(true);
  });

  it("meldet eine ungültige Adresse als Eingabefehler", async () => {
    expect(await auskunft(abh(db), anfrage("keine-adresse"))).toEqual({ art: "eingabe_fehler" });
    expect(await auskunft(abh(db), anfrage(`${"a".repeat(250)}@beispiel.invalid`))).toEqual({ art: "eingabe_fehler" });
    expect(await auskunft(abh(db), anfrage(["x"] as unknown as string))).toEqual({ art: "eingabe_fehler" });
  });

  it("ist in Produktion gesperrt", async () => {
    expect(await auskunft(abh(db, "produktion"), anfrage("erika@beispiel.invalid"))).toEqual({ art: "gesperrt" });
  });
});
