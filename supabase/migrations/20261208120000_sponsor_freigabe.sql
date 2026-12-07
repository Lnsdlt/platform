-- Bauschritt 4a, Pull Request D1a: Freigabe durch den Sponsor, Grundlage (docs/plan-bauschritt-4a.md,
-- Abschnitte 2, 5 und 9; E5, S7, H3, H4).
--
-- Der Betreiber fragt im Entwurf eine Person beim Sponsor per Link an. Sie gibt den gezeigten Stand
-- frei, indem sie ihren Namen eintippt. Gespeichert werden der Prüfwert des Stands, die Fassungen
-- von Aktionsseite und Material, die Version des Datenschutzhinweises und die genauen Vorlagen.
-- Die Seite für den Sponsor folgt in D1b, das Freischalten mit Freigabe in D2.
--
-- Sperren: Anfragen und Freigeben sperren sponsor (FOR SHARE), Geld-Zeile (FOR SHARE), aktion
-- (Anfragen FOR NO KEY UPDATE, Freigeben FOR SHARE), dann die Anfrage (FOR UPDATE), wie Zusage
-- und Freischalten. Widerrufen sperrt nur die Anfrage.
--
-- Namen: ohne Steuerzeichen und ohne die üblichen Formatzeichen (weiche Trennung, Breiten- und
-- Richtungszeichen). Die Anwendung prüft zusätzlich alle Formatzeichen.
--
-- Eigene Fehlercodes: HTF21 Freigabe-Link gilt nicht (unbekannt, verbraucht, widerrufen oder
-- abgelaufen), HTF22 Stand hat sich geändert, HTF23 unbekannte Anfrage oder Freigabe.

-- ---- Datenschutzhinweis für die Person beim Sponsor ----

create table public.datenschutzhinweis_sponsor (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique check (version > 0),
  text text not null check (length(text) > 0),
  pruefsumme text not null generated always as (encode(extensions.digest(text, 'sha256'), 'hex')) stored,
  erstellt_am timestamptz not null default now()
);

create or replace function intern.sperre_datenschutzhinweis_sponsor() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Datenschutzhinweise sind unveränderlich. Eine Änderung ist eine neue Version.'
    using errcode = 'restrict_violation';
end
$$;

create trigger datenschutzhinweis_sponsor_unveraenderlich
  before update or delete on public.datenschutzhinweis_sponsor
  for each row execute function intern.sperre_datenschutzhinweis_sponsor();
create trigger datenschutzhinweis_sponsor_nicht_leeren
  before truncate on public.datenschutzhinweis_sponsor
  for each statement execute function intern.sperre_datenschutzhinweis_sponsor();

alter table public.datenschutzhinweis_sponsor enable row level security;
alter table public.datenschutzhinweis_sponsor force row level security;
revoke all on table public.datenschutzhinweis_sponsor from public, anon, authenticated, service_role;

