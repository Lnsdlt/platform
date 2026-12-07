-- Bauschritt 4b, Pull Request Ea: Werte der Verlosung je Aktion und Teilnahmebedingungen mit
-- Platzhaltern (docs/plan-bauschritt-4b.md, Abschnitte 1, 2, 9 und 12, H1, H2).
--
-- - Neue Werte je Aktion: verlosung_preis, verlosung_gewinner, verlosung_antwort_tage und
--   frist_gewinner_tage. Pflicht mit Verlosung, leer ohne (CHECK in beide Richtungen), ohne
--   Standardwert. Mit Verlosung gilt: Löschfrist ohne Werbe-Einwilligung mindestens Prüffrist
--   plus 14 Tage, damit nach dem Einfrieren Zeit zum Auslosen bleibt.
-- - Preis, Gewinnerzahl und Antwortfrist stehen in den Teilnahmebedingungen und gehören zum Stand
--   der Freigabe; frist_gewinner_tage ist eine Löschfrist und gehört nicht dazu.
-- - Neue Spalten ändern den Prüfwert aller Aktionen (Abschnitt 2): Freigaben im Entwurf werden
--   ungültig, freigeschaltete Aktionen zeigen „passt: nein“. Das betrifft nur Testdaten.
-- - Neue Version der Teilnahmebedingungen mit Platzhaltern, ENTWURF bis zur Freigabe durch den
--   Anwalt (Regel 6: neue Version, keine Änderung).

-- Aktionen mit Verlosung gibt es bisher nur in Testdaten. Ohne die neuen Werte verletzten sie die
-- Prüfregel; die Migration bricht deshalb ab, statt Werte zu erfinden.
do $$
begin
  if exists (select 1 from public.aktion a where a.verlosung) then
    raise exception 'Es gibt Aktionen mit Verlosung ohne Preis und Fristen. Bitte Testdaten entfernen.';
  end if;
end
$$;

alter table public.aktion
  add column verlosung_preis text,
  add column verlosung_gewinner integer,
  add column verlosung_antwort_tage integer,
  add column frist_gewinner_tage integer;

alter table public.aktion add constraint aktion_verlosung_werte_check check (
  (verlosung and verlosung_preis is not null and verlosung_gewinner is not null
    and verlosung_antwort_tage is not null and frist_gewinner_tage is not null)
  or (not verlosung and verlosung_preis is null and verlosung_gewinner is null
    and verlosung_antwort_tage is null and frist_gewinner_tage is null));
alter table public.aktion add constraint aktion_verlosung_preis_check
  check (char_length(verlosung_preis) between 1 and 200);
alter table public.aktion add constraint aktion_verlosung_gewinner_check
  check (verlosung_gewinner between 1 and 10);
alter table public.aktion add constraint aktion_verlosung_antwort_check
  check (verlosung_antwort_tage >= 1);
alter table public.aktion add constraint aktion_frist_gewinner_check
  check (frist_gewinner_tage >= 1);
-- Gerechnet in bigint, damit große Fristen nicht überlaufen [H1].
alter table public.aktion add constraint aktion_loeschfrist_verlosung_check
  check (not verlosung or loeschfrist_ohne_werbung_tage::bigint >= pruef_frist_tage::bigint + 14);

alter type intern.aktionswerte
  add attribute verlosung_preis text,
  add attribute verlosung_gewinner integer,
  add attribute verlosung_antwort_tage integer,
  add attribute frist_gewinner_tage integer;

-- ---- Anlegen und Speichern mit den neuen Werten (sonst wie 20261207210000_aktion_betrieb.sql) ----

