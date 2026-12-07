import { describe, expect, it } from "vitest";
import { berlinTag, tagText } from "./tag";

describe("Tage", () => {
  it("rechnet den Tag in Berlin und schreibt ihn deutsch", () => {
    expect(berlinTag(new Date("2026-12-08T23:30:00Z"))).toBe("2026-12-09");
    expect(berlinTag(new Date("2026-07-08T21:59:00Z"))).toBe("2026-07-08");
    expect(tagText("2026-12-09")).toBe("09.12.2026");
  });
});
