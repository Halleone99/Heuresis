-- Folder presentation only. Existing identities, contents and ownership remain unchanged.
alter table public.catalogue_folders
  add column if not exists illustration jsonb,
  add column if not exists symbol text check (symbol is null or char_length(symbol) <= 24);
grant update (illustration, symbol) on public.catalogue_folders to authenticated;
