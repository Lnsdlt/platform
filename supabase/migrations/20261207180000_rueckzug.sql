-- Bauschritt 4a, Pull Request E: Rückzug einer Zusage (docs/plan-bauschritt-4a.md, Abschnitte 2,
-- 7 und 8; E6, P1 aus Plan 3, P2, P4).
--
-- Ein Verein meldet den Rückzug per Mail an Hometurf, der Betreiber trägt ihn mit einem Grund
-- aus einer festen Liste ein. Danach nimmt die Aktionsseite des Vereins keine Anmeldung mehr an,
-- offene Bestätigungslinks zählen nicht mehr, bis dahin bestätigte Teilnahmen bleiben gezählt.
-- Der Verein behält Zugang und Zahlen. Keine Wiederaufnahme in derselben Aktion.
--
-- Sperren: Der Rückzug sperrt nach der Sitzung des Betreibers zuerst aktion mit FOR NO KEY
-- UPDATE, dann aktion_je_verein mit FOR UPDATE. Alle Funktionen, die für eine Aktion etwas
-- anlegen, sperren aktion_je_verein mindestens mit FOR KEY SHARE und prüfen darunter auf einen
-- Rückzug. FOR KEY SHARE blockiert weder Zusage noch KI (FOR NO KEY UPDATE), nur der Rückzug
-- wartet auf laufende Vorgänge und umgekehrt. Keine dieser Funktionen sperrt danach aktion
-- strenger als FOR KEY SHARE (über Fremdschlüssel), deshalb kein Zyklus.

create table public.zusage_rueckzug (
  id uuid primary key default gen_random_uuid(),
  aktion_je_verein_id uuid not null unique references public.aktion_je_verein (id),
  zeitpunkt timestamptz not null default clock_timestamp(),
  -- Aus dem Status der Aktion unter ihrer Sperre: Nur nach der Freischaltung zurückgezogene
  -- Vereine zählen in C1 zur Höchstzahl, weil sie Teilnahmen haben können.
  nach_freischaltung boolean not null,
  -- Kein Freitext, damit keine Personendaten hineingeraten.
  grund text not null check (grund in ('wunsch_des_vereins', 'verein_nicht_erreichbar', 'sonstiges')),
  betreiber_id uuid not null references public.betreiber (id)
);

create or replace function intern.sperre_zusage_rueckzug() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Ein Rückzug ist ein Nachweis. Er wird nur angefügt, nie geändert oder gelöscht.'
    using errcode = 'restrict_violation';
end
$$;

revoke all on function intern.sperre_zusage_rueckzug() from public, anon, authenticated, service_role;

create trigger zusage_rueckzug_nur_anfuegen
  before update or delete on public.zusage_rueckzug
  for each row execute function intern.sperre_zusage_rueckzug();
create trigger zusage_rueckzug_nicht_leeren
  before truncate on public.zusage_rueckzug
  for each statement execute function intern.sperre_zusage_rueckzug();

-- RLS an und erzwungen, keine Rechte und keine Regel für irgendeine Rolle der Anwendung
-- (Regel 4). Gelesen wird nur über die Funktionen. fan_vorgang bekommt kein Leserecht.
alter table public.zusage_rueckzug enable row level security;
alter table public.zusage_rueckzug force row level security;
revoke all on table public.zusage_rueckzug from public, anon, authenticated, service_role;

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
  'zusage_zurueckgezogen'
));

