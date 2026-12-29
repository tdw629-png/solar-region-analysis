"use client";
import { useEffect, useState } from "react";
import { Card, Lines } from "@/components/charts";
import { hourRange, num } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { assignSlots } from "@/lib/view";

export const MAX_COMPARE = 3;
const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)"];
const DASHES = [undefined, "7 4", "2 4"]; // 색을 구분하기 어려워도 선 모양으로 알아볼 수 있게 한다
type Row = { name: string; days: number; avg: number | null; hourly: [number, number][] };

/** 고른 2~3개 지역의 시간대별 평균을 한 그래프에 겹친다. */
export default function RegionCompare({ from, to, regions }: { from: string; to: string; regions: string[] }) {
  const [rows, setRows] = useState<Row[] | null>(null), [failed, setFailed] = useState(false);
  const [share, setShare] = useState(false), [slots, setSlots] = useState<Record<string, number>>({});
  const key = regions.join(",");

  useEffect(() => {
    const names = key.split(",");
    let stale = false;
    setFailed(false); setRows(null);
    setSlots((s) => assignSlots(s, names));
    Promise.all(names.map((r) => supabase.rpc("get_solar_dashboard", { p_from: from, p_to: to, p_regions: [r] }))).then((res) => {
      if (stale) return;
      if (res.some((r) => r.error)) setFailed(true);
      else setRows(res.map((r, i) => ({ name: names[i], days: r.data.full_days, avg: r.data.daily_avg, hourly: r.data.hourly })).filter((r) => r.days > 0));
    });
    return () => { stale = true; };
  }, [from, to, key]);

  if (failed) return <p className="card error" role="alert">지역별 비교를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>;
  if (!rows) return <p className="card sub">지역별 비교를 불러오는 중…</p>;
  if (rows.length < 2) return <p className="card">이 기간에는 두 지역 이상의 데이터가 없어 겹쳐 볼 수 없습니다.</p>;

  const sums = rows.map((r) => r.hourly.reduce((a, [, v]) => a + v, 0));
  const value = (i: number, h: number) => {
    const v = rows[i].hourly.find(([x]) => x === h)?.[1] ?? 0;
    return share ? (sums[i] ? (v / sums[i]) * 100 : 0) : v;
  };
  const hours = Array.from({ length: 24 }, (_, i) => i + 1);
  const unit = share ? "%" : "MWh", digits = share ? 1 : 2;
  const uneven = new Set(rows.map((r) => r.days)).size > 1;
  return (
    <Card title="고른 지역 시간대별 비교" note={share ? "하루 발전량을 100%로 봤을 때" : "하루 평균, MWh"}
      table={{ head: ["시간", ...rows.map((r) => `${r.name}(${unit})`)], rows: hours.map((h) => [hourRange(h), ...rows.map((_, i) => num(value(i, h), digits))]) }}>
      <div className="chips" role="group" aria-label="비교 기준" style={{ marginBottom: 12 }}>
        <button aria-pressed={!share} onClick={() => setShare(false)}>발전량</button>
        <button aria-pressed={share} onClick={() => setShare(true)}>시간대별 비중</button>
      </div>
      <Lines data={hours.map((h) => ({ h, ...Object.fromEntries(rows.map((_, i) => [`r${i}`, value(i, h)])) }))} x="h" unit={unit} digits={digits}
        series={rows.map((r, i) => ({ key: `r${i}`, label: r.name, color: COLORS[slots[r.name] ?? i], dash: DASHES[slots[r.name] ?? i] }))}
        xLabel={(h) => `${h}시`} tipLabel={(h) => hourRange(Number(h))} />
      <p className="sub small">일평균: {rows.map((r) => `${r.name} ${num(r.avg, 1)}MWh`).join(" · ")}</p>
      <p className="sub small">설비 규모가 달라 발전량이 많다고 효율이 높은 것은 아닙니다. 발전 모양은 ‘시간대별 비중’으로 비교하세요.{uneven && ` 원본에 빠진 날이 달라 평균에 쓴 날 수도 다릅니다(${rows.map((r) => `${r.name} ${num(r.days)}일`).join(", ")}).`}</p>
    </Card>
  );
}
