-- Bauschritt 4b, Pull Request Eb: Verlosung (docs/plan-bauschritt-4b.md, Abschnitte 1, 2, 9 und 11,
-- B6, H6, H7).
--
-- - verlosung_ziehung, verlosung_los, verlosung_ereignis: nur anfügen (Regel 12), RLS ohne Rechte,
--   nur über SECURITY-DEFINER-Hüllen (Regel 4).
-- - Ziehung einmal je Aktion, nach dem Einfrieren und vor dem Ende der Löschfrist ohne
--   Werbe-Einwilligung, in einem Statement: Der Topf wird einmal gelesen, Zahl und Lose passen.
-- - Gezogen werden verlosung_gewinner Gewinner und 3 Ersatzlose. Aktiv sind die ersten
--   verlosung_gewinner Lose nach Rang unter den nicht verfallenen, die übrigen warten.
-- - Die Adresse eines Gewinners geht nur über intern.betreiber_gewinner_versand an den Versand,
--   nie in eine Antwort an die Seite und nie ins Protokoll. Abmelde- und Löschlink entstehen je
--   Mail neu, gespeichert nur als Prüfwert.
-- - intern.fan_in_frist nimmt die Fans aktiver und wartender Lose aus, solange ein Platz offen ist,
--   höchstens bis zur Frist für Gewinner (H6). Löschen auf Wunsch des Fans geht immer.

-- Obergrenze der beiden Fristen der Verlosung wie im Formular, damit Rechnungen mit Zeitpunkten
-- nicht aus dem Wertebereich fallen.
alter table public.aktion add constraint aktion_verlosung_fristen_grenze check (
  verlosung_antwort_tage <= 100000 and frist_gewinner_tage <= 100000);

create table public.verlosung_ziehung (
  id uuid primary key default gen_random_uuid(),
  aktion_id uuid not null unique references public.aktion (id),
  zeitpunkt timestamptz not null default now(),
  -- Zahl der Lose im Topf
  lose integer not null check (lose >= 0),
  betreiber_id uuid not null references public.betreiber (id)
);

create table public.verlosung_los (
  id uuid primary key default gen_random_uuid(),
  ziehung_id uuid not null references public.verlosung_ziehung (id),
  -- 1 bis Gewinner plus 3 Ersatzlose, höchstens 10 + 3
  rang integer not null check (rang between 1 and 13),
  teilnahme_id uuid not null references public.teilnahme (id),
  unique (ziehung_id, rang),
  unique (ziehung_id, teilnahme_id)
);

create table public.verlosung_ereignis (
  id uuid primary key default gen_random_uuid(),
  los_id uuid not null references public.verlosung_los (id),
  art text not null check (art in ('benachrichtigt', 'verfallen', 'uebergeben')),
  betreiber_id uuid not null references public.betreiber (id),
  zeitpunkt timestamptz not null default now()
);

-- Je Los höchstens ein Ende: verfallen oder übergeben.
create unique index verlosung_ereignis_erledigt on public.verlosung_ereignis (los_id)
  where art in ('verfallen', 'uebergeben');
create index verlosung_ereignis_los on public.verlosung_ereignis (los_id);
create index verlosung_los_teilnahme on public.verlosung_los (teilnahme_id);

create function intern.sperre_verlosung() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Eine Verlosung wird nur angefügt, nie geändert oder gelöscht.'
    using errcode = 'restrict_violation';
end
$$;

revoke all on function intern.sperre_verlosung() from public, anon, authenticated, service_role;

create trigger verlosung_ziehung_nur_anfuegen
  before update or delete on public.verlosung_ziehung
  for each row execute function intern.sperre_verlosung();
create trigger verlosung_ziehung_nicht_leeren
  before truncate on public.verlosung_ziehung
  for each statement execute function intern.sperre_verlosung();
create trigger verlosung_los_nur_anfuegen
  before update or delete on public.verlosung_los
  for each row execute function intern.sperre_verlosung();
create trigger verlosung_los_nicht_leeren
  before truncate on public.verlosung_los
  for each statement execute function intern.sperre_verlosung();
create trigger verlosung_ereignis_nur_anfuegen
  before update or delete on public.verlosung_ereignis
  for each row execute function intern.sperre_verlosung();
