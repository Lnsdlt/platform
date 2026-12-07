import type { NextConfig } from "next";

// Schutz für Betrieb und Sponsor (Plan 4a, Abschnitt 1): nicht einbettbar, keine Herkunft in
// Verweisen, nie zwischenspeichern. Die Code-Seite zeigt beim Einrichten das Geheimnis.
export const SCHUTZ_HEADER = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
];

export const GESCHUETZTE_PFADE = ["/betrieb", "/betrieb/:path*", "/sponsor", "/sponsor/:path*"];

const nextConfig: NextConfig = {
  async headers() {
    return GESCHUETZTE_PFADE.map((source) => ({ source, headers: SCHUTZ_HEADER }));
  },
  /* config options here */
  cacheComponents: true,
  // Im Entwicklungsmodus stünden sonst Argumente von Server Actions (etwa Tokens aus Links)
  // im Terminal.
  logging: { serverFunctions: false },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
