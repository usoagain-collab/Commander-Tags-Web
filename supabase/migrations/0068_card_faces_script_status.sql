-- Rules engine PR 6: printed faces for the card compiler and the engine, and each card script status.
-- Both tables were approved with the engine design (docs/engine-design.md, sections 2 and 9).
-- card_faces is rebuilt by the daily Scryfall import inside its tag transaction (one row per face; single-face
-- cards get one row, face_index 0). power and toughness are text because of values like a star or 1+star.
-- card_script_status is written only by the card compiler with the service-role key; everyone may read it
-- (the coverage meter shows on any deck).
-- Note for the migration runner: keep comments free of quote characters.

create table public.card_faces (
  oracle_id       uuid not null references public.cards (oracle_id) on delete cascade,
  face_index      smallint not null,
  name            text not null,
  mana_cost       text,
  type_line       text not null,
  oracle_text     text not null default '',
  power           text,
  toughness       text,
  loyalty         text,
  defense         text,
  colors          text[] not null default '{}',
  color_indicator text[],
  primary key (oracle_id, face_index)
);

alter table public.card_faces enable row level security;
create policy "Anyone reads card faces" on public.card_faces for select to anon, authenticated using (true);
revoke all on public.card_faces from anon, authenticated;
grant select on public.card_faces to anon, authenticated;

create table public.card_script_status (
  oracle_id        uuid primary key references public.cards (oracle_id) on delete cascade,
  status           text not null check (status in ('queued', 'automated', 'manual', 'failed')),
  script_hash      text,
  language_version text,
  engine_version   text,
  missing_blocks   text[] not null default '{}',
  attempts         smallint not null default 0,
  oracle_hash      text,
  updated_at       timestamptz not null default now()
);

alter table public.card_script_status enable row level security;
create policy "Anyone reads card script status" on public.card_script_status for select to anon, authenticated using (true);
revoke all on public.card_script_status from anon, authenticated;
grant select on public.card_script_status to anon, authenticated;
