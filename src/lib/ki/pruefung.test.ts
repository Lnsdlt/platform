import { describe, expect, it } from "vitest";
import { KANAELE, TONLAGEN } from "@/lib/material/texte";
import { ersatzAnbieter } from "./ersatz";
import { HOECHSTLAENGE, pruefeVorschlag } from "./pruefung";
import { kiEingabe } from "./schnittstelle";

// Bauschritt 3, E: Prüfung jedes KI-Vorschlags (docs/plan-bauschritt-3.md, Abschnitt 6).

const PFLICHT = ["verein", "sponsor", "zeitraum", "link", "betrag", "obergrenze"];
const GUT =
  "Mach mit für {verein}! {sponsor} gibt {betrag} je Teilnahme, bis zu {obergrenze}. Zeitraum: {zeitraum}. {link}";

function pruefe(text: unknown, kanal: (typeof KANAELE)[number] = "whatsapp") {
  return pruefeVorschlag(text, { kanal, pflicht: PFLICHT });
}

describe("pruefeVorschlag", () => {
  it("nimmt einen Rahmen mit jedem Pflicht-Platzhalter genau einmal an", () => {
    expect(pruefe(GUT)).toEqual({ ok: true, rahmentext: GUT });
    expect(pruefe(`  ${GUT}\r\n`)).toEqual({ ok: true, rahmentext: GUT });
    expect(pruefe(GUT.replace(". Zeitraum", ".\r\nZeitraum"))).toEqual({
      ok: true,
      rahmentext: GUT.replace(". Zeitraum", ".\nZeitraum"),
    });
  });

  it("lehnt fehlende, doppelte, unbekannte und kaputte Platzhalter ab", () => {
    for (const text of [
      GUT.replace("{link}", ""),
      `${GUT} {betrag}`,
      `${GUT} {telefon}`,
      `${GUT} {Verein}`,
      `${GUT} {}`,
      `${GUT} {verein`,
      `${GUT} }`,
      GUT.replace("{link}", "{ link }"),
    ]) {
      expect(pruefe(text), text).toEqual({ ok: false, grund: "platzhalter" });
    }
  });

  it("lehnt Zahlen, Beträge, Daten, Links, Mailadressen und #-Begriffe ab", () => {
    for (const zusatz of [
      "Schon 5 dabei!",
      "Nur noch zwei Wochen, ab 1.3.",
      "Ab ³ geht es los.",
      "Zehn Euro gibt es extra.",
      "Ein EUR mehr.",
      "Fünfzig Cent mehr.",
      "Hundert Prozent dabei.",
      "Zehn Teilnahmen bringen viel.",
      "Doppelt hält besser.",
      "Nur bis Sonntag!",
      "Heute noch mitmachen.",
      "Schreibt an vorstand@verein",
      "Zweihundert Fans sind dabei.",
      "Schon vierzig Mitglieder.",
      "Schon dreißig Mitglieder.",
      "Dreizehn Mannschaften.",
      "Ein Dutzend Teams.",
      "Mitmachen bis Weihnachten!",
      "Bis Ostern mitmachen.",
      "Nur noch diese Woche.",
      "Bis Saisonende.",
      "Ab dem ersten Advent.",
      "Noch ein Jahr.",
      "Die Frist läuft.",
      "Mittwochsrunde",
      "Ab Juni dabei.",
      "Zum ersten Mal dabei.",
      "Schon zwei Teams.",
      "Die vierte Runde.",
      "Nur bis Freitagabend.",
      "Mitmachen bis Mitternacht!",
      "Ab dem dritten Spieltag.",
      "Nur bis zum letzten Spieltag.",
      "Bis Ende des Sommers.",
      "Nur im Herbst.",
      "Bis zur Winterpause.",
      "Ab der Rückrunde.",
      "Infos unter beispiel . de",
      "Infos unter beispiel punkt de",
      "Der Sponsor verdoppelt jeden Beitrag.",
      "Den dreifachen Beitrag.",
      "Vierfache Wirkung.",
      "Der halbe Beitrag geht an die Jugend.",
      "Ein Fünfer extra.",
      "Ein Euroschein mehr.",
      "Jeder gewinnt ein Trikot.",
      "Unter allen Fans verlosen wir ein Fahrrad.",
      "Das ist keine Werbung.",
      "Alles gratis.",
      "Ein Euro mehr.",
      "Acht Teams sind dabei.",
      "Die halbe Stadt macht mit.",
      "Doppelt so viele Fans.",
      "Jeder Fan gewinnt.",
      "Mehr unter beispiel . shop",
      "Satt 100 %.",
      "Mehr als $ oder £.",
      "Bis Ende März!",
      "Ab Mai geht es los.",
      "#Werbung",
      "Fragen an info@beispiel.invalid",
      "Mehr auf www.beispiel",
      "Siehe https:/beispiel",
      "Alles auf beispiel.de",
      "Mehr unter verein.online",
      "<b>fett</b>",
    ]) {
      expect(pruefe(`${GUT} ${zusatz}`), zusatz).toEqual({ ok: false, grund: "verboten" });
    }
  });

  it("lässt Wörter zu, die nur ähnlich aussehen", () => {
    for (const zusatz of [
      "Gemeinsam stark für unseren Verein.",
      "Ganz fleißig und regelmäßig.",
      "z.B. gern.",
      "Jetzt mitmachen!",
      "Danke an alle Fans.",
      "Unterstützt euren Verein!",
      "Danke für eure Unterstützung!",
      "Achtung, jetzt!",
      "Unsere Mannschaft beim Elfmeter.",
      "Stark bis zur Halbzeit.",
      "Ein Doppelpass für den Verein.",
      "Gemeinsam gewinnen wir.",
      "Sei dabei. Info folgt.",
      "Jetzt. Online mitmachen.",
      "Unsere Junioren freuen sich.",
      "Wir erstellen gemeinsam etwas.",
      "Jeder Zweikampf zählt.",
      "Das ganze Viertel macht mit.",
    ]) {
      expect(pruefe(`${GUT} ${zusatz}`), zusatz).toMatchObject({ ok: true });
    }
  });

  it("begrenzt die Länge je Kanal", () => {
    for (const kanal of KANAELE) {
      const rest = HOECHSTLAENGE[kanal] - [...GUT].length;
      expect(pruefe(GUT + " " + "a".repeat(rest - 1), kanal)).toMatchObject({ ok: true });
      expect(pruefe(GUT + " " + "a".repeat(rest), kanal)).toEqual({ ok: false, grund: "laenge" });
    }
    expect(HOECHSTLAENGE.aushang).toBeLessThanOrEqual(HOECHSTLAENGE.instagram);
  });

  it("lehnt Steuer- und Formatzeichen und Zeichen außerhalb der Schrift in jedem Kanal ab", () => {
    for (const z of ["\u202e", "\u200b", "\u0007", "\t"]) {
      expect(pruefe(`${GUT} a${z}b`)).toEqual({ ok: false, grund: "zeichen" });
    }
    // Nur Zeichen aus der Schrift, in jedem Kanal: keine Emoji, keine Zeichen in voller Breite.
    for (const kanal of KANAELE) {
      for (const z of ["Toll \u{1F389}", "\uff03Mitmachen", "vorstand\uff20verein", "beispiel\u3002de"]) {
        expect(pruefe(`${GUT} ${z}`, kanal), `${kanal} ${z}`).toEqual({ ok: false, grund: "zeichen" });
      }
    }
    expect(pruefe(`${GUT} Toll \u{1F389}`, "aushang")).toEqual({ ok: false, grund: "zeichen" });
    expect(pruefe(`${GUT} \u0138`, "aushang")).toEqual({ ok: false, grund: "zeichen" });
    expect(pruefe(`${GUT} Grüße`, "aushang")).toMatchObject({ ok: true });
  });

  it("lehnt leere Antworten und Nicht-Texte ab", () => {
    for (const x of ["", "   ", null, undefined, 42, { text: GUT }]) {
      expect(pruefe(x)).toEqual({ ok: false, grund: "leer" });
    }
  });

  it("lässt die festen Antworten des Ersatzes in jedem Kanal und jeder Tonlage durch", async () => {
    for (const kanal of KANAELE) {
      for (const tonlage of TONLAGEN) {
        const text = await ersatzAnbieter.textvorschlagen(
          kiEingabe(kanal, tonlage, PFLICHT),
          new AbortController().signal,
        );
        expect(pruefe(text, kanal), `${kanal} ${tonlage}`).toMatchObject({ ok: true });
      }
    }
    const anderer = await ersatzAnbieter.textvorschlagen(
      kiEingabe("aushang", "locker", ["verein", "link"]),
      new AbortController().signal,
    );
    expect(pruefeVorschlag(anderer, { kanal: "aushang", pflicht: ["verein", "link"] })).toMatchObject({ ok: true });
  });
});
