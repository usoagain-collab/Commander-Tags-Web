-- Trading between players (Dec 6, 2026). Builds on 0072 (collection_cards.for_trade: how many copies of a row are
-- for trade). A person turns trading on (trade_profiles); that gives them a trade page with their for-trade cards
-- and, when they allow it, their wish list. Listed traders show on the Traders page, matched against your wish list.
-- A trade is an offer of cards from both sides (trade_items). The person whose turn it is accepts, declines or
-- counters (replaces the cards and passes the turn back). After accepting, the two meet or mail the cards; each
-- taps Received, and when both have, complete_trade moves the copies between the two collections.
-- The site handles no money and no shipping. Everything goes through the functions below: the tables have no
-- direct grants, other people see only for-trade copies, and names come from here, never from profiles.
-- Note for the migration runner: keep comments free of quote characters.

create table if not exists public.trade_profiles (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  listed     boolean not null default true,
  area       text check (char_length(area) <= 60),
  note       text check (char_length(note) <= 500),
  show_wants boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trade_blocks (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id)
);
create index if not exists trade_blocks_blocked_idx on public.trade_blocks (blocked_id);

create table if not exists public.trades (
  id                 uuid primary key default gen_random_uuid(),
  proposer_id        uuid not null references public.profiles (id) on delete cascade,
  recipient_id       uuid not null references public.profiles (id) on delete cascade,
  status             text not null default 'open' check (status in ('open', 'accepted', 'completed', 'declined', 'cancelled')),
  turn_id            uuid references public.profiles (id) on delete cascade,
  proposer_received  boolean not null default false,
  recipient_received boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  closed_at          timestamptz,
  check (proposer_id <> recipient_id)
);
create index if not exists trades_proposer_idx on public.trades (proposer_id, updated_at desc);
create index if not exists trades_recipient_idx on public.trades (recipient_id, updated_at desc);

create table if not exists public.trade_items (
  id            uuid primary key default gen_random_uuid(),
  trade_id      uuid not null references public.trades (id) on delete cascade,
  from_id       uuid not null references public.profiles (id) on delete cascade,
  oracle_id     uuid not null references public.cards (oracle_id),
  printing_id   uuid,
  finish        text not null default 'nonfoil' check (finish in ('nonfoil', 'foil', 'etched')),
  quantity      int not null check (quantity between 1 and 99),
  printing_info jsonb
);
create index if not exists trade_items_trade_idx on public.trade_items (trade_id);

create table if not exists public.trade_events (
  id         bigint generated always as identity primary key,
  trade_id   uuid not null references public.trades (id) on delete cascade,
  author_id  uuid references public.profiles (id) on delete set null,
  kind       text not null check (kind in ('offer', 'counter', 'accept', 'decline', 'cancel', 'received', 'completed', 'message')),
  body       text check (char_length(body) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists trade_events_trade_idx on public.trade_events (trade_id, id);

create table if not exists public.trade_notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  trade_id   uuid not null references public.trades (id) on delete cascade,
  kind       text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists trade_notifications_unread_idx on public.trade_notifications (user_id) where read_at is null;

-- Read in the Supabase dashboard; nobody reads them through the API.
create table if not exists public.trade_reports (
  id          bigint generated always as identity primary key,
  trade_id    uuid references public.trades (id) on delete set null,
  reporter_id uuid references public.profiles (id) on delete set null,
  reported_id uuid references public.profiles (id) on delete set null,
  reason      text not null check (char_length(reason) between 1 and 1000),
  created_at  timestamptz not null default now()
);

alter table public.trade_profiles enable row level security;
alter table public.trade_blocks enable row level security;
alter table public.trades enable row level security;
alter table public.trade_items enable row level security;
alter table public.trade_events enable row level security;
alter table public.trade_notifications enable row level security;
alter table public.trade_reports enable row level security;
revoke all on public.trade_profiles, public.trade_blocks, public.trades, public.trade_items, public.trade_events,
  public.trade_notifications, public.trade_reports from anon, authenticated;

-- Email on new offers and replies: the person own switch, covered by the Update own profile policy.
alter table public.profiles add column if not exists trade_emails boolean not null default true;

-- True when either person blocked the other.
create or replace function public.trade_blocked(p_a uuid, p_b uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trade_blocks b
    where (b.user_id = p_a and b.blocked_id = p_b) or (b.user_id = p_b and b.blocked_id = p_a));
$$;
revoke all on function public.trade_blocked(uuid, uuid) from public;

-- How many copies of one card, printing and finish a person has (p_for_trade: only copies marked for trade).
create or replace function public.trade_copies(p_user uuid, p_oracle uuid, p_printing uuid, p_finish text, p_for_trade boolean)
returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when p_for_trade then c.for_trade else c.quantity end), 0)::int
  from public.collection_cards c
  where c.owner_id = p_user and c.oracle_id = p_oracle and c.printing_id is not distinct from p_printing and c.finish = p_finish;
