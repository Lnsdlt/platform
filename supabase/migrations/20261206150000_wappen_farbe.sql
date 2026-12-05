-- Bauschritt 3, Abschnitt C: Wappen und Farbe des Vereins (docs/plan-bauschritt-3.md,
-- Abschnitte 2, 4, 7 und 8).
--
-- Das Wappen liegt bis Supabase als neu berechnetes PNG in der Datenbank. Den Upload prüft und
-- berechnet die Anwendung (sharp), die Datenbank prüft Sitzung, Verein, Begrenzung und die
-- Grundform. Alle Funktionen für den Verein ermitteln den Verein selbst aus der Sitzung.

-- Uploads je Verein und Kalendertag (H7) und Frist für ältere Wappen (H6). Der vorläufige
-- Standardwert gilt nur für die bestehende Zeile und wird sofort entfernt.
alter table public.betrieb_einstellung
  add column uploads_je_verein_tag integer not null default 10 check (uploads_je_verein_tag > 0),
  add column frist_alte_wappen_tage integer not null default 30 check (frist_alte_wappen_tage > 0);
alter table public.betrieb_einstellung
  alter column uploads_je_verein_tag drop default,
  alter column frist_alte_wappen_tage drop default;

-- Wappen. Die jüngste Zeile je Verein gilt (nach nummer). Ändern ist gesperrt, Löschen nur für
-- Zeilen, die länger als die Frist ersetzt sind. Die Prüfsumme berechnet die Datenbank.
create table public.vereinsbild (
  id uuid primary key default gen_random_uuid(),
  nummer bigint generated always as identity unique,
  verein_id uuid not null references public.verein (id),
  png bytea not null
    check (octet_length(png) between 8 and 8388608)
    check (substring(png from 1 for 8) = '\x89504e470d0a1a0a'::bytea),
  breite integer not null check (breite between 1 and 1000),
  hoehe integer not null check (hoehe between 1 and 2000),
  pruefsumme text not null generated always as (encode(sha256(png), 'hex')) stored,
  rechte_bestaetigt_am timestamptz not null,
  hochgeladen_von uuid not null,
  hochgeladen_am timestamptz not null default now(),
  foreign key (hochgeladen_von, verein_id) references public.ansprechperson (id, verein_id)
);
create index vereinsbild_verein on public.vereinsbild (verein_id, nummer desc);
create index vereinsbild_person on public.vereinsbild (hochgeladen_von);

alter table public.vereinsbild enable row level security;
alter table public.vereinsbild force row level security;
revoke all on public.vereinsbild from public, anon, authenticated, service_role;

-- Hauptfarbe. Die jüngste Zeile gilt. Nur anfügen.
create table public.vereinsfarbe (
  id uuid primary key default gen_random_uuid(),
  nummer bigint generated always as identity unique,
  verein_id uuid not null references public.verein (id),
  farbe text not null check (farbe ~ '^#[0-9a-f]{6}$'),
  schriftfarbe text not null check (schriftfarbe in ('schwarz', 'weiss')),
  gesetzt_von uuid not null,
  gesetzt_am timestamptz not null default now(),
  foreign key (gesetzt_von, verein_id) references public.ansprechperson (id, verein_id)
);
create index vereinsfarbe_verein on public.vereinsfarbe (verein_id, nummer desc);
create index vereinsfarbe_person on public.vereinsfarbe (gesetzt_von);

alter table public.vereinsfarbe enable row level security;
alter table public.vereinsfarbe force row level security;
revoke all on public.vereinsfarbe from public, anon, authenticated, service_role;

-- Upload-Versuche, nur für die Begrenzung, ohne Inhalt.
create table public.upload_versuch (
  id uuid primary key default gen_random_uuid(),
  verein_id uuid not null references public.verein (id),
  zeitpunkt timestamptz not null default now()
);
create index upload_versuch_verein on public.upload_versuch (verein_id, zeitpunkt);

alter table public.upload_versuch enable row level security;
alter table public.upload_versuch force row level security;
revoke all on public.upload_versuch from public, anon, authenticated, service_role;

-- Kalendertag in Europe/Berlin (H7).
create or replace function intern.berliner_tag(p_zeitpunkt timestamptz)
returns date
language sql immutable
set search_path = ''
as $$
  select (p_zeitpunkt at time zone 'Europe/Berlin')::date
$$;

