import { describe, expect, it } from "vitest";
import { base32, FEHLVERSUCHE_JE_VORSITZUNG, hotp, otpauthAdresse, passenderZeitschritt, zeitschritt } from "./totp";

// Testvektoren aus RFC 6238, Anhang B (SHA-1, Schlüssel "12345678901234567890"), gekürzt auf
// 6 Ziffern, und aus RFC 4226, Anhang D.
const RFC_SCHLUESSEL = Buffer.from("12345678901234567890", "ascii");

describe("TOTP nach RFC 6238", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("ergibt zur Zeit %i den Code %s", (sekunden, code) => {
    expect(hotp(RFC_SCHLUESSEL, zeitschritt(new Date(sekunden * 1000)))).toBe(code);
  });

  it("ergibt die HOTP-Werte aus RFC 4226", () => {
    expect([0, 1, 2, 3, 9].map((z) => hotp(RFC_SCHLUESSEL, z))).toEqual([
      "755224",
      "287082",
      "359152",
      "969429",
      "520489",
    ]);
  });

  it("akzeptiert je einen Zeitschritt davor und danach, nicht mehr", () => {
    const jetzt = new Date(1111111111 * 1000);
    const schritt = zeitschritt(jetzt);
    for (const abstand of [-1, 0, 1]) {
      expect(passenderZeitschritt(RFC_SCHLUESSEL, hotp(RFC_SCHLUESSEL, schritt + abstand), jetzt, null)).toBe(
        schritt + abstand,
      );
    }
    for (const abstand of [-2, 2]) {
      expect(passenderZeitschritt(RFC_SCHLUESSEL, hotp(RFC_SCHLUESSEL, schritt + abstand), jetzt, null)).toBeNull();
    }
    expect(passenderZeitschritt(RFC_SCHLUESSEL, "000000", jetzt, null)).toBeNull();
  });

  it("lehnt einen Zeitschritt ab, der nicht größer ist als der zuletzt verwendete", () => {
    const jetzt = new Date(1111111111 * 1000);
    const schritt = zeitschritt(jetzt);
    const code = hotp(RFC_SCHLUESSEL, schritt);
    expect(passenderZeitschritt(RFC_SCHLUESSEL, code, jetzt, schritt)).toBeNull();
    expect(passenderZeitschritt(RFC_SCHLUESSEL, code, jetzt, schritt - 1)).toBe(schritt);
  });

  it("kodiert Base32 nach RFC 4648 ohne Auffüllzeichen", () => {
    expect(base32(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(base32(RFC_SCHLUESSEL)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });

  it("baut die Adresse für den QR-Code mit Geheimnis und Parametern", () => {
    const adresse = otpauthAdresse(RFC_SCHLUESSEL, "betrieb@beispiel.invalid");
    expect(adresse).toBe(
      "otpauth://totp/Hometurf%3Abetrieb%40beispiel.invalid?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Hometurf&algorithm=SHA1&digits=6&period=30",
    );
  });

  it("hält fünf Fehlversuche je Vorsitzung", () => {
    expect(FEHLVERSUCHE_JE_VORSITZUNG).toBe(5);
  });
});
