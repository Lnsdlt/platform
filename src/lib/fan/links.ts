import type { Sql } from "postgres";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinsvorgang, imVorgang } from "@/lib/db/vereinsvorgang";
import { istTokenForm, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";

// Abmelden und Löschen über die Links aus jeder Mail (Plan 4.7). Der Aufruf des Links zeigt nur
// einen Knopf, die Handlung geschieht erst per POST [P1].

export interface LinkAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  umgebung: Umgebung;
}

export type FanLinkZweck = "abmelden" | "loeschen";
export type AbmeldeErgebnis = "abgemeldet" | "ungueltig" | "gesperrt";
export type LoeschErgebnis = "geloescht" | "ungueltig" | "gesperrt";

async function vereinDesLinks(d: LinkAbhaengigkeiten, pruefwert: string, zweck: FanLinkZweck): Promise<string | null> {
  const [{ verein }] = await imVorgang(
    d.sql,
    (tx) => tx`select intern.fan_link_verein(${pruefwert}, ${zweck}) as verein`,
  );
  return verein;
}

/** Für die Seite hinter dem Link: Zeigt sie den Knopf? */
export async function istFanLink(d: LinkAbhaengigkeiten, token: unknown, zweck: FanLinkZweck): Promise<boolean> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return false;
  return (await vereinDesLinks(d, tokenPruefwert(d.schluessel, token), zweck)) !== null;
}

/** Widerruft die Werbe-Einwilligung beim Verein des Links. Der Zähler bleibt. */
export async function abmelden(d: LinkAbhaengigkeiten, token: unknown): Promise<AbmeldeErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!istTokenForm(token)) return "ungueltig";
  const link = tokenPruefwert(d.schluessel, token);
  const verein = await vereinDesLinks(d, link, "abmelden");
  if (verein === null) return "ungueltig";
  const [{ ergebnis }] = await imVereinsvorgang(
    d.sql,
    verein,
    (tx) => tx`select intern.abmelden(${link}) as ergebnis`,
  );
  return ergebnis as AbmeldeErgebnis;
}

/** Entfernt Name und Adresse bei allen Vereinen, bei denen die Adresse geführt wird. */
export async function loeschen(d: LinkAbhaengigkeiten, token: unknown): Promise<LoeschErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!istTokenForm(token)) return "ungueltig";
  const link = tokenPruefwert(d.schluessel, token);
  // Über alle Vereine, deshalb ohne Verein im Vorgang. Die Funktion prüft den Link selbst.
  const [{ ergebnis }] = await imVorgang(d.sql, (tx) => tx`select intern.loeschen(${link}) as ergebnis`);
  return ergebnis as LoeschErgebnis;
}
