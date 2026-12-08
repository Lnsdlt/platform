import { describe, expect, it } from "vitest";
import {
  adressPruefwert,
  formularMarke,
  formularMarkeStand,
  grobeIp,
  ipPruefwert,
  istTokenForm,
  neuesToken,
  pruefeFormularMarke,
  ratenIp,
  ratenPruefwert,
  tokenPruefwert,
} from "./pruefwerte";
import { leseSchluessel, type Schluessel } from "./schluessel";

// Unkritische Beispielwerte nur für Tests.
const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const HEX64 = /^[0-9a-f]{64}$/;

describe("leseSchluessel", () => {
  const umgebung = {
    PRUEFWERT_SCHLUESSEL: S.pruefwert,
    TOKEN_SCHLUESSEL: S.token,
    RATEN_SCHLUESSEL: S.raten,
  };

  it("liest die drei Schlüssel", () => {
    expect(leseSchluessel(umgebung, "lokal")).toEqual(S);
  });

  it("verlangt jeden Schlüssel mit mindestens 32 Zeichen und alle verschieden", () => {
    expect(() => leseSchluessel({ ...umgebung, TOKEN_SCHLUESSEL: undefined }, "lokal")).toThrow(/TOKEN_SCHLUESSEL/);
    expect(() => leseSchluessel({ ...umgebung, RATEN_SCHLUESSEL: "kurz" }, "lokal")).toThrow(/RATEN_SCHLUESSEL/);
    expect(() => leseSchluessel({ ...umgebung, RATEN_SCHLUESSEL: S.token }, "lokal")).toThrow(/verschieden/);
  });

  it("nimmt die Beispielschlüssel aus .env.example nur lokal an", () => {
    const beispiel = { ...umgebung, TOKEN_SCHLUESSEL: "nur-lokal-beispiel-token-schluessel-0000" };
    expect(leseSchluessel(beispiel, "lokal").token).toBe("nur-lokal-beispiel-token-schluessel-0000");
    expect(() => leseSchluessel(beispiel, "test")).toThrow(/TOKEN_SCHLUESSEL/);
    expect(() => leseSchluessel(beispiel, "produktion")).toThrow(/TOKEN_SCHLUESSEL/);
  });

  it("nennt in Fehlermeldungen nie den Wert", () => {
    try {
      leseSchluessel({ ...umgebung, PRUEFWERT_SCHLUESSEL: "geheim-aber-zu-kurz" }, "lokal");
    } catch (fehler) {
      expect(String(fehler)).not.toContain("geheim-aber-zu-kurz");
    }
  });
});

describe("Prüfwerte [H Z1]", () => {
  it("bildet den Prüfwert der Adresse je Aktion, ohne Schlüssel nicht nachrechenbar", () => {
    const a = adressPruefwert(S, "aktion-1", "erika@beispiel.invalid");
    expect(a).toMatch(HEX64);
    expect(adressPruefwert(S, "aktion-1", "erika@beispiel.invalid")).toBe(a);
    expect(adressPruefwert(S, "aktion-2", "erika@beispiel.invalid")).not.toBe(a);
    expect(adressPruefwert({ ...S, pruefwert: S.pruefwert + "x" }, "aktion-1", "erika@beispiel.invalid")).not.toBe(a);
  });

  it("trennt die Zwecke, auch bei gleichem Eingabewert", () => {
    const wert = "erika@beispiel.invalid";
    const werte = new Set([
      adressPruefwert(S, "a", wert),
      tokenPruefwert(S, wert),
      ratenPruefwert(S, "adresse", wert),
      ratenPruefwert(S, "ip", wert),
    ]);
    expect(werte.size).toBe(4);
    for (const w of werte) expect(w).toMatch(HEX64);
  });

  it("erzeugt zufällige Tokens in fester Form", () => {
    const t = neuesToken();
    expect(istTokenForm(t)).toBe(true);
    expect(neuesToken()).not.toBe(t);
    for (const falsch of ["", "kurz", t + "=", t.slice(1), "../" + t.slice(3)]) {
      expect(istTokenForm(falsch)).toBe(false);
    }
  });

  it("vergröbert IP-Adressen vor dem Prüfwert [P7]", () => {
    expect(grobeIp("203.0.113.57")).toBe("203.0.113.0");
    expect(grobeIp("2001:db8:85a3:8d3:1319:8a2e:370:7348")).toBe("2001:db8:85a3::");
    expect(grobeIp("2001::5:6:7:8:9:a")).toBe("2001:0:5::");
    expect(grobeIp("::ffff:203.0.113.57")).toBe("203.0.113.0");
    expect(grobeIp("unsinn")).toBeNull();
    expect(ipPruefwert(S, "203.0.113.57")).toBe(ipPruefwert(S, "203.0.113.9"));
    expect(ipPruefwert(S, "unsinn")).toBeNull();
  });
});