create or replace function intern.betreiber_aktion_anlegen(
  p_sitzung_pruefwert text, p_adressen text[], p_werte jsonb
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  w intern.aktionswerte := jsonb_populate_record(null::intern.aktionswerte, p_werte);
  v_id uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  perform 1 from public.sponsor s where s.id = w.sponsor_id for share;
  if not found then
    raise exception 'Einen Sponsor mit dieser Kennung gibt es nicht.' using errcode = 'HTF20';
  end if;
  insert into public.aktion (
    sponsor_id, titel, region, kampagnentyp, hoechstzahl_vereine, frist_freigabe_name_tage,
    beginn, ende, nachfrist_stunden, frist_unbestaetigt_tage, pruef_frist_tage, loeschfrist_ohne_werbung_tage,
    werbe_einwilligung, altersabfrage, mindestalter, verlosung, verlosung_an_werbung_gekoppelt,
    text_datenschutz_id, text_werbung_id, text_verlosung_id,
    verlosung_preis, verlosung_gewinner, verlosung_antwort_tage, frist_gewinner_tage
  ) values (
    w.sponsor_id, w.titel, w.region, w.kampagnentyp, w.hoechstzahl_vereine, w.frist_freigabe_name_tage,
    w.beginn, w.ende, w.nachfrist_stunden, w.frist_unbestaetigt_tage, w.pruef_frist_tage, w.loeschfrist_ohne_werbung_tage,
    w.werbe_einwilligung, w.altersabfrage, w.mindestalter, w.verlosung, w.verlosung_an_werbung_gekoppelt,
    w.text_datenschutz_id, w.text_werbung_id, w.text_verlosung_id,
    w.verlosung_preis, w.verlosung_gewinner, w.verlosung_antwort_tage, w.frist_gewinner_tage
  ) returning id into v_id;
  insert into public.aktion_geld_je_teilnahme (aktion_id, betrag_cent, obergrenze_cent)
    values (v_id, w.betrag_cent, w.obergrenze_cent);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'aktion_angelegt', array[v_id]);
  return jsonb_build_object('aktion_id', v_id);
end
$$;

create or replace function intern.betreiber_aktion_speichern(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_werte jsonb
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  w intern.aktionswerte := jsonb_populate_record(null::intern.aktionswerte, p_werte);
  v_alt uuid;
  v_jetzt record;
  v_geld uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.sponsor_id into v_alt from public.aktion a where a.id = p_aktion;
  if not found then
    raise exception 'Eine Aktion mit dieser Kennung gibt es nicht.' using errcode = 'HTF01';
  end if;
  -- 1. Sponsor alt und neu, nach id geordnet.
  perform 1 from public.sponsor s where s.id in (v_alt, w.sponsor_id) order by s.id for share;
  if not exists (select 1 from public.sponsor s where s.id = w.sponsor_id) then
    raise exception 'Einen Sponsor mit dieser Kennung gibt es nicht.' using errcode = 'HTF20';
  end if;
  -- 2. Geld-Zeile exklusiv, gleich beim ersten Zugriff.
  select g.aktion_id into v_geld from public.aktion_geld_je_teilnahme g where g.aktion_id = p_aktion
    for no key update;
  -- 3. aktion, vor jedem Schreiben.
  select a.sponsor_id, a.status into v_jetzt from public.aktion a where a.id = p_aktion for no key update;
  if v_jetzt.sponsor_id is distinct from v_alt then
    raise exception 'Der Sponsor der Aktion hat sich gerade geändert. Bitte neu laden.' using errcode = 'HTF14';
  end if;
  if v_jetzt.status <> 'entwurf' then
    raise exception 'Die Aktion ist freigeschaltet. Ihre Einstellungen sind gesperrt.' using errcode = 'HTF15';
  end if;
  if v_geld is null then
    raise exception 'Ohne Betrag und Obergrenze lässt sich die Aktion nicht speichern.' using errcode = 'HTF03';
  end if;
  update public.aktion_geld_je_teilnahme g
    set betrag_cent = w.betrag_cent, obergrenze_cent = w.obergrenze_cent
    where g.aktion_id = p_aktion;
  update public.aktion a set
    sponsor_id = w.sponsor_id, titel = w.titel, region = w.region,
    hoechstzahl_vereine = w.hoechstzahl_vereine, frist_freigabe_name_tage = w.frist_freigabe_name_tage,
    beginn = w.beginn, ende = w.ende, nachfrist_stunden = w.nachfrist_stunden,
    frist_unbestaetigt_tage = w.frist_unbestaetigt_tage, pruef_frist_tage = w.pruef_frist_tage,
    loeschfrist_ohne_werbung_tage = w.loeschfrist_ohne_werbung_tage,
    werbe_einwilligung = w.werbe_einwilligung, altersabfrage = w.altersabfrage, mindestalter = w.mindestalter,
    verlosung = w.verlosung, verlosung_an_werbung_gekoppelt = w.verlosung_an_werbung_gekoppelt,
    text_datenschutz_id = w.text_datenschutz_id, text_werbung_id = w.text_werbung_id,
    text_verlosung_id = w.text_verlosung_id,
    verlosung_preis = w.verlosung_preis, verlosung_gewinner = w.verlosung_gewinner,
    verlosung_antwort_tage = w.verlosung_antwort_tage, frist_gewinner_tage = w.frist_gewinner_tage
    where a.id = p_aktion;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'aktion_geaendert', array[p_aktion]);
  return jsonb_build_object('aktion_id', p_aktion);
