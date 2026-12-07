import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hometurf",
  description: "Sponsoring-Aktionen für Sportvereine",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {children}
        {/* Auf jeder Seite (Plan Bauschritt 5, 5-E). Schlichtes HTML ohne eigene Gestaltung [P4]. */}
        <footer>
          <p>
            <a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a>
          </p>
        </footer>
      </body>
    </html>
  );
}
