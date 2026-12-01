-- Refactor M1, fast data (Dec 1, 2026). Heavy work moves from click time to the nightly import.
--
-- 1. card_pool: one compact row per Commander-legal card with everything Suggest and wording search need
--    (rank, colors, oracle tag slugs, normalized rules text, and the card_summaries row as ready JSON).
--    suggestion_pool, wording_pool and cards_with_wording read only this table, so a click no longer joins
--    cards, card_tags and tags. Same function names and arguments, same answers.
-- 2. prepared_json: whole answers built once a night (precon_list, oracle_tag_tree). The functions of those
--    names read it and fall back to building live when it is empty.
-- 3. refresh_prepared(): rebuilds both and loads card_pool into memory (pg_prewarm). The nightly imports call
--    it at the end (Scryfall, prices, precons).
-- 4. Migration 0070 then slims the cards table, which nothing here reads at click time any more.

create extension if not exists pg_prewarm with schema extensions;

-- ---------- card_pool ----------

create table if not exists public.card_pool (
  oracle_id      uuid primary key,
  name           text not null,
  edhrec_rank    integer,
  color_identity text[] not null default '{}',
  is_land        boolean not null default false,  -- the Lands row in Suggest: nonbasic land fronts and MDFCs with a land face
  slugs          text[] not null default '{}',     -- oracle tag slugs, sorted
  oracle_norm    text not null default '',          -- public.oracle_norm(name, type_line, oracle_text)
  summary        jsonb not null                     -- to_jsonb of the card_summaries row
);
alter table public.card_pool enable row level security;
drop policy if exists "card_pool is public" on public.card_pool;
create policy "card_pool is public" on public.card_pool for select using (true);
grant select on public.card_pool to anon, authenticated;

create index if not exists card_pool_rank_idx on public.card_pool (edhrec_rank, name);
create index if not exists card_pool_slugs_idx on public.card_pool using gin (slugs);
create index if not exists card_pool_lands_idx on public.card_pool (edhrec_rank, name) where is_land;
create index if not exists card_pool_norm_trgm_idx on public.card_pool using gin (oracle_norm extensions.gin_trgm_ops);

create table if not exists public.prepared_json (
  key      text primary key,
  data     jsonb not null,
  built_at timestamptz not null default now()
);
alter table public.prepared_json enable row level security;
drop policy if exists "prepared_json is public" on public.prepared_json;
create policy "prepared_json is public" on public.prepared_json for select using (true);
grant select on public.prepared_json to anon, authenticated;

-- Upserts only rows that changed and deletes cards that left, so most of the table stays in memory.
create or replace function public.refresh_card_pool()
returns integer
language plpgsql
set search_path to ''
as $$
declare
  v_changed integer;
begin
  delete from public.card_pool p
   where not exists (select 1 from public.cards c where c.oracle_id = p.oracle_id and c.commander_legal);

  insert into public.card_pool as p (oracle_id, name, edhrec_rank, color_identity, is_land, slugs, oracle_norm, summary)
  select c.oracle_id, c.name, c.edhrec_rank, coalesce(c.color_identity, '{}'),
         (c.type_line !~* 'basic'
           and (split_part(c.type_line, ' // ', 1) ~ '\mLand\M' or (c.layout = 'modal_dfc' and c.type_line ~ '\mLand\M'))),
         coalesce((select array_agg(t.slug order by t.slug)
                     from public.card_tags ct join public.tags t on t.id = ct.tag_id
                    where ct.oracle_id = c.oracle_id and t.kind = 'oracle'), '{}'),
         public.oracle_norm(c.name, c.type_line, c.oracle_text),
         to_jsonb(s)
    from public.cards c
    join public.card_summaries s on s.oracle_id = c.oracle_id
   where c.commander_legal
  on conflict (oracle_id) do update
     set name = excluded.name, edhrec_rank = excluded.edhrec_rank, color_identity = excluded.color_identity,
         is_land = excluded.is_land, slugs = excluded.slugs, oracle_norm = excluded.oracle_norm, summary = excluded.summary
   where (p.name, p.edhrec_rank, p.color_identity, p.is_land, p.slugs, p.oracle_norm, p.summary)
         is distinct from (excluded.name, excluded.edhrec_rank, excluded.color_identity, excluded.is_land, excluded.slugs, excluded.oracle_norm, excluded.summary);
  get diagnostics v_changed = row_count;
  return v_changed;
end $$;
revoke all on function public.refresh_card_pool() from public, anon, authenticated;

-- ---------- live builders, renamed; the old names read prepared_json ----------

alter function public.precon_list() rename to precon_list_live;
alter function public.oracle_tag_tree() rename to oracle_tag_tree_live;

create or replace function public.precon_list()
returns jsonb
language sql
stable
set search_path to ''
as $$
  select coalesce((select data from public.prepared_json where key = 'precon_list'), public.precon_list_live())
$$;

