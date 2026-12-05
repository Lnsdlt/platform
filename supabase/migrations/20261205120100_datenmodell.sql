-- Datenmodell für Bauschritt 2 (Durchstich Fan). Siehe docs/plan-bauschritt-2.md, Abschnitt 2.
-- Geldbeträge in ganzen Cent (Regel 14). Keine Standardwerte für Produktwerte:
-- Jede Einstellung einer Aktion muss beim Anlegen ausdrücklich gesetzt werden.
-- Keine Bankverbindungen (Regel 13).

create table public.sponsor (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  logo_pfad text check (logo_pfad is null or length(logo_pfad) between 1 and 500),
  erstellt_am timestamptz not null default now()
);

create table public.verein (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  kurzname text not null check (length(kurzname) between 1 and 60),
  erstellt_am timestamptz not null default now()
);

-- Einwilligungstexte sind versioniert und unveränderlich (Regel 6).
-- Eine Änderung ist immer eine neue Version.
create table public.einwilligungstext (
  id uuid primary key default gen_random_uuid(),
  art text not null check (art in ('datenschutz', 'werbung', 'verlosung')),
  version integer not null check (version > 0),
  text text not null check (length(text) > 0),
  pruefsumme text not null generated always as (encode(extensions.digest(text, 'sha256'), 'hex')) stored,
  erstellt_am timestamptz not null default now(),
  unique (art, version),
  unique (id, art)
);

create table public.aktion (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references public.sponsor (id),
  titel text not null check (length(titel) between 1 and 200),
  kampagnentyp text not null check (kampagnentyp in ('geld_je_teilnahme')),
  status text not null default 'entwurf' check (status in ('entwurf', 'freigeschaltet')),

  -- Zeitraum und Fristen
  beginn timestamptz not null,
  ende timestamptz not null,
  nachfrist_stunden integer not null check (nachfrist_stunden >= 0),
  frist_unbestaetigt_tage integer not null check (frist_unbestaetigt_tage > 0),
  pruef_frist_tage integer not null check (pruef_frist_tage >= 0),
  loeschfrist_ohne_werbung_tage integer not null check (loeschfrist_ohne_werbung_tage >= 0),

  -- Einwilligung und Altersabfrage
  werbe_einwilligung text not null check (werbe_einwilligung in ('pflicht', 'kuer')),
  altersabfrage boolean not null,
  mindestalter integer check (mindestalter between 1 and 99),

  -- Verlosung
  verlosung boolean not null,
  verlosung_an_werbung_gekoppelt boolean not null,

  -- Geltende Fassungen der Einwilligungstexte. Die Art wird über den Fremdschlüssel erzwungen.
  text_datenschutz_id uuid not null,
  text_datenschutz_art text not null generated always as ('datenschutz') stored,
  text_werbung_id uuid not null,
  text_werbung_art text not null generated always as ('werbung') stored,
  text_verlosung_id uuid,
  text_verlosung_art text not null generated always as ('verlosung') stored,

  erstellt_am timestamptz not null default now(),

  check (ende > beginn),
  check (verlosung or not verlosung_an_werbung_gekoppelt),
  check (verlosung = (text_verlosung_id is not null)),
  check (altersabfrage = (mindestalter is not null)),
  foreign key (text_datenschutz_id, text_datenschutz_art) references public.einwilligungstext (id, art),
  foreign key (text_werbung_id, text_werbung_art) references public.einwilligungstext (id, art),
  foreign key (text_verlosung_id, text_verlosung_art) references public.einwilligungstext (id, art)
);

-- Einstellungen des Kampagnentyps "Geld je Teilnahme": fester Betrag je bestätigter Teilnahme
-- für den Verein, mit Obergrenze je Verein, ohne Schwelle.
create table public.aktion_geld_je_teilnahme (
  aktion_id uuid primary key references public.aktion (id),
  betrag_cent integer not null check (betrag_cent > 0),
  obergrenze_cent integer not null check (obergrenze_cent > 0),
  check (obergrenze_cent >= betrag_cent)
);

create table public.aktion_je_verein (
  id uuid primary key default gen_random_uuid(),
  aktion_id uuid not null references public.aktion (id),
  verein_id uuid not null references public.verein (id),
  kennung text not null unique check (kennung ~ '^[a-z0-9]([a-z0-9-]{1,58})[a-z0-9]$'),
  zugesagt_am timestamptz,
  erstellt_am timestamptz not null default now(),
  unique (aktion_id, verein_id),
  unique (id, aktion_id, verein_id)
);

