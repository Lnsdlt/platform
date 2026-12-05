import { afterEach, describe, expect, it, vi } from "vitest";
import { register } from "./instrumentation";

describe("register beim Start der Anwendung", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("bricht den Start bei unbekannter APP_UMGEBUNG ab", () => {
    vi.stubEnv("APP_UMGEBUNG", "prod");
    expect(() => register()).toThrow(/APP_UMGEBUNG/);
  });

  it("startet bei gültiger oder fehlender APP_UMGEBUNG", () => {
    vi.stubEnv("APP_UMGEBUNG", "test");
    expect(() => register()).not.toThrow();
    vi.stubEnv("APP_UMGEBUNG", "");
    expect(() => register()).not.toThrow();
  });
});
