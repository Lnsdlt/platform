-- Bauschritt 3, Abschnitt B1: Zusage des Vereins (docs/plan-bauschritt-3.md, Abschnitte 2 und 3).
--
-- Sperrreihenfolge aller Wege (Plan, Abschnitt 3): sponsor, aktion_geld_je_teilnahme, aktion,
-- aktion_je_verein, zuletzt ansprechperson. Die Rücksetz-Trigger sperren von der geänderten
-- Zeile aus nur nach hinten. Davor nimmt intern.zusagen die Tabelle zusagetext im Modus SHARE:
-- Eine neue Version und eine Zusage laufen so nie gleichzeitig. Die Zusage sieht entweder die
-- neue Version, oder die neue Version wartet, bis die Zusage gespeichert ist, und setzt sie
-- dann zurück. Ohne diese Sperre könnte eine Aktion, die nach dem Start des Einfügens angelegt
-- wird, eine Zusage zur alten Version behalten.
-- Keine Bankverbindung (Regel 13): kein Feld, keine Tabelle, kein Formular.

-- Zusagetext: versioniert und unveränderlich wie einwilligungstext. Es gilt die höchste
-- Version je Kampagnentyp. Platzhalter füllt die Anwendung mit den Werten der Aktion.
create table public.zusagetext (
  id uuid primary key default gen_random_uuid(),
  kampagnentyp text not null check (kampagnentyp in ('geld_je_teilnahme')),
  version integer not null check (version > 0),
  text text not null check (length(text) > 0),
  pruefsumme text not null generated always as (encode(extensions.digest(text, 'sha256'), 'hex')) stored,
  erstellt_am timestamptz not null default now(),
  unique (kampagnentyp, version)
);

create or replace function intern.sperre_zusagetext() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Zusagetexte sind unveränderlich. Eine Änderung ist eine neue Version.'
    using errcode = 'restrict_violation';
end
$$;

create trigger zusagetext_unveraenderlich
  before update or delete on public.zusagetext
  for each row execute function intern.sperre_zusagetext();

create trigger zusagetext_nicht_leeren
  before truncate on public.zusagetext
  for each statement execute function intern.sperre_zusagetext();

-- Eine neue Version muss höher sein als jede bisherige dieses Kampagnentyps. Gleichzeitige
-- Versionen scheitern an der eindeutigen Version.
create or replace function intern.pruefe_zusagetext_version() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.version <= coalesce(
    (select max(t.version) from public.zusagetext t where t.kampagnentyp = new.kampagnentyp), 0) then
    raise exception 'Eine neue Version des Zusagetextes muss höher sein als die bisherigen.'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger zusagetext_version_pruefen
  before insert on public.zusagetext
  for each row execute function intern.pruefe_zusagetext_version();

-- Zusage je aktion_je_verein. Nur anfügen. Die Momentaufnahme stammt immer aus der Datenbank.
create table public.zusage (
  id uuid primary key default gen_random_uuid(),
  aktion_je_verein_id uuid not null,
  aktion_id uuid not null,
  verein_id uuid not null,
  zusagetext_id uuid not null references public.zusagetext (id),
  ansprechperson_id uuid not null,
  zeitpunkt timestamptz not null default now(),
  art text not null check (art in ('erteilt', 'uebernommen')),
  -- Bei Übernahme (Abschnitt B2) die Zusage, aus der sie stammt, im selben Verein.
  quelle_zusage_id uuid,
  -- Prüfwert über die kanonischen Rohwerte, die der Verein gesehen hat (Plan, Abschnitt 3).
  pruefwert text not null check (pruefwert ~ '^[0-9a-f]{64}$'),
  -- Momentaufnahme
  sponsor_name text not null check (length(sponsor_name) between 1 and 200),
  beginn timestamptz not null,
  ende timestamptz not null,
  nachfrist_stunden integer not null check (nachfrist_stunden >= 0),
  check (ende > beginn),
  check ((art = 'uebernommen') = (quelle_zusage_id is not null)),
  unique (id, verein_id),
  foreign key (aktion_je_verein_id, aktion_id, verein_id)
    references public.aktion_je_verein (id, aktion_id, verein_id),
  foreign key (ansprechperson_id, verein_id) references public.ansprechperson (id, verein_id),
  foreign key (quelle_zusage_id, verein_id) references public.zusage (id, verein_id)
);