create trigger verlosung_ereignis_nicht_leeren
  before truncate on public.verlosung_ereignis
  for each statement execute function intern.sperre_verlosung();

alter table public.verlosung_ziehung enable row level security;
alter table public.verlosung_ziehung force row level security;
revoke all on table public.verlosung_ziehung from public, anon, authenticated, service_role;
alter table public.verlosung_los enable row level security;
alter table public.verlosung_los force row level security;
revoke all on table public.verlosung_los from public, anon, authenticated, service_role;
alter table public.verlosung_ereignis enable row level security;
alter table public.verlosung_ereignis force row level security;
revoke all on table public.verlosung_ereignis from public, anon, authenticated, service_role;

alter table public.betreiber_protokoll drop constraint betreiber_protokoll_handlung_check;
alter table public.betreiber_protokoll add constraint betreiber_protokoll_handlung_check check (handlung in (
  'link_eingeloest',
  'totp_eingerichtet',
  'angemeldet',
  'vorsitzung_beendet_fehlversuche',
  'gesperrt_fehlversuche',
  'entschluesseln_gescheitert',
  'abgemeldet',
  'entfernt',
  'zurueckgesetzt',
  -- seit B
  'verein_angelegt',
  'verein_geaendert',
  'eingeladen',
  'ansprechperson_eingesetzt',
  'ansprechperson_ersetzt',
  'ansprechperson_geloescht',
  'auskunft',
  'angezeigt',
  -- seit E
  'zusage_zurueckgezogen',
  -- seit C1
  'sponsor_angelegt',
  'sponsor_geaendert',
  'aktion_angelegt',
  'aktion_geaendert',
  'verein_hinzugefuegt',
  'verein_entfernt',
  'kennung_geaendert',
  -- seit C2
  'benachrichtigt',
  -- seit D1
  'freigabe_angefragt',
  'freigabe_widerrufen',
  'freigabe_name_entfernt',
  -- seit D2
  'aktion_freigeschaltet',
  -- seit 4b B
  'teilnahme_gestrichen',
  'streichung_aufgehoben',
  'pruefansicht_angezeigt',
  -- seit 4b C1
  'abrechnung_eingefroren',
  -- seit 4b D
  'korrektur_eingetragen',
  'auszahlung_vermerkt',
  -- seit 4b Eb
  'ausgelost',
  'gewinner_benachrichtigt',
  'los_verfallen',
  'preis_uebergeben'
));

-- ---- Stand der Lose ----

-- Je Los einer Ziehung: Rang, Teilnahme, Stand und erste Benachrichtigung. Stand: verfallen,
-- uebergeben, aktiv (unter den ersten verlosung_gewinner nicht verfallenen nach Rang), abgelaufen
-- (wäre aktiv, aber die Frist für Gewinner ist vorbei: kein Gewinner mehr, Übergeben geht noch)
-- oder wartend. Eine Definition für Seite, Hüllen, Auskunft und Löschfristen.
create function intern.verlosung_lose(p_ziehung uuid)
returns table (los_id uuid, rang integer, teilnahme_id uuid, zustand text, benachrichtigt_am timestamptz)
language sql stable
set search_path = ''
as $$
  with l as (
    select vl.id, vl.rang, vl.teilnahme_id,
      (select e.art from public.verlosung_ereignis e
       where e.los_id = vl.id and e.art in ('verfallen', 'uebergeben')) as erledigt,
      (select min(e.zeitpunkt) from public.verlosung_ereignis e
       where e.los_id = vl.id and e.art = 'benachrichtigt') as benachrichtigt_am
    from public.verlosung_los vl
    where vl.ziehung_id = p_ziehung
  ),
  p as (
    select l.*, row_number() over (partition by l.erledigt is distinct from 'verfallen' order by l.rang) as platz
    from l
  )
  select p.id, p.rang, p.teilnahme_id,
    case
      when p.erledigt = 'verfallen' then 'verfallen'
      when p.erledigt = 'uebergeben' then 'uebergeben'
      when p.platz <= a.verlosung_gewinner
        then case when now() < z.zeitpunkt + make_interval(days => a.frist_gewinner_tage) then 'aktiv' else 'abgelaufen' end
      else 'wartend'
    end,
    p.benachrichtigt_am
  from p
  cross join public.verlosung_ziehung z
  join public.aktion a on a.id = z.aktion_id
  where z.id = p_ziehung
