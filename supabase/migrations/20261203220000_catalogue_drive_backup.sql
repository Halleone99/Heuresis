-- One-way archive receipts. Only the server can confirm a backup.
create table public.heuresis_catalogue_drive_receipts (
  path text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  drive_id text not null unique,
  backed_up_at timestamptz,
  constraint heuresis_drive_owner_path check (split_part(path, '/', 1) = user_id::text)
);
alter table public.heuresis_catalogue_drive_receipts enable row level security;
revoke all on public.heuresis_catalogue_drive_receipts from public, anon, authenticated;
grant select on public.heuresis_catalogue_drive_receipts to authenticated;
grant select, insert, update on public.heuresis_catalogue_drive_receipts to service_role;
create policy heuresis_drive_receipts_read on public.heuresis_catalogue_drive_receipts
  for select to authenticated using ((select auth.uid()) = user_id);

-- Keep the existing private bucket and original file paths.
drop function public.heuresis_catalogue_saved_files();
create function public.heuresis_catalogue_saved_files()
returns table (path text, filename text, created_at timestamptz, folder text, backed_up_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select obj.name, coalesce(nullif(obj.user_metadata ->> 'filename', ''), storage.filename(obj.name)),
    obj.created_at, coalesce(obj.user_metadata ->> 'folder', ''), receipt.backed_up_at
  from storage.objects obj
  left join public.heuresis_catalogue_drive_receipts receipt on receipt.path = obj.name
  where obj.bucket_id = 'heuresis-catalogue-files'
    and (storage.foldername(obj.name))[1] = (select auth.uid())::text;
$$;
revoke all on function public.heuresis_catalogue_saved_files() from public, anon;
grant execute on function public.heuresis_catalogue_saved_files() to authenticated;