end
$$;

-- ---- Seite der Aktion mit den neuen Werten (sonst wie 20261209120000_abrechnung.sql) ----

create or replace function intern.betreiber_aktion(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_seite jsonb;
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  select jsonb_build_object(
    'id', a.id,
    'sponsor_id', a.sponsor_id,
    'sponsor', s.name,
    'titel', a.titel,
    'region', a.region,
    'kampagnentyp', a.kampagnentyp,
    'status', a.status,
    'zustand', intern.aktion_zustand(a.status, a.beginn, a.ende),
    'hoechstzahl_vereine', a.hoechstzahl_vereine,
    'frist_freigabe_name_tage', a.frist_freigabe_name_tage,
    'beginn', a.beginn,
    'ende', a.ende,
    'nachfrist_stunden', a.nachfrist_stunden,
    'frist_unbestaetigt_tage', a.frist_unbestaetigt_tage,
    'pruef_frist_tage', a.pruef_frist_tage,
    'loeschfrist_ohne_werbung_tage', a.loeschfrist_ohne_werbung_tage,
    'werbe_einwilligung', a.werbe_einwilligung,
    'altersabfrage', a.altersabfrage,
    'mindestalter', a.mindestalter,
    'verlosung', a.verlosung,
    'verlosung_an_werbung_gekoppelt', a.verlosung_an_werbung_gekoppelt,
    'text_datenschutz_id', a.text_datenschutz_id,
    'text_werbung_id', a.text_werbung_id,
    'text_verlosung_id', a.text_verlosung_id,
    'verlosung_preis', a.verlosung_preis,
    'verlosung_gewinner', a.verlosung_gewinner,
    'verlosung_antwort_tage', a.verlosung_antwort_tage,
    'frist_gewinner_tage', a.frist_gewinner_tage,
    'betrag_cent', g.betrag_cent,
    'obergrenze_cent', g.obergrenze_cent,
    -- Für die Höchstzahl zählen alle außer den im Entwurf zurückgezogenen (Abschnitt 4).
    'vereine_gezaehlt', intern.vereine_gezaehlt(a.id),
    'einfrieren_ab', intern.einfrieren_ab(a.id),
    'pruef_ende', intern.pruef_ende(a.id),
    'abrechnung', (select jsonb_build_object('zeitpunkt', r.zeitpunkt, 'art', r.art)
                   from public.abrechnung r where r.aktion_id = a.id),
    'vereine', coalesce((
      select jsonb_agg(jsonb_build_object(
        'aktion_je_verein_id', av.id,
        'verein_id', v.id,
        'name', v.name,
        'kennung', av.kennung,
        'zugesagt', av.zugesagt_am is not null,
        'zurueckgezogen', exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id),
        -- Noch nicht eingeladen: kein Protokolleintrag mit dieser aktion_je_verein (Abschnitt 3).
        'eingeladen', exists (
          select 1 from public.betreiber_protokoll p where p.handlung = 'eingeladen' and av.id = any(p.objekte)),
        'ansprechperson', exists (
          select 1 from public.ansprechperson ap where ap.verein_id = v.id and ap.ersetzt_am is null),
        'teilnahmen', z.n,
        'teilnahmen_7_tage', z.sieben,
        'letzte_teilnahme', z.letzte,
        'auffaellig', (select count(*)::integer from intern.auffaelligkeiten(av.id) x
                       where (x.wegwerf or x.ip_haeufung or x.schnell) and x.streichung is null),
        'abrechnung', (select jsonb_build_object(
                         'gezaehlt', rv.gezaehlt, 'gestrichen', rv.gestrichen, 'grundbetrag_cent', rv.grundbetrag_cent)
                       from public.abrechnung_verein rv where rv.aktion_je_verein_id = av.id)
      ) order by v.name, av.id)
      from public.aktion_je_verein av join public.verein v on v.id = av.verein_id
      -- Alle Zahlen aus der einen Menge der zählenden Teilnahmen (Regel 10).
      cross join lateral (
        select count(*)::integer as n,
               count(*) filter (where t.bestaetigt_am >= now() - interval '7 days')::integer as sieben,
               max(t.bestaetigt_am) as letzte
        from intern.zaehlende_teilnahme_ids(av.id) i
        join public.teilnahme t on t.id = i.id
      ) z
      where av.aktion_id = a.id
    ), '[]'::jsonb),
    'verfuegbar', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'kurzname', v.kurzname) order by v.name, v.id)
      from public.verein v
      where not exists (select 1 from public.aktion_je_verein av where av.aktion_id = a.id and av.verein_id = v.id)
    ), '[]'::jsonb)
  ) || intern.betreiber_auswahl()
  into v_seite
  from public.aktion a
  join public.sponsor s on s.id = a.sponsor_id
  left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  where a.id = p_aktion;
  return v_seite;
