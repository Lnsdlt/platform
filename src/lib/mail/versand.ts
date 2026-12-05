import { KonfigurationsFehler } from "@/lib/konfiguration";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Umgebung } from "@/lib/umgebung";

// Mails verlassen die Anwendung nur über diese Schnittstelle. Brevo kommt mit dem Konto.
// Inhalte und Adressen stehen nie im Protokoll (Regel 2).

export interface Mail {
  an: string;
  absenderName: string;
  betreff: string;
  text: string;
}

export interface MailVersand {
  senden(mail: Mail): Promise<void>;
}

/** Für Tests: hält gesendete Mails im Speicher. */
export class SpeicherVersand implements MailVersand {
  readonly gesendet: Mail[] = [];
  async senden(mail: Mail): Promise<void> {
    this.gesendet.push(mail);
  }
}

/** Lokal: schreibt jede Mail als Datei in einen Ordner, der nicht ins Repository kommt. */
export class DateiVersand implements MailVersand {
  constructor(private readonly ordner: string) {}
  async senden(mail: Mail): Promise<void> {
    mkdirSync(this.ordner, { recursive: true });
    const name = `${new Date().toISOString().replaceAll(":", "-")}-${randomBytes(4).toString("hex")}.json`;
    writeFileSync(join(this.ordner, name), JSON.stringify(mail, null, 2));
  }
}

/** Lokaler Ordner für Mails, siehe .gitignore. */
export const MAIL_ORDNER = ".mails";

export function mailVersandFuer(art: string | undefined, umgebung: Umgebung): MailVersand {
  if (umgebung === "produktion" && (art === "datei" || art === "speicher")) {
    throw new KonfigurationsFehler("In Produktion gibt es keinen Mailversand in Dateien oder Speicher.");
  }
  if (art === "speicher") return new SpeicherVersand();
  if (art === "datei") return new DateiVersand(MAIL_ORDNER);
  throw new KonfigurationsFehler('MAIL_VERSAND muss "datei" oder "speicher" sein.');
}
