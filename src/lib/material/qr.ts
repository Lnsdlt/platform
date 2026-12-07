import qrcode from "qrcode-generator";

// QR-Code zur Aktionsseite für den Aushang (Plan 3, Abschnitte 5 und 11). Das Paket
// qrcode-generator hat keine Abhängigkeiten und keine Installationsskripte.

/** Erzeugt aus einer Adresse ein Bild, das Satori einbetten kann. Austauschbar für Tests. */
export type QrErzeuger = (adresse: string) => { datenUrl: string; module: number };

/** Kantenlänge eines Moduls in Pixeln im SVG. Die Größe im Bild legt das Layout fest. */
const MODUL = 10;

/** QR-Code eines beliebigen Textes als SVG-Daten-URL, auch für die otpauth-Adresse im Betrieb. */
export function qrDatenUrl(text: string): { datenUrl: string; module: number } {
  // Fehlerkorrektur M: hält Knicke und Flecken auf einem Aushang aus, ohne den Code groß zu machen.
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const svg = qr.createSvgTag({ cellSize: MODUL, margin: 4 * MODUL, scalable: false });
  return { datenUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, module: qr.getModuleCount() };
}

export const qrErzeugen: QrErzeuger = (adresse) => {
  if (!/^https?:\/\/[^\s]+$/.test(adresse)) throw new Error("Der QR-Code braucht eine vollständige Adresse.");
  return qrDatenUrl(adresse);
};