$$;

-- ---- Ausnahme in den Löschfristen (Abschnitt 9, H6) ----

create or replace function intern.fan_in_frist(p_fan uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.teilnahme t join public.aktion a on a.id = t.aktion_id
    where t.fan_id = p_fan
      and now() < greatest(a.ende + make_interval(days => a.loeschfrist_ohne_werbung_tage),
                           a.ende + make_interval(hours => a.nachfrist_stunden))
  )
  -- Seit 4b Eb: Fans aktiver und wartender Lose, solange ein Platz offen ist und die Frist für
  -- Gewinner läuft. Verfallene und übergebene Lose fallen sofort heraus.
  or exists (
    select 1
    from public.teilnahme t
    join public.verlosung_los vl on vl.teilnahme_id = t.id
    join public.verlosung_ziehung z on z.id = vl.ziehung_id
    join public.aktion a on a.id = z.aktion_id
    cross join lateral (
      select l.los_id, l.zustand, count(*) filter (where l.zustand = 'uebergeben') over () as uebergeben
      from intern.verlosung_lose(z.id) l
    ) l
    where t.fan_id = p_fan
      and l.los_id = vl.id
      and now() < z.zeitpunkt + make_interval(days => a.frist_gewinner_tage)
      and l.zustand in ('aktiv', 'wartend')
      and l.uebergeben < a.verlosung_gewinner
  )
$$;

-- ---- Hüllen für betreiber_zugang ----

-- Auslosen. Sperrt die Aktion, damit ein zweiter gleichzeitiger Versuch wartet und dann "schon
-- ausgelost" bekommt. Fehlercodes: HTF26 nicht gefunden, HTF33 keine Verlosung, HTF34 noch nicht
-- eingefroren, HTF35 schon ausgelost, HTF36 Löschfrist vorbei. Ohne gültige Sitzung: null.
create function intern.betreiber_auslosen(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion public.aktion%rowtype;
  v_ergebnis jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a where a.id = p_aktion for no key update;
  if not found then
    raise exception 'Diese Aktion gibt es nicht.' using errcode = 'HTF26';
  end if;
  if not v_aktion.verlosung then
    raise exception 'Diese Aktion hat keine Verlosung.' using errcode = 'HTF33';
  end if;
  if not exists (select 1 from public.abrechnung r where r.aktion_id = p_aktion) then
    raise exception 'Ausgelost wird erst nach dem Einfrieren der Abrechnung.' using errcode = 'HTF34';
  end if;
  if exists (select 1 from public.verlosung_ziehung z where z.aktion_id = p_aktion) then
    raise exception 'Diese Aktion ist schon ausgelost.' using errcode = 'HTF35';
  end if;
  -- Danach wären nur noch Fans mit Werbe-Einwilligung im Topf (Abschnitt 1).
  if now() >= v_aktion.ende + make_interval(days => v_aktion.loeschfrist_ohne_werbung_tage) then
    raise exception 'Die Löschfrist ist vorbei, Auslosen geht nicht mehr.' using errcode = 'HTF36';
  end if;
  -- Ein Statement: Der Topf wird einmal gelesen (eine CTE mit gen_random_uuid() wird nur einmal
  -- berechnet), daraus entstehen die Ziehung mit der Zahl der Lose und die gezogenen Lose.
  with topf as (
    select t.id, gen_random_uuid() as schluessel
    from public.abrechnung r
    join public.abrechnung_verein rv on rv.abrechnung_id = r.id
    cross join lateral intern.zaehlende_teilnahme_ids(rv.aktion_je_verein_id) i
    join public.teilnahme t on t.id = i.id
    where r.aktion_id = p_aktion
      and t.fan_id is not null
      and (select s.art from intern.streichung(t.id) s) is distinct from 'gestrichen'
      and exists (
        select 1 from public.einwilligung_ereignis e
        join public.einwilligungstext et on et.id = e.einwilligungstext_id
        where e.teilnahme_id = t.id and e.art = 'bestaetigt' and et.art = 'verlosung')
  ),
  ziehung as (
    insert into public.verlosung_ziehung (aktion_id, lose, betreiber_id)
    select p_aktion, count(*), v_betreiber from topf
    returning id, lose
  ),
  gezogen as (
    insert into public.verlosung_los (ziehung_id, rang, teilnahme_id)
    select z.id, g.rang, g.id
    from ziehung z
    cross join (select x.id, row_number() over (order by x.schluessel)::integer as rang from topf x) g
    where g.rang <= v_aktion.verlosung_gewinner + 3
    returning 1
  )
  select jsonb_build_object('ziehung_id', z.id, 'lose', z.lose, 'gezogen', (select count(*) from gezogen))
    into v_ergebnis from ziehung z;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'ausgelost', array[p_aktion, (v_ergebnis ->> 'ziehung_id')::uuid]);
  return v_ergebnis;
