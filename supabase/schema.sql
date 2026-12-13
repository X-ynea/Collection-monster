-- ════════════════════════════════════════════════════════════════
--  Collection Monster : schéma Supabase
--  À coller dans Supabase → SQL Editor → New query → Run.
--  Le script peut être relancé sans risque.
-- ════════════════════════════════════════════════════════════════

-- 1. Table des canettes ------------------------------------------------
create table if not exists public.cans (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  series      text not null default 'Original' check (char_length(series) between 1 and 60),
  rating      smallint not null default 0 check (rating between 0 and 5),
  notes       text check (char_length(notes) <= 1000),
  image_url   text,
  image_path  text,               -- chemin du fichier dans le bucket "cans"
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Colonnes ajoutées par la v2 (scan du code-barres, photos Open Food Facts)
alter table public.cans add column if not exists barcode text check (barcode ~ '^[0-9]{6,14}$');
alter table public.cans add column if not exists alt_version boolean not null default false;
alter table public.cans add column if not exists image_source text check (image_source in ('off', 'perso'));

create index if not exists cans_barcode_idx on public.cans (barcode);
create index if not exists cans_series_idx on public.cans (series);
create index if not exists cans_created_idx on public.cans (created_at desc);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists cans_touch on public.cans;
create trigger cans_touch before update on public.cans
  for each row execute function public.touch_updated_at();

-- Droits d'accès à la table via l'API (les projets Supabase récents ne les
-- donnent plus automatiquement). Les règles RLS ci-dessous filtrent ensuite
-- ce que chacun peut réellement lire ou modifier.
grant usage on schema public to anon, authenticated;
grant select on public.cans to anon, authenticated;
grant insert, update, delete on public.cans to authenticated;

-- 2. Sécurité (RLS) ----------------------------------------------------
--  • Tout le monde peut VOIR la collection (pour pouvoir la partager).
--  • Seul le propriétaire connecté peut ajouter / modifier / supprimer.
alter table public.cans enable row level security;

drop policy if exists "cans: lecture publique" on public.cans;
create policy "cans: lecture publique" on public.cans
  for select using (true);

drop policy if exists "cans: ajout par le propriétaire" on public.cans;
create policy "cans: ajout par le propriétaire" on public.cans
  for insert to authenticated with check (owner = auth.uid());

drop policy if exists "cans: modification par le propriétaire" on public.cans;
create policy "cans: modification par le propriétaire" on public.cans
  for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "cans: suppression par le propriétaire" on public.cans;
create policy "cans: suppression par le propriétaire" on public.cans
  for delete to authenticated using (owner = auth.uid());

-- 3. Stockage des photos -----------------------------------------------
--  Bucket public : les photos sont lisibles via leur URL.
--  Chaque utilisateur n'écrit que dans son dossier "<son id>/...".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cans', 'cans', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true;

drop policy if exists "cans photos: ajout" on storage.objects;
create policy "cans photos: ajout" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cans' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "cans photos: modification" on storage.objects;
create policy "cans photos: modification" on storage.objects
  for update to authenticated
  using (bucket_id = 'cans' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "cans photos: suppression" on storage.objects;
create policy "cans photos: suppression" on storage.objects
  for delete to authenticated
  using (bucket_id = 'cans' and (storage.foldername(name))[1] = auth.uid()::text);

-- (la suppression d'un fichier via l'API demande aussi le droit de lecture)
drop policy if exists "cans photos: lecture propriétaire" on storage.objects;
create policy "cans photos: lecture propriétaire" on storage.objects
  for select to authenticated
  using (bucket_id = 'cans' and (storage.foldername(name))[1] = auth.uid()::text);
