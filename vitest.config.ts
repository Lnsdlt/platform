import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Lokale Werte wie TEST_DATABASE_URL aus .env.local. Gesetzte Umgebungsvariablen gehen vor.
const ENV_LOKAL = fileURLToPath(new URL("./.env.local", import.meta.url));
if (existsSync(ENV_LOKAL)) process.loadEnvFile(ENV_LOKAL);

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globalSetup: ["src/lib/db/test-global-setup.ts"],
    // Tests mit Datenbank legen je Testdatei eine eigene Datenbank an.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
