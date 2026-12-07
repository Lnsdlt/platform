-- Bauschritt 4a, Pull Request C1: Sponsor und Aktion anlegen und ändern, Vereine einer Aktion
-- hinzufügen und entfernen, Kennung, Einladen je Aktion (docs/plan-bauschritt-4a.md, Abschnitte
-- 2, 3 und 4).
--
-- Jede Hülle prüft Sitzung und zweiten Faktor über intern.betreiber_handelnder, schreibt den
-- Protokolleintrag in derselben Transaktion und gibt ohne gültige Sitzung null zurück.
--
-- Sperrreihenfolge wie in Plan 3 und intern.aktion_freischalten: zusagetext (wo eine Zusage
-- entstehen kann), sponsor, Geld-Zeile, aktion, aktion_je_verein, ansprechperson.
-- - Speichern: Sponsoren alt und neu nach id FOR SHARE, Geld-Zeile FOR NO KEY UPDATE gleich beim
--   ersten Zugriff, aktion FOR NO KEY UPDATE. Weil die Geld-Zeile von Anfang an exklusiv gesperrt
--   ist, muss keine Sperre hochgestuft werden.
-- - Verein hinzufügen: wie das Freischalten zusagetext, sponsor und Geld-Zeile, dann aktion FOR NO
--   KEY UPDATE. So zählen gleichzeitige Hinzufügungen nacheinander gegen die Höchstzahl.
-- - Kennung ändern und Verein entfernen: aktion FOR NO KEY UPDATE, dann aktion_je_verein.

-- Neue Spalten ohne bleibenden Standardwert (Abschnitt 2). Der vorläufige Standardwert lässt
-- bestehende lokale Zeilen die Migration überstehen und wird sofort wieder entfernt.
alter table public.aktion
  add column region text not null default 'unbekannt',
  add column hoechstzahl_vereine integer not null default 1000,
  add column frist_freigabe_name_tage integer not null default 1095;
alter table public.aktion
  alter column region drop default,
  alter column hoechstzahl_vereine drop default,
  alter column frist_freigabe_name_tage drop default;
alter table public.aktion
  -- Freitext nur zur Übersicht [H5].
  add constraint aktion_region_check check (length(region) between 1 and 100),
  -- Höchstens 1000: Die Höchstsumme bleibt weit unter der Grenze sicherer Ganzzahlen [H6].
  add constraint aktion_hoechstzahl_vereine_check check (hoechstzahl_vereine between 1 and 1000),
  -- Löschfrist für den Namen in der Freigabe, nach dem Ende der Aktion [H3].
  add constraint aktion_frist_freigabe_name_tage_check check (frist_freigabe_name_tage >= 0);

-- "muster-vorschau" ist der Pfad der Mustervorschau und wird nie als Kennung vergeben.
alter table public.aktion_je_verein
  add constraint aktion_je_verein_kennung_nicht_muster check (kennung <> 'muster-vorschau');

-- Nach der Freischaltung ist die Kennung unveränderlich (E3). Nur eine Absicherung: Die Aufrufer
-- sperren aktion vorher selbst, damit die Reihenfolge stimmt.
create or replace function intern.kennung_pruefen() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if new.kennung is not distinct from old.kennung then
    return new;
  end if;
  select a.status into v_status from public.aktion a where a.id = new.aktion_id for share;
  if v_status = 'freigeschaltet' then
    raise exception 'Nach der Freischaltung ist die Kennung unveränderlich.' using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

create trigger aktion_je_verein_kennung_pruefen
  before update of kennung on public.aktion_je_verein
  for each row execute function intern.kennung_pruefen();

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
  'kennung_geaendert'
));

-- Werte einer Aktion, wie sie Anlegen und Speichern bekommen. Fehlt ein Wert, ist er null und
-- scheitert an der Pflichtspalte: Es gibt keinen Standardwert (CLAUDE.md).
create type intern.aktionswerte as (
  sponsor_id uuid,
  titel text,
  region text,
  kampagnentyp text,
  hoechstzahl_vereine integer,
  frist_freigabe_name_tage integer,
  beginn timestamptz,
  ende timestamptz,
  nachfrist_stunden integer,
  frist_unbestaetigt_tage integer,
  pruef_frist_tage integer,
  loeschfrist_ohne_werbung_tage integer,
  werbe_einwilligung text,
  altersabfrage boolean,
  mindestalter integer,
  verlosung boolean,
  verlosung_an_werbung_gekoppelt boolean,
  text_datenschutz_id uuid,
  text_werbung_id uuid,
  text_verlosung_id uuid,
  betrag_cent integer,
  obergrenze_cent integer
);
revoke all on type intern.aktionswerte from public;

