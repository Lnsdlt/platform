-- Row Level Security für alle Tabellen (Regel 4).
--
-- Jede Tabelle: RLS an und erzwungen, keine Rechte für anon, authenticated, service_role
-- und public. Die Anwendung arbeitet nur in der Rolle fan_vorgang und nur im Verein,
-- den der Server je Transaktion setzt (intern.verein_id()).
--
-- Was über Vereine hinweg geht (Prüfwert der Adresse, Ratenbegrenzung, Löschen über alle
-- Vereine, Auskunft, Auflösen von Kennung und Token), läuft nur über benannte
-- SECURITY-DEFINER-Funktionen. Diese kommen mit den Abschnitten C bis E.

do $$
declare
  tabelle text;
begin
  foreach tabelle in array array[
    'sponsor', 'verein', 'einwilligungstext', 'aktion', 'aktion_geld_je_teilnahme',
    'aktion_je_verein', 'fan', 'teilnahme', 'adress_pruefwert', 'einwilligung_ereignis',
    'link_token', 'anfrage_zaehler', 'betrieb_einstellung'
  ] loop
    execute format('alter table public.%I enable row level security', tabelle);
    execute format('alter table public.%I force row level security', tabelle);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', tabelle);
  end loop;
end
$$;

-- Lesen: was die Aktionsseite des eigenen Vereins zeigt.

grant select on public.verein to fan_vorgang;
create policy verein_eigener on public.verein
  for select to fan_vorgang
  using (id = intern.verein_id());

grant select on public.aktion_je_verein to fan_vorgang;
create policy aktion_je_verein_eigene on public.aktion_je_verein
  for select to fan_vorgang
  using (verein_id = intern.verein_id());

grant select on public.aktion to fan_vorgang;
create policy aktion_des_vereins on public.aktion
  for select to fan_vorgang
  using (exists (
    select 1 from public.aktion_je_verein av
    where av.aktion_id = aktion.id and av.verein_id = intern.verein_id()
  ));

grant select on public.aktion_geld_je_teilnahme to fan_vorgang;
create policy geld_je_teilnahme_des_vereins on public.aktion_geld_je_teilnahme
  for select to fan_vorgang
  using (exists (
    select 1 from public.aktion_je_verein av
    where av.aktion_id = aktion_geld_je_teilnahme.aktion_id and av.verein_id = intern.verein_id()
  ));

grant select on public.sponsor to fan_vorgang;
create policy sponsor_des_vereins on public.sponsor
  for select to fan_vorgang
  using (exists (
    select 1 from public.aktion a
    join public.aktion_je_verein av on av.aktion_id = a.id
    where a.sponsor_id = sponsor.id and av.verein_id = intern.verein_id()
  ));

-- Einwilligungstexte sind öffentlich, aber nur der Anwendung lesbar. Nur in einem Vorgang.
grant select on public.einwilligungstext to fan_vorgang;
create policy einwilligungstext_im_vorgang on public.einwilligungstext
  for select to fan_vorgang
  using (intern.verein_id() is not null);

-- Schreiben: Anmeldung im eigenen Verein. Ändern und Löschen gibt es für fan_vorgang nicht.
-- Bestätigen, Abmelden und Löschen laufen über Funktionen, die mit C bis E kommen.

grant select, insert on public.fan to fan_vorgang;
create policy fan_eigener_verein on public.fan
  for all to fan_vorgang
  using (verein_id = intern.verein_id())
  with check (verein_id = intern.verein_id());

grant select, insert on public.teilnahme to fan_vorgang;
create policy teilnahme_eigener_verein on public.teilnahme
  for all to fan_vorgang
  using (verein_id = intern.verein_id())
  with check (verein_id = intern.verein_id());

grant select, insert on public.link_token to fan_vorgang;
create policy link_token_eigener_verein on public.link_token
  for all to fan_vorgang
  using (verein_id = intern.verein_id())
  with check (verein_id = intern.verein_id());

-- Einwilligungen: nur anfügen und lesen, nie ändern oder löschen.
grant select, insert on public.einwilligung_ereignis to fan_vorgang;
create policy einwilligung_ereignis_lesen on public.einwilligung_ereignis
  for select to fan_vorgang
  using (verein_id = intern.verein_id());
create policy einwilligung_ereignis_anfuegen on public.einwilligung_ereignis
  for insert to fan_vorgang
  with check (verein_id = intern.verein_id());

-- adress_pruefwert, anfrage_zaehler und betrieb_einstellung: keine Rechte und keine Regel
-- für fan_vorgang. Zugriff nur über SECURITY-DEFINER-Funktionen (Abschnitte C bis E).
