-- 원본에 일부 지역이 빠진 날(예: 2026-05-28~30은 제주도만)은 평균·전년 비교에서 빼고, 목록을 화면에 알려 준다.
create or replace function public.get_solar_dashboard(p_from date, p_to date, p_regions text[] default null)
returns jsonb language sql stable set search_path = ''
as $$
with b as materialized (
  select trade_date d, region r, total v, hours from public.solar_daily
  where trade_date between p_from and p_to and (p_regions is null or region = any(p_regions))
), rg as materialized (
  select name, first_date f, last_date l from public.solar_regions where p_regions is null or name = any(p_regions)
), dd as materialized (select d, sum(v) v, count(*) c from b group by d),
missing as materialized (  -- 그 날짜에 있어야 할 지역 수보다 적은 날
  select x.d, e.names from (select g::date d from generate_series(greatest(p_from, (select min(f) from rg))::timestamp, least(p_to, (select max(l) from rg))::timestamp, interval '1 day') g) x
  cross join lateral (select jsonb_agg(rg.name order by rg.name) names from rg
    where x.d between rg.f and rg.l and not exists (select 1 from b where b.d = x.d and b.r = rg.name)) e
  where e.names is not null
), ok as materialized (select d, v from dd where d not in (select d from missing)),
hh as materialized (
  select u.h::int h, sum(u.x) / nullif((select count(*) from ok), 0) v
  from b join ok using (d) cross join lateral unnest(b.hours) with ordinality u(x, h) group by u.h
), prev as (
  select s.trade_date d, sum(s.total) v from public.solar_daily s
  where s.trade_date between (p_from - interval '1 year')::date and (p_to - interval '1 year')::date
    and (p_regions is null or s.region = any(p_regions))
  group by s.trade_date
  having count(*) >= (select count(*) from rg where s.trade_date between rg.f and rg.l)
), yoy as (  -- 양쪽 해에 모두 온전히 있는 날짜끼리만 비교
  select count(*) days, sum(ok.v) cur, sum(prev.v) prv
  from ok join prev on prev.d = (ok.d - interval '1 year')::date
  where to_char(ok.d, 'MMDD') <> '0229'
)
select jsonb_build_object(
  'total', (select round(sum(v)::numeric, 3) from dd),
  'days', (select count(*) from dd),
  'full_days', (select count(*) from ok),
  'missing', (select coalesce(jsonb_agg(jsonb_build_array(d, names) order by d), '[]') from missing),
  'daily_avg', (select round(avg(v)::numeric, 3) from ok),
  'peak_hour', (select h from hh order by v desc nulls last, h limit 1),
  'peak_avg', (select round(max(v)::numeric, 3) from hh),
  'yoy', (select jsonb_build_object('days', days, 'current', round(cur::numeric, 3), 'previous', round(prv::numeric, 3),
            'pct', case when prv > 0 then round(((cur / prv - 1) * 100)::numeric, 1) end) from yoy),
  'daily', (select coalesce(jsonb_agg(jsonb_build_array(d, round(v::numeric, 2)) order by d), '[]') from dd),
  'monthly', (select coalesce(jsonb_agg(jsonb_build_array(m, v, n) order by m), '[]')
              from (select to_char(d, 'YYYY-MM') m, round(sum(v)::numeric, 1) v, count(*) n from dd group by 1) t),
  'regions', (select coalesce(jsonb_agg(jsonb_build_array(r, v) order by v desc), '[]')
              from (select r, round(sum(v)::numeric, 1) v from b group by r) t),
  'hourly', (select coalesce(jsonb_agg(jsonb_build_array(h, round(coalesce(v, 0)::numeric, 3)) order by h), '[]') from hh),
  'heatmap', (select coalesce(jsonb_agg(jsonb_build_array(d, vals) order by d), '[]')
              from (select d, jsonb_agg(round(x::numeric, 1) order by h) vals
                    from (select b.d, u.h, sum(u.x) x from b cross join lateral unnest(b.hours) with ordinality u(x, h)
                          where b.d > (select max(d) from dd) - 366 group by b.d, u.h) q
                    group by d having count(x) = 24) t)
);
$$;
