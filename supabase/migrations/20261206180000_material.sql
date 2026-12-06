-- Bauschritt 3, Abschnitt D: Materialpaket (docs/plan-bauschritt-3.md, Abschnitte 2, 5 und 8).
--
-- Vorlagen und Werbekennzeichnung sind versioniert und unveränderlich wie einwilligungstext.
-- Textvorschläge und Freigaben werden nur angefügt. Ein Vorschlag aus einer Vorlage entsteht
-- erst beim Freigeben, die Vorschau berechnet die Anwendung ohne zu speichern. Alle Funktionen
-- für den Verein ermitteln den Verein selbst aus der Sitzung. Keine Bankverbindung (Regel 13).

-- Zusammengesetzte Fremdschlüssel auf aktion_je_verein über Verein (Plan, Abschnitt 2).
alter table public.aktion_je_verein add constraint aktion_je_verein_id_verein_key unique (id, verein_id);

-- Feste Vorlage als Rückfall [H2]: je Kampagnentyp, Kanal und Tonlage versioniert. Es gilt die
-- höchste Version. Bis der Sponsor sie in Schritt 4 freigibt, gelten sie als Entwurf (S7).
create table public.vorlage (
  id uuid primary key default gen_random_uuid(),
  kampagnentyp text not null check (kampagnentyp in ('geld_je_teilnahme')),
  kanal text not null check (kanal in ('whatsapp', 'instagram', 'aushang')),
  tonlage text not null check (tonlage in ('locker', 'sachlich')),
  version integer not null check (version > 0),
  rahmentext text not null check (length(rahmentext) between 1 and 2000),
  pruefsumme text not null generated always as (encode(extensions.digest(rahmentext, 'sha256'), 'hex')) stored,
  erstellt_am timestamptz not null default now(),
  unique (kampagnentyp, kanal, tonlage, version),
  unique (id, kanal),
  unique (id, kanal, tonlage)
);

-- Kennzeichnung als Werbung je Kanal [P2]. Es gilt die höchste Version je Kanal.
create table public.werbekennzeichnung (
  id uuid primary key default gen_random_uuid(),
  kanal text not null check (kanal in ('whatsapp', 'instagram', 'aushang')),
  version integer not null check (version > 0),
  text text not null check (length(text) between 1 and 200),
  pruefsumme text not null generated always as (encode(extensions.digest(text, 'sha256'), 'hex')) stored,
  erstellt_am timestamptz not null default now(),
  unique (kanal, version)
);

-- Textvorschlag für eine Aktion des Vereins. In D nur aus einer Vorlage, die Quelle "ki" kommt
-- mit Abschnitt E. Nur anfügen.
create table public.textvorschlag (
  id uuid primary key default gen_random_uuid(),
  nummer bigint generated always as identity unique,
  aktion_je_verein_id uuid not null,
  verein_id uuid not null,
  kanal text not null check (kanal in ('whatsapp', 'instagram', 'aushang')),
  tonlage text not null check (tonlage in ('locker', 'sachlich')),
  rahmentext text not null check (length(rahmentext) between 1 and 2000),
  quelle text not null check (quelle in ('vorlage')),
  vorlage_id uuid,
  erstellt_am timestamptz not null default now(),
  check ((quelle = 'vorlage') = (vorlage_id is not null)),
  unique (id, verein_id, kanal),
  foreign key (aktion_je_verein_id, verein_id) references public.aktion_je_verein (id, verein_id),
  -- Kanal und Tonlage passen zur Vorlage.
  foreign key (vorlage_id, kanal, tonlage) references public.vorlage (id, kanal, tonlage)
);
-- Ein Vorschlag aus einer Vorlage je Aktion des Vereins und Vorlage-Version (die Vorlage legt
-- Kanal und Tonlage fest).
create unique index textvorschlag_aus_vorlage on public.textvorschlag (aktion_je_verein_id, vorlage_id)
  where quelle = 'vorlage';
create index textvorschlag_aktion on public.textvorschlag (aktion_je_verein_id, kanal);

