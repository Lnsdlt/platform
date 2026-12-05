import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Tests mit Datenbank legen je Test eine eigene Datenbank an.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
