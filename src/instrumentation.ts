import { leseUmgebung } from "@/lib/umgebung";

/**
 * Läuft einmal beim Start jeder Server-Instanz (Next.js instrumentation).
 * Eine unbekannte APP_UMGEBUNG bricht den Start ab, damit nie mit falscher
 * Konfiguration gearbeitet wird.
 */
export function register(): void {
  leseUmgebung(process.env.APP_UMGEBUNG);
}
