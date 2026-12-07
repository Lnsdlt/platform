import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FragmentLink, LINK_TEXT } from "./fragment-link";

// Auf dem Server gibt es kein Fragment: Die Seite zeigt nur den Ladehinweis und den Hinweis für
// Browser ohne JavaScript, nie den Inhalt hinter dem Link und kein Token.
describe("FragmentLink auf dem Server", () => {
  it("zeigt Laden und den Hinweis ohne JavaScript, aber keinen Inhalt", () => {
    const eigenschaften: Parameters<typeof FragmentLink>[0] = {
      pruefen: async () => "gueltig",
      texte: { ungueltig: "u", gesperrt: "g", fehler: "f" },
      children: () => createElement("button", null, "Knopf"),
    };
    const html = renderToStaticMarkup(createElement(FragmentLink, eigenschaften));
    expect(html).toContain(`<noscript><p>${LINK_TEXT.ohne_javascript}</p></noscript>`);
    expect(html).toContain(`<p role="status">${LINK_TEXT.laden}</p>`);
    expect(html).not.toContain("Knopf");
  });
});
