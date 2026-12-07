import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VERLOSUNG_PLATZHALTER, verlosungstextFuellen } from "@/lib/aktion/verlosungstext";
import { legeAktionAn, legeSponsorAn, legeTexteAn, type Texte } from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";

// Werte der Verlosung je Aktion und Teilnahmebedingungen mit Platzhaltern (Plan 4b, Abschnitte 1,
// 2 und 12, H1, H2, Zeile Ea). Erfundene Daten (Regel 2).

let db: Testdatenbank;
let texte: Texte;
let sponsor: string;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  texte = await legeTexteAn(db.sql);
  sponsor = await legeSponsorAn(db.sql, "Beispiel Autohaus");
});
afterAll(async () => {
  await db.entfernen();
});

const entwurf = (verlosung: boolean) => legeAktionAn(db.sql, { sponsorId: sponsor, texte, verlosung, freischalten: false });

describe("Prüfregeln auf aktion", () => {
  it("ohne Verlosung sind alle vier Werte leer", async () => {
    const a = await entwurf(false);
    const [z] = await db.sql`
      select verlosung_preis, verlosung_gewinner, verlosung_antwort_tage, frist_gewinner_tage from aktion where id = ${a}`;
    expect(z).toEqual({ verlosung_preis: null, verlosung_gewinner: null, verlosung_antwort_tage: null, frist_gewinner_tage: null });
    for (const spalte of ["verlosung_preis", "verlosung_gewinner", "verlosung_antwort_tage", "frist_gewinner_tage"]) {
      const wert = spalte === "verlosung_preis" ? "Ein Ball" : 5;
      await expect(db.sql`update aktion set ${db.sql(spalte)} = ${wert} where id = ${a}`, spalte).rejects.toMatchObject({
        constraint_name: "aktion_verlosung_werte_check",
      });
    }
  });

  it("mit Verlosung sind alle vier Werte Pflicht", async () => {
    const a = await entwurf(true);
    for (const spalte of ["verlosung_preis", "verlosung_gewinner", "verlosung_antwort_tage", "frist_gewinner_tage"]) {
      await expect(db.sql`update aktion set ${db.sql(spalte)} = null where id = ${a}`, spalte).rejects.toMatchObject({
        constraint_name: "aktion_verlosung_werte_check",
      });
    }
  });

  it("Gewinnerzahl 1 bis 10, Preis 1 bis 200 Zeichen, Fristen mindestens 1 Tag", async () => {
    const a = await entwurf(true);
    const falsch: [string, unknown, string][] = [
      ["verlosung_gewinner", 0, "aktion_verlosung_gewinner_check"],
      ["verlosung_gewinner", 11, "aktion_verlosung_gewinner_check"],
      ["verlosung_preis", "", "aktion_verlosung_preis_check"],
      ["verlosung_preis", "x".repeat(201), "aktion_verlosung_preis_check"],
      ["verlosung_antwort_tage", 0, "aktion_verlosung_antwort_check"],
      ["frist_gewinner_tage", 0, "aktion_frist_gewinner_check"],
    ];
    for (const [spalte, wert, regel] of falsch) {
      await expect(db.sql`update aktion set ${db.sql(spalte)} = ${wert as string} where id = ${a}`, `${spalte}=${wert}`).rejects.toMatchObject({
        constraint_name: regel,
      });
    }
    await db.sql`update aktion set verlosung_gewinner = 10, verlosung_preis = ${"x".repeat(200)} where id = ${a}`;
  });

  it("mit Verlosung Löschfrist mindestens Prüffrist plus 14 Tage, ohne Verlosung nicht (H1)", async () => {
    const mit = await entwurf(true);
    await expect(
      db.sql`update aktion set pruef_frist_tage = 14, loeschfrist_ohne_werbung_tage = 27 where id = ${mit}`,
    ).rejects.toMatchObject({ constraint_name: "aktion_loeschfrist_verlosung_check" });
    await db.sql`update aktion set pruef_frist_tage = 14, loeschfrist_ohne_werbung_tage = 28 where id = ${mit}`;
    const ohne = await entwurf(false);
    await db.sql`update aktion set pruef_frist_tage = 14, loeschfrist_ohne_werbung_tage = 14 where id = ${ohne}`;
  });

  it("nach der Freischaltung sind die Werte gesperrt", async () => {
    const a = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, verlosung: true });
    await expect(db.sql`update aktion set verlosung_preis = 'Ein Trikot' where id = ${a}`).rejects.toThrow(/gesperrt/);
    await expect(db.sql`update aktion set frist_gewinner_tage = 30 where id = ${a}`).rejects.toThrow(/gesperrt/);
  });
});

describe("Teilnahmebedingungen mit Platzhaltern (Abschnitt 12)", () => {
  async function neuesteMitPlatzhaltern() {
    const [t] = await db.sql`
      select text, version from einwilligungstext where art = 'verlosung' and text like '%{preis}%'
      order by version desc limit 1`;
    return t as { text: string; version: number };
  }

  it("gibt es als Entwurf mit genau den bekannten Platzhaltern und allen Pflichtteilen", async () => {
    const t = await neuesteMitPlatzhaltern();
    expect(t.text.startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    const gefunden = [...new Set([...t.text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]))].sort();
    expect(gefunden).toEqual([...VERLOSUNG_PLATZHALTER].sort());
    for (const teil of ["Veranstalter", "Zu gewinnen", "lost", "benachrichtigt", "Tagen", "verfällt", "Ersatzgewinner"]) {
      expect(t.text, teil).toContain(teil);
    }
  });

  it("jeder Platzhalter wird gefüllt, ein Wert wird nicht selbst als Platzhalter gelesen", async () => {
    const t = await neuesteMitPlatzhaltern();
    const voll = verlosungstextFuellen(t.text, {
      sponsor: "Beispiel {preis} GmbH",
      preis: "Zwei Karten für ein Heimspiel",
      gewinner: 2,
      antwortTage: 14,
      beginn: new Date("2027-03-01T09:00:00Z"),
      ende: new Date("2027-04-30T16:00:00Z"),
      bestaetigtBis: new Date("2027-05-01T16:00:00Z"),
    });
    expect(voll).not.toMatch(/\{(sponsor|gewinner|antwortfrist|beginn|ende|bestaetigt_bis)\}/);
    expect(voll).toContain("Den Gewinn stellt Beispiel {preis} GmbH.");
    expect(voll).toContain("vom 01.03.2027, 10:00 Uhr bis zum 30.04.2027, 18:00 Uhr");
    expect(voll).toContain("Ausgelost werden 2 Gewinner.");
    expect(voll).toContain("die Anmeldung bis zum 01.05.2027, 18:00 Uhr per Mail bestätigt");
  });

  it("ältere Versionen ohne Platzhalter bleiben unverändert", () => {
    const alt = "ENTWURF: Beispieltext ohne Platzhalter.";
    expect(
      verlosungstextFuellen(alt, { sponsor: "S", preis: "P", gewinner: 1, antwortTage: 14, beginn: new Date(), ende: new Date(), bestaetigtBis: new Date() }),
    ).toBe(alt);
  });

  it("ist unveränderlich (Regel 6)", async () => {
    await expect(db.sql`update einwilligungstext set text = text || ' x' where art = 'verlosung' and text like '%{preis}%'`).rejects.toThrow();
  });
});