$$;
revoke all on function public.trade_copies(uuid, uuid, uuid, text, boolean) from public;

-- Your trade settings, or null when trading is off.
create or replace function public.my_trade_profile()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('listed', t.listed, 'area', t.area, 'note', t.note, 'show_wants', t.show_wants,
    'emails', p.trade_emails)
  from public.trade_profiles t join public.profiles p on p.id = t.user_id
  where t.user_id = (select auth.uid());
$$;
revoke all on function public.my_trade_profile() from public;
grant execute on function public.my_trade_profile() to authenticated;

-- Turns trading on or updates its settings; p_on false turns it off (open trades stay open).
create or replace function public.set_trade_profile(p_on boolean, p_listed boolean, p_area text, p_note text, p_show_wants boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  v_area text := nullif(btrim(coalesce(p_area, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if me is null then raise exception 'Sign in to trade.'; end if;
  if not coalesce(p_on, false) then
    delete from public.trade_profiles where user_id = me;
    return false;
  end if;
  if char_length(v_area) > 60 then raise exception 'Keep the area to 60 characters.'; end if;
  if char_length(v_note) > 500 then raise exception 'Keep the note to 500 characters.'; end if;
  insert into public.trade_profiles (user_id, listed, area, note, show_wants)
  values (me, coalesce(p_listed, true), v_area, v_note, coalesce(p_show_wants, true))
  on conflict (user_id) do update set listed = excluded.listed, area = excluded.area, note = excluded.note,
    show_wants = excluded.show_wants, updated_at = now();
  return true;
end;
$$;
revoke all on function public.set_trade_profile(boolean, boolean, text, text, boolean) from public;
grant execute on function public.set_trade_profile(boolean, boolean, text, text, boolean) to authenticated;

-- One trade page: name, picture, area, note, for-trade copies (one entry per card, printing and finish, summed
-- over binders) and wants when shared. Null when trading is off or either person blocked the other.
create or replace function public.trader_view(p_user uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', t.user_id,
    'me', t.user_id = (select auth.uid()),
    'name', nullif(btrim(p.display_name), ''),
    'avatar_url', p.avatar_url,
    'area', t.area,
    'note', t.note,
    'listed', t.listed,
    'blocked_by_me', exists (select 1 from public.trade_blocks b where b.user_id = (select auth.uid()) and b.blocked_id = t.user_id),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object('oracle_id', x.oracle_id, 'printing_id', x.printing_id, 'finish', x.finish,
        'quantity', x.n, 'printing_info', x.printing_info))
      from (
        select c.oracle_id, c.printing_id, c.finish, sum(c.for_trade)::int as n, (array_agg(c.printing_info))[1] as printing_info
        from public.collection_cards c
        where c.owner_id = t.user_id and c.for_trade > 0
        group by c.oracle_id, c.printing_id, c.finish
        limit 3000
      ) x), '[]'::jsonb),
    'wants', case when t.show_wants then coalesce((
      select jsonb_agg(jsonb_build_object('oracle_id', w.oracle_id, 'quantity', w.quantity))
      from (select * from public.wishlist w0 where w0.owner_id = t.user_id limit 3000) w), '[]'::jsonb) else '[]'::jsonb end
  )
  from public.trade_profiles t join public.profiles p on p.id = t.user_id
  where t.user_id = p_user and (select auth.uid()) is not null
    and (t.user_id = (select auth.uid()) or not exists (select 1 from public.trade_blocks b
      where b.user_id = t.user_id and b.blocked_id = (select auth.uid())));
$$;
revoke all on function public.trader_view(uuid) from public;
grant execute on function public.trader_view(uuid) to authenticated;

-- Listed traders, best matches first: they_have = cards on your wish list they have for trade, they_want = your
-- for-trade cards on their wish list (when they share it). Leaves out you and anyone blocked either way.
create or replace function public.traders_list()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  rows as (
    select t.user_id, t.area, t.updated_at, nullif(btrim(p.display_name), '') as name, p.avatar_url,
      (select count(distinct c.oracle_id) from public.collection_cards c where c.owner_id = t.user_id and c.for_trade > 0) as for_trade,
      (select count(distinct c.oracle_id) from public.collection_cards c
        join public.wishlist w on w.oracle_id = c.oracle_id and w.owner_id = (select id from me)
        where c.owner_id = t.user_id and c.for_trade > 0) as they_have,
      case when t.show_wants then (select count(distinct c.oracle_id) from public.collection_cards c
        join public.wishlist w on w.oracle_id = c.oracle_id and w.owner_id = t.user_id
        where c.owner_id = (select id from me) and c.for_trade > 0) else 0 end as they_want
    from public.trade_profiles t join public.profiles p on p.id = t.user_id
    where t.listed and t.user_id <> (select id from me) and (select id from me) is not null
      and not public.trade_blocked(t.user_id, (select id from me))
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'name', r.name, 'avatar_url', r.avatar_url,
    'area', r.area, 'for_trade', r.for_trade, 'they_have', r.they_have, 'they_want', r.they_want)
    order by r.they_have + r.they_want desc, r.for_trade desc, r.updated_at desc), '[]'::jsonb)
  from (select * from rows where for_trade > 0 order by they_have + they_want desc, for_trade desc, updated_at desc limit 200) r;
