-- Grundlage: Rollen der Anwendung, Schema für interne Hilfsfunktionen, Rechte-Voreinstellungen.
--
-- Rollen gelten für den ganzen Server. Sie werden nach dem Muster aus docs/umgebungen.md
-- angelegt, damit die Migration lokal in vielen Testdatenbanken laufen kann.

-- fan_vorgang: In diese Rolle wechselt jeder Vorgang der Anwendung (SET LOCAL ROLE).
-- Kein Login, kein BYPASSRLS, Eigentümerin von nichts. Was sie sieht, regelt RLS.
do $$
begin
  create role fan_vorgang nologin noinherit;
exception when duplicate_object or unique_violation then null;
end
$$;

-- hometurf_server: Mit dieser Rolle meldet sich die Anwendung an. Sie hat selbst keine Rechte
-- an Tabellen und darf nur in fan_vorgang wechseln, seit Bauschritt 3 auch in
-- verein_zugang. Das Passwort wird außerhalb des
-- Repositorys gesetzt (Regel 1). Ohne Passwort ist keine Anmeldung möglich. Seit Bauschritt 4a
-- darf sie auch in betreiber_zugang, sponsor_zugang und fristen_zugang wechseln.
do $$
begin
  create role hometurf_server login noinherit;
exception when duplicate_object or unique_violation then null;
end
$$;

do $$
begin
  grant fan_vorgang to hometurf_server;
exception when duplicate_object or unique_violation then null;
end
$$;

-- Gab es eine der Rollen schon, wurde sie oben nicht neu angelegt. Dann müssen ihre
-- Merkmale trotzdem stimmen, sonst bricht die Migration ab.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname = 'fan_vorgang'
      and (rolcanlogin or rolsuper or rolbypassrls or rolinherit or rolcreaterole or rolcreatedb)
  ) then
    raise exception 'Die Rolle fan_vorgang hat unzulässige Merkmale.';
  end if;
  if exists (
    select 1 from pg_roles
    where rolname = 'hometurf_server'
      and (not rolcanlogin or rolsuper or rolbypassrls or rolinherit or rolcreaterole or rolcreatedb)
  ) then
    raise exception 'Die Rolle hometurf_server hat unzulässige Merkmale.';
  end if;
  if exists (
    select 1 from pg_auth_members m
    join pg_roles g on g.oid = m.roleid
    join pg_roles u on u.oid = m.member
    -- verein_zugang kommt mit Bauschritt 3 (Migration vereinszugang), betreiber_zugang,
    -- sponsor_zugang und fristen_zugang mit Bauschritt 4a (Migration betreiber_rollen). Rollen
    -- gelten für den ganzen Server, deshalb muss diese Prüfung die späteren Mitgliedschaften
    -- schon erlauben, sonst scheitert jede frische Testdatenbank. Geändert, bevor auf Supabase
    -- etwas lief.
    where (u.rolname = 'hometurf_server'
           and (g.rolname not in ('fan_vorgang', 'verein_zugang', 'betreiber_zugang',
                                  'sponsor_zugang', 'fristen_zugang')
                or m.admin_option))
       or u.rolname = 'fan_vorgang'
  ) then
    raise exception 'Die Rollen fan_vorgang und hometurf_server haben unzulässige Mitgliedschaften.';
  end if;
  -- Niemand außer fan_vorgang selbst und Superusern erbt die Rechte der beiden Rollen.
  -- In die Rollen wechseln dürfen nur hometurf_server (in fan_vorgang) und die anlegende
  -- Rolle mit ADMIN. Für verein_zugang prüft das die Migration vereinszugang.
  if exists (
    select 1 from pg_roles r
    cross join unnest(array['fan_vorgang', 'hometurf_server']) as g(ziel)
    where not r.rolsuper and r.rolname <> g.ziel and pg_has_role(r.oid, g.ziel, 'USAGE')
  ) or exists (
    select 1 from pg_auth_members m
    join pg_roles g on g.oid = m.roleid
    join pg_roles u on u.oid = m.member
    where g.rolname in ('fan_vorgang', 'hometurf_server')
      and not (u.rolname = 'hometurf_server' and g.rolname = 'fan_vorgang')
      and not m.admin_option
  ) then
    raise exception 'Eine andere Rolle erbt Rechte von fan_vorgang oder hometurf_server oder darf in sie wechseln.';
  end if;
end
$$;

-- Supabase gibt anon, authenticated und service_role von sich aus Rechte an allem Neuen
-- in public. Das wird hier für alles abgeschaltet, was diese Migrationen anlegen.
-- Zusätzlich entzieht jede Migration die Rechte ausdrücklich je Objekt.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges revoke execute on functions from public;

-- Schema für interne Hilfsfunktionen. Supabase gibt es nicht über seine API frei.
create schema if not exists intern;
revoke all on schema intern from public, anon, authenticated, service_role;
grant usage on schema intern to fan_vorgang;

-- Der Verein des laufenden Vorgangs. Der Server setzt ihn je Transaktion mit
-- set_config('app.verein_id', ..., true), nie aus einer Eingabe des Fans.
-- Ohne gesetzten Verein ist das Ergebnis leer, und keine Regel lässt etwas durch.
create or replace function intern.verein_id() returns uuid
language sql stable
set search_path = ''
as $$
  select nullif(current_setting('app.verein_id', true), '')::uuid
$$;

revoke all on function intern.verein_id() from public, anon, authenticated, service_role;
grant execute on function intern.verein_id() to fan_vorgang;