-- Ein Fan gehört genau einem Verein. Dieselbe Person bei zwei Vereinen sind zwei Zeilen.
create table public.fan (
  id uuid primary key default gen_random_uuid(),
  verein_id uuid not null references public.verein (id),
  vorname text not null check (length(vorname) between 1 and 100),
  nachname text not null check (length(nachname) between 1 and 100),
  email text not null check (length(email) between 3 and 254),
  email_normalisiert text not null check (length(email_normalisiert) between 3 and 254),
  erstellt_am timestamptz not null default now(),
  unique (verein_id, email_normalisiert),
  unique (id, verein_id)
);

-- Grundlage des Geldzählers (Regel 10). Nach dem Löschen eines Fans bleibt die Teilnahme
-- ohne Fan als anonyme Zahl stehen.
create table public.teilnahme (
  id uuid primary key default gen_random_uuid(),
  aktion_je_verein_id uuid not null,
  aktion_id uuid not null,
  verein_id uuid not null,
  fan_id uuid,
  angemeldet_am timestamptz not null default now(),
  bestaetigt_am timestamptz,
  -- Abweichender Name einer erneuten Anmeldung, gilt erst nach der Bestätigung
  vorname_vorlaeufig text check (length(vorname_vorlaeufig) between 1 and 100),
  nachname_vorlaeufig text check (length(nachname_vorlaeufig) between 1 and 100),
  -- Prüfmerkmale für die Prüfung auffälliger Teilnahmen [P7], gelöscht zur Prüffrist
  pruef_domain text check (length(pruef_domain) between 1 and 253),
  pruef_wegwerf boolean,
  pruef_ip_wert text check (length(pruef_ip_wert) between 1 and 128),
  unique (aktion_je_verein_id, fan_id),
  unique (id, aktion_id),
  unique (id, verein_id),
  foreign key (aktion_je_verein_id, aktion_id, verein_id)
    references public.aktion_je_verein (id, aktion_id, verein_id),
  foreign key (fan_id, verein_id) references public.fan (id, verein_id) on delete set null (fan_id)
);

-- Prüfwert der Adresse je Aktion für bestätigte Teilnahmen (Regel 15).
-- Eindeutig je Aktion: Eine Adresse zählt in einer Aktion nur einmal, über alle Vereine.
-- Kein Verein liest diese Tabelle.
create table public.adress_pruefwert (
  aktion_id uuid not null references public.aktion (id),
  pruefwert text not null check (pruefwert ~ '^[0-9a-f]{64}$'),
  teilnahme_id uuid not null unique,
  erstellt_am timestamptz not null default now(),
  primary key (aktion_id, pruefwert),
  foreign key (teilnahme_id, aktion_id) references public.teilnahme (id, aktion_id)
);

-- Nachweis der Einwilligungen. Nur anfügen. Nach dem Löschen des Fans bleibt der Nachweis
-- ohne Name und Adresse, nur mit Prüfwert, bis zum Ende der Prüffrist [P6].
create table public.einwilligung_ereignis (
  id uuid primary key default gen_random_uuid(),
  verein_id uuid not null references public.verein (id),
  fan_id uuid,
  teilnahme_id uuid,
  adress_pruefwert text check (adress_pruefwert ~ '^[0-9a-f]{64}$'),
  einwilligungstext_id uuid not null references public.einwilligungstext (id),
  art text not null check (art in ('erteilt', 'bestaetigt', 'widerrufen')),
  alter_bestaetigt boolean,
  zeitpunkt timestamptz not null default now(),
  check (fan_id is not null or adress_pruefwert is not null),
  foreign key (fan_id, verein_id) references public.fan (id, verein_id) on delete set null (fan_id),
  foreign key (teilnahme_id, verein_id) references public.teilnahme (id, verein_id)
);

