-- Combos two cards away (Dec 6, 2026): three-card combos from Commander Spellbook, rebuilt nightly by
-- scripts/import-combos.mts next to the two-card combos table. Kept apart from combos so the bracket estimate
-- (combos_within, two-card combos only) stays exactly as it is.
--   combo_trios                 one row per three-card combo that needs nothing else, cards sorted
--   combo_trios_touching(ids)   the trios holding at least one of these cards, most played first
-- Note for the migration runner: keep comments free of quote characters.

create table if not exists public.combo_trios (
  id          text primary key,      -- Spellbook variant id
  cards       uuid[] not null,       -- the three cards, sorted
  results     text[] not null default '{}',
  bracket_tag text,
  requires    int not null default 0,
  popularity  int,
  check (cardinality(cards) = 3)
);
create index if not exists combo_trios_cards_idx on public.combo_trios using gin (cards);

alter table public.combo_trios enable row level security;
create policy "Anyone reads combo trios" on public.combo_trios for select to anon, authenticated using (true);
revoke all on public.combo_trios from anon, authenticated;
grant select on public.combo_trios to anon, authenticated;

-- [{id, cards, results, bracket_tag, requires, popularity}, ...], at most 1000, ids in the request body.
create or replace function public.combo_trios_touching(p_ids uuid[])
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.popularity desc nulls last, t.id), '[]'::jsonb)
  from (
    select c.* from public.combo_trios c
    where c.cards operator(pg_catalog.&&) p_ids[1:1000] and c.requires = 0
    order by c.popularity desc nulls last, c.id
    limit 1000
  ) t;
$$;
grant execute on function public.combo_trios_touching(uuid[]) to anon, authenticated;
