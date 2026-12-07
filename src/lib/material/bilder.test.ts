import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { aushangErzeugen, AUSHANG_GROESSE, bildErzeugen, BILD_GROESSE } from "./bilder";
import { AushangLayout, BildLayout } from "./layout";
import { materialAufbereiten, type MaterialRoh, type Materialpaket } from "./paket";
import { SchriftzeichenFehler } from "./zeichen";

// Aushang und Bild (Plan 3, Abschnitt 5): Größe, QR-Code zur richtigen Aktionsseite, Umlaute ohne
// Abruf nach außen, Vorschau und endgültige Fassung, fehlendes Wappen oder fehlende Farbe,
// Werbekennzeichnung. Ohne Datenbank, mit erfundenen Daten.

vi.mock("./layout", async (original) => {
  const m = await original<typeof import("./layout")>();
  return { ...m, AushangLayout: vi.fn(m.AushangLayout), BildLayout: vi.fn(m.BildLayout) };
});

const BASIS = "https://hometurf.invalid";
const VORLAGE = { kanal: "aushang", version: 1 } as const;

function roh(o: Partial<MaterialRoh> = {}): MaterialRoh {
  return {
    aktion_je_verein_id: "11111111-1111-4111-8111-111111111111",
    kennung: "tsv-muessig",
    verein: "TSV Müßig-Öhringen e. V.",
    sponsor: "Stadtwerke Süd „Beispiel“",
    titel: "Frühjahrsaktion",
    kampagnentyp: "geld_je_teilnahme",
    status: "freigeschaltet",
    beginn: "2027-03-01T08:00:00Z",
    ende: "2027-03-31T21:59:00Z",
    jetzt: "2027-03-02T08:00:00Z",
    zugesagt: true,
    vorgemerkt: false,
    zurueckgezogen: false,
    einstellungen: { betragCent: 305, obergrenzeCent: 123_456 },
    wappen: { pruefsumme: "a".repeat(64), breite: 40, hoehe: 80 },
    farbe: { farbe: "#123456", schriftfarbe: "weiss" },
    vorlagen: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        ...VORLAGE,
        tonlage: "locker",
        rahmentext: "Locker für {verein}: {betrag} von {sponsor}. {link}",
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        ...VORLAGE,
        tonlage: "sachlich",
        rahmentext: "Sachlich für {verein}: {betrag}, höchstens {obergrenze}. {link}",
      },
    ],
    kennzeichnungen: [
      { kanal: "aushang", version: 3, text: "Anzeige" },
      { kanal: "instagram", version: 1, text: "#Werbung" },
      { kanal: "whatsapp", version: 1, text: "#Werbung" },
    ],
    freigaben: [
      {
        kanal: "aushang",
        tonlage: "sachlich",
        quelle: "vorlage",
        rahmentext: "Sachlich für {verein}: {betrag}, höchstens {obergrenze}. {link}",
        textvorschlag_id: "44444444-4444-4444-8444-444444444444",
        ki_modell: null,
        vorlage_id: "33333333-3333-4333-8333-333333333333",
        vorlage_version: 1,
        werbekennzeichnung_version: 2,
        zeitpunkt: "2027-03-01T10:00:00Z",
        gilt: true,
      },
    ],
    ki_vorschlaege: [],
    ki_aufrufe: { verbraucht: 0, grenze: 10 },
    ...o,
  };
}

function paket(o: Partial<MaterialRoh> = {}): Materialpaket {
  const p = materialAufbereiten(roh(o), BASIS);
  if (p === "keine_zusage") throw new Error("Kein Material.");
  return p;
}

let wappen: Buffer;
beforeAll(async () => {
  wappen = await sharp({ create: { width: 40, height: 80, channels: 4, background: "#cc0000ff" } })
    .png()
    .toBuffer();
});

