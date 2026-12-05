import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Lokale Werte wie TEST_DATABASE_URL aus .env.local. Gesetzte Umgebungsvariablen gehen vor.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globalSetup: ["src/lib/db/test-vorbereitung.ts"],
    // Tests mit Datenbank legen je Testdatei eine eigene Datenbank an.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
