-- Trade binders with rules (Dec 6, 2026).
-- 1. collection_cards.for_trade: how many copies of that row (card, printing, finish, location) are for trade.
--    Shared data model: trade binders read it, and player to player trading (migration 0073) reads it too.
--    A trigger keeps it between 0 and quantity, so lowering quantity (or a trade taking copies) lowers the mark.
-- 2. collection_locations kind trade plus a rule column: a trade binder is a saved filter over for trade copies
--    (color, price, set, rarity, type and more; read by src/core/deck/trade-rules.ts). It never holds copies, so
--    one card can show in every trade binder whose rule it matches.
-- Note for the migration runner: keep comments free of quote characters.

alter table public.collection_cards add column if not exists for_trade integer not null default 0;

create or replace function public.collection_for_trade_clamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.for_trade := least(greatest(coalesce(new.for_trade, 0), 0), new.quantity);
  return new;
end;
$$;

drop trigger if exists collection_for_trade_clamp on public.collection_cards;
create trigger collection_for_trade_clamp before insert or update on public.collection_cards
  for each row execute function public.collection_for_trade_clamp();

alter table public.collection_cards drop constraint if exists collection_cards_for_trade_range;
alter table public.collection_cards add constraint collection_cards_for_trade_range check (for_trade >= 0 and for_trade <= quantity);

create index if not exists collection_cards_for_trade on public.collection_cards (owner_id) where for_trade > 0;

-- Trade binders.
alter table public.collection_locations add column if not exists rule jsonb;
alter table public.collection_locations drop constraint if exists collection_locations_kind_check;
alter table public.collection_locations add constraint collection_locations_kind_check
  check (kind in ('binder', 'box', 'deckbox', 'other', 'trade'));

-- A row can only point at a location of the same owner, and never at a trade binder.
create or replace function public.collection_location_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.location_id is not null and not exists (
    select 1 from public.collection_locations l where l.id = new.location_id and l.owner_id = new.owner_id
  ) then
    raise exception 'That binder or box is not yours.' using errcode = '42501';
  end if;
  if new.location_id is not null and exists (
    select 1 from public.collection_locations l where l.id = new.location_id and l.kind = 'trade'
  ) then
    raise exception 'A trade binder fills itself from its rules; mark cards for trade instead.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- A location holding copies cannot become a trade binder.
create or replace function public.collection_location_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind = 'trade' and old.kind <> 'trade' and exists (select 1 from public.collection_cards c where c.location_id = new.id) then
    raise exception 'Move its cards out first: a trade binder fills itself from its rules.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists collection_location_kind on public.collection_locations;
create trigger collection_location_kind before update of kind on public.collection_locations
  for each row execute function public.collection_location_kind();

-- Deleting a location keeps the for trade marks of its copies as they join Unsorted.
create or replace function public.delete_collection_location(p_id uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  moved int;
begin
  if not exists (select 1 from public.collection_locations where id = p_id and owner_id = (select auth.uid())) then
    raise exception 'That binder or box was not found.' using errcode = 'P0002';
  end if;
  select coalesce(sum(quantity), 0) into moved from public.collection_cards where location_id = p_id;
  insert into public.collection_cards (owner_id, oracle_id, printing_id, finish, quantity, for_trade, printing_info, location_id, added_at)
  select owner_id, oracle_id, printing_id, finish, quantity, for_trade, printing_info, null, added_at
  from public.collection_cards where location_id = p_id
  on conflict on constraint collection_cards_one_row do update
    set quantity = least(9999, public.collection_cards.quantity + excluded.quantity),
        for_trade = public.collection_cards.for_trade + excluded.for_trade,
        printing_info = coalesce(public.collection_cards.printing_info, excluded.printing_info),
        updated_at = now();
  delete from public.collection_cards where location_id = p_id;
  delete from public.collection_locations where id = p_id;
  return moved;
end;
$$;

revoke all on function public.delete_collection_location(uuid) from public, anon;
grant execute on function public.delete_collection_location(uuid) to authenticated;

notify pgrst, 'reload schema';
