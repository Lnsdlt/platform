import { afterEach, describe, expect, it, vi } from "vitest";
import { fanVorgaengeGesperrt } from "./abhaengigkeiten";

describe("Sperre der Fan-Vorgänge in Seite und Server Actions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sperrt auf Vercel-Produktion, auch ohne APP_UMGEBUNG", () => {
    vi.stubEnv("APP_UMGEBUNG", "");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(fanVorgaengeGesperrt()).toBe(true);
  });

  it("sperrt mit APP_UMGEBUNG=produktion und lässt lokal und test zu", () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    expect(fanVorgaengeGesperrt()).toBe(true);
    vi.stubEnv("APP_UMGEBUNG", "test");
    expect(fanVorgaengeGesperrt()).toBe(false);
    vi.stubEnv("APP_UMGEBUNG", "lokal");
    expect(fanVorgaengeGesperrt()).toBe(false);
  });
});
