// Zeichen, die die mitgelieferte Schrift Geist ohne Nachladen zeichnet (Plan 3, Abschnitt 5).
// Satori würde fehlende Zeichen und Emoji zur Laufzeit von fremden Servern holen. Texte für
// Bilder und Namen aus der Datenbank werden deshalb vorher gegen diese Liste geprüft. Die Liste
// ist gegen die Schrift getestet (zeichen.test.ts): Jedes Zeichen wird gezeichnet, während jeder
// Abruf nach außen scheitert.

/** Bereiche als [von, bis] einschließlich. Lücken sind Zeichen ohne Glyphe in Geist. */
const BEREICHE: readonly (readonly [number, number])[] = [
  [0x20, 0x7e], // Grundlatein
  [0xa0, 0xac], // Latin-1 ohne weiches Trennzeichen U+00AD
  [0xae, 0xff],
  [0x100, 0x113], // Latin Extended-A mit Lücken
  [0x116, 0x12b],
  [0x12e, 0x137],
  [0x139, 0x13e],
  [0x141, 0x148],
  [0x14a, 0x14d],
  [0x150, 0x17e],
];

/** Einzelne Satzzeichen: Gedankenstriche, Anführungszeichen, Auslassung, Aufzählung, Euro. */
const EINZELNE = [
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2022, 0x2026, 0x2039, 0x203a, 0x20ac,
];

const ERLAUBT = new Set<number>([0x0a, ...EINZELNE]);
for (const [von, bis] of BEREICHE) for (let c = von; c <= bis; c++) ERLAUBT.add(c);

/** Alle erlaubten Zeichen, für Tests. */
export function erlaubteZeichen(): string[] {
  return [...ERLAUBT].sort((a, b) => a - b).map((c) => String.fromCodePoint(c));
}

/** Zeichen des Textes, die die Schrift nicht ohne Nachladen zeichnet, jedes einmal. */
export function unerlaubteZeichen(text: string): string[] {
  const fehlend = new Set<string>();
  for (const zeichen of text) {
    if (!ERLAUBT.has(zeichen.codePointAt(0)!)) fehlend.add(zeichen);
  }
  return [...fehlend];
}

export class SchriftzeichenFehler extends Error {
  constructor(feld: string, zeichen: string[]) {
    const liste = zeichen.map((z) => `U+${z.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
    super(`${feld} enthält Zeichen, die im Material nicht darstellbar sind: ${liste.join(", ")}.`);
    this.name = "SchriftzeichenFehler";
  }
}

/** Wirft, wenn der Text Zeichen außerhalb der Schrift enthält. Die Meldung nennt nur Codepunkte. */
export function pruefeSchriftzeichen(text: string, feld: string): void {
  const fehlend = unerlaubteZeichen(text);
  if (fehlend.length > 0) throw new SchriftzeichenFehler(feld, fehlend);
}
