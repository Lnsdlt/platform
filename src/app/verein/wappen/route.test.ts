import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_LOKALPASSWORT, APP_ROLLE } from "@/lib/db/supabase-nachbau";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { MAX_DATEI_BYTES } from "@/lib/verein/wappen";
import { WAPPEN_FELD } from "@/lib/verein/wappen-felder";
import { GET } from "./[pruefsumme]/route";
import { POST } from "./route";

// Route Handler für Upload und Auslieferung des Wappens (Plan 3, Abschnitt 4): Sperre, Herkunft,
// Sitzung, Statuscodes und Kopfzeilen, gegen eine echte Testdatenbank. Erfundene Daten.

const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
let bild: Buffer;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  bild = await sharp({ create: { width: 16, height: 9, channels: 3, background: "#3366cc" } })
    .png()
    .toBuffer();
});
afterAll(async () => {
  await db.entfernen();
});

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "lokal");
  const { host, port } = db.ziel;
  vi.stubEnv("DATABASE_URL", `postgres://${APP_ROLLE}:${APP_LOKALPASSWORT}@${host}:${port}/${db.name}`);
  vi.stubEnv("PRUEFWERT_SCHLUESSEL", "test-pruefwert-schluessel-nur-fuer-tests-0001");
  vi.stubEnv("TOKEN_SCHLUESSEL", "test-token-schluessel-nur-fuer-tests-000000002");
  vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
  vi.stubEnv("SITZUNG_SCHLUESSEL", SITZUNG);
  vi.stubEnv("APP_BASIS_URL", BASIS);
  vi.stubEnv("MAIL_VERSAND", "speicher");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let nummer = 0;
async function angemeldet(): Promise<{ verein: string; token: string }> {
  const verein = await legeVereinAn(db.sql, `SV Route ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, verein);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${verein}, now() + interval '7 days')`;
  return { verein, token };
}

function hochladen(token: string | null, datei: Buffer, origin: string | null = BASIS): NextRequest {
  const f = new FormData();
  f.set(WAPPEN_FELD.datei, new Blob([new Uint8Array(datei)]), "wappen.png");
  f.set(WAPPEN_FELD.rechte, "ja");
  const kopf: Record<string, string> = {};
  if (origin) kopf.origin = origin;
  if (token) kopf.cookie = `hometurf_verein=${token}`;
  return new NextRequest(`${BASIS}/verein/wappen`, { method: "POST", body: f, headers: kopf });
}

function abrufen(token: string | null, pruefsumme: string) {
  return GET(
    new NextRequest(`${BASIS}/verein/wappen/${pruefsumme}`, {
      headers: token ? { cookie: `hometurf_verein=${token}` } : {},
    }),
    { params: Promise.resolve({ pruefsumme }) },
  );
}

describe("Upload über POST /verein/wappen", () => {
  it("speichert mit Sitzung und eigener Herkunft und antwortet ohne Zwischenspeicher", async () => {
    const v = await angemeldet();
    const r = await POST(hochladen(v.token, bild));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ art: "gespeichert" });
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("weist ohne Sitzung, mit fremder oder fehlender Herkunft, zu groß und in Produktion ab", async () => {
    const v = await angemeldet();
    expect((await POST(hochladen(null, bild))).status).toBe(401);
    expect((await POST(hochladen(v.token, bild, null))).status).toBe(403);
    expect((await POST(hochladen(v.token, bild, "https://boese.invalid"))).status).toBe(403);
    const gross = await POST(hochladen(v.token, Buffer.alloc(MAX_DATEI_BYTES + 1, 0x89)));
    expect([gross.status, await gross.json()]).toEqual([413, { art: "zu_gross" }]);
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    const p = await POST(hochladen(v.token, bild));
    expect([p.status, await p.json()]).toEqual([403, { art: "gesperrt" }]);
    vi.stubEnv("APP_UMGEBUNG", "lokal");
    const [{ n }] = await db.sql`select count(*)::int as n from vereinsbild where verein_id = ${v.verein}`;
    expect(n).toBe(0);
  });
});

describe("Auslieferung über GET /verein/wappen/<pruefsumme>", () => {
  it("liefert das eigene Wappen als PNG mit nosniff und no-store, sonst 404", async () => {
    const a = await angemeldet();
    const b = await angemeldet();
    await POST(hochladen(a.token, bild));
    const [{ pruefsumme }] = await db.sql`select pruefsumme from vereinsbild where verein_id = ${a.verein}`;
    const r = await abrufen(a.token, pruefsumme);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
    const inhalt = Buffer.from(await r.arrayBuffer());
    expect(inhalt.subarray(0, 4).toString("latin1")).toBe("\x89PNG");
    expect((await abrufen(b.token, pruefsumme)).status).toBe(404);
    expect((await abrufen(null, pruefsumme)).status).toBe(404);
    expect((await abrufen(a.token, "nicht-hex")).status).toBe(404);
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    expect((await abrufen(a.token, pruefsumme)).status).toBe(404);
  });
});
