import Link from "next/link";

// Reiter, Filter und Brotkrume nach docs/design.md. Alles Links mit Parametern in der URL,
// damit es ohne JavaScript geht. Reiter sind eigene Seiten, kein role="tab". Die Scroll-Behälter
// haben oben und unten Luft, damit der Fokusring nicht abgeschnitten wird.

export interface Ziel {
  href: string;
  text: string;
  aktiv?: boolean;
  zahl?: number;
}

const ZAEHLER =
  "inline-grid h-5 min-w-5 place-items-center rounded-full bg-creme px-1.5 text-[12px] leading-none font-bold tabular-nums";

/** Reiter unter dem Kopf einer Aktion. Waagerecht scrollbar am Handy. */
export function Reiter({ ziele, label }: { ziele: Ziel[]; label: string }) {
  return (
    <nav aria-label={label} className="relative -my-1.5 overflow-x-auto py-1.5">
      <ul className="m-0 flex list-none gap-1 border-b border-linie-stark p-0">
        {ziele.map((z) => (
          <li key={z.href}>
            <Link
              href={z.href}
              prefetch={false}
              aria-current={z.aktiv ? "page" : undefined}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-t-md px-3 text-[15px] leading-none font-medium whitespace-nowrap text-schwarz no-underline aria-[current=page]:font-bold aria-[current=page]:shadow-[inset_0_-3px_0_var(--color-schwarz)]"
            >
              {z.text}
              {z.zahl !== undefined && <span className={ZAEHLER}>{z.zahl}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Filter als Segmente, etwa „Braucht Aufmerksamkeit (6)“ | „Alle (28)“. */
export function Filter({ ziele, label }: { ziele: Ziel[]; label: string }) {
  return (
    <nav aria-label={label} className="relative -my-1.5 max-w-full overflow-x-auto py-1.5">
      <ul className="m-0 inline-flex list-none gap-0.5 rounded-full bg-creme p-[3px]">
        {ziele.map((z) => (
          <li key={z.href}>
            <Link
              href={z.href}
              prefetch={false}
              aria-current={z.aktiv ? "true" : undefined}
              className="inline-flex min-h-11 items-center rounded-full px-3.5 text-[14px] leading-none font-semibold whitespace-nowrap text-schwarz no-underline aria-[current=true]:bg-schwarz aria-[current=true]:text-creme"
            >
              {z.text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Brotkrume. Der letzte Eintrag ist die aktuelle Seite. Am Handy steht nur der erste. */
export function Brotkrume({ ziele }: { ziele: Omit<Ziel, "aktiv" | "zahl">[] }) {
  return (
    <nav aria-label="Brotkrume">
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 p-0 text-[14px]">
        {ziele.map((z, i) => {
          const letzter = i === ziele.length - 1;
          return (
            <li
              key={z.href}
              className={`${i > 0 ? "hidden before:mr-2 before:text-grau before:content-['/'] lg:inline" : ""}`}
            >
              {letzter ? (
                <span aria-current="page" className="text-grau">
                  {z.text}
                </span>
              ) : (
                <Link
                  href={z.href}
                  prefetch={false}
                  className="inline-flex min-h-11 items-center font-semibold text-inherit underline decoration-[1.5px] underline-offset-[3px]"
                >
                  {z.text}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