-- Wappen: Ändern und Leeren gesperrt. Löschen nur, wenn eine jüngere Zeile desselben Vereins
-- seit mindestens der Frist besteht. Die jüngste Zeile bleibt also immer.
create or replace function intern.sperre_vereinsbild() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_frist integer;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Wappen können nicht geleert werden.' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Ein Wappen wird nicht geändert, nur neu hochgeladen.' using errcode = 'restrict_violation';
  end if;
  select b.frist_alte_wappen_tage into v_frist from public.betrieb_einstellung b;
  if v_frist is null or not exists (
    select 1 from public.vereinsbild n
    where n.verein_id = old.verein_id and n.nummer > old.nummer
      and n.hochgeladen_am + make_interval(days => v_frist) <= now()
  ) then
    raise exception 'Ein Wappen wird erst nach der Frist nach seinem Ersetzen gelöscht.'
      using errcode = 'restrict_violation';
  end if;
  return old;
end
$$;

create trigger vereinsbild_gesperrt
  before update or delete on public.vereinsbild
  for each row execute function intern.sperre_vereinsbild();
create trigger vereinsbild_nicht_leeren
  before truncate on public.vereinsbild
  for each statement execute function intern.sperre_vereinsbild();

-- Farbe: nur anfügen.
create or replace function intern.sperre_vereinsfarbe() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Farben werden nur angefügt.' using errcode = 'restrict_violation';
end
$$;

create trigger vereinsfarbe_gesperrt
  before update or delete on public.vereinsfarbe
  for each row execute function intern.sperre_vereinsfarbe();
create trigger vereinsfarbe_nicht_leeren
  before truncate on public.vereinsfarbe
  for each statement execute function intern.sperre_vereinsfarbe();

-- Sperrt die Person der Sitzung (FOR SHARE) und danach den Verein (FOR NO KEY UPDATE), damit
-- gleichzeitige Vorgänge desselben Vereins nacheinander laufen. Prüft unter der Sperre, dass die
-- Person noch aktiv ist. Ergebnis: Verein und Person, oder keine Zeile.
create or replace function intern.verein_sitzung_sperren(p_sitzung_pruefwert text)
returns table (verein_id uuid, ansprechperson_id uuid)
language plpgsql volatile
set search_path = ''
as $$
declare
  v_sitzung record;
begin
  select g.verein_id, g.ansprechperson_id into v_sitzung
    from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g;
  if not found then
    return;
  end if;
  perform 1 from public.ansprechperson a
    where a.id = v_sitzung.ansprechperson_id and a.verein_id = v_sitzung.verein_id and a.ersetzt_am is null
    for share;
  if not found then
    return;
  end if;
  perform 1 from public.verein v where v.id = v_sitzung.verein_id for no key update;
  verein_id := v_sitzung.verein_id;
  ansprechperson_id := v_sitzung.ansprechperson_id;
  return next;
end
$$;