insert into public.datenschutzhinweis_sponsor (version, text) values (1,
'ENTWURF, nicht rechtsgeprüft.

Datenschutzhinweis für die Person, die eine Aktion für den Sponsor freigibt

Hometurf speichert zu dir: Name und E-Mail-Adresse, unter denen Hometurf dich um die Freigabe bittet, und den Namen, den du beim Freigeben eintippst, mit Zeitpunkt und dem freigegebenen Stand der Aktion.

Zweck: Nachweis, dass der Sponsor Seite und Texte der Aktion freigegeben hat.

Name und E-Mail-Adresse der Anfrage werden entfernt, sobald der Link verbraucht, widerrufen oder abgelaufen ist. Der eingetippte Name bleibt als Nachweis bis zu einer Frist nach dem Ende der Aktion und wird dann entfernt. Die Freigabe bleibt ohne Namen erhalten.

Vereine und Fans sehen deine Daten nicht. Für Auskunft oder Löschung schreibst du an Hometurf.');

-- ---- Anfrage ----

create table public.sponsor_freigabe_anfrage (
  id uuid primary key default gen_random_uuid(),
  aktion_id uuid not null references public.aktion (id),
  name text check (length(name) between 1 and 200 and name = btrim(name) and name !~ U&'[[:cntrl:]\00AD\200B-\200F\202A-\202E\2060-\2064\FEFF]'),
  mail text check (length(mail) between 3 and 254 and mail = btrim(mail) and position('@' in mail) > 1
                   and mail !~ '[[:space:][:cntrl:]]'),
  pruefwert text not null unique,
  erstellt_am timestamptz not null default clock_timestamp(),
  gueltig_bis timestamptz not null,
  verbraucht_am timestamptz,
  widerrufen_am timestamptz,
  -- Version des Datenschutzhinweises in der Mail. Sie gilt auch für die Freigabe.
  hinweis_version integer not null references public.datenschutzhinweis_sponsor (version),
  unique (id, aktion_id),
  -- Name und Mail sind entweder beide da oder beide entfernt.
  constraint sponsor_freigabe_anfrage_daten check ((name is null) = (mail is null)),
  constraint sponsor_freigabe_anfrage_einmal check (verbraucht_am is null or widerrufen_am is null),
  constraint sponsor_freigabe_anfrage_zeit check (gueltig_bis > erstellt_am)
);

-- Höchstens eine offene Anfrage je Aktion. Eine neue widerruft die alte.
create unique index sponsor_freigabe_anfrage_offen on public.sponsor_freigabe_anfrage (aktion_id)
  where verbraucht_am is null and widerrufen_am is null;

-- Außer Verbrauchen und Widerrufen (je einmal) ist nur das Entfernen von Name und Mail erlaubt.
create or replace function intern.sperre_sponsor_freigabe_anfrage() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.id = old.id and new.aktion_id = old.aktion_id and new.pruefwert = old.pruefwert
     and new.erstellt_am = old.erstellt_am and new.gueltig_bis = old.gueltig_bis
     and (old.verbraucht_am is null or new.verbraucht_am = old.verbraucht_am)
     and (old.widerrufen_am is null or new.widerrufen_am = old.widerrufen_am)
     and new.hinweis_version = old.hinweis_version
     and (new.name is null or new.name = old.name)
     and (new.mail is null or new.mail = old.mail) then
    return new;
  end if;
  raise exception 'Eine Anfrage wird nur verbraucht oder widerrufen, und Name und Mail nur entfernt.'
    using errcode = 'restrict_violation';
end
$$;

create trigger sponsor_freigabe_anfrage_schutz
  before update or delete on public.sponsor_freigabe_anfrage
  for each row execute function intern.sperre_sponsor_freigabe_anfrage();
create trigger sponsor_freigabe_anfrage_nicht_leeren
  before truncate on public.sponsor_freigabe_anfrage
  for each statement execute function intern.sperre_sponsor_freigabe_anfrage();

alter table public.sponsor_freigabe_anfrage enable row level security;
alter table public.sponsor_freigabe_anfrage force row level security;
revoke all on table public.sponsor_freigabe_anfrage from public, anon, authenticated, service_role;

-- ---- Freigabe ----

create table public.sponsor_freigabe (
  id uuid primary key default gen_random_uuid(),
  aktion_id uuid not null,
  -- Ein Link ergibt höchstens eine Freigabe.
  anfrage_id uuid not null unique,
  name text check (length(name) between 1 and 200 and name = btrim(name) and name !~ U&'[[:cntrl:]\00AD\200B-\200F\202A-\202E\2060-\2064\FEFF]'),
  name_entfernt_am timestamptz,
  zeitpunkt timestamptz not null default clock_timestamp(),
  stand_pruefwert text not null check (stand_pruefwert ~ '^[0-9a-f]{64}$'),
  fassung_seite integer not null check (fassung_seite > 0),
  fassung_material integer not null check (fassung_material > 0),
  datenschutzhinweis_version integer not null references public.datenschutzhinweis_sponsor (version),
  unique (id, aktion_id),
  foreign key (anfrage_id, aktion_id) references public.sponsor_freigabe_anfrage (id, aktion_id),
  constraint sponsor_freigabe_name check ((name is null) = (name_entfernt_am is not null))
);

-- Nur anfügen. Ausnahme: den Namen entfernen, zur Frist oder sofort auf Wunsch.
create or replace function intern.sperre_sponsor_freigabe() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.name is not null and new.name is null and new.name_entfernt_am is not null
     and new.id = old.id and new.aktion_id = old.aktion_id and new.anfrage_id = old.anfrage_id
     and new.zeitpunkt = old.zeitpunkt and new.stand_pruefwert = old.stand_pruefwert
     and new.fassung_seite = old.fassung_seite and new.fassung_material = old.fassung_material
     and new.datenschutzhinweis_version = old.datenschutzhinweis_version then
    return new;
  end if;
  raise exception 'Eine Freigabe ist ein Nachweis. Nur ihr Name wird entfernt.' using errcode = 'restrict_violation';
end
$$;

create trigger sponsor_freigabe_nur_anfuegen
  before update or delete on public.sponsor_freigabe
  for each row execute function intern.sperre_sponsor_freigabe();
create trigger sponsor_freigabe_nicht_leeren
  before truncate on public.sponsor_freigabe
  for each statement execute function intern.sperre_sponsor_freigabe();

alter table public.sponsor_freigabe enable row level security;
alter table public.sponsor_freigabe force row level security;
revoke all on table public.sponsor_freigabe from public, anon, authenticated, service_role;

-- Die genauen Vorlagen je Kanal und Tonlage, aus demselben Aufruf wie der Stand.
create table public.freigabe_vorlage (
  freigabe_id uuid not null references public.sponsor_freigabe (id),
  kanal text not null,
  tonlage text not null,
  vorlage_id uuid not null,
  primary key (freigabe_id, kanal, tonlage),
  foreign key (vorlage_id, kanal, tonlage) references public.vorlage (id, kanal, tonlage)
);

create or replace function intern.sperre_freigabe_vorlage() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Die Vorlagen einer Freigabe werden nur angefügt.' using errcode = 'restrict_violation';
end
$$;

create trigger freigabe_vorlage_nur_anfuegen
  before update or delete on public.freigabe_vorlage
  for each row execute function intern.sperre_freigabe_vorlage();
create trigger freigabe_vorlage_nicht_leeren
  before truncate on public.freigabe_vorlage
  for each statement execute function intern.sperre_freigabe_vorlage();

alter table public.freigabe_vorlage enable row level security;
alter table public.freigabe_vorlage force row level security;
revoke all on table public.freigabe_vorlage from public, anon, authenticated, service_role;

-- ---- Verweis der Aktion auf ihre Freigabe ----

-- Gesetzt erst in D2, von intern.aktion_freischalten im selben UPDATE wie der Status. Der
-- zusammengesetzte Fremdschlüssel sorgt dafür, dass die Freigabe zur selben Aktion gehört.
alter table public.aktion add column sponsor_freigabe_id uuid;
alter table public.aktion add constraint aktion_sponsor_freigabe_fk
  foreign key (sponsor_freigabe_id, id) references public.sponsor_freigabe (id, aktion_id);

-- Wie der Status: sponsor_freigabe_id ändert sich nur über intern.aktion_freischalten.
create or replace function intern.pruefe_freischaltweg() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('hometurf.freischaltung', true) is distinct from 'an' then
    if new.status = 'freigeschaltet' and (tg_op = 'INSERT' or old.status is distinct from 'freigeschaltet') then
      raise exception 'Eine Aktion wird nur über intern.aktion_freischalten freigeschaltet.'
        using errcode = 'restrict_violation';
    end if;
    if (tg_op = 'INSERT' and new.sponsor_freigabe_id is not null)
       or (tg_op = 'UPDATE' and new.sponsor_freigabe_id is distinct from old.sponsor_freigabe_id) then
      raise exception 'Die Freigabe einer Aktion setzt nur intern.aktion_freischalten.'
        using errcode = 'restrict_violation';
    end if;
  end if;
  return new;
end
$$;

-- ---- Protokoll ----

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
  'freigabe_name_entfernt'
));

