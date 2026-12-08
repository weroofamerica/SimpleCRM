-- Invited people skip the confirmation email: the invite was emailed to that exact address, and only
-- its recipient has the invite link, so opening it proves they own the address (the same proof a
-- confirmation link gives). The app signs them up, calls this, then signs them in.
create function public.finish_invited_signup(invite_token text, new_password text) returns text
language plpgsql security definer set search_path = public, extensions, auth as $$
declare i invites; u auth.users;
begin
  select * into i from invites where token = invite_token;
  if not found or i.revoked_at is not null or i.accepted_at is not null or i.expires_at < now() then
    raise exception 'This invite is no longer open. Ask for a new one.';
  end if;
  if length(coalesce(new_password, '')) < 8 then raise exception 'Use at least 8 characters for the password'; end if;
  select * into u from auth.users where lower(email) = i.email;
  if not found then raise exception 'Create the account first'; end if;
  -- An account that already confirmed its email keeps its own password: they just sign in.
  if u.email_confirmed_at is not null then return 'already_confirmed'; end if;
  update auth.users set email_confirmed_at = now(), encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
    where id = u.id;
  return 'confirmed';
end $$;

revoke all on function public.finish_invited_signup(text, text) from public;
grant execute on function public.finish_invited_signup(text, text) to anon, authenticated;
