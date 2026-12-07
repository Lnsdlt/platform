import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Route /api/fristen (Plan 4a, Abschnitt 9): wartet zuerst auf die Anfrage (connection), damit
// sie unter cacheComponents nie beim Build entsteht, gibt nur Zahlen ohne Zwischenspeicher
// heraus und ist ohne CRON_SECRET aus. Den Ablauf gegen die Datenbank prüft
// src/lib/fristen/lauf.test.ts.

const reihenfolge: string[] = [];
const connection = vi.fn(async () => void reihenfolge.push("connection"));
vi.mock("next/server", () => ({ connection }));

const antwort = vi.fn();
vi.mock("@/lib/fristen/lauf", () => ({
  fristenAnfrage: async (e: { kopf: string | null }) => {
    reihenfolge.push("anfrage");
    return antwort(e);
  },
}));
vi.mock("@/lib/server/abhaengigkeiten", () => ({ serverDatenbank: () => null }));

const { GET } = await import("./route");

function anfrage(kopf?: string): Request {
  return new Request("http://localhost:3000/api/fristen", { headers: kopf ? { authorization: kopf } : {} });
}

beforeEach(() => {
  reihenfolge.length = 0;
  antwort.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/fristen", () => {
  it("wartet zuerst auf die Anfrage und reicht den Kopf weiter", async () => {
    antwort.mockResolvedValue({ status: 401 });
    await GET(anfrage("Bearer abc"));
    expect(reihenfolge).toEqual(["connection", "anfrage"]);
    expect(antwort.mock.calls[0][0].kopf).toBe("Bearer abc");
  });

  it("antwortet ohne Inhalt bei 401, 404 und 503, immer ohne Zwischenspeicher", async () => {
    for (const status of [401, 404, 503]) {
      antwort.mockResolvedValue({ status });
      const r = await GET(anfrage());
      expect(r.status).toBe(status);
      expect(await r.text()).toBe("");
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("gibt bei Erfolg nur die Zahlen als JSON heraus", async () => {
    antwort.mockResolvedValue({ status: 200, daten: { fans: 2, abgleich: null } });
    const r = await GET(anfrage("Bearer abc"));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ fans: 2, abgleich: null });
  });
});

describe("Zeitplan in vercel.json", () => {
  const vercel = JSON.parse(readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8"));

  it("behält die Region fra1 und ruft /api/fristen täglich um 03:17 UTC auf", () => {
    expect(vercel.regions).toEqual(["fra1"]);
    expect(vercel.crons).toEqual([{ path: "/api/fristen", schedule: "17 3 * * *" }]);
  });
});
