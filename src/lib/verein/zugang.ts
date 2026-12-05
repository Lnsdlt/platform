import type { Sql } from "postgres";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { baueLoginMail } from "@/lib/mail/vereinsmail";
import type { Mail } from "@/lib/mail/versand";
import {
  istTokenForm,
  neuesToken,
  pruefeFormularMarke,
  ratenIp,
  ratenPruefwert,
  sitzungPruefwert,
  vereinLinkPruefwert,
} from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import type { AnsprechpersonAuskunft } from "@/lib/verein/ansprechperson";

// Zugang der Vereine (Plan 3, Abschnitt 1): Login per Link aus einer Mail, Sitzung, Abmelden.
// Alles läuft als verein_zugang über die freigegebenen Funktionen in intern.

export interface VereinsAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  /** SITZUNG_SCHLUESSEL: Prüfwerte der Vereinslinks und Sitzungen. */
  sitzungSchluessel: string;
  umgebung: Umgebung;
  /** Geprüfte Herkunft aus APP_BASIS_URL, ohne Pfad. */
  basisUrl: string;
}

/**
 * Kennung in der Formularmarke der Seite /verein/anmelden. Mit "/" kann sie keine Kennung
 * einer Aktionsseite sein, und sie unterscheidet sich von der Auskunftsseite.
 */
export const LOGIN_KENNUNG = "/verein/anmelden";

/**
 * Herkunftsprüfung jeder Aktion des Vereins (Plan 3, Abschnitt 1, CSRF). Next.js lässt
 * Anfragen ohne Origin-Kopf durch, hier wird dann abgelehnt. Erlaubt ist nur genau die
 * Herkunft aus APP_BASIS_URL.
 */
export function herkunftErlaubt(origin: string | null | undefined, basisUrl: string): boolean {
  return typeof origin === "string" && origin === basisUrl;
}

const MAX_ADRESSE = 254;

/** Grobe Form einer Adresse: eine Zeile ohne Leer- und Steuerzeichen, mit "@" nicht vorne. */
function adresseInForm(wert: string): boolean {
  return (
    [...wert].length >= 3 && [...wert].length <= MAX_ADRESSE && wert.indexOf("@") > 0 && !/[\s\p{Cc}\p{Cf}]/u.test(wert)
  );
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
 * Login anfordern, erster Teil: Prüfungen und Ratenbegrenzung vor der Antwort. Ob die Adresse
 * bekannt ist, wird hier nicht nachgesehen. Das macht loginLinkAnlegen erst nach der Antwort,
 * damit die Antwortzeit nichts verrät.
 */
export async function loginAnfordern(d: VereinsAbhaengigkeiten, e: LoginEingabe): Promise<LoginErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return { art: "abgelehnt" };
  if (typeof e.email !== "string") return { art: "eingabe_fehler" };
  const adresse = e.email.trim().normalize("NFC");
  if (!adresseInForm(adresse)) return { art: "eingabe_fehler" };

  return imVereinszugang(d.sql, async (tx) => {
    const [zeiten] = await tx`select * from intern.formular_zeiten()`;
    if (e.falle !== "" || typeof e.marke !== "string" || !zeiten) return NEUTRAL;
    const fenster = {
      mindestSekunden: zeiten.mindest_sekunden as number,
      hoechstalterMinuten: zeiten.hoechstalter_minuten as number,
    };
    if (!pruefeFormularMarke(d.schluessel, e.marke, LOGIN_KENNUNG, fenster, new Date())) return NEUTRAL;

    // Eigene Zähler, getrennt von denen der Fans (Plan 3, Abschnitt 1).
    const ip = ratenPruefwert(d.schluessel, "verein_login_ip", ratenIp(e.ip));
    const [{ ok: ipOk }] = await tx`select intern.rate_zaehlen('verein_login_ip', ${ip}) as ok`;
    if (!ipOk) return NEUTRAL;
    const wert = ratenPruefwert(d.schluessel, "verein_login_adresse", adresse.toLowerCase());
    const [{ ok }] = await tx`select intern.rate_zaehlen('verein_login_adresse', ${wert}) as ok`;
    if (!ok) return NEUTRAL;
    return { art: "angenommen", adresse };
  });
}

/**
 * Login anfordern, zweiter Teil nach der Antwort: Link anlegen, wenn eine aktive
 * Ansprechperson genau diese Adresse hat. Die Mail geht an die gespeicherte Adresse.
 */
export async function loginLinkAnlegen(d: VereinsAbhaengigkeiten, adresse: string): Promise<Mail | null> {
  if (istGesperrt(d.umgebung)) return null;
  const token = neuesToken();
  const pruefwert = vereinLinkPruefwert(d.sitzungSchluessel, token);
  const zeile = await imVereinszugang(d.sql, async (tx) => {
    const [z] = await tx`select * from intern.verein_login_anfordern(${adresse}, ${pruefwert})`;
    return z;
  });
  if (!zeile) return null;
  return baueLoginMail(zeile.email as string, d.basisUrl, token, zeile.gueltig_minuten as number);
}

export type EinloeseErgebnis =
  | { art: "angemeldet"; sitzungToken: string; laeuftAb: Date }
  | { art: "ungueltig" }
  | { art: "abgelehnt" }
  | { art: "gesperrt" };