-- Rückzug eintragen (Abschnitt 7). Erlaubt im Entwurf und nach der Freischaltung, bis zum Ende
-- plus Nachfrist. Eigene Fehlercodes: HTF11 unbekannte aktion_je_verein, HTF12 schon
-- zurückgezogen, HTF13 nach Ende plus Nachfrist. Ein Grund außerhalb der Liste scheitert an der
-- Prüfregel der Tabelle. Ergebnis: Kennungen für die Oberfläche, oder null ohne gültige Sitzung.
create or replace function intern.betreiber_rueckzug(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid, p_grund text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion public.aktion%rowtype;
  v_av public.aktion_je_verein%rowtype;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a
    where a.id = (select av.aktion_id from public.aktion_je_verein av where av.id = p_aktion_je_verein)
    for no key update;
  if not found then
    raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF11';
  end if;
  select av.* into strict v_av from public.aktion_je_verein av where av.id = p_aktion_je_verein for update;
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_av.id) then
    raise exception 'Der Verein ist aus dieser Aktion schon zurückgezogen.' using errcode = 'HTF12';
  end if;
  if now() >= v_aktion.ende + make_interval(hours => v_aktion.nachfrist_stunden) then
    raise exception 'Nach Ende und Nachfrist ist kein Rückzug mehr möglich.' using errcode = 'HTF13';
  end if;
  -- Zeitpunkt (Standard clock_timestamp) erst unter den Sperren: Er liegt nach jeder Bestätigung,
  -- auf die der Rückzug wartete.
  insert into public.zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
    values (v_av.id, v_aktion.status = 'freigeschaltet', p_grund, v_betreiber);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'zusage_zurueckgezogen', array[v_av.verein_id, v_av.id]);
  return jsonb_build_object('aktion_je_verein_id', v_av.id, 'verein_id', v_av.verein_id);
end
$$;

revoke all on function intern.betreiber_rueckzug(text, text[], uuid, text) from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_rueckzug(text, text[], uuid, text) to betreiber_zugang;

-- Die Sitzungsprüfung liefert höchstens eine Zeile (Prüfwert eindeutig). Ohne diese Angabe
-- schätzt der Planer 1000 Zeilen, und die Aktionsliste des Vereins überschreitet die Kostengrenze
-- für JIT-Übersetzung: rund 0,5 Sekunden je Aufruf statt wenige Millisekunden.
alter function intern.verein_sitzung_gueltig(text) rows 1;

-- Anmeldung: nach dem Rückzug nicht mehr offen.
create or replace function intern.anmelden(
  p_aktion_je_verein_id uuid,
  p_vorname text,
  p_nachname text,
  p_email text,
  p_email_normalisiert text,
  p_werbung boolean,
  p_alter_bestaetigt boolean,
  p_pruef_domain text,
  p_pruef_wegwerf boolean,
  p_pruef_ip_wert text,
  p_link_bestaetigen text,
  p_link_abmelden text,
  p_link_loeschen text,
  p_adress_pruefwert text
) returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_ergebnis text;
begin
  if p_adress_pruefwert is null or p_adress_pruefwert !~ '^[0-9a-f]{64}$' then
    raise exception 'Prüfwert der Adresse fehlt.' using errcode = 'check_violation';
  end if;
  -- Rückzug (Plan 4a, Abschnitt 7): unter FOR KEY SHARE der Zeile prüfen. Der Rückzug sperrt sie
  -- mit FOR UPDATE und wartet so auf laufende Anmeldungen, und umgekehrt.
  perform 1 from public.aktion_je_verein av where av.id = p_aktion_je_verein_id for key share;
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = p_aktion_je_verein_id) then
    return 'nicht_offen';
  end if;
  v_ergebnis := intern.anmelden_kern(
    p_aktion_je_verein_id, p_vorname, p_nachname, p_email, p_email_normalisiert, p_werbung,
    p_alter_bestaetigt, p_pruef_domain, p_pruef_wegwerf, p_pruef_ip_wert, p_link_bestaetigen,
    p_link_abmelden, p_link_loeschen
  );
  if v_ergebnis = 'mail' then
    update public.einwilligung_ereignis e set adress_pruefwert = p_adress_pruefwert
      where e.link_token_id = (
        select l.id from public.link_token l where l.pruefwert = p_link_bestaetigen
      )
      and e.adress_pruefwert is null;
  end if;
  return v_ergebnis;
end
$$;

