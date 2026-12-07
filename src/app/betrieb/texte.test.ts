import { describe, expect, it } from "vitest";
import { pruefWarnungText } from "./texte";

// Plan 4b, Zeile C1: Zeitpunkte der Warnung zur Prüffrist nach Europe/Berlin.
describe("Text der Warnung zur Prüffrist", () => {
  it("zeigt das Ende der Prüffrist in Sommerzeit nach Europe/Berlin", () => {
    const t = pruefWarnungText("bald", new Date("2027-07-14T16:00:00Z"));
    expect(t).toContain("14.07.2027, 18:00:00");
  });

  it("zeigt das Ende der Prüffrist in Winterzeit nach Europe/Berlin", () => {
    const t = pruefWarnungText("vorbei", new Date("2027-11-14T16:00:00Z"));
    expect(t).toContain("14.11.2027, 17:00:00");
    expect(t).toContain("von Hand einfrieren");
  });

  it("nennt bei fällig keinen Fehler", () => {
    const t = pruefWarnungText("faellig", new Date("2027-11-14T16:00:00Z"));
    expect(t).toContain("nächste tägliche Lauf");
    expect(t).not.toContain("gescheitert");
  });
});