-- Freigabe eines Textvorschlags durch die Ansprechperson. Je Kanal gilt die jüngste. Die bei der
-- Freigabe gezeigte Version der Werbekennzeichnung wird gespeichert. Nur anfügen.
create table public.textfreigabe (
  id uuid primary key default gen_random_uuid(),
  nummer bigint generated always as identity unique,
  textvorschlag_id uuid not null,
  verein_id uuid not null,
  kanal text not null,
  werbekennzeichnung_version integer not null,
  ansprechperson_id uuid not null,
  zeitpunkt timestamptz not null default now(),
  foreign key (textvorschlag_id, verein_id, kanal) references public.textvorschlag (id, verein_id, kanal),
  foreign key (kanal, werbekennzeichnung_version) references public.werbekennzeichnung (kanal, version),
  foreign key (ansprechperson_id, verein_id) references public.ansprechperson (id, verein_id)
);
create index textfreigabe_vorschlag on public.textfreigabe (textvorschlag_id, nummer desc);
create index textfreigabe_person on public.textfreigabe (ansprechperson_id);

do $$
declare
  tabelle text;
begin
  foreach tabelle in array array['vorlage', 'werbekennzeichnung', 'textvorschlag', 'textfreigabe'] loop
    execute format('alter table public.%I enable row level security', tabelle);
    execute format('alter table public.%I force row level security', tabelle);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', tabelle);
  end loop;
end
$$;

-- Unveränderlich: Vorlagen und Werbekennzeichnung.
create or replace function intern.sperre_materialtext() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Vorlagen und Werbekennzeichnungen sind unveränderlich. Eine Änderung ist eine neue Version.'
    using errcode = 'restrict_violation';
end
$$;

create trigger vorlage_unveraenderlich
  before update or delete on public.vorlage
  for each row execute function intern.sperre_materialtext();
create trigger vorlage_nicht_leeren
  before truncate on public.vorlage
  for each statement execute function intern.sperre_materialtext();
create trigger werbekennzeichnung_unveraenderlich
  before update or delete on public.werbekennzeichnung
  for each row execute function intern.sperre_materialtext();
create trigger werbekennzeichnung_nicht_leeren
  before truncate on public.werbekennzeichnung
  for each statement execute function intern.sperre_materialtext();

-- Eine neue Version muss höher sein als jede bisherige derselben Reihe.
create or replace function intern.pruefe_materialtext_version() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_hoechste integer;
begin
  if tg_table_name = 'vorlage' then
    select max(v.version) into v_hoechste from public.vorlage v
      where v.kampagnentyp = new.kampagnentyp and v.kanal = new.kanal and v.tonlage = new.tonlage;
  else
    select max(k.version) into v_hoechste from public.werbekennzeichnung k where k.kanal = new.kanal;
  end if;
  if new.version <= coalesce(v_hoechste, 0) then
    raise exception 'Eine neue Version muss höher sein als die bisherigen.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger vorlage_version_pruefen
  before insert on public.vorlage
  for each row execute function intern.pruefe_materialtext_version();
create trigger werbekennzeichnung_version_pruefen
  before insert on public.werbekennzeichnung
  for each row execute function intern.pruefe_materialtext_version();

-- Nur anfügen: Textvorschläge und Freigaben sind Nachweise.
create or replace function intern.sperre_textnachweis() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Textvorschläge und Freigaben sind Nachweise. Sie werden nur angefügt.'
    using errcode = 'restrict_violation';
end
$$;

create trigger textvorschlag_nur_anfuegen
  before update or delete on public.textvorschlag
  for each row execute function intern.sperre_textnachweis();
create trigger textvorschlag_nicht_leeren
  before truncate on public.textvorschlag
  for each statement execute function intern.sperre_textnachweis();
create trigger textfreigabe_nur_anfuegen
  before update or delete on public.textfreigabe
  for each row execute function intern.sperre_textnachweis();
create trigger textfreigabe_nicht_leeren
  before truncate on public.textfreigabe
  for each statement execute function intern.sperre_textnachweis();