/** Link einlösen: genau einmal, danach eine neue Sitzung mit festem Ablauf. */
export async function linkEinloesen(
  d: VereinsAbhaengigkeiten,
  e: { token: unknown; origin: string | null },
): Promise<EinloeseErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return { art: "abgelehnt" };
  if (!istTokenForm(e.token)) return { art: "ungueltig" };
  const sitzungToken = neuesToken();
  const laeuftAb = await imVereinszugang(d.sql, async (tx) => {
    const [{ ablauf }] = await tx`
      select intern.verein_link_einloesen(
        ${vereinLinkPruefwert(d.sitzungSchluessel, e.token as string)},
        ${sitzungPruefwert(d.sitzungSchluessel, sitzungToken)}
      ) as ablauf`;
    return ablauf as Date | null;
  });
  if (!laeuftAb) return { art: "ungueltig" };
  return { art: "angemeldet", sitzungToken, laeuftAb };
}

export interface VereinsBereich {
  verein: string;
  ansprechperson: { vorname: string; nachname: string; email: string };
  sitzungLaeuftAb: Date;
  datenschutzhinweis: { version: number; text: string } | null;
  /** Geltendes Wappen ohne Bild; das Bild liefert die Route /verein/wappen/<pruefsumme>. */
  wappen: { pruefsumme: string; breite: number; hoehe: number; hochgeladenAm: Date } | null;
  /** Geltende Hauptfarbe mit der berechneten Schriftfarbe. */
  farbe: { farbe: string; schriftfarbe: "schwarz" | "weiss"; gesetztAm: Date } | null;
}

/** Daten der Startseite /verein, oder null ohne gültige Sitzung. */
export async function vereinsBereich(
  d: VereinsAbhaengigkeiten,
  sitzungToken: string | undefined,
): Promise<VereinsBereich | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken)) return null;
  const daten = await imVereinszugang(d.sql, async (tx) => {
    const [{ bereich }] = await tx`
      select intern.verein_bereich(${sitzungPruefwert(d.sitzungSchluessel, sitzungToken)}) as bereich`;
    return bereich as {
      verein: string;
      ansprechperson: VereinsBereich["ansprechperson"];
      sitzung_laeuft_ab: string;
      datenschutzhinweis: VereinsBereich["datenschutzhinweis"];
      wappen: { pruefsumme: string; breite: number; hoehe: number; hochgeladen_am: string } | null;
      farbe: { farbe: string; schriftfarbe: "schwarz" | "weiss"; gesetzt_am: string } | null;
    } | null;
  });
  if (!daten) return null;
  return {
    verein: daten.verein,
    ansprechperson: daten.ansprechperson,
    sitzungLaeuftAb: new Date(daten.sitzung_laeuft_ab),
    datenschutzhinweis: daten.datenschutzhinweis,
    wappen: daten.wappen && {
      pruefsumme: daten.wappen.pruefsumme,
      breite: daten.wappen.breite,
      hoehe: daten.wappen.hoehe,
      hochgeladenAm: new Date(daten.wappen.hochgeladen_am),
    },
    farbe: daten.farbe && {
      farbe: daten.farbe.farbe,
      schriftfarbe: daten.farbe.schriftfarbe,
      gesetztAm: new Date(daten.farbe.gesetzt_am),
    },
  };
}

/**
 * Auskunft an die angemeldete Ansprechperson (Plan 3, Abschnitt 8, H5): alles, was zu ihr
 * gespeichert ist, nur ihre eigenen Daten. Null ohne gültige Sitzung.
 */
export async function vereinsAuskunft(
  d: VereinsAbhaengigkeiten,
  sitzungToken: string | undefined,
): Promise<AnsprechpersonAuskunft | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken)) return null;
  return imVereinszugang(d.sql, async (tx) => {
    const [{ auskunft }] = await tx`
      select intern.verein_auskunft(${sitzungPruefwert(d.sitzungSchluessel, sitzungToken)}) as auskunft`;
    return (auskunft as AnsprechpersonAuskunft | null) ?? null;
  });
}

export type AbmeldeErgebnis = "abgemeldet" | "abgelehnt";

/**
 * Abmelden beendet die Sitzung sofort. Ohne gültige Sitzung ist die Antwort dieselbe, der
 * Cookie wird in jedem Fall gelöscht. Auch in Produktion erlaubt, damit niemand angemeldet
 * bleiben muss.
 */
export async function abmelden(
  d: VereinsAbhaengigkeiten,
  e: { sitzungToken: string | undefined; origin: string | null },
): Promise<AbmeldeErgebnis> {
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  if (istTokenForm(e.sitzungToken)) {
    const pruefwert = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);
    await imVereinszugang(d.sql, (tx) => tx`select intern.verein_abmelden(${pruefwert})`);
  }
  return "abgemeldet";
}

/** Name und Optionen des Sitzungs-Cookies (Plan 3, Abschnitt 1). */
export function sitzungsCookie(umgebung: Umgebung, laeuftAb?: Date) {
  const lokal = umgebung === "lokal";
  return {
    // __Host- verlangt Secure, Path=/ und keine Domain. Lokal läuft ohne HTTPS.
    name: lokal ? "hometurf_verein" : "__Host-hometurf_verein",
    optionen: {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      secure: !lokal,
      ...(laeuftAb ? { expires: laeuftAb } : {}),
    },
  };
}
