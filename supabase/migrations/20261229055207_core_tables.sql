-- ===== 관리자 =====
create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 로그인한 본인이 관리자인지만 알려 준다.
create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admins where user_id = (select auth.uid())); $$;

-- ===== 발전량 =====
create table public.solar_generation (
  trade_date date not null,
  trade_hour smallint not null check (trade_hour between 1 and 24),  -- 끝나는 시각 기준: 13 = 12~13시
  region text not null check (length(region) between 2 and 20),
  mwh numeric(14,6) not null check (mwh >= 0),
  updated_at timestamptz not null default now(),
  primary key (trade_date, trade_hour, region)
);

-- 지역 목록(새 지역이 생기면 자동 추가)
create table public.solar_regions (
  name text primary key,
  first_date date not null,
  last_date date not null
);

-- ===== 수집 로그 =====
create table public.collection_logs (
  id bigint generated always as identity primary key,
  job_type text not null check (job_type in ('recent','weekly','range','backfill')),
  status text not null default 'running' check (status in ('running','success','no_data','partial','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  target_from date,
  target_to date,
  rows_received integer not null default 0,
  rows_saved integer not null default 0,     -- 새로 넣거나 값이 바뀐 건수
  rows_rejected integer not null default 0,
  api_calls integer not null default 0,
  error text,
  rejected_samples jsonb
);
create index collection_logs_started_idx on public.collection_logs (started_at desc);

-- 하루 호출 횟수(한국 날짜 기준)
create table public.api_usage (
  usage_day date primary key,
  calls integer not null default 0 check (calls between 0 and 90)
);

-- 과거 데이터 수집 진행 위치
create table public.backfill_state (
  id boolean primary key default true check (id),
  next_page integer not null default 1,
  page_size integer not null default 3000,
  total_count integer,
  done boolean not null default false,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.backfill_state default values;

-- ===== 내 발전 기록 =====
create table public.my_plants (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  capacity_kw numeric(12,3) not null check (capacity_kw > 0),
  region text not null,
  updated_at timestamptz not null default now()
);
create table public.my_generation (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trade_date date not null,
  trade_hour smallint not null check (trade_hour between 1 and 24),
  kwh numeric(14,4) not null check (kwh >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, trade_date, trade_hour)
);

-- ===== RLS =====
alter table public.admins enable row level security;
alter table public.solar_generation enable row level security;
alter table public.solar_regions enable row level security;
alter table public.collection_logs enable row level security;
alter table public.api_usage enable row level security;
alter table public.backfill_state enable row level security;
alter table public.my_plants enable row level security;
alter table public.my_generation enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.solar_generation, public.solar_regions to anon, authenticated;
grant select on public.admins, public.collection_logs, public.api_usage, public.backfill_state to authenticated;
grant select, insert, update, delete on public.my_plants, public.my_generation to authenticated;
grant all on all tables in schema public to service_role;

create policy "본인 관리자 여부 조회" on public.admins for select to authenticated using (user_id = (select auth.uid()));
create policy "발전량 누구나 조회" on public.solar_generation for select to anon, authenticated using (true);
create policy "지역 누구나 조회" on public.solar_regions for select to anon, authenticated using (true);
create policy "로그 관리자만 조회" on public.collection_logs for select to authenticated using ((select public.is_admin()));
create policy "호출량 관리자만 조회" on public.api_usage for select to authenticated using ((select public.is_admin()));
create policy "과거수집 관리자만 조회" on public.backfill_state for select to authenticated using ((select public.is_admin()));
create policy "내 설비 본인만" on public.my_plants for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "내 발전기록 본인만" on public.my_generation for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ===== 수집 함수 전용 RPC (service_role만) =====
-- 호출 직전에 1회를 예약한다. 한도에 닿으면 null.
create function public.reserve_api_call(p_cap integer default 90) returns integer
language sql security definer set search_path = ''
as $$
  insert into public.api_usage as u (usage_day, calls)
  values ((now() at time zone 'Asia/Seoul')::date, 1)
  on conflict (usage_day) do update set calls = u.calls + 1
    where u.calls < least(p_cap, 90)
  returning calls;
$$;

-- 값이 달라진 행만 갱신하고, 저장·변경된 건수를 돌려준다.
create function public.upsert_generation(p_rows jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  insert into public.solar_generation as g (trade_date, trade_hour, region, mwh)
  select d, h, r, v from jsonb_to_recordset(p_rows) as x(d date, h smallint, r text, v numeric)
  on conflict (trade_date, trade_hour, region) do update
    set mwh = excluded.mwh, updated_at = now()
    where g.mwh is distinct from excluded.mwh;
  get diagnostics n = row_count;

  insert into public.solar_regions as s (name, first_date, last_date)
  select r, min(d), max(d) from jsonb_to_recordset(p_rows) as x(d date, r text) group by r
  on conflict (name) do update
    set first_date = least(s.first_date, excluded.first_date),
        last_date = greatest(s.last_date, excluded.last_date)
    where excluded.first_date < s.first_date or excluded.last_date > s.last_date;
  return n;
end $$;

-- 과거 수집이 겹쳐 돌지 않도록 잠근다.
create function public.claim_backfill() returns setof public.backfill_state
language sql security definer set search_path = ''
as $$
  update public.backfill_state set locked_until = now() + interval '4 minutes'
  where not done and (locked_until is null or locked_until < now())
  returning *;
$$;

revoke all on function public.reserve_api_call(integer), public.upsert_generation(jsonb), public.claim_backfill() from public, anon, authenticated;
grant execute on function public.reserve_api_call(integer), public.upsert_generation(jsonb), public.claim_backfill() to service_role;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- 1단계 확인에 쓴 9회를 오늘 사용량에 반영
insert into public.api_usage values ((now() at time zone 'Asia/Seoul')::date, 9);
