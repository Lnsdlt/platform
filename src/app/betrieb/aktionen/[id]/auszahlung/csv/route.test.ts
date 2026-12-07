import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// CSV der Auszahlungsliste über den Route Handler: Kopfzeilen, Dateiname und Ablehnungen. Inhalt
// und Format prüft src/lib/betrieb/auszahlung.test.ts.

const auszahlungslisteLesen = vi.fn();
vi.mock("@/lib/betrieb/auszahlung", async (original) => ({
  ...(await original<typeof import("@/lib/betrieb/auszahlung")>()),
  auszahlungslisteLesen,
}));

const { GET } = await import("./route");
const ID = "00000000-0000-4000-8000-000000000001";
const LISTE = {
  aktion_id: ID,
  titel: "Beispiel",
  eingefroren_am: "2026-12-09T10:00:00Z",
  vereine: [
    {
      abrechnung_verein_id: "x",
      verein: "SV Beispiel",
      kennung: "sv-beispiel",
      gezaehlt: 3,
      gestrichen: 0,
      grundbetrag_cent: 900,
      korrekturen_cent: 0,
      summe_cent: 900,
      vermerkt_cent: 0,
      offen_cent: 900,
      letzter_vermerk: null,
      korrekturen: [],
      vermerke: [],
    },
  ],
};

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "test");
  vi.stubEnv("DATABASE_URL", "postgres://niemand@localhost:1/keine");
  vi.stubEnv("PRUEFWERT_SCHLUESSEL", "test-pruefwert-schluessel-nur-fuer-tests-0001");
  vi.stubEnv("TOKEN_SCHLUESSEL", "test-token-schluessel-nur-fuer-tests-000000002");
  vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
  vi.stubEnv("SITZUNG_SCHLUESSEL", "test-sitzung-schluessel-nur-fuer-tests-0000004");
  vi.stubEnv("BETREIBER_SCHLUESSEL", "test-betreiber-schluessel-nur-fuer-tests-00005");
  vi.stubEnv("BETREIBER_ADRESSEN", "betrieb@beispiel.invalid");
  vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
  vi.stubEnv("MAIL_VERSAND", "speicher");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function anfrage() {
  return GET(
    new NextRequest(`http://localhost:3000/betrieb/aktionen/${ID}/auszahlung/csv`, {
      headers: { cookie: `__Host-hometurf_betrieb=${"A".repeat(43)}` },
    }),
    { params: Promise.resolve({ id: ID }) },
  );
}

describe("CSV der Auszahlungsliste", () => {
  it("liefert die Datei mit no-store, nosniff, text/csv und Dateinamen mit Stichtag", async () => {
    auszahlungslisteLesen.mockResolvedValue(LISTE);
    const r = await anfrage();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(r.headers.get("content-disposition")).toBe(`attachment; filename="auszahlung-${ID}-2026-12-09.csv"`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain("SV Beispiel;sv-beispiel;3;0;9,00;0,00;9,00;;9,00\r\n");
    expect(auszahlungslisteLesen).toHaveBeenCalledWith(expect.anything(), "A".repeat(43), ID);
  });

  it("ohne Sitzung 404, vor dem Einfrieren 409, beides ohne Datei und mit no-store", async () => {
    auszahlungslisteLesen.mockResolvedValue(null);
    const ohne = await anfrage();
    expect(ohne.status).toBe(404);
    expect(ohne.headers.get("cache-control")).toBe("no-store");
    expect(ohne.headers.get("content-disposition")).toBeNull();
    auszahlungslisteLesen.mockResolvedValue({ ...LISTE, eingefroren_am: null, vereine: null });
    const vorher = await anfrage();
    expect(vorher.status).toBe(409);
    expect(vorher.headers.get("content-disposition")).toBeNull();
  });

  it("bei einem Fehler 500 ohne Einzelheiten", async () => {
    auszahlungslisteLesen.mockRejectedValue(new Error("geheim"));
    const r = await anfrage();
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("geheim");
  });
});
