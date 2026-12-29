create extension if not exists pg_cron;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'project_url') then
    perform vault.create_secret('https://zyoajaxrpsyxinvedxgm.supabase.co', 'project_url', '수집 함수 주소');
  end if;
end $$;

-- Cron과 DB 관리자만 쓰는 호출 함수(private 스키마는 외부 API에 노출되지 않는다)
create or replace function private.invoke_collector(p_body jsonb) returns bigint
language sql security definer set search_path = ''
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/collect-solar',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := p_body,
    timeout_milliseconds := 150000);
$$;
revoke all on function private.invoke_collector(jsonb) from public, anon, authenticated;
