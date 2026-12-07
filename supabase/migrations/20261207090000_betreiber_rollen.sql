-- Bauschritt 4a, Abschnitt A1: Rollen und Tabellen für Betreiber, Sponsor und Fristenlauf
-- (docs/plan-bauschritt-4a.md, Abschnitte 1, 2 und 9).
--
-- Drei neue Rollen nach dem Muster von verein_zugang: kein Login, keine Vererbung, Mitglied von
-- nichts, kein Recht an irgendeiner Tabelle. Nur hometurf_server darf in sie wechseln. Alles
-- läuft über einzeln freigegebene SECURITY-DEFINER-Funktionen in intern. In diesem Abschnitt
-- bekommen sie nur die Ratenbegrenzung (betreiber_zugang, sponsor_zugang) und die Fristen
-- (fristen_zugang). Login, Hüllen und Freigabe folgen ab A2.

do $$
declare
  rolle text;
begin
  foreach rolle in array array['betreiber_zugang', 'sponsor_zugang', 'fristen_zugang'] loop
    begin
      execute format('create role %I nologin noinherit', rolle);
    exception when duplicate_object or unique_violation then null;
    end;
    -- Ein doppelter Grant ergibt nur einen Hinweis.
    execute format('grant %I to hometurf_server', rolle);
  end loop;
end
$$;

-- Wie in grundlage und vereinszugang: Gab es eine Rolle schon, müssen ihre Merkmale trotzdem
-- stimmen. Sonst bricht die Migration ab.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname in ('betreiber_zugang', 'sponsor_zugang', 'fristen_zugang')
      and (rolcanlogin or rolsuper or rolbypassrls or rolinherit or rolcreaterole or rolcreatedb)
  ) then
    raise exception 'Eine der Rollen betreiber_zugang, sponsor_zugang oder fristen_zugang hat unzulässige Merkmale.';
  end if;
  -- Mitglied von nichts.
  if exists (
    select 1 from pg_auth_members m
    join pg_roles u on u.oid = m.member
    where u.rolname in ('betreiber_zugang', 'sponsor_zugang', 'fristen_zugang')
  ) then
    raise exception 'Eine der Rollen betreiber_zugang, sponsor_zugang oder fristen_zugang hat unzulässige Mitgliedschaften.';
  end if;
  -- Niemand außer der Rolle selbst und Superusern erbt ihre Rechte. Wechseln dürfen nur
  -- hometurf_server (ohne ADMIN) und die anlegende Rolle mit ADMIN.
  if exists (
    select 1 from pg_roles r
    cross join unnest(array['betreiber_zugang', 'sponsor_zugang', 'fristen_zugang']) as g(ziel)
    where not r.rolsuper and r.rolname <> g.ziel and pg_has_role(r.oid, g.ziel, 'USAGE')
  ) or exists (
    select 1 from pg_auth_members m
    join pg_roles g on g.oid = m.roleid
    join pg_roles u on u.oid = m.member
    where g.rolname in ('betreiber_zugang', 'sponsor_zugang', 'fristen_zugang')
      and ((u.rolname <> 'hometurf_server' and not m.admin_option)
           or (u.rolname = 'hometurf_server' and m.admin_option))
  ) then
    raise exception 'Eine andere Rolle erbt Rechte von betreiber_zugang, sponsor_zugang oder fristen_zugang oder darf in sie wechseln.';
  end if;
end
$$;

grant usage on schema intern to betreiber_zugang, sponsor_zugang, fristen_zugang;