-- ---- Stand ----

-- Teil des Kampagnentyps "Geld je Teilnahme" am Stand: Betrag, Obergrenze und die Höchstsumme
-- (Höchstzahl der Vereine mal Obergrenze, als bigint). Null ohne Geld-Zeile.
create or replace function intern.stand_geld_je_teilnahme(p_aktion public.aktion)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'betrag_cent', g.betrag_cent,
    'obergrenze_cent', g.obergrenze_cent,
    'hoechstsumme_cent', g.obergrenze_cent::bigint * p_aktion.hoechstzahl_vereine)
  from public.aktion_geld_je_teilnahme g where g.aktion_id = p_aktion.id
$$;

-- Prüfwert des Stands (Abschnitt 5) und die Vorlagen, die dazu gehören, aus einer Abfrage.
-- Umfasst alle Spalten von aktion außer den Ausnahmen, den Namen des Sponsors, den Teil des
-- Kampagnentyps, Kennung, Version und Prüfsumme der höchsten Vorlage je Kanal und Tonlage und die
-- Fassungen. Nicht dazu gehört die Werbekennzeichnung. Sperrt nichts: Die Aufrufer halten die
-- Sperren. Zeitpunkte stehen fest in UTC, damit der Prüfwert nicht von der Zeitzone der Sitzung
-- abhängt (Test).
create or replace function intern.aktion_stand(p_aktion uuid, p_fassung_seite integer, p_fassung_material integer)
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_aktion public.aktion%rowtype;
  v_sponsor text;
  v_typ jsonb;
  v_vorlagen jsonb;
  v_inhalt jsonb;
