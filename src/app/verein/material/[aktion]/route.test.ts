import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_LOKALPASSWORT, APP_ROLLE } from "@/lib/db/supabase-nachbau";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { GET as aushang } from "./aushang/route";
import { GET as bild } from "./bild/route";

// Material-Routen (Plan 3, Abschnitt 5): Sitzung, eigener Verein, Zustand in der Kopfzeile,
// Wappen aus der Datenbank, Sperre in Produktion. Erfundene Daten.

const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
let texte: Texte;
let rotesWappen: Buffer;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
  rotesWappen = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#ff0000" } })
    .png()
    .toBuffer();
});
afterAll(async () => {
  await db.entfernen();
});

const echtesFetch = globalThis.fetch;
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
  // Kein Abruf nach außen, nur die eingebauten data:-Teile.
  globalThis.fetch = vi.fn(async (ziel: string | URL | Request, init?: RequestInit) => {
    const adresse = ziel instanceof Request ? ziel.url : String(ziel);
    if (adresse.startsWith("data:")) return echtesFetch(ziel, init);
    throw new Error("Kein Abruf nach außen im Test.");
  }) as typeof fetch;
});
afterEach(() => {
  vi.unstubAllEnvs();
  globalThis.fetch = echtesFetch;
});

let nummer = 0;
async function angemeldet() {
  const verein = await legeVereinAn(db.sql, `SV Material ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, verein);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${verein}, now() + interval '7 days')`;
  return { verein, person, token };
}

async function aktion(verein: string, o: { freischalten?: boolean; zugesagt?: boolean } = {}) {
  const a = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Stadtwerke Süd ${nummer}`),
    texte,
    freischalten: false,
  });
  const av = await legeAktionJeVereinAn(db.sql, a, verein, o.zugesagt ?? true);
  if (o.freischalten ?? true) await freischaltenFuerTests(db.sql, a);
  return av;
}

type Route = (anfrage: NextRequest, ctx: { params: Promise<{ aktion: string }> }) => Promise<Response>;
function abrufen(route: Route, token: string | null, av: string, abfrage = "") {
  const pfad = route === (aushang as Route) ? "aushang" : "bild";
  return route(
    new NextRequest(`${BASIS}/verein/material/${av}/${pfad}${abfrage}`, {
      headers: token ? { cookie: `hometurf_verein=${token}` } : {},
    }),
    { params: Promise.resolve({ aktion: av }) },
  );
}

async function rotePixel(antwort: Response): Promise<number> {
  const { data, info } = await sharp(Buffer.from(await antwort.arrayBuffer()))
    .raw()
    .toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] > 240 && data[i + 1] < 20 && data[i + 2] < 20) n++;
  }
  return n;
}

async function wappenUndFarbe(v: { verein: string; person: string }) {
  await db.sql`
    insert into vereinsbild (verein_id, png, breite, hoehe, rechte_bestaetigt_am, hochgeladen_von)
    values (${v.verein}, ${rotesWappen}, 20, 20, now(), ${v.person})`;
  await db.sql`
    insert into vereinsfarbe (verein_id, farbe, schriftfarbe, gesetzt_von)
    values (${v.verein}, '#ffffff', 'schwarz', ${v.person})`;
}

async function freigeben(av: string, person: string, kanal: string, tonlage: string) {
  const [vo] = await db.sql`select id, rahmentext from vorlage where kanal = ${kanal} and tonlage = ${tonlage}`;
  const [t] = await db.sql`
    insert into textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
    select ${av}, verein_id, ${kanal}, ${tonlage}, ${vo.rahmentext}, 'vorlage', ${vo.id}
    from aktion_je_verein where id = ${av}
    returning id, verein_id`;
  await db.sql`
    insert into textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
    values (${t.id}, ${t.verein_id}, ${kanal}, 1, ${person})`;
}

describe("GET /verein/material/[aktion]/aushang und /bild", () => {
  it("liefert die Vorschau als PNG mit Zustand und ohne Zwischenspeicher", async () => {
    const v = await angemeldet();
    const av = await aktion(v.verein, { freischalten: false });
    const r = await abrufen(aushang, v.token, av);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-material-fassung")).toBe("vorschau");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const m = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
    expect({ w: m.width, h: m.height }).toEqual({ w: 1240, h: 1754 });

    const b = await abrufen(bild, v.token, av);
    expect(b.headers.get("x-material-fassung")).toBe("vorschau");
    const mb = await sharp(Buffer.from(await b.arrayBuffer())).metadata();
    expect({ w: mb.width, h: mb.height }).toEqual({ w: 1080, h: 1080 });
  });

  it("lädt das Wappen aus der Datenbank und ist endgültig erst mit Freigabe, Wappen, Farbe und Freischaltung", async () => {
    const v = await angemeldet();
    const av = await aktion(v.verein);
    const vorher = await abrufen(aushang, v.token, av);
    expect(vorher.headers.get("x-material-fassung")).toBe("vorschau");
    expect(await rotePixel(vorher)).toBe(0);

    await wappenUndFarbe(v);
    const ohneText = await abrufen(aushang, v.token, av);
    expect(ohneText.headers.get("x-material-fassung")).toBe("vorschau");
    expect(await rotePixel(ohneText)).toBeGreaterThan(1000);
    expect((await abrufen(bild, v.token, av)).headers.get("x-material-fassung")).toBe("endgueltig");

    await freigeben(av, v.person, "aushang", "locker");
    expect((await abrufen(aushang, v.token, av)).headers.get("x-material-fassung")).toBe("endgueltig");
    // Eine andere Tonlage ist immer nur Vorschau.
    expect((await abrufen(aushang, v.token, av, "?tonlage=sachlich")).headers.get("x-material-fassung")).toBe(
      "vorschau",
    );
    expect((await abrufen(aushang, v.token, av, "?tonlage=frech")).status).toBe(404);
  });

  it("antwortet 404 ohne Sitzung, für eine fremde Aktion, ohne Zusage und in Produktion", async () => {
    const a = await angemeldet();
    const b = await angemeldet();
    const av = await aktion(a.verein);
    for (const route of [aushang, bild] as Route[]) {
      expect((await abrufen(route, null, av)).status).toBe(404);
      expect((await abrufen(route, b.token, av)).status).toBe(404);
      expect((await abrufen(route, a.token, "keine-uuid")).status).toBe(404);
    }
    const ohneZusage = await aktion(b.verein, { zugesagt: false });
    expect((await abrufen(aushang, b.token, ohneZusage)).status).toBe(404);

    vi.stubEnv("APP_UMGEBUNG", "produktion");
    expect((await abrufen(aushang, a.token, av)).status).toBe(404);
  });

  it("antwortet 422 bei einem Namen außerhalb der Schrift, ohne Abruf nach außen", async () => {
    const v = await angemeldet();
    const av = await aktion(v.verein);
    await db.sql`update verein set name = 'SV 😀' where id = ${v.verein}`;
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await abrufen(aushang, v.token, av);
    expect(r.status).toBe(422);
    expect(fehler.mock.calls.flat().join(" ")).not.toContain("😀");
    fehler.mockRestore();
    const extern = vi.mocked(globalThis.fetch).mock.calls.filter((c) => !String(c[0]).startsWith("data:"));
    expect(extern).toEqual([]);
  });
});
