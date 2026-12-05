/**
 * Schreibt einen Betrag in ganzen Cent als Euro, etwa 1.500,00 €. Gerechnet wird nur mit
 * ganzen Zahlen (Regel 14), auch für die Anzeige.
 */
export function euro(cent: number): string {
  if (!Number.isSafeInteger(cent) || cent < 0) {
    throw new RangeError("Ein Geldbetrag muss eine nicht negative ganze Zahl in Cent sein.");
  }
  const ganze = Math.floor(cent / 100);
  const rest = cent % 100;
  const tausender = String(ganze).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${tausender},${String(rest).padStart(2, "0")} €`;
}