-- Ein Vorschlag aus einer Vorlage trägt genau deren Rahmentext.
create or replace function intern.pruefe_textvorschlag() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.quelle = 'vorlage' and new.rahmentext is distinct from
     (select v.rahmentext from public.vorlage v where v.id = new.vorlage_id) then
    raise exception 'Ein Vorschlag aus einer Vorlage muss deren Rahmentext tragen.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger textvorschlag_pruefen
  before insert on public.textvorschlag
  for each row execute function intern.pruefe_textvorschlag();

-- Erste Versionen. Platzhalter: {verein}, {sponsor}, {zeitraum} und {link} liefert das
-- Materialpaket, {betrag} und {obergrenze} der Kampagnentyp. Nur Zeichen aus der Schrift der
-- Bilder, ohne Emoji (Test in src/lib/material).
insert into public.vorlage (kampagnentyp, kanal, tonlage, version, rahmentext) values
  ('geld_je_teilnahme', 'whatsapp', 'locker', 1,
   'Hallo zusammen! {sponsor} unterstützt {verein}: Für jede bestätigte Teilnahme bekommt unser Verein {betrag}, insgesamt bis zu {obergrenze}. Zeitraum: {zeitraum}. Macht mit und sagt es weiter: {link}'),
  ('geld_je_teilnahme', 'whatsapp', 'sachlich', 1,
   '{verein} nimmt an einer Aktion von {sponsor} teil. Für jede bestätigte Teilnahme erhält der Verein {betrag}, höchstens {obergrenze}. Zeitraum: {zeitraum}. Zur Teilnahme: {link}'),
  ('geld_je_teilnahme', 'instagram', 'locker', 1,
   'Jetzt mitmachen und {verein} unterstützen! {sponsor} gibt für jede bestätigte Teilnahme {betrag} an unseren Verein, bis zu {obergrenze}. Zeitraum: {zeitraum}. Link: {link}'),
  ('geld_je_teilnahme', 'instagram', 'sachlich', 1,
   '{sponsor} unterstützt {verein}: {betrag} je bestätigter Teilnahme, höchstens {obergrenze}. Zeitraum: {zeitraum}. Zur Teilnahme: {link}'),
  ('geld_je_teilnahme', 'aushang', 'locker', 1,
   'Mach mit für {verein}! Für jede bestätigte Teilnahme gibt {sponsor} unserem Verein {betrag}, bis zu {obergrenze}. Zeitraum: {zeitraum}. QR-Code scannen oder {link} aufrufen.'),
  ('geld_je_teilnahme', 'aushang', 'sachlich', 1,
   '{verein} nimmt an einer Aktion von {sponsor} teil. Für jede bestätigte Teilnahme erhält der Verein {betrag}, höchstens {obergrenze}. Zeitraum: {zeitraum}. Zur Teilnahme den QR-Code scannen oder {link} aufrufen.');

insert into public.werbekennzeichnung (kanal, version, text) values
  ('aushang', 1, 'Anzeige'),
  ('whatsapp', 1, '#Werbung'),
  ('instagram', 1, '#Werbung');

