-- Bauschritt 3, Abschnitt A1: Zugang der Vereine (docs/plan-bauschritt-3.md, Abschnitte 1 und 2).
--
-- Eigene Rolle verein_zugang statt fan_vorgang: fan_vorgang darf im Vereinskontext Fan-Zeilen
-- lesen. Der Zugang der Vereine darf das nie (Regel 7, V6). verein_zugang bekommt deshalb kein
-- Recht an irgendeiner Tabelle. Alles läuft später über SECURITY-DEFINER-Funktionen in intern,
-- die den Verein selbst aus dem Prüfwert der Sitzung ermitteln (ab Abschnitt A2).

do $$
begin
  create role verein_zugang nologin noinherit;
exception when duplicate_object or unique_violation then null;
end
$$;

do $$
begin
  grant verein_zugang to hometurf_server;
exception when duplicate_object or unique_violation then null;
end
$$;

-- Wie in grundlage: Gab es die Rolle schon, müssen ihre Merkmale trotzdem stimmen.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname = 'verein_zugang'
      and (rolcanlogin or rolsuper or rolbypassrls or rolinherit or rolcreaterole or rolcreatedb)
  ) then
    raise exception 'Die Rolle verein_zugang hat unzulässige Merkmale.';
  end if;
  -- verein_zugang ist Mitglied von nichts.
  if exists (
    select 1 from pg_auth_members m
    join pg_roles u on u.oid = m.member
    where u.rolname = 'verein_zugang'
  ) then
    raise exception 'Die Rolle verein_zugang hat unzulässige Mitgliedschaften.';
  end if;
  -- Niemand außer verein_zugang selbst und Superusern erbt ihre Rechte. Wechseln dürfen nur
  -- hometurf_server und die anlegende Rolle mit ADMIN.
  if exists (
    select 1 from pg_roles r
    where not r.rolsuper and r.rolname <> 'verein_zugang'
      and pg_has_role(r.oid, 'verein_zugang', 'USAGE')
  ) or exists (
    select 1 from pg_auth_members m
    join pg_roles g on g.oid = m.roleid
    join pg_roles u on u.oid = m.member
    where g.rolname = 'verein_zugang'
      and u.rolname <> 'hometurf_server'
      and not m.admin_option
  ) or exists (
    select 1 from pg_auth_members m
    join pg_roles g on g.oid = m.roleid
    join pg_roles u on u.oid = m.member
    where g.rolname = 'verein_zugang' and u.rolname = 'hometurf_server' and m.admin_option
  ) then
    raise exception 'Eine andere Rolle erbt Rechte von verein_zugang oder darf in sie wechseln.';
  end if;
end
$$;

-- Nur Nutzung des Schemas. Keine Funktion ist ausführbar, bis Abschnitt A2 sie einzeln freigibt.
grant usage on schema intern to verein_zugang;

-- Ansprechperson: genau eine benannte Person je Verein (V4). Name und Mail sind Personendaten.
-- Nach dem Ersetzen bleibt die Zeile als Bezug für Nachweise (Zusagen, Freigaben). Name und
-- Mail werden dann nach einer Frist oder auf Wunsch sofort entfernt (Abschnitt A3).
create table public.ansprechperson (
  id uuid primary key default gen_random_uuid(),
  verein_id uuid not null references public.verein (id),
  vorname text check (length(vorname) between 1 and 100 and btrim(vorname) <> ''),
  nachname text check (length(nachname) between 1 and 100 and btrim(nachname) <> ''),
  -- Exakt gespeichert, ohne Leerzeichen am Rand, damit der eindeutige Index auf lower(email)
  -- nicht mit einer Variante umgangen werden kann.
  email text check (length(email) between 3 and 254 and email = btrim(email)
                    and position('@' in email) > 1),
  erstellt_am timestamptz not null default now(),
  ersetzt_am timestamptz,
  daten_entfernt_am timestamptz,
  unique (id, verein_id),
  -- Aktiv heißt: nicht ersetzt. Name und Mail sind entweder vollständig da oder vollständig
  -- entfernt, mit Zeitpunkt. Entfernen geht nur nach dem Ersetzen. Daraus folgt: Eine aktive
  -- Person hat immer Name und Mail.
  check ((daten_entfernt_am is null and vorname is not null and nachname is not null and email is not null)
      or (daten_entfernt_am is not null and vorname is null and nachname is null and email is null)),
  check (daten_entfernt_am is null or ersetzt_am is not null)
);

