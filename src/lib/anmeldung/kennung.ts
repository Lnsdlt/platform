/** Form der Kennung einer Aktionsseite, wie in aktion_je_verein.kennung. */
const KENNUNG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;

export function istKennung(kennung: unknown): kennung is string {
  return typeof kennung === "string" && KENNUNG.test(kennung);
}
