import type { Sql } from "postgres";
import { imVereinsvorgang, imVorgang } from "@/lib/db/vereinsvorgang";
import { baueBestaetigungsmail } from "@/lib/mail/bestaetigungsmail";
import type { Mail } from "@/lib/mail/versand";
import {
  adressPruefwert,
  ipPruefwert,
  neuesToken,
  formularMarkeStand,
  ratenIp,
  ratenPruefwert,
  tokenPruefwert,
} from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { domainVon, normalisiereAdresse } from "./adresse";
import { istGesperrt } from "./sperre";
import { istWegwerfDomain } from "./wegwerf";
import { istKennung } from "./kennung";

export interface Abhaengigkeiten {
  /** Verbindung als Login-Rolle der Anwendung. */
  sql: Sql;
  schluessel: Schluessel;
  umgebung: Umgebung;
  basisUrl: string;
}

export interface AnmeldeEingabe {
  kennung: string;
  vorname: string;
  nachname: string;
  email: string;
  werbung: boolean;
  alter: boolean;
  /** Verstecktes Feld. Menschen lassen es leer [P3]. */
  falle: string;
  /** Formularmarke mit Zeitpunkt des Aufrufs und Kennung der Seite [P3]. */
  marke: string;
  ip: string | null;
}

export type Feld = "vorname" | "nachname" | "email" | "werbung" | "alter";

export type AnmeldeErgebnis =
  /** Neutral: gleich, ob gespeichert, schon dabei, begrenzt oder als Bot erkannt. */
  /** kennung: Prüfwert des Bestätigungslinks, um den Eintrag "Mail offen" nach dem Versand zu erledigen. */
  | { art: "angenommen"; mail: Mail | null; kennung?: string }
  | { art: "eingabe_fehler"; felder: Feld[] }
  | { art: "nicht_offen" }
  | { art: "gesperrt" }
  /** Echte Marke, aber zu schnell abgesendet oder zu alt (5-C): Hinweis, nichts gespeichert. */
  | { art: "zu_schnell" }
  | { art: "abgelaufen" };

const NEUTRAL: AnmeldeErgebnis = { art: "angenommen", mail: null };
const MAX_NAME = 100;
const MAX_ADRESSE = 254;

// Steuer- und unsichtbare Formatzeichen (etwa Richtungswechsel), Unicode-Kategorien Cc und Cf.
const STEUERZEICHEN = /[\p{Cc}\p{Cf}]/u;

function name(wert: string): string | null {
  const n = wert.trim().normalize("NFC");
  return n.length >= 1 && n.length <= MAX_NAME && !STEUERZEICHEN.test(n) ? n : null;
}

/**
 * Anmeldung von der Aktionsseite. Der Verein kommt aus der Kennung der Seite, nie aus einer
 * Eingabe. Zurück kommt höchstens die Bestätigungsmail, die der Aufrufer erst nach der
 * Antwort verschickt, damit alle neutralen Antworten gleich schnell sind.
 */
