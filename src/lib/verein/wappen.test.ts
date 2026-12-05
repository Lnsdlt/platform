import { crc32, deflateSync } from "node:zlib";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import {
  berechneWappen,
  bildFormat,
  leseMitGrenze,
  MAX_ANFRAGE_BYTES,
  MAX_DATEI_BYTES,
  wappenHochladen,
  wappenLesen,
} from "./wappen";
import { WAPPEN_FELD } from "./wappen-felder";
import type { VereinsAbhaengigkeiten } from "./zugang";

// Wappen des Vereins (Plan 3, Abschnitt 4): Prüfung, Neuberechnung und Upload, gegen eine echte
// Testdatenbank. Bilder werden hier erzeugt, keine echten Wappen (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";
const MARKE = "Beispiel-Geheimnis-im-Bild";

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

function abh(umgebung: Umgebung = "lokal"): VereinsAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung, basisUrl: BASIS };
}

let nummer = 0;

async function angemeldet() {
  const verein = await legeVereinAn(db.sql, `SV Wappen ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, verein);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${verein}, now() + interval '7 days')`;
  return { verein, person, token };
}

async function png(breite: number, hoehe: number, farbe = "#cc0000"): Promise<Buffer> {
  return sharp({ create: { width: breite, height: hoehe, channels: 3, background: farbe } })
    .png()
    .toBuffer();
}

function chunk(typ: string, daten: Buffer): Buffer {
  const laenge = Buffer.alloc(4);
  laenge.writeUInt32BE(daten.length);
  const typUndDaten = Buffer.concat([Buffer.from(typ, "latin1"), daten]);
  const pruef = Buffer.alloc(4);
  pruef.writeUInt32BE(crc32(typUndDaten));
  return Buffer.concat([laenge, typUndDaten, pruef]);
}

/** Fügt nach dem IHDR einen tEXt-Block ein, bis die Datei genau `ziel` Bytes hat (oder mit `text`). */
function mitTextBlock(bild: Buffer, o: { ziel?: number; text?: string }): Buffer {
  const kopf = bild.subarray(0, 8 + 25); // Signatur und IHDR
  const rest = bild.subarray(8 + 25);
  const schluessel = "Comment\0";
  const fuellung = o.ziel !== undefined ? o.ziel - bild.length - 12 - schluessel.length : 0;
  const text = o.text ?? "x".repeat(fuellung);
  return Buffer.concat([kopf, chunk("tEXt", Buffer.from(schluessel + text, "latin1")), rest]);
}

/** PNG, dessen Kopf eine riesige Fläche angibt, ohne die Pixel mitzubringen. */
function bombe(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(100_000, 0);
  ihdr.writeUInt32BE(100_000, 4);
  ihdr[8] = 8; // Bittiefe
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.alloc(16))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function anfrage(datei: Buffer | null, o: { rechte?: boolean; origin?: string | null; typ?: string } = {}): Request {
  const f = new FormData();
  if (datei) f.set(WAPPEN_FELD.datei, new Blob([new Uint8Array(datei)], { type: o.typ ?? "image/png" }), "wappen.png");
  if (o.rechte ?? true) f.set(WAPPEN_FELD.rechte, "ja");
  const kopf: Record<string, string> = {};
  if (o.origin !== null) kopf.origin = o.origin ?? BASIS;
  return new Request(`${BASIS}/verein/wappen`, { method: "POST", body: f, headers: kopf });
}

async function versuche(verein: string): Promise<number> {
  const [{ n }] = await db.sql`select count(*)::int as n from upload_versuch where verein_id = ${verein}`;
  return n;
}

async function wappenZahl(verein: string): Promise<number> {
  const [{ n }] = await db.sql`select count(*)::int as n from vereinsbild where verein_id = ${verein}`;
  return n;
}

describe("Format an den Bytes", () => {
  it("erkennt PNG und JPEG an den ersten Bytes, nicht an Name oder Typ", async () => {
    expect(bildFormat(await png(4, 4))).toBe("png");
    expect(
      bildFormat(
        await sharp(await png(4, 4))
          .jpeg()
          .toBuffer(),
      ),
    ).toBe("jpeg");
    expect(
      bildFormat(
        await sharp(await png(4, 4))
          .gif()
          .toBuffer(),
      ),
    ).toBeNull();
    expect(
      bildFormat(
        await sharp(await png(4, 4))
          .webp()
          .toBuffer(),
      ),
    ).toBeNull();
    expect(bildFormat(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(bildFormat(new Uint8Array([0x89, 0x50]))).toBeNull();
    expect(bildFormat(new Uint8Array())).toBeNull();
  });
});

describe("Neuberechnung", () => {
  it("entfernt Metadaten aus PNG und JPEG", async () => {
    const mitText = mitTextBlock(await png(20, 20), { text: MARKE });
    expect(mitText.includes(MARKE)).toBe(true);
    const ausPng = await berechneWappen(mitText);
    expect(ausPng.png.includes(MARKE)).toBe(false);
    expect((await sharp(ausPng.png).metadata()).comments).toBeUndefined();

    const jpeg = await sharp(await png(20, 20))
      .jpeg()
      .withExif({ IFD0: { Copyright: MARKE } })
      .toBuffer();
    expect(jpeg.includes(MARKE)).toBe(true);
    const ausJpeg = await berechneWappen(jpeg);
    expect(ausJpeg.png.includes(MARKE)).toBe(false);
    const m = await sharp(ausJpeg.png).metadata();
    expect(m.format).toBe("png");
    expect(m.exif).toBeUndefined();
    expect(m.icc).toBeUndefined();
  });

  it("wendet die gespeicherte Ausrichtung eines JPEG an", async () => {
    const jpeg = await sharp(await png(40, 20))
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).orientation).toBe(6);
    const w = await berechneWappen(jpeg);
    expect([w.breite, w.hoehe]).toEqual([20, 40]);
    expect((await sharp(w.png).metadata()).orientation).toBeUndefined();
  });

  it("verkleinert auf höchstens 1000 Pixel Breite und 2000 Höhe, vergrößert nie", async () => {
    expect(await berechneWappen(await png(3000, 600)).then((w) => [w.breite, w.hoehe])).toEqual([1000, 200]);
    expect(await berechneWappen(await png(100, 5000)).then((w) => [w.breite, w.hoehe])).toEqual([40, 2000]);
    expect(await berechneWappen(await png(30, 20)).then((w) => [w.breite, w.hoehe])).toEqual([30, 20]);
  });

  it("nimmt nur PNG und JPEG an, auch wenn sharp andere Formate lesen könnte", async () => {
    await expect(
      berechneWappen(
        await sharp(await png(4, 4))
          .gif()
          .toBuffer(),
      ),
    ).rejects.toThrow(/kein PNG oder JPEG/);
    await expect(
      berechneWappen(
        await sharp(await png(4, 4))
          .tiff()
          .toBuffer(),
      ),
    ).rejects.toThrow(/kein PNG oder JPEG/);
  });

  it("weist Bilder über der Pixelgrenze und kaputte Bilder ab", async () => {
    await expect(berechneWappen(bombe())).rejects.toThrow(/pixel limit/i);
    const kaputt = Buffer.concat([(await png(10, 10)).subarray(0, 40)]);
    await expect(berechneWappen(kaputt)).rejects.toThrow();
  });
});

describe("Lesen mit Grenze", () => {
  it("bricht über der Grenze ab, auch ohne oder mit falschem Content-Length", async () => {
    const zehn = new Uint8Array(10);
    expect(await leseMitGrenze(new Request(BASIS, { method: "POST", body: zehn }), 10)).toHaveLength(10);
    expect(await leseMitGrenze(new Request(BASIS, { method: "POST", body: new Uint8Array(11) }), 10)).toBeNull();
    const strom = () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < 5; i++) c.enqueue(new Uint8Array(4));
          c.close();
        },
      });
    const ohneLaenge = new Request(BASIS, { method: "POST", body: strom(), duplex: "half" } as RequestInit);
    expect(ohneLaenge.headers.get("content-length")).toBeNull();
    expect(await leseMitGrenze(ohneLaenge, 19)).toBeNull();
    const falscheLaenge = new Request(BASIS, {
      method: "POST",
      body: strom(),
      duplex: "half",
      headers: { "content-length": "3" },
    } as RequestInit);
    expect(await leseMitGrenze(falscheLaenge, 19)).toBeNull();
    expect(
      await leseMitGrenze(new Request(BASIS, { method: "POST", body: strom(), duplex: "half" } as RequestInit), 20),
    ).toHaveLength(20);
  });
});