begin
  select a.* into v_aktion from public.aktion a where a.id = p_aktion;
  if not found then
    raise exception 'Eine Aktion mit dieser Kennung gibt es nicht.' using errcode = 'HTF01';
  end if;
  if p_fassung_seite is null or p_fassung_material is null then
    raise exception 'Ohne Fassungen gibt es keinen Stand.' using errcode = '22004';
  end if;
  select s.name into v_sponsor from public.sponsor s where s.id = v_aktion.sponsor_id;
  v_typ := case v_aktion.kampagnentyp
    when 'geld_je_teilnahme' then intern.stand_geld_je_teilnahme(v_aktion)
  end;
  if v_typ is null then
    raise exception 'Ohne die Werte des Kampagnentyps gibt es keinen Stand.' using errcode = 'HTF03';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'vorlage_id', v.id, 'kanal', v.kanal, 'tonlage', v.tonlage, 'version', v.version, 'pruefsumme', v.pruefsumme)
      order by v.kanal, v.tonlage), '[]'::jsonb)
    into v_vorlagen
    from (
      select distinct on (vo.kanal, vo.tonlage) vo.* from public.vorlage vo
      where vo.kampagnentyp = v_aktion.kampagnentyp
      order by vo.kanal, vo.tonlage, vo.version desc
    ) v;
  v_inhalt := jsonb_build_object(
    'aktion', to_jsonb(v_aktion) - array[
      'id', 'erstellt_am', 'status', 'region', 'sponsor_freigabe_id',
      'pruef_frist_tage', 'loeschfrist_ohne_werbung_tage', 'frist_freigabe_name_tage']
      || jsonb_build_object(
        'beginn', to_char(v_aktion.beginn at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'ende', to_char(v_aktion.ende at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')),
    'sponsor', v_sponsor,
    'typ', v_typ,
    'vorlagen', v_vorlagen,
    'fassung_seite', p_fassung_seite,
    'fassung_material', p_fassung_material);
  return jsonb_build_object(
    'pruefwert', encode(extensions.digest(v_inhalt::text, 'sha256'), 'hex'),
    'vorlagen', v_vorlagen);
end
$$;

-- ---- Freigeben (für sponsor_zugang) ----

-- Der Sponsor gibt den gezeigten Stand frei. Die Anfrage ermittelt die Funktion selbst aus dem
-- Prüfwert des Links. Stand und Vorlagen kommen aus einem Aufruf von intern.aktion_stand.
-- Ergebnis: Kennung der Freigabe.
create or replace function intern.sponsor_freigeben(
  p_link_pruefwert text, p_name text, p_stand text, p_fassung_seite integer, p_fassung_material integer
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_aktion_id uuid;
  v_sponsor uuid;
  v_aktion public.aktion%rowtype;
  v_anfrage public.sponsor_freigabe_anfrage%rowtype;
  v_stand jsonb;
  v_freigabe uuid;
begin
  select r.aktion_id into v_aktion_id from public.sponsor_freigabe_anfrage r where r.pruefwert = p_link_pruefwert;
  if not found then
    raise exception 'Dieser Link gilt nicht.' using errcode = 'HTF21';
  end if;
  select a.sponsor_id into v_sponsor from public.aktion a where a.id = v_aktion_id;
  perform 1 from public.sponsor s where s.id = v_sponsor for share;
  perform 1 from public.aktion_geld_je_teilnahme g where g.aktion_id = v_aktion_id for share;
  select a.* into v_aktion from public.aktion a where a.id = v_aktion_id for share;
  if v_aktion.sponsor_id is distinct from v_sponsor then
    raise exception 'Der Stand hat sich geändert.' using errcode = 'HTF22';
  end if;
  select r.* into v_anfrage from public.sponsor_freigabe_anfrage r where r.pruefwert = p_link_pruefwert for update;
  if v_anfrage.verbraucht_am is not null or v_anfrage.widerrufen_am is not null or v_anfrage.gueltig_bis <= now() then
    raise exception 'Dieser Link gilt nicht.' using errcode = 'HTF21';
  end if;
  if v_aktion.status <> 'entwurf' then
    raise exception 'Die Aktion ist nicht mehr im Entwurf.' using errcode = 'HTF15';
  end if;
  v_stand := intern.aktion_stand(v_aktion_id, p_fassung_seite, p_fassung_material);
  if p_stand is distinct from v_stand ->> 'pruefwert' then
    raise exception 'Der Stand hat sich geändert.' using errcode = 'HTF22';
  end if;
  insert into public.sponsor_freigabe (
    aktion_id, anfrage_id, name, stand_pruefwert, fassung_seite, fassung_material, datenschutzhinweis_version
  ) values (
    v_aktion_id, v_anfrage.id, p_name, p_stand, p_fassung_seite, p_fassung_material, v_anfrage.hinweis_version
  ) returning id into v_freigabe;
  insert into public.freigabe_vorlage (freigabe_id, kanal, tonlage, vorlage_id)
    select v_freigabe, v.kanal, v.tonlage, v.vorlage_id
    from jsonb_to_recordset(v_stand -> 'vorlagen') as v(vorlage_id uuid, kanal text, tonlage text);
  -- Verbraucht. Name und Mail der Anfrage werden nicht mehr gebraucht.
  update public.sponsor_freigabe_anfrage r
    set verbraucht_am = clock_timestamp(), name = null, mail = null
    where r.id = v_anfrage.id;
  return jsonb_build_object('freigabe_id', v_freigabe);
end
$$;

-- ---- Hüllen für betreiber_zugang ----

-- Freigabe anfragen (Abschnitt 5): nur im Entwurf, vor dem Ende und mit allen Werten. Widerruft
-- offene Anfragen derselben Aktion und entfernt dort Name und Mail. Ergebnis: die Mail-Daten,
-- oder null ohne gültige Sitzung. Den Link bildet die Anwendung, gespeichert wird sein Prüfwert.
create or replace function intern.betreiber_freigabe_anfragen(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_name text, p_mail text, p_link_pruefwert text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_sponsor uuid;
  v_sponsor_name text;
  v_geld public.aktion_geld_je_teilnahme%rowtype;
  v_aktion public.aktion%rowtype;
  v_tage integer;
  v_anfrage public.sponsor_freigabe_anfrage%rowtype;
  v_hinweis public.datenschutzhinweis_sponsor%rowtype;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.sponsor_id into v_sponsor from public.aktion a where a.id = p_aktion;
  if not found then
    raise exception 'Eine Aktion mit dieser Kennung gibt es nicht.' using errcode = 'HTF01';
  end if;
  select s.name into v_sponsor_name from public.sponsor s where s.id = v_sponsor for share;
  select g.* into v_geld from public.aktion_geld_je_teilnahme g where g.aktion_id = p_aktion for share;
  select a.* into v_aktion from public.aktion a where a.id = p_aktion for no key update;
  if v_aktion.sponsor_id is distinct from v_sponsor then
    raise exception 'Der Sponsor der Aktion hat sich gerade geändert. Bitte neu laden.' using errcode = 'HTF14';
  end if;
  if v_aktion.status <> 'entwurf' then
    raise exception 'Die Aktion ist nicht mehr im Entwurf.' using errcode = 'HTF15';
  end if;
  if now() >= v_aktion.ende then
    raise exception 'Die Aktion ist beendet.' using errcode = 'HTF16';
  end if;
  -- Absicherung für alte Daten: Ohne alle Werte des Kampagnentyps gibt es keinen Stand.
  if v_geld.aktion_id is null then
    raise exception 'Ohne Betrag und Obergrenze gibt es keine Freigabe.' using errcode = 'HTF03';
  end if;
  update public.sponsor_freigabe_anfrage r
    set widerrufen_am = clock_timestamp(), name = null, mail = null
    where r.aktion_id = p_aktion and r.verbraucht_am is null and r.widerrufen_am is null;
  select b.sponsor_freigabe_gueltig_tage into strict v_tage from public.betrieb_einstellung b;
  select h.* into strict v_hinweis from public.datenschutzhinweis_sponsor h order by h.version desc limit 1;
  insert into public.sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, gueltig_bis, hinweis_version)
    values (p_aktion, p_name, p_mail, p_link_pruefwert, now() + make_interval(days => v_tage), v_hinweis.version)
    returning * into v_anfrage;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'freigabe_angefragt', array[p_aktion, v_anfrage.id]);
  return jsonb_build_object(
    'anfrage_id', v_anfrage.id,
    'email', v_anfrage.mail,
    'name', v_anfrage.name,
    'aktion', v_aktion.titel,
    'sponsor', v_sponsor_name,
    'gueltig_bis', v_anfrage.gueltig_bis,
    'hinweis_version', v_hinweis.version,
    'hinweis_text', v_hinweis.text);
end
$$;

-- Offene Anfrage widerrufen. Entfernt Name und Mail sofort. Ergebnis: ob sie widerrufen wurde
-- (false, wenn sie schon verbraucht oder widerrufen war), oder null ohne gültige Sitzung.
create or replace function intern.betreiber_freigabe_widerrufen(
  p_sitzung_pruefwert text, p_adressen text[], p_anfrage uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select r.aktion_id into v_aktion from public.sponsor_freigabe_anfrage r where r.id = p_anfrage for update;
  if not found then
    raise exception 'Diese Anfrage gibt es nicht.' using errcode = 'HTF23';
  end if;
  update public.sponsor_freigabe_anfrage r
    set widerrufen_am = clock_timestamp(), name = null, mail = null
    where r.id = p_anfrage and r.verbraucht_am is null and r.widerrufen_am is null;
  if not found then
    return jsonb_build_object('widerrufen', false);
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'freigabe_widerrufen', array[v_aktion, p_anfrage]);
  return jsonb_build_object('widerrufen', true);
end
$$;

-- Eingetippten Namen einer Freigabe sofort entfernen (Löschen auf Wunsch). Die Freigabe bleibt.
create or replace function intern.betreiber_freigabe_name_entfernen(
  p_sitzung_pruefwert text, p_adressen text[], p_freigabe uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select f.aktion_id into v_aktion from public.sponsor_freigabe f where f.id = p_freigabe for update;
  if not found then
    raise exception 'Diese Freigabe gibt es nicht.' using errcode = 'HTF23';
  end if;
  update public.sponsor_freigabe f set name = null, name_entfernt_am = clock_timestamp()
    where f.id = p_freigabe and f.name is not null;
  if not found then
    return jsonb_build_object('entfernt', false);
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'freigabe_name_entfernt', array[v_aktion, p_freigabe]);
  return jsonb_build_object('entfernt', true);
end
$$;

-- Auskunft an die Person beim Sponsor: genau diese Anfrage und ihre Freigabe, mit Name und Mail,
-- soweit noch vorhanden. Schreibt den Eintrag "auskunft".
create or replace function intern.betreiber_freigabe_auskunft(
  p_sitzung_pruefwert text, p_adressen text[], p_anfrage uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_anfrage public.sponsor_freigabe_anfrage%rowtype;
  v_ergebnis jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  select r.* into v_anfrage from public.sponsor_freigabe_anfrage r where r.id = p_anfrage;
  if not found then
    raise exception 'Diese Anfrage gibt es nicht.' using errcode = 'HTF23';
  end if;
  select jsonb_build_object(
    'aktion', a.titel,
    'sponsor', s.name,
    'anfrage', jsonb_build_object(
      'name', v_anfrage.name, 'mail', v_anfrage.mail, 'erstellt_am', v_anfrage.erstellt_am,
      'gueltig_bis', v_anfrage.gueltig_bis, 'verbraucht_am', v_anfrage.verbraucht_am,
      'widerrufen_am', v_anfrage.widerrufen_am, 'hinweis_version', v_anfrage.hinweis_version),
    'freigabe', (
      select jsonb_build_object(
        'name', f.name, 'name_entfernt_am', f.name_entfernt_am, 'zeitpunkt', f.zeitpunkt,
        'stand_pruefwert', f.stand_pruefwert, 'fassung_seite', f.fassung_seite,
        'fassung_material', f.fassung_material, 'datenschutzhinweis_version', f.datenschutzhinweis_version)
      from public.sponsor_freigabe f where f.anfrage_id = v_anfrage.id))
    into v_ergebnis
    from public.aktion a join public.sponsor s on s.id = a.sponsor_id
    where a.id = v_anfrage.aktion_id;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'auskunft', array[v_anfrage.aktion_id, v_anfrage.id]);
  return v_ergebnis;
end
$$;

-- Anfragen und Freigaben einer Aktion für ihre Seite, ohne Personendaten und ohne Protokoll.
-- "passt": Die Freigabe gehört zum aktuellen Stand mit den Fassungen der Anwendung.
create or replace function intern.betreiber_freigaben(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_fassung_seite integer, p_fassung_material integer
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_stand text;
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  begin
    v_stand := intern.aktion_stand(p_aktion, p_fassung_seite, p_fassung_material) ->> 'pruefwert';
  exception when sqlstate 'HTF03' then
    v_stand := null;
  end;
  return jsonb_build_object(
    'anfragen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'erstellt_am', r.erstellt_am,
        'gueltig_bis', r.gueltig_bis,
        'zustand', case
          when r.verbraucht_am is not null then 'verbraucht'
          when r.widerrufen_am is not null then 'widerrufen'
          when r.gueltig_bis <= now() then 'abgelaufen'
          else 'offen' end
      ) order by r.erstellt_am desc)
      from public.sponsor_freigabe_anfrage r where r.aktion_id = p_aktion), '[]'::jsonb),
    'freigaben', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'anfrage_id', f.anfrage_id,
        'zeitpunkt', f.zeitpunkt,
        'passt', coalesce(f.stand_pruefwert = v_stand, false),
        'name_vorhanden', f.name is not null
      ) order by f.zeitpunkt desc)
      from public.sponsor_freigabe f where f.aktion_id = p_aktion), '[]'::jsonb));