end
$$;

-- ---- Stand: frist_gewinner_tage ist eine Löschfrist und gehört nicht dazu (H2) ----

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
      'pruef_frist_tage', 'loeschfrist_ohne_werbung_tage', 'frist_freigabe_name_tage', 'frist_gewinner_tage']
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

-- ---- Freigabeseite des Sponsors: Preis, Gewinnerzahl und Antwortfrist (H2) ----

create or replace function intern.sponsor_vorschau(
  p_link_pruefwert text, p_fassung_seite integer, p_fassung_material integer
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_anfrage public.sponsor_freigabe_anfrage%rowtype;
  v_aktion public.aktion%rowtype;
  v_stand jsonb;
begin
  select r.* into v_anfrage from public.sponsor_freigabe_anfrage r where r.pruefwert = p_link_pruefwert;
  if not found or v_anfrage.verbraucht_am is not null or v_anfrage.widerrufen_am is not null
     or v_anfrage.gueltig_bis <= now() then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a where a.id = v_anfrage.aktion_id;
  if not found or v_aktion.status is distinct from 'entwurf' then
    return null;
  end if;
  v_stand := intern.aktion_stand(v_aktion.id, p_fassung_seite, p_fassung_material);
  return jsonb_build_object(
    'pruefwert', v_stand ->> 'pruefwert',
    'gueltig_bis', v_anfrage.gueltig_bis,
    'aktion', jsonb_build_object(
      'titel', v_aktion.titel,
      'kampagnentyp', v_aktion.kampagnentyp,
      'beginn', v_aktion.beginn,
      'ende', v_aktion.ende,
      'nachfrist_stunden', v_aktion.nachfrist_stunden,
      'frist_unbestaetigt_tage', v_aktion.frist_unbestaetigt_tage,
      'hoechstzahl_vereine', v_aktion.hoechstzahl_vereine,
      'werbe_einwilligung', v_aktion.werbe_einwilligung,
      'mindestalter', v_aktion.mindestalter,
      'verlosung', v_aktion.verlosung,
      'verlosung_an_werbung_gekoppelt', v_aktion.verlosung_an_werbung_gekoppelt,
      'verlosung_preis', v_aktion.verlosung_preis,
      'verlosung_gewinner', v_aktion.verlosung_gewinner,
      'verlosung_antwort_tage', v_aktion.verlosung_antwort_tage),
    'sponsor', (select s.name from public.sponsor s where s.id = v_aktion.sponsor_id),
    'typ', case v_aktion.kampagnentyp
      when 'geld_je_teilnahme' then intern.stand_geld_je_teilnahme(v_aktion)
    end,
    'texte', jsonb_build_object(
      'datenschutz', (select t.text from public.einwilligungstext t where t.id = v_aktion.text_datenschutz_id),
      'werbung', (select t.text from public.einwilligungstext t where t.id = v_aktion.text_werbung_id),
      'verlosung', (select t.text from public.einwilligungstext t where t.id = v_aktion.text_verlosung_id)),
    -- Genau die Vorlagen des Stands, mit Text.
    'vorlagen', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', vo.id, 'kanal', vo.kanal, 'tonlage', vo.tonlage, 'version', vo.version, 'rahmentext', vo.rahmentext)
          order by vo.kanal, vo.tonlage), '[]'::jsonb)
      from jsonb_to_recordset(v_stand -> 'vorlagen') as s(vorlage_id uuid)
      join public.vorlage vo on vo.id = s.vorlage_id),
    -- Die Kennzeichnung gehört nicht zum Stand. Sie gilt immer in der höchsten Version.
    'kennzeichnungen', (
      select coalesce(jsonb_agg(jsonb_build_object('kanal', k.kanal, 'version', k.version, 'text', k.text)
          order by k.kanal), '[]'::jsonb)
      from (
        select distinct on (w.kanal) w.* from public.werbekennzeichnung w order by w.kanal, w.version desc
      ) k),
    'hinweis', (
      select jsonb_build_object('version', h.version, 'text', h.text)
      from public.datenschutzhinweis_sponsor h where h.version = v_anfrage.hinweis_version));
