-- Polysemy: a permanent multilingual vocabulary library.
--
-- Additive and non-destructive:
--   * new tables only; no existing Heuresis, Notebook or Catalogue table or row is touched;
--   * one row of polysemy_entries is one meaning, with its words per language in `words`
--     ({"de": {"text": "widerlegen", "grammar": "…"}, "zh": {"text": "反驳", "reading": "fǎnbó"}})
--     and the values of the person's own columns in `fields` ({"<column id>": "…"});
--   * collections arrange entries through polysemy_memberships, so one entry can later belong
--     to several collections without being copied; entry ids are stable for future links;
--   * nothing is deleted by the app: entries and collections are soft-deleted (deleted_at).
-- Safe to run more than once.

create or replace function public.polysemy_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.polysemy_touch() from public, anon, authenticated;

create table if not exists public.polysemy_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (title = btrim(title) and length(title) between 1 and 120),
  description text not null default '' check (length(description) <= 300),
  -- Visible columns in order: [{"lang": "de"}, {"column": "<uuid>"}]. Hiding a column never deletes data.
  layout jsonb not null default '[]'::jsonb
    check (jsonb_typeof(layout) = 'array' and jsonb_array_length(layout) <= 40),
  show_sense boolean not null default false,
  sort_order double precision not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index if not exists polysemy_collections_owner_title_idx
  on public.polysemy_collections(user_id, lower(title)) where deleted_at is null;

create table if not exists public.polysemy_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  words jsonb not null default '{}'::jsonb
    check (jsonb_typeof(words) = 'object' and octet_length(words::text) <= 20000),
  fields jsonb not null default '{}'::jsonb
    check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) <= 20000),
  sense text not null default '' check (length(sense) <= 120),
  note text not null default '' check (length(note) <= 4000),
  source text not null default '' check (length(source) <= 300),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists polysemy_entries_owner_idx on public.polysemy_entries(user_id);

create table if not exists public.polysemy_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  collection_id uuid not null,
  entry_id uuid not null,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (collection_id, entry_id),
  constraint polysemy_memberships_collection_fk foreign key (collection_id, user_id)
    references public.polysemy_collections(id, user_id) on delete cascade,
  constraint polysemy_memberships_entry_fk foreign key (entry_id, user_id)
    references public.polysemy_entries(id, user_id) on delete cascade
);
create index if not exists polysemy_memberships_owner_idx on public.polysemy_memberships(user_id);
create index if not exists polysemy_memberships_entry_idx on public.polysemy_memberships(entry_id);

-- The person's own columns (Präteritum, Theme, Register…), shared by every collection.
create table if not exists public.polysemy_columns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  sort_order double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists polysemy_columns_owner_idx on public.polysemy_columns(user_id);

drop trigger if exists polysemy_collection_touch on public.polysemy_collections;
create trigger polysemy_collection_touch before update on public.polysemy_collections
  for each row execute function public.polysemy_touch();
drop trigger if exists polysemy_entry_touch on public.polysemy_entries;
create trigger polysemy_entry_touch before update on public.polysemy_entries
  for each row execute function public.polysemy_touch();
drop trigger if exists polysemy_membership_touch on public.polysemy_memberships;
create trigger polysemy_membership_touch before update on public.polysemy_memberships
  for each row execute function public.polysemy_touch();
drop trigger if exists polysemy_column_touch on public.polysemy_columns;
create trigger polysemy_column_touch before update on public.polysemy_columns
  for each row execute function public.polysemy_touch();

alter table public.polysemy_collections enable row level security;
alter table public.polysemy_entries enable row level security;
alter table public.polysemy_memberships enable row level security;
alter table public.polysemy_columns enable row level security;

drop policy if exists polysemy_collections_owner on public.polysemy_collections;
create policy polysemy_collections_owner on public.polysemy_collections
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists polysemy_entries_owner on public.polysemy_entries;
create policy polysemy_entries_owner on public.polysemy_entries
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists polysemy_memberships_owner on public.polysemy_memberships;
create policy polysemy_memberships_owner on public.polysemy_memberships
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists polysemy_columns_owner on public.polysemy_columns;
create policy polysemy_columns_owner on public.polysemy_columns
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.polysemy_collections, public.polysemy_entries, public.polysemy_memberships, public.polysemy_columns
  from public, anon, authenticated;
grant select, insert, delete on public.polysemy_collections, public.polysemy_entries, public.polysemy_memberships, public.polysemy_columns
  to authenticated;
-- Ownership (user_id), identity (id) and creation time are never updatable.
grant update (title, description, layout, show_sense, sort_order, deleted_at) on public.polysemy_collections to authenticated;
grant update (words, fields, sense, note, source, deleted_at) on public.polysemy_entries to authenticated;
grant update (collection_id, position) on public.polysemy_memberships to authenticated;
grant update (name, sort_order) on public.polysemy_columns to authenticated;

-- A new entry and its first collection link must commit together. The client
-- supplies stable IDs so retrying after a lost response leaves the saved row alone.
create or replace function public.polysemy_create_entry(p_entry jsonb, p_membership jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  entry_id uuid := (p_entry->>'id')::uuid;
  owner_id uuid := auth.uid();
begin
  insert into public.polysemy_entries (id, user_id, words, fields, sense, note, source, created_at, updated_at)
  values (entry_id, owner_id, p_entry->'words', p_entry->'fields', p_entry->>'sense', p_entry->>'note', p_entry->>'source',
          (p_entry->>'created_at')::timestamptz, (p_entry->>'updated_at')::timestamptz)
  on conflict (id) do nothing;

  if not found then
    if exists (select 1 from public.polysemy_entries where id = entry_id and user_id = owner_id) then
      return false;
    end if;
    raise exception 'This entry cannot be saved.' using errcode = '42501';
  end if;

  insert into public.polysemy_memberships (id, user_id, collection_id, entry_id, position)
  values ((p_membership->>'id')::uuid, owner_id, (p_membership->>'collection_id')::uuid, entry_id,
          (p_membership->>'position')::double precision);
  return true;
end;
$$;
revoke all on function public.polysemy_create_entry(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.polysemy_create_entry(jsonb, jsonb) to authenticated;
