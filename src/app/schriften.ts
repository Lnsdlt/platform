import localFont from "next/font/local";

// Schriften aus dem Repository, kein Abruf bei Dritten (docs/design.md, Abschnitt Schriften).
// Lizenz: SIL Open Font License 1.1, Texte in src/app/schriften/.

export const pliant = localFont({
  src: "./schriften/pliant-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-pliant",
  declarations: [{ prop: "font-stretch", value: "100% 125%" }],
});

export const redditSans = localFont({
  src: "./schriften/reddit-sans-latin.woff2",
  weight: "200 900",
  style: "normal",
  display: "swap",
  variable: "--font-reddit-sans",
});
