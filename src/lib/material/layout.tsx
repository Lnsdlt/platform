// Platzhalter-Layout für Aushang und Bild (Plan 3, Abschnitt 5, Q2). Bewusst schlicht und ohne
// eigene Gestaltungsentscheidungen: schwarz auf weiß oder die Vereinsfarbe, eine Spalte, die
// mitgelieferte Schrift. Diese Datei wird ersetzt, sobald der Inhaber ein Design freigibt.
// Satori kann nur Flexbox, deshalb hat jedes Element mit mehreren Kindern display: flex.

export interface LayoutWappen {
  datenUrl: string;
  breite: number;
  hoehe: number;
}

export interface AushangDaten {
  verein: string;
  kennzeichnung: string;
  /** Gefüllter Aushangtext ohne Kennzeichnung, oder null ohne Freigabe. */
  text: string | null;
  link: string;
  qr: { datenUrl: string };
  wappen: LayoutWappen | null;
  farbe: { hintergrund: string; schrift: string } | null;
  vorschau: boolean;
  hinweise: string[];
}

export interface BildDaten {
  verein: string;
  sponsor: string;
  betrag: string;
  kennzeichnung: string;
  wappen: LayoutWappen | null;
  farbe: { hintergrund: string; schrift: string } | null;
  vorschau: boolean;
  hinweise: string[];
}

/** Größe, in die das Wappen mit gleichem Seitenverhältnis passt. */
function eingepasst(w: LayoutWappen, kante: number): { width: number; height: number } {
  const faktor = Math.min(kante / w.breite, kante / w.hoehe);
  return { width: Math.max(1, Math.round(w.breite * faktor)), height: Math.max(1, Math.round(w.hoehe * faktor)) };
}

function Wappen({ wappen, kante, alt }: { wappen: LayoutWappen | null; kante: number; alt: string }) {
  if (!wappen) {
    return (
      <div
        style={{
          display: "flex",
          width: kante,
          height: kante,
          border: "4px dashed",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        Wappen fehlt
      </div>
    );
  }
  // Satori bettet nur <img> ein; next/image gibt es hier nicht.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={wappen.datenUrl} alt={alt} {...eingepasst(wappen, kante)} />;
}

function Kopf({ kennzeichnung, vorschau }: { kennzeichnung: string; vorschau: boolean }) {
  return (
    <div style={{ display: "flex", width: "100%", justifyContent: "space-between" }}>
      <div style={{ display: "flex" }}>{kennzeichnung}</div>
      {vorschau ? <div style={{ display: "flex", border: "4px solid", padding: "4px 16px" }}>VORSCHAU</div> : null}
    </div>
  );
}

function Hinweise({ hinweise }: { hinweise: string[] }) {
  if (hinweise.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {hinweise.map((h) => (
        <div key={h} style={{ display: "flex" }}>
          {h}
        </div>
      ))}
    </div>
  );
}

const SCHLICHT = { hintergrund: "#ffffff", schrift: "#000000" };

export function AushangLayout(d: AushangDaten) {
  const f = d.farbe ?? SCHLICHT;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: 80,
        backgroundColor: f.hintergrund,
        color: f.schrift,
        fontSize: 40,
      }}
    >
      <Kopf kennzeichnung={d.kennzeichnung} vorschau={d.vorschau} />
      <Wappen wappen={d.wappen} kante={360} alt={`Wappen von ${d.verein}`} />
      <div style={{ display: "flex", fontSize: 72, textAlign: "center" }}>{d.verein}</div>
      <div style={{ display: "flex", textAlign: "center", lineHeight: 1.4 }}>
        {d.text ?? "Noch kein Text freigegeben"}
      </div>
      <div style={{ display: "flex", padding: 16, backgroundColor: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={d.qr.datenUrl} alt="QR-Code zur Aktionsseite" width={480} height={480} />
      </div>
      <div style={{ display: "flex", fontSize: 28 }}>{d.link}</div>
      <Hinweise hinweise={d.hinweise} />
    </div>
  );
}

export function BildLayout(d: BildDaten) {
  const f = d.farbe ?? SCHLICHT;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: 64,
        backgroundColor: f.hintergrund,
        color: f.schrift,
        fontSize: 44,
      }}
    >
      <Kopf kennzeichnung={d.kennzeichnung} vorschau={d.vorschau} />
      <Wappen wappen={d.wappen} kante={360} alt={`Wappen von ${d.verein}`} />
      <div style={{ display: "flex", fontSize: 64, textAlign: "center" }}>{d.verein}</div>
      <div style={{ display: "flex", textAlign: "center" }}>{`${d.betrag} je bestätigter Teilnahme`}</div>
      <div style={{ display: "flex", textAlign: "center" }}>{`mit ${d.sponsor}`}</div>
      <Hinweise hinweise={d.hinweise} />
    </div>
  );
}
