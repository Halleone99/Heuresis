-- Catalogue: an older Heuresis build may not remove blocks it cannot show.
--
-- Builds made before Didactica (page format 1) drop the Details block and turn ruled
-- writing lines into an ornament when they open an article, and would save it that way.
-- Every save by a format-2 build marks the first page with "format". This trigger
-- refuses a change of `pages` that carries no mark when the stored article contains
-- format-2 content. The old build then reports that the article could not be saved and
-- keeps the edits on its device; nothing on the server changes.
--
-- Additive and idempotent: no column, no data change. Articles without format-2
-- content (every article that existed before Didactica) are never affected, by any build.
-- Removing it: drop trigger catalogue_articles_keep_newer_blocks on public.catalogue_articles;
do $$
begin
  if to_regclass('public.catalogue_articles') is null then
    raise notice 'catalogue_articles does not exist yet: nothing to protect.';
    return;
  end if;

  create or replace function public.catalogue_articles_keep_newer_blocks()
  returns trigger
  language plpgsql
  set search_path = public, pg_temp
  as $fn$
  begin
    if new.pages is distinct from old.pages
       and jsonb_typeof(old.pages) = 'array'
       and (jsonb_path_exists(old.pages, '$[*] ? (@.format >= 2)')
            or jsonb_path_exists(old.pages, '$[*].blocks[*] ? (@.type == "details" || (@.type == "divider" && @.style == "lines"))'))
       and not jsonb_path_exists(coalesce(new.pages, '[]'::jsonb), '$[*].format')
    then
      raise exception using
        errcode = 'P0001',
        message = 'This article contains blocks from a newer version of Heuresis. Update Heuresis on this device to edit it; nothing was changed.',
        hint = 'catalogue_newer_format';
    end if;
    return new;
  end
  $fn$;

  drop trigger if exists catalogue_articles_keep_newer_blocks on public.catalogue_articles;
  create trigger catalogue_articles_keep_newer_blocks
    before update of pages on public.catalogue_articles
    for each row execute function public.catalogue_articles_keep_newer_blocks();
end
$$;