-- Verein und Anlage stehen fest. Ersetzen und Entfernen sind endgültig: ersetzt_am und
-- daten_entfernt_am wechseln nur einmal von leer auf einen Wert. So wird eine ersetzte Person
-- samt ihren alten Sitzungen nie wieder aktiv.
create or replace function intern.sperre_ansprechperson() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.verein_id <> old.verein_id or new.erstellt_am <> old.erstellt_am
     or (old.ersetzt_am is not null and new.ersetzt_am is distinct from old.ersetzt_am)
     or (old.daten_entfernt_am is not null
         and new.daten_entfernt_am is distinct from old.daten_entfernt_am) then
    raise exception 'Verein, Anlage, Ersetzen und Entfernen einer Ansprechperson sind unveränderlich.'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

revoke all on function intern.sperre_ansprechperson() from public, anon, authenticated, service_role;

create trigger ansprechperson_sperre
  before update on public.ansprechperson
  for each row execute function intern.sperre_ansprechperson();

create unique index ansprechperson_aktiv_je_verein
  on public.ansprechperson (verein_id) where ersetzt_am is null;
-- Eine Mailadresse vertritt nur einen Verein (P6). Verglichen wird exakt, ohne Groß- und
-- Kleinschreibung, nicht über die Normalisierung aus Schritt 2 (P2).
create unique index ansprechperson_aktiv_je_mail
  on public.ansprechperson (lower(email)) where ersetzt_am is null;

-- Einladungs- und Login-Links. Gespeichert wird nur der Prüfwert des Tokens.
create table public.verein_link (
  id uuid primary key default gen_random_uuid(),
  pruefwert text not null unique check (pruefwert ~ '^[0-9a-f]{64}$'),
  zweck text not null check (zweck in ('einladung', 'login')),
  ansprechperson_id uuid not null,
  verein_id uuid not null,
  erstellt_am timestamptz not null default now(),
  gueltig_bis timestamptz not null,
  verbraucht_am timestamptz,
  check (gueltig_bis > erstellt_am),
  check (verbraucht_am is null or verbraucht_am >= erstellt_am),
  foreign key (ansprechperson_id, verein_id) references public.ansprechperson (id, verein_id)
);

create index verein_link_ansprechperson on public.verein_link (ansprechperson_id);

-- Sitzungen. Gespeichert wird nur der Prüfwert des Sitzungs-Tokens. Jede Sitzung gehört genau
-- einer Ansprechperson und damit genau einem Verein.
create table public.verein_sitzung (
  id uuid primary key default gen_random_uuid(),
  pruefwert text not null unique check (pruefwert ~ '^[0-9a-f]{64}$'),
  ansprechperson_id uuid not null,
  verein_id uuid not null,
  erstellt_am timestamptz not null default now(),
  laeuft_ab timestamptz not null,
  beendet_am timestamptz,
  check (laeuft_ab > erstellt_am),
  check (beendet_am is null or beendet_am >= erstellt_am),
  foreign key (ansprechperson_id, verein_id) references public.ansprechperson (id, verein_id)
);

create index verein_sitzung_ansprechperson on public.verein_sitzung (ansprechperson_id);

-- RLS an und erzwungen, keine Rechte für die API-Rollen (Regel 4). Weder fan_vorgang noch
-- verein_zugang bekommen ein Recht oder eine Regel: Ohne Regel lässt RLS nichts durch.
do $$
declare
  tabelle text;
begin
  foreach tabelle in array array['ansprechperson', 'verein_link', 'verein_sitzung'] loop
    execute format('alter table public.%I enable row level security', tabelle);
    execute format('alter table public.%I force row level security', tabelle);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', tabelle);
  end loop;
end
$$;

-- Betriebseinstellungen des Vereinszugangs (Plan 3, Abschnitt 2, H1). Der vorläufige
-- Standardwert gilt nur für die bestehende Zeile und wird sofort entfernt, damit kein Wert im
-- Code steht. Danach muss jeder Wert beim Anlegen angegeben werden.
alter table public.betrieb_einstellung
  add column verein_einladung_gueltig_stunden integer not null default 168
    check (verein_einladung_gueltig_stunden > 0),
  add column verein_login_gueltig_minuten integer not null default 30
    check (verein_login_gueltig_minuten > 0),
  add column verein_sitzung_tage integer not null default 7
    check (verein_sitzung_tage > 0),
  add column raten_verein_login_je_adresse integer not null default 3
    check (raten_verein_login_je_adresse > 0),
  add column raten_verein_login_je_ip integer not null default 20
    check (raten_verein_login_je_ip > 0);

alter table public.betrieb_einstellung
  alter column verein_einladung_gueltig_stunden drop default,
  alter column verein_login_gueltig_minuten drop default,
  alter column verein_sitzung_tage drop default,
  alter column raten_verein_login_je_adresse drop default,
  alter column raten_verein_login_je_ip drop default;