describe("Upload über die Anwendung", () => {
  it("nimmt genau 2 MB an und weist knapp darüber ab", async () => {
    const v = await angemeldet();
    const genau = mitTextBlock(await png(60, 40), { ziel: MAX_DATEI_BYTES });
    expect(genau.length).toBe(MAX_DATEI_BYTES);
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(genau) })).toBe("gespeichert");
    const darueber = mitTextBlock(await png(60, 41), { ziel: MAX_DATEI_BYTES + 1 });
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(darueber) })).toBe("zu_gross");
    const vielZuGross = Buffer.alloc(MAX_ANFRAGE_BYTES + 1);
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(vielZuGross) })).toBe("zu_gross");
    expect(await wappenZahl(v.verein)).toBe(1);
    // Gespeichert ist das neu berechnete PNG ohne den Füllblock, nicht die Datei.
    const [w] = await db.sql`select png, breite, hoehe from vereinsbild where verein_id = ${v.verein}`;
    expect(w.png.length).toBeLessThan(10_000);
    expect([w.breite, w.hoehe]).toEqual([60, 40]);
  });

  it("weist fremde oder fehlende Herkunft, fehlende Sitzung und Produktion ab, ohne zu zählen", async () => {
    const v = await angemeldet();
    const bild = await png(10, 10);
    for (const origin of [null, "https://boese.invalid"]) {
      expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(bild, { origin }) })).toBe(
        "abgelehnt",
      );
    }
    expect(await wappenHochladen(abh(), { sitzungToken: undefined, anfrage: anfrage(bild) })).toBe("ungueltig");
    expect(await wappenHochladen(abh(), { sitzungToken: neuesToken(), anfrage: anfrage(bild) })).toBe("ungueltig");
    expect(await wappenHochladen(abh("produktion"), { sitzungToken: v.token, anfrage: anfrage(bild) })).toBe(
      "gesperrt",
    );
    expect(await versuche(v.verein)).toBe(0);
    expect(await wappenZahl(v.verein)).toBe(0);
  });

  it("verlangt das Rechte-Häkchen und ein echtes PNG oder JPEG, gleich was Name und Typ sagen", async () => {
    const v = await angemeldet();
    const bild = await png(10, 10);
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(bild, { rechte: false }) })).toBe(
      "rechte_fehlen",
    );
    const gif = await sharp(bild).gif().toBuffer();
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(gif, { typ: "image/png" }) })).toBe(
      "format",
    );
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(bombe()) })).toBe("format");
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(null) })).toBe("eingabe_fehler");
    expect(await wappenZahl(v.verein)).toBe(0);
    // Jeder Versuch zählt, auch die abgewiesenen.
    expect(await versuche(v.verein)).toBe(4);
    const jpeg = await sharp(bild).jpeg().toBuffer();
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(jpeg, { typ: "text/plain" }) })).toBe(
      "gespeichert",
    );
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(jpeg) })).toBe("unveraendert");
    expect(await wappenZahl(v.verein)).toBe(1);
  });

  it("weist den 11. Versuch am selben Tag ab", async () => {
    const v = await angemeldet();
    const bild = await png(10, 10);
    for (let i = 0; i < 10; i++) {
      expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(bild, { rechte: false }) })).toBe(
        "rechte_fehlen",
      );
    }
    expect(await wappenHochladen(abh(), { sitzungToken: v.token, anfrage: anfrage(bild) })).toBe("begrenzt");
    expect(await wappenZahl(v.verein)).toBe(0);
  });

  it("liefert nur Wappen des eigenen Vereins, in Produktion und ohne Sitzung nichts", async () => {
    const a = await angemeldet();
    const b = await angemeldet();
    await wappenHochladen(abh(), { sitzungToken: a.token, anfrage: anfrage(await png(12, 12, "#0000cc")) });
    const [{ pruefsumme }] = await db.sql`select pruefsumme from vereinsbild where verein_id = ${a.verein}`;
    const eigen = await wappenLesen(abh(), a.token, pruefsumme);
    expect(bildFormat(eigen!)).toBe("png");
    expect(await wappenLesen(abh(), b.token, pruefsumme)).toBeNull();
    expect(await wappenLesen(abh(), undefined, pruefsumme)).toBeNull();
    expect(await wappenLesen(abh("produktion"), a.token, pruefsumme)).toBeNull();
    expect(await wappenLesen(abh(), a.token, "keine-pruefsumme")).toBeNull();
  });
});