create index zusage_aktion_je_verein on public.zusage (aktion_je_verein_id, zeitpunkt);
create index zusage_ansprechperson on public.zusage (ansprechperson_id);

-- Typeigene Momentaufnahme für "Geld je Teilnahme". Weitere Kampagnentypen bringen eigene
-- Tabellen mit. Nur anfügen.
create table public.zusage_geld_je_teilnahme (
  zusage_id uuid primary key references public.zusage (id),
  betrag_cent integer not null check (betrag_cent > 0),
  obergrenze_cent integer not null check (obergrenze_cent > 0),
  check (obergrenze_cent >= betrag_cent)
);

create or replace function intern.sperre_zusage() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Zusagen sind Nachweise. Sie werden nur angefügt, nie geändert oder gelöscht.'
    using errcode = 'restrict_violation';
end
$$;

create trigger zusage_nur_anfuegen
  before update or delete on public.zusage
  for each row execute function intern.sperre_zusage();
create trigger zusage_nicht_leeren
  before truncate on public.zusage
  for each statement execute function intern.sperre_zusage();
create trigger zusage_geld_nur_anfuegen
  before update or delete on public.zusage_geld_je_teilnahme
  for each row execute function intern.sperre_zusage();
create trigger zusage_geld_nicht_leeren
  before truncate on public.zusage_geld_je_teilnahme
  for each statement execute function intern.sperre_zusage();

do $$
declare
  tabelle text;
begin
  foreach tabelle in array array['zusagetext', 'zusage', 'zusage_geld_je_teilnahme'] loop
    execute format('alter table public.%I enable row level security', tabelle);
    execute format('alter table public.%I force row level security', tabelle);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', tabelle);
  end loop;
end
$$;

-- zugesagt_am nur zusammen mit einer passenden Zusage (Plan, Abschnitt 3), auch für die
-- Eigentümerin der Tabellen:
-- - Die Zusage muss in derselben Transaktion entstanden sein (ihr Zeitpunkt ist now(), der Beginn
--   dieser Transaktion). Eine ältere Zusage lässt sich so nie wieder gültig machen, auch wenn
--   die Werte inzwischen wieder gleich sind: Nach einem Rücksetzen sagt der Verein aktiv neu zu.
-- - Ihr Prüfwert muss zu den Werten passen, die jetzt gelten, mit der höchsten Version des
--   Zusagetextes.
-- Zurücksetzen auf leer ist immer erlaubt.
create or replace function intern.pruefe_zugesagt_am() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.zugesagt_am is null
     or (tg_op = 'UPDATE' and new.zugesagt_am is not distinct from old.zugesagt_am) then
    return new;
  end if;
  perform 1
  from public.zusage z
  join public.aktion a on a.id = z.aktion_id
  join public.sponsor s on s.id = a.sponsor_id
  join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  cross join lateral (
    select zt.version, zt.pruefsumme from public.zusagetext zt
    where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
  ) t
  where z.aktion_je_verein_id = new.id
    and z.zeitpunkt = new.zugesagt_am
    and z.zeitpunkt = now()
    and z.pruefwert = intern.zusage_pruefwert(
      t.version, t.pruefsumme, g.betrag_cent, g.obergrenze_cent,
      a.beginn, a.ende, a.nachfrist_stunden, s.name);
  if not found then
    raise exception 'zugesagt_am gibt es nur mit einer passenden Zusage.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

-- Zusagen aus Schritt 2 gab es nur als gesetztes zugesagt_am ohne Nachweis. Auf Supabase ist
-- noch nichts angewendet. Lokal und für jede ältere Datenbank gilt: Wer vorher zugesagt war,
-- sagt über den Bereich /verein neu zu.
update public.aktion_je_verein set zugesagt_am = null where zugesagt_am is not null;

create trigger aktion_je_verein_zugesagt_pruefen
  before insert or update on public.aktion_je_verein
  for each row execute function intern.pruefe_zugesagt_am();

