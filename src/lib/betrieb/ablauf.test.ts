import { describe, expect, it } from "vitest";
import { ablauf, aktuellerSchritt, type AblaufDaten } from "./ablauf";

// Ablaufzeile (BV5). Erfundene Daten; Datum vereinfacht als ISO-Tag.
const tag = (d: Date) => d.toISOString().slice(0, 10);
const basis: AblaufDaten = {
  status: "entwurf",
  vereine: 12,
  freigabe: "keine",
  freigabeAm: null,
  beginn: new Date("2027-06-01T00:00:00Z"),
  ende: new Date("2027-06-30T21:59:00Z"),
  einfrierenAb: new Date("2027-07-02T22:59:00Z"),
  abgerechnetAm: null,
};
const kurz = (s: ReturnType<typeof ablauf>) => s.map((x) => `${x.name}:${x.zustand}:${x.unterzeile}`);

describe("ablauf", () => {
  it("steht im Entwurf ohne Anfrage auf Freigabe", () => {
    const s = ablauf(basis, new Date("2027-05-01T00:00:00Z"), tag);
    expect(kurz(s)).toEqual([
      "Entwurf:erledigt:12 Vereine",
      "Freigabe:jetzt:noch nicht angefragt",
      "Freischalten:später:",
      "läuft:später:ab 2027-06-01",
      "Abrechnung:später:",
    ]);
    expect(aktuellerSchritt(s)).toEqual({ nummer: 2, erledigt: false });
  });

  it("macht mit passender Freigabe das Freischalten möglich", () => {
    const s = ablauf({ ...basis, freigabe: "freigegeben", freigabeAm: new Date("2027-05-02T10:00:00Z") }, new Date("2027-05-03T00:00:00Z"), tag);
    expect(kurz(s).slice(1, 3)).toEqual(["Freigabe:erledigt:2027-05-02", "Freischalten:jetzt:möglich"]);
  });

  it("zeigt angefragt und veraltet", () => {
    expect(ablauf({ ...basis, freigabe: "angefragt" }, new Date(), tag)[1].unterzeile).toBe("angefragt, wartet");
    expect(ablauf({ ...basis, freigabe: "veraltet" }, new Date(), tag)[1].unterzeile).toBe("veraltet");
  });

  it("läuft nach dem Freischalten und dem Beginn", () => {
    const s = ablauf({ ...basis, status: "freigeschaltet" }, new Date("2027-06-10T00:00:00Z"), tag);
    expect(kurz(s).slice(3)).toEqual(["läuft:jetzt:bis 2027-06-30", "Abrechnung:später:ab 2027-07-02"]);
    expect(aktuellerSchritt(s).nummer).toBe(4);
  });

  it("ist vor dem Beginn geplant: Freischalten erledigt, läuft später", () => {
    const s = ablauf({ ...basis, status: "freigeschaltet" }, new Date("2027-05-10T00:00:00Z"), tag);
    expect(kurz(s).slice(2, 4)).toEqual(["Freischalten:erledigt:", "läuft:später:ab 2027-06-01"]);
    expect(aktuellerSchritt(s)).toEqual({ nummer: 3, erledigt: true });
  });

  it("steht nach dem Ende auf Abrechnung, mit „ab“ oder „möglich seit“", () => {
    const vor = ablauf({ ...basis, status: "freigeschaltet" }, new Date("2027-07-01T00:00:00Z"), tag);
    expect(kurz(vor)[4]).toBe("Abrechnung:jetzt:ab 2027-07-02");
    const nach = ablauf({ ...basis, status: "freigeschaltet" }, new Date("2027-07-05T00:00:00Z"), tag);
    expect(kurz(nach)[4]).toBe("Abrechnung:jetzt:möglich seit 2027-07-02");
  });

  it("ist nach dem Einfrieren ganz erledigt", () => {
    const s = ablauf(
      { ...basis, status: "freigeschaltet", abgerechnetAm: new Date("2027-07-16T02:00:00Z") },
      new Date("2027-08-01T00:00:00Z"),
      tag,
    );
    expect(s.every((x) => x.zustand === "erledigt")).toBe(true);
    expect(s[4].unterzeile).toBe("eingefroren 2027-07-16");
    expect(aktuellerSchritt(s)).toEqual({ nummer: 5, erledigt: true });
  });
});
