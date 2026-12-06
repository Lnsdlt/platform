-- Bauschritt 3, Abschnitt E: KI-Textvorschläge (docs/plan-bauschritt-3.md, Abschnitte 2, 5 und 6).
--
-- Die KI formuliert nur einen Rahmen mit Platzhaltern. Die Fakten setzt immer der Code ein. Ein
-- Aufruf wird in einer kurzen Transaktion gezählt und als "laeuft" reserviert; der Aufruf selbst
-- läuft außerhalb jeder Transaktion. Gesperrt wird dabei nur die Zeile in aktion_je_verein mit
-- FOR NO KEY UPDATE: Anmeldungen der Fans nehmen dort nur KEY SHARE und warten nie.
-- In ki_aufruf stehen weder Prompt noch Antwort, nur das Ergebnis für die Begrenzung.

-- Höchstzahl der KI-Aufrufe je Verein und Aktion (H4) und Höchstdauer eines Aufrufs. Der
-- vorläufige Standardwert gilt nur für die bestehende Zeile und wird sofort entfernt.
alter table public.betrieb_einstellung
  add column ki_aufrufe_je_verein_aktion integer not null default 10 check (ki_aufrufe_je_verein_aktion >= 0),
  add column ki_hoechstdauer_sekunden integer not null default 60 check (ki_hoechstdauer_sekunden between 1 and 600);
alter table public.betrieb_einstellung
  alter column ki_aufrufe_je_verein_aktion drop default,
  alter column ki_hoechstdauer_sekunden drop default;

-- Quelle "ki" für Textvorschläge: mit Modell, Zeitpunkt und Prüfergebnis. Ein KI-Vorschlag wird
-- nur gespeichert, wenn er die Prüfung bestanden hat; abgelehnte Antworten speichert niemand.
alter table public.textvorschlag drop constraint textvorschlag_quelle_check;
alter table public.textvorschlag
  add constraint textvorschlag_quelle_check check (quelle in ('vorlage', 'ki')),
  add column ki_modell text check (ki_modell is null or length(ki_modell) between 1 and 200),
  add column ki_zeitpunkt timestamptz,
  add column pruefergebnis text check (pruefergebnis is null or pruefergebnis = 'bestanden'),
  add constraint textvorschlag_ki_check check (
    (quelle = 'ki') = (ki_modell is not null and ki_zeitpunkt is not null and pruefergebnis is not null)
  );

-- Zählung und Reservierung der KI-Aufrufe (Abschnitt 6). Ohne Prompt und Antwort.
create table public.ki_aufruf (
  id uuid primary key default gen_random_uuid(),
  aktion_je_verein_id uuid not null,
  verein_id uuid not null,
  kanal text not null check (kanal in ('whatsapp', 'instagram', 'aushang')),
  tonlage text not null check (tonlage in ('locker', 'sachlich')),
  zeitpunkt timestamptz not null default now(),
  ergebnis text not null default 'laeuft' check (ergebnis in ('laeuft', 'ok', 'abgelehnt', 'fehler')),
  beendet_am timestamptz,
  check ((ergebnis = 'laeuft') = (beendet_am is null)),
  foreign key (aktion_je_verein_id, verein_id) references public.aktion_je_verein (id, verein_id)
);
create index ki_aufruf_aktion on public.ki_aufruf (aktion_je_verein_id);

alter table public.ki_aufruf enable row level security;
alter table public.ki_aufruf force row level security;
revoke all on public.ki_aufruf from public, anon, authenticated, service_role;

-- Ein Aufruf wird nur angelegt und wechselt genau einmal von "laeuft" auf einen Endwert. Nach
-- der Höchstdauer ist nur noch "fehler" erlaubt. Löschen und Leeren sind gesperrt.
create or replace function intern.pruefe_ki_aufruf() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_dauer integer;
begin
  if tg_op = 'INSERT' then
    if new.ergebnis <> 'laeuft' or new.beendet_am is not null then
      raise exception 'Ein KI-Aufruf beginnt immer mit "laeuft".' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if tg_op <> 'UPDATE' then
    raise exception 'KI-Aufrufe werden nicht gelöscht.' using errcode = 'restrict_violation';
  end if;
  if old.ergebnis <> 'laeuft' or new.ergebnis = 'laeuft'
     or new.id <> old.id or new.aktion_je_verein_id <> old.aktion_je_verein_id
     or new.verein_id <> old.verein_id or new.zeitpunkt <> old.zeitpunkt
     or new.kanal <> old.kanal or new.tonlage <> old.tonlage then
    raise exception 'Ein KI-Aufruf wechselt nur einmal von "laeuft" auf einen Endwert.'
      using errcode = 'restrict_violation';
  end if;
  select b.ki_hoechstdauer_sekunden into v_dauer from public.betrieb_einstellung b;
  if v_dauer is null then
    raise exception 'Die Betriebseinstellung fehlt.' using errcode = 'no_data_found';
  end if;
  if new.ergebnis <> 'fehler' and now() > old.zeitpunkt + make_interval(secs => v_dauer) then
    raise exception 'Nach der Höchstdauer gilt ein KI-Aufruf als Fehler.' using errcode = 'restrict_violation';
  end if;
  new.beendet_am := now();
  return new;
end
$$;