-- Übernahme einer gültigen Zusage in eine aktion_je_verein (Plan 3, Z3; Plan 4a, Abschnitt 3).
-- Gemeinsam für Freischalten und Hinzufügen. Sperrt selbst weder zusagetext noch sponsor,
-- Geld-Zeile oder aktion: Diese Werte kommen vom Aufrufer, der die Sperren hält. Sperrt nur
-- aktion_je_verein, die Quelle mit FOR KEY SHARE und die Ansprechperson. Ergebnis: Kennungen der
-- Übernahme oder null. Innerer Baustein, für keine Rolle freigegeben.
create or replace function intern.zusage_uebernehmen(
  p_aktion_je_verein uuid,
  p_aktion public.aktion,
  p_geld public.aktion_geld_je_teilnahme,
  p_text public.zusagetext,
  p_sponsor_name text
)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_av record;
  v_quelle uuid;
  v_quelle_av uuid;
  v_person uuid;
  v_versuch integer;
  v_zusage uuid;
begin
  select av.id, av.verein_id, av.zugesagt_am into v_av
    from public.aktion_je_verein av where av.id = p_aktion_je_verein for no key update;
  -- Nach dem Ende ist keine Zusage mehr möglich, also auch keine Übernahme (wie intern.zusagen).
  if v_av.id is null or v_av.zugesagt_am is not null or p_text.id is null or p_geld.aktion_id is null
     or now() >= p_aktion.ende then
    return null;
  end if;
  -- Nie aus einem und nie in einen zurückgezogenen Verein (E).
  v_quelle := intern.uebernahme_quelle(v_av.id);
  if v_quelle is null then
    return null;
  end if;
  -- Die Quelle unter FOR KEY SHARE noch einmal auf einen Rückzug prüfen (Abschnitt 4).
  select z.aktion_je_verein_id into v_quelle_av from public.zusage z where z.id = v_quelle;
  perform 1 from public.aktion_je_verein q where q.id = v_quelle_av for key share;
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_quelle_av) then
    return null;
  end if;
  -- Die aktive Ansprechperson, als Letztes gesperrt und unter der Sperre geprüft. Wurde sie
  -- gerade ersetzt, sieht erst ein neuer Lesevorgang die Nachfolgerin.
  for v_versuch in 1..2 loop
    select p.id into v_person from public.ansprechperson p
      where p.verein_id = v_av.verein_id and p.ersetzt_am is null
      for share;
    exit when found;
  end loop;
  -- Ohne aktive Person entfällt die Übernahme (Plan 3, Abschnitt 3).
  if v_person is null then
    return null;
  end if;

  insert into public.zusage (
    aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art, quelle_zusage_id,
    pruefwert, sponsor_name, beginn, ende, nachfrist_stunden
  ) values (
    v_av.id, p_aktion.id, v_av.verein_id, p_text.id, v_person, 'uebernommen', v_quelle,
    intern.zusage_pruefwert(p_text.version, p_text.pruefsumme, p_geld.betrag_cent, p_geld.obergrenze_cent,
                            p_aktion.beginn, p_aktion.ende, p_aktion.nachfrist_stunden, p_sponsor_name),
    p_sponsor_name, p_aktion.beginn, p_aktion.ende, p_aktion.nachfrist_stunden
  ) returning id into v_zusage;
  insert into public.zusage_geld_je_teilnahme (zusage_id, betrag_cent, obergrenze_cent)
    values (v_zusage, p_geld.betrag_cent, p_geld.obergrenze_cent);
  update public.aktion_je_verein av set zugesagt_am = now() where av.id = v_av.id;
  return jsonb_build_object('aktion_je_verein_id', v_av.id, 'zusage_id', v_zusage, 'ansprechperson_id', v_person);
end
$$;

-- Freischalten nutzt jetzt intern.zusage_uebernehmen. Ergebnis und Sperren wie bisher.
create or replace function intern.aktion_freischalten(p_aktion uuid)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_sponsor uuid;
  v_sponsor_name text;
  v_geld public.aktion_geld_je_teilnahme%rowtype;
  v_aktion public.aktion%rowtype;
  v_text public.zusagetext%rowtype;
  v_av record;
  v_eine jsonb;
  v_uebernommen jsonb := '[]'::jsonb;