$$;
revoke all on function public.traders_list() from public;
grant execute on function public.traders_list() to authenticated;

-- Adds an event and tells the other person.
create or replace function public.trade_note(p_trade uuid, p_author uuid, p_kind text, p_body text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trades;
begin
  select * into t from public.trades where id = p_trade;
  insert into public.trade_events (trade_id, author_id, kind, body) values (p_trade, p_author, p_kind, nullif(btrim(coalesce(p_body, '')), ''));
  update public.trades set updated_at = now() where id = p_trade;
  if p_author is null then
    insert into public.trade_notifications (user_id, trade_id, kind) values (t.proposer_id, p_trade, p_kind), (t.recipient_id, p_trade, p_kind);
  else
    insert into public.trade_notifications (user_id, trade_id, kind)
    values (case when t.proposer_id = p_author then t.recipient_id else t.proposer_id end, p_trade, p_kind);
  end if;
end;
$$;
revoke all on function public.trade_note(uuid, uuid, text, text) from public;

-- Replaces the cards of a trade. p_items: [{ from: me or them, oracle_id, printing_id, finish, quantity }].
-- Your side needs copies you own; their side needs copies they marked for trade. The printing details are copied
-- from the giver own collection row, never taken from the browser.
create or replace function public.trade_set_items(p_trade uuid, p_me uuid, p_them uuid, p_items jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb;
  v_from uuid;
  v_oracle uuid;
  v_printing uuid;
  v_finish text;
  v_qty int;
  v_have int;
  v_name text;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one card.'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'A trade can hold up to 100 different cards.'; end if;
  delete from public.trade_items where trade_id = p_trade;
  for it in select * from jsonb_array_elements(p_items) loop
    v_from := case it->>'from' when 'me' then p_me when 'them' then p_them else null end;
    if v_from is null then raise exception 'Each card needs a side.'; end if;
    v_oracle := (it->>'oracle_id')::uuid;
    v_printing := nullif(it->>'printing_id', '')::uuid;
    v_finish := coalesce(it->>'finish', 'nonfoil');
    v_qty := coalesce((it->>'quantity')::int, 0);
    if v_qty < 1 or v_qty > 99 then raise exception 'Copies per card go from 1 to 99.'; end if;
    v_have := public.trade_copies(v_from, v_oracle, v_printing, v_finish, v_from = p_them);
    if v_have < v_qty then
      select c.name into v_name from public.cards c where c.oracle_id = v_oracle;
      if v_from = p_me then raise exception 'You have % of % in your collection.', v_have, coalesce(v_name, 'a card');
      else raise exception 'They have % of % for trade.', v_have, coalesce(v_name, 'a card'); end if;
    end if;
    insert into public.trade_items (trade_id, from_id, oracle_id, printing_id, finish, quantity, printing_info)
    values (p_trade, v_from, v_oracle, v_printing, v_finish, v_qty, (
      select c.printing_info from public.collection_cards c
      where c.owner_id = v_from and c.oracle_id = v_oracle and c.printing_id is not distinct from v_printing and c.finish = v_finish
      order by c.printing_info is null, c.for_trade desc limit 1));
  end loop;
  if (select count(*) from (select 1 from public.trade_items where trade_id = p_trade
      group by from_id, oracle_id, printing_id, finish having count(*) > 1) d) > 0 then
    raise exception 'A card shows twice on one side. Change its copies instead.';
  end if;
end;
$$;
revoke all on function public.trade_set_items(uuid, uuid, uuid, jsonb) from public;

-- Offers a trade. Both people need trading on, neither may have blocked the other, 20 open offers at most.
create or replace function public.propose_trade(p_to uuid, p_items jsonb, p_message text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  new_id uuid;
begin
  if me is null then raise exception 'Sign in to trade.'; end if;
  if p_to is null or p_to = me then raise exception 'Pick someone else to trade with.'; end if;
  if not exists (select 1 from public.trade_profiles where user_id = me) then raise exception 'Turn on trading first.'; end if;
  if not exists (select 1 from public.trade_profiles where user_id = p_to) then raise exception 'That person is not trading right now.'; end if;
  if public.trade_blocked(me, p_to) then raise exception 'You cannot trade with this person.'; end if;
  if char_length(coalesce(p_message, '')) > 1000 then raise exception 'Keep the message to 1000 characters.'; end if;
  if (select count(*) from public.trades where proposer_id = me and status = 'open') >= 20 then
    raise exception 'You have 20 open offers. Wait for answers or cancel some first.';
  end if;
  if (select count(*) from public.trades where proposer_id = me and created_at > now() - interval '1 day') >= 50 then
    raise exception 'That is 50 offers today. Try again tomorrow.';
  end if;
  insert into public.trades (proposer_id, recipient_id, turn_id) values (me, p_to, p_to) returning id into new_id;
  perform public.trade_set_items(new_id, me, p_to, p_items);
  perform public.trade_note(new_id, me, 'offer', p_message);
  return new_id;
end;
$$;
revoke all on function public.propose_trade(uuid, jsonb, text) from public;
grant execute on function public.propose_trade(uuid, jsonb, text) to authenticated;

-- Your answer to an open offer when it is your turn: new cards, and the turn goes back to them.
create or replace function public.counter_trade(p_id uuid, p_items jsonb, p_message text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  t public.trades;
  them uuid;
begin
  select * into t from public.trades where id = p_id for update;
  if t.id is null or me not in (t.proposer_id, t.recipient_id) then raise exception 'Trade not found.'; end if;
  if t.status <> 'open' then raise exception 'This trade is no longer open.'; end if;
  if t.turn_id <> me then raise exception 'Waiting for the other person to answer.'; end if;
  if char_length(coalesce(p_message, '')) > 1000 then raise exception 'Keep the message to 1000 characters.'; end if;
  them := case when t.proposer_id = me then t.recipient_id else t.proposer_id end;
  if public.trade_blocked(me, them) then raise exception 'You cannot trade with this person.'; end if;
  perform public.trade_set_items(p_id, me, them, p_items);
  update public.trades set turn_id = them where id = p_id;
  perform public.trade_note(p_id, me, 'counter', p_message);
  return true;
end;
$$;
revoke all on function public.counter_trade(uuid, jsonb, text) from public;
grant execute on function public.counter_trade(uuid, jsonb, text) to authenticated;

-- Moves the cards once both people said Received. For each card, copies come out of the giver rows (copies marked
-- for trade first, then Unsorted, then the biggest piles; the 0072 trigger lowers for_trade with quantity) and go
-- into the taker From trades box (Unsorted when it cannot be made). Copies the giver no longer has are skipped and
-- the trade log says so.
create or replace function public.complete_trade(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trades;
  it record;
  r record;
  v_to uuid;
  v_need int;
  v_take int;
  v_moved int;
  v_box uuid;
  v_short text := '';
begin
  select * into t from public.trades where id = p_id for update;
  for it in select i.*, c.name from public.trade_items i join public.cards c on c.oracle_id = i.oracle_id where i.trade_id = p_id loop
    v_to := case when it.from_id = t.proposer_id then t.recipient_id else t.proposer_id end;
    v_need := it.quantity;
    v_moved := 0;
    for r in select c.id, c.quantity from public.collection_cards c
      where c.owner_id = it.from_id and c.oracle_id = it.oracle_id and c.printing_id is not distinct from it.printing_id and c.finish = it.finish
      order by c.for_trade > 0 desc, c.location_id is null desc, c.quantity desc
      for update loop
      exit when v_need = 0;
      v_take := least(v_need, r.quantity);
      if v_take = r.quantity then delete from public.collection_cards where id = r.id;
      else update public.collection_cards set quantity = quantity - v_take, for_trade = greatest(0, for_trade - v_take), updated_at = now() where id = r.id; end if;
      v_need := v_need - v_take;
      v_moved := v_moved + v_take;
    end loop;
    if v_moved < it.quantity then
      v_short := v_short || format('%s of %s %s arrived without being in the collection. ', it.quantity - v_moved, it.quantity, it.name);
    end if;
    -- The taker gets every copy agreed on, even ones missing from the giver collection: they hold the cards now.
    v_box := null;
    select l.id into v_box from public.collection_locations l where l.owner_id = v_to and lower(btrim(l.name)) = 'from trades' limit 1;
    if v_box is null then
      begin
        insert into public.collection_locations (owner_id, name, kind) values (v_to, 'From trades', 'box') returning id into v_box;
      exception when others then v_box := null;
      end;
    end if;
    insert into public.collection_cards (owner_id, oracle_id, printing_id, finish, quantity, printing_info, location_id)
    values (v_to, it.oracle_id, it.printing_id, it.finish, it.quantity, it.printing_info, v_box)
    on conflict on constraint collection_cards_one_row
    do update set quantity = least(9999, public.collection_cards.quantity + excluded.quantity), updated_at = now();
  end loop;
  update public.trades set status = 'completed', closed_at = now(), turn_id = null where id = p_id;
  perform public.trade_note(p_id, null, 'completed', nullif(btrim(v_short), ''));
end;
$$;
revoke all on function public.complete_trade(uuid) from public;

-- accept or decline (open, your turn), cancel (open or accepted, either person), received (accepted; completes the
-- trade when both said it), message (any time, up to 200 events per trade).
create or replace function public.answer_trade(p_id uuid, p_action text, p_message text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  t public.trades;
  it record;
  v_have int;
  v_body text := nullif(btrim(coalesce(p_message, '')), '');
begin
  select * into t from public.trades where id = p_id for update;
  if t.id is null or me is null or me not in (t.proposer_id, t.recipient_id) then raise exception 'Trade not found.'; end if;
  if char_length(v_body) > 1000 then raise exception 'Keep the message to 1000 characters.'; end if;
  if (select count(*) from public.trade_events where trade_id = p_id) >= 200 then raise exception 'This trade has too many messages.'; end if;

  if p_action = 'message' then
    if v_body is null then raise exception 'Write a message first.'; end if;
    perform public.trade_note(p_id, me, 'message', v_body);
    return t.status;
  end if;

  if p_action in ('accept', 'decline') then
    if t.status <> 'open' then raise exception 'This trade is no longer open.'; end if;
    if t.turn_id <> me then raise exception 'Waiting for the other person to answer.'; end if;
    if p_action = 'accept' then
      for it in select i.*, c.name from public.trade_items i join public.cards c on c.oracle_id = i.oracle_id where i.trade_id = p_id loop
        v_have := public.trade_copies(it.from_id, it.oracle_id, it.printing_id, it.finish, false);
        if v_have < it.quantity then
          raise exception '% is no longer in % collection (% of %). Counter with a new offer instead.',
            it.name, case when it.from_id = me then 'your' else 'their' end, v_have, it.quantity;
        end if;
      end loop;
      update public.trades set status = 'accepted', turn_id = null where id = p_id;
    else
      update public.trades set status = 'declined', turn_id = null, closed_at = now() where id = p_id;
    end if;
    perform public.trade_note(p_id, me, p_action, v_body);
    return case when p_action = 'accept' then 'accepted' else 'declined' end;
  end if;

  if p_action = 'cancel' then
    if t.status not in ('open', 'accepted') then raise exception 'This trade is already closed.'; end if;
    update public.trades set status = 'cancelled', turn_id = null, closed_at = now() where id = p_id;
    perform public.trade_note(p_id, me, 'cancel', v_body);
    return 'cancelled';
  end if;

  if p_action = 'received' then
    if t.status <> 'accepted' then raise exception 'Accept the trade first.'; end if;
    if me = t.proposer_id then update public.trades set proposer_received = true where id = p_id;
    else update public.trades set recipient_received = true where id = p_id; end if;
    perform public.trade_note(p_id, me, 'received', v_body);
    select * into t from public.trades where id = p_id;
    if t.proposer_received and t.recipient_received then
      perform public.complete_trade(p_id);
      return 'completed';
    end if;
    return 'accepted';
  end if;

  raise exception 'Unknown action.';
end;
$$;
revoke all on function public.answer_trade(uuid, text, text) from public;
grant execute on function public.answer_trade(uuid, text, text) to authenticated;

-- Your trades, newest activity first, with the other person and whether you have something new.
create or replace function public.my_trades()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'status', t.status,
    'my_turn', t.turn_id = (select auth.uid()),
    'proposed_by_me', t.proposer_id = (select auth.uid()),
    'other_id', o.id,
    'other_name', nullif(btrim(o.display_name), ''),
    'other_avatar', o.avatar_url,
    'give', (select coalesce(sum(i.quantity), 0) from public.trade_items i where i.trade_id = t.id and i.from_id = (select auth.uid())),
    'get', (select coalesce(sum(i.quantity), 0) from public.trade_items i where i.trade_id = t.id and i.from_id <> (select auth.uid())),
    'unread', exists (select 1 from public.trade_notifications n where n.trade_id = t.id and n.user_id = (select auth.uid()) and n.read_at is null),
    'i_received', case when t.proposer_id = (select auth.uid()) then t.proposer_received else t.recipient_received end,
    'updated_at', t.updated_at
  ) order by t.updated_at desc), '[]'::jsonb)
  from (select * from public.trades x where (select auth.uid()) in (x.proposer_id, x.recipient_id) order by x.updated_at desc limit 300) t
  join public.profiles o on o.id = case when t.proposer_id = (select auth.uid()) then t.recipient_id else t.proposer_id end;
$$;
revoke all on function public.my_trades() from public;
grant execute on function public.my_trades() to authenticated;

-- One trade with its cards and log, or null when you are not in it. Opening it marks its notices read.
create or replace function public.trade_view(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  v_out jsonb;
begin
  select jsonb_build_object(
    'id', t.id,
    'status', t.status,
    'my_turn', t.turn_id = me,
    'proposed_by_me', t.proposer_id = me,
    'me', me,
    'other', jsonb_build_object('user_id', o.id, 'name', nullif(btrim(o.display_name), ''), 'avatar_url', o.avatar_url,
      'area', (select tp.area from public.trade_profiles tp where tp.user_id = o.id),
      'trading', exists (select 1 from public.trade_profiles tp where tp.user_id = o.id)),
    'i_received', case when t.proposer_id = me then t.proposer_received else t.recipient_received end,
    'they_received', case when t.proposer_id = me then t.recipient_received else t.proposer_received end,
    'created_at', t.created_at,
    'updated_at', t.updated_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('from_me', i.from_id = me, 'oracle_id', i.oracle_id,
      'printing_id', i.printing_id, 'finish', i.finish, 'quantity', i.quantity, 'printing_info', i.printing_info))
      from public.trade_items i where i.trade_id = t.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'mine', e.author_id = me,
      'system', e.author_id is null, 'body', e.body, 'at', e.created_at) order by e.id)
      from public.trade_events e where e.trade_id = t.id), '[]'::jsonb)
  ) into v_out
  from public.trades t
  join public.profiles o on o.id = case when t.proposer_id = me then t.recipient_id else t.proposer_id end
  where t.id = p_id and me in (t.proposer_id, t.recipient_id);
  if v_out is not null then
    update public.trade_notifications set read_at = now() where trade_id = p_id and user_id = me and read_at is null;
  end if;
  return v_out;
