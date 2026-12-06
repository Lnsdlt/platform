import type { Kanal } from "@/lib/material/texte";
import { unerlaubteZeichen } from "@/lib/material/zeichen";

// Prüfung jedes KI-Vorschlags, bevor ihn der Verein sieht (Plan 3, Abschnitt 6). Die Fakten setzt
// immer der Code ein. Deshalb darf der Rahmen außer den Platzhaltern keine Zahlen, Beträge,
// Daten, Links, Mailadressen und #-Begriffe enthalten. Fällt die Prüfung durch, kommt die Vorlage.
// Die Prüfung ist eine Liste von Verboten und damit nie vollständig. Die letzte Sicherung ist die
// Freigabe durch die Ansprechperson (Plan 3, Abschnitt 6).

/** Höchstlänge des Rahmentexts je Kanal, in Zeichen, mit Platzhaltern. */
export const HOECHSTLAENGE: Record<Kanal, number> = { whatsapp: 600, instagram: 500, aushang: 400 };

export type PruefGrund = "leer" | "laenge" | "platzhalter" | "verboten" | "zeichen";

export type PruefErgebnis = { ok: true; rahmentext: string } | { ok: false; grund: PruefGrund };

const PLATZHALTER = /\{([^{}]*)\}/g;

/**
 * Verbotene Wörter, jeweils als Wortanfang (W) oder als Bestandteil irgendwo im Wort (B). Auch ohne
 * Ziffern könnte die KI so Fakten erfinden, die nach Q3 nur der Code einsetzt: Zahlen, Mengen,
 * Daten, Fristen, Gewinne. Die Listen sind bewusst grob. Ein Treffer in einem harmlosen Wort führt
 * nur zur Vorlage zurück; das ist der sichere Fall.
 */
const WORTANFANG = [
  // Monate, Wochentage und Tageszeiten als Wortanfang: auch „Freitagabend“, „Märzwoche“
  "januar",
  "jänner",
  "februar",
  "märz",
  "april",
  "august",
  "september",
  "oktober",
  "november",
  "dezember",
  "montag",
  "dienstag",
  "mittwoch",
  "donnerstag",
  "freitag",
  "samstag",
  "sonnabend",
  "sonntag",
  "heute",
  "morgen",
  "übermorgen",
  "gestern",
  "mitternacht",
  "mittag",
  // Zahlwörter und Ordinalzahlen als Wortanfang: „zweite“, „dritten“, „elfmal“
  "drei",
  "fünf",
  "sechs",
  "sieben",
  "siebt",
  "neun",
  "zwölf",
  "dritt",
  "letzte",
  "hälfte",
  "einmalig",
  // Beträge
  "prozent",
  "fünfer",
  "zehner",
  "zwanziger",
  "fuffi",
];

/**
 * Nur als ganzes Wort, weil die Wortanfänge zu viele harmlose Wörter träfen: „eure“, „Europa“,
 * „Achtung“, „Elfmeter“, „Halbzeit“, „Doppelpass“, „Mailbox“, „gewinnen“, „Junioren“, „erstellen“,
 * „Zweikampf“, „Viertel“.
 */
const GANZES_WORT = [
  "mai",
  "juni",
  "juli",
  "zwei",
  "zweite",
  "zweiten",
  "zweiter",
  "zweimal",
  "vier",
  "vierte",
  "vierten",
  "vierter",
  "viermal",
  "erste",
  "ersten",
  "erster",
  "erstes",
  "jahr",
  "jahre",
  "jahres",
  "jahren",
  "euro",
  "eur",
  "cent",
  "cents",
  "ct",
  "acht",
  "achtmal",
  "elf",
  "elfmal",
  "halbe",
  "halben",
  "halber",
  "halbes",
  "doppelt",
  "doppelte",
  "doppelten",
  "doppelter",
  "gewinnt",
  "gewinne",
  "gewinner",
  "gewinnerin",
];

