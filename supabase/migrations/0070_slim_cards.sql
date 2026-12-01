-- Refactor M1 part two (Dec 1, 2026): slimmer cards rows. Needs 0069 first, because cards_with_wording now
-- reads card_pool.oracle_norm instead of the cards column dropped here.
-- legalities keep only the commander entry (commander_status and commander_legal read it; card details fetch
-- the other formats live from Scryfall). image_uris keep only normal and art_crop, the only sizes card_summaries
-- reads. The nightly import and the single-card import write the same slim shape from now on.
-- The space comes back with a one-time vacuum full of cards after this runs.

drop index if exists public.cards_oracle_norm_trgm_idx;
alter table public.cards drop column if exists oracle_norm;

update public.cards
   set legalities = jsonb_strip_nulls(jsonb_build_object('commander', legalities->'commander'))
 where legalities - 'commander' <> '{}'::jsonb;
update public.cards
   set image_uris = jsonb_strip_nulls(jsonb_build_object('normal', image_uris->'normal', 'art_crop', image_uris->'art_crop'))
 where image_uris is not null and image_uris - 'normal' - 'art_crop' <> '{}'::jsonb;