-- Bestätigung: eigenes Ergebnis 'zurueckgezogen'.
create or replace function intern.bestaetigen(p_link text, p_adress_pruefwert text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_teilnahme uuid;
  v_ergebnis text;
  v_av uuid;
begin
  select l.teilnahme_id into v_teilnahme
    from public.link_token l
    where l.pruefwert = p_link and l.zweck = 'bestaetigen' and l.verein_id = intern.verein_id();
  -- Rückzug (Plan 4a, Abschnitt 7) unter FOR KEY SHARE der Zeile. "Schon bestätigt" geht vor:
  -- Wer vorher bestätigt hat, bekommt weiter 'bestaetigt'. Sonst speichert die Bestätigung nach
  -- dem Rückzug nichts: kein bestaetigt_am, kein Prüfwert der Adresse, kein Ereignis.
  select t.aktion_je_verein_id into v_av from public.teilnahme t where t.id = v_teilnahme;
  if v_av is not null then
    perform 1 from public.aktion_je_verein av where av.id = v_av for key share;
    if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_av)
       and not exists (select 1 from public.teilnahme t where t.id = v_teilnahme and t.bestaetigt_am is not null) then
      return 'zurueckgezogen';
    end if;
  end if;
  v_ergebnis := intern.bestaetigen_kern(p_link, p_adress_pruefwert);
  if v_ergebnis = 'bestaetigt' then
    update public.einwilligung_ereignis e set adress_pruefwert = p_adress_pruefwert
      where e.teilnahme_id = v_teilnahme and e.adress_pruefwert is null;
  end if;
  return v_ergebnis;
end
$$;

-- Aktionsseite: zusätzlich "zurückgezogen". Neue Spalte, deshalb neu angelegt.
drop function intern.aktionsseite(text);
create function intern.aktionsseite(p_kennung text)
returns table (
  aktion_je_verein_id uuid, verein_id uuid, werbung_pflicht boolean, altersabfrage boolean, zurueckgezogen boolean
)
language sql stable security definer
set search_path = ''
as $$
  select av.id, av.verein_id, a.werbe_einwilligung = 'pflicht', a.altersabfrage,
         exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id)
  from public.aktion_je_verein av
  join public.aktion a on a.id = av.aktion_id
  where av.kennung = p_kennung
$$;
revoke all on function intern.aktionsseite(text) from public, anon, authenticated, service_role;
grant execute on function intern.aktionsseite(text) to fan_vorgang;

-- Zusagen: Ergebnis 'zurueckgezogen' nach dem Rückzug.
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
  -- Keine Zusage nach einem Rückzug, auch nicht nach einer Rücksetzung im Entwurf (P2).
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_av.id) then
    return 'zurueckgezogen';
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

-- Rücksetzen: Eine zurückgezogene Zusage bleibt als Nachweis stehen (Abschnitt 4).
create or replace function intern.zusagen_zuruecksetzen(p_aktion uuid)
returns void
language sql volatile
set search_path = ''
as $$
  update public.aktion_je_verein av set zugesagt_am = null
  where av.aktion_id = p_aktion and av.zugesagt_am is not null
    and not exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id)
$$;

-- Gemeinsame Prüfung für Freigaben und KI: zusätzlich 'zurueckgezogen'. Die Aufrufer sperren
-- die Zeile mindestens mit FOR KEY SHARE, bevor sie prüfen.
create or replace function intern.verein_aktion_offen(p_verein_id uuid, p_aktion_je_verein_id uuid)
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  v_av record;
begin
  select av.id, av.zugesagt_am, a.status, a.ende into v_av
    from public.aktion_je_verein av join public.aktion a on a.id = av.aktion_id
    where av.id = p_aktion_je_verein_id and av.verein_id = p_verein_id;
  if not found then
    return 'ungueltig';
  end if;
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_av.id) then
    return 'zurueckgezogen';
  end if;
  if now() >= v_av.ende then
    return 'beendet';
  end if;
  if v_av.zugesagt_am is null
     and not (v_av.status = 'entwurf' and intern.uebernahme_quelle(v_av.id) is not null) then
    return 'keine_zusage';
  end if;
  return null;
end
$$;

-- Textfreigabe: Sperre der Zeile und 'zurueckgezogen'.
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
  perform 1 from public.aktion_je_verein av
    where av.id = p_aktion_je_verein_id and av.verein_id = v_s.verein_id
    for key share;
  select av.id, av.verein_id, av.zugesagt_am, a.status, a.kampagnentyp, a.ende into v_av
    from public.aktion_je_verein av join public.aktion a on a.id = av.aktion_id
    where av.id = p_aktion_je_verein_id and av.verein_id = v_s.verein_id;
  if not found then
    return 'ungueltig';
  end if;
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_av.id) then
    return 'zurueckgezogen';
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