-- Zählt einen Upload-Versuch vor dem Dekodieren (H7). Ergebnis: 'erlaubt', 'begrenzt' oder
-- 'ungueltig' (keine gültige Sitzung). Ein abgewiesener Versuch wird nicht gespeichert.
create or replace function intern.verein_upload_zaehlen(p_sitzung_pruefwert text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
  v_grenze integer;
  v_anzahl integer;
begin
  select * into v_s from intern.verein_sitzung_sperren(p_sitzung_pruefwert);
  if not found then
    return 'ungueltig';
  end if;
  select b.uploads_je_verein_tag into v_grenze from public.betrieb_einstellung b;
  if v_grenze is null then
    raise exception 'Die Betriebseinstellung fehlt.' using errcode = 'no_data_found';
  end if;
  select count(*) into v_anzahl from public.upload_versuch u
    where u.verein_id = v_s.verein_id and intern.berliner_tag(u.zeitpunkt) = intern.berliner_tag(now());
  if v_anzahl >= v_grenze then
    return 'begrenzt';
  end if;
  insert into public.upload_versuch (verein_id) values (v_s.verein_id);
  return 'erlaubt';
end
$$;

-- Speichert ein neu berechnetes Wappen des eigenen Vereins. Ergebnis: 'gespeichert',
-- 'unveraendert' (gleich dem geltenden Wappen) oder 'ungueltig'.
create or replace function intern.verein_wappen_speichern(
  p_sitzung_pruefwert text, p_png bytea, p_breite integer, p_hoehe integer, p_rechte boolean
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
begin
  if p_rechte is not true then
    return 'ungueltig';
  end if;
  select * into v_s from intern.verein_sitzung_sperren(p_sitzung_pruefwert);
  if not found then
    return 'ungueltig';
  end if;
  if (select b.pruefsumme from public.vereinsbild b where b.verein_id = v_s.verein_id
      order by b.nummer desc limit 1) = encode(sha256(p_png), 'hex') then
    return 'unveraendert';
  end if;
  insert into public.vereinsbild (verein_id, png, breite, hoehe, rechte_bestaetigt_am, hochgeladen_von)
    values (v_s.verein_id, p_png, p_breite, p_hoehe, now(), v_s.ansprechperson_id);
  return 'gespeichert';
end
$$;

-- Setzt die Hauptfarbe des eigenen Vereins. Eine unveränderte Wiederholung wird nicht erneut
-- gespeichert. Ergebnis: 'gespeichert', 'unveraendert' oder 'ungueltig'.
create or replace function intern.verein_farbe_setzen(p_sitzung_pruefwert text, p_farbe text, p_schriftfarbe text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
  v_jetzt record;
begin
  select * into v_s from intern.verein_sitzung_sperren(p_sitzung_pruefwert);
  if not found then
    return 'ungueltig';
  end if;
  select f.farbe, f.schriftfarbe into v_jetzt from public.vereinsfarbe f
    where f.verein_id = v_s.verein_id order by f.nummer desc limit 1;
  if found and v_jetzt.farbe = p_farbe and v_jetzt.schriftfarbe = p_schriftfarbe then
    return 'unveraendert';
  end if;
  insert into public.vereinsfarbe (verein_id, farbe, schriftfarbe, gesetzt_von)
    values (v_s.verein_id, p_farbe, p_schriftfarbe, v_s.ansprechperson_id);
  return 'gespeichert';
end
$$;

-- Liefert ein Wappen des eigenen Vereins mit dieser Prüfsumme, sonst null. Die Prüfsumme ist
-- kein Zugriffsschutz, das ist die Sitzung.
create or replace function intern.verein_wappen_lesen(p_sitzung_pruefwert text, p_pruefsumme text)
returns bytea
language sql stable security definer
set search_path = ''
as $$
  select b.png
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g
  join public.vereinsbild b on b.verein_id = g.verein_id and b.pruefsumme = p_pruefsumme
  order by b.nummer desc
  limit 1
$$;

-- Startseite des Bereichs /verein, ergänzt um geltendes Wappen (ohne Bild) und Farbe.
create or replace function intern.verein_bereich(p_sitzung_pruefwert text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'verein', v.name,
    'ansprechperson', jsonb_build_object('vorname', a.vorname, 'nachname', a.nachname, 'email', a.email),
    'sitzung_laeuft_ab', g.laeuft_ab,
    'datenschutzhinweis', (
      select jsonb_build_object('version', d.version, 'text', d.text)
      from public.datenschutzhinweis_verein d order by d.version desc limit 1
    ),
    'wappen', (
      select jsonb_build_object('pruefsumme', b.pruefsumme, 'breite', b.breite, 'hoehe', b.hoehe,
                                'hochgeladen_am', b.hochgeladen_am)
      from public.vereinsbild b where b.verein_id = g.verein_id order by b.nummer desc limit 1
    ),
    'farbe', (
      select jsonb_build_object('farbe', f.farbe, 'schriftfarbe', f.schriftfarbe, 'gesetzt_am', f.gesetzt_am)
      from public.vereinsfarbe f where f.verein_id = g.verein_id order by f.nummer desc limit 1
    )
  )
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g
  join public.verein v on v.id = g.verein_id
  join public.ansprechperson a on a.id = g.ansprechperson_id and a.verein_id = g.verein_id
$$;

-- Auskunft der Ansprechperson (Plan, Abschnitt 8, H5): ergänzt um ihre Wappen und Farben.
-- Das Bild selbst steht nicht in der Auskunft, nur seine Kenndaten.
create or replace function intern.ansprechperson_auskunft(p_id uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'person', jsonb_build_object(
      'vorname', a.vorname, 'nachname', a.nachname, 'email', a.email, 'verein', v.name,
      'erstellt_am', a.erstellt_am, 'ersetzt_am', a.ersetzt_am, 'daten_entfernt_am', a.daten_entfernt_am
    ),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'zweck', l.zweck, 'erstellt_am', l.erstellt_am, 'gueltig_bis', l.gueltig_bis,
        'verbraucht_am', l.verbraucht_am
      ) order by l.erstellt_am, l.id)
      from public.verein_link l where l.ansprechperson_id = a.id
    ), '[]'::jsonb),
    'sitzungen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'erstellt_am', s.erstellt_am, 'laeuft_ab', s.laeuft_ab, 'beendet_am', s.beendet_am
      ) order by s.erstellt_am, s.id)
      from public.verein_sitzung s where s.ansprechperson_id = a.id
    ), '[]'::jsonb),
    'zusagen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'aktion', ak.titel, 'zeitpunkt', z.zeitpunkt, 'art', z.art, 'zusagetext_version', zt.version,
        'sponsor', z.sponsor_name, 'beginn', z.beginn, 'ende', z.ende,
        'nachfrist_stunden', z.nachfrist_stunden,
        'betrag_cent', zg.betrag_cent, 'obergrenze_cent', zg.obergrenze_cent
      ) order by z.zeitpunkt, z.id)
      from public.zusage z
      join public.aktion ak on ak.id = z.aktion_id
      join public.zusagetext zt on zt.id = z.zusagetext_id
      left join public.zusage_geld_je_teilnahme zg on zg.zusage_id = z.id
      where z.ansprechperson_id = a.id
    ), '[]'::jsonb),
    'wappen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'hochgeladen_am', b.hochgeladen_am, 'rechte_bestaetigt_am', b.rechte_bestaetigt_am,
        'breite', b.breite, 'hoehe', b.hoehe, 'pruefsumme', b.pruefsumme
      ) order by b.nummer)
      from public.vereinsbild b where b.hochgeladen_von = a.id
    ), '[]'::jsonb),
    'farben', coalesce((
      select jsonb_agg(jsonb_build_object(
        'gesetzt_am', f.gesetzt_am, 'farbe', f.farbe, 'schriftfarbe', f.schriftfarbe
      ) order by f.nummer)
      from public.vereinsfarbe f where f.gesetzt_von = a.id
    ), '[]'::jsonb)
  )
  from public.ansprechperson a
  join public.verein v on v.id = a.verein_id
  where a.id = p_id
