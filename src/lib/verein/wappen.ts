import sharp from "sharp";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { istTokenForm, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { WAPPEN_FELD } from "@/lib/verein/wappen-felder";
import { herkunftErlaubt, type VereinsAbhaengigkeiten } from "@/lib/verein/zugang";

// Wappen des Vereins (Plan 3, Abschnitt 4, Q4, H7, H8). Nur PNG und JPEG bis 2 MB, erkannt an
// den ersten Bytes. Neu berechnet ohne Metadaten, höchstens 1000 Pixel breit und 2000 hoch, nie
// vergrößert. Die Originaldatei wird nie gespeichert.

/** Größte erlaubte Datei: 2 MB. */
export const MAX_DATEI_BYTES = 2 * 1024 * 1024;
/** Spielraum für den Aufbau der Anfrage (Formulargrenzen, Feldnamen, Häkchen). */
export const MAX_ANFRAGE_BYTES = MAX_DATEI_BYTES + 64 * 1024;
/** Gegen Dekompressionsbomben: höchstens 50 Millionen Pixel im Eingangsbild. */
export const MAX_EINGANGS_PIXEL = 50_000_000;
export const MAX_BREITE = 1000;
export const MAX_HOEHE = 2000;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

/** Format nach den ersten Bytes, nicht nach Name oder Angabe des Browsers. */
export function bildFormat(bytes: Uint8Array): "png" | "jpeg" | null {
  const beginnt = (muster: number[]) => bytes.length >= muster.length && muster.every((b, i) => bytes[i] === b);
  if (beginnt(PNG)) return "png";
  if (beginnt(JPEG)) return "jpeg";
  return null;
}

export interface Wappen {
  png: Buffer;
  breite: number;
  hoehe: number;
}

/**
 * Berechnet das Wappen neu: gespeicherte Ausrichtung anwenden, verkleinern, als PNG ohne
 * Metadaten ausgeben. Wirft bei Bildern, die sich nicht dekodieren lassen oder zu groß sind.
 */
export async function berechneWappen(bytes: Uint8Array): Promise<Wappen> {
  const eingang = sharp(bytes, { limitInputPixels: MAX_EINGANGS_PIXEL, failOn: "error" });
  // Nur die Lader für PNG und JPEG, nie SVG, TIFF oder andere, auch wenn libvips sie erkennen würde.
  const { format } = await eingang.metadata();
  if (format !== bildFormat(bytes) || format === undefined) throw new Error("Das Bild ist kein PNG oder JPEG.");
  const { data, info } = await eingang
    .rotate()
    .resize({ width: MAX_BREITE, height: MAX_HOEHE, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { png: data, breite: info.width, hoehe: info.height };
}

/**
 * Liest den Körper einer Anfrage bis zur Grenze. Darüber wird abgebrochen und null geliefert,
 * auch wenn Content-Length fehlt oder falsch ist.
 */
export async function leseMitGrenze(anfrage: Request, grenze: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const angabe = Number(anfrage.headers.get("content-length"));
  if (Number.isFinite(angabe) && angabe > grenze) return null;
  if (!anfrage.body) return new Uint8Array();
  const leser = anfrage.body.getReader();
  const teile: Uint8Array[] = [];
  let laenge = 0;
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    laenge += value.byteLength;
    if (laenge > grenze) {
      await leser.cancel().catch(() => undefined);
      return null;
    }
    teile.push(value);
  }
  const alles = new Uint8Array(laenge);
  let stelle = 0;
  for (const t of teile) {
    alles.set(t, stelle);
    stelle += t.byteLength;
  }
  return alles;
}

export type WappenErgebnis =
  | "gespeichert"
  | "unveraendert"
  | "zu_gross"
  | "format"
  | "rechte_fehlen"
  | "eingabe_fehler"
  | "begrenzt"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt";

/**
 * Upload eines Wappens: Sperre, Herkunft und Sitzung zuerst, dann wird der Versuch gezählt
 * (H7), erst danach der Körper gelesen, geprüft und dekodiert.
 */
export async function wappenHochladen(
  d: VereinsAbhaengigkeiten,
  e: { sitzungToken: string | undefined; anfrage: Request },
): Promise<WappenErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.anfrage.headers.get("origin"), d.basisUrl)) return "abgelehnt";
  if (!istTokenForm(e.sitzungToken)) return "ungueltig";
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);
  const zaehlung = await imVereinszugang(d.sql, async (tx) => {
    const [{ e: r }] = await tx`select intern.verein_upload_zaehlen(${sitzung}) as e`;
    return r as string;
  });
  if (zaehlung === "ungueltig" || zaehlung === "begrenzt") return zaehlung;
  if (zaehlung !== "erlaubt") throw new Error("Unerwartetes Ergebnis der Upload-Zählung.");

  const koerper = await leseMitGrenze(e.anfrage, MAX_ANFRAGE_BYTES);
  if (!koerper) return "zu_gross";
  let formular: FormData;
  try {
    formular = await new Response(koerper, {
      headers: { "content-type": e.anfrage.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    return "eingabe_fehler";
  }
  const datei = formular.get(WAPPEN_FELD.datei);
  if (!(datei instanceof Blob) || datei.size === 0) return "eingabe_fehler";
  if (datei.size > MAX_DATEI_BYTES) return "zu_gross";
  if (formular.get(WAPPEN_FELD.rechte) !== "ja") return "rechte_fehlen";
  const bytes = new Uint8Array(await datei.arrayBuffer());
  if (!bildFormat(bytes)) return "format";
  let wappen: Wappen;
  try {
    wappen = await berechneWappen(bytes);
  } catch {
    return "format";
  }
  const ergebnis = await imVereinszugang(d.sql, async (tx) => {
    const [{ e: r }] = await tx`
      select intern.verein_wappen_speichern(${sitzung}, ${wappen.png}, ${wappen.breite}, ${wappen.hoehe}, true) as e`;
    return r as string;
  });
  if (ergebnis !== "gespeichert" && ergebnis !== "unveraendert" && ergebnis !== "ungueltig") {
    throw new Error("Unerwartetes Ergebnis beim Speichern des Wappens.");
  }
  return ergebnis;
}

const PRUEFSUMME = /^[0-9a-f]{64}$/;

/** Wappen des eigenen Vereins mit dieser Prüfsumme, oder null. */
export async function wappenLesen(
  d: VereinsAbhaengigkeiten,
  sitzungToken: string | undefined,
  pruefsumme: string,
): Promise<Uint8Array | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken) || !PRUEFSUMME.test(pruefsumme)) return null;
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, sitzungToken);
  return imVereinszugang(d.sql, async (tx) => {
    const [{ png }] = await tx`select intern.verein_wappen_lesen(${sitzung}, ${pruefsumme}) as png`;
    return (png as Uint8Array | null) ?? null;
  });
}
