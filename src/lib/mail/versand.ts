// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei direkt mit Node.
import { KonfigurationsFehler } from "../konfiguration.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Umgebung } from "../umgebung.ts";

// Mails verlassen die Anwendung nur über diese Schnittstelle: lokal als Datei, in Tests im
// Speicher, in Test und Produktion über Brevo (Plan Bauschritt 5, 5-D). Inhalte, Adressen und
// Schlüssel stehen nie im Protokoll und nie in einem Fehler (Regel 2).

export interface Mail {
  an: string;
  absenderName: string;
  betreff: string;
  text: string;
  /** Der Empfänger soll antworten können (Gewinnermail). Die Adresse kommt aus MAIL_ANTWORT_AN. */
  antwortErwuenscht?: true;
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
  // Ohne Parameter-Property: Node versteht sie beim Entfernen der Typen nicht.
  private readonly ordner: string;
  constructor(ordner: string) {
    this.ordner = ordner;
  }
  async senden(mail: Mail): Promise<void> {
    mkdirSync(this.ordner, { recursive: true });
    const name = `${new Date().toISOString().replaceAll(":", "-")}-${randomBytes(4).toString("hex")}.json`;
    writeFileSync(join(this.ordner, name), JSON.stringify(mail, null, 2));
  }
}

/** Lokaler Ordner für Mails, siehe .gitignore. */
export const MAIL_ORDNER = ".mails";

/** Gescheiterter Versand. Nur der Status, nie die Antwort von Brevo: Sie kann die Adresse enthalten. */
export class VersandFehler extends Error {
  readonly status: number | "netz";
  constructor(status: number | "netz") {
    super(`Mailversand gescheitert (${status === "netz" ? "Netz" : `Status ${status}`})`);
    this.name = "VersandFehler";
    this.status = status;
  }
}

/** Netzfehler, 429 oder 5xx nach allen Versuchen: Brevo ist gestört, weitere Mails jetzt zwecklos. */
export function istStoerung(fehler: unknown): boolean {
  return fehler instanceof VersandFehler && (fehler.status === "netz" || fehler.status === 429 || fehler.status >= 500);
}

export interface BrevoEinstellung {
  schluessel: string;
  absender: string;
  antwortAn: string;
}

type Einstellungen = Record<string, string | undefined>;

const ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pflicht(env: Einstellungen, name: string, gueltig: (wert: string) => boolean): string {
  const wert = env[name]?.trim() ?? "";
  // Die Meldung nennt nur den Namen, nie den Wert.
  if (!wert || !gueltig(wert)) throw new KonfigurationsFehler(`${name} fehlt oder ist ungültig.`);
  return wert;
}

export function leseBrevoEinstellung(env: Einstellungen): BrevoEinstellung {
  return {
    schluessel: pflicht(env, "BREVO_API_KEY", (w) => w.length >= 32 && !/\s/.test(w)),
    absender: pflicht(env, "MAIL_ABSENDER", (w) => ADRESSE.test(w)),
    antwortAn: pflicht(env, "MAIL_ANTWORT_AN", (w) => ADRESSE.test(w)),
  };
}

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const VERSUCHE = 3;
const PAUSE_MS = [1_000, 3_000];
const ZEITLIMIT_MS = 10_000;

type Abruf = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Versand über die Schnittstelle für Transaktionsmails von Brevo, nur als Text: Links bleiben
 * unverändert. Bei Netzfehler, 429 und 5xx bis zu drei Versuche, sonst sofort ein VersandFehler.
 * Ob Brevo eine Mail nach einem abgebrochenen Versuch doch zugestellt hat, ist nicht erkennbar.
 * Eine doppelte Mail mit denselben Links ist harmlos, eine fehlende nicht.
 */
export class BrevoVersand implements MailVersand {
  private readonly e: BrevoEinstellung;
  private readonly abruf: Abruf;
  private readonly warten: (ms: number) => Promise<void>;
  constructor(
    e: BrevoEinstellung,
    abruf: Abruf = (url, init) => fetch(url, init),
    warten: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.e = e;
    this.abruf = abruf;
    this.warten = warten;
  }

  async senden(mail: Mail): Promise<void> {
    const koerper = JSON.stringify({
      sender: { name: mail.absenderName, email: this.e.absender },
      to: [{ email: mail.an }],
      subject: mail.betreff,
      textContent: mail.text,
      ...(mail.antwortErwuenscht ? { replyTo: { email: this.e.antwortAn } } : {}),
    });
    let letzter: VersandFehler | undefined;
    for (let versuch = 0; versuch < VERSUCHE; versuch++) {
      if (versuch > 0) await this.warten(PAUSE_MS[versuch - 1]);
      let status: number | "netz";
      try {
        const antwort = await this.abruf(BREVO_URL, {
          method: "POST",
          headers: { "api-key": this.e.schluessel, "content-type": "application/json" },
          body: koerper,
          signal: AbortSignal.timeout(ZEITLIMIT_MS),
        });
        status = antwort.status;
        // Den Körper nicht lesen: Er kann die Adresse enthalten und gehört nicht ins Protokoll.
        await antwort.body?.cancel().catch(() => {});
        if (antwort.ok) return;
      } catch {
        status = "netz";
      }
      letzter = new VersandFehler(status);
      if (!istStoerung(letzter)) break;
    }
    throw letzter!;
  }
}

export function mailVersandFuer(env: Einstellungen, umgebung: Umgebung): MailVersand {
  const art = env.MAIL_VERSAND;
  if (umgebung === "produktion" && art !== "brevo") {
    throw new KonfigurationsFehler('MAIL_VERSAND muss in Produktion "brevo" sein.');
  }
  if (art === "brevo") return new BrevoVersand(leseBrevoEinstellung(env));
  if (art === "speicher") return new SpeicherVersand();
  if (art === "datei") return new DateiVersand(MAIL_ORDNER);
  throw new KonfigurationsFehler('MAIL_VERSAND muss "datei", "speicher" oder "brevo" sein.');
}