end
$$;

-- Verlosung einer Aktion für die Seite: Werte, Fristen und je Los Rang, Kurznummer und Stand.
-- Nie Namen oder Adressen. Ohne gültige Sitzung oder für eine unbekannte Aktion: null.
create function intern.betreiber_verlosung(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'aktion_id', a.id, 'titel', a.titel, 'verlosung', a.verlosung,
      'preis', a.verlosung_preis, 'gewinner', a.verlosung_gewinner,
      'antwort_tage', a.verlosung_antwort_tage, 'frist_gewinner_tage', a.frist_gewinner_tage,
      'eingefroren', exists (select 1 from public.abrechnung r where r.aktion_id = a.id),
      'auslosen_bis', a.ende + make_interval(days => a.loeschfrist_ohne_werbung_tage),
      'jetzt', now(),
      'ziehung', (
        select jsonb_build_object(
          'zeitpunkt', z.zeitpunkt, 'lose', z.lose,
          'frist_bis', z.zeitpunkt + make_interval(days => a.frist_gewinner_tage),
          -- Plätze ohne aktives oder übergebenes Los: alle Lose verfallen oder Frist abgelaufen.
          'ohne_gewinner', a.verlosung_gewinner - (
            select count(*) from intern.verlosung_lose(z.id) l where l.zustand in ('aktiv', 'uebergeben'))::integer,
          'gezogen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', l.los_id, 'rang', l.rang, 'kurznummer', left(l.teilnahme_id::text, 6),
              'zustand', l.zustand, 'daten_geloescht', t.fan_id is null,
              'benachrichtigt_am', l.benachrichtigt_am,
              'antwort_bis', l.benachrichtigt_am + make_interval(days => a.verlosung_antwort_tage),
              'erledigt_am', (
                select e.zeitpunkt from public.verlosung_ereignis e
                where e.los_id = l.los_id and e.art in ('verfallen', 'uebergeben'))
            ) order by l.rang)
            from intern.verlosung_lose(z.id) l
            join public.teilnahme t on t.id = l.teilnahme_id
          ), '[]'::jsonb))
        from public.verlosung_ziehung z where z.aktion_id = a.id)
    )
    from public.aktion a where a.id = p_aktion
  );
end
$$;

-- Bricht ab, wenn das Los nicht aktiv ist: HTF38 nach der Frist für Gewinner, sonst HTF37.
create function intern.verlosung_los_aktiv(p_ziehung uuid, p_los uuid)
returns void
language plpgsql stable
set search_path = ''
as $$
declare
  v_zustand text := (select l.zustand from intern.verlosung_lose(p_ziehung) l where l.los_id = p_los);
begin
  if v_zustand = 'abgelaufen' then
    raise exception 'Die Frist für Gewinner ist abgelaufen.' using errcode = 'HTF38';
  end if;
  if v_zustand is distinct from 'aktiv' then
    raise exception 'Dieses Los ist nicht aktiv.' using errcode = 'HTF37';
  end if;
end
$$;

