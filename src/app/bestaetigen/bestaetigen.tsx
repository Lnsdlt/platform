"use client";

import { FragmentLink } from "@/app/_teile/fragment-link";
import { bestaetigenAktion, bestaetigungslinkPruefen } from "./aktionen";
import { BestaetigenFormular } from "./formular";
import { ERGEBNIS_TEXT } from "./texte";

export function Bestaetigen() {
  return (
    <FragmentLink pruefen={bestaetigungslinkPruefen} texte={ERGEBNIS_TEXT}>
      {(token) => <BestaetigenFormular aktion={() => bestaetigenAktion(token)} />}
    </FragmentLink>
  );
}
