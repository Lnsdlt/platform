import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { Schluessel } from "./schluessel";

// Alle Prüfwerte sind HMAC-SHA256 mit einem geheimen Schlüssel und einem festen Zweck
// davor. So ergibt derselbe Eingabewert für jeden Zweck einen anderen Prüfwert.

function hmac(schluessel: string, zweck: string, ...teile: string[]): string {
  const h = createHmac("sha256", schluessel);
  h.update(zweck);
  for (const teil of teile) {
    h.update("\u0000");
    h.update(teil);
  }
  return h.digest("hex");
}

/** Prüfwert einer normalisierten Adresse je Aktion für die Doppelprüfung (Regel 15). */
export function adressPruefwert(s: Schluessel, aktionId: string, adresse: string): string {
  return hmac(s.pruefwert, "adresse", aktionId, adresse);
}

/** Prüfwert eines Links aus einer Mail. Gespeichert wird nur er, nie das Token. */
export function tokenPruefwert(s: Schluessel, token: string): string {
  return hmac(s.token, "link", token);
}

/** Prüfwert für die Ratenbegrenzung. */
export function ratenPruefwert(s: Schluessel, art: "adresse" | "ip", wert: string): string {
  return hmac(s.raten, `rate:${art}`, wert);
}

const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/;

/** Neues Token für einen Link: 32 zufällige Bytes, base64url. */
export function neuesToken(): string {
  return randomBytes(32).toString("base64url");
}

export function istTokenForm(token: string): boolean {
  return TOKEN_FORM.test(token);
}

/** IPv4 auf /24, IPv6 auf /48 vergröbert [P7]. Null, wenn es keine IP-Adresse ist. */
export function grobeIp(ip: string): string | null {
  if (isIPv4(ip)) {
    const teile = ip.split(".");
    return `${teile[0]}.${teile[1]}.${teile[2]}.0`;
  }
  if (isIPv6(ip)) {
    const [vorne] = ip.toLowerCase().split("::");
    const gruppen = vorne.split(":").filter((g) => g !== "");
    while (gruppen.length < 3) gruppen.push("0");
    return `${gruppen.slice(0, 3).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::`;
  }
  return null;
}

/** Prüfwert der vergröberten IP für die Prüfmerkmale [P7]. */
export function ipPruefwert(s: Schluessel, ip: string): string | null {
  const grob = grobeIp(ip);
  return grob === null ? null : hmac(s.raten, "merkmal:ip", grob);
}

/**
 * Marke im Formular: Zeitpunkt des Aufrufs mit Signatur. Beim Absenden zeigt sie, ob die
 * Seite wirklich aufgerufen wurde und wie lange das Ausfüllen gedauert hat [P3].
 */
export function formularMarke(s: Schluessel, jetzt: Date): string {
  const zeit = String(jetzt.getTime());
  return `${zeit}.${hmac(s.token, "formular", zeit)}`;
}

export function pruefeFormularMarke(
  s: Schluessel,
  marke: string,
  mindestSekunden: number,
  jetzt: Date,
): boolean {
  const treffer = /^(\d{1,15})\.([0-9a-f]{64})$/.exec(marke);
  if (!treffer) return false;
  const erwartet = Buffer.from(hmac(s.token, "formular", treffer[1]), "hex");
  if (!timingSafeEqual(erwartet, Buffer.from(treffer[2], "hex"))) return false;
  const vergangen = jetzt.getTime() - Number(treffer[1]);
  return vergangen >= mindestSekunden * 1000;
}
