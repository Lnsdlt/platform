import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SKRIPT = fileURLToPath(new URL("../../../scripts/db-vorbereiten.ts", import.meta.url));

function starte(env: Record<string, string>) {
  return spawnSync(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", SKRIPT],
    { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env }, encoding: "utf8", timeout: 20_000 },
  );
}

describe("scripts/db-vorbereiten.ts", () => {
  it("bricht bei APP_UMGEBUNG=produktion ab, bevor es verbindet", () => {
    const lauf = starte({
      APP_UMGEBUNG: "produktion",
      TEST_DATABASE_URL: "postgres://postgres:postgres@localhost:54322/postgres",
    });
    expect(lauf.status).not.toBe(0);
    expect(lauf.stderr).toMatch(/produktion/);
  });

  it("bricht bei einem fremden Host ab, ohne das Passwort zu nennen", () => {
    const lauf = starte({
      TEST_DATABASE_URL: "postgres://postgres:geheim@db.beispiel.supabase.co:5432/postgres",
    });
    expect(lauf.status).not.toBe(0);
    expect(lauf.stderr).toMatch(/nicht erlaubt/);
    expect(lauf.stderr).not.toContain("geheim");
  });
});
