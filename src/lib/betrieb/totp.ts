import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Zweiter Faktor des Betreibers (Plan 4a, Abschnitt 1, H2): TOTP nach RFC 6238 mit SHA-1,
// 6 Ziffern, 30 Sekunden und je einem Zeitschritt Toleranz. Gebaut mit node:crypto.

export const SCHRITT_SEKUNDEN = 30;
const ZIFFERN = 6;
const TOLERANZ = 1;

/**
 * Falsche Codes je Vorsitzung, danach braucht es einen neuen Mail-Link. Kein Produktwert einer
 * Aktion. Die Datenbank hält dieselbe Zahl in intern.betreiber_fehlversuche_je_vorsitzung, ein
 * Test hält beide gleich.
 */
export const FEHLVERSUCHE_JE_VORSITZUNG = 5;

/** Neues Geheimnis: 20 zufällige Bytes, wie von RFC 4226 empfohlen. */
export function neuesGeheimnis(): Buffer {
  return randomBytes(20);
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 ohne Auffüllzeichen, wie Authenticator-Apps es erwarten. */
export function base32(daten: Buffer): string {
  let bits = 0;
  let wert = 0;
  let text = "";
  for (const byte of daten) {
    wert = (wert << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      text += BASE32[(wert >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) text += BASE32[(wert << (5 - bits)) & 31];
  return text;
}

/** HOTP nach RFC 4226 mit SHA-1. */
export function hotp(geheimnis: Buffer, zaehler: number): string {
  const nachricht = Buffer.alloc(8);
  nachricht.writeBigUInt64BE(BigInt(zaehler));
  const h = createHmac("sha1", geheimnis).update(nachricht).digest();
  const versatz = h[h.length - 1] & 0x0f;
  const zahl = (h.readUInt32BE(versatz) & 0x7fffffff) % 10 ** ZIFFERN;
  return String(zahl).padStart(ZIFFERN, "0");
}

export function zeitschritt(jetzt: Date): number {
  return Math.floor(jetzt.getTime() / 1000 / SCHRITT_SEKUNDEN);
}

export function istCodeForm(code: unknown): code is string {
  return typeof code === "string" && /^\d{6}$/.test(code);
}

/**
 * Sucht den Zeitschritt im Toleranzfenster, zu dem der Code passt und der größer ist als der
 * zuletzt verwendete. Null, wenn keiner passt. Jeder Schritt wird geprüft, damit die Dauer
 * nicht verrät, welcher passte.
 */
export function passenderZeitschritt(
  geheimnis: Buffer,
  code: string,
  jetzt: Date,
  letzter: number | null,
): number | null {
  const jetztSchritt = zeitschritt(jetzt);
  const eingabe = Buffer.from(code.padEnd(ZIFFERN, " ").slice(0, ZIFFERN));
  let treffer: number | null = null;
  for (let schritt = jetztSchritt - TOLERANZ; schritt <= jetztSchritt + TOLERANZ; schritt++) {
    const gleich = timingSafeEqual(Buffer.from(hotp(geheimnis, schritt)), eingabe);
    if (gleich && treffer === null && (letzter === null || schritt > letzter)) treffer = schritt;
  }
  return treffer;
}

/** Adresse für den QR-Code der Einrichtung (Schlüssel-URI-Format der Authenticator-Apps). */
export function otpauthAdresse(geheimnis: Buffer, konto: string): string {
  const name = encodeURIComponent(`Hometurf:${konto}`);
  return `otpauth://totp/${name}?secret=${base32(geheimnis)}&issuer=Hometurf&algorithm=SHA1&digits=${ZIFFERN}&period=${SCHRITT_SEKUNDEN}`;
}
