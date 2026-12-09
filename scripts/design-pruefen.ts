// Bildschirmfotos und Barrierefreiheitsprüfung für Gestaltungs-PRs (docs/design.md, Abschnitt Prüfung).
// Aufruf, während die App lokal läuft (npm run dev oder npm run build && npm start):
//   npm run pruefen:design -- /betrieb /betrieb/aktionen
// Ohne Pfade prüft das Skript die Startseite des Betriebs.
// Für Seiten unter /betrieb meldet es sich über den echten Ablauf an: Login-Link aus dem lokalen
// Mailordner, Einrichtung des zweiten Faktors. Lokal braucht es dafür die Betriebseinstellung,
// die npm run verein:einladen beim ersten Aufruf anlegt. Vorher setzt es den zweiten Faktor der lokalen
// Betreiber-Adresse zurück (npm run betreiber:zuruecksetzen). Nur lokal (Regel 8).
// Fotos landen in design-fotos/ (nicht im Repository). Bei Verstößen gegen WCAG 2.2 AA endet das
// Skript mit Fehlercode 1.
// Browser: das von Playwright installierte Chromium oder, mit CHROME_PFAD, ein vorhandenes Chrome.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { hotp, zeitschritt } from "../src/lib/betrieb/totp.ts";

const BREITEN = [
  { name: "handy", width: 390, height: 844 },
  { name: "laptop", width: 1440, height: 900 },
];
const REGELN = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const FOTO_ORDNER = "design-fotos";
const MAIL_ORDNER = ".mails";
const SITZUNG = join(FOTO_ORDNER, ".sitzung.json");

const basis = process.env.APP_BASIS_URL ?? "http://localhost:3000";
const host = new URL(basis).hostname;
if (host !== "localhost" && host !== "127.0.0.1") {
  console.error("Das Skript läuft nur gegen eine lokale App (Regel 8).");
  process.exit(2);
}
if ((process.env.APP_UMGEBUNG ?? "lokal") !== "lokal") {
  console.error("Das Skript läuft nur mit APP_UMGEBUNG=lokal (Regel 8).");
  process.exit(2);
}

const pfade = process.argv.slice(2).filter((a) => a.startsWith("/"));
if (pfade.length === 0) pfade.push("/betrieb");

