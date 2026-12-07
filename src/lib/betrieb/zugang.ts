import type { StartAktion } from "./ueberblick";
import { createHmac } from "node:crypto";
import type { Sql } from "postgres";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { entschluesseln, verschluesseln } from "@/lib/betrieb/chiffre";
import { base32, istCodeForm, neuesGeheimnis, otpauthAdresse, passenderZeitschritt } from "@/lib/betrieb/totp";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { baueBetreiberLoginMail } from "@/lib/mail/betriebsmail";
import type { Mail } from "@/lib/mail/versand";
import { istTokenForm, neuesToken, pruefeFormularMarke, ratenIp, ratenPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { BetreiberSchluessel, Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { adresseInForm } from "./adressen";

// Zugang des Betreibers (Plan 4a, Abschnitt 1): Mail-Link, Vorsitzung, Code aus der
// Authenticator-App, Sitzung. Alles läuft als betreiber_zugang über die freigegebenen Funktionen
// in intern. Die Datenbank kennt weder die Adressliste noch BETREIBER_SCHLUESSEL: Die Anwendung
// gibt die geprüfte Liste mit, entschlüsselt und prüft den Code; die Datenbank entscheidet.

export interface BetriebsAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  betreiberSchluessel: BetreiberSchluessel;
  /** Geprüfte Adressen aus BETREIBER_ADRESSEN, klein geschrieben. */
  adressen: string[];
  umgebung: Umgebung;
  /** Geprüfte Herkunft aus APP_BASIS_URL, ohne Pfad. */
  basisUrl: string;
}

/** Kennung in der Formularmarke der Seite /betrieb/anmelden. */
export const LOGIN_KENNUNG = "/betrieb/anmelden";

/** Herkunftsprüfung jeder Aktion (CSRF). Ohne Origin-Kopf wird abgelehnt. */
export function herkunftErlaubt(origin: string | null | undefined, basisUrl: string): boolean {
  return typeof origin === "string" && origin === basisUrl;
}

function hmac(schluessel: string, zweck: string, wert: string): string {
  return createHmac("sha256", schluessel).update(zweck).update("\u0000").update(wert).digest("hex");
}

/** Prüfwert eines Login-Links. Gespeichert wird nur er. */
export function betreiberLinkPruefwert(s: BetreiberSchluessel, token: string): string {
  return hmac(s.link, "betreiber:link", token);
}

/** Prüfwert eines Freigabe-Links für den Sponsor (Abschnitt 5). Gespeichert wird nur er. */
export function sponsorLinkPruefwert(s: BetreiberSchluessel, token: string): string {
  return hmac(s.sponsor, "sponsor:freigabe", token);
}

/** Prüfwert eines Sponsor-Links für Zwischenstand und Bericht (Plan 4b, Abschnitt 10). Gespeichert wird nur er. */
export function sponsorStandPruefwert(s: BetreiberSchluessel, token: string): string {
  return hmac(s.sponsor, "sponsor:stand", token);
}

/** Prüfwert einer Vorsitzung oder Sitzung. Gespeichert wird nur er. */
export function betreiberSitzungPruefwert(s: BetreiberSchluessel, token: string): string {
  return hmac(s.sitzung, "betreiber:sitzung", token);
}

export interface LoginEingabe {
  email: unknown;
  /** Verstecktes Feld gegen Bots. */
  falle: unknown;
  marke: unknown;
  ip: string | null;
  origin: string | null;
}

export type LoginErgebnis =
  /** Immer dieselbe Antwort. adresse ist gesetzt, wenn danach ein Link angelegt werden darf. */
  | { art: "angenommen"; adresse: string | null }
  | { art: "eingabe_fehler" }
  | { art: "abgelehnt" }
  | { art: "gesperrt" };

const NEUTRAL: LoginErgebnis = { art: "angenommen", adresse: null };

/**
 * Login anfordern, erster Teil vor der Antwort: Prüfungen und eigene Ratenbegrenzung. Ob die
 * Adresse in der Liste steht, prüft erst loginLinkAnlegen nach der Antwort.
 */
export async function loginAnfordern(d: BetriebsAbhaengigkeiten, e: LoginEingabe): Promise<LoginErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return { art: "abgelehnt" };
  if (typeof e.email !== "string") return { art: "eingabe_fehler" };
  const adresse = e.email.trim().normalize("NFC");
  if (!adresseInForm(adresse)) return { art: "eingabe_fehler" };

  return imBetreiberzugang(d.sql, async (tx) => {
    const [zeiten] = await tx`select * from intern.betreiber_formular_zeiten()`;
    if (e.falle !== "" || typeof e.marke !== "string" || !zeiten) return NEUTRAL;
    const fenster = {
      mindestSekunden: zeiten.mindest_sekunden as number,
      hoechstalterMinuten: zeiten.hoechstalter_minuten as number,
    };
    if (!pruefeFormularMarke(d.schluessel, e.marke, LOGIN_KENNUNG, fenster, new Date())) return NEUTRAL;
    const ip = ratenPruefwert(d.schluessel, "betreiber_login_ip", ratenIp(e.ip));
    const [{ ok: ipOk }] = await tx`select intern.betreiber_rate_zaehlen('betreiber_login_ip', ${ip}) as ok`;
    if (!ipOk) return NEUTRAL;
    const wert = ratenPruefwert(d.schluessel, "betreiber_login_adresse", adresse.toLowerCase());
    const [{ ok }] = await tx`select intern.betreiber_rate_zaehlen('betreiber_login_adresse', ${wert}) as ok`;
    if (!ok) return NEUTRAL;
    return { art: "angenommen", adresse };
  });
}

