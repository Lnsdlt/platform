import { describe, expect, it } from "vitest";
import type { OffeneBenachrichtigung } from "./benachrichtigungen";
import { istDringend, offenePunkte } from "./offen";
import type { StartAktion } from "./ueberblick";

// Posteingang „Offen“ (Entwurf BV5): ein Punkt je Grund, nach Frist sortiert, Fristen oben.
// Erfundene Daten (Regel 2).

const JETZT = new Date("2027-03-18T12:00:00Z");
const LAUF = new Date("2027-03-18T02:00:00Z");
const TAG = 24 * 3600 * 1000;

function benachrichtigung(id: string, seit: string, wartet = false): OffeneBenachrichtigung {
  return {
    id,
    art: "start",
    verein_id: `v-${id}`,
    verein: `Verein ${id}`,
    aktion_id: "a1",
    aktion: "Beispielaktion",
    faellig_seit: seit,
    wartet_auf_person: wartet,
  };
}

function aktion(id: string, ende: Date): StartAktion {
  return {
    id,
    titel: `Aktion ${id}`,
    kampagnentyp: "geld_je_teilnahme",
    beginn: new Date(ende.getTime() - 30 * TAG).toISOString(),
    ende: ende.toISOString(),
    nachfrist_stunden: 48,
    pruef_frist_tage: 14,
    betrag_cent: 300,
    obergrenze_cent: 50_000,
    teilnahmen: [1, 2],
  };
}

const LEER = { letzterFristenlauf: LAUF, aktionen: [], verlosungen: [], offeneAuszahlungen: [] };

describe("offenePunkte", () => {
  it("ist leer, wenn nichts offen ist", () => {
    expect(offenePunkte({ seite: LEER, benachrichtigungen: [], mailsOffen: 0, jetzt: JETZT })).toEqual([]);
  });

  it("sammelt versendbare Benachrichtigungen in einem Punkt mit dem ältesten Datum", () => {
    // Die Datenbank liefert nach faellig_seit sortiert.
    const p = offenePunkte({
      seite: LEER,
      benachrichtigungen: [benachrichtigung("2", "2026-11-15T10:00:00Z"), benachrichtigung("1", "2026-11-20T10:00:00Z")],
      mailsOffen: 0,
      jetzt: JETZT,
    });
    expect(p).toHaveLength(1);
    expect(istDringend(p[0])).toBe(true);
    expect(p[0]).toMatchObject({ art: "benachrichtigungen", anzahl: 2, faellig: { art: "seit", zeitpunkt: new Date("2026-11-15T10:00:00Z") } });
  });

  it("macht jede wartende Benachrichtigung zu einem eigenen Punkt mit dem Verein", () => {
    const p = offenePunkte({
      seite: LEER,
      benachrichtigungen: [benachrichtigung("1", "2027-02-28T10:00:00Z", true), benachrichtigung("2", "2026-11-15T10:00:00Z")],
      mailsOffen: 0,
      jetzt: JETZT,
    });
    expect(p.map((x) => x.art)).toEqual(["benachrichtigungen", "wartet_auf_person"]);
    expect(p[1]).toMatchObject({ zeile: { verein_id: "v-1" } });
  });

  it("heftet die Systemwarnung zu den Fristen oben an", () => {
    const p = offenePunkte({
      seite: { ...LEER, letzterFristenlauf: new Date(JETZT.getTime() - 30 * 3600 * 1000) },
      benachrichtigungen: [benachrichtigung("1", "2026-11-15T10:00:00Z")],
      mailsOffen: 3,
      jetzt: JETZT,
    });
    expect(p.map((x) => x.art)).toEqual(["fristen", "benachrichtigungen", "mails"]);
    expect(istDringend(p[0])).toBe(true);
  });

  it("sortiert „seit“ vor „bis“ und „ohne Frist“ zuletzt", () => {
    const p = offenePunkte({
      seite: {
        ...LEER,
        // Prüffrist endet in 3 Tagen: Warnstufe „bald“, neutral.
        aktionen: [aktion("h", new Date(JETZT.getTime() - 11 * TAG))],
        offeneAuszahlungen: [{ id: "z", titel: "Herbstlauf", vereine: 3 }],
        verlosungen: [
          { id: "l", titel: "Herbstlauf", ausgelost: true, auslosen_bis: "2027-01-01T00:00:00Z", frist_bis: "2027-03-30T21:59:00Z", offene_plaetze: 1 },
        ],
      },
      benachrichtigungen: [benachrichtigung("1", "2026-11-15T10:00:00Z")],
      mailsOffen: 3,
      jetzt: JETZT,
    });
    expect(p.map((x) => x.art)).toEqual(["benachrichtigungen", "mails", "prueffrist", "verlosung", "auszahlung"]);
    const pruef = p.find((x) => x.art === "prueffrist")!;
    expect(istDringend(pruef)).toBe(false);
    expect(istDringend(p.find((x) => x.art === "verlosung")!)).toBe(false);
  });

  it("färbt die Prüffrist erst ab „fällig“ als Achtung", () => {
    const p = offenePunkte({
      seite: { ...LEER, aktionen: [aktion("f", new Date(JETZT.getTime() - 14 * TAG - 3600 * 1000))] },
      benachrichtigungen: [],
      mailsOffen: 0,
      jetzt: JETZT,
    });
    expect(p[0]).toMatchObject({ art: "prueffrist", warnung: "faellig", faellig: { art: "seit" } });
    expect(istDringend(p[0])).toBe(true);
  });

  it("macht eine verstrichene Antwortfrist des Gewinners dringend", () => {
    const p = offenePunkte({
      seite: {
        ...LEER,
        verlosungen: [
          { id: "l", titel: "Herbstlauf", ausgelost: true, auslosen_bis: "2027-01-01T00:00:00Z", frist_bis: "2027-03-01T00:00:00Z", offene_plaetze: 1 },
        ],
      },
      benachrichtigungen: [],
      mailsOffen: 0,
      jetzt: JETZT,
    });
    expect(p[0]).toMatchObject({ art: "verlosung", vorbei: true, faellig: { art: "seit" } });
    expect(istDringend(p[0])).toBe(true);
  });
});
