-- Cron 시각은 UTC. 한국 시각 = UTC + 9시간
-- 매시 7분: 포털 최신 거래일부터 2일
select cron.schedule('solar-recent-hourly', '7 * * * *', $$select private.invoke_collector('{"mode":"recent"}')$$);
-- 매일 04:23(한국): 최신 거래일부터 7일
select cron.schedule('solar-weekly-daily', '23 19 * * *', $$select private.invoke_collector('{"mode":"weekly"}')$$);
-- 20분마다 과거 수집(하루 총 60회까지만 쓰고, 끝나면 자동으로 아무 일도 하지 않음)
select cron.schedule('solar-backfill', '15,35,55 * * * *', $$select private.invoke_collector('{"mode":"backfill"}') where exists (select 1 from public.backfill_state where not done)$$);
-- 매주 월요일: 180일 지난 로그와 Cron 실행 이력 정리
select cron.schedule('solar-log-cleanup', '41 18 * * 0', $$delete from public.collection_logs where started_at < now() - interval '180 days'; delete from cron.job_run_details where end_time < now() - interval '30 days'$$);
