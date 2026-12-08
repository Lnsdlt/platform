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

/** Session-Pooler von Supabase in Frankfurt (Regel 5). Nur dorthin laufen Migrationen für Test. */
const SUPABASE_FRANKFURT = /^aws-\d+-eu-central-1\.pooler\.supabase\.com$/;
const SUPABASE_NUTZER = /^postgres\.[a-z0-9]{20}$/;

/**
 * Ziel für die Migrationen auf Supabase Test (Plan 5-F). Nur der Session-Pooler in Frankfurt
 * (Port 5432, Transaktionen über mehrere Befehle), nur als Rolle postgres des Projekts, und nie,
 * wenn die Umgebung Produktion ist. Dieselbe strenge Form wie lokal. Fehlermeldungen nennen
 * weder Nutzer noch Passwort noch Host.
 */
export function leseTestZiel(url: string, umgebung: Umgebung): LokalesZiel {
  if (umgebung !== "test") {
    throw new Error("Migrationen auf Supabase Test laufen nur mit APP_UMGEBUNG=test (Regel 8).");
  }
  const treffer = ADRESSE.exec(url);
  if (!treffer) {
    throw new Error(
      "TEST_MIGRATION_URL hat nicht die Form postgresql://postgres.<projekt>:<passwort>@<host>:5432/postgres. " +
        "Das Passwort darf nur Buchstaben, Ziffern und _ . - enthalten; sonst in Supabase ein neues setzen.",
    );
  }
  const [, user, password, host, port, database] = treffer;
  if (!SUPABASE_FRANKFURT.test(host)) {
    throw new Error("TEST_MIGRATION_URL zeigt nicht auf den Session-Pooler von Supabase in Frankfurt (Regel 5).");
  }
  if (port !== "5432") {
    throw new Error("TEST_MIGRATION_URL braucht den Session-Pooler mit Port 5432, nicht den Transaktions-Pooler.");
  }
  if (!SUPABASE_NUTZER.test(user) || database !== "postgres" || !password) {
    throw new Error("TEST_MIGRATION_URL braucht Nutzer postgres.<projekt>, ein Passwort und die Datenbank postgres.");
  }
  return { host, port: 5432, user, password, database };
}
