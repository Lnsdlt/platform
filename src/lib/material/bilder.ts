import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import { AushangLayout, BildLayout, type LayoutWappen } from "./layout";
import type { Materialpaket } from "./paket";
import { qrErzeugen, type QrErzeuger } from "./qr";
import type { Tonlage } from "./texte";
import { pruefeSchriftzeichen } from "./zeichen";

// Aushang und Bild für soziale Medien (Plan 3, Abschnitt 5), erzeugt mit ImageResponse aus
// next/og ohne KI. Das Wappen kommt zur Laufzeit aus der Datenbank. Jeder Text wird vorher
// gegen die Schrift geprüft, damit Satori nichts von fremden Servern nachlädt.

export const AUSHANG_GROESSE = { width: 1240, height: 1754 } as const;
export const BILD_GROESSE = { width: 1080, height: 1080 } as const;

const FARBE_FEHLT = "Noch keine Vereinsfarbe gesetzt.";

export interface Erzeugtes {
  png: Uint8Array<ArrayBuffer>;
  endgueltig: boolean;
}

function wappenDaten(p: Materialpaket, png: Uint8Array | null): LayoutWappen | null {
  if (!p.wappen || !png) return null;
  return {
    datenUrl: `data:image/png;base64,${Buffer.from(png).toString("base64")}`,
    breite: p.wappen.breite,
    hoehe: p.wappen.hoehe,
  };
}

function farbe(p: Materialpaket) {
  return p.farbe
    ? { hintergrund: p.farbe.farbe, schrift: p.farbe.schriftfarbe === "schwarz" ? "#000000" : "#ffffff" }
    : null;
}

async function zeichnen(element: ReactElement, groesse: { width: number; height: number }) {
  return new Uint8Array(await new ImageResponse(element, groesse).arrayBuffer());
}

/**
 * Aushang in A4 (1240 × 1754 Pixel). Ohne tonlage zeigt er den freigegebenen Aushangtext, solange
 * die Freigabe gilt, und nur dann kann er endgültig sein. Mit tonlage ist er immer eine Vorschau dieser Vorlage.
 */
export async function aushangErzeugen(
  p: Materialpaket,
  wappenPng: Uint8Array | null,
  o: { tonlage?: Tonlage | null; qr?: QrErzeuger } = {},
): Promise<Erzeugtes> {
  const aushang = p.kanaele.find((k) => k.kanal === "aushang")!;
  const text = o.tonlage
    ? (aushang.vorschlaege.find((x) => x.tonlage === o.tonlage)?.inhalt ?? null)
    : aushang.neuFreigeben
      ? null
      : (aushang.freigabe?.inhalt ?? null);
  const endgueltig = !o.tonlage && p.aushang.endgueltig;
  for (const [feld, wert] of [
    ["Vereinsname", p.verein],
    ["Werbekennzeichnung", aushang.kennzeichnung.text],
    ["Aushangtext", text ?? ""],
    ["Link", p.link],
  ] as const) {
    pruefeSchriftzeichen(wert, feld);
  }
  const qr = (o.qr ?? qrErzeugen)(p.link);
  const element = AushangLayout({
    verein: p.verein,
    kennzeichnung: aushang.kennzeichnung.text,
    text,
    link: p.link,
    qr,
    wappen: wappenDaten(p, wappenPng),
    farbe: farbe(p),
    vorschau: !endgueltig,
    hinweise: p.farbe ? [] : [FARBE_FEHLT],
  });
  return { png: await zeichnen(element, AUSHANG_GROESSE), endgueltig };
}

/** Quadratisches Bild für soziale Medien (1080 × 1080 Pixel) mit Wappen, Farbe, Betrag und Sponsor. */
export async function bildErzeugen(p: Materialpaket, wappenPng: Uint8Array | null): Promise<Erzeugtes> {
  const betrag = p.werte.betrag ?? "";
  for (const [feld, wert] of [
    ["Vereinsname", p.verein],
    ["Sponsorname", p.sponsor],
    ["Betrag", betrag],
    ["Werbekennzeichnung", p.bild.kennzeichnung.text],
  ] as const) {
    pruefeSchriftzeichen(wert, feld);
  }
  const element = BildLayout({
    verein: p.verein,
    sponsor: p.sponsor,
    betrag,
    kennzeichnung: p.bild.kennzeichnung.text,
    wappen: wappenDaten(p, wappenPng),
    farbe: farbe(p),
    vorschau: !p.bild.endgueltig,
    hinweise: p.farbe ? [] : [FARBE_FEHLT],
  });
  return { png: await zeichnen(element, BILD_GROESSE), endgueltig: p.bild.endgueltig };
}
