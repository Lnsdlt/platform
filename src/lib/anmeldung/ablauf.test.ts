import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type AktionsEinstellungen,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { anmelden, type AnmeldeEingabe, type Abhaengigkeiten } from "./anmelden";
import { antwortFuerFormular } from "./antwort";
import { ladeAktionsseite } from "@/lib/aktion/aktionsseite";
import { standNachBestaetigung } from "@/lib/aktion/nach-bestaetigung";
import { bestaetige, bestaetigeTeilnahme, istBestaetigungslink } from "./bestaetigen";

// Ablauf der Anmeldung in der Anwendung, gegen eine echte Testdatenbank.
const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
let sponsor: string;
let texte: Texte;
let nummer = 0;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  sponsor = await legeSponsorAn(db.sql, "Beispiel Stadtwerke");
  texte = await legeTexteAn(db.sql);
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

function abh(umgebung: Umgebung = "lokal"): Abhaengigkeiten {
  return { sql: db.appSql, schluessel: S, umgebung, basisUrl: BASIS };
}

async function seite(einstellungen: Partial<AktionsEinstellungen> = {}, aktionId?: string) {
  const aktion = aktionId ?? (await legeAktionAn(db.sql, { sponsorId: sponsor, texte, ...einstellungen }));
  const verein = await legeVereinAn(db.sql, `TSV Beispiel ${++nummer}`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  return { aktion, verein, av, kennung: kennung as string };
}

function eingabe(kennung: string, mehr: Partial<AnmeldeEingabe> = {}): AnmeldeEingabe {
  return {
    kennung,
    vorname: "Erika",
    nachname: "Beispiel",
    email: `fan-${++nummer}@beispiel.invalid`,
    werbung: false,
    alter: false,
    falle: "",
    marke: formularMarke(S, kennung, new Date(Date.now() - 10_000)),
    ip: `203.0.${nummer % 250}.10`,
    ...mehr,
  };
}

function tokenAus(text: string, pfad: string): string {
  const treffer = new RegExp(`${BASIS}/${pfad}#([A-Za-z0-9_-]+)`).exec(text);
  if (!treffer) throw new Error(`Kein Link ${pfad} in der Mail`);
  return treffer[1];
}

describe("anmelden", () => {
  it("speichert die Anmeldung und liefert die Bestätigungsmail an genau diese Adresse", async () => {
    const s = await seite();
    const e = eingabe(s.kennung);
    const ergebnis = await anmelden(abh(), e);
    expect(ergebnis.art).toBe("angenommen");
    if (ergebnis.art !== "angenommen" || !ergebnis.mail) throw new Error("Mail fehlt");
    expect(ergebnis.mail.an).toBe(e.email);
    expect(ergebnis.mail.absenderName).toMatch(/^TSV Beispiel \d+ x Beispiel Stadtwerke$/);
    const [{ n }] = await db.sql`select count(*)::int as n from teilnahme where aktion_je_verein_id = ${s.av}`;
    expect(n).toBe(1);
  });

  it("speichert die normalisierte Adresse und die Prüfmerkmale", async () => {
    const s = await seite();
    await anmelden(abh(), eingabe(s.kennung, { email: " Erika.B+test@GoogleMail.com ", ip: "203.0.113.57" }));
    const [z] = await db.sql`
      select f.email, f.email_normalisiert, t.pruef_domain, t.pruef_wegwerf, t.pruef_ip_wert
      from teilnahme t join fan f on f.id = t.fan_id where t.aktion_je_verein_id = ${s.av}`;
    expect(z.email).toBe("Erika.B+test@GoogleMail.com");
    expect(z.email_normalisiert).toBe("erikab@gmail.com");
    expect(z.pruef_domain).toBe("gmail.com");
    expect(z.pruef_wegwerf).toBe(false);
    expect(z.pruef_ip_wert).toMatch(/^[0-9a-f]{64}$/);
  });

  it("markiert Wegwerf-Adressen nur und nimmt sie an [P3]", async () => {
    const s = await seite();
    const ergebnis = await anmelden(abh(), eingabe(s.kennung, { email: "erika@mailinator.com" }));
    expect(ergebnis.art).toBe("angenommen");
    const [{ pruef_wegwerf }] = await db.sql`select pruef_wegwerf from teilnahme where aktion_je_verein_id = ${s.av}`;
    expect(pruef_wegwerf).toBe(true);
  });

  it("meldet Fehler nur zur eigenen Eingabe: Namen, Adresse, Pflicht-Einwilligung, Alter", async () => {
    const s = await seite({ werbeEinwilligung: "pflicht", mindestalter: 16 });
    const leer = await anmelden(abh(), eingabe(s.kennung, { vorname: " ", nachname: "", email: "kaputt" }));
    expect(leer).toEqual({ art: "eingabe_fehler", felder: ["vorname", "nachname", "email"] });
    const lang = await anmelden(abh(), eingabe(s.kennung, { vorname: "x".repeat(101) }));
    expect(lang).toEqual({ art: "eingabe_fehler", felder: ["vorname"] });
    expect(await anmelden(abh(), eingabe(s.kennung, { werbung: false, alter: true }))).toEqual({
      art: "eingabe_fehler",
      felder: ["werbung"],
    });
    expect(await anmelden(abh(), eingabe(s.kennung, { werbung: true, alter: false }))).toEqual({
      art: "eingabe_fehler",
      felder: ["alter"],
    });
    expect((await anmelden(abh(), eingabe(s.kennung, { werbung: true, alter: true }))).art).toBe("angenommen");
  });

  it("meldet eine nicht offene oder unbekannte Aktionsseite", async () => {
    const tag = 24 * 3600 * 1000;
    const vorbei = await seite({ beginn: new Date(Date.now() - 2 * tag), ende: new Date(Date.now() - tag) });
    expect(await anmelden(abh(), eingabe(vorbei.kennung))).toEqual({ art: "nicht_offen" });
    expect(await anmelden(abh(), eingabe("gibt-es-nicht"))).toEqual({ art: "nicht_offen" });
  });

  it("antwortet bei Bot-Falle und gefälschter Marke neutral, ohne zu speichern", async () => {
    const s = await seite();
    const faelle = [
      eingabe(s.kennung, { falle: "https://beispiel.invalid" }),
      // Die Falle wiegt schwerer als ein Hinweis zur Marke.
      eingabe(s.kennung, { falle: "https://beispiel.invalid", marke: formularMarke(S, s.kennung, new Date()) }),
      eingabe(s.kennung, { marke: formularMarke(S, "andere-seite", new Date(Date.now() - 10_000)) }),
      eingabe(s.kennung, { marke: formularMarke(S, "andere-seite", new Date()) }),
      eingabe(s.kennung, { marke: "123.abc" }),
    ];
    for (const e of faelle) {
      expect(await anmelden(abh(), e)).toEqual({ art: "angenommen", mail: null });
    }
    const [{ n }] = await db.sql`select count(*)::int as n from fan where verein_id = ${s.verein}`;
    expect(n).toBe(0);
  });

  it("meldet zu schnelles Absenden und abgelaufene Marke offen, ohne zu speichern oder zu zählen (5-C)", async () => {
    const s = await seite();
    const email = `marke-${++nummer}@beispiel.invalid`;
    const schnell = eingabe(s.kennung, { email, marke: formularMarke(S, s.kennung, new Date()) });
    const alt = eingabe(s.kennung, { email, marke: formularMarke(S, s.kennung, new Date(Date.now() - 61 * 60_000)) });
    expect(await anmelden(abh(), schnell)).toEqual({ art: "zu_schnell" });
    expect(await anmelden(abh(), alt)).toEqual({ art: "abgelaufen" });
    const [{ n }] = await db.sql`select count(*)::int as n from fan where verein_id = ${s.verein}`;
    expect(n).toBe(0);
    // Kein Kontingent verbraucht: Danach geht die Anmeldung mit derselben Adresse durch.
    for (let i = 0; i < 3; i++) await anmelden(abh(), schnell);
    const gut = await anmelden(abh(), eingabe(s.kennung, { email }));
    expect(gut.art === "angenommen" && gut.mail !== null).toBe(true);
  });

  it("begrenzt Mails je Adresse und Anmeldungen je IP und antwortet dabei neutral [P10]", async () => {
    const s = await seite();
    const email = `rate-${++nummer}@beispiel.invalid`;
    const mails = [];
    for (let i = 0; i < 4; i++) {
      const r = await anmelden(abh(), eingabe(s.kennung, { email, ip: `198.51.100.${i}` }));
      expect(r.art).toBe("angenommen");
      mails.push(r.art === "angenommen" && r.mail !== null);
    }
    expect(mails).toEqual([true, true, true, false]);

    const ip = "192.0.2.77";
    const proIp = [];
    for (let i = 0; i < 21; i++) {
      const r = await anmelden(abh(), eingabe(s.kennung, { ip }));
      proIp.push(r.art === "angenommen" && r.mail !== null);
    }
    expect(proIp.filter(Boolean)).toHaveLength(20);
    expect(proIp[20]).toBe(false);
  });

  it("nennt in der Mail den Namen, den der Klick übernimmt", async () => {
    const s = await seite();
    const erste = await anmelden(abh(), eingabe(s.kennung));
    if (erste.art !== "angenommen" || !erste.mail) throw new Error("Mail fehlt");
    expect(erste.mail.text).toMatch(/Erika Beispiel/);
    const fremd = await anmelden(abh(), eingabe(s.kennung, { email: erste.mail.an, vorname: "Fremdname" }));
    if (fremd.art !== "angenommen" || !fremd.mail) throw new Error("Mail fehlt");
    expect(fremd.mail.text).toMatch(/Fremdname Beispiel/);
  });

  it("schickt bei einem unbestätigten Fan an die eingegebene Adresse, auch wenn zuerst eine Variante kam", async () => {
    const s = await seite();
    const adresse = `erika.${++nummer}@beispiel.invalid`;
    await anmelden(abh(), eingabe(s.kennung, { email: adresse.replace("@", "+fremd@") }));
    const zweite = await anmelden(abh(), eingabe(s.kennung, { email: adresse }));
    if (zweite.art !== "angenommen" || !zweite.mail) throw new Error("Mail fehlt");
    expect(zweite.mail.an).toBe(adresse);
  });

  it("schickt bei einem bestätigten Fan an die bestätigte Adresse", async () => {
    const s = await seite();
    const adresse = `erika.${++nummer}@beispiel.invalid`;
    const erste = await anmelden(abh(), eingabe(s.kennung, { email: adresse }));
    if (erste.art !== "angenommen" || !erste.mail) throw new Error("Mail fehlt");
    expect(await bestaetigeTeilnahme(abh(), tokenAus(erste.mail.text, "bestaetigen"))).toBe("bestaetigt");
    // Zweite Aktion desselben Vereins.
    const aktion2 = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const av2 = await legeAktionJeVereinAn(db.sql, aktion2, s.verein);
    const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av2}`;
    const neu = await anmelden(abh(), eingabe(kennung, { email: adresse.replace("@", "+x@") }));
    if (neu.art !== "angenommen" || !neu.mail) throw new Error("Mail fehlt");
    expect(neu.mail.an).toBe(adresse);
  });

  it("antwortet auf eine kaputte Kennung mit nicht offen statt mit einem Fehler", async () => {
    expect(await anmelden(abh(), eingabe("ab\u0000cd"))).toEqual({ art: "nicht_offen" });
    expect(await anmelden(abh(), eingabe("x".repeat(500)))).toEqual({ art: "nicht_offen" });
  });

  it("zählt fehlende Pflichtangaben nicht gegen die Ratenbegrenzung", async () => {
    const s = await seite({ werbeEinwilligung: "pflicht", mindestalter: 16 });
    const adresse = `fan-${++nummer}@beispiel.invalid`;
    for (let i = 0; i < 5; i++) {
      const r = await anmelden(abh(), eingabe(s.kennung, { email: adresse, werbung: false, alter: true }));
      expect(r).toEqual({ art: "eingabe_fehler", felder: ["werbung"] });
    }
    const alterFehlt = await anmelden(abh(), eingabe(s.kennung, { email: adresse, werbung: true, alter: false }));
    expect(alterFehlt).toEqual({ art: "eingabe_fehler", felder: ["alter"] });
    const gut = await anmelden(abh(), eingabe(s.kennung, { email: adresse, werbung: true, alter: true }));
    expect(gut.art === "angenommen" && gut.mail !== null).toBe(true);
  });

  it("meldet fehlende Werbe-Einwilligung und Altersbestätigung in einer Antwort", async () => {
    const s = await seite({ werbeEinwilligung: "pflicht", mindestalter: 16 });
    const r = await anmelden(abh(), eingabe(s.kennung, { werbung: false, alter: false }));
    expect(r).toEqual({ art: "eingabe_fehler", felder: ["werbung", "alter"] });
  });

  it("weist Steuerzeichen in Namen ab, statt an der Datenbank zu scheitern", async () => {
    const s = await seite();
    expect(await anmelden(abh(), eingabe(s.kennung, { vorname: "Er\u0000ika", nachname: "Bei\nspiel" }))).toEqual({
      art: "eingabe_fehler",
      felder: ["vorname", "nachname"],
    });
  });

  it("zählt Unicode- und ASCII-Schreibweise derselben Domain in einer Aktion nur einmal (Regel 15)", async () => {
    const a = await seite();
    const b = await seite({}, a.aktion);
    const lokal = `erika${++nummer}`;
    const beiA = await anmelden(abh(), eingabe(a.kennung, { email: `${lokal}@müller.invalid` }));
    const beiB = await anmelden(abh(), eingabe(b.kennung, { email: `${lokal}@xn--mller-kva.invalid.` }));
    if (beiA.art !== "angenommen" || !beiA.mail || beiB.art !== "angenommen" || !beiB.mail) {
      throw new Error("Mail fehlt");
    }
    expect(await bestaetigeTeilnahme(abh(), tokenAus(beiA.mail.text, "bestaetigen"))).toBe("bestaetigt");
    expect(await bestaetigeTeilnahme(abh(), tokenAus(beiB.mail.text, "bestaetigen"))).toBe("schon_dabei");
  });

  it("speichert und schreibt die Adresse in NFC an und lässt keine Eingabe an der Datenbank scheitern", async () => {
    const s = await seite();
    const nfd = `e\u0301rika${++nummer}@beispiel.invalid`;
    const r = await anmelden(abh(), eingabe(s.kennung, { email: nfd }));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    expect(r.mail.an).toBe(nfd.normalize("NFC"));
    const lang = `${"e\u0301".repeat(30)}@${["\u1EC7".repeat(50), "\u1EC7".repeat(50), "\u1EC7".repeat(50)].join(".")}.de`;
    // In NFD über 254 Codepunkte, in NFC gültig: wird angenommen, die Datenbank scheitert nicht.
    const zerlegt = await anmelden(abh(), eingabe(s.kennung, { email: lang.normalize("NFD") }));
    if (zerlegt.art !== "angenommen" || !zerlegt.mail) throw new Error("Mail fehlt");
    expect(zerlegt.mail.an).toBe(lang.normalize("NFC"));
    // Auch in NFC zu lang: Eingabefehler statt Datenbankfehler.
    expect(await anmelden(abh(), eingabe(s.kennung, { email: `${"\u00e9".repeat(250)}@b.de` }))).toEqual({
      art: "eingabe_fehler",
      felder: ["email"],
    });
  });

  it("weist unsichtbare Steuer- und Formatzeichen in Namen ab", async () => {
    const s = await seite();
    expect(await anmelden(abh(), eingabe(s.kennung, { vorname: "Erika\u202E", nachname: "Bei\u0085spiel" }))).toEqual({
      art: "eingabe_fehler",
      felder: ["vorname", "nachname"],
    });
  });

  it("weist Werte ab, die kein Text sind, auch bei direktem Aufruf der Server Action", async () => {
    const s = await seite();
    const keinText = [s.kennung] as unknown as string;
    expect(await anmelden(abh(), eingabe(s.kennung, { kennung: keinText }))).toEqual({ art: "nicht_offen" });
    expect(await bestaetigeTeilnahme(abh(), ["A".repeat(43)] as unknown as string)).toBe("ungueltig");
    expect(await istBestaetigungslink(abh(), ["A".repeat(43)] as unknown as string)).toBe(false);
  });

  it("begrenzt auch Anfragen ohne erkennbare IP gemeinsam", async () => {
    const s = await seite();
    const mitMail = [];
    for (let i = 0; i < 21; i++) {
      const r = await anmelden(abh(), eingabe(s.kennung, { ip: null }));
      mitMail.push(r.art === "angenommen" && r.mail !== null);
    }
    expect(mitMail.filter(Boolean)).toHaveLength(20);
  });

  it("nennt in der Mail die Werbe-Einwilligung nur, wenn sie erteilt wurde", async () => {
    const s = await seite();
    const ohne = await anmelden(abh(), eingabe(s.kennung, { werbung: false }));
    const mit = await anmelden(abh(), eingabe(s.kennung, { werbung: true }));
    if (ohne.art !== "angenommen" || !ohne.mail || mit.art !== "angenommen" || !mit.mail) {
      throw new Error("Mail fehlt");
    }
    expect(ohne.mail.text).not.toMatch(/Werbung/);
    expect(mit.mail.text).toMatch(/Werbung/);
  });

  it("antwortet bei schon bestätigter Adresse genauso und schickt keine Mail", async () => {
    const s = await seite();
    const e = eingabe(s.kennung);
    const erste = await anmelden(abh(), e);
    if (erste.art !== "angenommen" || !erste.mail) throw new Error("Mail fehlt");
    expect(await bestaetigeTeilnahme(abh(), tokenAus(erste.mail.text, "bestaetigen"))).toBe("bestaetigt");
    const zweite = await anmelden(abh(), { ...e, ip: "198.51.100.200" });
    expect(zweite).toEqual({ art: "angenommen", mail: null });
    expect(antwortFuerFormular(zweite)).toEqual(antwortFuerFormular(erste));
  });

  it("gibt dem Formular nur die Art der Antwort, nie Mail oder Links", () => {
    const antwort = antwortFuerFormular({
      art: "angenommen",
      mail: { an: "erika@beispiel.invalid", absenderName: "V x S", betreff: "B", text: "geheimer Link" },
    });
    expect(antwort).toEqual({ art: "angenommen" });
    expect(antwortFuerFormular({ art: "eingabe_fehler", felder: ["email"] })).toEqual({
      art: "eingabe_fehler",
      felder: ["email"],
    });
  });

  it("nimmt in Produktion nichts an (Sperre bis zur Abnahme)", async () => {
    const s = await seite();
    expect(await anmelden(abh("produktion"), eingabe(s.kennung))).toEqual({ art: "gesperrt" });
    const [{ n }] = await db.sql`select count(*)::int as n from fan where verein_id = ${s.verein}`;
    expect(n).toBe(0);
  });
});

describe("bestaetigeTeilnahme", () => {
  async function angemeldet(einstellungen: Partial<AktionsEinstellungen> = {}, aktionId?: string, email?: string) {
    const s = await seite(einstellungen, aktionId);
    const r = await anmelden(abh(), eingabe(s.kennung, email ? { email } : {}));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    return { ...s, token: tokenAus(r.mail.text, "bestaetigen"), abmelden: tokenAus(r.mail.text, "abmelden") };
  }

  it("bestätigt über den Link genau einmal (Regel 11)", async () => {
    const a = await angemeldet();
    expect(await istBestaetigungslink(abh(), a.token)).toBe(true);
    const ergebnisse = await Promise.all([1, 2, 3].map(() => bestaetigeTeilnahme(abh(), a.token)));
    expect(new Set(ergebnisse)).toEqual(new Set(["bestaetigt"]));
    const [{ n }] = await db.sql`
      select count(*)::int as n from adress_pruefwert where aktion_id = ${a.aktion}`;
    expect(n).toBe(1);
  });

  it("zählt dieselbe Adresse, auch anders geschrieben, nur bei einem Verein (Regel 15)", async () => {
    const a = await angemeldet({}, undefined, "erika.b@gmail.com");
    const b = await angemeldet({}, a.aktion, "ErikaB+verein@googlemail.com");
    expect(await bestaetigeTeilnahme(abh(), a.token)).toBe("bestaetigt");
    expect(await bestaetigeTeilnahme(abh(), b.token)).toBe("schon_dabei");
  });

  it("weist unbekannte, kaputte und fremde Links ab", async () => {
    const a = await angemeldet();
    expect(await istBestaetigungslink(abh(), a.abmelden)).toBe(false);
    expect(await bestaetigeTeilnahme(abh(), a.abmelden)).toBe("ungueltig");
    expect(await istBestaetigungslink(abh(), "../kaputt")).toBe(false);
    expect(await bestaetigeTeilnahme(abh(), "../kaputt")).toBe("ungueltig");
    expect(await bestaetigeTeilnahme(abh(), a.token.slice(0, -1) + (a.token.endsWith("A") ? "B" : "A"))).toBe(
      "ungueltig",
    );
  });

  it("bestätigt in Produktion nichts (Sperre bis zur Abnahme)", async () => {
    const a = await angemeldet();
    expect(await bestaetigeTeilnahme(abh("produktion"), a.token)).toBe("gesperrt");
    expect(await istBestaetigungslink(abh("produktion"), a.token)).toBe(false);
    const [{ n }] = await db.sql`
      select count(*)::int as n from teilnahme where aktion_je_verein_id = ${a.av} and bestaetigt_am is not null`;
    expect(n).toBe(0);
  });
});

describe("nach dem Bestätigen (Plan 4.4)", () => {
  it("nennt die Kennung der Aktionsseite, und der Geldzähler steigt genau einmal", async () => {
    const s = await seite();
    const vorher = await ladeAktionsseite(abh(), s.kennung);
    if (vorher.art !== "laeuft") throw new Error("Aktion läuft nicht");
    const r = await anmelden(abh(), eingabe(s.kennung));
    if (r.art !== "angenommen" || !r.mail) throw new Error("Mail fehlt");
    const token = tokenAus(r.mail.text, "bestaetigen");
    expect(await bestaetige(abh(), token)).toEqual({ ergebnis: "bestaetigt", kennung: s.kennung });
    // Ein zweiter Klick nennt dieselbe Kennung und zählt nicht noch einmal (Regel 11).
    expect(await bestaetige(abh(), token)).toEqual({ ergebnis: "bestaetigt", kennung: s.kennung });
    const nachher = await ladeAktionsseite(abh(), s.kennung);
    if (nachher.art !== "laeuft") throw new Error("Aktion läuft nicht");
    expect(nachher.stand.teilnahmen).toBe(vorher.stand.teilnahmen + 1);
    expect(nachher.stand.erreichtCent).toBe(vorher.stand.erreichtCent + 300);
  });

  it("nennt auch bei schon dabei die Kennung der Seite, deren Link geklickt wurde", async () => {
    const a = await seite();
    const b = await seite({}, a.aktion);
    const adresse = `fan-${++nummer}@beispiel.invalid`;
    const beiA = await anmelden(abh(), eingabe(a.kennung, { email: adresse }));
    const beiB = await anmelden(abh(), eingabe(b.kennung, { email: adresse }));
    if (beiA.art !== "angenommen" || !beiA.mail || beiB.art !== "angenommen" || !beiB.mail) {
      throw new Error("Mail fehlt");
    }
    expect((await bestaetige(abh(), tokenAus(beiA.mail.text, "bestaetigen"))).kennung).toBe(a.kennung);
    expect(await bestaetige(abh(), tokenAus(beiB.mail.text, "bestaetigen"))).toEqual({
      ergebnis: "schon_dabei",
      kennung: b.kennung,
    });
  });

  it("zeigt bei bestätigt und schon dabei Antworten gleicher Form, nur mit Kopf und Zahlen", async () => {
    const a = await seite();
    const b = await seite({}, a.aktion);
    const adresse = `fan-${++nummer}@beispiel.invalid`;
    const beiA = await anmelden(abh(), eingabe(a.kennung, { email: adresse }));
    const beiB = await anmelden(abh(), eingabe(b.kennung, { email: adresse }));
    if (beiA.art !== "angenommen" || !beiA.mail || beiB.art !== "angenommen" || !beiB.mail) {
      throw new Error("Mail fehlt");
    }
    const ersteKennung = (await bestaetige(abh(), tokenAus(beiA.mail.text, "bestaetigen"))).kennung;
    const zweiteKennung = (await bestaetige(abh(), tokenAus(beiB.mail.text, "bestaetigen"))).kennung;
    const erste = await standNachBestaetigung(abh(), ersteKennung!);
    const zweite = await standNachBestaetigung(abh(), zweiteKennung!);
    if (!erste || !zweite) throw new Error("Stand fehlt");
    const form = (x: object): unknown =>
      Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v && typeof v === "object" && !(v instanceof Date) ? form(v) : typeof v]));
    expect(form(erste)).toEqual(form(zweite));
    expect(Object.keys(erste).sort()).toEqual(["kennung", "kopf", "offen", "stand", "zaehltNochBis"]);
    expect(Object.keys(erste.kopf).sort()).toEqual(["sponsor", "titel", "verein"]);
    expect(erste).toMatchObject({ kennung: a.kennung, offen: true, zaehltNochBis: null, stand: { teilnahmen: 1 } });
    expect(zweite).toMatchObject({ kennung: b.kennung, offen: true, zaehltNochBis: null, stand: { teilnahmen: 0 } });
    expect(JSON.stringify([erste, zweite])).not.toContain(adresse);
  });

  it("nennt in der Nachfrist das Ende der Nachfrist", async () => {
    const ende = new Date(Date.now() - 3600_000);
    const s = await seite({ beginn: new Date(ende.getTime() - 10 * 86400_000), ende });
    const danach = await standNachBestaetigung(abh(), s.kennung);
    expect(danach).toMatchObject({ offen: false, zaehltNochBis: new Date(ende.getTime() + 48 * 3600_000) });
  });

  it("nennt keine Kennung bei einem ungültigen Link", async () => {
    expect(await bestaetige(abh(), "A".repeat(43))).toEqual({ ergebnis: "ungueltig", kennung: null });
  });
});
