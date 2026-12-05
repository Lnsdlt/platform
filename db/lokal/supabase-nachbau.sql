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
  -- Auf Supabase ist postgres kein Superuser. Diese Rolle bildet es nach,
  -- die Migrationen laufen lokal und in der Prüfkette unter ihr.
  begin
    create role nachbau_postgres nologin nosuperuser createrole createdb bypassrls;
  exception when duplicate_object or unique_violation then null;
  end;
end
$$;

grant usage, create on schema public to nachbau_postgres;
-- Wie postgres auf Supabase: eigene Schemas anlegen und Erweiterungen einrichten.
do $$
begin
  execute format('grant create on database %I to nachbau_postgres', current_database());
end
$$;

-- Supabase legt Erweiterungen im Schema extensions an.
create schema if not exists extensions;
grant usage, create on schema extensions to nachbau_postgres;
grant usage on schema extensions to anon, authenticated, service_role;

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