begin
  -- Sperren in der festen Reihenfolge, danach alles unter den Sperren neu lesen.
  lock table public.zusagetext in share mode;
  perform set_config('hometurf.freischaltung', 'an', true);
  select a.sponsor_id into v_sponsor from public.aktion a where a.id = p_aktion;
  if not found then
    raise exception 'Eine Aktion mit dieser Kennung gibt es nicht.' using errcode = 'HTF01';
  end if;
  select s.name into v_sponsor_name from public.sponsor s where s.id = v_sponsor for share;
  select g.* into v_geld from public.aktion_geld_je_teilnahme g where g.aktion_id = p_aktion for share;
  select a.* into v_aktion from public.aktion a where a.id = p_aktion for no key update;
  if v_aktion.sponsor_id is distinct from v_sponsor then
    raise exception 'Der Sponsor der Aktion hat sich gerade geändert. Bitte neu versuchen.' using errcode = 'HTF04';
  end if;
  if v_aktion.status = 'freigeschaltet' then
    raise exception 'Die Aktion ist schon freigeschaltet.' using errcode = 'HTF02';
  end if;
  if v_geld.aktion_id is null then
    raise exception 'Ohne Betrag und Obergrenze lässt sich die Aktion nicht freischalten.' using errcode = 'HTF03';
  end if;

  update public.aktion a set status = 'freigeschaltet' where a.id = p_aktion;
  perform set_config('hometurf.freischaltung', 'aus', true);

  select zt.* into v_text from public.zusagetext zt
    where zt.kampagnentyp = v_aktion.kampagnentyp order by zt.version desc limit 1;

  -- Übernahme je Verein ohne gültige Zusage, nach id geordnet.
  for v_av in
    select av.id from public.aktion_je_verein av
    where av.aktion_id = p_aktion order by av.id for no key update
  loop
    v_eine := intern.zusage_uebernehmen(v_av.id, v_aktion, v_geld, v_text, v_sponsor_name);
    if v_eine is not null then
      v_uebernommen := v_uebernommen || v_eine;
    end if;
  end loop;

  return jsonb_build_object('uebernommen', v_uebernommen);
end
$$;

create or replace function intern.betreiber_textversionen(p_art text)
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'version', e.version) order by e.version desc), '[]'::jsonb)
  from public.einwilligungstext e where e.art = p_art
$$;

-- Sponsoren und Einwilligungstexte zur Auswahl in den Formularen. Innerer Baustein.
create or replace function intern.betreiber_auswahl()
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'sponsoren', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name, s.id)
      from public.sponsor s
    ), '[]'::jsonb),
    -- Nur vorhandene Versionen je Art, die neueste zuerst (E4).
    'texte', jsonb_build_object(
      'datenschutz', intern.betreiber_textversionen('datenschutz'),
      'werbung', intern.betreiber_textversionen('werbung'),
      'verlosung', intern.betreiber_textversionen('verlosung')
    )
  )
$$;

-- Zahl der Vereine für die Höchstzahl (Abschnitt 4): alle außer den im Entwurf zurückgezogenen.
-- Nach der Freischaltung zurückgezogene zählen, weil sie Teilnahmen und Kosten haben können.
create or replace function intern.vereine_gezaehlt(p_aktion uuid)
returns integer
language sql stable
set search_path = ''
as $$
  select count(*)::integer from public.aktion_je_verein av
  where av.aktion_id = p_aktion
    and not exists (
      select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id and not r.nach_freischaltung)
$$;

-- Zustand einer Aktion für die Übersicht (Abschnitt 8). Freigabe angefragt und freigegeben
-- kommen mit D1.
create or replace function intern.aktion_zustand(p_status text, p_beginn timestamptz, p_ende timestamptz)
returns text
language sql stable
set search_path = ''
as $$
  select case
    when p_status = 'entwurf' then 'entwurf'
    when now() < p_beginn then 'freigeschaltet'
    when now() < p_ende then 'laeuft'
    else 'beendet'
  end
$$;