-- Links aus Mails. Gespeichert wird nur der Prüfwert des Tokens, im Klartext steht es nur in der Mail.
create table public.link_token (
  id uuid primary key default gen_random_uuid(),
  pruefwert text not null unique check (pruefwert ~ '^[0-9a-f]{64}$'),
  zweck text not null check (zweck in ('bestaetigen', 'abmelden', 'loeschen', 'auskunft')),
  verein_id uuid not null references public.verein (id),
  teilnahme_id uuid,
  -- Jeder Link hängt am Fan, damit er beim Löschen des Fans verfällt (Plan 4.7).
  fan_id uuid not null,
  ablauf timestamptz,  -- leer: läuft nicht ab, nur für Abmelden und Löschen
  verbraucht_am timestamptz,
  erstellt_am timestamptz not null default now(),
  -- Bestätigungs- und Auskunftslinks laufen ab. Ein Bestätigungslink gehört zu einer
  -- Teilnahme, die Obergrenze seines Ablaufs prüft intern.pruefe_link_token. Die Obergrenze
  -- für Auskunftslinks kommt mit Abschnitt E als Einstellung.
  check (zweck not in ('bestaetigen', 'auskunft') or ablauf is not null),
  check (zweck <> 'bestaetigen' or teilnahme_id is not null),
  foreign key (teilnahme_id, verein_id) references public.teilnahme (id, verein_id) on delete cascade,
  foreign key (fan_id, verein_id) references public.fan (id, verein_id) on delete cascade
);

-- Ratenbegrenzung. Nur Prüfwerte, keine Adressen oder IPs im Klartext.
create table public.anfrage_zaehler (
  art text not null check (art in ('adresse', 'ip')),
  schluessel text not null check (schluessel ~ '^[0-9a-f]{64}$'),
  fenster_beginn timestamptz not null,
  anzahl integer not null check (anzahl > 0),
  primary key (art, schluessel, fenster_beginn)
);

-- Werte für den ganzen Betrieb. Genau eine Zeile. Werte setzt der Betreiber, nicht der Code.
create table public.betrieb_einstellung (
  id boolean primary key default true check (id),
  raten_mails_je_adresse integer not null check (raten_mails_je_adresse > 0),
  raten_anmeldungen_je_ip integer not null check (raten_anmeldungen_je_ip > 0),
  raten_fenster_minuten integer not null check (raten_fenster_minuten > 0),
  raten_loeschfrist_stunden integer not null check (raten_loeschfrist_stunden > 0),
  mindestzeit_ausfuellen_sekunden integer not null check (mindestzeit_ausfuellen_sekunden >= 0)
);

-- Unveränderliche Einwilligungstexte (Regel 6): Ändern, Löschen und Leeren sind gesperrt.
create or replace function intern.sperre_einwilligungstext() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Einwilligungstexte sind unveränderlich. Eine Änderung ist eine neue Version (Regel 6).'
    using errcode = 'restrict_violation';
end
$$;

create trigger einwilligungstext_unveraenderlich
  before update or delete on public.einwilligungstext
  for each row execute function intern.sperre_einwilligungstext();

create trigger einwilligungstext_nicht_leeren
  before truncate on public.einwilligungstext
  for each statement execute function intern.sperre_einwilligungstext();

-- Ab der Freischaltung ist eine Aktion mit allen Einstellungen gesperrt (Regeln 10 und 12).
-- Sie kann nicht mehr in den Entwurf zurück und nicht gelöscht werden.
create or replace function intern.sperre_freigeschaltete_aktion() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Aktionen können nicht geleert werden.' using errcode = 'restrict_violation';
  end if;
  if old.status = 'freigeschaltet' then
    raise exception 'Die Aktion ist freigeschaltet. Ihre Einstellungen sind gesperrt.'
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger aktion_gesperrt
  before update or delete on public.aktion
  for each row execute function intern.sperre_freigeschaltete_aktion();

create trigger aktion_nicht_leeren
  before truncate on public.aktion
  for each statement execute function intern.sperre_freigeschaltete_aktion();

create or replace function intern.sperre_geld_je_teilnahme() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  aktion_status text;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Einstellungen können nicht geleert werden.' using errcode = 'restrict_violation';
  end if;
  -- Mit Sperre lesen: Eine gleichzeitige Freischaltung muss erst abgeschlossen sein.
  select a.status into aktion_status from public.aktion a
    where a.id = case when tg_op = 'INSERT' then new.aktion_id else old.aktion_id end
    for share;
  if aktion_status = 'freigeschaltet' then
    raise exception 'Die Aktion ist freigeschaltet. Ihre Einstellungen sind gesperrt.'
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' and new.aktion_id <> old.aktion_id then
    raise exception 'Einstellungen gehören fest zu ihrer Aktion.' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger geld_je_teilnahme_gesperrt
  before insert or update or delete on public.aktion_geld_je_teilnahme
  for each row execute function intern.sperre_geld_je_teilnahme();

