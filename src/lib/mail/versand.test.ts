import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baueBestaetigungsmail } from "./bestaetigungsmail";
import { protokolliereFehler } from "@/lib/server/fehler";
import {
  BrevoVersand,
  DateiVersand,
  istStoerung,
  leseBrevoEinstellung,
  mailVersandFuer,
  SpeicherVersand,
  VersandFehler,
  type Mail,
} from "./versand";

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
    expect(mailVersandFuer({ MAIL_VERSAND: "speicher" }, "lokal")).toBeInstanceOf(SpeicherVersand);
    expect(mailVersandFuer({ MAIL_VERSAND: "datei" }, "lokal")).toBeInstanceOf(DateiVersand);
    expect(() => mailVersandFuer({}, "lokal")).toThrow(/MAIL_VERSAND/);
    expect(() => mailVersandFuer({ MAIL_VERSAND: "andere" }, "lokal")).toThrow(/MAIL_VERSAND/);
    expect(() => mailVersandFuer({ MAIL_VERSAND: "datei" }, "produktion")).toThrow(/Produktion/);
    expect(() => mailVersandFuer({ MAIL_VERSAND: "speicher" }, "produktion")).toThrow(/Produktion/);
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
    expect(m.text).toContain("http://localhost:3000/bestaetigen#TOKEN_B");
    expect(m.text).toContain("http://localhost:3000/abmelden#TOKEN_A");
    expect(m.text).toContain("http://localhost:3000/loeschen#TOKEN_L");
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

