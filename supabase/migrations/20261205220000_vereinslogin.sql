-- Bauschritt 3, Abschnitt A2: Login der Vereine per Link aus einer Mail
-- (docs/plan-bauschritt-3.md, Abschnitte 1, 2 und 8).
--
-- Alles läuft über SECURITY-DEFINER-Funktionen in intern. verein_zugang darf nur die hier
-- einzeln freigegebenen Funktionen ausführen und hat weiter kein Recht an einer Tabelle.

-- Datenschutzhinweis für die Ansprechperson (Plan, Abschnitt 8). Versioniert und unveränderlich
-- wie einwilligungstext. Es gilt die höchste Version.
create table public.datenschutzhinweis_verein (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique check (version > 0),
  text text not null check (length(text) > 0),
  pruefsumme text not null generated always as (encode(extensions.digest(text, 'sha256'), 'hex')) stored,
  erstellt_am timestamptz not null default now()
);

create or replace function intern.sperre_datenschutzhinweis_verein() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Datenschutzhinweise sind unveränderlich. Eine Änderung ist eine neue Version.'
    using errcode = 'restrict_violation';
end
$$;

revoke all on function intern.sperre_datenschutzhinweis_verein() from public, anon, authenticated, service_role;

create trigger datenschutzhinweis_verein_unveraenderlich
  before update or delete on public.datenschutzhinweis_verein
  for each row execute function intern.sperre_datenschutzhinweis_verein();

create trigger datenschutzhinweis_verein_nicht_leeren
  before truncate on public.datenschutzhinweis_verein
  for each statement execute function intern.sperre_datenschutzhinweis_verein();

alter table public.datenschutzhinweis_verein enable row level security;
alter table public.datenschutzhinweis_verein force row level security;
revoke all on table public.datenschutzhinweis_verein from public, anon, authenticated, service_role;