create trigger geld_je_teilnahme_nicht_leeren
  before truncate on public.aktion_geld_je_teilnahme
  for each statement execute function intern.sperre_geld_je_teilnahme();

-- Eine Aktion lässt sich nur freischalten, wenn die Einstellungen ihres Kampagnentyps vorliegen.
create or replace function intern.pruefe_freischaltung() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'freigeschaltet' and new.kampagnentyp = 'geld_je_teilnahme' then
    -- Mit Sperre lesen: Wird die Zeile gleichzeitig entfernt, wartet die Freischaltung und
    -- findet sie danach nicht mehr (READ COMMITTED) oder bricht ab (REPEATABLE READ).
    perform 1 from public.aktion_geld_je_teilnahme g where g.aktion_id = new.id for share;
    if not found then
      raise exception 'Ohne Betrag und Obergrenze lässt sich die Aktion nicht freischalten.'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$$;

create trigger aktion_freischaltung_pruefen
  before insert or update on public.aktion
  for each row execute function intern.pruefe_freischaltung();

-- Bestätigungslinks: Fan passend zur Teilnahme, Ablauf höchstens bis zum Früheren aus
-- Frist für unbestätigte Anmeldungen und Ende plus Nachfrist (Plan 4.3).
-- Läuft mit den Rechten des Aufrufers, sieht also nur, was RLS ihm zeigt.
create or replace function intern.pruefe_link_token() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  t_fan uuid;
  frist timestamptz;
begin
  if new.teilnahme_id is null then
    return new;
  end if;
  select t.fan_id,
         least(t.angemeldet_am + make_interval(days => a.frist_unbestaetigt_tage),
               a.ende + make_interval(hours => a.nachfrist_stunden))
    into t_fan, frist
    from public.teilnahme t join public.aktion a on a.id = t.aktion_id
    where t.id = new.teilnahme_id;
  if not found then
    -- Unsichtbar oder nicht vorhanden: Das weisen Fremdschlüssel und RLS ab.
    return new;
  end if;
  if new.fan_id is not null and t_fan is distinct from new.fan_id then
    raise exception 'Der Fan gehört nicht zur Teilnahme.' using errcode = 'check_violation';
  end if;
  if new.zweck = 'bestaetigen' and new.ablauf > frist then
    raise exception 'Der Ablauf liegt nach der Frist der Aktion.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger link_token_pruefen
  before insert or update on public.link_token
  for each row execute function intern.pruefe_link_token();

-- Einwilligungsnachweise zu einer Teilnahme: Fan passend zur Teilnahme, Text aus den
-- geltenden Fassungen der Aktion.
create or replace function intern.pruefe_einwilligung_ereignis() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  t_fan uuid;
  texte uuid[];
begin
  if new.teilnahme_id is null then
    return new;
  end if;
  select t.fan_id, array[a.text_datenschutz_id, a.text_werbung_id, a.text_verlosung_id]
    into t_fan, texte
    from public.teilnahme t join public.aktion a on a.id = t.aktion_id
    where t.id = new.teilnahme_id;
  if not found then
    -- Unsichtbar oder nicht vorhanden: Das weisen Fremdschlüssel und RLS ab.
    return new;
  end if;
  if new.fan_id is not null and t_fan is distinct from new.fan_id then
    raise exception 'Der Fan gehört nicht zur Teilnahme.' using errcode = 'check_violation';
  end if;
  -- array_remove: Ohne Verlosung ist ein Eintrag leer, und "= any" ergäbe dann null statt false.
  if not (new.einwilligungstext_id = any (array_remove(texte, null))) then
    raise exception 'Der Einwilligungstext gehört nicht zur Aktion der Teilnahme.'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger einwilligung_ereignis_pruefen
  before insert on public.einwilligung_ereignis
  for each row execute function intern.pruefe_einwilligung_ereignis();

revoke all on function intern.pruefe_link_token() from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_einwilligung_ereignis() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_einwilligungstext() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_freigeschaltete_aktion() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_geld_je_teilnahme() from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_freischaltung() from public, anon, authenticated, service_role;
