-- 날짜·지역별 요약(24시간 값을 배열 한 줄로). 전체 기간 분석을 빠르게 하기 위한 사본이며 수집할 때 함께 갱신된다.
lock table public.solar_generation in share row exclusive mode;

create table public.solar_daily (
  trade_date date not null,
  region text not null,
  total double precision not null,
  hours double precision[] not null check (cardinality(hours) = 24),
  primary key (trade_date, region)
);
alter table public.solar_daily enable row level security;
revoke all on public.solar_daily from anon, authenticated;
grant select on public.solar_daily to anon, authenticated;
grant all on public.solar_daily to service_role;
create policy "일별 요약 누구나 조회" on public.solar_daily for select to anon, authenticated using (true);

insert into public.solar_daily
select k.trade_date, k.region, sum(g.mwh), array_agg(g.mwh::float8 order by h.h)
from (select distinct trade_date, region from public.solar_generation) k
cross join generate_series(1, 24) h(h)
left join public.solar_generation g on g.trade_date = k.trade_date and g.region = k.region and g.trade_hour = h.h
group by 1, 2;

create or replace function public.upsert_generation(p_rows jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  with changed as (
    insert into public.solar_generation as g (trade_date, trade_hour, region, mwh)
    select d, h, r, v from jsonb_to_recordset(p_rows) as x(d date, h smallint, r text, v numeric)
    order by d, h, r
    on conflict (trade_date, trade_hour, region) do update
      set mwh = excluded.mwh, updated_at = now()
      where g.mwh is distinct from excluded.mwh
    returning 1
  ) select count(*) into n from changed;

  if n > 0 then
    insert into public.solar_daily as s
    select k.d, k.r, sum(g.mwh), array_agg(g.mwh::float8 order by h.h)
    from (select distinct d, r from jsonb_to_recordset(p_rows) as x(d date, r text)) k
    cross join generate_series(1, 24) h(h)
    left join public.solar_generation g on g.trade_date = k.d and g.trade_hour = h.h and g.region = k.r
    group by k.d, k.r order by k.d, k.r
    on conflict (trade_date, region) do update set total = excluded.total, hours = excluded.hours
      where s.hours is distinct from excluded.hours;

    insert into public.solar_regions as s (name, first_date, last_date)
    select r, min(d), max(d) from jsonb_to_recordset(p_rows) as x(d date, r text) group by r order by r
    on conflict (name) do update
      set first_date = least(s.first_date, excluded.first_date),
          last_date = greatest(s.last_date, excluded.last_date)
      where excluded.first_date < s.first_date or excluded.last_date > s.last_date;
  end if;
  return n;
end $$;

create or replace function public.get_solar_dashboard(p_from date, p_to date, p_regions text[] default null)
returns jsonb language sql stable set search_path = ''
as $$
with b as materialized (
  select trade_date d, region r, total v, hours from public.solar_daily
  where trade_date between p_from and p_to and (p_regions is null or region = any(p_regions))
), dd as materialized (select d, sum(v) v from b group by d),
hh as materialized (
  select u.h::int h, sum(u.x) / nullif((select count(*) from dd), 0) v
  from b cross join lateral unnest(b.hours) with ordinality u(x, h) group by u.h
), prev as (
  select trade_date d, sum(total) v from public.solar_daily
  where trade_date between (p_from - interval '1 year')::date and (p_to - interval '1 year')::date
    and (p_regions is null or region = any(p_regions))
  group by trade_date
), yoy as (  -- 양쪽 해에 모두 있는 날짜끼리만 비교
  select count(*) days, sum(dd.v) cur, sum(prev.v) prv
  from dd join prev on prev.d = (dd.d - interval '1 year')::date
  where to_char(dd.d, 'MMDD') <> '0229'
)
select jsonb_build_object(
  'total', (select round(sum(v)::numeric, 3) from dd),
  'days', (select count(*) from dd),
  'daily_avg', (select round(avg(v)::numeric, 3) from dd),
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