-- Adresse eines aktiven Loses für die Gewinnermail. Legt unter der Sperre des Fans je einen neuen
-- Abmelde- und Löschlink an (nur Prüfwerte). Kein Protokoll hier, die Adresse steht nirgends
-- außer in dieser Antwort an den Versand. Nur bis zum ersten Eintrag "benachrichtigt"; ein
-- Doppelklick kann selten zwei gleiche Mails schicken (Abschnitt 2). Fehlercodes: HTF26 nicht
-- gefunden, HTF37 nicht aktiv, HTF38 Frist für Gewinner abgelaufen, HTF39 Daten gelöscht, HTF41
-- schon benachrichtigt. Ohne gültige Sitzung: null.
create function intern.betreiber_gewinner_versand(
  p_sitzung_pruefwert text, p_adressen text[], p_los uuid, p_abmelden text, p_loeschen text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_los public.verlosung_los%rowtype;
  v_ziehung public.verlosung_ziehung%rowtype;
  v_aktion public.aktion%rowtype;
  v_fan public.fan%rowtype;
  v_kurz text;
begin
  if v_betreiber is null then
    return null;
  end if;
  select vl.* into v_los from public.verlosung_los vl where vl.id = p_los;
  if not found then
    raise exception 'Dieses Los gibt es nicht.' using errcode = 'HTF26';
  end if;
  -- Teilt die Sperre mit Verfallen und Übergeben: Ein verfallenes Los bekommt keine Mail.
  select z.* into strict v_ziehung from public.verlosung_ziehung z where z.id = v_los.ziehung_id for share;
  select a.* into strict v_aktion from public.aktion a where a.id = v_ziehung.aktion_id;
  perform intern.verlosung_los_aktiv(v_ziehung.id, p_los);
  select f.* into v_fan from public.fan f
  where f.id = (select t.fan_id from public.teilnahme t where t.id = v_los.teilnahme_id)
  for update;
  if not found then
    raise exception 'Die Daten dieses Gewinners sind gelöscht.' using errcode = 'HTF39';
  end if;
  -- Eine zweite Mail nennte eine falsche Antwortfrist: Die läuft ab der ersten.
  if exists (select 1 from public.verlosung_ereignis e where e.los_id = p_los and e.art = 'benachrichtigt') then
    raise exception 'Dieser Gewinner ist schon benachrichtigt.' using errcode = 'HTF41';
  end if;
  insert into public.link_token (pruefwert, zweck, verein_id, fan_id) values
    (p_abmelden, 'abmelden', v_fan.verein_id, v_fan.id),
    (p_loeschen, 'loeschen', v_fan.verein_id, v_fan.id);
  v_kurz := left(v_los.teilnahme_id::text, 6);
  return jsonb_build_object(
    'an', v_fan.email,
    'verein', (select v.name from public.verein v where v.id = v_fan.verein_id),
    'aktion', v_aktion.titel,
    'preis', v_aktion.verlosung_preis,
    'antwort_tage', v_aktion.verlosung_antwort_tage,
    -- Kurznummer als Bezug, mit Rang, falls sie in dieser Ziehung nicht eindeutig ist (Abschnitt 12).
    'bezug', case
      when (select count(*) from public.verlosung_los x
            where x.ziehung_id = v_ziehung.id and left(x.teilnahme_id::text, 6) = v_kurz) > 1
      then v_kurz || '-' || v_los.rang
      else v_kurz
    end
  );
end
$$;

-- Nach erfolgreichem Versand, nur für ein aktives Los. Darf je Los mehrfach vorkommen (etwa nach
-- einem Doppelklick), die Antwortfrist beginnt mit dem ersten Eintrag. Fehlercodes: HTF26 nicht
-- gefunden, HTF37 nicht aktiv, HTF38 Frist für Gewinner abgelaufen. Ohne gültige Sitzung: null.
create function intern.betreiber_gewinner_benachrichtigt(p_sitzung_pruefwert text, p_adressen text[], p_los uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_ziehung uuid;
  v_aktion uuid;
  v_id uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select z.id, z.aktion_id into v_ziehung, v_aktion
  from public.verlosung_los vl join public.verlosung_ziehung z on z.id = vl.ziehung_id
  where vl.id = p_los
  for share of z;
  if not found then
    raise exception 'Dieses Los gibt es nicht.' using errcode = 'HTF26';
  end if;
  -- Nur für ein aktives Los, sonst begänne eine Antwortfrist ohne gültige Mail.
  perform intern.verlosung_los_aktiv(v_ziehung, p_los);
  insert into public.verlosung_ereignis (los_id, art, betreiber_id) values (p_los, 'benachrichtigt', v_betreiber)
    returning id into v_id;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'gewinner_benachrichtigt', array[v_aktion, p_los]);
  return jsonb_build_object('id', v_id);
end
$$;

-- Gemeinsamer Teil von Verfallen und Übergeben: sperrt die Ziehung, prüft den Stand des Loses
-- und trägt das Ende ein. Fehlercodes: HTF26, HTF37, HTF38 (nur Verfallen), HTF40 Antwortfrist
-- läuft noch (nur Verfallen).
create function intern.verlosung_los_beenden(p_betreiber uuid, p_los uuid, p_art text)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_los public.verlosung_los%rowtype;
  v_ziehung public.verlosung_ziehung%rowtype;
  v_aktion public.aktion%rowtype;
  v_lage record;
  v_id uuid;
begin
  select vl.* into v_los from public.verlosung_los vl where vl.id = p_los;
  if not found then
    raise exception 'Dieses Los gibt es nicht.' using errcode = 'HTF26';
  end if;
  select z.* into strict v_ziehung from public.verlosung_ziehung z where z.id = v_los.ziehung_id for update;
  select a.* into strict v_aktion from public.aktion a where a.id = v_ziehung.aktion_id;
  select l.zustand, l.benachrichtigt_am, t.fan_id is null as geloescht into strict v_lage
  from intern.verlosung_lose(v_ziehung.id) l join public.teilnahme t on t.id = l.teilnahme_id
  where l.los_id = p_los;
  -- Übergeben geht auch nach der Frist für Gewinner, falls der Preis schon unterwegs ist.
  -- Verfallen dann nicht: Nach der Frist rückt niemand mehr nach.
  if v_lage.zustand = 'abgelaufen' and p_art = 'verfallen' then
    raise exception 'Die Frist für Gewinner ist abgelaufen.' using errcode = 'HTF38';
  end if;
  if v_lage.zustand not in ('aktiv', 'abgelaufen') then
    raise exception 'Dieses Los ist nicht aktiv.' using errcode = 'HTF37';
  end if;
  if p_art = 'verfallen' then
    -- Sofort bei gelöschten Daten oder ohne erfolgreichen Versand, sonst nach der Antwortfrist.
    if not v_lage.geloescht and v_lage.benachrichtigt_am is not null
       and now() < v_lage.benachrichtigt_am + make_interval(days => v_aktion.verlosung_antwort_tage) then
      raise exception 'Die Antwortfrist läuft noch.' using errcode = 'HTF40';
    end if;
  end if;
  insert into public.verlosung_ereignis (los_id, art, betreiber_id) values (p_los, p_art, p_betreiber)
    returning id into v_id;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (p_betreiber, case p_art when 'verfallen' then 'los_verfallen' else 'preis_uebergeben' end,
            array[v_aktion.id, p_los]);
  return jsonb_build_object('id', v_id);
end
$$;

create function intern.betreiber_los_verfallen(p_sitzung_pruefwert text, p_adressen text[], p_los uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
begin
  if v_betreiber is null then
    return null;
  end if;
  return intern.verlosung_los_beenden(v_betreiber, p_los, 'verfallen');
end
$$;

create function intern.betreiber_preis_uebergeben(p_sitzung_pruefwert text, p_adressen text[], p_los uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
begin
  if v_betreiber is null then
    return null;
  end if;
  return intern.verlosung_los_beenden(v_betreiber, p_los, 'uebergeben');
end
$$;

-- ---- Startseite: offene Verlosungen ----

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
    'letzter_fristenlauf', (select max(l.zeitpunkt) from public.fristen_lauf l),
    -- Überblick (Plan 4b, Abschnitt 3): freigeschaltete Aktionen ohne Abrechnung mit den zählenden Teilnahmen je
    -- Verein. Betrag und nächste Frist rechnet die Anwendung. Keine Personendaten.
    'aktionen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'titel', a.titel, 'kampagnentyp', a.kampagnentyp,
        'beginn', a.beginn, 'ende', a.ende, 'nachfrist_stunden', a.nachfrist_stunden,
        'pruef_frist_tage', a.pruef_frist_tage,
        'betrag_cent', g.betrag_cent, 'obergrenze_cent', g.obergrenze_cent,
        'teilnahmen', coalesce((
          select jsonb_agg(intern.zaehlende_teilnahmen(av.id) order by av.id)
          from public.aktion_je_verein av where av.aktion_id = a.id), '[]'::jsonb)
      ) order by a.ende, a.id)
      from public.aktion a
      left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
      where a.status = 'freigeschaltet'
        and not exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
    ), '[]'::jsonb),
    -- Abgerechnete Aktionen mit Vereinen, deren offener Betrag nicht 0 ist.
    'offene_auszahlungen', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'titel', x.titel, 'vereine', x.n) order by x.titel, x.id)
      from (
        select a.id, a.titel, count(*)::integer as n
        from public.abrechnung r
        join public.aktion a on a.id = r.aktion_id
        join public.abrechnung_verein rv on rv.abrechnung_id = r.id
        cross join lateral intern.auszahlung_summen(rv.id) s
        where s.offen_cent <> 0
        group by a.id, a.titel
      ) x
    ), '[]'::jsonb),
    -- Seit 4b Eb: abgerechnete Aktionen mit Verlosung, die noch nicht ausgelost sind oder ein
    -- aktives Los haben (offene_plaetze: Zahl der aktiven Lose). Keine Personendaten.
    'verlosungen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'titel', x.titel, 'ausgelost', x.ausgelost,
        'auslosen_bis', x.auslosen_bis, 'frist_bis', x.frist_bis, 'offene_plaetze', x.offen
      ) order by x.auslosen_bis, x.id)
      from (
        select a.id, a.titel, z.id is not null as ausgelost,
               a.ende + make_interval(days => a.loeschfrist_ohne_werbung_tage) as auslosen_bis,
               z.zeitpunkt + make_interval(days => a.frist_gewinner_tage) as frist_bis,
               coalesce((select count(*) from intern.verlosung_lose(z.id) l where l.zustand = 'aktiv'), 0)::integer as offen
        from public.aktion a
        join public.abrechnung r on r.aktion_id = a.id
        left join public.verlosung_ziehung z on z.aktion_id = a.id
        where a.verlosung
      ) x
      where not x.ausgelost or x.offen > 0
    ), '[]'::jsonb)
  );
