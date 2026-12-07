import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { entschluesseln, verschluesseln } from "./chiffre";

const SCHLUESSEL = randomBytes(32);
const ID = "00000000-0000-4000-8000-000000000001";

describe("Verschlüsselung des TOTP-Schlüssels", () => {
  it("entschlüsselt nur mit demselben Schlüssel und derselben Kennung (AAD)", () => {
    const geheimnis = randomBytes(20);
    const text = verschluesseln(SCHLUESSEL, ID, geheimnis);
    expect(text).not.toContain(geheimnis.toString("base64url"));
    expect(entschluesseln(SCHLUESSEL, ID, text)?.equals(geheimnis)).toBe(true);
    expect(entschluesseln(SCHLUESSEL, "00000000-0000-4000-8000-000000000002", text)).toBeNull();
    expect(entschluesseln(randomBytes(32), ID, text)).toBeNull();
  });

  it("weist veränderte oder kaputte Chiffrate ab", () => {
    const text = verschluesseln(SCHLUESSEL, ID, randomBytes(20));
    const teile = text.split(".");
    const kippe = (t: string) => (t[0] === "A" ? "B" : "A") + t.slice(1);
    expect(entschluesseln(SCHLUESSEL, ID, [teile[0], teile[1], kippe(teile[2]), teile[3]].join("."))).toBeNull();
    for (const kaputt of ["", "v1", "v2.a.b.c", "v1.a.b.c", text + ".x"]) {
      expect(entschluesseln(SCHLUESSEL, ID, kaputt), kaputt).toBeNull();
    }
  });

  it("ergibt für denselben Klartext jedes Mal ein anderes Chiffrat", () => {
    const geheimnis = randomBytes(20);
    expect(verschluesseln(SCHLUESSEL, ID, geheimnis)).not.toBe(verschluesseln(SCHLUESSEL, ID, geheimnis));
  });
});