/**
 * Abgleich mit der Adressliste (Abschnitt 1) in einer eigenen, kurzen Transaktion. Läuft bei
 * jeder Login-Anfrage und im täglichen Lauf. Eine leere Liste weist die Datenbank selbst ab.
 */
export async function abgleichen(sql: Sql, adressen: string[], im: typeof imBetreiberzugang = imBetreiberzugang) {
  const [{ entfernt }] = await im(sql, (tx) => tx`select intern.betreiber_abgleichen(${adressen}) as entfernt`);
  return Number(entfernt);
}

/**
 * Login anfordern, zweiter Teil nach der Antwort: Abgleich, dann Link anlegen, wenn die Adresse
 * in der Liste steht. Die Mail geht an die gespeicherte Adresse.
 */
export async function loginLinkAnlegen(d: BetriebsAbhaengigkeiten, adresse: string): Promise<Mail | null> {
  // Gespeichert und angeschrieben wird die Adresse aus der Liste, nicht die Schreibweise der Eingabe.
  const eintrag = d.adressen.find((a) => a === adresse.toLowerCase());
  if (istGesperrt(d.umgebung) || !eintrag) return null;
  await abgleichen(d.sql, d.adressen);
  const token = neuesToken();
  const zeile = await imBetreiberzugang(d.sql, async (tx) => {
    const [z] = await tx`
      select * from intern.betreiber_login_anfordern(
        ${eintrag}, ${d.adressen}, ${betreiberLinkPruefwert(d.betreiberSchluessel, token)})`;
    return z;
  });
  if (!zeile) return null;
  return baueBetreiberLoginMail(zeile.mail as string, d.basisUrl, token, zeile.gueltig_minuten as number);
}

export type EinloeseErgebnis =
  | { art: "vorsitzung"; vorsitzungToken: string; laeuftAb: Date }
  | { art: "ungueltig" }
  | { art: "abgelehnt" }
  | { art: "gesperrt" };

/** Link einlösen: genau einmal, danach eine Vorsitzung, die nur den Code erlaubt. */
export async function linkEinloesen(
  d: BetriebsAbhaengigkeiten,
  e: { token: unknown; origin: string | null },
): Promise<EinloeseErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return { art: "abgelehnt" };
  if (!istTokenForm(e.token)) return { art: "ungueltig" };
  const vorsitzungToken = neuesToken();
  const zeile = await imBetreiberzugang(d.sql, async (tx) => {
    const [z] = await tx`
      select * from intern.betreiber_link_einloesen(
        ${betreiberLinkPruefwert(d.betreiberSchluessel, e.token as string)},
        ${betreiberSitzungPruefwert(d.betreiberSchluessel, vorsitzungToken)},
        ${d.adressen})`;
    return z;
  });
  if (!zeile) return { art: "ungueltig" };
  return { art: "vorsitzung", vorsitzungToken, laeuftAb: zeile.laeuft_ab as Date };
}