const echtesFetch = globalThis.fetch;
let abrufe: string[];
beforeEach(() => {
  abrufe = [];
  globalThis.fetch = vi.fn(async (ziel: string | URL | Request, init?: RequestInit) => {
    const adresse = ziel instanceof Request ? ziel.url : String(ziel);
    if (adresse.startsWith("data:")) return echtesFetch(ziel, init);
    abrufe.push(adresse);
    throw new Error("Kein Abruf nach außen im Test.");
  }) as typeof fetch;
  vi.mocked(AushangLayout).mockClear();
  vi.mocked(BildLayout).mockClear();
});
afterEach(() => {
  globalThis.fetch = echtesFetch;
});

async function masse(png: Uint8Array) {
  const m = await sharp(png).metadata();
  return { format: m.format, width: m.width, height: m.height };
}

describe("Aushang", () => {
  it("ist ein PNG in A4 mit 150 dpi, mit Umlauten und ohne Abruf nach außen", async () => {
    const e = await aushangErzeugen(paket(), wappen);
    expect(await masse(e.png)).toEqual({ format: "png", ...AUSHANG_GROESSE });
    expect(AUSHANG_GROESSE).toEqual({ width: 1240, height: 1754 });
    expect(abrufe).toEqual([]);
  });

  it("übergibt dem QR-Generator genau die Adresse der Aktionsseite des Vereins", async () => {
    const qr = vi.fn((adresse: string) => {
      void adresse;
      return {
        datenUrl:
          "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiLz4=",
        module: 1,
      };
    });
    await aushangErzeugen(paket(), wappen, { qr });
    expect(qr.mock.calls).toEqual([["https://hometurf.invalid/aktion/tsv-muessig"]]);
  });

  it("ist endgültig mit Freigabe, Wappen und Farbe; Text und geltende Kennzeichnung stehen darauf", async () => {
    const e = await aushangErzeugen(paket(), wappen);
    expect(e.endgueltig).toBe(true);
    const d = vi.mocked(AushangLayout).mock.calls[0][0];
    expect(d).toMatchObject({
      vorschau: false,
      kennzeichnung: "Anzeige",
      text: "Sachlich für TSV Müßig-Öhringen e. V.: 3,05 €, höchstens 1.234,56 €. https://hometurf.invalid/aktion/tsv-muessig",
      hinweise: [],
    });
    expect(d.wappen).toMatchObject({ breite: 40, hoehe: 80 });
    const html = renderToStaticMarkup(AushangLayout(d));
    expect(html).toContain("Anzeige");
    expect(html).not.toContain("VORSCHAU");
  });

  it("ist vor der Freischaltung, für eine andere Tonlage und ohne Freigabe eine Vorschau", async () => {
    expect((await aushangErzeugen(paket({ status: "entwurf" }), wappen)).endgueltig).toBe(false);
    expect((await aushangErzeugen(paket(), wappen, { tonlage: "locker" })).endgueltig).toBe(false);
    const ohne = await aushangErzeugen(paket({ freigaben: [] }), wappen);
    expect(ohne.endgueltig).toBe(false);
    const aufrufe = vi.mocked(AushangLayout).mock.calls.map((c) => c[0]);
    expect(aufrufe.map((d) => d.vorschau)).toEqual([true, true, true]);
    expect(aufrufe[1].text).toBe(
      "Locker für TSV Müßig-Öhringen e. V.: 3,05 € von Stadtwerke Süd „Beispiel“. https://hometurf.invalid/aktion/tsv-muessig",
    );
    expect(aufrufe[2].text).toBeNull();
    const html = renderToStaticMarkup(AushangLayout(aufrufe[2]));
    expect(html).toContain("VORSCHAU");
    expect(html).toContain("Anzeige");
    expect(html).toContain("Noch kein Text freigegeben");
  });

  // Plan 4a, Abschnitt 5, Eingefrorene Vorlagen: Eine Freigabe zu einer anderen als der
  // eingefrorenen Vorlage erscheint nicht auf dem Aushang.
  it("zeigt eine nicht mehr geltende Freigabe nicht und bleibt eine Vorschau", async () => {
    const r = roh();
    const p = paket({ freigaben: r.freigaben.map((f) => ({ ...f, gilt: false })) });
    expect(p.aushang).toEqual({ endgueltig: false, fehlt: ["aushangtext"] });
    const aushang = p.kanaele.find((k) => k.kanal === "aushang")!;
    expect(aushang).toMatchObject({ neuFreigeben: true, endgueltig: false });
    const e = await aushangErzeugen(p, wappen);
    expect(e.endgueltig).toBe(false);
    const d = vi.mocked(AushangLayout).mock.calls[0][0];
    expect(d).toMatchObject({ vorschau: true, text: null });
  });

  it("zeigt in der Vorschau einen Hinweis bei fehlendem Wappen oder fehlender Farbe", async () => {
    const e = await aushangErzeugen(paket({ wappen: null, farbe: null }), null);
    expect(e.endgueltig).toBe(false);
    expect(await masse(e.png)).toEqual({ format: "png", ...AUSHANG_GROESSE });
    const d = vi.mocked(AushangLayout).mock.calls[0][0];
    expect(d).toMatchObject({
      vorschau: true,
      wappen: null,
      farbe: null,
      hinweise: ["Noch keine Vereinsfarbe gesetzt."],
    });
    const html = renderToStaticMarkup(AushangLayout(d));
    expect(html).toContain("Wappen fehlt");
    expect(abrufe).toEqual([]);
  });

  it("weist Zeichen außerhalb der Schrift ab, bevor gezeichnet wird", async () => {
    await expect(aushangErzeugen(paket({ verein: "TSV 😀" }), wappen)).rejects.toThrow(SchriftzeichenFehler);
    expect(AushangLayout).not.toHaveBeenCalled();
    expect(abrufe).toEqual([]);
  });
});

