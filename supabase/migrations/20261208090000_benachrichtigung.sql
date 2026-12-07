-- Bauschritt 4a, Pull Request C2: Benachrichtigungen an Vereine (docs/plan-bauschritt-4a.md,
-- Abschnitte 2, 3, 4 und 8).
--
-- Drei Arten: "neu_zusagen" (eine Zusage wurde zurückgesetzt), "start" (die Aktion ist
-- freigeschaltet) und "uebernommen" (eine Zusage wurde übernommen). Die Tabelle enthält nur
-- Kennungen. Die Rücksetz-Trigger und das Hinzufügen mit Übernahme legen Zeilen an, das
-- Freischalten folgt in D2. Verschickt wird nur über den Knopf auf der Startseite des Betreibers:
-- Die Anwendung liest die offenen Zeilen mit Mail-Daten, verschickt außerhalb jeder Transaktion
-- und markiert jede erfolgreiche Mail. Eine gescheiterte Mail bleibt offen.
--
-- Sperren: Der Versand sperrt nur Zeilen von benachrichtigung, keine aktion_je_verein, und hält
-- keine Sperre über den Mailversand. Die Rücksetz-Trigger halten aktion_je_verein und warten
-- höchstens auf eine Zeile von benachrichtigung. Deshalb kein Zyklus.

create table public.benachrichtigung (
  id uuid primary key default gen_random_uuid(),
  -- Ohne "on delete": Eine Benachrichtigung ist eine abhängige Zeile, Entfernen lehnt dann ab.
  aktion_je_verein_id uuid not null references public.aktion_je_verein (id),
  art text not null check (art in ('neu_zusagen', 'start', 'uebernommen')),
  faellig_seit timestamptz not null default clock_timestamp(),
  zustand text not null default 'offen' check (zustand in ('offen', 'versendet', 'ohne_mail')),
  erledigt_am timestamptz,
  constraint benachrichtigung_erledigt check ((zustand = 'offen') = (erledigt_am is null)),
  constraint benachrichtigung_zeit check (erledigt_am is null or erledigt_am >= faellig_seit)
);

-- Höchstens eine offene je AktionJeVerein und Art. Mehrfaches Rücksetzen ergibt so eine Mail.
create unique index benachrichtigung_offen on public.benachrichtigung (aktion_je_verein_id, art)
  where zustand = 'offen';

-- Der Zustand geht nur von "offen" zu "versendet" oder "ohne_mail", erledigt_am genau einmal.
-- Sonst ändert sich nichts. Nie löschen.
create or replace function intern.benachrichtigung_pruefen() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.zustand = 'offen' and new.zustand in ('versendet', 'ohne_mail')
     and new.erledigt_am is not null
     and new.id = old.id and new.aktion_je_verein_id = old.aktion_je_verein_id
     and new.art = old.art and new.faellig_seit = old.faellig_seit then
    return new;
  end if;
  raise exception 'Eine Benachrichtigung wird nur einmal erledigt, nie sonst geändert oder gelöscht.'
    using errcode = 'restrict_violation';
end
$$;

create trigger benachrichtigung_nur_erledigen
  before update or delete on public.benachrichtigung
  for each row execute function intern.benachrichtigung_pruefen();
create trigger benachrichtigung_nicht_leeren
  before truncate on public.benachrichtigung
  for each statement execute function intern.benachrichtigung_pruefen();

-- RLS an und erzwungen, keine Rechte und keine Regel für irgendeine Rolle der Anwendung
-- (Regel 4). Gelesen und geschrieben wird nur über die Funktionen.
alter table public.benachrichtigung enable row level security;
alter table public.benachrichtigung force row level security;
revoke all on table public.benachrichtigung from public, anon, authenticated, service_role;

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
  'benachrichtigt'
));

-- ---- Anlegen ----