-- Liste der Aktionen mit Zustand, dazu die Auswahl für die Formulare. Null ohne Sitzung.
create or replace function intern.betreiber_aktionen(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  return jsonb_build_object(
    'aktionen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'titel', a.titel,
        'region', a.region,
        'sponsor', s.name,
        'zustand', intern.aktion_zustand(a.status, a.beginn, a.ende),
        'beginn', a.beginn,
        'ende', a.ende,
        'vereine', (select count(*) from public.aktion_je_verein av where av.aktion_id = a.id)
      ) order by a.beginn desc, a.id)
      from public.aktion a join public.sponsor s on s.id = a.sponsor_id
    ), '[]'::jsonb)
  ) || intern.betreiber_auswahl();
end
$$;

-- Seite einer Aktion: Einstellungen, Vereine mit Kennung, Zusage, Rückzug und Einladung, die
-- Vereine zum Hinzufügen und die Auswahl für das Formular. Je Verein nur die Zahlen, die auch der
-- Verein sieht. Keine Personendaten. Null ohne Sitzung oder ohne diese Aktion.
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
    'betrag_cent', g.betrag_cent,
    'obergrenze_cent', g.obergrenze_cent,
    -- Für die Höchstzahl zählen alle außer den im Entwurf zurückgezogenen (Abschnitt 4).
    'vereine_gezaehlt', intern.vereine_gezaehlt(a.id),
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
        'teilnahmen', intern.zaehlende_teilnahmen(av.id)
      ) order by v.name, av.id)
      from public.aktion_je_verein av join public.verein v on v.id = av.verein_id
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

-- Sponsor anlegen (ohne p_sponsor) oder umbenennen. Den Namen prüft die Anwendung gegen die
-- Zeichen der Schrift. Umbenennen setzt Zusagen zurück und ist bei einer freigeschalteten
-- Aktion gesperrt (Trigger aus Plan 3). Eigener Code HTF20 für einen unbekannten Sponsor.
create or replace function intern.betreiber_sponsor_speichern(
  p_sitzung_pruefwert text, p_adressen text[], p_sponsor uuid, p_name text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_id uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  if p_sponsor is null then
    insert into public.sponsor (name) values (p_name) returning id into v_id;
    insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
      values (v_betreiber, 'sponsor_angelegt', array[v_id]);
  else
    update public.sponsor s set name = p_name where s.id = p_sponsor returning s.id into v_id;
    if v_id is null then
      raise exception 'Einen Sponsor mit dieser Kennung gibt es nicht.' using errcode = 'HTF20';
    end if;
    insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
      values (v_betreiber, 'sponsor_geaendert', array[v_id]);
  end if;
  return jsonb_build_object('sponsor_id', v_id);
end
$$;

-- Aktion im Entwurf anlegen, mit Geld-Zeile in derselben Transaktion: Das Speichern ändert sie
-- nur und legt sie nie an (Abschnitt 4). Prüfregeln und Fremdschlüssel der Tabellen prüfen die
-- Werte, auch die Art der Einwilligungstexte.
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
    text_datenschutz_id, text_werbung_id, text_verlosung_id
  ) values (
    w.sponsor_id, w.titel, w.region, w.kampagnentyp, w.hoechstzahl_vereine, w.frist_freigabe_name_tage,
    w.beginn, w.ende, w.nachfrist_stunden, w.frist_unbestaetigt_tage, w.pruef_frist_tage, w.loeschfrist_ohne_werbung_tage,
    w.werbe_einwilligung, w.altersabfrage, w.mindestalter, w.verlosung, w.verlosung_an_werbung_gekoppelt,
    w.text_datenschutz_id, w.text_werbung_id, w.text_verlosung_id
  ) returning id into v_id;
  insert into public.aktion_geld_je_teilnahme (aktion_id, betrag_cent, obergrenze_cent)
    values (v_id, w.betrag_cent, w.obergrenze_cent);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'aktion_angelegt', array[v_id]);
  return jsonb_build_object('aktion_id', v_id);
end
$$;

-- Aktion im Entwurf speichern (Abschnitt 4). Der Kampagnentyp bleibt. Die Rücksetz-Trigger aus
-- Plan 3 setzen Zusagen zurück, wenn sich zugesagte Werte ändern. Eigene Codes: HTF14 Sponsor
-- hat sich gerade geändert, HTF15 nicht mehr im Entwurf, HTF03 ohne Geld-Zeile.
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
    text_verlosung_id = w.text_verlosung_id
    where a.id = p_aktion;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'aktion_geaendert', array[p_aktion]);
  return jsonb_build_object('aktion_id', p_aktion);