-- KI-Freigabe: Sperre der Zeile vor der Prüfung.
create or replace function intern.verein_ki_text_freigeben(
  p_sitzung_pruefwert text, p_aktion_je_verein_id uuid, p_textvorschlag uuid, p_kennzeichnung_version integer
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
  v_grund text;
  v_t record;
  v_letzte record;
begin
  select * into v_s from intern.verein_sitzung_sperren(p_sitzung_pruefwert);
  if not found then
    return 'ungueltig';
  end if;
  perform 1 from public.aktion_je_verein av
    where av.id = p_aktion_je_verein_id and av.verein_id = v_s.verein_id
    for key share;
  v_grund := intern.verein_aktion_offen(v_s.verein_id, p_aktion_je_verein_id);
  if v_grund is not null then
    return v_grund;
  end if;
  select t.id, t.kanal into v_t from public.textvorschlag t
    where t.id = p_textvorschlag and t.aktion_je_verein_id = p_aktion_je_verein_id
      and t.verein_id = v_s.verein_id and t.quelle = 'ki';
  if not found then
    return 'ungueltig';
  end if;
  if p_kennzeichnung_version is distinct from
     (select max(k.version) from public.werbekennzeichnung k where k.kanal = v_t.kanal) then
    return 'veraltet';
  end if;
  select f.textvorschlag_id, f.werbekennzeichnung_version into v_letzte
    from public.textfreigabe f
    join public.textvorschlag t on t.id = f.textvorschlag_id
    where t.aktion_je_verein_id = p_aktion_je_verein_id and f.verein_id = v_s.verein_id and f.kanal = v_t.kanal
    order by f.nummer desc limit 1;
  if found and v_letzte.textvorschlag_id = v_t.id
     and v_letzte.werbekennzeichnung_version = p_kennzeichnung_version then
    return 'unveraendert';
  end if;
  insert into public.textfreigabe (textvorschlag_id, verein_id, kanal, werbekennzeichnung_version, ansprechperson_id)
    values (v_t.id, v_s.verein_id, v_t.kanal, p_kennzeichnung_version, v_s.ansprechperson_id);
  return 'freigegeben';
end
$$;

-- KI abschließen: nach dem Rückzug kein Vorschlag, Ergebnis 'zurueckgezogen'.
create or replace function intern.verein_ki_abschliessen(
  p_sitzung_pruefwert text, p_aufruf uuid, p_ergebnis text, p_rahmentext text, p_modell text
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
  v_k record;
  v_dauer integer;
begin
  if p_ergebnis is null or p_ergebnis not in ('ok', 'abgelehnt', 'fehler') then
    return 'ungueltig';
  end if;
  select g.verein_id into v_s from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g;
  if not found then
    return 'ungueltig';
  end if;
  -- Sperrreihenfolge wie in intern.verein_ki_reservieren: erst aktion_je_verein, dann ki_aufruf.
  perform 1 from public.aktion_je_verein av
    where av.id = (select k.aktion_je_verein_id from public.ki_aufruf k
                   where k.id = p_aufruf and k.verein_id = v_s.verein_id)
    for key share;
  select k.* into v_k from public.ki_aufruf k
    where k.id = p_aufruf and k.verein_id = v_s.verein_id
    for update;
  if not found or v_k.ergebnis <> 'laeuft' then
    return 'ungueltig';
  end if;
  -- Nach dem Rückzug wird ein laufender Aufruf als fehler abgeschlossen, ohne Vorschlag.
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_k.aktion_je_verein_id) then
    update public.ki_aufruf set ergebnis = 'fehler' where id = v_k.id;
    return 'zurueckgezogen';
  end if;
  select b.ki_hoechstdauer_sekunden into v_dauer from public.betrieb_einstellung b;
  if now() > v_k.zeitpunkt + make_interval(secs => v_dauer) then
    update public.ki_aufruf set ergebnis = 'fehler' where id = v_k.id;
    return 'abgelaufen';
  end if;
  if p_ergebnis <> 'ok' then
    update public.ki_aufruf set ergebnis = p_ergebnis where id = v_k.id;
    return 'eingetragen';
  end if;
  insert into public.textvorschlag (
    aktion_je_verein_id, verein_id, kanal, tonlage, rahmentext, quelle, ki_modell, ki_zeitpunkt, pruefergebnis
  ) values (
    v_k.aktion_je_verein_id, v_k.verein_id, v_k.kanal, v_k.tonlage, p_rahmentext, 'ki', p_modell, now(), 'bestanden'
  );
  update public.ki_aufruf set ergebnis = 'ok' where id = v_k.id;
  return 'gespeichert';
end
$$;

-- Material: Merkmal 'zurueckgezogen'. Danach gibt es kein endgültiges Material mehr.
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
    'zurueckgezogen', exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id),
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
        'textvorschlag_id', x.textvorschlag_id, 'ki_modell', x.ki_modell,
        'vorlage_id', x.vorlage_id, 'vorlage_version', x.vorlage_version,
        'werbekennzeichnung_version', x.werbekennzeichnung_version, 'zeitpunkt', x.zeitpunkt
      ) order by x.kanal)
      from (
        select distinct on (f.kanal) f.kanal, t.tonlage, t.quelle, t.rahmentext, t.id as textvorschlag_id,
               t.ki_modell, t.vorlage_id, vo.version as vorlage_version, f.werbekennzeichnung_version, f.zeitpunkt
        from public.textfreigabe f
        join public.textvorschlag t on t.id = f.textvorschlag_id and t.verein_id = f.verein_id
        left join public.vorlage vo on vo.id = t.vorlage_id
        where t.aktion_je_verein_id = av.id and f.verein_id = av.verein_id
        order by f.kanal, f.nummer desc
      ) x
    ), '[]'::jsonb),
    'ki_vorschlaege', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'kanal', t.kanal, 'tonlage', t.tonlage, 'rahmentext', t.rahmentext,
        'ki_modell', t.ki_modell, 'ki_zeitpunkt', t.ki_zeitpunkt
      ) order by t.nummer)
      from public.textvorschlag t
      where t.aktion_je_verein_id = av.id and t.verein_id = av.verein_id and t.quelle = 'ki'
    ), '[]'::jsonb),
    'ki_aufrufe', jsonb_build_object(
      'verbraucht', (select count(*) from public.ki_aufruf k
                     where k.aktion_je_verein_id = av.id and k.verein_id = av.verein_id),
      'grenze', (select b.ki_aufrufe_je_verein_aktion from public.betrieb_einstellung b)
    )
  )
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g
  join public.aktion_je_verein av on av.id = p_aktion_je_verein_id and av.verein_id = g.verein_id
  join public.verein v on v.id = av.verein_id
  join public.aktion a on a.id = av.aktion_id
  join public.sponsor s on s.id = a.sponsor_id