describe("Versand über Brevo (Plan Bauschritt 5, 5-D)", () => {
  const SCHLUESSEL = "xkeysib-erfunden-nur-fuer-tests-0000000000000000";
  const EINSTELLUNG = {
    MAIL_VERSAND: "brevo",
    BREVO_API_KEY: SCHLUESSEL,
    MAIL_ABSENDER: "aktion@beispiel.invalid",
    MAIL_ANTWORT_AN: "gewinn@beispiel.invalid",
  };
  type Aufruf = { url: string; init: RequestInit };

  /** Nachgestelltes Brevo: antwortet der Reihe nach mit den Statuscodes, "netz" wirft. */
  function brevo(antworten: (number | "netz")[]) {
    const aufrufe: Aufruf[] = [];
    const fetch = async (url: string | URL | Request, init?: RequestInit) => {
      aufrufe.push({ url: String(url), init: init! });
      const a = antworten.shift() ?? 201;
      if (a === "netz") throw new TypeError("fetch failed");
      // Fehlerantworten von Brevo können die Adresse wiederholen.
      const koerper = a < 300 ? { messageId: "<erfunden@beispiel.invalid>" } : { message: `invalid ${mail.an}` };
      return new Response(JSON.stringify(koerper), { status: a });
    };
    return { aufrufe, fetch };
  }
  const ohneWarten = async () => {};

  it("schickt reinen Text an die Schnittstelle, mit Schlüssel nur im Kopf und ohne Tracking-Angaben", async () => {
    const b = brevo([201]);
    const v = new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), b.fetch, ohneWarten);
    await v.senden(mail);
    expect(b.aufrufe).toHaveLength(1);
    const { url, init } = b.aufrufe[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("api-key")).toBe(SCHLUESSEL);
    const koerper = JSON.parse(String(init.body));
    expect(koerper).toEqual({
      sender: { name: mail.absenderName, email: "aktion@beispiel.invalid" },
      to: [{ email: mail.an }],
      subject: mail.betreff,
      textContent: mail.text,
    });
    expect(String(init.body)).not.toContain(SCHLUESSEL);
  });

  it("setzt die Antwortadresse nur bei Mails, auf die geantwortet werden soll", async () => {
    const b = brevo([201]);
    await new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), b.fetch, ohneWarten).senden({ ...mail, antwortErwuenscht: true });
    expect(JSON.parse(String(b.aufrufe[0].init.body)).replyTo).toEqual({ email: "gewinn@beispiel.invalid" });
  });

  it("wiederholt bei Netzfehler, 429 und 5xx und gibt nach drei Versuchen auf", async () => {
    const b = brevo(["netz", 429, 201]);
    await new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), b.fetch, ohneWarten).senden(mail);
    expect(b.aufrufe).toHaveLength(3);

    const c = brevo([503, 502, 500, 201]);
    await expect(new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), c.fetch, ohneWarten).senden(mail)).rejects.toThrow(
      VersandFehler,
    );
    expect(c.aufrufe).toHaveLength(3);
  });

  it("erkennt eine Störung nur an Netzfehler, 429 und 5xx", () => {
    expect(istStoerung(new VersandFehler("netz"))).toBe(true);
    expect(istStoerung(new VersandFehler(429))).toBe(true);
    expect(istStoerung(new VersandFehler(503))).toBe(true);
    expect(istStoerung(new VersandFehler(400))).toBe(false);
    expect(istStoerung(new Error("anders"))).toBe(false);
  });

  it("wiederholt bei anderen Fehlern nicht, denn die Mail würde nie angenommen", async () => {
    for (const status of [400, 401, 403]) {
      const b = brevo([status, 201]);
      const fehler = await new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), b.fetch, ohneWarten)
        .senden(mail)
        .catch((f: unknown) => f);
      expect(fehler).toBeInstanceOf(VersandFehler);
      expect((fehler as VersandFehler).status).toBe(status);
      expect(b.aufrufe).toHaveLength(1);
    }
  });

  it("nennt im Fehler und im Protokoll weder Adresse, Text noch Schlüssel", async () => {
    const b = brevo([400]);
    const fehler = await new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), b.fetch, ohneWarten)
      .senden(mail)
      .catch((f: unknown) => f);
    const fehlerLog = vi.spyOn(console, "error").mockImplementation(() => {});
    protokolliereFehler("mailversand", fehler);
    const alles = [String(fehler), JSON.stringify(fehler), ...fehlerLog.mock.calls.flat()].join(" ");
    for (const geheim of [mail.an, mail.text, SCHLUESSEL]) expect(alles).not.toContain(geheim);
    expect(fehlerLog.mock.calls.flat().join(" ")).toContain("400");
  });

  it("wartet zwischen den Versuchen länger und bricht einen hängenden Aufruf ab", async () => {
    const pausen: number[] = [];
    const b = brevo([500, 500, 500]);
    await new BrevoVersand(leseBrevoEinstellung(EINSTELLUNG), b.fetch, async (ms) => {
      pausen.push(ms);
    })
      .senden(mail)
      .catch(() => {});
    expect(pausen).toHaveLength(2);
    expect(pausen[1]).toBeGreaterThan(pausen[0]);
    for (const a of b.aufrufe) expect(a.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("verlangt Schlüssel, Absender und Antwortadresse und ist der einzige Versand in Produktion", () => {
    expect(mailVersandFuer(EINSTELLUNG, "produktion")).toBeInstanceOf(BrevoVersand);
    expect(mailVersandFuer(EINSTELLUNG, "test")).toBeInstanceOf(BrevoVersand);
    for (const fehlt of ["BREVO_API_KEY", "MAIL_ABSENDER", "MAIL_ANTWORT_AN"]) {
      expect(() => mailVersandFuer({ ...EINSTELLUNG, [fehlt]: "" }, "test"), fehlt).toThrow(fehlt);
    }
    expect(() => mailVersandFuer({ ...EINSTELLUNG, MAIL_ABSENDER: "keine adresse" }, "test")).toThrow("MAIL_ABSENDER");
    expect(() => mailVersandFuer({ ...EINSTELLUNG, BREVO_API_KEY: "kurz" }, "test")).toThrow("BREVO_API_KEY");
    // Die Meldung nennt nie den Wert.
    expect(() => mailVersandFuer({ ...EINSTELLUNG, MAIL_ABSENDER: "geheim-falsch" }, "test")).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("geheim-falsch") }),
    );
  });
});