end
$$;

-- Verein einer Aktion hinzufügen (Abschnitte 3 und 4), bis zum Ende und höchstens bis zur
-- Höchstzahl. Nach der Freischaltung mit Übernahme einer gültigen Zusage. Die Kennung bildet die
-- Anwendung (node:crypto), bei einer Kollision zieht sie neu. Eigene Codes: HTF16 nach dem Ende,
-- HTF17 Höchstzahl erreicht, HTF19 Verein schon in der Aktion.
create or replace function intern.betreiber_verein_hinzufuegen(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_verein uuid, p_kennung text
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
  v_text public.zusagetext%rowtype;
  v_zahl integer;
  v_av uuid;
  v_uebernommen jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  -- Sperren wie beim Freischalten, dann aktion exklusiv.
  lock table public.zusagetext in share mode;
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
  if now() >= v_aktion.ende then
    raise exception 'Die Aktion ist beendet.' using errcode = 'HTF16';
  end if;
  perform 1 from public.verein v where v.id = p_verein for key share;
  if not found then
    raise exception 'Einen Verein mit dieser Kennung gibt es nicht.' using errcode = 'HTF08';
  end if;
  if exists (select 1 from public.aktion_je_verein av where av.aktion_id = p_aktion and av.verein_id = p_verein) then
    raise exception 'Der Verein ist schon in dieser Aktion.' using errcode = 'HTF19';
  end if;
  -- Es zählen alle außer den im Entwurf zurückgezogenen (Abschnitt 4).
  v_zahl := intern.vereine_gezaehlt(p_aktion);
  if v_zahl >= v_aktion.hoechstzahl_vereine then
    raise exception 'Die Höchstzahl der Vereine ist erreicht.' using errcode = 'HTF17';
  end if;
  insert into public.aktion_je_verein (aktion_id, verein_id, kennung)
    values (p_aktion, p_verein, p_kennung) returning id into v_av;
  if v_aktion.status = 'freigeschaltet' then
    select zt.* into v_text from public.zusagetext zt
      where zt.kampagnentyp = v_aktion.kampagnentyp order by zt.version desc limit 1;
    v_uebernommen := intern.zusage_uebernehmen(v_av, v_aktion, v_geld, v_text, v_sponsor_name);
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'verein_hinzugefuegt', array[p_aktion, p_verein, v_av]);
  return jsonb_build_object('aktion_je_verein_id', v_av, 'uebernommen', v_uebernommen is not null);
end
$$;

-- Verein aus einer Aktion entfernen (Abschnitt 3): nur im Entwurf und nur ohne abhängige Zeilen
-- (Zusage, Textvorschlag, KI-Aufruf, Rückzug und alles, was künftig auf aktion_je_verein
-- verweist). Die Fremdschlüssel erkennen sie. Eigener Code HTF18, sonst HTF15 und HTF11.
create or replace function intern.betreiber_verein_entfernen(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_av record;
  v_status text;
begin
  if v_betreiber is null then
    return null;
  end if;
  select av.aktion_id, av.verein_id into v_av from public.aktion_je_verein av where av.id = p_aktion_je_verein;
  if not found then
    raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF11';
  end if;
  select a.status into v_status from public.aktion a where a.id = v_av.aktion_id for no key update;
  perform 1 from public.aktion_je_verein av where av.id = p_aktion_je_verein for update;
  if not found then
    raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF11';
  end if;
  if v_status <> 'entwurf' then
    raise exception 'Nach der Freischaltung wird kein Verein mehr entfernt. Stattdessen den Rückzug eintragen.'
      using errcode = 'HTF15';
  end if;
  begin
    delete from public.aktion_je_verein av where av.id = p_aktion_je_verein;
  exception when foreign_key_violation then
    raise exception 'Der Verein hat in dieser Aktion schon Nachweise. Stattdessen den Rückzug eintragen.'
      using errcode = 'HTF18';
  end;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'verein_entfernt', array[v_av.aktion_id, v_av.verein_id, p_aktion_je_verein]);
  return jsonb_build_object('aktion_je_verein_id', p_aktion_je_verein);
end
$$;

