import { createHash, timingSafeEqual } from "node:crypto";
import type { Sql } from "postgres";
import { leseBetreiberAdressen } from "@/lib/betrieb/adressen";
import { abgleichen } from "@/lib/betrieb/zugang";
import { imFristenzugang } from "@/lib/db/vereinsvorgang";
import { fristenAbarbeiten, type FristenBericht } from "@/lib/fan/fristen";
import { protokolliereFehler } from "@/lib/server/fehler";
import { leseCronSecret } from "@/lib/sicherheit/schluessel";
import { wirksameUmgebung } from "@/lib/umgebung";

export { FRISTEN_WARNUNG_STUNDEN, fristenWarnung } from "./warnung";

// Täglicher Lauf der Fristen (Plan 4a, Abschnitt 9). Vercel ruft /api/fristen nach dem
// Zeitplan in vercel.json auf und schickt dabei CRON_SECRET im Kopf. Der Lauf nutzt nur die
// Rolle fristen_zugang und hängt weder von MAIL_VERSAND noch von einem Schlüssel ab. Er läuft
// auch in Produktion: Löschen nach Frist ist Pflicht und gibt nichts heraus.

/** Bericht eines Laufs: nur Zahlen. abgleich ist null, wenn der Abgleich ausfiel. */
export type LaufBericht = FristenBericht & { abgleich: number | null };

/**
 * Arbeitet die Fristen ab, gleicht die Betreiber mit der Adressliste ab (nur mit gültiger
 * Liste, sonst nie: ein Fehler beim Deployment löscht so keinen TOTP-Schlüssel) und trägt den
 * Lauf in fristen_lauf ein. Jeder Schritt läuft in einer eigenen Transaktion. Scheitert einer,
 * entsteht kein Eintrag, und die Startseite warnt.
 */
export async function taeglicherLauf(sql: Sql, adressen: string[] | null): Promise<LaufBericht> {
  const bericht = await fristenAbarbeiten({ sql });
  const abgleich = adressen && adressen.length > 0 ? await abgleichen(sql, adressen, imFristenzugang) : null;
  await imFristenzugang(sql, (tx) =>
    tx`select intern.fristen_lauf_eintragen(${tx.json({ ...bericht })}, ${abgleich})`);
  return { ...bericht, abgleich };
}

/** Vergleich in konstanter Zeit, auch bei verschiedener Länge. */
function gleich(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

export type FristenAntwort = { status: 401 | 404 | 503 } | { status: 200; daten: LaufBericht };

/**
 * Prüft den Kopf und startet den Lauf. Ohne oder mit abgewiesenem CRON_SECRET ist die Route aus
 * (404), ohne oder mit falschem Kopf 401, ohne Datenbank 503. Ins Log kommt nur der Fehlercode.
 */
export async function fristenAnfrage(e: {
  kopf: string | null;
  umgebung: Record<string, string | undefined>;
  sql: () => Sql | null;
}): Promise<FristenAntwort> {
  let geheim: string | null;
  try {
    geheim = leseCronSecret(e.umgebung, wirksameUmgebung(e.umgebung));
  } catch (fehler) {
    protokolliereFehler("fristen_konfiguration", fehler);
    return { status: 404 };
  }
  if (!geheim) return { status: 404 };
  if (!e.kopf || !gleich(e.kopf, `Bearer ${geheim}`)) return { status: 401 };
  const sql = e.sql();
  if (!sql) return { status: 503 };
  return { status: 200, daten: await taeglicherLauf(sql, leseBetreiberAdressen(e.umgebung)) };
}
