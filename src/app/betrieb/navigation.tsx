"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Navigation des Betriebs (Entwurf BV5): am Laptop in der schmalen dunklen Leiste oben, am Handy
// als feste Leiste unten. Der aktuelle Bereich folgt dem Pfad. Zähler am Punkt „Offen“.

const ZIELE = [
  { href: "/betrieb", text: "Offen", aktiv: (p: string) => p === "/betrieb" },
  { href: "/betrieb/aktionen", text: "Aktionen", aktiv: (p: string) => p.startsWith("/betrieb/aktionen") },
  { href: "/betrieb/vereine", text: "Vereine", aktiv: (p: string) => p.startsWith("/betrieb/vereine") },
  { href: "/betrieb/protokoll", text: "Protokoll", aktiv: (p: string) => p.startsWith("/betrieb/protokoll") },
];

function Zaehler({ zahl, klein }: { zahl: number; klein?: boolean }) {
  return (
    <span
      className={`inline-grid place-items-center rounded-full font-bold tabular-nums leading-none ${
        klein ? "ml-1 h-[18px] min-w-[18px] bg-creme px-1.5 text-[11px] text-schwarz" : "h-[22px] min-w-[22px] px-1.5 text-[12px]"
      }`}
    >
      {zahl}
    </span>
  );
}

/** Leiste oben am Laptop. */
export function NavigationOben({ zaehler }: { zaehler: number }) {
  const pfad = usePathname();
  return (
    <nav aria-label="Bereiche" className="hidden lg:block">
      <ul className="m-0 flex list-none gap-0.5 p-0">
        {ZIELE.map((z) => (
          <li key={z.href}>
            <Link
              href={z.href}
              prefetch={false}
              aria-current={z.aktiv(pfad) ? "page" : undefined}
              className="group inline-flex min-h-11 items-center gap-2 rounded-full px-3.5 text-[15px] leading-none font-semibold text-creme no-underline aria-[current=page]:bg-creme aria-[current=page]:text-schwarz"
            >
              {z.text}
              {z.href === "/betrieb" && zaehler > 0 && (
                <span className="contents [&>span]:bg-flaeche-dunkel [&>span]:text-creme group-aria-[current=page]:[&>span]:bg-schwarz">
                  <Zaehler zahl={zaehler} />
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Feste Leiste unten am Handy. */
export function NavigationUnten({ zaehler }: { zaehler: number }) {
  const pfad = usePathname();
  return (
    <nav
      aria-label="Bereiche"
      className="auf-dunkel sticky bottom-0 z-20 mt-6 border-t border-linie-dunkel bg-schwarz px-1 pt-1 pb-2 lg:hidden"
    >
      <ul className="m-0 flex list-none p-0">
        {ZIELE.map((z) => (
          <li key={z.href} className="min-w-0 flex-1">
            <Link
              href={z.href}
              prefetch={false}
              aria-current={z.aktiv(pfad) ? "page" : undefined}
              className="group flex min-h-14 flex-col items-center justify-center gap-[5px] text-[13px] leading-[1.1] font-semibold text-creme no-underline aria-[current=page]:font-extrabold"
            >
              <i aria-hidden="true" className="block h-[3px] w-6 rounded-sm bg-transparent group-aria-[current=page]:bg-creme" />
              <span className="flex items-center">
                {z.text}
                {z.href === "/betrieb" && zaehler > 0 && <Zaehler zahl={zaehler} klein />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