$$;

-- Aktionen des Vereins: Zustand 'zurueckgezogen'. Zahlen und Zugang bleiben.
create or replace function intern.verein_aktionen(p_sitzung_pruefwert text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'aktion_je_verein_id', x.av_id,
    'kennung', x.kennung,
    'titel', x.titel,
    'sponsor', x.sponsor,
    'status', x.status,
    'beginn', x.beginn,
    'ende', x.ende,
    'nachfrist_stunden', x.nachfrist_stunden,
    'betrag_cent', x.betrag_cent,
    'obergrenze_cent', x.obergrenze_cent,
    'jetzt', now(),
    'zugesagt_am', x.zugesagt_am,
    'fruehere_zusage', x.fruehere_zusage,
    'vorgemerkt', x.vorgemerkt,
    'zurueckgezogen', x.zurueckgezogen,
    'teilnahmen', x.teilnahmen,
    'zusagetext', case when x.offen then
      jsonb_build_object('version', x.t_version, 'text', x.t_text, 'pruefsumme', x.t_pruefsumme)
    end,
    'pruefwert', case when x.offen then
      intern.zusage_pruefwert(x.t_version, x.t_pruefsumme, x.betrag_cent, x.obergrenze_cent,
                              x.beginn, x.ende, x.nachfrist_stunden, x.sponsor)
    end
  ) order by x.beginn, x.av_id), '[]'::jsonb)
  from (
    select av.id as av_id, av.kennung, a.titel, s.name as sponsor, a.status, a.beginn, a.ende,
           a.nachfrist_stunden, g.betrag_cent, g.obergrenze_cent, av.zugesagt_am,
           exists (select 1 from public.zusage z where z.aktion_je_verein_id = av.id) as fruehere_zusage,
           v.vorgemerkt,
           r.id is not null as zurueckgezogen,
           intern.zaehlende_teilnahmen(av.id) as teilnahmen,
           t.version as t_version, t.text as t_text, t.pruefsumme as t_pruefsumme,
           (av.zugesagt_am is null and not v.vorgemerkt and r.id is null
            and g.aktion_id is not null and t.id is not null) as offen
    from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) sg
    join public.aktion_je_verein av on av.verein_id = sg.verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.sponsor s on s.id = a.sponsor_id
    left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
    left join lateral (
      select zt.id, zt.version, zt.text, zt.pruefsumme from public.zusagetext zt
      where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
    ) t on true
    left join public.zusage_rueckzug r on r.aktion_je_verein_id = av.id
    cross join lateral (
      select (av.zugesagt_am is null and a.status = 'entwurf' and r.id is null
              and intern.uebernahme_quelle(av.id) is not null) as vorgemerkt
    ) v
  ) x