describe("Bild für soziale Medien", () => {
  it("ist ein quadratisches PNG mit Betrag, Sponsor und Kennzeichnung, ohne Abruf nach außen", async () => {
    const e = await bildErzeugen(paket(), wappen);
    expect(e.endgueltig).toBe(true);
    expect(await masse(e.png)).toEqual({ format: "png", ...BILD_GROESSE });
    expect(BILD_GROESSE).toEqual({ width: 1080, height: 1080 });
    const d = vi.mocked(BildLayout).mock.calls[0][0];
    expect(d).toMatchObject({
      vorschau: false,
      betrag: "3,05 €",
      sponsor: "Stadtwerke Süd „Beispiel“",
      verein: "TSV Müßig-Öhringen e. V.",
      kennzeichnung: "#Werbung",
    });
    expect(abrufe).toEqual([]);
  });

  it("braucht für die endgültige Fassung Wappen und Farbe, aber keinen Text", async () => {
    expect((await bildErzeugen(paket({ freigaben: [] }), wappen)).endgueltig).toBe(true);
    expect((await bildErzeugen(paket({ wappen: null }), null)).endgueltig).toBe(false);
    expect((await bildErzeugen(paket({ farbe: null }), wappen)).endgueltig).toBe(false);
    expect((await bildErzeugen(paket({ status: "entwurf" }), wappen)).endgueltig).toBe(false);
    const html = renderToStaticMarkup(BildLayout(vi.mocked(BildLayout).mock.calls[3][0]));
    expect(html).toContain("VORSCHAU");
    expect(html).toContain("#Werbung");
  });

  it("weist einen Sponsornamen außerhalb der Schrift ab", async () => {
    await expect(bildErzeugen(paket({ sponsor: "Stadtwerke 中" }), wappen)).rejects.toThrow(SchriftzeichenFehler);
    expect(abrufe).toEqual([]);
  });
});

describe("Rückzug (Plan 4a, Abschnitt 7)", () => {
  it("gibt nach dem Rückzug kein Material mehr, auch kein endgültiges", () => {
    expect(materialAufbereiten(roh({ zurueckgezogen: true }), BASIS)).toBe("keine_zusage");
    expect(materialAufbereiten(roh({ zurueckgezogen: true, zugesagt: false, vorgemerkt: true }), BASIS)).toBe(
      "keine_zusage",
    );
  });
});
