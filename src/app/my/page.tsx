"use client";
import type { User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { SignedIn, SignIn, useUser } from "@/components/Auth";
import { Bars, Card, Lines } from "@/components/charts";
import { download, hourRange, num } from "@/lib/format";
import { decodeCsv, type HourMode, type ParseResult, parseMyCsv } from "@/lib/my-csv";
import { supabase } from "@/lib/supabase";

type Comparison = {
  my_days: number; incomplete_days: number; my_total: number | null; common_days: number;
  my_daily: [string, number][]; index: [string, number | null, number | null][]; shares: [number, number | null, number | null][];
};
const TEMPLATE = "날짜,시간,발전량(kWh)\n2026-11-09,12,41.5\n2026-11-09,13,48.2\n2026-11-09,14,46.9";

export default function Page() {
  const user = useUser();
  return (
    <>
      <div><h1>내 발전 비교</h1><p className="sub">내 발전 패턴이 우리 지역과 얼마나 비슷한지 봅니다. 올린 기록은 본인만 볼 수 있습니다.</p></div>
      <p className="notice">지역 값은 <b>전력시장 회원 발전소만</b> 더한 합계입니다. 한전과 직접 거래하는 발전소와 자가용 설비는 빠져 있습니다. 규모가 달라 발전량을 그대로 비교하지 않고, 시간대별 비중과 기간 평균 대비 지수로 비교합니다.</p>
      {user === null && <SignIn why="내 발전 기록을 저장하고 비교하려면 로그인하세요." />}
      {user && <My user={user} />}
    </>
  );
}

function My({ user }: { user: User }) {
  const [regions, setRegions] = useState<string[]>([]);
  const [capacity, setCapacity] = useState(""), [region, setRegion] = useState(""), [saved, setSaved] = useState<{ capacity: number; region: string } | null>(null);
  const [range, setRange] = useState<{ min: string; max: string } | null>(null);
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [cmp, setCmp] = useState<Comparison | null>(null), [version, setVersion] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [text, setText] = useState(""), [mode, setMode] = useState<HourMode>("auto"), [parsed, setParsed] = useState<ParseResult | null>(null), [busy, setBusy] = useState("");

  const loadRange = useCallback(async () => {
    const pick = (ascending: boolean) => supabase.from("my_generation").select("trade_date").order("trade_date", { ascending }).limit(1);
    const [a, b] = await Promise.all([pick(true), pick(false)]);
    if (a.error || b.error) { setMsg({ ok: false, text: "내 기록을 불러오지 못했습니다. 새로고침해 주세요." }); return; }
    const r = a.data[0] ? { min: a.data[0].trade_date as string, max: b.data[0].trade_date as string } : null;
    setRange(r); setFrom(r?.min ?? ""); setTo(r?.max ?? ""); setVersion((v) => v + 1);
    if (!r) setCmp(null);
  }, []);

  useEffect(() => {
    supabase.from("solar_regions").select("name").order("name").then(({ data }) => setRegions((data ?? []).map((r) => r.name)));
    supabase.from("my_plants").select("capacity_kw, region").eq("user_id", user.id).maybeSingle().then(({ data }) => {
      if (data) { setCapacity(String(data.capacity_kw)); setRegion(data.region); setSaved({ capacity: Number(data.capacity_kw), region: data.region }); }
    });
    loadRange();
  }, [user.id, loadRange]);

  useEffect(() => { setParsed(text ? parseMyCsv(text, mode) : null); }, [text, mode]);

  useEffect(() => {
    if (!saved || !from || !to || from > to) return;
    let stale = false;
    supabase.rpc("get_my_comparison", { p_from: from, p_to: to, p_region: saved.region }).then(({ data, error }) => {
      if (stale) return;
      if (error) setMsg({ ok: false, text: "비교 결과를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
      else setCmp(data as Comparison);
    });
    return () => { stale = true; };
  }, [saved, from, to, version]);

  async function savePlant(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("my_plants").upsert({ user_id: user.id, capacity_kw: Number(capacity), region, updated_at: new Date().toISOString() });
    if (!error) setSaved({ capacity: Number(capacity), region });
    setMsg(error ? { ok: false, text: "설비 정보를 저장하지 못했습니다." } : { ok: true, text: "설비 정보를 저장했습니다." });
  }

  async function upload() {
    if (!parsed) return;
    const rows = parsed.rows.map((r) => ({ ...r, user_id: user.id, updated_at: new Date().toISOString() }));
    for (let i = 0; i < rows.length; i += 1000) {
      setBusy(`저장 중 ${Math.round((i / rows.length) * 100)}%`);
      const { error } = await supabase.from("my_generation").upsert(rows.slice(i, i + 1000));
      if (error) { setBusy(""); setMsg({ ok: false, text: `${num(i)}건까지 저장하고 멈췄습니다. 다시 올리면 이어서 덮어씁니다.` }); loadRange(); return; }
    }
    setBusy(""); setText(""); setMsg({ ok: true, text: `${num(rows.length)}건을 저장했습니다.` });
    loadRange();
  }

  const [confirming, setConfirming] = useState(false);
  async function removeAll() {
    const { error } = await supabase.from("my_generation").delete().eq("user_id", user.id);
    setConfirming(false);
    setMsg(error ? { ok: false, text: "삭제하지 못했습니다." } : { ok: true, text: "내 발전 기록을 모두 삭제했습니다." });
    loadRange();
  }

  const hours = cmp && saved && cmp.my_days ? (cmp.my_total ?? 0) / saved.capacity / cmp.my_days : null;
  const pair = (label: string) => [{ key: "me", label: "내 설비", color: "var(--s1)" }, { key: "rg", label, color: "var(--s2)" }];
  return (
    <>
      <SignedIn user={user} />
      <div className="grid2">
        <form className="card" onSubmit={savePlant}>
          <div className="card-head"><h2>1. 내 설비</h2></div>
          <div className="row">
            <label className="field">설비용량(kW)<input type="number" required min="0.001" step="any" value={capacity} onChange={(e) => setCapacity(e.target.value)} style={{ width: 130 }} /></label>
            <label className="field">비교할 지역<select required value={region} onChange={(e) => setRegion(e.target.value)}><option value="">선택</option>{regions.map((r) => <option key={r}>{r}</option>)}</select></label>
            <button className="primary">저장</button>
          </div>
        </form>
        <section className="card" style={{ display: "grid", gap: 10 }}>
          <div className="card-head" style={{ margin: 0 }}><h2>2. 발전량 CSV</h2><button style={{ minHeight: 32 }} onClick={() => download("내발전량_양식.csv", TEMPLATE)}>양식 받기</button></div>
          <p className="sub small">첫 줄에 날짜, 시간, 발전량(kWh) 열 이름이 필요합니다. 같은 날짜·시간을 다시 올리면 새 값으로 바뀝니다.</p>
          <input type="file" accept=".csv,text/csv" aria-label="CSV 파일 선택" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setMsg(null); setText(decodeCsv(await f.arrayBuffer())); } e.target.value = ""; }} />
          {parsed && (
            <>
              <label className="field">시간 표기<select value={mode} onChange={(e) => setMode(e.target.value as HourMode)}>
                <option value="auto">자동 ({parsed.mode === "end" ? "1~24시, 끝나는 시각" : "0~23시, 시작 시각"})</option>
                <option value="end">1~24시, 끝나는 시각 (13 = 12~13시)</option><option value="start">0~23시, 시작 시각 (12 = 12~13시)</option>
              </select></label>
              {parsed.guessed && parsed.rows.length > 0 && <p className="small">파일에 0시나 24시가 없어 끝나는 시각으로 봤습니다. 시작 시각이라면 바꿔 주세요.</p>}
              <p>저장할 수 있는 행 <b>{num(parsed.rows.length)}건</b>{parsed.errors.length > 0 && <span className="error">, 제외 {num(parsed.errors.length)}건</span>}</p>
              {parsed.errors.length > 0 && <ul className="small error" style={{ margin: 0, paddingLeft: 18 }}>{parsed.errors.slice(0, 5).map((x) => <li key={x}>{x}</li>)}{parsed.errors.length > 5 && <li>외 {num(parsed.errors.length - 5)}건</li>}</ul>}
              <div className="row"><button className="primary" disabled={!parsed.rows.length || !!busy} onClick={upload}>{busy || "저장"}</button><button disabled={!!busy} onClick={() => setText("")}>취소</button></div>
            </>
          )}
        </section>
      </div>
      {msg && <p className={`card ${msg.ok ? "ok" : "error"}`} role="status">{msg.text}</p>}

      {range && (
        <section className="card row" aria-label="비교 기간">
          <label className="field">시작일<input type="date" value={from} min={range.min} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field">종료일<input type="date" value={to} min={from} max={range.max} onChange={(e) => setTo(e.target.value)} /></label>
          <span className="sub small">내 기록: {range.min} ~ {range.max}</span>
          <span style={{ marginLeft: "auto" }}>{confirming ? <><span className="error small">되돌릴 수 없습니다. </span><button onClick={removeAll}>모두 삭제</button> <button onClick={() => setConfirming(false)}>취소</button></> : <button onClick={() => setConfirming(true)}>내 기록 삭제</button>}</span>
        </section>
      )}
      {range && !saved && <p className="card">설비용량과 지역을 저장하면 비교 결과가 나옵니다.</p>}

      {cmp && saved && cmp.my_days > 0 && (
        <>
          <div className="kpis">
            <div className="kpi"><span className="sub small">내 총발전량</span><b>{num(cmp.my_total, 1)}<span>kWh</span></b><span className="sub small">{num(cmp.my_days)}일 합계</span></div>
            <div className="kpi"><span className="sub small">kW당 발전시간</span><b>{num(hours, 2)}<span>시간/일</span></b><span className="sub small">일평균 발전량 ÷ {num(saved.capacity, 1)}kW</span></div>
            <div className="kpi"><span className="sub small">지역과 겹치는 날</span><b>{num(cmp.common_days)}<span>일</span></b><span className="sub small">이 날짜로만 비교합니다</span></div>
          </div>
          {cmp.incomplete_days > 0 && <p className="notice">24시간이 다 채워지지 않은 날이 {num(cmp.incomplete_days)}일 있습니다. 빠진 시간은 0으로 계산되어 값이 낮게 나올 수 있습니다.</p>}
          {cmp.common_days === 0 ? <p className="card">이 기간에는 {saved.region} 데이터가 아직 없습니다. 지역 데이터는 한두 달 늦게 공개되므로, 공개된 뒤 자동으로 비교됩니다.</p> : (
            <div className="grid2">
              <Card title="시간대별 비중" note="하루 발전량을 100%로 봤을 때" table={{ head: ["시간", "내 설비(%)", `${saved.region}(%)`], rows: cmp.shares.map(([h, m, r]) => [hourRange(h), num(m, 2), num(r, 2)]) }}>
                <Lines data={cmp.shares.map(([h, me, rg]) => ({ h, me, rg }))} x="h" series={pair(saved.region)} unit="%" xLabel={(h) => `${h}시`} tipLabel={(h) => hourRange(Number(h))} />
              </Card>
              <Card title="기간 평균 대비 지수" note="각자의 기간 평균 = 100" table={{ head: ["날짜", "내 설비", saved.region], rows: cmp.index.map(([d, m, r]) => [d, num(m, 1), num(r, 1)]) }}>
                <Lines data={cmp.index.map(([d, me, rg]) => ({ d, me, rg }))} x="d" series={pair(saved.region)} unit="%" reference={100} xLabel={(d) => d.slice(5).replace("-", ".")} />
              </Card>
            </div>
          )}
          <Card title="내 설비의 kW당 발전시간" note="시간/일" table={{ head: ["날짜", "발전량(kWh)", "발전시간"], rows: cmp.my_daily.map(([d, v]) => [d, num(v, 1), num(v / saved.capacity, 2)]) }}>
            <Bars data={cmp.my_daily.map(([d, v]) => ({ d, v: v / saved.capacity }))} x="d" series={{ key: "v", label: "발전시간", color: "var(--s1)" }} unit="시간" digits={2} xLabel={(d) => d.slice(5).replace("-", ".")} />
          </Card>
        </>
      )}
    </>
  );
}