$$;

-- Quelle einer Übernahme: nie aus einem und nie in einen zurückgezogenen Verein.
create or replace function intern.uebernahme_quelle(p_aktion_je_verein_id uuid)
returns uuid
language sql stable
set search_path = ''
as $$
  select z.id
  from public.aktion_je_verein ziel
  join public.aktion za on za.id = ziel.aktion_id
  join public.aktion_je_verein av
    on av.verein_id = ziel.verein_id and av.id <> ziel.id and av.zugesagt_am is not null
  join public.aktion a on a.id = av.aktion_id and a.status = 'freigeschaltet' and a.kampagnentyp = za.kampagnentyp
  join public.zusage z on z.aktion_je_verein_id = av.id and z.zeitpunkt = av.zugesagt_am
  where ziel.id = p_aktion_je_verein_id
    -- Eine zurückgezogene Zusage ist nie Quelle, ein zurückgezogener Verein nie Ziel.
    and not exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id)
    and not exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = ziel.id)
    and z.zusagetext_id = (
      select zt.id from public.zusagetext zt
      where zt.kampagnentyp = za.kampagnentyp order by zt.version desc limit 1
    )
  order by z.zeitpunkt desc, z.id desc
  limit 1
$$;

-- Freischalten: Die Quelle der Übernahme wird unter Sperre auf einen Rückzug geprüft.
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
  v_quelle uuid;
  v_person uuid;
  v_versuch integer;
  v_zusage uuid;
  v_quelle_av uuid;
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
    select av.id, av.verein_id, av.zugesagt_am from public.aktion_je_verein av
    where av.aktion_id = p_aktion order by av.id for no key update
  loop
    -- Nach dem Ende ist keine Zusage mehr möglich, also auch keine Übernahme (wie intern.zusagen).
    continue when v_av.zugesagt_am is not null or v_text.id is null or now() >= v_aktion.ende;
    v_quelle := intern.uebernahme_quelle(v_av.id);
    continue when v_quelle is null;
    -- Die Quelle unter FOR KEY SHARE noch einmal auf einen Rückzug prüfen (Plan 4a, Abschnitt 4).
    select z.aktion_je_verein_id into v_quelle_av from public.zusage z where z.id = v_quelle;
    perform 1 from public.aktion_je_verein q where q.id = v_quelle_av for key share;
    continue when exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = v_quelle_av);
    -- Die zur Freischaltung aktive Ansprechperson, als Letztes gesperrt und unter der Sperre
    -- geprüft. Wurde sie gerade ersetzt, sieht erst ein neuer Lesevorgang die Nachfolgerin.
    v_person := null;
    for v_versuch in 1..2 loop
      select p.id into v_person from public.ansprechperson p
        where p.verein_id = v_av.verein_id and p.ersetzt_am is null
        for share;
      exit when found;
    end loop;
    -- Ohne aktive Person entfällt die Übernahme (Plan, Abschnitt 3).
    continue when v_person is null;

    insert into public.zusage (
      aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art, quelle_zusage_id,
      pruefwert, sponsor_name, beginn, ende, nachfrist_stunden
    ) values (
      v_av.id, p_aktion, v_av.verein_id, v_text.id, v_person, 'uebernommen', v_quelle,
      intern.zusage_pruefwert(v_text.version, v_text.pruefsumme, v_geld.betrag_cent, v_geld.obergrenze_cent,
                              v_aktion.beginn, v_aktion.ende, v_aktion.nachfrist_stunden, v_sponsor_name),
      v_sponsor_name, v_aktion.beginn, v_aktion.ende, v_aktion.nachfrist_stunden
    ) returning id into v_zusage;
    insert into public.zusage_geld_je_teilnahme (zusage_id, betrag_cent, obergrenze_cent)
      values (v_zusage, v_geld.betrag_cent, v_geld.obergrenze_cent);
    update public.aktion_je_verein av set zugesagt_am = now() where av.id = v_av.id;
    v_uebernommen := v_uebernommen || jsonb_build_object(
      'aktion_je_verein_id', v_av.id, 'zusage_id', v_zusage, 'ansprechperson_id', v_person);
  end loop;

  return jsonb_build_object('uebernommen', v_uebernommen);
