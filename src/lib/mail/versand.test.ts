import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baueBestaetigungsmail } from "./bestaetigungsmail";
import { DateiVersand, mailVersandFuer, SpeicherVersand, type Mail } from "./versand";

const mail: Mail = {
  an: "erika@beispiel.invalid",
  absenderName: "TSV Beispielstadt x Beispiel Stadtwerke",
  betreff: "Bitte bestätige deine Teilnahme",
  text: "Hallo",
};

describe("MailVersand", () => {
  const ordner: string[] = [];
  afterEach(() => {
    for (const o of ordner.splice(0)) rmSync(o, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("hält Mails im Speicher für Tests", async () => {
    const versand = new SpeicherVersand();
    await versand.senden(mail);
    expect(versand.gesendet).toEqual([mail]);
  });

  it("schreibt Mails lokal als Datei, ohne Inhalte ins Protokoll", async () => {
    const o = mkdtempSync(join(tmpdir(), "hometurf-mails-"));
    ordner.push(o);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await new DateiVersand(o).senden(mail);
    const dateien = readdirSync(o);
    expect(dateien).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(o, dateien[0]), "utf8"))).toEqual(mail);
    const protokoll = [...log.mock.calls, ...info.mock.calls].flat().join(" ");
    expect(protokoll).not.toContain(mail.an);
    expect(protokoll).not.toContain(mail.text);
  });

  it("wählt den Versand nach MAIL_VERSAND und erlaubt Datei und Speicher nicht in Produktion", () => {
    expect(mailVersandFuer("speicher", "lokal")).toBeInstanceOf(SpeicherVersand);
    expect(mailVersandFuer("datei", "lokal")).toBeInstanceOf(DateiVersand);
    expect(() => mailVersandFuer(undefined, "lokal")).toThrow(/MAIL_VERSAND/);
    expect(() => mailVersandFuer("brevo", "lokal")).toThrow(/MAIL_VERSAND/);
    expect(() => mailVersandFuer("datei", "produktion")).toThrow(/Produktion/);
  });
});

describe("Bestätigungsmail", () => {
  const m = baueBestaetigungsmail({
    an: "erika@beispiel.invalid",
    verein: "TSV Beispielstadt",
    sponsor: "Beispiel Stadtwerke",
    aktion: "Beispielaktion",
    basisUrl: "http://localhost:3000",
    links: { bestaetigen: "TOKEN_B", abmelden: "TOKEN_A", loeschen: "TOKEN_L" },
    einwilligungen: { werbung: false, verlosung: false },
    angemeldetAls: { vorname: "Erika", nachname: "Beispiel" },
  });

  it("nennt, was mit dem Klick bestätigt wird, nur die Einwilligungen dieser Anmeldung", () => {
    expect(m.text).toMatch(/Teilnahme/);
    expect(m.text).not.toMatch(/Werbung|Verlosung/);
    const mitAllem = baueBestaetigungsmail({
      an: "erika@beispiel.invalid", verein: "V", sponsor: "S", aktion: "A", basisUrl: "http://localhost:3000",
      links: { bestaetigen: "B", abmelden: "A", loeschen: "L" },
      einwilligungen: { werbung: true, verlosung: true },
      angemeldetAls: { vorname: "Erika", nachname: "Beispiel" },
    });
    expect(mitAllem.text).toMatch(/Werbung/);
    expect(mitAllem.text).toMatch(/Verlosung/);
  });

  it("nimmt keine Zeilenumbrüche aus Namen in Absender oder Betreff", () => {
    const z = baueBestaetigungsmail({
      an: "erika@beispiel.invalid", verein: "V\r\nBcc: x@beispiel.invalid", sponsor: "S\n", aktion: "A",
      basisUrl: "http://localhost:3000", links: { bestaetigen: "B", abmelden: "A", loeschen: "L" },
      einwilligungen: { werbung: false, verlosung: false },
      angemeldetAls: { vorname: "Erika\n", nachname: "Beispiel" },
    });
    expect(z.absenderName).not.toMatch(/[\r\n]/);
    expect(z.betreff).not.toMatch(/[\r\n]/);
  });

  it("nennt den Namen, mit dem angemeldet wurde", () => {
    expect(m.text).toMatch(/Erika Beispiel/);
  });

  it("kommt vom Verein mit Sponsor als Absendername (W2)", () => {
    expect(m.absenderName).toBe("TSV Beispielstadt x Beispiel Stadtwerke");
    expect(m.an).toBe("erika@beispiel.invalid");
  });

  it("enthält Bestätigungs-, Abmelde- und Löschlink und ist als ungeprüfter Entwurf gekennzeichnet", () => {
    expect(m.text).toContain("http://localhost:3000/bestaetigen/TOKEN_B");
    expect(m.text).toContain("http://localhost:3000/abmelden/TOKEN_A");
    expect(m.text).toContain("http://localhost:3000/loeschen/TOKEN_L");
    expect(m.text).toMatch(/ENTWURF, nicht rechtsgeprüft/);
  });

  it("weist eine Basisadresse mit Pfad oder ohne http(s) ab", () => {
    for (const basisUrl of ["localhost:3000", "javascript:alert(1)", "http://localhost:3000/pfad"]) {
      expect(() =>
        baueBestaetigungsmail({
          an: "erika@beispiel.invalid", verein: "V", sponsor: "S", aktion: "A", basisUrl,
          links: { bestaetigen: "B", abmelden: "A", loeschen: "L" },
          einwilligungen: { werbung: false, verlosung: false },
          angemeldetAls: { vorname: "Erika", nachname: "Beispiel" },
        }),
      ).toThrow(/APP_BASIS_URL/);
    }
  });
});