-- Betreiber: eine Zeile je Adresse aus BETREIBER_ADRESSEN, die sich einmal angemeldet hat
-- (Abschnitt 1). Die Mail ist ein Personendatum. Nach dem Entfernen aus der Liste und der Frist
-- wird sie geleert; die Zeile bleibt als Bezug für Protokoll und Rückzug. Der TOTP-Schlüssel
-- liegt nur verschlüsselt hier (AES-256-GCM in der Anwendung, Abschnitt 1).
create table public.betreiber (
  id uuid primary key default gen_random_uuid(),
  -- Exakt gespeichert, ohne Leerzeichen am Rand, wie bei ansprechperson.
  mail text check (length(mail) between 3 and 254 and mail = btrim(mail) and position('@' in mail) > 1),
  totp_schluessel text check (length(totp_schluessel) between 1 and 1000),
  eingerichtet_am timestamptz,
  letzter_zeitschritt bigint check (letzter_zeitschritt >= 0),
  -- Falsche Codes über alle Vorsitzungen seit der letzten erfolgreichen Anmeldung.
  fehlversuche integer not null default 0 check (fehlversuche >= 0),
  gesperrt_am timestamptz,
  entfernt_am timestamptz,
  erstellt_am timestamptz not null default now(),
  -- Schlüssel und Zeitpunkt der Einrichtung gibt es nur zusammen.
  check ((totp_schluessel is null) = (eingerichtet_am is null)),
  -- Die Mail wird nur bei einer entfernten Adresse geleert. Eine entfernte Adresse hat keinen
  -- Schlüssel mehr.
  check (mail is not null or entfernt_am is not null),
  check (entfernt_am is null or totp_schluessel is null)
);

create unique index betreiber_je_mail on public.betreiber (lower(mail)) where mail is not null;

-- Geschrieben wird nur über Funktionen (ab A2). Der Trigger sichert die zwei Dinge, die nie
-- passieren dürfen: Der Zeitschritt steigt nur (kein Code gilt zweimal), und Zeilen werden nie
-- gelöscht.
create or replace function intern.sperre_betreiber() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Betreiber werden nie gelöscht.' using errcode = 'restrict_violation';
  end if;
  if old.letzter_zeitschritt is not null
     and (new.letzter_zeitschritt is null or new.letzter_zeitschritt < old.letzter_zeitschritt) then
    raise exception 'Der letzte Zeitschritt eines Betreibers steigt nur.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

revoke all on function intern.sperre_betreiber() from public, anon, authenticated, service_role;

create trigger betreiber_sperre
  before update or delete on public.betreiber
  for each row execute function intern.sperre_betreiber();

create trigger betreiber_nicht_leeren
  before truncate on public.betreiber
  for each statement execute function intern.sperre_betreiber();

-- Login-Links. Gespeichert wird nur der Prüfwert des Tokens. Ändert sich nur einmal, beim
-- Verbrauchen (wie verein_link).
create table public.betreiber_link (
  id uuid primary key default gen_random_uuid(),
  pruefwert text not null unique check (pruefwert ~ '^[0-9a-f]{64}$'),
  betreiber_id uuid not null references public.betreiber (id),
  erstellt_am timestamptz not null default now(),
  gueltig_bis timestamptz not null,
  verbraucht_am timestamptz,
  check (gueltig_bis > erstellt_am),
  check (verbraucht_am is null or verbraucht_am >= erstellt_am)
);

create index betreiber_link_betreiber on public.betreiber_link (betreiber_id);

-- Vorsitzungen und Sitzungen. Gespeichert wird nur der Prüfwert des Tokens. Eine Vorsitzung
-- wird nie zur Sitzung: Bei richtigem Code entsteht eine neue Zeile. Nur die Vorsitzung trägt
-- einen vorläufigen, verschlüsselten TOTP-Schlüssel und zählt Fehlversuche. Der vorläufige
-- Schlüssel wird nie gegen einen anderen getauscht; mit dem Ende der Vorsitzung ist er leer.
create table public.betreiber_sitzung (
  id uuid primary key default gen_random_uuid(),
  pruefwert text not null unique check (pruefwert ~ '^[0-9a-f]{64}$'),
  betreiber_id uuid not null references public.betreiber (id),
  art text not null check (art in ('vorsitzung', 'sitzung')),
  vorlaeufiger_schluessel text check (length(vorlaeufiger_schluessel) between 1 and 1000),
  erstellt_am timestamptz not null default now(),
  laeuft_ab timestamptz not null,
  fehlversuche integer not null default 0 check (fehlversuche >= 0),
  beendet_am timestamptz,
  check (laeuft_ab > erstellt_am),
  check (beendet_am is null or beendet_am >= erstellt_am),
  check (art = 'vorsitzung' or (vorlaeufiger_schluessel is null and fehlversuche = 0)),
  check (beendet_am is null or vorlaeufiger_schluessel is null)
);

