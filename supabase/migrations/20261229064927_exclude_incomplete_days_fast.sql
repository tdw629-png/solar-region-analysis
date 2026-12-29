-- 빠진 지역 찾기를 날짜마다 훑는 방식에서 한 번에 짝짓는 방식으로 바꾼다(결과 동일).
do $do$
declare d text := pg_get_functiondef('public.get_solar_dashboard'::regproc); a int; z int;
begin
  a := position('missing as materialized (' in d); z := position('), ok as materialized' in d);
  if a = 0 or z = 0 then raise exception '함수 내용이 예상과 다름'; end if;
  execute substr(d, 1, a - 1) || $q$missing as materialized (  -- 그 날짜에 있어야 할 지역이 빠진 날
  select x.d, jsonb_agg(rg.name order by rg.name) names
  from (select g::date d from generate_series(greatest(p_from, (select min(f) from rg))::timestamp, least(p_to, (select max(l) from rg))::timestamp, interval '1 day') g) x
  join rg on x.d between rg.f and rg.l
  left join b on b.d = x.d and b.r = rg.name
  where b.d is null group by x.d
$q$ || substr(d, z);
end $do$;
