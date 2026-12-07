import { afterEach, describe, expect, it, vi } from "vitest";

// Scheitert die Mail nach dem Eintrag, sagt die Antwort das (Plan 4a, Abschnitt 3). Die Handlung
// selbst bleibt eingetragen, die Seite wird neu geladen. Ins Log kommt nur der Ort, keine Adresse.

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => "http://localhost:3000" }),
  cookies: async () => ({ get: () => ({ value: "A".repeat(43) }) }),
}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));

const MAIL = { an: "vorstand@beispiel.invalid", absenderName: "Hometurf", betreff: "Einladung", text: "Link" };
const senden = vi.fn();
vi.mock("@/lib/server/betrieb-abhaengigkeiten", () => ({
  betriebsAbhaengigkeiten: () => ({ umgebung: "test", versand: { senden } }),
}));
vi.mock("@/lib/betrieb/vereine", () => {
  const mitMail = async () => ({ art: "erledigt", mail: MAIL });
  return { einladen: mitMail, ansprechpersonEinsetzen: mitMail, ansprechpersonErsetzen: mitMail };
});

const a = await import("./aktionen");
const MIT_MAIL = [a.einladenAktion, a.einsetzenAktion, a.ersetzenAktion];

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("Mailversand der Vereinsverwaltung", () => {
  it("meldet erledigt, wenn die Mail hinausging", async () => {
    senden.mockResolvedValue(undefined);
    for (const aktion of MIT_MAIL) expect(await aktion(null, new FormData())).toBe("erledigt");
    expect(senden).toHaveBeenCalledTimes(3);
    expect(senden).toHaveBeenCalledWith(MAIL);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("meldet nicht_versandt, wenn der Versand scheitert, ohne Adresse im Log", async () => {
    senden.mockRejectedValue(new Error(`Versand an ${MAIL.an} gescheitert`));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const aktion of MIT_MAIL) expect(await aktion(null, new FormData())).toBe("nicht_versandt");
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledTimes(3);
    for (const [zeile] of log.mock.calls) expect(String(zeile)).not.toContain(MAIL.an);
  });
});
