-- Bauschritt 4a, Pull Request D1b: Vorschau für den Sponsor (docs/plan-bauschritt-4a.md,
-- Abschnitt 5, „Vorschau für den Sponsor“).
--
-- intern.sponsor_vorschau liefert zum Link alles, was die Seite /sponsor/freigabe mit
-- Musterdaten zeigt, und den Prüfwert des Stands, den das Formular beim Freigeben mitsendet. Das
-- Ansehen verbraucht den Link nicht. Keine Vereinsnamen, keine Zahlen zu Teilnahmen, keine
-- Personendaten der Anfrage.

-- Link und QR-Code der Vorschau nutzen diese Kennung. Sie wird nie an einen Verein vergeben.
alter table public.aktion_je_verein
  add constraint aktion_je_verein_keine_musterkennung check (kennung <> 'muster-vorschau');

-- Ergebnis: null, wenn der Link nicht gilt (unbekannt, verbraucht, widerrufen, abgelaufen) oder
-- die Aktion nicht mehr im Entwurf ist. STABLE: Alle Abfragen sehen denselben Stand, Vorschau und
-- Prüfwert passen also zusammen. Ob er beim Freigeben noch gilt, prüft intern.sponsor_freigeben.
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
  if v_aktion.status <> 'entwurf' then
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
      'verlosung_an_werbung_gekoppelt', v_aktion.verlosung_an_werbung_gekoppelt),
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

revoke all on function intern.sponsor_vorschau(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function intern.sponsor_vorschau(text, integer, integer) to sponsor_zugang;