create index betreiber_sitzung_betreiber on public.betreiber_sitzung (betreiber_id);

-- Links: nur das Verbrauchen, genau einmal. Sitzungen: nur das Beenden (genau einmal), das
-- Hochzählen der Fehlversuche und der vorläufige Schlüssel, der gesetzt oder geleert, aber nie
-- gegen einen anderen getauscht wird. So lässt sich kein Link wieder öffnen, keine Sitzung wieder
-- beleben und kein vorläufiger Schlüssel unbemerkt austauschen.
create or replace function intern.sperre_betreiber_link() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.pruefwert <> old.pruefwert or new.betreiber_id <> old.betreiber_id
     or new.erstellt_am <> old.erstellt_am or new.gueltig_bis <> old.gueltig_bis
     or (old.verbraucht_am is not null and new.verbraucht_am is distinct from old.verbraucht_am) then
    raise exception 'Ein Link ändert sich nur einmal: beim Verbrauchen.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create or replace function intern.sperre_betreiber_sitzung() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.pruefwert <> old.pruefwert or new.betreiber_id <> old.betreiber_id
     or new.art <> old.art or new.erstellt_am <> old.erstellt_am or new.laeuft_ab <> old.laeuft_ab
     or (old.beendet_am is not null and new.beendet_am is distinct from old.beendet_am)
     or new.fehlversuche < old.fehlversuche
     or (old.vorlaeufiger_schluessel is not null and new.vorlaeufiger_schluessel is not null
         and new.vorlaeufiger_schluessel <> old.vorlaeufiger_schluessel) then
    raise exception 'Eine Sitzung ändert nur Ende, Fehlversuche und vorläufigen Schlüssel, und nur vorwärts.'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

revoke all on function intern.sperre_betreiber_link() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_betreiber_sitzung() from public, anon, authenticated, service_role;

create trigger betreiber_link_sperre
  before update on public.betreiber_link
  for each row execute function intern.sperre_betreiber_link();

create trigger betreiber_sitzung_sperre
  before update on public.betreiber_sitzung
  for each row execute function intern.sperre_betreiber_sitzung();

-- Protokoll des Betreibers (Abschnitt 1). Nur Kennungen, nie Namen oder Adressen. Der
-- Betreiber ist leer beim Zurücksetzen über den SQL-Editor und beim Abgleich; die betroffene
-- Zeile steht dann unter den Objekten. Die Liste der Handlungen wächst mit den Abschnitten
-- A2 bis F; jede Erweiterung ist eine neue Prüfregel in einer neuen Migration.
create table public.betreiber_protokoll (
  id uuid primary key default gen_random_uuid(),
  betreiber_id uuid references public.betreiber (id),
  zeitpunkt timestamptz not null default now(),
  handlung text not null constraint betreiber_protokoll_handlung_check check (handlung in (
    'link_eingeloest',
    'totp_eingerichtet',
    'angemeldet',
    'vorsitzung_beendet_fehlversuche',
    'gesperrt_fehlversuche',
    'entschluesseln_gescheitert',
    'abgemeldet',
    'entfernt',
    'zurueckgesetzt'
  )),
  objekte uuid[] not null default '{}' check (array_position(objekte, null) is null)
);

