// Ohne Laufzeit-Importe über "@/": scripts/db-vorbereiten.ts lädt diese Datei direkt mit Node.
export const UMGEBUNGEN = ["lokal", "test", "produktion"] as const;
export type Umgebung = (typeof UMGEBUNGEN)[number];

/**
 * Liest die Umgebung aus APP_UMGEBUNG. Ein fehlender Wert bedeutet "lokal".
 * Ein unbekannter Wert ist ein Fehler, damit nie versehentlich
 * mit falscher Konfiguration gegen Produktion gearbeitet wird.
 */
export function leseUmgebung(wert: string | undefined): Umgebung {
  if (wert === undefined || wert === "") return "lokal";
  if ((UMGEBUNGEN as readonly string[]).includes(wert)) return wert as Umgebung;
  throw new Error(
    `APP_UMGEBUNG hat den unbekannten Wert "${wert}". Erlaubt: ${UMGEBUNGEN.join(", ")}.`,
  );
}
