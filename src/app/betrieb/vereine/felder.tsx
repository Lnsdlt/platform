import { FELD } from "./texte";

// Raster für Formularfelder: am Handy untereinander, ab sm nebeneinander. Die Felder selbst
// gestaltet die zentrale Formularregel im Betreiber-Layout.
export const FELDRASTER =
  "grid max-w-[760px] gap-x-3 sm:grid-cols-2 [&>p]:my-1.5 [&_label]:flex [&_label]:flex-col [&_label]:gap-1";

/** Felder einer Ansprechperson. */
export function PersonFelder() {
  return (
    <div className={FELDRASTER}>
      <p>
        <label>
          Vorname <input type="text" name={FELD.vorname} required maxLength={100} autoComplete="off" />
        </label>
      </p>
      <p>
        <label>
          Nachname <input type="text" name={FELD.nachname} required maxLength={100} autoComplete="off" />
        </label>
      </p>
      <p>
        <label>
          E-Mail-Adresse <input type="email" name={FELD.email} required maxLength={254} autoComplete="off" />
        </label>
      </p>
    </div>
  );
}

export function VereinFelder({ name, kurzname }: { name?: string; kurzname?: string }) {
  return (
    <div className={FELDRASTER}>
      <p>
        <label>
          Name <input type="text" name={FELD.name} required maxLength={200} defaultValue={name} />
        </label>
      </p>
      <p>
        <label>
          Kurzname <input type="text" name={FELD.kurzname} required maxLength={60} defaultValue={kurzname} />
        </label>
      </p>
    </div>
  );
}
