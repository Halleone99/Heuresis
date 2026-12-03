insert into storage.buckets (id, name, public, file_size_limit)
values ('heuresis-catalogue-files', 'heuresis-catalogue-files', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy heuresis_catalogue_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'heuresis-catalogue-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy heuresis_catalogue_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'heuresis-catalogue-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy heuresis_catalogue_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'heuresis-catalogue-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Storage's list endpoint omits user_metadata. Read the original filename
-- under the caller's existing Storage policies, with no second write at upload.
create function public.heuresis_catalogue_saved_files()
returns table (path text, filename text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select obj.name, coalesce(nullif(obj.user_metadata ->> 'filename', ''), storage.filename(obj.name)), obj.created_at
  from storage.objects as obj
  where obj.bucket_id = 'heuresis-catalogue-files'
    and (storage.foldername(obj.name))[1] = (select auth.uid())::text;
$$;

revoke all on function public.heuresis_catalogue_saved_files() from public, anon;
grant execute on function public.heuresis_catalogue_saved_files() to authenticated;
