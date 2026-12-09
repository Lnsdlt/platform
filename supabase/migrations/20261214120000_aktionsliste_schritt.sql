-- Daten für die Spalte „Nächster Schritt“ der Aktionsliste und die Sponsorenliste (Entwurf BV5,
-- docs/plan-designsystem.md, PR 9). Keine Personendaten.
--
-- intern.betreiber_aktionen liefert je Aktion zusätzlich:
--   einfrieren_ab       ab wann Einfrieren geht (wie intern.einfrieren_ab)
--   abgerechnet         ob es eine Abrechnung gibt
--   offene_auszahlungen Zahl der Vereine mit offenem Betrag nach der Abrechnung (wie die Startseite)
-- Den Freigabe-Stand der Entwürfe liefert intern.betreiber_entwuerfe (PR 6).
--
-- intern.betreiber_auswahl liefert je Sponsor zusätzlich "gesperrt": Umbenennen geht nicht,
-- solange eine freigeschaltete Aktion an ihm hängt (Regel aus intern.betreiber_sponsor_speichern).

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
        'vereine', (select count(*) from public.aktion_je_verein av where av.aktion_id = a.id),
        'einfrieren_ab', intern.einfrieren_ab(a.id),
        'abgerechnet', exists (select 1 from public.abrechnung r where r.aktion_id = a.id),
        'offene_auszahlungen', (
          select count(*)::integer
          from public.abrechnung r
          join public.abrechnung_verein rv on rv.abrechnung_id = r.id
          cross join lateral intern.auszahlung_summen(rv.id) x
          where r.aktion_id = a.id and x.offen_cent <> 0)
      ) order by a.beginn desc, a.id)
      from public.aktion a join public.sponsor s on s.id = a.sponsor_id
    ), '[]'::jsonb)
  ) || intern.betreiber_auswahl();
end
$$;

create or replace function intern.betreiber_auswahl()
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'sponsoren', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name,
        'gesperrt', exists (
          select 1 from public.aktion a where a.sponsor_id = s.id and a.status = 'freigeschaltet')
      ) order by s.name, s.id)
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
