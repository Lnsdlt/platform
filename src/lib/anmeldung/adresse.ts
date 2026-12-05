// Normalisierung der E-Mail-Adresse für die Doppelprüfung [P2]. Gespeichert wird zusätzlich
// die Adresse, wie der Fan sie eingegeben hat (in NFC). Bei einem unbestätigten Fan hängt eine
// abweichende Schreibweise am Bestätigungslink und wird erst mit dessen Klick übernommen.

import { domainToASCII } from "node:url";

const GMAIL = new Set(["gmail.com", "googlemail.com"]);
// Ohne Leerraum, Steuerzeichen und Zeichen, die in Kopfzeilen einer Mail Bedeutung haben.
const ZEICHEN = "[^\\s@<>()\\[\\]\\\\,;:\"\\u0000-\\u001f\\u007f]";
const FORM = new RegExp(`^${ZEICHEN}+@${ZEICHEN}+\\.${ZEICHEN}+$`);
const MAX_LAENGE = 254;
const MAX_LOKAL = 64;
const MAX_DOMAIN = 253;
const MAX_LABEL = 63;

/**
 * Klein geschrieben, ohne Leerzeichen am Rand, ohne Zusatz nach "+", bei Gmail ohne Punkte
 * und mit gmail.com. Gibt null zurück, wenn die Eingabe keine brauchbare Adresse ist.
 */
export function normalisiereAdresse(roh: string): string | null {
  // NFC, damit gleich aussehende Zeichen in derselben Form verglichen werden.
  const nfc = roh.trim().normalize("NFC");
  // Kompatibilitätszeichen (etwa Kelvin-Zeichen, Vollbreite) und unsichtbare Formatzeichen
  // sehen aus wie andere Zeichen. Solche Adressen werden abgewiesen statt umgedeutet.
  // Im Domainteil prüft domainToASCII Zeichen wie ZWNJ nach UTS 46, deshalb nur vorne.
  if (nfc !== nfc.normalize("NFKC") || /\p{Cf}/u.test(nfc.slice(0, nfc.lastIndexOf("@")))) return null;
  const adresse = nfc.toLowerCase();
  if (adresse.length > MAX_LAENGE || !FORM.test(adresse)) return null;
  const at = adresse.lastIndexOf("@");
  let lokal = adresse.slice(0, at);
  // Dieselbe Domain in Unicode- oder ASCII-Schreibweise und mit Punkt am Ende ist dieselbe.
  let domain = domainToASCII(adresse.slice(at + 1).replace(/\.$/, ""));
  // Längen erst nach der Umwandlung prüfen, denn Punycode ist länger als Unicode.
  if (Buffer.byteLength(lokal) > MAX_LOKAL || !gueltigeDomain(domain)) return null;
  const plus = lokal.indexOf("+");
  if (plus >= 0) lokal = lokal.slice(0, plus);
  if (GMAIL.has(domain)) {
    lokal = lokal.replaceAll(".", "");
    domain = "gmail.com";
  }
  if (lokal.length === 0) return null;
  const ergebnis = `${lokal}@${domain}`;
  return Buffer.byteLength(ergebnis) <= MAX_LAENGE ? ergebnis : null;
}

/** Domain in ASCII: höchstens 253 Zeichen, mindestens zwei Labels von je 1 bis 63 Zeichen. */
function gueltigeDomain(domain: string): boolean {
  if (domain === "" || domain.length > MAX_DOMAIN) return false;
  const labels = domain.split(".");
  return labels.length >= 2 && labels.every((l) => l.length >= 1 && l.length <= MAX_LABEL);
}

/** Domain einer normalisierten Adresse. */
export function domainVon(adresse: string): string {
  return adresse.slice(adresse.lastIndexOf("@") + 1);
}
