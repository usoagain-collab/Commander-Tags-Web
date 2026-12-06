-- Monthly check-in email becomes opt-in (David, Nov 30, 2026). New profiles start with it off; the sign-in card
-- checkbox turns it on through the auth callback. Accounts made before this were never asked, so they start off too.
alter table public.profiles alter column checkin_emails set default false;
update public.profiles set checkin_emails = false where checkin_emails;
