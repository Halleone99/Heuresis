-- User-editable display titles and folder labels, independent from file bytes.
create table public.heuresis_document_details (
  path text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 240),
  folder text not null default '' check (char_length(folder) <= 120),
  check (split_part(path, '/', 1) = user_id::text)
);
alter table public.heuresis_document_details enable row level security;
revoke all on public.heuresis_document_details from public, anon, authenticated;
grant select, insert, update on public.heuresis_document_details to authenticated;
create policy heuresis_document_details_owner on public.heuresis_document_details
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and exists (
    select 1 from storage.objects obj where obj.bucket_id = 'heuresis-catalogue-files' and obj.name = heuresis_document_details.path
  ));
create function public.heuresis_edit_saved_file(file_path text, file_title text, file_folder text)
returns void language sql security invoker set search_path = '' as $$
  insert into public.heuresis_document_details(path,user_id,title,folder)
  values (file_path,(select auth.uid()),btrim(file_title),btrim(coalesce(file_folder,'')))
  on conflict (path) do update set title=excluded.title,folder=excluded.folder;
$$;
revoke all on function public.heuresis_edit_saved_file(text,text,text) from public, anon;
grant execute on function public.heuresis_edit_saved_file(text,text,text) to authenticated;
drop function public.heuresis_catalogue_saved_files();
create function public.heuresis_catalogue_saved_files()
returns table (path text, filename text, created_at timestamptz, folder text, backed_up_at timestamptz, title text)
language sql stable security invoker set search_path = '' as $$
  select obj.name, coalesce(nullif(obj.user_metadata ->> 'filename', ''), storage.filename(obj.name)),
    obj.created_at, coalesce(detail.folder, obj.user_metadata ->> 'folder', ''), receipt.backed_up_at, detail.title
  from storage.objects obj
  left join public.heuresis_catalogue_drive_receipts receipt on receipt.path = obj.name
  left join public.heuresis_document_details detail on detail.path = obj.name
  where obj.bucket_id = 'heuresis-catalogue-files'
    and (storage.foldername(obj.name))[1] = (select auth.uid())::text;
$$;
revoke all on function public.heuresis_catalogue_saved_files() from public, anon;
grant execute on function public.heuresis_catalogue_saved_files() to authenticated;

-- Persist even empty folders; existing file labels remain visible.
create table public.heuresis_document_folders (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120 and name <> '__unfiled__'),
  primary key(user_id,name)
);
alter table public.heuresis_document_folders enable row level security;
revoke all on public.heuresis_document_folders from public, anon, authenticated;
grant select,insert,update on public.heuresis_document_folders to authenticated;
create policy heuresis_document_folders_owner on public.heuresis_document_folders
for all to authenticated using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