-- Rücksetzen legt je zurückgesetzter Zusage eine offene Benachrichtigung "neu_zusagen" an.
-- Zurückgezogene bleiben wie in E unberührt: keine Rücksetzung, keine Benachrichtigung.
create or replace function intern.zusagen_zuruecksetzen(p_aktion uuid)
returns void
language sql volatile
set search_path = ''
as $$
  with zurueckgesetzt as (
    update public.aktion_je_verein av set zugesagt_am = null
    where av.aktion_id = p_aktion and av.zugesagt_am is not null
      and not exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id)
    returning av.id
  )
  insert into public.benachrichtigung (aktion_je_verein_id, art)
    select z.id, 'neu_zusagen' from zurueckgesetzt z
    on conflict (aktion_je_verein_id, art) where zustand = 'offen' do nothing
$$;

-- Der Rückzug schließt offene Benachrichtigungen ohne Mail (Abschnitt 4). Als Trigger, damit
-- jeder Weg zum Rückzug es tut.
create or replace function intern.rueckzug_benachrichtigungen_schliessen() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.benachrichtigung b set zustand = 'ohne_mail', erledigt_am = clock_timestamp()
    where b.aktion_je_verein_id = new.aktion_je_verein_id and b.zustand = 'offen';
  return null;
end
$$;

create trigger zusage_rueckzug_benachrichtigungen
  after insert on public.zusage_rueckzug
  for each row execute function intern.rueckzug_benachrichtigungen_schliessen();

-- Hinzufügen wie in C1, dazu bei einer Übernahme genau eine Benachrichtigung "uebernommen".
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
    if v_uebernommen is not null then
      insert into public.benachrichtigung (aktion_je_verein_id, art) values (v_av, 'uebernommen');
    end if;
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'verein_hinzugefuegt', array[p_aktion, p_verein, v_av]);
  return jsonb_build_object('aktion_je_verein_id', v_av, 'uebernommen', v_uebernommen is not null);
end
$$;

-- ---- Versand ----

-- Passt die Mail noch (Abschnitt 4)? "neu_zusagen" nur ohne Zusage und vor dem Ende, "start" und
-- "uebernommen" nur mit Zusage. Nie nach einem Rückzug.
create or replace function intern.benachrichtigung_passt(
  p_art text, p_zugesagt_am timestamptz, p_zurueckgezogen boolean, p_ende timestamptz
)
returns boolean
language sql stable
set search_path = ''
as $$
  select not p_zurueckgezogen and case p_art
    when 'neu_zusagen' then p_zugesagt_am is null and now() < p_ende
    else p_zugesagt_am is not null
  end
$$;

-- Offene Benachrichtigungen zum Versand. Schließt zuerst alle, deren Mail nicht mehr passt, mit
-- "ohne_mail" und liefert dann die übrigen mit Mail-Daten. Ohne aktive Ansprechperson bleibt
-- eine Zeile offen und fehlt in der Liste. Sperrt keine aktion_je_verein. Für keine Rolle
-- freigegeben: genutzt von der Betreiber-Hülle und in D2 vom lokalen Skript.
create or replace function intern.benachrichtigungen_offen()
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
begin
  update public.benachrichtigung b set zustand = 'ohne_mail', erledigt_am = clock_timestamp()
    from public.aktion_je_verein av join public.aktion a on a.id = av.aktion_id
    where b.zustand = 'offen' and av.id = b.aktion_je_verein_id
      and not intern.benachrichtigung_passt(
        b.art, av.zugesagt_am,
        exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id), a.ende);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'art', b.art,
      'email', p.email,
      'verein', v.name,
      'aktion', a.titel,
      -- Mit Zusage aus ihrer Momentaufnahme, sonst der aktuelle Name.
      'sponsor', coalesce(z.sponsor_name, s.name),
      'quelle_aktion', qa.titel,
      'betrag_cent', g.betrag_cent,
      'obergrenze_cent', g.obergrenze_cent,
      'beginn', z.beginn,
      'ende', z.ende,
      'nachfrist_stunden', z.nachfrist_stunden
    ) order by b.faellig_seit, b.id)
    from public.benachrichtigung b
    join public.aktion_je_verein av on av.id = b.aktion_je_verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.sponsor s on s.id = a.sponsor_id
    join public.verein v on v.id = av.verein_id
    join public.ansprechperson p on p.verein_id = av.verein_id and p.ersetzt_am is null
    left join public.zusage z on z.aktion_je_verein_id = av.id and z.zeitpunkt = av.zugesagt_am
    left join public.zusage_geld_je_teilnahme g on g.zusage_id = z.id
    left join public.zusage q on q.id = z.quelle_zusage_id
    left join public.aktion qa on qa.id = q.aktion_id
    where b.zustand = 'offen'
  ), '[]'::jsonb);
