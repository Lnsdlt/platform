// Bekannte Wegwerf-Domains [P3]. Adressen dieser Domains werden nur markiert, nicht
// abgewiesen, damit Hometurf sie in Schritt 4 prüfen kann [H G6].
// Die Liste pflegt der Inhaber über Pull Requests.
const WEGWERF_DOMAINS = new Set([
  "10minutemail.com",
  "dispostable.com",
  "getnada.com",
  "guerrillamail.com",
  "mailinator.com",
  "maildrop.cc",
  "sharklasers.com",
  "spambog.com",
  "temp-mail.org",
  "throwawaymail.com",
  "trash-mail.com",
  "trashmail.com",
  "wegwerfmail.de",
  "yopmail.com",
]);

/** Prüft die Domain und alle übergeordneten Domains gegen die Liste. */
export function istWegwerfDomain(domain: string): boolean {
  const teile = domain.toLowerCase().split(".");
  for (let i = 0; i < teile.length - 1; i++) {
    if (WEGWERF_DOMAINS.has(teile.slice(i).join("."))) return true;
  }
  return false;
}
