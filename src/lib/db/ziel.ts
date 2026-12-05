// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei
// direkt mit Node. Reine Typ-Importe fallen dabei weg und sind erlaubt.
import type { Umgebung } from "@/lib/umgebung";

const ERLAUBTE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const ERLAUBTE_PROTOKOLLE = new Set(["postgres:", "postgresql:"]);

/**
 * Sperre für Tests und Skripte (Regel 8): Sie verbinden nur mit einer Datenbank
 * auf diesem Rechner und nie, wenn die Umgebung Produktion ist.
 * Fehlermeldungen nennen nie Nutzer oder Passwort aus der Adresse.
 */
export function pruefeLokalesZiel(url: string, umgebung: Umgebung): void {
  if (umgebung === "produktion") {
    throw new Error(
      "Tests und Skripte laufen nie mit APP_UMGEBUNG=produktion (Regel 8).",
    );
  }

  // Der Treiber liest Komma-Listen, "#" und Parameter wie ?host= anders als URL.
  // Darüber käme eine Verbindung zu einem fremden Host an dieser Prüfung vorbei.
  if (/[#,?]/.test(url)) {
    throw new Error(
      "Die Datenbank-Adresse für Tests und Skripte darf weder #, Komma noch Parameter enthalten (Regel 8).",
    );
  }

  let adresse: URL;
  try {
    adresse = new URL(url);
  } catch {
    throw new Error("Die Datenbank-Adresse ist keine gültige Postgres-Adresse.");
  }
  if (!ERLAUBTE_PROTOKOLLE.has(adresse.protocol)) {
    throw new Error("Die Datenbank-Adresse ist keine gültige Postgres-Adresse.");
  }

  if (!ERLAUBTE_HOSTS.has(adresse.hostname)) {
    throw new Error(
      `Der Datenbank-Host "${adresse.hostname}" ist für Tests und Skripte nicht erlaubt. ` +
        "Erlaubt sind nur localhost, 127.0.0.1 und ::1 (Regel 8).",
    );
  }
}
