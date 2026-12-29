"use client";
import { useEffect, useState } from "react";
import { Bars, Card, Lines, RankBars } from "@/components/charts";
import Heatmap from "@/components/Heatmap";
import { addDays, daysBetween, download, energy, hourRange, num } from "@/lib/format";
import { supabase } from "@/lib/supabase";

type Dashboard = {
  total: number | null; days: number; full_days: number; missing: [string, string[]][]; daily_avg: number | null; peak_hour: number | null; peak_avg: number | null;
  yoy: { days: number; pct: number | null };
  daily: [string, number][]; monthly: [string, number, number][]; regions: [string, number][]; hourly: [number, number][]; heatmap: [string, number[]][];
};
type Region = { name: string; first_date: string; last_date: string };
const PRESETS = [["30일", 30], ["90일", 90], ["1년", 365]] as const;
const MERGED = "전남광주통합특별시";

export default function Page() {
  const [regions, setRegions] = useState<Region[] | null>(null);
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [csv, setCsv] = useState("");

  const first = regions?.length ? regions.map((r) => r.first_date).sort()[0] : "";
  const last = regions?.length ? regions.map((r) => r.last_date).sort().at(-1)! : "";

  useEffect(() => {
    supabase.from("solar_regions").select("name, first_date, last_date").order("name").then(({ data, error }) => {
      if (error) { setError("데이터를 불러오지 못했습니다. 잠시 후 새로고침해 주세요."); setLoading(false); return; }
      setRegions(data);
      if (!data.length) { setLoading(false); return; }
      const end = data.map((r) => r.last_date).sort().at(-1)!;
      setTo(end); setFrom(addDays(end, -29));
    });
  }, []);

  const valid = !!from && !!to && from <= to;
  useEffect(() => {
    if (!valid) return;
    let stale = false;
    setLoading(true); setError("");
    supabase.rpc("get_solar_dashboard", { p_from: from, p_to: to, p_regions: picked.length ? picked : null }).then(({ data, error }) => {
      if (stale) return;
      if (error) setError("분석 결과를 불러오지 못했습니다. 기간을 줄이거나 잠시 후 다시 시도해 주세요.");
      else setData(data as Dashboard);
      setLoading(false);
    });
    return () => { stale = true; };
  }, [from, to, picked, valid]);

  async function exportCsv() {
    const parts: string[] = [];
    const total = daysBetween(from, to);
    for (let d = from; d <= to; d = addDays(d, 31)) {
      setCsv(`${Math.min(99, Math.round((daysBetween(from, d) / total) * 100))}%`);
      const end = addDays(d, 30);
      const { data, error } = await supabase.rpc("get_solar_csv", { p_from: d, p_to: end < to ? end : to, p_regions: picked.length ? picked : null });
      if (error) { setCsv(""); setError("CSV를 만들지 못했습니다. 다시 시도해 주세요."); return; }
      if (data) parts.push(data);
    }
    setCsv("");
    download(`태양광발전량_${from}_${to}.csv`, ["거래일,거래시간,지역,발전량(MWh)", ...parts].join("\n"));
  }

  if (regions && !regions.length) return <><h1>발전량 분석</h1><p className="card">아직 수집된 데이터가 없습니다.</p></>;
  const toggle = (r: string) => setPicked((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]));
  const [total, totalUnit] = energy(data?.total), [avg, avgUnit] = energy(data?.daily_avg);
  const mergedFrom = regions?.find((r) => r.name === MERGED)?.first_date;
  const affected = !!mergedFrom && [MERGED, "전라남도", "광주시"].some((r) => picked.includes(r));

  return (
    <>
      <div><h1>발전량 분석</h1>{last && <p className="sub">{first}부터 {last}까지 수집했습니다. 전력거래소가 늦게 공개해 최신 날짜가 오늘과 차이 납니다.</p>}</div>

      <section className="card" aria-label="필터" style={{ display: "grid", gap: 14 }}>
        <div className="row">
          <label className="field">시작일<input type="date" value={from} min={first} max={to || last} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field">종료일<input type="date" value={to} min={from || first} max={last} onChange={(e) => setTo(e.target.value)} /></label>
          <div className="chips" role="group" aria-label="기간 바로 선택">
            {PRESETS.map(([label, n]) => { const f = last && addDays(last, 1 - n) > first ? addDays(last, 1 - n) : first; return <button key={label} aria-pressed={to === last && from === f} onClick={() => { setTo(last); setFrom(f); }}>최근 {label}</button>; })}
            <button aria-pressed={!!first && from === first && to === last} onClick={() => { setFrom(first); setTo(last); }}>전체</button>
          </div>
          <button style={{ marginLeft: "auto" }} onClick={exportCsv} disabled={!valid || !!csv || !data?.days}>{csv ? `만드는 중 ${csv}` : "CSV 내려받기"}</button>
        </div>
        <div className="chips" role="group" aria-label="지역 선택">
          <button aria-pressed={!picked.length} onClick={() => setPicked([])}>전국</button>
          {regions?.map((r) => <button key={r.name} aria-pressed={picked.includes(r.name)} onClick={() => toggle(r.name)}>{r.name}</button>)}
        </div>
        {affected && <p className="sub small">{MERGED}는 {mergedFrom}부터 따로 집계되고, 광주시·전라남도 값도 함께 올라옵니다. 이어서 보려면 세 지역을 같이 선택하세요.</p>}
      </section>

      {error && <p className="card error" role="alert">{error}</p>}
      {!valid && !!regions && <p className="card error" role="alert">시작일과 종료일을 확인해 주세요.</p>}
      {data && data.days === 0 && !loading && <p className="card">선택한 기간에는 데이터가 없습니다.</p>}
      {!data && loading && <p className="card sub">불러오는 중…</p>}

      {data && data.days > 0 && (
        <div className={loading ? "loading" : ""} aria-busy={loading} style={{ display: "grid", gap: 18, minWidth: 0 }}>
          <div className="kpis">
            <div className="kpi"><span className="sub small">총발전량</span><b>{total}<span>{totalUnit}</span></b><span className="sub small">{num(data.days)}일 합계</span></div>
            <div className="kpi"><span className="sub small">일평균</span><b>{avg}<span>{avgUnit}</span></b><span className="sub small">{data.missing.length ? `온전한 ${num(data.full_days)}일 기준` : "하루 평균"}</span></div>
            <div className="kpi"><span className="sub small">피크 시간</span><b>{data.peak_hour ? hourRange(data.peak_hour) : "–"}</b><span className="sub small">평균 {num(data.peak_avg, 1)}MWh</span></div>
            <div className="kpi"><span className="sub small">전년 동기 대비</span>
              {data.yoy.pct == null ? <><b>–</b><span className="sub small">비교할 전년 데이터 없음</span></> : <><b>{data.yoy.pct > 0 ? "+" : ""}{num(data.yoy.pct, 1)}<span>%</span></b><span className="sub small">양쪽에 다 있는 {num(data.yoy.days)}일 비교</span></>}
            </div>
          </div>

          {data.missing.length > 0 && (
            <div className="notice">
              원본 자료에 {picked.length === 1 ? "값이" : "일부 지역이"} 빠진 날이 {num(data.missing.length)}일 있습니다. 일평균, 피크 시간, 시간대별 평균, 전년 대비는 이 날을 빼고 계산합니다.
              <details><summary>날짜 보기</summary>{data.missing.slice(0, 60).map(([d, names]) => <div key={d}>{d}: {names.length > 4 ? `${names.slice(0, 3).join(", ")} 외 ${names.length - 3}곳` : names.join(", ")}</div>)}{data.missing.length > 60 && <div>외 {num(data.missing.length - 60)}일</div>}</details>
            </div>
          )}

          <Card title="일별 발전량" note="MWh" table={{ head: ["날짜", "발전량(MWh)"], rows: data.daily.map(([d, v]) => [d, num(v, 1)]) }}>
            <Lines data={data.daily.map(([d, v]) => ({ d, v }))} x="d" series={[{ key: "v", label: "발전량", color: "var(--s1)" }]} unit="MWh" xLabel={(d) => (data.days > 200 ? d.slice(2, 7).replace("-", ".") : d.slice(5).replace("-", "."))} />
          </Card>
          <div className="grid2">
            <Card title="월별 발전량" note="기간에 일부만 든 달은 그만큼만 합산" table={{ head: ["월", "발전량(MWh)", "일수"], rows: data.monthly.map(([m, v, n]) => [m, num(v, 1), n]) }}>
              <Bars data={data.monthly.map(([m, v, n]) => ({ m, v, n }))} x="m" series={{ key: "v", label: "발전량", color: "var(--s1)" }} unit="MWh" xLabel={(m) => m.slice(2).replace("-", ".")} tipLabel={(m) => `${m} (${data.monthly.find((x) => x[0] === m)?.[2]}일)`} />
            </Card>
            <Card title="시간대별 평균" note="하루 평균, MWh" table={{ head: ["시간", "평균(MWh)"], rows: data.hourly.map(([h, v]) => [hourRange(h), num(v, 2)]) }}>
              <Lines data={data.hourly.map(([h, v]) => ({ h, v }))} x="h" series={[{ key: "v", label: "평균", color: "var(--s1)" }]} unit="MWh" xLabel={(h) => `${h}시`} tipLabel={(h) => hourRange(Number(h))} />
            </Card>
          </div>
          <Card title="날짜별·시간별 발전량" note={data.days > 366 ? "MWh, 최근 366일만 표시" : "MWh"}><Heatmap data={data.heatmap} /></Card>
          <Card title="지역 비교" note="선택한 기간의 합계"><RankBars data={data.regions} /></Card>
        </div>
      )}
    </>
  );
}
