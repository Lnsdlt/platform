import type { Sql } from "postgres";
import { verlosungstextFuellen } from "@/lib/aktion/verlosungstext";
import { kampagnentyp } from "@/kampagnentypen";
import { geldJeTeilnahme } from "@/kampagnentypen/geld-je-teilnahme";
import type { Aktionsseite } from "@/lib/aktion/aktionsseite";
import type { StandDanach } from "@/lib/aktion/nach-bestaetigung";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { personenname } from "@/lib/betrieb/freigabe";
import { herkunftErlaubt, sponsorLinkPruefwert } from "@/lib/betrieb/zugang";
import { imZugang, SPONSORROLLE } from "@/lib/db/vereinsvorgang";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import { KonfigurationsFehler } from "@/lib/konfiguration";
import { baueBestaetigungsmail } from "@/lib/mail/bestaetigungsmail";
import { aushangErzeugen, bildErzeugen } from "@/lib/material/bilder";
import { materialAufbereiten, type MaterialRoh } from "@/lib/material/paket";
import { KANAL_NAME, TONLAGEN, type Kanal, type Tonlage } from "@/lib/material/texte";
import { istTokenForm, ratenIp, ratenPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { BetreiberSchluessel, Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";

// Freigabeseite für den Sponsor (Plan 4a, Abschnitt 5). Die Rolle sponsor_zugang führt Vorschau
// und Freigeben aus, das Token aus dem Link ist der einzige Ausweis. Jeder Aufruf prüft Sperre,
// Herkunft und Ratenbegrenzung je IP. Die Vorschau rendert dieselben Bausteine wie Aktionsseite,
// Bestätigung, Bestätigungsmail und Material, nur mit Musterdaten. Namen kommen nie in ein Log.

export interface SponsorAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  betreiberSchluessel: BetreiberSchluessel;
  umgebung: Umgebung;
  basisUrl: string;
}

export interface SponsorEingabe {
  token: unknown;
  origin: string | null;
  ip: string | null;
}

/** Kennung für Link und QR-Code der Vorschau. Die Datenbank vergibt sie nie an einen Verein. */
export const MUSTER_KENNUNG = "muster-vorschau";
export const MUSTER_VEREIN = "Musterverein";
/** Erfundene Zahl der Teilnahmen in der Vorschau. Vor der Freigabe gibt es keine echten. */
export const MUSTER_TEILNAHMEN = 12;

export type SponsorAblehnung = "gesperrt" | "abgelehnt" | "zu_viele" | "ungueltig";

export interface SponsorVorschau {
  /** Prüfwert des gezeigten Stands. Das Formular sendet ihn beim Freigeben mit. */
  stand: string;
  gueltigBis: Date;
  titel: string;
  sponsor: string;
  eckdaten: { name: string; wert: string }[];
  /** Die laufende Aktionsseite mit dem Musterverein. */
  seite: Extract<Aktionsseite, { art: "laeuft" }>;
  /** Die Seite nach der Bestätigung. */
  danach: StandDanach;
  /** Die Bestätigungsmail mit Musterwerten. */
  mail: { absender: string; betreff: string; text: string };
  /** Alle Vorlagen je Kanal und Tonlage mit eingesetzten Werten und der Kennzeichnung. */
  kanaele: { kanal: Kanal; name: string; texte: { tonlage: Tonlage; version: number; text: string }[] }[];
  /** Aushang je Tonlage und Bild als Daten-URL. Das Token steht nie in einer Bild-URL. */
  bilder: { aushang: { tonlage: Tonlage; datenUrl: string }[]; bild: string };
  hinweis: { version: number; text: string };
}

interface VorschauRoh {
  pruefwert: string;
  gueltig_bis: string;
  aktion: {
    titel: string;
    kampagnentyp: string;
    beginn: string;
    ende: string;
    nachfrist_stunden: number;
    frist_unbestaetigt_tage: number;
    hoechstzahl_vereine: number;
    werbe_einwilligung: "pflicht" | "kuer";
    mindestalter: number | null;
    verlosung: boolean;
    verlosung_an_werbung_gekoppelt: boolean;
    verlosung_preis: string | null;
    verlosung_gewinner: number | null;
    verlosung_antwort_tage: number | null;
  };
  sponsor: string;
  typ: { betrag_cent: number; obergrenze_cent: number } | null;
  texte: { datenschutz: string; werbung: string; verlosung: string | null };
  vorlagen: { id: string; kanal: Kanal; tonlage: Tonlage; version: number; rahmentext: string }[];
  kennzeichnungen: { kanal: Kanal; version: number; text: string }[];
  hinweis: { version: number; text: string };
}

const DATUM = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function zeit(d: Date): string {
  return `${DATUM.format(d)} Uhr`;
}

function datenUrl(png: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}

/**
 * Sperre, Herkunft und Ratenbegrenzung je IP. Jeder Aufruf zählt, auch mit falschem Token.
 * Ergebnis: Prüfwert des Tokens für den jeweiligen Zweck, sonst die Ablehnung.
 */
export async function vorpruefen(
  d: SponsorAbhaengigkeiten,
  e: SponsorEingabe,
  pruefwert: (s: BetreiberSchluessel, token: string) => string,
): Promise<SponsorAblehnung | string> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  const ip = ratenPruefwert(d.schluessel, "sponsor_ip", ratenIp(e.ip));
  // Eigene Transaktion: Die Zählung bleibt, auch wenn danach etwas scheitert.
  const ok = await imZugang(d.sql, SPONSORROLLE, async (tx) => {
    const [{ ok }] = await tx`select intern.sponsor_rate_zaehlen(${ip}) as ok`;
    return ok as boolean;
  });
  if (!ok) return "zu_viele";
  if (!istTokenForm(e.token)) return "ungueltig";
  return pruefwert(d.betreiberSchluessel, e.token);
}

