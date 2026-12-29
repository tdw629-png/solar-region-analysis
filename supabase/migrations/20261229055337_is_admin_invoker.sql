-- admins 테이블의 "본인만 조회" 정책으로 충분하므로 호출자 권한으로 바꾼다.
create or replace function public.is_admin() returns boolean
language sql stable security invoker set search_path = ''
as $$ select exists (select 1 from public.admins where user_id = (select auth.uid())); $$;
