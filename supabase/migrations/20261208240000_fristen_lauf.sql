-- Bauschritt 4a, Pull Request F: täglicher Lauf der Fristen (docs/plan-bauschritt-4a.md,
-- Abschnitt 9, und Abschnitt 8 „Startseite“).
--
-- fristen_lauf hält je Lauf Zeitpunkt, Bericht (nur Zahlen) und die Zahl des Abgleichs (null,
-- wenn er ausfiel). Die Tabelle wird nur angefügt und in 4a nicht gelöscht. Eintragen geht nur
-- über intern.fristen_lauf_eintragen in der Rolle fristen_zugang. Die Startseite des Betreibers
-- zeigt den letzten Lauf.

create table public.fristen_lauf (
  id uuid primary key default gen_random_uuid(),
  zeitpunkt timestamptz not null default clock_timestamp(),
  bericht jsonb not null,
  abgleich integer check (abgleich >= 0)
);

create or replace function intern.sperre_fristen_lauf() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Die Läufe der Fristen werden nur angefügt.' using errcode = 'restrict_violation';
end
$$;
revoke all on function intern.sperre_fristen_lauf() from public, anon, authenticated, service_role;

create trigger fristen_lauf_nur_anfuegen
  before update or delete on public.fristen_lauf
  for each row execute function intern.sperre_fristen_lauf();
create trigger fristen_lauf_nicht_leeren
  before truncate on public.fristen_lauf
  for each statement execute function intern.sperre_fristen_lauf();

alter table public.fristen_lauf enable row level security;
alter table public.fristen_lauf force row level security;
revoke all on table public.fristen_lauf from public, anon, authenticated, service_role;

-- Ein Lauf: Bericht als Objekt mit ganzen Zahlen ab 0, Abgleich als Zahl oder null.
create function intern.fristen_lauf_eintragen(p_bericht jsonb, p_abgleich integer)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_bericht) is distinct from 'object' then
    raise exception 'Der Bericht eines Laufs ist ein Objekt.' using errcode = 'invalid_parameter_value';
  end if;
  if exists (
    select 1 from jsonb_each(p_bericht) e
    where case when jsonb_typeof(e.value) = 'number'
               then (e.value)::numeric < 0 or (e.value)::numeric <> trunc((e.value)::numeric)
               else true end
  ) then
    raise exception 'Der Bericht eines Laufs enthält nur ganze Zahlen ab 0.' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.fristen_lauf (bericht, abgleich) values (p_bericht, p_abgleich);
end
$$;

revoke all on function intern.fristen_lauf_eintragen(jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function intern.fristen_lauf_eintragen(jsonb, integer) to fristen_zugang;

-- Startseite: dazu der Zeitpunkt des letzten Laufs. Sonst unverändert gegenüber
-- 20261207120000_betreiber_login.sql; die Rechte bleiben.
create or replace function intern.betreiber_startseite(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_id uuid := intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false);
begin
  if v_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'mail', (select b.mail from public.betreiber b where b.id = v_id),
    'sitzung_laeuft_ab', (select s.laeuft_ab from public.betreiber_sitzung s where s.pruefwert = p_sitzung_pruefwert),
    'ereignisse', coalesce((
      select jsonb_agg(jsonb_build_object(
        'zeitpunkt', p.zeitpunkt, 'handlung', p.handlung, 'betreiber_id', p.betreiber_id, 'objekte', p.objekte)
        order by p.zeitpunkt desc)
      from (
        select * from public.betreiber_protokoll p
        where p.handlung in ('angemeldet', 'totp_eingerichtet', 'entfernt', 'zurueckgesetzt', 'gesperrt_fehlversuche')
        order by p.zeitpunkt desc limit 10
      ) p), '[]'::jsonb),
    'einstellungen', (select to_jsonb(b) - 'id' from public.betrieb_einstellung b),
    'letzter_fristenlauf', (select max(l.zeitpunkt) from public.fristen_lauf l)
  );
end
$$;
