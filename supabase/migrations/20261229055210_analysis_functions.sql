-- 모두 호출자 권한으로 실행되어 RLS가 그대로 적용된다.

-- 분석 화면 데이터 한 번에 조회
create function public.get_solar_dashboard(p_from date, p_to date, p_regions text[] default null)
returns jsonb language sql stable set search_path = ''
as $$
with b as materialized (
  select trade_date d, trade_hour h, region r, mwh v from public.solar_generation
  where trade_date between p_from and p_to and (p_regions is null or region = any(p_regions))
), dh as materialized (select d, h, sum(v) v from b group by d, h),
dd as materialized (select d, sum(v) v from dh group by d),
hh as (select h, sum(v) / nullif((select count(*) from dd), 0) v from dh group by h),
prev as (
  select trade_date d, sum(mwh) v from public.solar_generation
  where trade_date between (p_from - interval '1 year')::date and (p_to - interval '1 year')::date
    and (p_regions is null or region = any(p_regions))
  group by trade_date
), yoy as (  -- 양쪽 해에 모두 있는 날짜끼리만 비교
  select count(*) days, sum(dd.v) cur, sum(prev.v) prv
  from dd join prev on prev.d = (dd.d - interval '1 year')::date
  where to_char(dd.d, 'MMDD') <> '0229'
)
select jsonb_build_object(
  'total', (select round(sum(v), 3) from dd),
  'days', (select count(*) from dd),
  'daily_avg', (select round(avg(v), 3) from dd),
  'peak_hour', (select h from hh order by v desc, h limit 1),
  'peak_avg', (select round(max(v), 3) from hh),
  'yoy', (select jsonb_build_object('days', days, 'current', round(cur, 3), 'previous', round(prv, 3),
            'pct', case when prv > 0 then round((cur / prv - 1) * 100, 1) end) from yoy),
  'daily', (select coalesce(jsonb_agg(jsonb_build_array(d, round(v, 2)) order by d), '[]') from dd),
  'monthly', (select coalesce(jsonb_agg(jsonb_build_array(m, v, n) order by m), '[]')
              from (select to_char(d, 'YYYY-MM') m, round(sum(v), 1) v, count(*) n from dd group by 1) t),
  'regions', (select coalesce(jsonb_agg(jsonb_build_array(r, v) order by v desc), '[]')
              from (select r, round(sum(v), 1) v from b group by r) t),
  'hourly', (select coalesce(jsonb_agg(jsonb_build_array(h, round(v, 3)) order by h), '[]') from hh),
  'heatmap', (select coalesce(jsonb_agg(jsonb_build_array(d, vals) order by d), '[]')
              from (select d, jsonb_agg(round(v, 1) order by h) vals from dh
                    where d > (select max(d) from dd) - 366 group by d having count(*) = 24) t)
);
$$;

-- CSV 내려받기(화면에서 한 달씩 나눠 호출)
create function public.get_solar_csv(p_from date, p_to date, p_regions text[] default null)
returns text language sql stable set search_path = ''
as $$
  select string_agg(trade_date || ',' || trade_hour || ',' || region || ',' || mwh, E'\n' order by trade_date, trade_hour, region)
  from public.solar_generation
  where trade_date between p_from and least(p_to, p_from + 31)
    and (p_regions is null or region = any(p_regions));
$$;

-- 내 발전과 지역 비교: 둘 다 있는 날짜로만 비중·지수를 계산
create function public.get_my_comparison(p_from date, p_to date, p_region text)
returns jsonb language sql stable set search_path = ''
as $$
with me as materialized (
  select trade_date d, trade_hour h, kwh v from public.my_generation
  where user_id = (select auth.uid()) and trade_date between p_from and p_to
), my_d as (select d, sum(v) v, count(*) n from me group by d),
rg as materialized (
  select trade_date d, trade_hour h, mwh v from public.solar_generation
  where region = p_region and trade_date in (select d from my_d)
), rg_d as (select d, sum(v) v from rg group by d),
common as materialized (
  select my_d.d, my_d.v mine, rg_d.v region,
         avg(my_d.v) over () mine_avg, avg(rg_d.v) over () region_avg
  from my_d join rg_d using (d)
), hours as (
  select h, coalesce(m.v, 0) m, coalesce(r.v, 0) r
  from generate_series(1, 24) h
  left join (select h, sum(v) v from me where d in (select d from common) group by h) m using (h)
  left join (select h, sum(v) v from rg group by h) r using (h)
)
select jsonb_build_object(
  'my_days', (select count(*) from my_d),
  'incomplete_days', (select count(*) from my_d where n < 24),
  'my_total', (select round(sum(v), 2) from my_d),
  'common_days', (select count(*) from common),
  'my_daily', (select coalesce(jsonb_agg(jsonb_build_array(d, round(v, 2)) order by d), '[]') from my_d),
  'index', (select coalesce(jsonb_agg(jsonb_build_array(d,
              round(mine / nullif(mine_avg, 0) * 100, 1), round(region / nullif(region_avg, 0) * 100, 1)) order by d), '[]') from common),
  'shares', (select coalesce(jsonb_agg(jsonb_build_array(h,
              round(m / nullif(sum_m, 0) * 100, 2), round(r / nullif(sum_r, 0) * 100, 2)) order by h), '[]')
             from (select *, sum(m) over () sum_m, sum(r) over () sum_r from hours) t)
);
$$;

-- 관리자 화면 요약
create function public.get_collection_stats() returns jsonb
language sql stable set search_path = ''
as $$
select case when not public.is_admin() then null else jsonb_build_object(
  'last_success', (select max(finished_at) from public.collection_logs where status in ('success','no_data')),
  'latest_trade_date', (select max(last_date) from public.solar_regions),
  'runs_7d', (select count(*) from public.collection_logs where started_at > now() - interval '7 days' and status <> 'running'),
  'ok_7d', (select count(*) from public.collection_logs where started_at > now() - interval '7 days' and status in ('success','no_data')),
  'saved_24h', (select coalesce(sum(rows_saved), 0) from public.collection_logs where started_at > now() - interval '24 hours'),
  'received_24h', (select coalesce(sum(rows_received), 0) from public.collection_logs where started_at > now() - interval '24 hours'),
  'calls_today', (select coalesce(max(calls), 0) from public.api_usage where usage_day = (now() at time zone 'Asia/Seoul')::date),
  'backfill', (select to_jsonb(b) - 'id' - 'locked_until' from public.backfill_state b)
) end;
$$;

revoke all on function public.get_solar_dashboard(date, date, text[]), public.get_solar_csv(date, date, text[]),
  public.get_my_comparison(date, date, text), public.get_collection_stats() from public, anon, authenticated;
grant execute on function public.get_solar_dashboard(date, date, text[]), public.get_solar_csv(date, date, text[]) to anon, authenticated;
grant execute on function public.get_my_comparison(date, date, text), public.get_collection_stats() to authenticated;