end
$$;

-- ---- Teilnahmebedingungen der Verlosung, neue Version mit Platzhaltern (Abschnitt 12) ----

-- Platzhalter: {sponsor}, {preis}, {gewinner}, {antwortfrist}, {beginn}, {ende},
-- {bestaetigt_bis} (Ende plus Nachfrist). Die Seite füllt
-- sie aus der Aktion; nach der Freischaltung sind diese Werte gesperrt.
insert into public.einwilligungstext (art, version, text)
select 'verlosung', coalesce(max(t.version), 0) + 1,
'ENTWURF, nicht rechtsgeprüft.

Teilnahmebedingungen der Verlosung

Veranstalter der Verlosung ist Hometurf. Den Gewinn stellt {sponsor}.

Teilnehmen kann, wer sich vom {beginn} bis zum {ende} für einen Verein anmeldet, die Anmeldung bis zum {bestaetigt_bis} per Mail bestätigt und dieser Verlosung zustimmt. Je Person und Aktion gibt es ein Los. Teilnahmen, die Hometurf vor der Abrechnung als ungültig streicht, nehmen nicht teil.

Zu gewinnen: {preis}. Ausgelost werden {gewinner} Gewinner.

Nach der Abrechnung lost Hometurf die Gewinner zufällig aus, dazu drei Ersatzgewinner in fester Reihenfolge.

Hometurf benachrichtigt die Gewinner per Mail an die angegebene Adresse. Wer gewinnt, antwortet innerhalb von {antwortfrist} Tagen nach der Mail. Ohne Antwort in dieser Frist verfällt der Gewinn, und der nächste Ersatzgewinner rückt nach.

Der Sponsor erfährt keine Namen und keine Adressen. Wer seine Daten löschen lässt, nimmt nicht mehr an der Verlosung teil.'
from public.einwilligungstext t where t.art = 'verlosung';
