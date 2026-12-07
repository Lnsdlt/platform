-- Plan Bauschritt 5, 5-E: Die Datenschutzerklärung zeigt die vorhandenen Hinweise für Fans,
-- Vereine und Sponsoren, jeweils die neueste Version, statt sie doppelt zu schreiben. Die Texte
-- enthalten keine Personendaten. Nur lesend, über eine Funktion: fan_vorgang bekommt kein Recht an
-- den Tabellen.

create or replace function intern.datenschutzhinweise()
returns table (art text, version integer, text text)
language sql stable security definer
set search_path = ''
as $$
  select 'fan', t.version, t.text
  from (select e.version, e.text from public.einwilligungstext e
        where e.art = 'datenschutz' order by e.version desc limit 1) t
  union all
  select 'verein', h.version, h.text
  from (select d.version, d.text from public.datenschutzhinweis_verein d order by d.version desc limit 1) h
  union all
  select 'sponsor', h.version, h.text
  from (select d.version, d.text from public.datenschutzhinweis_sponsor d order by d.version desc limit 1) h
$$;

revoke all on function intern.datenschutzhinweise() from public, anon, authenticated, service_role;
grant execute on function intern.datenschutzhinweise() to fan_vorgang;
