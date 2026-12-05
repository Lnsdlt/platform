// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei
// direkt mit Node. Reine Typ-Importe fallen dabei weg und sind erlaubt.
import type { Umgebung } from "@/lib/umgebung";

const ERLAUBTE_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Einzeln geprüfte Verbindungsangaben. Der Treiber bekommt nur diese, nie die Adresse selbst. */
export interface LokalesZiel {
  host: string;
  port: number;
  user: string;
  password: string | undefined;
  database: string;
}

// Streng: genau ein "@", keine Prozent-Kodierung, kein Komma, "#" oder "?",
// keine Pfadteile nach dem Datenbanknamen. Der Treiber liest Adressen anders
// als URL. Jede Abweichung könnte an dieser Prüfung vorbei zu einem fremden Host führen.
const ADRESSE =
  /^postgres(?:ql)?:\/\/([A-Za-z0-9_.-]+)(?::([A-Za-z0-9_.!~*'()-]*))?@([A-Za-z0-9.-]+)(?::(\d{1,5}))?\/([A-Za-z0-9_]+)$/;

/**
 * Sperre für Tests und Skripte (Regel 8): Sie verbinden nur mit einer Datenbank
 * auf diesem Rechner und nie, wenn die Umgebung Produktion ist.
 * Fehlermeldungen nennen nie Nutzer oder Passwort aus der Adresse.
 */
export function leseLokalesZiel(url: string, umgebung: Umgebung): LokalesZiel {
  if (umgebung === "produktion") {
    throw new Error("Tests und Skripte laufen nie mit APP_UMGEBUNG=produktion (Regel 8).");
  }

  const treffer = ADRESSE.exec(url);
  if (!treffer) {
    throw new Error(
      "Die Datenbank-Adresse für Tests und Skripte hat nicht die Form " +
        "postgres://nutzer:passwort@localhost:port/datenbank (Regel 8).",
    );
  }
  const [, user, password, host, port, database] = treffer;

  if (!ERLAUBTE_HOSTS.has(host)) {
    throw new Error(
      `Der Datenbank-Host "${host}" ist für Tests und Skripte nicht erlaubt. ` +
        "Erlaubt sind nur localhost und 127.0.0.1 (Regel 8).",
    );
  }

  return {
    host,
    port: port === undefined ? 5432 : Number(port),
    user,
    password,
    database,
  };
}