-- Kanonischer Prüfwert über die Rohwerte einer Zusage (Plan, Abschnitt 3): Version und Prüfsumme
-- des Zusagetextes, Betrag und Obergrenze in Cent, Beginn und Ende in UTC, Nachfrist,
-- Sponsorname. Unabhängig von der Formatierung von Euro und Datum.
create or replace function intern.zusage_pruefwert(
  p_version integer, p_pruefsumme text, p_betrag_cent integer, p_obergrenze_cent integer,
  p_beginn timestamptz, p_ende timestamptz, p_nachfrist_stunden integer, p_sponsor_name text
)
returns text
language sql stable
set search_path = ''
as $$
  select encode(extensions.digest(jsonb_build_array(
    p_version, p_pruefsumme, p_betrag_cent, p_obergrenze_cent,
    to_char(p_beginn at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    to_char(p_ende at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    p_nachfrist_stunden, p_sponsor_name
  )::text, 'sha256'), 'hex')
$$;

-- Setzt die Zusagen aller Vereine einer Aktion zurück. Nur innerhalb der Rücksetz-Trigger.
create or replace function intern.zusagen_zuruecksetzen(p_aktion uuid)
returns void
language sql volatile
set search_path = ''
as $$
  update public.aktion_je_verein av set zugesagt_am = null
  where av.aktion_id = p_aktion and av.zugesagt_am is not null
$$;

-- Rücksetzen vor der Freischaltung, wenn sich etwas ändert, das in der Momentaufnahme steht.
-- Nach der Freischaltung sperren die Trigger aus Schritt 2 diese Werte ohnehin.
create or replace function intern.ruecksetzen_aktion() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'entwurf'
     and (new.beginn is distinct from old.beginn or new.ende is distinct from old.ende
          or new.nachfrist_stunden is distinct from old.nachfrist_stunden
          or new.sponsor_id is distinct from old.sponsor_id
          or new.kampagnentyp is distinct from old.kampagnentyp) then
    perform intern.zusagen_zuruecksetzen(new.id);
  end if;
  return null;
end
$$;

create trigger aktion_zusage_ruecksetzen
  after update on public.aktion
  for each row execute function intern.ruecksetzen_aktion();

create or replace function intern.ruecksetzen_geld_je_teilnahme() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.betrag_cent = old.betrag_cent and new.obergrenze_cent = old.obergrenze_cent then
    return null;
  end if;
  -- Die Aktion ist hier im Entwurf, sonst hätte der Sperr-Trigger aus Schritt 2 abgelehnt.
  perform intern.zusagen_zuruecksetzen(case when tg_op = 'DELETE' then old.aktion_id else new.aktion_id end);
  return null;
end
$$;

create trigger geld_je_teilnahme_zusage_ruecksetzen
  after insert or update or delete on public.aktion_geld_je_teilnahme
  for each row execute function intern.ruecksetzen_geld_je_teilnahme();

-- Sponsorname: Solange eine freigeschaltete Aktion an ihm hängt, ist er gesperrt. Sonst setzt
-- eine Änderung die Zusagen aller Entwurfs-Aktionen des Sponsors zurück. Die Aktionen des
-- Sponsors werden zuerst nach id geordnet gesperrt. Das hält gleichzeitige Freischaltungen an.
create or replace function intern.sponsorname_pruefen() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_aktion record;
begin
  if new.name = old.name then
    return new;
  end if;
  for v_aktion in
    select a.id, a.status from public.aktion a where a.sponsor_id = new.id order by a.id for no key update
  loop
    if v_aktion.status = 'freigeschaltet' then
      raise exception 'Der Name des Sponsors ist gesperrt, solange eine freigeschaltete Aktion an ihm hängt.'
        using errcode = 'restrict_violation';
    end if;
  end loop;
  for v_aktion in select a.id from public.aktion a where a.sponsor_id = new.id order by a.id loop
    perform intern.zusagen_zuruecksetzen(v_aktion.id);
  end loop;
  return new;
end
$$;

create trigger sponsor_name_pruefen
  before update on public.sponsor
  for each row execute function intern.sponsorname_pruefen();

-- Neue Version des Zusagetextes: setzt sofort die Zusagen aller noch nicht freigeschalteten
-- Aktionen dieses Kampagnentyps zurück. Sperrt deren Aktionen zuerst, nach id geordnet.
create or replace function intern.ruecksetzen_zusagetext() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_aktion record;
begin
  for v_aktion in
    select a.id from public.aktion a
    where a.kampagnentyp = new.kampagnentyp and a.status = 'entwurf'
    order by a.id for no key update
  loop
    perform intern.zusagen_zuruecksetzen(v_aktion.id);
  end loop;
  return null;
end
$$;

create trigger zusagetext_zusage_ruecksetzen
  after insert on public.zusagetext
  for each row execute function intern.ruecksetzen_zusagetext();

-- Erste Version. Entwurf, bis der Anwalt ihn in Schritt 5 freigibt (V10). Platzhalter:
-- {sponsor}, {betrag}, {obergrenze}, {beginn}, {ende}, {nachfrist}.
insert into public.zusagetext (kampagnentyp, version, text) values ('geld_je_teilnahme', 1,
'ENTWURF, nicht rechtsgeprüft.

Zusage zur Aktion von {sponsor}

Unser Verein macht bei der Aktion mit. Für jede bestätigte Teilnahme erhält der Verein {betrag}, insgesamt höchstens {obergrenze}. Es zählen Anmeldungen vom {beginn} bis zum {ende}, die spätestens {nachfrist} Stunden nach dem Ende bestätigt sind.

Hometurf zahlt den Betrag nach dem Ende der Aktion an den Verein aus.

Der Verein sieht nur Zahlen, keine Namen und keine Adressen der Teilnehmenden.

Der Verein verteilt das Material der Aktion und meldet keine erfundenen Teilnahmen an.

Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.');

-- Aktionen des eigenen Vereins für den Bereich /verein: Zustand, Werte und, solange keine
-- gültige Zusage besteht, der geltende Zusagetext mit Rohwerten und Prüfwert aus derselben
-- Abfrage (Plan, Abschnitt 3). Den Verein bestimmt nur die Sitzung.
create or replace function intern.verein_aktionen(p_sitzung_pruefwert text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'aktion_je_verein_id', av.id,
    'kennung', av.kennung,
    'titel', a.titel,
    'sponsor', s.name,
    'status', a.status,
    'beginn', a.beginn,
    'ende', a.ende,
    'nachfrist_stunden', a.nachfrist_stunden,
    'betrag_cent', g.betrag_cent,
    'obergrenze_cent', g.obergrenze_cent,
    'jetzt', now(),
    'zugesagt_am', av.zugesagt_am,
    'fruehere_zusage', exists (select 1 from public.zusage z where z.aktion_je_verein_id = av.id),
    'zusagetext', case when av.zugesagt_am is null and g.aktion_id is not null and t.id is not null then
      jsonb_build_object('version', t.version, 'text', t.text, 'pruefsumme', t.pruefsumme)
    end,
    'pruefwert', case when av.zugesagt_am is null and g.aktion_id is not null and t.id is not null then
      intern.zusage_pruefwert(t.version, t.pruefsumme, g.betrag_cent, g.obergrenze_cent,
                              a.beginn, a.ende, a.nachfrist_stunden, s.name)
    end
  ) order by a.beginn, av.id), '[]'::jsonb)
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) sg
  join public.aktion_je_verein av on av.verein_id = sg.verein_id
  join public.aktion a on a.id = av.aktion_id
  join public.sponsor s on s.id = a.sponsor_id
  left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  left join lateral (
    select zt.id, zt.version, zt.text, zt.pruefsumme from public.zusagetext zt
    where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
  ) t on true
