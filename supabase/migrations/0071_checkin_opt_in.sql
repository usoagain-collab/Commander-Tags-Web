-- Monthly check-in email becomes opt-in (David, Nov 30, 2026). New profiles start with it off; the sign-in card
-- checkbox turns it on through the auth callback. Existing accounts keep their setting.
alter table public.profiles alter column checkin_emails set default false;
