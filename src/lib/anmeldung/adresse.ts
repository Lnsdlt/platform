// Normalisierung der E-Mail-Adresse für die Doppelprüfung [P2]. Gespeichert wird zusätzlich
// die Adresse, wie der Fan sie beim ersten Mal eingegeben hat. An sie gehen alle Mails.

import { domainToASCII } from "node:url";

const GMAIL = new Set(["gmail.com", "googlemail.com"]);
// Ohne Leerraum, Steuerzeichen und Zeichen, die in Kopfzeilen einer Mail Bedeutung haben.
const ZEICHEN = "[^\\s@<>()\\[\\]\\\\,;:\"\\u0000-\\u001f\\u007f]";
const FORM = new RegExp(`^${ZEICHEN}+@${ZEICHEN}+\\.${ZEICHEN}+$`);
const MAX_LAENGE = 254;

/**
 * Klein geschrieben, ohne Leerzeichen am Rand, ohne Zusatz nach "+", bei Gmail ohne Punkte
 * und mit gmail.com. Gibt null zurück, wenn die Eingabe keine brauchbare Adresse ist.
 */
export function normalisiereAdresse(roh: string): string | null {
  const adresse = roh.trim().toLowerCase();
  if (adresse.length > MAX_LAENGE || !FORM.test(adresse)) return null;
  const at = adresse.lastIndexOf("@");
  let lokal = adresse.slice(0, at);
  // Dieselbe Domain in Unicode- oder ASCII-Schreibweise und mit Punkt am Ende ist dieselbe.
  let domain = domainToASCII(adresse.slice(at + 1).replace(/\.$/, ""));
  if (domain === "" || !domain.includes(".")) return null;
  const plus = lokal.indexOf("+");
  if (plus >= 0) lokal = lokal.slice(0, plus);
  if (GMAIL.has(domain)) {
    lokal = lokal.replaceAll(".", "");
    domain = "gmail.com";
  }
  if (lokal.length === 0) return null;
  return `${lokal}@${domain}`;
}

/** Domain einer normalisierten Adresse. */
export function domainVon(adresse: string): string {
  return adresse.slice(adresse.lastIndexOf("@") + 1);
}
