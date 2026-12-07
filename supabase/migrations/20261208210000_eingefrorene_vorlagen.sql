-- Bauschritt 4a, Pull Request D2b: eingefrorene Vorlagen (docs/plan-bauschritt-4a.md, Abschnitt 5
-- „Eingefrorene Vorlagen“ [H4]).
--
-- Nach der Freischaltung gelten für eine Aktion nur die Vorlagen, die der Sponsor freigegeben hat:
-- die freigabe_vorlage der Freigabe in aktion.sponsor_freigabe_id. Vorher gilt wie bisher die
-- höchste Version.
-- - intern.verein_material liest die Vorlagen nach der Freischaltung nur aus dieser Freigabe und
--   kennzeichnet jede Textfreigabe des Vereins mit "gilt". Eine Freigabe aus einer Vorlage gilt
--   nach der Freischaltung nur, wenn ihre Vorlage eingefroren ist. KI-Texte gibt der Sponsor
--   nicht einzeln frei, sie gelten wie bisher.
-- - intern.verein_text_freigeben nimmt nach der Freischaltung genau die eingefrorene Vorlage an,
--   auch wenn es inzwischen eine neuere gibt, und weist jede andere als "veraltet" ab.
-- Die Werbekennzeichnung wird nicht eingefroren, es gilt weiter die höchste Version.
-- Sonst unverändert gegenüber 20261207180000_rueckzug.sql.

-- Textfreigabe: Als geltend zählt nach der Freischaltung die eingefrorene Vorlage.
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
  select av.id, av.verein_id, av.zugesagt_am, a.status, a.kampagnentyp, a.ende, a.sponsor_freigabe_id into v_av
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
         case when v_av.sponsor_freigabe_id is null then
           vo.version = (select max(x.version) from public.vorlage x
                         where x.kampagnentyp = vo.kampagnentyp and x.kanal = vo.kanal and x.tonlage = vo.tonlage)
         else
           exists (select 1 from public.freigabe_vorlage fv
                   where fv.freigabe_id = v_av.sponsor_freigabe_id and fv.vorlage_id = vo.id)
         end as geltend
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

-- Material: Vorlagen und "gilt" je Freigabe nach der Freischaltung aus der Freigabe des Sponsors.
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
        -- Vor der Freischaltung: die höchste Version je Kanal und Tonlage.
        (select distinct on (vo.kanal, vo.tonlage) vo.id, vo.kanal, vo.tonlage, vo.version, vo.rahmentext
         from public.vorlage vo where vo.kampagnentyp = a.kampagnentyp and a.sponsor_freigabe_id is null
         order by vo.kanal, vo.tonlage, vo.version desc)
        union all
        -- Danach: genau die vom Sponsor freigegebenen.
        select vo.id, vo.kanal, vo.tonlage, vo.version, vo.rahmentext
        from public.freigabe_vorlage fv join public.vorlage vo on vo.id = fv.vorlage_id
        where fv.freigabe_id = a.sponsor_freigabe_id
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
        'werbekennzeichnung_version', x.werbekennzeichnung_version, 'zeitpunkt', x.zeitpunkt,
        'gilt', x.quelle <> 'vorlage' or a.sponsor_freigabe_id is null or exists (
          select 1 from public.freigabe_vorlage fv
          where fv.freigabe_id = a.sponsor_freigabe_id and fv.vorlage_id = x.vorlage_id)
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