interface VorsitzungsSchluessel {
  betreiberId: string;
  einrichtung: boolean;
  chiffrat: string | null;
  chiffratPruefwert: string | null;
  letzterZeitschritt: number | null;
}

/**
 * Chiffrat der Vorsitzung holen. Ist noch kein TOTP-Schlüssel eingerichtet und liegt an der
 * Vorsitzung noch kein vorläufiger, wird ein neuer erzeugt, verschlüsselt und abgelegt. Die
 * Kennung des Betreibers für das AAD liefert der erste Aufruf.
 */
async function vorsitzungsSchluessel(
  d: BetriebsAbhaengigkeiten,
  vorsitzungToken: string,
): Promise<VorsitzungsSchluessel | null> {
  const pruefwert = betreiberSitzungPruefwert(d.betreiberSchluessel, vorsitzungToken);
  const lies = (neu: string | null) =>
    imBetreiberzugang(d.sql, async (tx) => {
      const [z] = await tx`select * from intern.betreiber_vorsitzung_schluessel(${pruefwert}, ${neu})`;
      return z;
    });
  let z = await lies(null);
  if (z && z.einrichtung && z.chiffrat === null) {
    z = await lies(verschluesseln(d.betreiberSchluessel.totp, z.betreiber_id as string, neuesGeheimnis()));
  }
  if (!z) return null;
  return {
    betreiberId: z.betreiber_id as string,
    einrichtung: z.einrichtung as boolean,
    chiffrat: z.chiffrat as string | null,
    chiffratPruefwert: z.chiffrat_pruefwert as string | null,
    letzterZeitschritt: z.letzter_zeitschritt === null ? null : Number(z.letzter_zeitschritt),
  };
}

export type CodeSeite =
  | { art: "code" }
  /** Einrichtung: Adresse für den QR-Code und das Geheimnis als Text. Nur mit no-store ausliefern. */
  | { art: "einrichtung"; otpauth: string; geheimnis: string }
  | { art: "nicht_entschluesselbar" };

/** Daten der Seite für den Code, oder null ohne gültige Vorsitzung. */
export async function codeSeite(
  d: BetriebsAbhaengigkeiten,
  vorsitzungToken: string | undefined,
  konto: string,
): Promise<CodeSeite | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(vorsitzungToken)) return null;
  const v = await vorsitzungsSchluessel(d, vorsitzungToken);
  if (!v || v.chiffrat === null) return null;
  if (!v.einrichtung) return { art: "code" };
  const geheimnis = entschluesseln(d.betreiberSchluessel.totp, v.betreiberId, v.chiffrat);
  if (!geheimnis) return { art: "nicht_entschluesselbar" };
  const otpauth = otpauthAdresse(geheimnis, konto);
  return { art: "einrichtung", otpauth, geheimnis: base32(geheimnis) };
}

export type CodeErgebnis =
  | { art: "angemeldet"; sitzungToken: string; laeuftAb: Date }
  | { art: "falsch" }
  | { art: "eingabe_fehler" }
  /** Nach zu vielen Fehlversuchen: Es braucht einen neuen Mail-Link. */
  | { art: "vorsitzung_beendet" }
  /** Login dieser Adresse gesperrt, bis sie zurückgesetzt wurde. */
  | { art: "gesperrt_fehlversuche" }
  | { art: "nicht_entschluesselbar" }
  /** Der Schlüssel hat sich inzwischen geändert. Die Seite lädt neu, kein Fehlversuch. */
  | { art: "veraltet" }
  | { art: "ungueltig" }
  | { art: "abgelehnt" }
  | { art: "gesperrt" };