end
$$;


-- Seite eines Vereins: zusätzlich die Liste seiner Aktionen mit Zusage-Zustand und Rückzug.
create or replace function intern.betreiber_verein(p_sitzung_pruefwert text, p_adressen text[], p_verein uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_verein public.verein%rowtype;
  v_person public.ansprechperson%rowtype;
begin
  if v_betreiber is null then
    return null;
  end if;
  select v.* into v_verein from public.verein v where v.id = p_verein;
  if not found then
    return null;
  end if;
  select a.* into v_person from public.ansprechperson a where a.verein_id = p_verein and a.ersetzt_am is null;
  -- Next.js rendert eine Seite je Anfrage unter Umständen zweimal. Ein Aufruf soll genau einen
  -- Eintrag ergeben: Unter einer Sperre je Betreiber und Person entsteht innerhalb von 5 Sekunden
  -- nur einer. Die zweite Transaktion wartet und sieht danach den Eintrag der ersten.
  if v_person.id is not null then
    perform pg_advisory_xact_lock(hashtextextended('angezeigt:' || v_betreiber || ':' || v_person.id, 0));
    if not exists (
      select 1 from public.betreiber_protokoll p
      where p.betreiber_id = v_betreiber and p.handlung = 'angezeigt'
        and p.objekte = array[p_verein, v_person.id] and p.zeitpunkt > clock_timestamp() - interval '5 seconds'
    ) then
      insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
        values (v_betreiber, 'angezeigt', array[p_verein, v_person.id]);
    end if;
  end if;
  return jsonb_build_object(
    'id', v_verein.id,
    'name', v_verein.name,
    'kurzname', v_verein.kurzname,
    'ansprechperson', case when v_person.id is null then null else jsonb_build_object(
      'id', v_person.id, 'vorname', v_person.vorname, 'nachname', v_person.nachname,
      'email', v_person.email, 'erstellt_am', v_person.erstellt_am) end,
    'fruehere', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'erstellt_am', a.erstellt_am, 'ersetzt_am', a.ersetzt_am,
        'daten_entfernt_am', a.daten_entfernt_am) order by a.ersetzt_am desc, a.id)
      from public.ansprechperson a where a.verein_id = p_verein and a.ersetzt_am is not null
    ), '[]'::jsonb),
    -- Je aktion_je_verein: Name der Aktion, Kennung, Zusage-Zustand. Nur Zahlen und Kennungen.
    'aktionen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'aktion_je_verein_id', av.id, 'titel', ak.titel, 'kennung', av.kennung, 'status', ak.status,
        'zugesagt', av.zugesagt_am is not null,
        'zurueckgezogen', case when r.id is null then null
                               else jsonb_build_object('zeitpunkt', r.zeitpunkt, 'grund', r.grund) end,
        'rueckzug_moeglich', r.id is null and now() < ak.ende + make_interval(hours => ak.nachfrist_stunden)
      ) order by ak.beginn, av.id)
      from public.aktion_je_verein av
      join public.aktion ak on ak.id = av.aktion_id
      left join public.zusage_rueckzug r on r.aktion_je_verein_id = av.id
      where av.verein_id = p_verein
    ), '[]'::jsonb)
  );
end
$$;