-- Material einer Aktion des eigenen Vereins: Bausteine aus der Aktion, geltende Vorlagen und
-- Kennzeichnungen, jüngste Freigabe je Kanal, Wappen (ohne Bild) und Farbe. Ohne gültige
-- Sitzung oder für eine fremde Aktion: null. Keine Namen von Personen, keine Fan-Daten.
create or replace function intern.verein_material(p_sitzung_pruefwert text, p_aktion_je_verein_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'aktion_je_verein_id', av.id,
    'kennung', av.kennung,
    'verein', v.name,
    'sponsor', s.name,
    'titel', a.titel,
    'kampagnentyp', a.kampagnentyp,
    'status', a.status,
    'beginn', a.beginn,
    'ende', a.ende,
    'jetzt', now(),
    'zugesagt', av.zugesagt_am is not null,
    'vorgemerkt', av.zugesagt_am is null and a.status = 'entwurf' and intern.uebernahme_quelle(av.id) is not null,
    'einstellungen', (
      select jsonb_build_object('betragCent', g.betrag_cent, 'obergrenzeCent', g.obergrenze_cent)
      from public.aktion_geld_je_teilnahme g where g.aktion_id = a.id
    ),
    'wappen', (
      select jsonb_build_object('pruefsumme', b.pruefsumme, 'breite', b.breite, 'hoehe', b.hoehe)
      from public.vereinsbild b where b.verein_id = av.verein_id order by b.nummer desc limit 1
    ),
    'farbe', (
      select jsonb_build_object('farbe', f.farbe, 'schriftfarbe', f.schriftfarbe)
      from public.vereinsfarbe f where f.verein_id = av.verein_id order by f.nummer desc limit 1
    ),
    'vorlagen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'kanal', x.kanal, 'tonlage', x.tonlage, 'version', x.version, 'rahmentext', x.rahmentext
      ) order by x.kanal, x.tonlage)
      from (
        select distinct on (vo.kanal, vo.tonlage) vo.id, vo.kanal, vo.tonlage, vo.version, vo.rahmentext
        from public.vorlage vo where vo.kampagnentyp = a.kampagnentyp
        order by vo.kanal, vo.tonlage, vo.version desc
      ) x
    ), '[]'::jsonb),
    'kennzeichnungen', coalesce((
      select jsonb_agg(jsonb_build_object('kanal', x.kanal, 'version', x.version, 'text', x.text) order by x.kanal)
      from (
        select distinct on (k.kanal) k.kanal, k.version, k.text
        from public.werbekennzeichnung k order by k.kanal, k.version desc
      ) x
    ), '[]'::jsonb),
    'freigaben', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kanal', x.kanal, 'tonlage', x.tonlage, 'quelle', x.quelle, 'rahmentext', x.rahmentext,
        'vorlage_id', x.vorlage_id, 'vorlage_version', x.vorlage_version,
        'werbekennzeichnung_version', x.werbekennzeichnung_version, 'zeitpunkt', x.zeitpunkt
      ) order by x.kanal)
      from (
        select distinct on (f.kanal) f.kanal, t.tonlage, t.quelle, t.rahmentext, t.vorlage_id,
               vo.version as vorlage_version, f.werbekennzeichnung_version, f.zeitpunkt
        from public.textfreigabe f
        join public.textvorschlag t on t.id = f.textvorschlag_id and t.verein_id = f.verein_id
        left join public.vorlage vo on vo.id = t.vorlage_id
        where t.aktion_je_verein_id = av.id and f.verein_id = av.verein_id
        order by f.kanal, f.nummer desc
      ) x
    ), '[]'::jsonb)
  )
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g
  join public.aktion_je_verein av on av.id = p_aktion_je_verein_id and av.verein_id = g.verein_id
  join public.verein v on v.id = av.verein_id
  join public.aktion a on a.id = av.aktion_id
  join public.sponsor s on s.id = a.sponsor_id
$$;

