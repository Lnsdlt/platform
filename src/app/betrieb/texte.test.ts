import { describe, expect, it } from "vitest";
import { betriebZustand, pruefWarnungText, zeitpunkt, zeitpunktGenau } from "./texte";

// Plan 4b, Zeile C1: Zeitpunkte der Warnung zur Prüffrist nach Europe/Berlin.
describe("Text der Warnung zur Prüffrist", () => {
  it("zeigt das Ende der Prüffrist in Sommerzeit nach Europe/Berlin", () => {
    const t = pruefWarnungText("bald", new Date("2027-07-14T16:00:00Z"));
    expect(t).toContain("14.07.2027, 18:00");
  });

  it("zeigt das Ende der Prüffrist in Winterzeit nach Europe/Berlin", () => {
    const t = pruefWarnungText("vorbei", new Date("2027-11-14T16:00:00Z"));
    expect(t).toContain("14.11.2027, 17:00");
    expect(t).toContain("von Hand einfrieren");
  });

  it("nennt bei fällig keinen Fehler", () => {
    const t = pruefWarnungText("faellig", new Date("2027-11-14T16:00:00Z"));
    expect(t).toContain("nächste tägliche Lauf");
    expect(t).not.toContain("gescheitert");
  });
});

describe("Zeitpunkte und Zustand nach BV5", () => {
  it("zeigt Zeitpunkte in Listen ohne Sekunden, im Protokoll mit", () => {
    const d = new Date("2027-03-31T21:59:30Z");
    expect(zeitpunkt(d)).toBe("31.03.2027, 23:59");
    expect(zeitpunktGenau(d)).toBe("31.03.2027, 23:59:30");
  });

  it("benennt geplante und beendete Aktionen", () => {
    const beginn = new Date("2027-04-30T22:00:00Z");
    expect(betriebZustand("entwurf", beginn, false)).toBe("Entwurf");
    expect(betriebZustand("freigeschaltet", beginn, false)).toBe("Geplant · ab 01.05.2027");
    expect(betriebZustand("laeuft", beginn, false)).toBe("läuft");
    expect(betriebZustand("beendet", beginn, false)).toBe("Abrechnung offen");
    expect(betriebZustand("beendet", beginn, true)).toBe("abgerechnet");
  });
});