-- Kennung bis zur Freischaltung ändern, mit derselben Prüfung wie beim Bilden (Prüfregel der
-- Spalte). Eine vergebene Kennung scheitert am eindeutigen Index.
create or replace function intern.betreiber_kennung_aendern(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid, p_kennung text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion uuid;
  v_status text;
begin
  if v_betreiber is null then
    return null;
  end if;
  select av.aktion_id into v_aktion from public.aktion_je_verein av where av.id = p_aktion_je_verein;
  if not found then
    raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF11';
  end if;
  select a.status into v_status from public.aktion a where a.id = v_aktion for no key update;
  perform 1 from public.aktion_je_verein av where av.id = p_aktion_je_verein for update;
  if not found then
    raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF11';
  end if;
  if v_status <> 'entwurf' then
    raise exception 'Nach der Freischaltung ist die Kennung unveränderlich.' using errcode = 'HTF15';
  end if;
  update public.aktion_je_verein av set kennung = p_kennung where av.id = p_aktion_je_verein;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'kennung_geaendert', array[v_aktion, p_aktion_je_verein]);
  return jsonb_build_object('aktion_je_verein_id', p_aktion_je_verein);
end
$$;

-- Einladen per Knopf, jetzt mit optionaler aktion_je_verein (Abschnitt 3). Mit ihr nennt die Mail
-- die Aktion, und der Protokolleintrag trägt ihre Kennung: Daraus liest sich "noch nicht
-- eingeladen". verein_link bleibt ohne Bezug zur Aktion. Nicht für einen zurückgezogenen Verein.
drop function intern.betreiber_einladen(text, text[], uuid, text);
create function intern.betreiber_einladen(
  p_sitzung_pruefwert text, p_adressen text[], p_verein uuid, p_link_pruefwert text,
  p_aktion_je_verein uuid default null
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_person uuid;
  v_aktion record;
  v_mail jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  if p_aktion_je_verein is not null then
    select a.titel, s.name as sponsor into v_aktion
      from public.aktion_je_verein av
      join public.aktion a on a.id = av.aktion_id
      join public.sponsor s on s.id = a.sponsor_id
      where av.id = p_aktion_je_verein and av.verein_id = p_verein;
    if not found then
      raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF11';
    end if;
    if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = p_aktion_je_verein) then
      raise exception 'Der Verein ist aus dieser Aktion zurückgezogen.' using errcode = 'HTF12';
    end if;
  end if;
  select a.id into v_person from public.ansprechperson a
    where a.verein_id = p_verein and a.ersetzt_am is null
    for key share;
  if not found then
    raise exception 'Der Verein hat keine aktive Ansprechperson.' using errcode = 'HTF07';
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'eingeladen',
            case when p_aktion_je_verein is null then array[p_verein, v_person]
                 else array[p_verein, v_person, p_aktion_je_verein] end);
  v_mail := intern.betreiber_einladung_anlegen(v_person, p_link_pruefwert);
  if p_aktion_je_verein is not null then
    v_mail := v_mail || jsonb_build_object('aktion', jsonb_build_object('titel', v_aktion.titel, 'sponsor', v_aktion.sponsor));
  end if;
  return v_mail;
end
$$;

revoke all on function intern.kennung_pruefen() from public, anon, authenticated, service_role;
revoke all on function intern.zusage_uebernehmen(uuid, public.aktion, public.aktion_geld_je_teilnahme, public.zusagetext, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.aktion_freischalten(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_auswahl() from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_textversionen(text) from public, anon, authenticated, service_role;
revoke all on function intern.aktion_zustand(text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function intern.vereine_gezaehlt(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_aktionen(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_aktion(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_sponsor_speichern(text, text[], uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_aktion_anlegen(text, text[], jsonb) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_aktion_speichern(text, text[], uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_verein_hinzufuegen(text, text[], uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_verein_entfernen(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_kennung_aendern(text, text[], uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_einladen(text, text[], uuid, text, uuid) from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_aktionen(text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_aktion(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_sponsor_speichern(text, text[], uuid, text) to betreiber_zugang;
grant execute on function intern.betreiber_aktion_anlegen(text, text[], jsonb) to betreiber_zugang;
grant execute on function intern.betreiber_aktion_speichern(text, text[], uuid, jsonb) to betreiber_zugang;
grant execute on function intern.betreiber_verein_hinzufuegen(text, text[], uuid, uuid, text) to betreiber_zugang;
grant execute on function intern.betreiber_verein_entfernen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_kennung_aendern(text, text[], uuid, text) to betreiber_zugang;
grant execute on function intern.betreiber_einladen(text, text[], uuid, text, uuid) to betreiber_zugang;