/** Baut die Vorschau aus den Rohdaten der Datenbank. */
async function vorschauAufbereiten(roh: VorschauRoh, basisUrl: string): Promise<SponsorVorschau> {
  const typ = kampagnentyp(roh.aktion.kampagnentyp);
  // Bisher gibt es nur diesen Typ. Ein zweiter bringt eigene Eckdaten und einen eigenen Stand.
  if (typ !== geldJeTeilnahme) throw new KonfigurationsFehler("Kampagnentyp ohne Vorschau.");
  const einstellungen = typ.einstellungenPruefen({
    betragCent: roh.typ?.betrag_cent,
    obergrenzeCent: roh.typ?.obergrenze_cent,
  });
  const a = roh.aktion;
  const beginn = new Date(a.beginn);
  const ende = new Date(a.ende);
  const kopf = { titel: a.titel, sponsor: roh.sponsor, verein: MUSTER_VEREIN };
  const verlosung = a.verlosung ? { anWerbungGekoppelt: a.verlosung_an_werbung_gekoppelt } : null;

  const eckdaten = [
    { name: "Titel", wert: a.titel },
    { name: "Sponsor", wert: roh.sponsor },
    { name: "Beginn", wert: zeit(beginn) },
    { name: "Ende", wert: zeit(ende) },
    ...typ.eckdaten(einstellungen, a.hoechstzahl_vereine),
    {
      name: "Nachfrist",
      wert: `${a.nachfrist_stunden} Stunden nach dem Ende zählen Bestätigungen noch`,
    },
    {
      name: "Gültigkeit der Bestätigungslinks",
      wert: `${a.frist_unbestaetigt_tage} Tage, danach werden unbestätigte Anmeldungen gelöscht`,
    },
    { name: "Werbe-Einwilligung", wert: a.werbe_einwilligung === "pflicht" ? "Pflicht für die Teilnahme" : "freiwillig" },
    { name: "Altersabfrage", wert: a.mindestalter === null ? "nein" : `ja, ab ${a.mindestalter} Jahren` },
    {
      name: "Verlosung unter den Teilnehmern",
      wert: a.verlosung ? (a.verlosung_an_werbung_gekoppelt ? "ja, an die Werbe-Einwilligung gekoppelt" : "ja") : "nein",
    },
    // Stehen in den Teilnahmebedingungen und gehören zum freigegebenen Stand (Plan 4b, H2).
    ...(a.verlosung
      ? [
          { name: "Preis der Verlosung", wert: a.verlosung_preis! },
          { name: "Zahl der Gewinner", wert: String(a.verlosung_gewinner) },
          { name: "Antwortfrist der Gewinner", wert: `${a.verlosung_antwort_tage} Tage nach der Benachrichtigung` },
        ]
      : []),
  ];
  const texte = {
    ...roh.texte,
    verlosung:
      a.verlosung && roh.texte.verlosung !== null
        ? verlosungstextFuellen(roh.texte.verlosung, {
            sponsor: roh.sponsor,
            preis: a.verlosung_preis!,
            gewinner: a.verlosung_gewinner!,
            antwortTage: a.verlosung_antwort_tage!,
            beginn,
            ende,
            bestaetigtBis: new Date(ende.getTime() + a.nachfrist_stunden * 3_600_000),
          })
        : null,
  };

  const seite: SponsorVorschau["seite"] = {
    art: "laeuft",
    kopf,
    stand: typ.stand(einstellungen, MUSTER_TEILNAHMEN),
    ende,
    formular: {
      werbungPflicht: a.werbe_einwilligung === "pflicht",
      mindestalter: a.mindestalter,
      verlosung,
      texte,
      // Das Musterformular sendet nichts ab, braucht also keine Marke.
      marke: "",
    },
  };
  const danach: StandDanach = {
    kennung: MUSTER_KENNUNG,
    kopf,
    stand: typ.stand(einstellungen, MUSTER_TEILNAHMEN + 1),
    offen: true,
    zaehltNochBis: null,
  };
  const mail = baueBestaetigungsmail({
    an: "fan@beispiel.invalid",
    verein: MUSTER_VEREIN,
    sponsor: roh.sponsor,
    aktion: a.titel,
    basisUrl,
    links: { bestaetigen: "muster", abmelden: "muster", loeschen: "muster" },
    einwilligungen: { werbung: true, verlosung: a.verlosung },
    angemeldetAls: { vorname: "Erika", nachname: "Muster" },
  });

  const materialRoh: MaterialRoh = {
    aktion_je_verein_id: "00000000-0000-4000-8000-000000000000",
    kennung: MUSTER_KENNUNG,
    verein: MUSTER_VEREIN,
    sponsor: roh.sponsor,
    titel: a.titel,
    kampagnentyp: a.kampagnentyp,
    status: "entwurf",
    beginn: a.beginn,
    ende: a.ende,
    jetzt: new Date().toISOString(),
    zugesagt: true,
    vorgemerkt: false,
    zurueckgezogen: false,
    einstellungen,
    wappen: null,
    farbe: null,
    vorlagen: roh.vorlagen,
    kennzeichnungen: roh.kennzeichnungen,
    freigaben: [],
    ki_vorschlaege: [],
    ki_aufrufe: { verbraucht: 0, grenze: 0 },
  };
  const paket = materialAufbereiten(materialRoh, basisUrl);
  if (paket === "keine_zusage") throw new Error("Das Musterpaket hat immer eine Zusage.");
  const kanaele = paket.kanaele.map((k) => ({
    kanal: k.kanal,
    name: KANAL_NAME[k.kanal],
    texte: k.vorschlaege.map((v) => ({ tonlage: v.tonlage, version: v.version, text: v.text })),
  }));
  const aushang = await Promise.all(
    TONLAGEN.filter((t) => paket.kanaele.find((k) => k.kanal === "aushang")!.vorschlaege.some((v) => v.tonlage === t)).map(
      async (tonlage) => ({ tonlage, datenUrl: datenUrl((await aushangErzeugen(paket, null, { tonlage })).png) }),
    ),
  );
  const bild = datenUrl((await bildErzeugen(paket, null)).png);

  return {
    stand: roh.pruefwert,
    gueltigBis: new Date(roh.gueltig_bis),
    titel: a.titel,
    sponsor: roh.sponsor,
    eckdaten,
    seite,
    danach,
    mail: { absender: mail.absenderName, betreff: mail.betreff, text: mail.text },
    kanaele,
    bilder: { aushang, bild },
    hinweis: roh.hinweis,
  };
}