create index betreiber_protokoll_zeitpunkt on public.betreiber_protokoll (zeitpunkt);

create or replace function intern.sperre_betreiber_protokoll() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Das Protokoll des Betreibers wird nur angefügt.' using errcode = 'restrict_violation';
end
$$;

revoke all on function intern.sperre_betreiber_protokoll() from public, anon, authenticated, service_role;

create trigger betreiber_protokoll_nur_anfuegen
  before update or delete on public.betreiber_protokoll
  for each row execute function intern.sperre_betreiber_protokoll();

create trigger betreiber_protokoll_nicht_leeren
  before truncate on public.betreiber_protokoll
  for each statement execute function intern.sperre_betreiber_protokoll();

-- RLS an und erzwungen, keine Rechte für die API-Rollen (Regel 4). Keine Rolle der Anwendung
-- bekommt ein Recht oder eine Regel: Ohne Regel lässt RLS nichts durch.
do $$
declare
  tabelle text;
begin
  foreach tabelle in array array['betreiber', 'betreiber_link', 'betreiber_sitzung', 'betreiber_protokoll'] loop
    execute format('alter table public.%I enable row level security', tabelle);
    execute format('alter table public.%I force row level security', tabelle);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', tabelle);
  end loop;
end
$$;

-- Betriebseinstellungen für Betreiber und Sponsor (Abschnitt 2, H1, E5). Der vorläufige
-- Standardwert gilt nur für die bestehende Zeile und wird sofort entfernt, damit kein Wert im
-- Code steht. Danach muss jeder Wert beim Anlegen angegeben werden.
alter table public.betrieb_einstellung
  add column betreiber_login_gueltig_minuten integer not null default 15
    check (betreiber_login_gueltig_minuten > 0),
  add column betreiber_sitzung_stunden integer not null default 8
    check (betreiber_sitzung_stunden > 0),
  add column betreiber_vorsitzung_minuten integer not null default 10
    check (betreiber_vorsitzung_minuten > 0),
  add column betreiber_totp_fehlversuche integer not null default 10
    check (betreiber_totp_fehlversuche > 0),
  add column raten_betreiber_login_je_adresse integer not null default 3
    check (raten_betreiber_login_je_adresse > 0),
  add column raten_betreiber_login_je_ip integer not null default 20
    check (raten_betreiber_login_je_ip > 0),
  add column raten_sponsor_je_ip integer not null default 20
    check (raten_sponsor_je_ip > 0),
  add column sponsor_freigabe_gueltig_tage integer not null default 14
    check (sponsor_freigabe_gueltig_tage > 0),
  add column frist_entfernter_betreiber_tage integer not null default 90
    check (frist_entfernter_betreiber_tage > 0);

alter table public.betrieb_einstellung
  alter column betreiber_login_gueltig_minuten drop default,
  alter column betreiber_sitzung_stunden drop default,
  alter column betreiber_vorsitzung_minuten drop default,
  alter column betreiber_totp_fehlversuche drop default,
  alter column raten_betreiber_login_je_adresse drop default,
  alter column raten_betreiber_login_je_ip drop default,
  alter column raten_sponsor_je_ip drop default,
  alter column sponsor_freigabe_gueltig_tage drop default,
  alter column frist_entfernter_betreiber_tage drop default;

-- Ratenbegrenzung: eigene Arten für den Login des Betreibers und die Freigabeseite des Sponsors
-- (Abschnitte 1 und 5).
alter table public.anfrage_zaehler drop constraint anfrage_zaehler_art_check;
alter table public.anfrage_zaehler add constraint anfrage_zaehler_art_check
  check (art in ('adresse', 'ip', 'verein_login_adresse', 'verein_login_ip',
                 'betreiber_login_adresse', 'betreiber_login_ip', 'sponsor_ip'));