/**
 * Code prüfen oder Einrichtung bestätigen. Die Anwendung entschlüsselt und sucht den passenden
 * Zeitschritt; die Datenbank entscheidet unter Sperren und zählt Fehlversuche. Code und
 * Geheimnis kommen nie in ein Log.
 */
export async function codePruefen(
  d: BetriebsAbhaengigkeiten,
  e: { vorsitzungToken: string | undefined; code: unknown; origin: string | null },
  jetzt: Date = new Date(),
): Promise<CodeErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return { art: "abgelehnt" };
  if (!istTokenForm(e.vorsitzungToken)) return { art: "ungueltig" };
  const code = typeof e.code === "string" ? e.code.replace(/\s/g, "") : e.code;
  if (!istCodeForm(code)) return { art: "eingabe_fehler" };

  const v = await vorsitzungsSchluessel(d, e.vorsitzungToken);
  if (!v) return { art: "ungueltig" };
  if (v.chiffrat === null || v.chiffratPruefwert === null) return { art: "veraltet" };
  const geheimnis = entschluesseln(d.betreiberSchluessel.totp, v.betreiberId, v.chiffrat);
  const schritt = geheimnis ? passenderZeitschritt(geheimnis, code, jetzt, v.letzterZeitschritt) : null;
  const ergebnis = !geheimnis ? "nicht_entschluesselbar" : schritt === null ? "falsch" : "richtig";

  const sitzungToken = neuesToken();
  const vorsitzung = betreiberSitzungPruefwert(d.betreiberSchluessel, e.vorsitzungToken);
  const sitzung = betreiberSitzungPruefwert(d.betreiberSchluessel, sitzungToken);
  const pw = v.chiffratPruefwert;
  const [z] = await imBetreiberzugang(d.sql, (tx) =>
    v.einrichtung
      ? tx`select * from intern.betreiber_einrichten(${vorsitzung}, ${pw}, ${ergebnis}, ${schritt}, ${sitzung}, ${d.adressen})`
      : tx`select * from intern.betreiber_code_pruefen(${vorsitzung}, ${pw}, ${ergebnis}, ${schritt}, ${sitzung}, ${d.adressen})`,
  );
  switch (z.ergebnis as string) {
    case "angemeldet":
      return { art: "angemeldet", sitzungToken, laeuftAb: z.laeuft_ab as Date };
    case "gesperrt":
      return { art: "gesperrt_fehlversuche" };
    case "falsch":
    case "vorsitzung_beendet":
    case "nicht_entschluesselbar":
    case "veraltet":
      return { art: z.ergebnis as "falsch" | "vorsitzung_beendet" | "nicht_entschluesselbar" | "veraltet" };
    default:
      return { art: "ungueltig" };
  }
}

export interface ProtokollEintrag {
  zeitpunkt: Date;
  handlung: string;
  betreiberId: string | null;
  objekte: string[];
}

export interface BetriebsStartseite {
  mail: string;
  sitzungLaeuftAb: Date;
  ereignisse: ProtokollEintrag[];
  /** Betriebseinstellungen zum Lesen, Name und Wert. */
  einstellungen: Record<string, number>;
  /** Zeitpunkt des letzten Laufs der Fristen, oder null, wenn es noch keinen gab. */
  letzterFristenlauf: Date | null;
  /** Freigeschaltete Aktionen für den Überblick (Plan 4b, Abschnitt 3). */
  aktionen: StartAktion[];
  /** Abgerechnete Aktionen mit der Zahl der Vereine, deren offener Betrag nicht 0 ist (Abschnitt 8). */
  offeneAuszahlungen: { id: string; titel: string; vereine: number }[];
  /** Abgerechnete Aktionen mit Verlosung, nicht ausgelost oder mit aktivem Los (Abschnitt 9). */
  verlosungen: OffeneVerlosung[];
}

export interface OffeneVerlosung {
  id: string;
  titel: string;
  ausgelost: boolean;
  auslosen_bis: string;
  frist_bis: string | null;
  /** Zahl der aktiven Lose: Gewinner, deren Preis noch nicht übergeben ist. */
  offene_plaetze: number;
}

