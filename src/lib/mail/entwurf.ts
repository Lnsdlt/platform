// Kennzeichen ungeprüfter Mailtexte (Plan Bauschritt 5, 5-A). Jede Mail, deren Wortlaut der Anwalt
// noch nicht freigegeben hat, beginnt mit ENTWURF_ZEILE. Solange eine Mail sie nutzt, lässt sich in
// Produktion keine Aktion freischalten. Ein Test hält MAILTEXTE_IM_ENTWURF mit den Mails im Einklang.
// Dafür liegen alle Mails direkt unter src/lib/mail.

export const ENTWURF_ZEILE = "ENTWURF, nicht rechtsgeprüft.";

/** true, solange mindestens eine Mail unter src/lib/mail ENTWURF_ZEILE nutzt. */
export const MAILTEXTE_IM_ENTWURF = true;