-- Erste Version. Gilt als Entwurf, bis der Anwalt ihn in Schritt 5 freigibt. Fristen nennt der
-- Text nicht als Zahl, weil sie Betriebseinstellungen sind.
insert into public.datenschutzhinweis_verein (version, text) values (1,
'ENTWURF, nicht rechtsgeprüft.

Datenschutzhinweis für die Ansprechperson des Vereins

Hometurf speichert zu dir als Ansprechperson deines Vereins: Vorname, Nachname und E-Mail-Adresse, außerdem wann Anmelde-Links erzeugt und eingelöst wurden und wann Sitzungen begonnen und geendet haben. Später kommen hinzu, was du für deinen Verein erledigst: Zusagen, Freigaben von Texten, hochgeladene Wappen und gesetzte Farben.

Zweck: Zugang deines Vereins zur Plattform und Nachweis, wer für den Verein zugesagt und freigegeben hat.

Mails gehen nur an deine gespeicherte Adresse. Sponsoren und andere Vereine sehen deine Daten nicht.

Wirst du als Ansprechperson ersetzt, enden deine Sitzungen sofort. Name und E-Mail-Adresse werden nach einer Frist entfernt. Zusagen und Freigaben bleiben als Nachweis ohne Name und Adresse erhalten.

Was zu dir gespeichert ist, siehst du im Bereich deines Vereins. Für Löschung oder Auskunft ohne Zugang schreibst du an Hometurf.');

-- Links und Sitzungen: Nur das Verbrauchen eines Links und das Beenden einer Sitzung ändern eine
-- Zeile, und zwar genau einmal von leer auf einen Wert. Alles andere steht fest. So lässt sich ein
-- verbrauchter Link nicht wieder öffnen und eine beendete Sitzung nicht wieder beleben.
create or replace function intern.sperre_verein_link() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.pruefwert <> old.pruefwert or new.zweck <> old.zweck
     or new.ansprechperson_id <> old.ansprechperson_id or new.verein_id <> old.verein_id
     or new.erstellt_am <> old.erstellt_am or new.gueltig_bis <> old.gueltig_bis
     or (old.verbraucht_am is not null and new.verbraucht_am is distinct from old.verbraucht_am) then
    raise exception 'Ein Link ändert sich nur einmal: beim Verbrauchen.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create or replace function intern.sperre_verein_sitzung() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.pruefwert <> old.pruefwert
     or new.ansprechperson_id <> old.ansprechperson_id or new.verein_id <> old.verein_id
     or new.erstellt_am <> old.erstellt_am or new.laeuft_ab <> old.laeuft_ab
     or (old.beendet_am is not null and new.beendet_am is distinct from old.beendet_am) then
    raise exception 'Eine Sitzung ändert sich nur einmal: beim Beenden.' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

revoke all on function intern.sperre_verein_link() from public, anon, authenticated, service_role;
revoke all on function intern.sperre_verein_sitzung() from public, anon, authenticated, service_role;

create trigger verein_link_sperre
  before update on public.verein_link
  for each row execute function intern.sperre_verein_link();

create trigger verein_sitzung_sperre
  before update on public.verein_sitzung
  for each row execute function intern.sperre_verein_sitzung();

-- Ersetzen liegt nie vor der Anlage (Hinweis aus der Prüfung von A1).
alter table public.ansprechperson
  add constraint ansprechperson_ersetzt_nach_anlage check (ersetzt_am is null or ersetzt_am >= erstellt_am);

-- Eigene Arten der Ratenbegrenzung für den Login der Vereine (Plan, Abschnitt 1). So sperren
-- Fan-Anmeldungen im selben WLAN nie den Login des Vereins und umgekehrt.
alter table public.anfrage_zaehler drop constraint anfrage_zaehler_art_check;
alter table public.anfrage_zaehler add constraint anfrage_zaehler_art_check
  check (art in ('adresse', 'ip', 'verein_login_adresse', 'verein_login_ip'));

create or replace function intern.rate_zaehlen(p_art text, p_schluessel text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.betrieb_einstellung%rowtype;
  v_fenster timestamptz;
  v_anzahl integer;
begin
  select b.* into v_b from public.betrieb_einstellung b;
  if not found then
    return false;
  end if;
  v_fenster := to_timestamp(
    floor(extract(epoch from now()) / (v_b.raten_fenster_minuten * 60)) * (v_b.raten_fenster_minuten * 60)
  );
  insert into public.anfrage_zaehler as z (art, schluessel, fenster_beginn, anzahl)
    values (p_art, p_schluessel, v_fenster, 1)
    on conflict (art, schluessel, fenster_beginn) do update set anzahl = z.anzahl + 1
    returning z.anzahl into v_anzahl;
  return v_anzahl <= case p_art
    when 'adresse' then v_b.raten_mails_je_adresse
    when 'ip' then v_b.raten_anmeldungen_je_ip
    when 'verein_login_adresse' then v_b.raten_verein_login_je_adresse
    when 'verein_login_ip' then v_b.raten_verein_login_je_ip
  end;
end
$$;

-- Login anfordern (Plan, Abschnitt 1). Sucht exakt, nur ohne Groß- und Kleinschreibung, unter
-- den aktiven Ansprechpersonen. Sperrt zuerst die Person und legt dann den Link an. Ergebnis:
-- die gespeicherte Adresse, an die der Link geht, mit seiner Gültigkeit, oder keine Zeile. Die
-- Antwort an den Browser hängt nie davon ab, sie ist immer gleich.
create or replace function intern.verein_login_anfordern(p_mail text, p_link_pruefwert text)
returns table (email text, gueltig_minuten integer)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_minuten integer;
  v_person public.ansprechperson%rowtype;
begin
  if p_mail is null or p_link_pruefwert is null or p_link_pruefwert !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select b.verein_login_gueltig_minuten into v_minuten from public.betrieb_einstellung b;
  if not found then
    return;
  end if;
  -- Unter der Sperre wird die Bedingung neu geprüft. Eine gerade ersetzte Person bekommt so
  -- keinen Link mehr.
  select a.* into v_person from public.ansprechperson a
    where lower(a.email) = lower(p_mail) and a.ersetzt_am is null
    for share;
  if not found then
    return;
  end if;
  insert into public.verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
    values (p_link_pruefwert, 'login', v_person.id, v_person.verein_id,
            now() + make_interval(mins => v_minuten));
  email := v_person.email;
  gueltig_minuten := v_minuten;
  return next;
end
$$;

-- Link einlösen (Plan, Abschnitt 1). Ein Link gilt genau einmal, auch bei gleichzeitigem
-- Einlösen. Sperrreihenfolge: zuerst die Ansprechperson, dann der Link. Ergebnis: Ablauf der
-- neuen Sitzung oder null.
create or replace function intern.verein_link_einloesen(p_link_pruefwert text, p_sitzung_pruefwert text)
returns timestamptz
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_tage integer;
  v_link public.verein_link%rowtype;
  v_ablauf timestamptz;
begin
  if p_link_pruefwert is null or p_link_pruefwert !~ '^[0-9a-f]{64}$'
     or p_sitzung_pruefwert is null or p_sitzung_pruefwert !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select b.verein_sitzung_tage into v_tage from public.betrieb_einstellung b;
  if not found then
    return null;
  end if;
  select l.* into v_link from public.verein_link l where l.pruefwert = p_link_pruefwert;
  if not found then
    return null;
  end if;
  perform 1 from public.ansprechperson a
    where a.id = v_link.ansprechperson_id and a.verein_id = v_link.verein_id and a.ersetzt_am is null
    for share;
  if not found then
    return null;
  end if;
  -- Erst unter der Sperre des Links zählt, ob er noch offen ist. Ein zweites, gleichzeitiges
  -- Einlösen wartet hier und sieht danach den Verbrauch.
  select l.* into v_link from public.verein_link l where l.id = v_link.id for update;
  if v_link.verbraucht_am is not null or v_link.gueltig_bis <= now() then
    return null;
  end if;
  update public.verein_link l set verbraucht_am = now() where l.id = v_link.id;
  v_ablauf := now() + make_interval(days => v_tage);
  insert into public.verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (p_sitzung_pruefwert, v_link.ansprechperson_id, v_link.verein_id, v_ablauf);
  return v_ablauf;
end
$$;

-- Gültige Sitzung: nicht beendet, nicht abgelaufen, und ihre Ansprechperson ist noch aktiv.
-- Grundlage jeder Funktion nach der Anmeldung. Den Verein bestimmt nie eine Eingabe, sondern
-- nur die Sitzung. Kein SECURITY DEFINER und für niemanden freigegeben: Sie läuft nur innerhalb
-- der Funktionen des Vereinszugangs.
create or replace function intern.verein_sitzung_gueltig(p_sitzung_pruefwert text)
returns table (sitzung_id uuid, verein_id uuid, ansprechperson_id uuid, laeuft_ab timestamptz)
language sql stable
set search_path = ''
as $$
  select s.id, s.verein_id, s.ansprechperson_id, s.laeuft_ab
  from public.verein_sitzung s
  join public.ansprechperson a on a.id = s.ansprechperson_id and a.verein_id = s.verein_id
  where s.pruefwert = p_sitzung_pruefwert
    and s.beendet_am is null
    and s.laeuft_ab > now()
    and a.ersetzt_am is null
$$;

-- Startseite des Bereichs /verein: eigener Verein, eigene Ansprechperson, Ablauf der Sitzung und
-- der geltende Datenschutzhinweis. Keine Daten von Fans (Regel 7, V6). Null ohne gültige Sitzung.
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
    )
  )
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g
  join public.verein v on v.id = g.verein_id
  join public.ansprechperson a on a.id = g.ansprechperson_id and a.verein_id = g.verein_id
$$;

-- Abmelden: beendet genau diese Sitzung sofort. Ergebnis: ob eine offene Sitzung beendet wurde.
create or replace function intern.verein_abmelden(p_sitzung_pruefwert text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  update public.verein_sitzung s set beendet_am = now()
    where s.pruefwert = p_sitzung_pruefwert and s.beendet_am is null;
  return found;
end
$$;

revoke all on function intern.verein_login_anfordern(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_link_einloesen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_sitzung_gueltig(text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_bereich(text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_abmelden(text) from public, anon, authenticated, service_role;

-- Einzeln freigegeben, nur für verein_zugang. rate_zaehlen und formular_zeiten aus Schritt 2
-- teilen beide Rollen: Ratenbegrenzung und Formularmarke der Seite /verein/anmelden.
grant execute on function intern.verein_login_anfordern(text, text) to verein_zugang;
grant execute on function intern.verein_link_einloesen(text, text) to verein_zugang;
grant execute on function intern.verein_bereich(text) to verein_zugang;
grant execute on function intern.verein_abmelden(text) to verein_zugang;
grant execute on function intern.rate_zaehlen(text, text) to verein_zugang;
grant execute on function intern.formular_zeiten() to verein_zugang;