create or replace function public.oracle_tag_tree()
returns jsonb
language sql
stable
set search_path to ''
as $$
  select coalesce((select data from public.prepared_json where key = 'oracle_tag_tree'), public.oracle_tag_tree_live())
$$;
grant execute on function public.precon_list(), public.oracle_tag_tree() to anon, authenticated;

create or replace function public.refresh_prepared()
returns jsonb
language plpgsql
set search_path to ''
as $$
declare
  v_pool integer;
  t0 timestamptz := clock_timestamp();
begin
  v_pool := public.refresh_card_pool();
  insert into public.prepared_json (key, data, built_at) values
    ('precon_list', public.precon_list_live(), now()),
    ('oracle_tag_tree', public.oracle_tag_tree_live(), now())
  on conflict (key) do update set data = excluded.data, built_at = excluded.built_at
   where public.prepared_json.data is distinct from excluded.data;
  perform extensions.pg_prewarm('public.card_pool'::regclass);
  perform extensions.pg_prewarm('public.card_pool_rank_idx'::regclass);
  perform extensions.pg_prewarm('public.card_pool_slugs_idx'::regclass);
  perform extensions.pg_prewarm('public.card_pool_norm_trgm_idx'::regclass);
  return jsonb_build_object('pool_changed', v_pool, 'ms', round(extract(epoch from clock_timestamp() - t0) * 1000));
end $$;
revoke all on function public.refresh_prepared() from public, anon, authenticated;

-- ---------- the click-time functions, now on card_pool ----------

create or replace function public.suggestion_pool(
  p_slugs text[], p_identity text[], p_exclude uuid[] default '{}', p_lands boolean default false,
  p_top integer default 150, p_tail integer default 60, p_only uuid[] default null)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_slugs text[] := coalesce(p_slugs[1:3000], '{}');
  v_out jsonb;
begin
  with eligible as (
    select p.oracle_id, p.edhrec_rank, p.name
    from public.card_pool p
    where p.color_identity <@ p_identity
      and not (p.oracle_id = any(coalesce(p_exclude, '{}')))
      and (p_only is null or p.oracle_id = any(p_only))
      and ((p_lands and p.is_land) or (not p_lands and p.slugs && v_slugs))
  ),
  top_end as (
    select oracle_id from eligible order by edhrec_rank nulls last, name limit least(p_top, 300)
  ),
  tail_end as (
    select oracle_id from eligible
    where edhrec_rank is not null and oracle_id not in (select oracle_id from top_end)
    order by edhrec_rank desc limit least(p_tail, 150)
  ),
  picked as (
    select oracle_id from top_end union all select oracle_id from tail_end
  )
  select coalesce(jsonb_agg(p.summary || jsonb_build_object('tags', to_jsonb(p.slugs)) order by p.edhrec_rank nulls last, p.name), '[]'::jsonb)
    into v_out
    from picked k join public.card_pool p on p.oracle_id = k.oracle_id;
  return v_out;
end $$;

create or replace function public.cards_with_wording(p_phrases text[], p_identity text[] default null, lim integer default 500)
returns table(oracle_id uuid, matched text[])
language sql
stable
set search_path to ''
as $$
  with p as (
    select distinct lower(trim(x)) as phrase
    from unnest(p_phrases[1:24]) x
    where length(trim(x)) >= 4
  )
  select c.oracle_id, array_agg(p.phrase order by p.phrase)
  from p
  join public.card_pool c on c.oracle_norm like '%' || p.phrase || '%'
  where (p_identity is null or c.color_identity <@ p_identity)
  group by c.oracle_id, c.edhrec_rank
  order by count(*) desc, c.edhrec_rank nulls last
  limit least(greatest(lim, 1), 2000)
$$;

create or replace function public.wording_pool(p_phrases text[], p_identity text[], p_exclude uuid[] default '{}', p_lim integer default 60, p_only uuid[] default null)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_out jsonb;
begin
  with hits as (
    select w.oracle_id, w.matched
    from public.cards_with_wording(p_phrases, p_identity, 2000) w
    where not (w.oracle_id = any(coalesce(p_exclude, '{}')))
      and (p_only is null or w.oracle_id = any(p_only))
  ),
  picked as (
    select h.matched, c.oracle_id, c.edhrec_rank, c.name, c.summary, c.slugs
    from hits h join public.card_pool c on c.oracle_id = h.oracle_id
    order by cardinality(h.matched) desc, c.edhrec_rank nulls last, c.name
    limit least(greatest(p_lim, 1), 200)
  )
  select coalesce(jsonb_agg(
           p.summary || jsonb_build_object('tags', to_jsonb(p.slugs), 'says', to_jsonb(p.matched))
           order by cardinality(p.matched) desc, p.edhrec_rank nulls last, p.name), '[]'::jsonb)
    into v_out
  from picked p;
  return v_out;
end $$;

select public.refresh_prepared();