/** Base32 nach RFC 4648 ohne Auffüllzeichen, wie es die Code-Seite anzeigt. */
function base32Lesen(text: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let wert = 0;
  const bytes: number[] = [];
  for (const z of text.replace(/\s/g, "")) {
    wert = (wert << 5) | alphabet.indexOf(z);
    bits += 5;
    if (bits >= 8) {
      bytes.push((wert >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function neuesteMail(seit: number): string | null {
  let funde: { pfad: string; zeit: number }[] = [];
  try {
    funde = readdirSync(MAIL_ORDNER)
      .map((n) => join(MAIL_ORDNER, n))
      .map((pfad) => ({ pfad, zeit: statSync(pfad).mtimeMs }))
      .filter((f) => f.zeit >= seit);
  } catch {
    return null;
  }
  funde.sort((a, b) => b.zeit - a.zeit);
  return funde[0] ? readFileSync(funde[0].pfad, "utf8") : null;
}

async function anmelden(kontext: BrowserContext): Promise<void> {
  const adresse = (process.env.BETREIBER_ADRESSEN ?? "").split(",")[0]?.trim();
  if (!adresse) throw new Error("BETREIBER_ADRESSEN fehlt in .env.local.");
  try {
    execFileSync("npm", ["run", "--silent", "betreiber:zuruecksetzen", "--", "--mail", adresse], { stdio: ["ignore", "ignore", "inherit"] });
  } catch {
    // Beim ersten Lauf gibt es den Betreiber noch nicht; er wird beim Login eingerichtet.
  }

  const seite = await kontext.newPage();
  await seite.goto(`${basis}/betrieb/anmelden`);
  // Die Formularmarke verlangt einen kurzen Abstand zwischen Aufruf und Absenden.
  await seite.waitForTimeout(3500);
  const seit = Date.now() - 1000;
  await seite.locator('input[type="email"]').fill(adresse);
  await seite.locator('button[type="submit"]').click();
  let mail: string | null = null;
  for (let i = 0; i < 20 && !mail; i++) {
    await seite.waitForTimeout(250);
    mail = neuesteMail(seit);
  }
  const link = mail?.match(/https?:\/\/[^\s"'<>]*\/betrieb\/login#[A-Za-z0-9_-]+/)?.[0];
  if (!link) throw new Error("Kein Login-Link im lokalen Mailordner gefunden.");

  await seite.goto(link.replace(/^https?:\/\/[^/]+/, basis));
  await seite.locator('button[type="submit"]').click();
  await seite.waitForURL(/\/betrieb\/code/);
  const schluessel = await seite.locator("code").first().innerText();
  await seite.locator('input[name]:not([type="hidden"])').first().fill(hotp(base32Lesen(schluessel), zeitschritt(new Date())));
  await seite.locator('button[type="submit"]').click();
  await seite.waitForURL((url) => !url.pathname.startsWith("/betrieb/code"));
  await seite.close();
}

function dateiname(pfad: string, breite: string): string {
  const stamm = pfad.replace(/^\/|\/$/g, "").replace(/[^a-zA-Z0-9]+/g, "-") || "start";
  return join(FOTO_ORDNER, `${stamm}-${breite}.png`);
}

/** Wartet, bis die lokale App antwortet (etwa direkt nach npm start). */
async function warteAufApp(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(basis);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`Die App antwortet nicht unter ${basis}.`);
}

let browser: Browser | undefined;
let verstoesse = 0;
try {
  await warteAufApp();
  browser = await chromium.launch(process.env.CHROME_PFAD ? { executablePath: process.env.CHROME_PFAD } : {});
  mkdirSync(FOTO_ORDNER, { recursive: true });
  // Einmal anmelden, die Sitzung gilt für beide Breiten.
  // Die Sitzung liegt in design-fotos/ und wird wiederverwendet, solange sie gilt. Sonst greift
  // nach wenigen Läufen die Begrenzung der Login-Anfragen je Adresse.
  let sitzung: string | undefined;
  if (pfade.some((p) => p.startsWith("/betrieb"))) {
    const gespeichert = existsSync(SITZUNG) ? SITZUNG : undefined;
    const k = await browser.newContext({ storageState: gespeichert });
    const probe = await k.newPage();
    await probe.goto(`${basis}/betrieb`);
    const angemeldet = gespeichert && (await probe.locator('a[href="/betrieb/aktionen"]').count()) > 0;
    await probe.close();
    if (!angemeldet) await anmelden(k);
    await k.storageState({ path: SITZUNG });
    sitzung = SITZUNG;
    await k.close();
  }
  for (const b of BREITEN) {
    const kontext = await browser.newContext({
      viewport: { width: b.width, height: b.height },
      locale: "de-DE",
      storageState: sitzung,
    });
    for (const pfad of pfade) {
      const seite = await kontext.newPage();
      await seite.goto(`${basis}${pfad}`, { waitUntil: "networkidle" });
      await seite.screenshot({ path: dateiname(pfad, b.name), fullPage: true });
      // axe bei voller Seitenhöhe: Sonst liegt die klebende Leiste unten über dem Inhalt am
      // unteren Rand des Fensters und axe meldet dort verdeckte Klickziele, die beim Scrollen frei sind.
      const hoehe = await seite.evaluate(() => document.documentElement.scrollHeight);
      await seite.setViewportSize({ width: b.width, height: Math.max(b.height, hoehe) });
      const ergebnis = await new AxeBuilder({ page: seite }).withTags(REGELN).analyze();
      for (const v of ergebnis.violations) {
        verstoesse += v.nodes.length;
        console.log(`${pfad} (${b.name}): ${v.id} – ${v.help} (${v.nodes.length}×)`);
        for (const n of v.nodes.slice(0, 3)) console.log(`    ${n.target.join(" ")}`);
      }
      await seite.close();
    }
    await kontext.close();
  }
  console.log(verstoesse === 0 ? `Keine Verstöße. Fotos in ${FOTO_ORDNER}/.` : `${verstoesse} Verstöße.`);
} finally {
  await browser?.close();
}
process.exit(verstoesse === 0 ? 0 : 1);