$$;

-- Zusagen (Plan, Abschnitt 3). Ergebnis: zugesagt, schon_zugesagt, geaendert, beendet,
-- keine_einstellungen oder ungueltig (keine gültige Sitzung, fremde oder unbekannte Aktion).
create or replace function intern.zusagen(
  p_sitzung_pruefwert text, p_aktion_je_verein_id uuid, p_pruefwert text
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_sitzung record;
  v_av record;
  v_aktion public.aktion%rowtype;
  v_sponsor_id uuid;
  v_sponsor_name text;
  v_geld public.aktion_geld_je_teilnahme%rowtype;
  v_text public.zusagetext%rowtype;
  v_zusage uuid;
  v_zeitpunkt timestamptz;
begin
  select * into v_sitzung from intern.verein_sitzung_gueltig(p_sitzung_pruefwert);
  if not found then
    return 'ungueltig';
  end if;
  -- Ausdrücklicher Filter nach dem Verein der Sitzung. Die Eingabe bestimmt nie den Verein.
  select av.id, av.aktion_id into v_av from public.aktion_je_verein av
    where av.id = p_aktion_je_verein_id and av.verein_id = v_sitzung.verein_id;
  if not found then
    return 'ungueltig';
  end if;
  select a.sponsor_id into v_sponsor_id from public.aktion a where a.id = v_av.aktion_id;

  -- Sperren in der festen Reihenfolge, danach alles unter den Sperren neu lesen. Zuerst die
  -- Tabelle zusagetext gegen neue Versionen (siehe Kopf dieser Migration). Bis hierhin hält
  -- die Funktion keine Zeilensperre.
  lock table public.zusagetext in share mode;
  select s.name into v_sponsor_name from public.sponsor s where s.id = v_sponsor_id for share;
  select g.* into v_geld from public.aktion_geld_je_teilnahme g where g.aktion_id = v_av.aktion_id for share;
  select a.* into v_aktion from public.aktion a where a.id = v_av.aktion_id for share;
  if v_aktion.sponsor_id is distinct from v_sponsor_id then
    -- Der Sponsor der Aktion hat gewechselt, bevor die Sperren standen.
    return 'geaendert';
  end if;
  perform 1 from public.aktion_je_verein av where av.id = v_av.id for no key update;
  perform 1 from public.ansprechperson p
    where p.id = v_sitzung.ansprechperson_id and p.verein_id = v_sitzung.verein_id and p.ersetzt_am is null
    for share;
  if not found then
    return 'ungueltig';
  end if;

  if v_geld.aktion_id is null then
    return 'keine_einstellungen';
  end if;
  if now() >= v_aktion.ende then
    return 'beendet';
  end if;
  if (select av.zugesagt_am from public.aktion_je_verein av where av.id = v_av.id) is not null then
    return 'schon_zugesagt';
  end if;
  -- Die geltende Version erst nach dem Sperren der Aktion lesen (Plan, Abschnitt 3).
  select zt.* into v_text from public.zusagetext zt
    where zt.kampagnentyp = v_aktion.kampagnentyp order by zt.version desc limit 1;
  if not found then
    return 'keine_einstellungen';
  end if;
  if p_pruefwert is distinct from intern.zusage_pruefwert(
       v_text.version, v_text.pruefsumme, v_geld.betrag_cent, v_geld.obergrenze_cent,
       v_aktion.beginn, v_aktion.ende, v_aktion.nachfrist_stunden, v_sponsor_name) then
    return 'geaendert';
  end if;

  insert into public.zusage (
    aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art, pruefwert,
    sponsor_name, beginn, ende, nachfrist_stunden
  ) values (
    v_av.id, v_av.aktion_id, v_sitzung.verein_id, v_text.id, v_sitzung.ansprechperson_id, 'erteilt', p_pruefwert,
    v_sponsor_name, v_aktion.beginn, v_aktion.ende, v_aktion.nachfrist_stunden
  ) returning id, zeitpunkt into v_zusage, v_zeitpunkt;
  insert into public.zusage_geld_je_teilnahme (zusage_id, betrag_cent, obergrenze_cent)
    values (v_zusage, v_geld.betrag_cent, v_geld.obergrenze_cent);
  update public.aktion_je_verein av set zugesagt_am = v_zeitpunkt where av.id = v_av.id;
  return 'zugesagt';
end
$$;

-- Auskunft der Ansprechperson (Plan, Abschnitt 8): ergänzt um ihre Zusagen.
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
    ), '[]'::jsonb)
  )
  from public.ansprechperson a
  join public.verein v on v.id = a.verein_id
  where a.id = p_id
$$;

revoke all on function intern.sperre_zusagetext() from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_zusagetext_version() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_zusage() from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_zugesagt_am() from public, anon, authenticated, service_role;
revoke all on function intern.zusage_pruefwert(integer, text, integer, integer, timestamptz, timestamptz, integer, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.zusagen_zuruecksetzen(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.ruecksetzen_aktion() from public, anon, authenticated, service_role;
revoke all on function intern.ruecksetzen_geld_je_teilnahme() from public, anon, authenticated, service_role;
revoke all on function intern.sponsorname_pruefen() from public, anon, authenticated, service_role;
revoke all on function intern.ruecksetzen_zusagetext() from public, anon, authenticated, service_role;
revoke all on function intern.verein_aktionen(text) from public, anon, authenticated, service_role;
revoke all on function intern.zusagen(text, uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.ansprechperson_auskunft(uuid) from public, anon, authenticated, service_role;

grant execute on function intern.verein_aktionen(text) to verein_zugang;
grant execute on function intern.zusagen(text, uuid, text) to verein_zugang;