end;
$$;
revoke all on function public.trade_view(uuid) from public;
grant execute on function public.trade_view(uuid) to authenticated;

-- How many trades have something new for you (the header badge).
create or replace function public.trade_unread()
returns int
language sql stable security definer set search_path = '' as $$
  select count(distinct n.trade_id)::int from public.trade_notifications n where n.user_id = (select auth.uid()) and n.read_at is null;
$$;
revoke all on function public.trade_unread() from public;
grant execute on function public.trade_unread() to authenticated;

-- Block or unblock someone for trading. Blocking cancels open and accepted trades between you.
create or replace function public.block_trader(p_user uuid, p_on boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  tid uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_user is null or p_user = me then raise exception 'Pick someone else.'; end if;
  if not coalesce(p_on, false) then
    delete from public.trade_blocks where user_id = me and blocked_id = p_user;
    return false;
  end if;
  if (select count(*) from public.trade_blocks where user_id = me) >= 500 then raise exception 'You can block up to 500 people.'; end if;
  insert into public.trade_blocks (user_id, blocked_id) values (me, p_user) on conflict do nothing;
  for tid in select id from public.trades where status in ('open', 'accepted')
    and ((proposer_id = me and recipient_id = p_user) or (proposer_id = p_user and recipient_id = me)) loop
    update public.trades set status = 'cancelled', turn_id = null, closed_at = now() where id = tid;
    insert into public.trade_events (trade_id, author_id, kind) values (tid, me, 'cancel');
  end loop;
  return true;
end;
$$;
revoke all on function public.block_trader(uuid, boolean) from public;
grant execute on function public.block_trader(uuid, boolean) to authenticated;

-- People you blocked, for Settings.
create or replace function public.my_trade_blocks()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', b.blocked_id, 'name', nullif(btrim(p.display_name), '')) order by b.created_at desc), '[]'::jsonb)
  from public.trade_blocks b join public.profiles p on p.id = b.blocked_id
  where b.user_id = (select auth.uid());
$$;
revoke all on function public.my_trade_blocks() from public;
grant execute on function public.my_trade_blocks() to authenticated;

-- Report a person, from their trade page or a trade. 10 reports a day.
create or replace function public.report_trader(p_user uuid, p_trade uuid, p_reason text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  v text := btrim(coalesce(p_reason, ''));
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if char_length(v) = 0 then raise exception 'Say what happened.'; end if;
  if char_length(v) > 1000 then raise exception 'Keep it to 1000 characters.'; end if;
  if (select count(*) from public.trade_reports where reporter_id = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That is 10 reports today. Try again tomorrow.';
  end if;
  if p_trade is not null and not exists (select 1 from public.trades t where t.id = p_trade and me in (t.proposer_id, t.recipient_id)) then
    raise exception 'Trade not found.';
  end if;
  insert into public.trade_reports (trade_id, reporter_id, reported_id, reason) values (p_trade, me, p_user, v);
  return true;
end;
$$;
revoke all on function public.report_trader(uuid, uuid, text) from public;
grant execute on function public.report_trader(uuid, uuid, text) to authenticated;