-- Innerer Baustein: zählt eine Anfrage im laufenden Fenster und prüft die Grenze ihrer Art.
-- Für keine Rolle freigegeben. Aufgerufen nur von den Hüllen darunter, die je Rolle festlegen,
-- welche Arten sie zählen dürfen. So kann keine Rolle die Zähler einer anderen hochtreiben.
create or replace function intern.rate_zaehlen_art(p_art text, p_schluessel text)
returns boolean
language plpgsql volatile
set search_path = ''
as $$
declare
  v_b public.betrieb_einstellung%rowtype;
  v_fenster timestamptz;
  v_anzahl integer;
begin
  select b.* into v_b from public.betrieb_einstellung b;
  if not found then
    return false;
  end if;
  v_fenster := to_timestamp(
    floor(extract(epoch from now()) / (v_b.raten_fenster_minuten * 60)) * (v_b.raten_fenster_minuten * 60)
  );
  insert into public.anfrage_zaehler as z (art, schluessel, fenster_beginn, anzahl)
    values (p_art, p_schluessel, v_fenster, 1)
    on conflict (art, schluessel, fenster_beginn) do update set anzahl = z.anzahl + 1
    returning z.anzahl into v_anzahl;
  return v_anzahl <= case p_art
    when 'adresse' then v_b.raten_mails_je_adresse
    when 'ip' then v_b.raten_anmeldungen_je_ip
    when 'verein_login_adresse' then v_b.raten_verein_login_je_adresse
    when 'verein_login_ip' then v_b.raten_verein_login_je_ip
    when 'betreiber_login_adresse' then v_b.raten_betreiber_login_je_adresse
    when 'betreiber_login_ip' then v_b.raten_betreiber_login_je_ip
    when 'sponsor_ip' then v_b.raten_sponsor_je_ip
  end;
end
$$;

revoke all on function intern.rate_zaehlen_art(text, text) from public, anon, authenticated, service_role;

-- Bisherige Funktion für fan_vorgang und verein_zugang: zählt nur noch die bisherigen Arten.
-- Jede andere Art weist sie ab, auch künftige, die später zur Prüfregel hinzukommen.
create or replace function intern.rate_zaehlen(p_art text, p_schluessel text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if p_art is null or p_art not in ('adresse', 'ip', 'verein_login_adresse', 'verein_login_ip') then
    raise exception 'Unzulässige Art der Ratenbegrenzung für diese Rolle (anfrage_zaehler_art_check).'
      using errcode = 'insufficient_privilege';
  end if;
  return intern.rate_zaehlen_art(p_art, p_schluessel);
end
$$;

-- Hülle für betreiber_zugang: nur die Arten des Betreiber-Logins.
create or replace function intern.betreiber_rate_zaehlen(p_art text, p_schluessel text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if p_art is null or p_art not in ('betreiber_login_adresse', 'betreiber_login_ip') then
    raise exception 'Unzulässige Art der Ratenbegrenzung für den Betreiber.'
      using errcode = 'insufficient_privilege';
  end if;
  return intern.rate_zaehlen_art(p_art, p_schluessel);
end
$$;

-- Hülle für sponsor_zugang: nur die Art sponsor_ip.
create or replace function intern.sponsor_rate_zaehlen(p_schluessel text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  return intern.rate_zaehlen_art('sponsor_ip', p_schluessel);
end
$$;

revoke all on function intern.rate_zaehlen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_rate_zaehlen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.sponsor_rate_zaehlen(text) from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_rate_zaehlen(text, text) to betreiber_zugang;
grant execute on function intern.sponsor_rate_zaehlen(text) to sponsor_zugang;

-- Fristen laufen künftig nur über die eigene Rolle fristen_zugang (Abschnitt 9). fan_vorgang
-- verliert die Freigabe. So kann ein Fan-Vorgang die Fristen nicht mehr auslösen.
revoke execute on function intern.fristen(text) from fan_vorgang;
grant execute on function intern.fristen(text) to fristen_zugang;