create trigger ki_aufruf_pruefen
  before insert or update or delete on public.ki_aufruf
  for each row execute function intern.pruefe_ki_aufruf();
create trigger ki_aufruf_nicht_leeren
  before truncate on public.ki_aufruf
  for each statement execute function intern.pruefe_ki_aufruf();

-- Gemeinsame Prüfung: Aktion des Vereins der Sitzung, nicht beendet, gültige oder vorgemerkte
-- Zusage. Ergebnis: null, wenn alles passt, sonst 'ungueltig', 'beendet' oder 'keine_zusage'.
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

-- Zählt und reserviert einen KI-Aufruf für einen Kanal und eine Tonlage. Ergebnis: {"ergebnis": "reserviert", "aufruf": id,
-- "kampagnentyp": …, "hoechstdauer_sekunden": …} oder
-- {"ergebnis": "begrenzt" | "keine_zusage" | "beendet" | "ungueltig"}. Es zählen alle Aufrufe,
-- auch abgelehnte und fehlerhafte (H4).
create or replace function intern.verein_ki_reservieren(
  p_sitzung_pruefwert text, p_aktion_je_verein_id uuid, p_kanal text, p_tonlage text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s record;
  v_grund text;
  v_grenze integer;
  v_dauer integer;
  v_anzahl integer;
  v_id uuid;
begin
  if p_kanal is null or p_kanal not in ('whatsapp', 'instagram', 'aushang')
     or p_tonlage is null or p_tonlage not in ('locker', 'sachlich') then
    return jsonb_build_object('ergebnis', 'ungueltig');
  end if;
  select g.verein_id into v_s from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g;
  if not found then
    return jsonb_build_object('ergebnis', 'ungueltig');
  end if;
  -- Nur diese Zeile, nur NO KEY UPDATE: Anmeldungen (KEY SHARE über den Fremdschlüssel) warten nicht.
  perform 1 from public.aktion_je_verein av
    where av.id = p_aktion_je_verein_id and av.verein_id = v_s.verein_id
    for no key update;
  v_grund := intern.verein_aktion_offen(v_s.verein_id, p_aktion_je_verein_id);
  if v_grund is not null then
    return jsonb_build_object('ergebnis', v_grund);
  end if;
  select b.ki_aufrufe_je_verein_aktion, b.ki_hoechstdauer_sekunden into v_grenze, v_dauer
    from public.betrieb_einstellung b;
  if v_grenze is null then
    raise exception 'Die Betriebseinstellung fehlt.' using errcode = 'no_data_found';
  end if;
  select count(*) into v_anzahl from public.ki_aufruf k
    where k.aktion_je_verein_id = p_aktion_je_verein_id and k.verein_id = v_s.verein_id;
  if v_anzahl >= v_grenze then
    return jsonb_build_object('ergebnis', 'begrenzt');
  end if;
  insert into public.ki_aufruf (aktion_je_verein_id, verein_id, kanal, tonlage)
    values (p_aktion_je_verein_id, v_s.verein_id, p_kanal, p_tonlage) returning id into v_id;
  return jsonb_build_object(
    'ergebnis', 'reserviert', 'aufruf', v_id, 'hoechstdauer_sekunden', v_dauer,
    'kampagnentyp', (select a.kampagnentyp from public.aktion_je_verein av
                     join public.aktion a on a.id = av.aktion_id where av.id = p_aktion_je_verein_id)
  );
end
$$;

-- Trägt das Ergebnis eines reservierten Aufrufs ein. Bei 'ok' wird der geprüfte Rahmentext als
-- Textvorschlag für Kanal und Tonlage der Reservierung gespeichert. Nach der Höchstdauer wird nichts mehr gespeichert: der Aufruf wird
-- 'fehler'. Ergebnis: 'gespeichert', 'eingetragen' (abgelehnt oder fehler), 'abgelaufen' oder
-- 'ungueltig'.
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
  select k.* into v_k from public.ki_aufruf k
    where k.id = p_aufruf and k.verein_id = v_s.verein_id
    for update;
  if not found or v_k.ergebnis <> 'laeuft' then
    return 'ungueltig';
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

-- Freigabe eines KI-Vorschlags. Gleiche Regeln wie intern.verein_text_freigeben. Ergebnis:
-- 'freigegeben', 'unveraendert', 'veraltet', 'keine_zusage', 'beendet' oder 'ungueltig'.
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

-- Material, ergänzt um KI-Vorschläge, Zahl der Aufrufe und die Kennung des freigegebenen
-- Vorschlags. Sonst unverändert aus der Migration material.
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

revoke all on function intern.pruefe_ki_aufruf() from public, anon, authenticated, service_role;
revoke all on function intern.verein_aktion_offen(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function intern.verein_ki_reservieren(text, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function intern.verein_ki_abschliessen(text, uuid, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.verein_ki_text_freigeben(text, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
revoke all on function intern.verein_material(text, uuid) from public, anon, authenticated, service_role;

grant execute on function intern.verein_ki_reservieren(text, uuid, text, text) to verein_zugang;
grant execute on function intern.verein_ki_abschliessen(text, uuid, text, text, text) to verein_zugang;
grant execute on function intern.verein_ki_text_freigeben(text, uuid, uuid, integer) to verein_zugang;
grant execute on function intern.verein_material(text, uuid) to verein_zugang;