end
$$;

-- Nach einer erfolgreichen Mail: "versendet", nur wenn die Zeile noch offen ist. Ergebnis: die
-- Kennungen für den Protokolleintrag, oder null, wenn sie inzwischen erledigt ist.
create or replace function intern.benachrichtigung_versendet(p_id uuid)
returns jsonb
language sql volatile
set search_path = ''
as $$
  with erledigt as (
    update public.benachrichtigung b set zustand = 'versendet', erledigt_am = clock_timestamp()
    where b.id = p_id and b.zustand = 'offen'
    returning b.id, b.aktion_je_verein_id
  )
  select jsonb_build_object('id', e.id, 'aktion_je_verein_id', e.aktion_je_verein_id, 'verein_id', av.verein_id)
  from erledigt e join public.aktion_je_verein av on av.id = e.aktion_je_verein_id
$$;

-- ---- Hüllen für betreiber_zugang ----

-- Liste für die Startseite, ohne Personendaten und ohne Änderung: nur offene Zeilen, deren Mail
-- noch passt. "wartet_auf_person": ohne aktive Ansprechperson geht sie noch nicht hinaus.
create or replace function intern.betreiber_benachrichtigungen(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'art', b.art,
      'verein', v.name,
      'aktion_id', a.id,
      'aktion', a.titel,
      'faellig_seit', b.faellig_seit,
      'wartet_auf_person', not exists (
        select 1 from public.ansprechperson p where p.verein_id = av.verein_id and p.ersetzt_am is null)
    ) order by b.faellig_seit, b.id)
    from public.benachrichtigung b
    join public.aktion_je_verein av on av.id = b.aktion_je_verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.verein v on v.id = av.verein_id
    where b.zustand = 'offen'
      and intern.benachrichtigung_passt(
        b.art, av.zugesagt_am,
        exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id), a.ende)
  ), '[]'::jsonb);
end
$$;

-- Versand, Schritt 1: offene Benachrichtigungen mit Mail-Daten, oder null ohne gültige Sitzung.
-- Kein eigener Protokolleintrag: Jede verschickte Mail bekommt ihren in Schritt 2.
create or replace function intern.betreiber_benachrichtigungen_offen(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  return intern.benachrichtigungen_offen();
end
$$;

-- Versand, Schritt 2, je erfolgreicher Mail. Ergebnis: ob die Zeile jetzt versendet ist, oder
-- null ohne gültige Sitzung. Der Protokolleintrag trägt Verein, AktionJeVerein und Benachrichtigung.
create or replace function intern.betreiber_benachrichtigung_versendet(
  p_sitzung_pruefwert text, p_adressen text[], p_id uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_erledigt jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  v_erledigt := intern.benachrichtigung_versendet(p_id);
  if v_erledigt is null then
    return jsonb_build_object('versendet', false);
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'benachrichtigt', array[
      (v_erledigt ->> 'verein_id')::uuid, (v_erledigt ->> 'aktion_je_verein_id')::uuid, p_id]);
  return jsonb_build_object('versendet', true);
end
$$;

revoke all on function intern.benachrichtigung_pruefen() from public, anon, authenticated, service_role;
revoke all on function intern.rueckzug_benachrichtigungen_schliessen() from public, anon, authenticated, service_role;
revoke all on function intern.benachrichtigung_passt(text, timestamptz, boolean, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function intern.benachrichtigungen_offen() from public, anon, authenticated, service_role;
revoke all on function intern.benachrichtigung_versendet(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_benachrichtigungen(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_benachrichtigungen_offen(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_benachrichtigung_versendet(text, text[], uuid)
  from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_benachrichtigungen(text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_benachrichtigungen_offen(text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_benachrichtigung_versendet(text, text[], uuid) to betreiber_zugang;