describe("Formularmarke gegen Bots [P3]", () => {
  const start = new Date("2026-12-05T10:00:00Z");
  const nach = (sekunden: number) => new Date(start.getTime() + sekunden * 1000);
  const zeiten = { mindestSekunden: 3, hoechstalterMinuten: 60 };

  it("lässt eine echte Marke nach der Mindestzeit und vor dem Höchstalter zu", () => {
    const marke = formularMarke(S, "verein-a", start);
    expect(pruefeFormularMarke(S, marke, "verein-a", zeiten, nach(3))).toBe(true);
    expect(pruefeFormularMarke(S, marke, "verein-a", zeiten, nach(3600))).toBe(true);
  });

  it("weist zu schnelles und zu spätes Absenden ab", () => {
    const marke = formularMarke(S, "verein-a", start);
    expect(pruefeFormularMarke(S, marke, "verein-a", zeiten, nach(2))).toBe(false);
    expect(pruefeFormularMarke(S, marke, "verein-a", zeiten, nach(3601))).toBe(false);
  });

  it("gilt nur für die Aktionsseite, für die sie ausgegeben wurde", () => {
    const marke = formularMarke(S, "verein-a", start);
    expect(pruefeFormularMarke(S, marke, "verein-b", zeiten, nach(3))).toBe(false);
  });

  it("weist gefälschte, kaputte und zukünftige Marken ab", () => {
    const marke = formularMarke(S, "verein-a", start);
    const [zeit, sig] = marke.split(".");
    expect(pruefeFormularMarke(S, `${Number(zeit) - 60_000}.${sig}`, "verein-a", zeiten, nach(3))).toBe(false);
    expect(pruefeFormularMarke({ ...S, token: S.token + "x" }, marke, "verein-a", zeiten, nach(3))).toBe(false);
    for (const kaputt of ["", "123", "abc.def", `${zeit}.`, `.${sig}`]) {
      expect(pruefeFormularMarke(S, kaputt, "verein-a", zeiten, nach(3))).toBe(false);
    }
    expect(pruefeFormularMarke(S, formularMarke(S, "verein-a", nach(60)), "verein-a", zeiten, start)).toBe(false);
  });

  it("unterscheidet zu schnell und abgelaufen nur bei echter Signatur (Plan Bauschritt 5, 5-C)", () => {
    const marke = formularMarke(S, "verein-a", start);
    expect(formularMarkeStand(S, marke, "verein-a", zeiten, nach(3))).toBe("gueltig");
    expect(formularMarkeStand(S, marke, "verein-a", zeiten, nach(2))).toBe("zu_schnell");
    expect(formularMarkeStand(S, marke, "verein-a", zeiten, nach(3601))).toBe("abgelaufen");
    expect(formularMarkeStand(S, marke, "verein-b", zeiten, nach(3))).toBe("falsch");
    expect(formularMarkeStand(S, marke, "verein-b", zeiten, nach(2))).toBe("falsch");
    expect(formularMarkeStand({ ...S, token: S.token + "x" }, marke, "verein-a", zeiten, nach(3601))).toBe("falsch");
    expect(formularMarkeStand(S, "123.abc", "verein-a", zeiten, nach(3))).toBe("falsch");
  });
});

describe("IP für die Ratenbegrenzung", () => {
  it("nimmt IPv4 ganz und IPv6 als /64, damit ein Anschluss nicht beliebig wechseln kann", () => {
    expect(ratenIp("203.0.113.57")).toBe("203.0.113.57");
    expect(ratenIp("2001:db8:85a3:8d3:1319:8a2e:370:7348")).toBe("2001:db8:85a3:8d3::");
    expect(ratenIp("2001:db8::1")).toBe("2001:db8:0:0::");
    expect(ratenIp("::ffff:203.0.113.57")).toBe("203.0.113.57");
    expect(ratenIp("::FFFF:203.0.113.9")).toBe("203.0.113.9");
  });

  it("fasst fehlende oder unbrauchbare Angaben unter einem Schlüssel zusammen", () => {
    expect(ratenIp(null)).toBe("unbekannt");
    expect(ratenIp("unsinn")).toBe("unbekannt");
  });
});
