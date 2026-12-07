import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// TOTP-Schlüssel nur verschlüsselt speichern (Plan 4a, Abschnitt 1): AES-256-GCM, die Kennung
// des Betreibers als zusätzliche Angabe (AAD). So passt ein Chiffrat nie zu einer anderen Zeile.
// Format: v1.<iv>.<chiffrat>.<tag>, alles base64url.

const FASSUNG = "v1";

export function verschluesseln(schluessel: Buffer, betreiberId: string, klartext: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", schluessel, iv);
  c.setAAD(Buffer.from(betreiberId, "utf8"));
  const chiffrat = Buffer.concat([c.update(klartext), c.final()]);
  return [FASSUNG, iv, chiffrat, c.getAuthTag()].map((t) => (typeof t === "string" ? t : t.toString("base64url"))).join(".");
}

/** Entschlüsselt, oder null, wenn Schlüssel, Kennung oder Chiffrat nicht passen. */
export function entschluesseln(schluessel: Buffer, betreiberId: string, text: string): Buffer | null {
  const teile = text.split(".");
  if (teile.length !== 4 || teile[0] !== FASSUNG) return null;
  try {
    const [iv, chiffrat, tag] = teile.slice(1).map((t) => Buffer.from(t, "base64url"));
    if (iv.length !== 12 || tag.length !== 16) return null;
    const d = createDecipheriv("aes-256-gcm", schluessel, iv);
    d.setAAD(Buffer.from(betreiberId, "utf8"));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(chiffrat), d.final()]);
  } catch {
    return null;
  }
}