type ProtokollZeile = { zeitpunkt: string; handlung: string; betreiber_id: string | null; objekte: string[] };

function eintrag(z: ProtokollZeile): ProtokollEintrag {
  return { zeitpunkt: new Date(z.zeitpunkt), handlung: z.handlung, betreiberId: z.betreiber_id, objekte: z.objekte };
}

/** Daten der Startseite /betrieb, oder null ohne gültige Sitzung mit zweitem Faktor. */
export async function betriebsStartseite(
  d: BetriebsAbhaengigkeiten,
  sitzungToken: string | undefined,
): Promise<BetriebsStartseite | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken)) return null;
  const daten = await imBetreiberzugang(d.sql, async (tx) => {
    const [{ seite }] = await tx`
      select intern.betreiber_startseite(
        ${betreiberSitzungPruefwert(d.betreiberSchluessel, sitzungToken)}, ${d.adressen}) as seite`;
    return seite as {
      mail: string;
      sitzung_laeuft_ab: string;
      ereignisse: ProtokollZeile[];
      einstellungen: Record<string, number>;
      letzter_fristenlauf: string | null;
      aktionen: StartAktion[];
      offene_auszahlungen: { id: string; titel: string; vereine: number }[];
      verlosungen: OffeneVerlosung[];
    } | null;
  });
  if (!daten) return null;
  return {
    mail: daten.mail,
    sitzungLaeuftAb: new Date(daten.sitzung_laeuft_ab),
    ereignisse: daten.ereignisse.map(eintrag),
    einstellungen: daten.einstellungen,
    letzterFristenlauf: daten.letzter_fristenlauf ? new Date(daten.letzter_fristenlauf) : null,
    aktionen: daten.aktionen,
    offeneAuszahlungen: daten.offene_auszahlungen,
    verlosungen: daten.verlosungen,
  };
}

/** Die jüngsten Einträge des Protokolls, oder null ohne gültige Sitzung. */
export async function protokollLesen(
  d: BetriebsAbhaengigkeiten,
  sitzungToken: string | undefined,
  anzahl = 200,
): Promise<ProtokollEintrag[] | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken)) return null;
  const zeilen = await imBetreiberzugang(d.sql, async (tx) => {
    const [{ liste }] = await tx`
      select intern.betreiber_protokoll_lesen(
        ${betreiberSitzungPruefwert(d.betreiberSchluessel, sitzungToken)}, ${d.adressen}, ${anzahl}) as liste`;
    return liste as ProtokollZeile[] | null;
  });
  return zeilen ? zeilen.map(eintrag) : null;
}

/**
 * Abmelden beendet Sitzung und Vorsitzung sofort. Ohne gültige Sitzung ist die Antwort dieselbe.
 * Auch in Produktion erlaubt, damit niemand angemeldet bleiben muss.
 */
export async function abmelden(
  d: Pick<BetriebsAbhaengigkeiten, "sql" | "betreiberSchluessel" | "basisUrl">,
  e: { tokens: Array<string | undefined>; origin: string | null },
): Promise<"abgemeldet" | "abgelehnt"> {
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  for (const token of e.tokens) {
    if (!istTokenForm(token)) continue;
    const pruefwert = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
    await imBetreiberzugang(d.sql, (tx) => tx`select intern.betreiber_abmelden(${pruefwert})`);
  }
  return "abgemeldet";
}

/** Namen und Optionen der Cookies (Abschnitt 1): eigener Name, HttpOnly, SameSite=Strict. */
export function betriebsCookie(umgebung: Umgebung, art: "vorsitzung" | "sitzung", laeuftAb?: Date) {
  const lokal = umgebung === "lokal";
  const name = art === "sitzung" ? "hometurf_betrieb" : "hometurf_betrieb_vor";
  return {
    // __Host- verlangt Secure, Path=/ und keine Domain. Lokal läuft ohne HTTPS.
    name: lokal ? name : `__Host-${name}`,
    optionen: {
      httpOnly: true,
      sameSite: "strict" as const,
      path: "/",
      secure: !lokal,
      ...(laeuftAb ? { expires: laeuftAb } : {}),
    },
  };
}
