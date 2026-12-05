-- Nur lokal und in der Prüfkette, nie auf Supabase.
-- Bildet nach, was Supabase in jedem Projekt schon mitbringt, damit Migrationen und
-- RLS-Regeln hier unter denselben Bedingungen geprüft werden wie später dort.
-- Die Datei lässt sich beliebig oft anwenden, auch gleichzeitig für mehrere Datenbanken.

-- Rollen gelten für den ganzen Server. Gleichzeitige Testläufe können sie zur selben
-- Zeit anlegen wollen, deshalb werden beide Fehlerarten abgefangen.
do $$
begin
  begin
    create role anon nologin noinherit;
  exception when duplicate_object or unique_violation then null;
  end;
  begin
    create role authenticated nologin noinherit;
  exception when duplicate_object or unique_violation then null;
  end;
  begin
    create role service_role nologin noinherit bypassrls;
  exception when duplicate_object or unique_violation then null;
  end;
  -- Auf Supabase ist postgres kein Superuser. Diese Rolle bildet es nach. Die Migrationen
  -- laufen lokal und in der Prüfkette über eine eigene Verbindung als diese Rolle.
  -- Das Passwort ist ein unkritischer Beispielwert und gilt nur für localhost.
  begin
    create role nachbau_postgres login password 'nachbau_postgres'
      nosuperuser createrole createdb bypassrls;
  exception when duplicate_object or unique_violation then null;
  end;
  -- Rollen gelten für den ganzen Server und überdauern einzelne Datenbanken. Eine Rolle
  -- aus einer älteren Fassung dieser Datei würde stillschweigend weiterverwendet.
  if not exists (
    select 1 from pg_roles where rolname = 'nachbau_postgres'
      and rolcanlogin and not rolsuper and rolcreaterole and rolcreatedb and rolbypassrls
  ) then
    raise exception 'Die Rolle nachbau_postgres stammt aus einer älteren Fassung des Nachbaus.'
      using hint = 'Lokale Datenbank neu aufsetzen: docker compose down -v, danach docker compose up -d.';
  end if;
  -- Wie postgres auf Supabase: Mitglied der API-Rollen.
  begin
    grant anon, authenticated, service_role to nachbau_postgres;
  exception when duplicate_object or unique_violation then null;
  end;
end
$$;

-- Wie auf Supabase gehört die Datenbank der Rolle postgres, damit auch das Schema public.
do $$
begin
  execute format('alter database %I owner to nachbau_postgres', current_database());
end
$$;

-- Supabase stellt pgcrypto und uuid-ossp im Schema extensions bereit und nimmt es in den Suchpfad.
-- Funktionen aus Erweiterungen in Migrationen immer mit extensions. ansprechen.
create schema if not exists extensions authorization nachbau_postgres;
grant usage on schema extensions to anon, authenticated, service_role;
create extension if not exists pgcrypto schema extensions;
create extension if not exists "uuid-ossp" schema extensions;
do $$
begin
  execute format(
    'alter database %I set search_path = "$user", public, extensions',
    current_database()
  );
end
$$;

-- Voreinstellung von Supabase: Die API-Rollen bekommen Rechte an allem Neuen in public.
-- Die Migrationen müssen das für jede Tabelle und Funktion ausdrücklich abfangen.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role nachbau_postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role nachbau_postgres in schema public
  grant all on functions to anon, authenticated, service_role;
alter default privileges for role nachbau_postgres in schema public
  grant all on sequences to anon, authenticated, service_role;

-- Die Hilfsfunktionen aus dem Schema auth, wie Supabase sie anbietet.
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role, nachbau_postgres;

create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  )::text
$$;