end
$$;


-- ---- Auskunft: Los der eigenen Teilnahme ----

create or replace function intern.auskunft(p_email text, p_abmelden text[], p_loeschen text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_fans uuid[];
  v_links integer := coalesce(array_length(p_abmelden, 1), 0);
begin
  select array_agg(x.id order by x.id) into v_fans from (
    select f.id from public.fan f where lower(f.email) = lower(p_email) order by f.id for update
  ) x;
  if v_fans is not null then
    insert into public.link_token (pruefwert, zweck, verein_id, fan_id)
      select p_abmelden[n], 'abmelden', f.verein_id, f.id
      from unnest(v_fans) with ordinality as u (id, n)
      join public.fan f on f.id = u.id
      where n <= v_links;
    if p_loeschen is not null then
      insert into public.link_token (pruefwert, zweck, verein_id, fan_id)
        select p_loeschen, 'loeschen', f.verein_id, f.id from public.fan f where f.id = v_fans[1];
    end if;
  end if;
  return (
  with
  fans as (
    select f.* from public.fan f where f.id = any (coalesce(v_fans, '{}'))
  ),
  -- Nur offene Links. Name nur, wenn er an diesem Link steht. Sonst stimmte er mit dem
  -- gespeicherten Namen des Fans überein, und der gehört zu einer anderen Schreibweise.
  varianten as (
    select l.*
    from public.link_token l join public.fan f on f.id = l.fan_id
    where l.zweck = 'bestaetigen' and l.verbraucht_am is null
      and lower(l.email_neu) = lower(p_email)
      and lower(f.email) <> lower(p_email)
  ),
  ergebnis as (
    select
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'nr', case when array_position(v_fans, f.id) <= v_links then array_position(v_fans, f.id) end,
          'verein', v.name,
          'vorname', f.vorname,
          'nachname', f.nachname,
          'email', f.email,
          'erstellt_am', f.erstellt_am,
          'teilnahmen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'angemeldet_am', t.angemeldet_am,
              'bestaetigt_am', t.bestaetigt_am,
              'pruef_domain', t.pruef_domain,
              'pruef_wegwerf', t.pruef_wegwerf,
              'pruef_ip', t.pruef_ip_wert is not null,
              -- Seit 4b (C2): Streichungen der eigenen Teilnahme mit Grund, in ihrer Reihenfolge.
              'streichungen', coalesce((
                select jsonb_agg(jsonb_build_object('art', s.art, 'grund', s.grund, 'zeitpunkt', s.zeitpunkt)
                  order by s.nr)
                from public.teilnahme_streichung s where s.teilnahme_id = t.id
              ), '[]'::jsonb),
              -- Seit 4b Eb: das gezogene Los der eigenen Teilnahme mit Rang und Stand.
              'los', (
                select jsonb_build_object('rang', l.rang, 'zustand', l.zustand)
                from public.verlosung_los vl
                cross join lateral intern.verlosung_lose(vl.ziehung_id) l
                where vl.teilnahme_id = t.id and l.los_id = vl.id
              )
            ) order by t.angemeldet_am)
            from public.teilnahme t join public.aktion a on a.id = t.aktion_id
            where t.fan_id = f.id
          ), '[]'::jsonb),
          'einwilligungen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'text', et.art,
              'fassung', et.version,
              'ereignis', e.art,
              'zeitpunkt', e.zeitpunkt,
              'alter_bestaetigt', e.alter_bestaetigt
            ) order by e.zeitpunkt, e.art, et.art)
            from public.einwilligung_ereignis e
            join public.einwilligungstext et on et.id = e.einwilligungstext_id
            left join public.teilnahme t on t.id = e.teilnahme_id
            left join public.aktion a on a.id = t.aktion_id
            left join public.link_token l on l.id = e.link_token_id
            where e.fan_id = f.id
              and (l.email_neu is null or lower(l.email_neu) = lower(p_email))
          ), '[]'::jsonb),
          'offene_namen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'vorname', l.vorname_neu,
              'nachname', l.nachname_neu,
              'am', l.erstellt_am
            ) order by l.erstellt_am)
            from public.link_token l
            join public.teilnahme t on t.id = l.teilnahme_id
            join public.aktion a on a.id = t.aktion_id
            where l.fan_id = f.id and l.zweck = 'bestaetigen' and l.verbraucht_am is null
              and l.vorname_neu is not null
              and (l.email_neu is null or lower(l.email_neu) = lower(p_email))
          ), '[]'::jsonb)
        ) order by f.id)
        from fans f join public.verein v on v.id = f.verein_id
      ), '[]'::jsonb) as fans,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'verein', ve.name,
          'aktion', a.titel,
          'vorname', x.vorname_neu,
          'nachname', x.nachname_neu,
          'email', x.email_neu,
          'am', x.erstellt_am,
          'einwilligungen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'text', et.art,
              'fassung', et.version,
              'ereignis', e.art,
              'zeitpunkt', e.zeitpunkt,
              'alter_bestaetigt', e.alter_bestaetigt
            ) order by e.zeitpunkt, e.art, et.art)
            from public.einwilligung_ereignis e
            join public.einwilligungstext et on et.id = e.einwilligungstext_id
            where e.link_token_id = x.id
          ), '[]'::jsonb)
        ) order by x.erstellt_am)
        from varianten x
        join public.verein ve on ve.id = x.verein_id
        join public.teilnahme t on t.id = x.teilnahme_id
        join public.aktion a on a.id = t.aktion_id
      ), '[]'::jsonb) as anmeldungen
  )
  select case
    when jsonb_array_length(r.fans) = 0 and jsonb_array_length(r.anmeldungen) = 0 then null
    else jsonb_build_object(
      'fans', r.fans, 'anmeldungen', r.anmeldungen,
      'loeschen', v_fans is not null and p_loeschen is not null
    )
  end
  from ergebnis r
  );
end
$$;


revoke all on function intern.verlosung_lose(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.verlosung_los_aktiv(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function intern.verlosung_los_beenden(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_auslosen(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_verlosung(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_gewinner_versand(text, text[], uuid, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_gewinner_benachrichtigt(text, text[], uuid)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_los_verfallen(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_preis_uebergeben(text, text[], uuid) from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_auslosen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_verlosung(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_gewinner_versand(text, text[], uuid, text, text) to betreiber_zugang;
grant execute on function intern.betreiber_gewinner_benachrichtigt(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_los_verfallen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_preis_uebergeben(text, text[], uuid) to betreiber_zugang;