end
$$;

-- ---- Fristen, Teil "sponsor" ----

-- Bisherige Fristen bleiben unverändert unter neuem Namen. Der Teil "sponsor" entfernt Name und
-- Mail verbrauchter, widerrufener oder abgelaufener Anfragen und den eingetippten Namen nach
-- frist_freigabe_name_tage ab dem Ende der Aktion [H3].
alter function intern.fristen(text) rename to fristen_bis_d1;
revoke all on function intern.fristen_bis_d1(text) from public, anon, authenticated, service_role, fristen_zugang;

create or replace function intern.fristen(p_teil text)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_anzahl integer;
  v_namen integer;
begin
  if p_teil is distinct from 'sponsor' then
    return intern.fristen_bis_d1(p_teil);
  end if;
  update public.sponsor_freigabe_anfrage r
    set name = null, mail = null
    where r.name is not null
      and (r.verbraucht_am is not null or r.widerrufen_am is not null or r.gueltig_bis <= now());
  get diagnostics v_anzahl = row_count;
  update public.sponsor_freigabe f set name = null, name_entfernt_am = clock_timestamp()
    from public.aktion a
    where a.id = f.aktion_id and f.name is not null
      and a.ende + make_interval(days => a.frist_freigabe_name_tage) <= now();
  get diagnostics v_namen = row_count;
  return v_anzahl + v_namen;
end
$$;

revoke all on function intern.sperre_datenschutzhinweis_sponsor() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_sponsor_freigabe_anfrage() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_sponsor_freigabe() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_freigabe_vorlage() from public, anon, authenticated, service_role;
revoke all on function intern.stand_geld_je_teilnahme(public.aktion) from public, anon, authenticated, service_role;
revoke all on function intern.aktion_stand(uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function intern.sponsor_freigeben(text, text, text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_freigabe_anfragen(text, text[], uuid, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_freigabe_widerrufen(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_freigabe_name_entfernen(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_freigabe_auskunft(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_freigaben(text, text[], uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function intern.fristen(text) from public, anon, authenticated, service_role;

grant execute on function intern.sponsor_freigeben(text, text, text, integer, integer) to sponsor_zugang;
grant execute on function intern.betreiber_freigabe_anfragen(text, text[], uuid, text, text, text) to betreiber_zugang;
grant execute on function intern.betreiber_freigabe_widerrufen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_freigabe_name_entfernen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_freigabe_auskunft(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_freigaben(text, text[], uuid, integer, integer) to betreiber_zugang;
grant execute on function intern.fristen(text) to fristen_zugang;
