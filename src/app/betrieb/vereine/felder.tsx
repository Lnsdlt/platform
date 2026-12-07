import { FELD } from "./texte";

/** Felder einer Ansprechperson. Schlichtes HTML ohne eigene Gestaltung. */
export function PersonFelder() {
  return (
    <>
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
    </>
  );
}

export function VereinFelder({ name, kurzname }: { name?: string; kurzname?: string }) {
  return (
    <>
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
    </>
  );
}
