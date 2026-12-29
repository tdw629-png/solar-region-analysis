"use client";
import { FunctionsHttpError, type User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { SignedIn, SignIn, useUser } from "@/components/Auth";
import { dateTime, daysBetween, num, today } from "@/lib/format";
import { supabase } from "@/lib/supabase";

type Stats = {
  last_success: string | null; latest_trade_date: string | null; runs_7d: number; ok_7d: number; saved_24h: number; received_24h: number; calls_today: number;
  backfill: { next_page: number; page_size: number; total_count: number | null; done: boolean };
};
type Log = {
  id: number; job_type: string; status: string; started_at: string; finished_at: string | null; target_from: string | null; target_to: string | null;
  rows_received: number; rows_saved: number; rows_rejected: number; api_calls: number; error: string | null; rejected_samples: { reason: string; row: unknown }[] | null;
};
type Result = { status: string; rows_received: number; rows_saved: number; rows_rejected: number; error: string | null; next_from?: string };
const JOB: Record<string, string> = { recent: "최근 2일", weekly: "최근 7일", range: "기간 지정", backfill: "과거 수집" };
const STATUS: Record<string, string> = { success: "✓ 성공", no_data: "– 데이터 없음", partial: "… 일부 완료", failed: "✕ 실패", running: "실행 중" };

export default function Page() {
  const user = useUser();
  return <><h1>관리자</h1>{user === null && <SignIn why="관리자 계정으로 로그인하세요." allowSignUp={false} />}{user && <Admin user={user} />}</>;
}

function Admin({ user }: { user: User }) {
  const [stats, setStats] = useState<Stats | null | undefined>(undefined), [logs, setLogs] = useState<Log[]>([]);
  const [onlyErrors, setOnlyErrors] = useState(false), [failed, setFailed] = useState(false);
  const [mode, setMode] = useState("recent"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    let q = supabase.from("collection_logs").select("*").order("id", { ascending: false }).limit(50);
    if (onlyErrors) q = q.or("status.eq.failed,rows_rejected.gt.0");
    const [s, l] = await Promise.all([supabase.rpc("get_collection_stats"), q]);
    setFailed(!!s.error || !!l.error);
    if (!s.error) setStats(s.data as Stats | null);
    setLogs((l.data as Log[]) ?? []);
  }, [onlyErrors]);
  useEffect(() => { load(); }, [load]);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg({ ok: true, text: "수집하고 있습니다. 최대 2분쯤 걸립니다." });
    let start = from, saved = 0, received = 0, rejected = 0;
    for (;;) {
      const { data, error } = await supabase.functions.invoke<Result>("collect-solar", { body: mode === "range" ? { mode, from: start, to } : { mode } });
      let r = data;
      if (error) r = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
      saved += r?.rows_saved ?? 0; received += r?.rows_received ?? 0; rejected += r?.rows_rejected ?? 0;
      const counts = `받은 행 ${num(received)}건, 저장·변경 ${num(saved)}건${rejected ? `, 제외 ${num(rejected)}건` : ""}`;
      if (error) { setMsg({ ok: false, text: `${r?.error ?? "수집 함수에 연결하지 못했습니다"} (${counts})` }); break; }
      if (r?.next_from) { start = r.next_from; setMsg({ ok: true, text: `${start}부터 이어서 수집합니다. ${counts}` }); continue; }
      setMsg({ ok: true, text: `${STATUS[r!.status] ?? r!.status}. ${counts}${r?.error ? `. ${r.error}` : ""}` });
      break;
    }
    setBusy(false); load();
  }

  if (failed) return <><SignedIn user={user} /><p className="card error" role="alert">수집 현황을 불러오지 못했습니다. <button onClick={load}>다시 시도</button></p></>;
  if (stats === undefined) return <p className="card sub">불러오는 중…</p>;
  if (stats === null) return <><SignedIn user={user} /><p className="card">이 계정에는 관리자 권한이 없습니다.</p></>;

  const days = mode === "range" && from && to && from <= to ? daysBetween(from, to) : 0, left = 90 - stats.calls_today;
  const b = stats.backfill, pages = b.total_count ? Math.ceil(b.total_count / b.page_size) : null;
  return (
    <>
      <SignedIn user={user} />
      <div className="kpis">
        <div className="kpi"><span className="sub small">최근 수집</span><b>{dateTime(stats.last_success)}</b><span className="sub small">최신 거래일 {stats.latest_trade_date ?? "–"}</span></div>
        <div className="kpi"><span className="sub small">24시간 수집 건수</span><b>{num(stats.received_24h)}<span>건</span></b><span className="sub small">저장·변경 {num(stats.saved_24h)}건</span></div>
        <div className="kpi"><span className="sub small">7일 성공률</span><b>{stats.runs_7d ? num((stats.ok_7d / stats.runs_7d) * 100, 1) : "–"}<span>%</span></b><span className="sub small">{num(stats.runs_7d)}회 중 {num(stats.ok_7d)}회</span></div>
        <div className="kpi"><span className="sub small">오늘 API 호출</span><b>{num(stats.calls_today)}<span>/ 90회</span></b><span className="sub small">재시도 포함</span></div>
        <div className="kpi"><span className="sub small">과거 수집</span><b>{b.done ? "완료" : pages ? `${num(((b.next_page - 1) / pages) * 100)}%` : "대기"}</b><span className="sub small">{pages ? `${num(b.next_page - 1)} / ${num(pages)}페이지` : "아직 시작 전"}</span></div>
      </div>

      <form className="card" onSubmit={run}>
        <div className="card-head"><h2>재수집</h2><span className="sub small">최근 2일·7일은 포털에 올라온 최신 날짜부터 셉니다</span></div>
        <div className="row">
          <label className="field">범위<select value={mode} onChange={(e) => setMode(e.target.value)} disabled={busy}><option value="recent">최근 2일</option><option value="weekly">최근 7일</option><option value="range">기간 지정</option></select></label>
          {mode === "range" && <>
            <label className="field">시작일<input type="date" required value={from} min="2021-01-01" max={to || today()} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="field">종료일<input type="date" required value={to} min={from || "2021-01-01"} max={today()} onChange={(e) => setTo(e.target.value)} /></label>
          </>}
          <button className="primary" disabled={busy || left <= 0 || days > left || days > 366}>{busy ? "수집 중…" : "다시 수집"}</button>
        </div>
        {days > 0 && <p className={`small ${days > left ? "error" : "sub"}`} style={{ marginTop: 10 }}>{num(days)}일이면 최소 {num(days)}회 호출합니다. 오늘 남은 횟수는 {num(left)}회입니다.</p>}
        {msg && <p className={msg.ok ? "" : "error"} role="status" style={{ marginTop: 10 }}>{msg.text}</p>}
      </form>

      <section className="card">
        <div className="card-head"><h2>수집 기록</h2><span className="chips"><button aria-pressed={!onlyErrors} onClick={() => setOnlyErrors(false)}>전체</button><button aria-pressed={onlyErrors} onClick={() => setOnlyErrors(true)}>오류만</button><button onClick={load}>새로고침</button></span></div>
        {!logs.length ? <p className="sub">{onlyErrors ? "오류가 없습니다." : "아직 기록이 없습니다."}</p> : (
          <div className="scroll"><table>
            <thead><tr><th>시작</th><th>종료</th><th>종류</th><th>대상일</th><th>결과</th><th className="r">받음</th><th className="r">저장</th><th className="r">제외</th><th className="r">호출</th><th>내용</th></tr></thead>
            <tbody>{logs.map((l) => (
              <tr key={l.id}>
                <td>{dateTime(l.started_at)}</td><td>{dateTime(l.finished_at)}</td><td>{JOB[l.job_type]}</td>
                <td>{l.target_from ? (l.target_from === l.target_to ? l.target_from : `${l.target_from} ~ ${l.target_to}`) : "–"}</td>
                <td className={l.status === "failed" ? "error" : l.status === "success" ? "ok" : ""}>{STATUS[l.status]}</td>
                <td className="r">{num(l.rows_received)}</td><td className="r">{num(l.rows_saved)}</td><td className={`r ${l.rows_rejected ? "error" : ""}`}>{num(l.rows_rejected)}</td><td className="r">{l.api_calls}</td>
                <td className="wraps">{l.error ?? ""}{l.rejected_samples && <details style={{ margin: 0 }}><summary>제외한 값 보기</summary>{l.rejected_samples.slice(0, 20).map((s, i) => <div key={i} className="small">{s.reason}: <code>{JSON.stringify(s.row)}</code></div>)}</details>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