const BESTANDTEIL = [
  // zusammengesetzte Zahlwörter und Mengen: „zweihundert“, „dreizehn“, „vierzig“, „vierfach“
  "zehn",
  "zwanzig",
  "(drei|vier|fünf|sech|sieb|acht|neun)(zig|ßig)",
  "hundert",
  "tausend",
  "dutzend",
  "million",
  "milliard",
  "(zwei|drei|vier|fünf|sechs|zehn|mehr|viel|x)fach",
  "verdoppel",
  "verdreifach",
  "euroschein",
  // Fristen, Zeiträume, Feiertage und Spielzeit
  "woche",
  "monat",
  "saison",
  "spieltag",
  "rückrunde",
  "hinrunde",
  "winterpause",
  "sommerpause",
  "ferien",
  "frühling",
  "frühjahr",
  "sommer",
  "herbst",
  "winter",
  "ostern",
  "pfingst",
  "weihnacht",
  "advent",
  "silvester",
  "neujahr",
  "feiertag",
  "fasching",
  "karneval",
  "stunde",
  "jahresende",
  "frist",
  "abend",
  // Gewinne und Verlosung: Ob es eine Verlosung gibt, ist eine Einstellung der Aktion
  "verlos",
  "gewinnspiel",
  "preis",
  "gratis",
  "kostenlos",
  "geschenk",
  "prämie",
  "rabatt",
  "gutschein",
  // Aussagen über Werbung: Die Kennzeichnung setzt der Code
  "werbung",
  "anzeige",
  "sponsored",
];

/** Endungen für Domains mit Leerzeichen oder „punkt“. Ohne „info“ und „online“, die auch nach einem Satzende stehen. */
const TLD = "(de|com|net|org|eu|at|ch|io|club|shop)";

/** Muster, die außerhalb der Platzhalter nie vorkommen dürfen. */
const VERBOTEN: readonly RegExp[] = [
  /\p{N}/u, // Ziffern und Zahlzeichen jeder Schrift: Beträge, Daten, Uhrzeiten, Telefonnummern
  /\p{Sc}/u, // Währungszeichen
  new RegExp(`(?<![\\p{L}])(${WORTANFANG.join("|")})`, "iu"),
  new RegExp(`(?<![\\p{L}])(${GANZES_WORT.join("|")})(?![\\p{L}])`, "iu"),
  new RegExp(`(${BESTANDTEIL.join("|")})`, "iu"),
  /%/,
  /#/,
  /@/, // Mailadressen und Konten
  /[<>]/, // nichts, was wie Markup aussieht
  /https?:|:\/\/|www/i,
  /[\p{L}\p{N}-]+\.[\p{L}]{2,}(?![\p{L}])/u, // Domains wie beispiel.de
  new RegExp(`\\p{L}\\s*(\\.|punkt|dot)\\s*${TLD}(?![\\p{L}])`, "iu"), // „beispiel . de“, „beispiel punkt de“
];

/**
 * Prüft einen Vorschlag. Liefert den bereinigten Rahmentext (ohne Leerraum an den Enden, mit
 * \n als Zeilenumbruch) oder den Grund der Ablehnung. Der Grund enthält nie den Text.
 */
export function pruefeVorschlag(roh: unknown, e: { kanal: Kanal; pflicht: readonly string[] }): PruefErgebnis {
  if (typeof roh !== "string") return { ok: false, grund: "leer" };
  const text = roh.replace(/\r\n?/g, "\n").trim();
  if (text === "") return { ok: false, grund: "leer" };
  if ([...text].length > HOECHSTLAENGE[e.kanal]) return { ok: false, grund: "laenge" };
  // Nur Zeichen aus der Schrift der Bilder, in jedem Kanal: keine Emoji, keine Steuer- und
  // Formatzeichen, keine Ausweichzeichen wie „＃“ oder „＠“ in voller Breite.
  if (unerlaubteZeichen(text).length > 0) return { ok: false, grund: "zeichen" };

  const gefunden = [...text.matchAll(PLATZHALTER)].map((m) => m[1]);
  for (const name of gefunden) if (!e.pflicht.includes(name)) return { ok: false, grund: "platzhalter" };
  for (const name of e.pflicht) {
    if (gefunden.filter((g) => g === name).length !== 1) return { ok: false, grund: "platzhalter" };
  }
  const rest = text.replace(PLATZHALTER, " ");
  if (/[{}]/.test(rest)) return { ok: false, grund: "platzhalter" };
  if (VERBOTEN.some((muster) => muster.test(rest))) return { ok: false, grund: "verboten" };
  return { ok: true, rahmentext: text };
}
