import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei direkt mit Node.
import type { Schluessel } from "./schluessel.ts";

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
export function ratenPruefwert(
  s: Schluessel,
  art:
    | "adresse"
    | "ip"
    | "verein_login_adresse"
    | "verein_login_ip"
    | "betreiber_login_adresse"
    | "betreiber_login_ip"
    | "sponsor_ip",
  wert: string,
): string {
  return hmac(s.raten, `rate:${art}`, wert);
}

/**
 * Prüfwert eines Einladungs- oder Login-Links für einen Verein. Mit eigenem Schlüssel
 * (SITZUNG_SCHLUESSEL), damit der Zugang der Vereine getrennt von den Links der Fans bleibt.
 */
export function vereinLinkPruefwert(sitzungSchluessel: string, token: string): string {
  return hmac(sitzungSchluessel, "verein:link", token);
}

/** Prüfwert des Tokens einer Sitzung im Vereinsbereich. Gespeichert wird nur er. */
export function sitzungPruefwert(sitzungSchluessel: string, token: string): string {
  return hmac(sitzungSchluessel, "verein:sitzung", token);
}

const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/;

/** Neues Token für einen Link: 32 zufällige Bytes, base64url. */
export function neuesToken(): string {
  return randomBytes(32).toString("base64url");
}

export function istTokenForm(token: unknown): token is string {
  // Server Actions lassen sich direkt mit beliebigen Werten aufrufen, nicht nur mit Text.
  return typeof token === "string" && TOKEN_FORM.test(token);
}

/** Alle acht Gruppen einer gültigen IPv6-Adresse, ohne führende Nullen. */
function ipv6Gruppen(ip: string): string[] {
  let text = ip.toLowerCase().split("%")[0];
  // Eingebettete IPv4-Adresse am Ende in zwei Gruppen umrechnen.
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    text = `${text.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [vorne, hinten] = text.split("::");
  const links = vorne === "" ? [] : vorne.split(":");
  const rechts = hinten === undefined || hinten === "" ? [] : hinten.split(":");
  const mitte = hinten === undefined ? [] : Array(8 - links.length - rechts.length).fill("0");
  return [...links, ...mitte, ...rechts].map((g) => g.replace(/^0+(?=.)/, ""));
}

/** IPv4 in IPv6-Schreibweise (::ffff:a.b.c.d) als IPv4, sonst unverändert. */
function ohneIpv4Huelle(ip: string): string {
  const treffer = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return treffer && isIPv4(treffer[1]) ? treffer[1] : ip;
}

/** IPv4 auf /24, IPv6 auf /48 vergröbert [P7]. Null, wenn es keine IP-Adresse ist. */
export function grobeIp(roh: string): string | null {
  const ip = ohneIpv4Huelle(roh);
  if (isIPv4(ip)) {
    const teile = ip.split(".");
    return `${teile[0]}.${teile[1]}.${teile[2]}.0`;
  }
  if (isIPv6(ip)) return `${ipv6Gruppen(ip).slice(0, 3).join(":")}::`;
  return null;
}

/**
 * Schlüssel einer IP für die Ratenbegrenzung: IPv4 ganz, IPv6 als /64, weil ein Anschluss
 * meist ein ganzes /64 hat und sonst beliebig viele Adressen nutzen könnte. Fehlende oder
 * unbrauchbare Angaben teilen sich einen Schlüssel, damit sie die Grenze nicht aufheben.
 */
export function ratenIp(roh: string | null): string {
  const ip = roh === null ? null : ohneIpv4Huelle(roh);
  if (ip !== null && isIPv4(ip)) return ip;
  if (ip !== null && isIPv6(ip)) return `${ipv6Gruppen(ip).slice(0, 4).join(":")}::`;
  return "unbekannt";
}

/** Prüfwert der vergröberten IP für die Prüfmerkmale [P7]. */
export function ipPruefwert(s: Schluessel, ip: string): string | null {
  const grob = grobeIp(ip);
  return grob === null ? null : hmac(s.raten, "merkmal:ip", grob);
}

/**
 * Marke im Formular: Zeitpunkt des Aufrufs und Kennung der Aktionsseite mit Signatur. Beim
 * Absenden zeigt sie, ob genau diese Seite aufgerufen wurde und wie lange das Ausfüllen
 * gedauert hat [P3]. Sie gilt nur bis zum Höchstalter. Innerhalb dieser Zeit lässt sie sich
 * mehrfach verwenden, das begrenzt die Ratenbegrenzung.
 */
export function formularMarke(s: Schluessel, kennung: string, jetzt: Date): string {
  const zeit = String(jetzt.getTime());
  return `${zeit}.${hmac(s.token, "formular", kennung, zeit)}`;
}

export type FormularZeiten = { mindestSekunden: number; hoechstalterMinuten: number };

export type MarkeStand = "gueltig" | "zu_schnell" | "abgelaufen" | "falsch";

/**
 * Wie pruefeFormularMarke, unterscheidet aber bei echter Signatur zu schnell und abgelaufen, damit
 * die Aktionsseite einen Hinweis geben kann (Plan Bauschritt 5, 5-C). Ohne echte Signatur "falsch".
 */
export function formularMarkeStand(
  s: Schluessel,
  marke: string,
  kennung: string,
  zeiten: FormularZeiten,
  jetzt: Date,
): MarkeStand {
  const treffer = /^(\d{1,15})\.([0-9a-f]{64})$/.exec(marke);
  if (!treffer) return "falsch";
  const erwartet = Buffer.from(hmac(s.token, "formular", kennung, treffer[1]), "hex");
  if (!timingSafeEqual(erwartet, Buffer.from(treffer[2], "hex"))) return "falsch";
  const vergangen = jetzt.getTime() - Number(treffer[1]);
  if (vergangen < zeiten.mindestSekunden * 1000) return "zu_schnell";
  if (vergangen > zeiten.hoechstalterMinuten * 60_000) return "abgelaufen";
  return "gueltig";
}

export function pruefeFormularMarke(
  s: Schluessel,
  marke: string,
  kennung: string,
  zeiten: FormularZeiten,
  jetzt: Date,
): boolean {
  return formularMarkeStand(s, marke, kennung, zeiten, jetzt) === "gueltig";
}