export async function anmelden(d: Abhaengigkeiten, e: AnmeldeEingabe): Promise<AnmeldeErgebnis> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };

  const vorname = name(e.vorname);
  const nachname = name(e.nachname);
  // Gespeichert und angeschrieben wird die Adresse in NFC. Die Datenbank prüft ihre Länge in
  // Codepunkten, deshalb hier genauso.
  const adresse = e.email.trim().normalize("NFC");
  const normalisiert = [...adresse].length <= MAX_ADRESSE ? normalisiereAdresse(adresse) : null;
  const felder: Feld[] = [];
  if (!vorname) felder.push("vorname");
  if (!nachname) felder.push("nachname");
  if (!normalisiert) felder.push("email");
  if (felder.length > 0 || !vorname || !nachname || !normalisiert) {
    return { art: "eingabe_fehler", felder };
  }

  // Form der Kennung wie in der Tabelle aktion_je_verein. Alles andere gibt es nicht.
  // Server Actions lassen sich direkt mit beliebigen Werten aufrufen, nicht nur mit Text.
  if (!istKennung(e.kennung)) return { art: "nicht_offen" };

  const seite = await imVorgang(d.sql, async (tx) => {
    const [treffer] = await tx`select * from intern.aktionsseite(${e.kennung})`;
    const [zeiten] = await tx`select * from intern.formular_zeiten()`;
    return { treffer, zeiten };
  });
  if (!seite.treffer) return { art: "nicht_offen" };

  // Gegen Bots: Falle, Mindestzeit und Höchstalter der Marke. Ohne Betriebseinstellung wird
  // nichts angenommen.
  if (e.falle !== "" || !seite.zeiten) return NEUTRAL;
  const zeiten = {
    mindestSekunden: seite.zeiten.mindest_sekunden as number,
    hoechstalterMinuten: seite.zeiten.hoechstalter_minuten as number,
  };
  // Bei echter Signatur ein offener Hinweis: Menschen sollen merken, dass nichts passiert ist.
  // Ein Bot kann so die Mindestzeit ausprobieren. Das ist bewusst in Kauf genommen (Plan 5-C),
  // Falle, Ratenbegrenzung und Bestätigung per Mail bleiben.
  const marke = formularMarkeStand(d.schluessel, e.marke, e.kennung, zeiten, new Date());
  if (marke === "zu_schnell" || marke === "abgelaufen") return { art: marke };
  if (marke !== "gueltig") return NEUTRAL;

  // Pflichtangaben der Aktion vor der Ratenbegrenzung, damit ein Fehler beim Ausfüllen kein
  // Kontingent verbraucht. Die Datenbank prüft sie in intern.anmelden noch einmal.
  const fehlend: Feld[] = [];
  if (seite.treffer.werbung_pflicht && !e.werbung) fehlend.push("werbung");
  if (seite.treffer.altersabfrage && !e.alter) fehlend.push("alter");
  if (fehlend.length > 0) return { art: "eingabe_fehler", felder: fehlend };

  // Ratenbegrenzung je IP und je Adresse, nur über Prüfwerte [P10]. Anfragen ohne erkennbare
  // IP teilen sich einen Zähler, damit eine fehlende IP die Grenze nicht aufhebt.
  const erlaubt = await imVorgang(d.sql, async (tx) => {
    const ip = ratenPruefwert(d.schluessel, "ip", ratenIp(e.ip));
    const [{ ok: ipOk }] = await tx`select intern.rate_zaehlen('ip', ${ip}) as ok`;
    if (!ipOk) return false;
    const wert = ratenPruefwert(d.schluessel, "adresse", normalisiert);
    const [{ ok }] = await tx`select intern.rate_zaehlen('adresse', ${wert}) as ok`;
    return ok as boolean;
  });
  if (!erlaubt) return NEUTRAL;

  const links = { bestaetigen: neuesToken(), abmelden: neuesToken(), loeschen: neuesToken() };
  const domain = domainVon(normalisiert);
  const vereinId: string = seite.treffer.verein_id;

  const ergebnis = await imVereinsvorgang(d.sql, vereinId, async (tx) => {
    // Prüfwert der Adresse für die Einwilligungs-Ereignisse. Er bleibt als Nachweis, wenn der
    // Fan gelöscht wird [P6].
    const [{ aktion_id: aktionId }] = await tx`
      select av.aktion_id from aktion_je_verein av where av.id = ${seite.treffer.aktion_je_verein_id}`;
    const [{ ergebnis: art }] = await tx`
      select intern.anmelden(
        ${seite.treffer.aktion_je_verein_id}, ${vorname}, ${nachname}, ${adresse}, ${normalisiert},
        ${e.werbung}, ${e.alter},
        ${domain}, ${istWegwerfDomain(domain)},
        ${e.ip === null ? null : ipPruefwert(d.schluessel, e.ip)},
        ${tokenPruefwert(d.schluessel, links.bestaetigen)},
        ${tokenPruefwert(d.schluessel, links.abmelden)},
        ${tokenPruefwert(d.schluessel, links.loeschen)},
        ${adressPruefwert(d.schluessel, aktionId, normalisiert)}
      ) as ergebnis`;
    // Die Daten für die Mail werden bei jedem Ergebnis gelesen, damit alle neutralen Antworten
    // gleich lange dauern und niemand an der Antwortzeit eine fremde Teilnahme erkennt.
    // Die Mail geht an die Adresse am neuen Link (abweichende Schreibweise bei einem noch
    // unbestätigten Fan), sonst an die Adresse des Fans.
    const [daten] = await tx`
      select v.name as verein, s.name as sponsor, a.titel as aktion,
             coalesce(
               (select l.email_neu from link_token l
                where l.pruefwert = ${tokenPruefwert(d.schluessel, links.bestaetigen)}),
               (select f.email from fan f
                where f.verein_id = av.verein_id and f.email_normalisiert = ${normalisiert})
             ) as an
      from aktion_je_verein av
      join verein v on v.id = av.verein_id
      join aktion a on a.id = av.aktion_id
      join sponsor s on s.id = a.sponsor_id
      where av.id = ${seite.treffer.aktion_je_verein_id}`;
    // Die Mail nennt genau die Einwilligungen, die zu diesem Bestätigungslink gespeichert sind.
    const arten = await tx`
      select distinct t.art
      from einwilligung_ereignis e
      join link_token l on l.id = e.link_token_id
      join einwilligungstext t on t.id = e.einwilligungstext_id
      where l.pruefwert = ${tokenPruefwert(d.schluessel, links.bestaetigen)} and e.art = 'erteilt'`;
    const erteilt = new Set(arten.map((z) => z.art as string));
    if (art !== "mail" || !daten?.an) return { art: art as string, daten: null };
    return {
      art: art as string,
      daten: {
        verein: daten.verein as string,
        sponsor: daten.sponsor as string,
        aktion: daten.aktion as string,
        an: daten.an as string,
        einwilligungen: { werbung: erteilt.has("werbung"), verlosung: erteilt.has("verlosung") },
      },
    };
  });

  switch (ergebnis.art) {
    case "mail":
      // Sollte nie vorkommen: Die Datenbank meldet eine Mail, aber es fehlt die Adresse.
      if (!ergebnis.daten) return NEUTRAL;
      return {
        art: "angenommen",
        kennung: tokenPruefwert(d.schluessel, links.bestaetigen),
        mail: baueBestaetigungsmail({
          an: ergebnis.daten.an,
          verein: ergebnis.daten.verein,
          sponsor: ergebnis.daten.sponsor,
          aktion: ergebnis.daten.aktion,
          basisUrl: d.basisUrl,
          links,
          einwilligungen: ergebnis.daten.einwilligungen,
          angemeldetAls: { vorname, nachname },
        }),
      };
    case "still":
      return NEUTRAL;
    case "werbung_fehlt":
      return { art: "eingabe_fehler", felder: ["werbung"] };
    case "alter_fehlt":
      return { art: "eingabe_fehler", felder: ["alter"] };
    default:
      return { art: "nicht_offen" };
  }
}