/** Vorschau zum Link. Das Ansehen verbraucht den Link nicht. */
export async function vorschauLaden(
  d: SponsorAbhaengigkeiten,
  e: SponsorEingabe,
): Promise<{ art: "vorschau"; vorschau: SponsorVorschau } | { art: SponsorAblehnung }> {
  const pw = await vorpruefen(d, e, sponsorLinkPruefwert);
  if (pw === "gesperrt" || pw === "abgelehnt" || pw === "zu_viele" || pw === "ungueltig") return { art: pw };
  const roh = await imZugang(d.sql, SPONSORROLLE, async (tx) => {
    const [{ x }] = await tx`
      select intern.sponsor_vorschau(${pw}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`;
    return x as VorschauRoh | null;
  });
  if (!roh) return { art: "ungueltig" };
  return { art: "vorschau", vorschau: await vorschauAufbereiten(roh, d.basisUrl) };
}

export type FreigabeAntwort = "freigegeben" | "eingabe_fehler" | "stand_geaendert" | SponsorAblehnung;

const STAND_FORM = /^[0-9a-f]{64}$/;

/** Gibt den gezeigten Stand frei. Der Name wird geprüft wie beim Anfragen. */
export async function standFreigeben(
  d: SponsorAbhaengigkeiten,
  e: SponsorEingabe & { name: unknown; stand: unknown },
): Promise<FreigabeAntwort> {
  const pw = await vorpruefen(d, e, sponsorLinkPruefwert);
  if (pw === "gesperrt" || pw === "abgelehnt" || pw === "zu_viele" || pw === "ungueltig") return pw;
  const name = personenname(e.name);
  if (!name || typeof e.stand !== "string" || !STAND_FORM.test(e.stand)) return "eingabe_fehler";
  const stand = e.stand;
  try {
    await imZugang(d.sql, SPONSORROLLE, async (tx) => {
      await tx`
        select intern.sponsor_freigeben(${pw}, ${name}, ${stand}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG})`;
    });
  } catch (fehler) {
    const code = String((fehler as { code?: unknown })?.code ?? "");
    if (code === "HTF21" || code === "HTF15") return "ungueltig";
    if (code === "HTF22") return "stand_geaendert";
    if (code === "23514") return "eingabe_fehler";
    throw fehler;
  }
  return "freigegeben";
}
