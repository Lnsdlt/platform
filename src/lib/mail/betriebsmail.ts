// Ohne Laufzeit-Importe über "@/": Die Skripte laden diese Datei direkt mit Node.
import { pruefeBasisUrl } from "./bestaetigungsmail.ts";
import type { Mail } from "./versand.ts";

// Mail an den Betreiber (Plan 4a, Abschnitt 1). Ohne KI erstellt (Regel 3). Das Token steht nur
// im Fragment des Links (#), so schickt der Browser es nie an den Server.

export function betriebsLoginLink(basisUrl: string, token: string): string {
  return `${pruefeBasisUrl(basisUrl)}/betrieb/login#${token}`;
}

export function baueBetreiberLoginMail(an: string, basisUrl: string, token: string, gueltigMinuten: number): Mail {
  const text = [
    "Hallo,",
    "",
    "mit diesem Link meldest du dich im Betreiberbereich von Hometurf an.",
    `Er gilt einmal und ${gueltigMinuten} Minuten lang. Danach fragt die Seite nach dem Code aus deiner Authenticator-App:`,
    betriebsLoginLink(basisUrl, token),
    "",
    "Wenn du keinen Link angefordert hast, melde das bitte sofort: Dann versucht jemand, sich mit deiner Adresse anzumelden.",
  ].join("\n");
  return { an, absenderName: "Hometurf", betreff: "Dein Link zum Betreiberbereich von Hometurf", text };
}
