create extension if not exists pg_net with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'cron_secret',
      'Cron이 수집 함수를 부를 때 쓰는 비밀값');
  end if;
end $$;

create or replace function public.verify_cron_secret(p_secret text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select extensions.digest(decrypted_secret, 'sha256') = extensions.digest(p_secret, 'sha256')
       from vault.decrypted_secrets where name = 'cron_secret'), false);
$$;
revoke all on function public.verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;
