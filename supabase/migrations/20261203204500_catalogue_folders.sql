-- Optional, single-level folders within Catalogue subjects. No existing content is moved.
create table if not exists public.catalogue_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid not null,
  name text not null check (name = btrim(name) and length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (id, user_id, subject_id),
  constraint catalogue_folders_subject_fk foreign key (subject_id, user_id)
    references public.catalogue_subjects(id, user_id) on delete cascade
);
create unique index if not exists catalogue_folders_owner_name_idx on public.catalogue_folders(user_id, subject_id, lower(name));
alter table public.catalogue_folders enable row level security;
drop policy if exists catalogue_folders_owner on public.catalogue_folders;
create policy catalogue_folders_owner on public.catalogue_folders for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.catalogue_folders from public, anon, authenticated;
grant select, insert, delete on public.catalogue_folders to authenticated;
grant update (name) on public.catalogue_folders to authenticated;

alter table public.catalogue_articles add column if not exists folder_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.catalogue_articles'::regclass and conname = 'catalogue_articles_folder_fk') then
    alter table public.catalogue_articles add constraint catalogue_articles_folder_fk
      foreign key (folder_id, user_id, subject_id) references public.catalogue_folders(id, user_id, subject_id)
      on delete set null (folder_id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.catalogue_articles'::regclass and conname = 'catalogue_articles_folder_subject_check') then
    alter table public.catalogue_articles add constraint catalogue_articles_folder_subject_check
      check (folder_id is null or subject_id is not null);
  end if;
end $$;
create index if not exists catalogue_articles_folder_idx on public.catalogue_articles(folder_id);
grant update (folder_id) on public.catalogue_articles to authenticated;

-- An older client can still move an article to another collection safely.
create or replace function public.catalogue_clear_changed_folder()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.subject_id is distinct from old.subject_id and new.folder_id is not distinct from old.folder_id then
    new.folder_id := null;
  end if;
  return new;
end;
$$;
revoke all on function public.catalogue_clear_changed_folder() from public, anon, authenticated;
drop trigger if exists catalogue_clear_changed_folder on public.catalogue_articles;
create trigger catalogue_clear_changed_folder before update of subject_id on public.catalogue_articles
  for each row execute function public.catalogue_clear_changed_folder();