$$;

-- Fristen, Teil "verein": ergänzt um ältere Wappen (H6) und Upload-Versuche vergangener Tage.
-- Der Rest ist unverändert aus der Migration ansprechperson.
create or replace function intern.fristen(p_teil text)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_frist_tage integer;
  v_wappen_tage integer;
  v_r record;
  v_anzahl integer := 0;
  v_geloescht integer;
begin
  if p_teil is distinct from 'verein' then
    return intern.fristen_schritt2(p_teil);
  end if;

  -- a) Name und Mail ersetzter Personen nach der Frist (P4), mit ihren Links und Sitzungen.
  select b.frist_ersetzte_ansprechperson_tage, b.frist_alte_wappen_tage
    into v_frist_tage, v_wappen_tage from public.betrieb_einstellung b;
  if found then
    for v_r in
      select a.id from public.ansprechperson a
      where a.daten_entfernt_am is null and a.ersetzt_am + make_interval(days => v_frist_tage) <= now()
      order by a.id
    loop
      perform 1 from public.ansprechperson a
        where a.id = v_r.id and a.daten_entfernt_am is null
          and a.ersetzt_am + make_interval(days => v_frist_tage) <= now()
        for update;
      continue when not found;
      perform intern.ansprechperson_daten_entfernen(v_r.id);
      v_anzahl := v_anzahl + 1;
    end loop;

    -- c) Ältere Wappen, deren Nachfolger seit der Frist besteht (H6). Die jüngste bleibt.
    delete from public.vereinsbild b
      where exists (
        select 1 from public.vereinsbild n
        where n.verein_id = b.verein_id and n.nummer > b.nummer
          and n.hochgeladen_am + make_interval(days => v_wappen_tage) <= now()
      );
    get diagnostics v_geloescht = row_count;
    v_anzahl := v_anzahl + v_geloescht;
  end if;

  -- b) Abgelaufene Links und Sitzungen. Sie haben keinen Nachweiszweck.
  delete from public.verein_link l where l.gueltig_bis <= now();
  get diagnostics v_geloescht = row_count;
  v_anzahl := v_anzahl + v_geloescht;
  delete from public.verein_sitzung s where s.laeuft_ab <= now();
  get diagnostics v_geloescht = row_count;
  v_anzahl := v_anzahl + v_geloescht;

  -- d) Upload-Versuche erst nach Ende ihres Tages in Europe/Berlin (H7).
  delete from public.upload_versuch u where intern.berliner_tag(u.zeitpunkt) < intern.berliner_tag(now());
  get diagnostics v_geloescht = row_count;
  return v_anzahl + v_geloescht;
end
$$;

revoke all on function intern.berliner_tag(timestamptz) from public, anon, authenticated, service_role;
revoke all on function intern.sperre_vereinsbild() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_vereinsfarbe() from public, anon, authenticated, service_role;
revoke all on function intern.verein_sitzung_sperren(text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_upload_zaehlen(text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_wappen_speichern(text, bytea, integer, integer, boolean)
  from public, anon, authenticated, service_role;
revoke all on function intern.verein_farbe_setzen(text, text, text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_wappen_lesen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_bereich(text) from public, anon, authenticated, service_role;
revoke all on function intern.ansprechperson_auskunft(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.fristen(text) from public, anon, authenticated, service_role;

grant execute on function intern.verein_upload_zaehlen(text) to verein_zugang;
grant execute on function intern.verein_wappen_speichern(text, bytea, integer, integer, boolean) to verein_zugang;
grant execute on function intern.verein_farbe_setzen(text, text, text) to verein_zugang;
grant execute on function intern.verein_wappen_lesen(text, text) to verein_zugang;
grant execute on function intern.verein_bereich(text) to verein_zugang;
grant execute on function intern.fristen(text) to fan_vorgang;
