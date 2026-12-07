-- Bauschritt 4b, Zeile A: Überblick während der Laufzeit (docs/plan-bauschritt-4b.md, Abschnitt 3).
--
-- Eine Definition der zählenden Teilnahmen (Regel 10): intern.zaehlende_teilnahme_ids liefert die
-- Menge, intern.zaehlende_teilnahmen ist count(*) darüber. Abrechnung, Lostopf und Überblick
-- nutzen später dieselbe Menge. Kein eigenes Zählfeld.

create or replace function intern.zaehlende_teilnahme_ids(p_aktion_je_verein_id uuid)
returns table (id uuid)
language sql stable
set search_path = ''
as $$
  select t.id
  from public.aktion_je_verein av
  join public.aktion a on a.id = av.aktion_id
  join public.teilnahme t on t.aktion_je_verein_id = av.id and t.verein_id = av.verein_id
  where av.id = p_aktion_je_verein_id
    and t.bestaetigt_am is not null
    and t.bestaetigt_am >= a.beginn
    and t.bestaetigt_am < a.ende + make_interval(hours => a.nachfrist_stunden)
$$;

revoke all on function intern.zaehlende_teilnahme_ids(uuid) from public, anon, authenticated, service_role;

create or replace function intern.zaehlende_teilnahmen(p_aktion_je_verein_id uuid)
returns integer
language sql stable
set search_path = ''
as $$
  select count(*)::integer from intern.zaehlende_teilnahme_ids(p_aktion_je_verein_id)
$$;

-- Aktion im Betreiberbereich: je Verein zusätzlich Teilnahmen der letzten 7 Tage und Zeitpunkt der
-- letzten zählenden Teilnahme. Sonst unverändert gegenüber 20261207210000_aktion_betrieb.sql; die
-- Rechte bleiben.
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
        'teilnahmen', z.n,
        'teilnahmen_7_tage', z.sieben,
        'letzte_teilnahme', z.letzte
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

-- Startseite: dazu die freigeschalteten Aktionen. Sonst unverändert gegenüber
-- 20261208240000_fristen_lauf.sql; die Rechte bleiben.
create or replace function intern.betreiber_startseite(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_id uuid := intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false);
begin
  if v_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'mail', (select b.mail from public.betreiber b where b.id = v_id),
    'sitzung_laeuft_ab', (select s.laeuft_ab from public.betreiber_sitzung s where s.pruefwert = p_sitzung_pruefwert),
    'ereignisse', coalesce((
      select jsonb_agg(jsonb_build_object(
        'zeitpunkt', p.zeitpunkt, 'handlung', p.handlung, 'betreiber_id', p.betreiber_id, 'objekte', p.objekte)
        order by p.zeitpunkt desc)
      from (
        select * from public.betreiber_protokoll p
        where p.handlung in ('angemeldet', 'totp_eingerichtet', 'entfernt', 'zurueckgesetzt', 'gesperrt_fehlversuche')
        order by p.zeitpunkt desc limit 10
      ) p), '[]'::jsonb),
    'einstellungen', (select to_jsonb(b) - 'id' from public.betrieb_einstellung b),
    'letzter_fristenlauf', (select max(l.zeitpunkt) from public.fristen_lauf l),
    -- Überblick (Plan 4b, Abschnitt 3): freigeschaltete Aktionen mit den zählenden Teilnahmen je
    -- Verein. Betrag und nächste Frist rechnet die Anwendung. Keine Personendaten.
    'aktionen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'titel', a.titel, 'kampagnentyp', a.kampagnentyp,
        'beginn', a.beginn, 'ende', a.ende, 'nachfrist_stunden', a.nachfrist_stunden,
        'pruef_frist_tage', a.pruef_frist_tage,
        'betrag_cent', g.betrag_cent, 'obergrenze_cent', g.obergrenze_cent,
        'teilnahmen', coalesce((
          select jsonb_agg(intern.zaehlende_teilnahmen(av.id) order by av.id)
          from public.aktion_je_verein av where av.aktion_id = a.id), '[]'::jsonb)
      ) order by a.ende, a.id)
      from public.aktion a
      left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
      where a.status = 'freigeschaltet'
    ), '[]'::jsonb)
  );
end
$$;