-- Freigabe eines Textes aus einer Vorlage. Der Vorschlag entsteht erst hier. Ergebnis:
-- 'freigegeben', 'unveraendert' (gleicher Vorschlag mit gleicher Kennzeichnung ist schon die
-- jüngste Freigabe des Kanals), 'veraltet' (Vorlage oder Kennzeichnung nicht mehr die
-- geltende Version), 'keine_zusage', 'beendet' oder 'ungueltig'.
create or replace function intern.verein_text_freigeben(
  p_sitzung_pruefwert text, p_aktion_je_verein_id uuid, p_vorlage_id uuid, p_kennzeichnung_version integer
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
  v_av record;
  v_vorlage record;
  v_vorschlag uuid;
  v_letzte record;
begin
  select * into v_s from intern.verein_sitzung_sperren(p_sitzung_pruefwert);
  if not found then
    return 'ungueltig';
  end if;
  select av.id, av.verein_id, av.zugesagt_am, a.status, a.kampagnentyp, a.ende into v_av
    from public.aktion_je_verein av join public.aktion a on a.id = av.aktion_id
    where av.id = p_aktion_je_verein_id and av.verein_id = v_s.verein_id;
  if not found then
    return 'ungueltig';
  end if;
  if now() >= v_av.ende then
    return 'beendet';
  end if;
  if v_av.zugesagt_am is null
     and not (v_av.status = 'entwurf' and intern.uebernahme_quelle(v_av.id) is not null) then
    return 'keine_zusage';
  end if;

  select vo.id, vo.kanal, vo.tonlage, vo.version, vo.rahmentext,
         vo.version = (select max(x.version) from public.vorlage x
                       where x.kampagnentyp = vo.kampagnentyp and x.kanal = vo.kanal and x.tonlage = vo.tonlage)
           as geltend
    into v_vorlage
    from public.vorlage vo where vo.id = p_vorlage_id and vo.kampagnentyp = v_av.kampagnentyp;
  if not found then
    return 'ungueltig';
  end if;
  if not v_vorlage.geltend or p_kennzeichnung_version is distinct from
     (select max(k.version) from public.werbekennzeichnung k where k.kanal = v_vorlage.kanal) then
    return 'veraltet';
  end if;

  insert into public.textvorschlag (aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, vorlage_id)
    values (v_av.id, v_av.verein_id, v_vorlage.kanal, v_vorlage.tonlage, v_vorlage.rahmentext, 'vorlage', v_vorlage.id)
    on conflict (aktion_je_verein_id, vorlage_id) where quelle = 'vorlage' do nothing;
  select t.id into strict v_vorschlag from public.textvorschlag t
    where t.aktion_je_verein_id = v_av.id and t.vorlage_id = v_vorlage.id and t.quelle = 'vorlage';

  select f.textvorschlag_id, f.werbekennzeichnung_version into v_letzte
    from public.textfreigabe f
    join public.textvorschlag t on t.id = f.textvorschlag_id
    where t.aktion_je_verein_id = v_av.id and f.verein_id = v_av.verein_id and f.kanal = v_vorlage.kanal
    order by f.nummer desc limit 1;
  if found and v_letzte.textvorschlag_id = v_vorschlag
     and v_letzte.werbekennzeichnung_version = p_kennzeichnung_version then
    return 'unveraendert';
  end if;
  insert into public.textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
    values (v_vorschlag, v_av.verein_id, v_vorlage.kanal, p_kennzeichnung_version, v_s.ansprechperson_id);
  return 'freigegeben';
end
$$;

-- Auskunft der Ansprechperson (Plan, Abschnitt 8, H5): ergänzt um ihre Freigaben.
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
    ), '[]'::jsonb),
    'freigaben', coalesce((
      select jsonb_agg(jsonb_build_object(
        'aktion', ak.titel, 'zeitpunkt', f.zeitpunkt, 'kanal', f.kanal, 'tonlage', t.tonlage,
        'quelle', t.quelle, 'vorlage_version', vo.version,
        'werbekennzeichnung_version', f.werbekennzeichnung_version
      ) order by f.nummer)
      from public.textfreigabe f
      join public.textvorschlag t on t.id = f.textvorschlag_id
      join public.aktion_je_verein av on av.id = t.aktion_je_verein_id
      join public.aktion ak on ak.id = av.aktion_id
      left join public.vorlage vo on vo.id = t.vorlage_id
      where f.ansprechperson_id = a.id
    ), '[]'::jsonb)
  )
  from public.ansprechperson a
  join public.verein v on v.id = a.verein_id
  where a.id = p_id
$$;

revoke all on function intern.sperre_materialtext() from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_materialtext_version() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_textnachweis() from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_textvorschlag() from public, anon, authenticated, service_role;
revoke all on function intern.verein_material(text, uuid) from public, anon, authenticated, service_role;
revoke all on function intern.verein_text_freigeben(text, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function intern.ansprechperson_auskunft(uuid) from public, anon, authenticated, service_role;

grant execute on function intern.verein_material(text, uuid) to verein_zugang;
grant execute on function intern.verein_text_freigeben(text, uuid, uuid, integer) to verein_zugang;
