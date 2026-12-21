-- The Personal OS tables that Heuresis reads, writes and backs up, as they are in the shared
-- database (their migrations live in the Personal OS repository). Local tests only: applied to
-- the databases of the backup and large-library suites, over the simpler stand-ins of the stub.
drop table if exists public.knowledge_entries;
create table public.language_lessons (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, title text);
create table public.capture_sets (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, title text);
create table public.knowledge_entries (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('definition','pair','note')), front text not null check (length(btrim(front)) > 0), back text, subject text,
  source_type text, source_id text, source_path text, lesson_id uuid references public.language_lessons(id) on delete set null,
  status text not null default 'captured' check (status in ('captured','processed','archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), third_side text, exported_at timestamptz,
  capture_set_id uuid references public.capture_sets(id) on delete set null, ai_suggestion jsonb, ai_model text, ai_generated_at timestamptz,
  constraint knowledge_entries_language_identity_check check (source_type is distinct from 'language' or (source_id is not null and length(btrim(source_id)) > 0 and subject is not null and length(btrim(subject)) > 0))
);
create table public.capital_reading_items (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, title text not null, author text,
  type text not null default 'Book' check (type in ('Book','Article','Paper','Course','Other')),
  status text not null default 'To read' check (status in ('To read','Reading','Read','Abandoned')),
  start_date date, finish_date date, importance integer not null default 2 check (importance between 1 and 4), notes text, key_ideas text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), priority integer, mode text, category text, category_2 text,
  read_year integer, source_sheet text
);
create table public.capital_reading_quotes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  reading_id uuid references public.capital_reading_items(id) on delete set null, text text not null, attribution text, page text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.capital_reading_history (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reading_id uuid references public.capital_reading_items(id) on delete set null, title text not null, author text,
  priority integer check (priority is null or priority between 1 and 5), mode text, category text, category_2 text,
  read_year integer not null check (read_year between 1900 and 2200), finished_on date, comment text, source text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index capital_reading_history_once on public.capital_reading_history (reading_id, finished_on) where reading_id is not null and finished_on is not null;
create function public.capture_capital_reading_history() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.status = 'Read' and new.finish_date is not null
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.finish_date is distinct from new.finish_date) then
    insert into public.capital_reading_history (user_id, reading_id, title, author, priority, read_year, finished_on, source)
    values (new.user_id, new.id, new.title, new.author, coalesce(new.priority, new.importance), extract(year from new.finish_date)::integer, new.finish_date, 'reading completion')
    on conflict (reading_id, finished_on) where reading_id is not null and finished_on is not null do update set title = excluded.title, updated_at = now();
  end if;
  return new;
end; $$;
create trigger capture_capital_reading_history after insert or update of status, finish_date on public.capital_reading_items
  for each row execute function public.capture_capital_reading_history();
create table public.page_backgrounds (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, page_key text not null, storage_path text not null,
  settings jsonb not null default '{"fit":"cover","blur":0,"veil":0.55,"enabled":true,"opacity":0.32,"position":"center"}', updated_at timestamptz not null default now(),
  primary key (user_id, page_key)
);
do $$ declare name text; begin
  foreach name in array array['knowledge_entries','capital_reading_items','capital_reading_quotes','capital_reading_history','page_backgrounds'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', name || '_owner', name);
  end loop;
end $$;
-- As on Supabase: signed-in accounts reach storage.objects through its policies.
grant select, insert, update, delete on storage.objects to authenticated;
insert into storage.buckets (id, name) values ('page-background-media', 'page-background-media') on conflict do nothing;
notify pgrst, 'reload schema';
