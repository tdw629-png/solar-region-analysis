"use client";
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { num } from "@/lib/format";

export type Series = { key: string; label: string; color: string; dash?: string };
type Datum = Record<string, string | number | null>;
type Common = { data: Datum[]; x: string; xLabel?: (v: string) => string; tipLabel?: (v: string) => string; unit: string; digits?: number; height?: number };

const TICK = { fill: "var(--ink-2)", fontSize: 12 };
const compact = (v: number) => v.toLocaleString("ko-KR", { maximumFractionDigits: 1 });

function Tip({ active, payload, label, series, unit, digits, tipLabel }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tip">
      <div className="sub">{tipLabel ? tipLabel(label) : label}</div>
      {(series as Series[]).map((s) => (
        <div key={s.key}>{series.length > 1 && <i style={{ background: s.color }} />}{s.label} <b>{num(payload[0].payload[s.key], digits)}{unit}</b></div>
      ))}
    </div>
  );
}

export function Lines({ data, x, series, xLabel, tipLabel, unit, digits = 1, height = 260, reference }: Common & { series: Series[]; reference?: number }) {
  return (
    <>
      {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.key}><svg width="22" height="10" aria-hidden="true"><line x1="0" x2="22" y1="5" y2="5" stroke={s.color} strokeWidth="3" strokeDasharray={s.dash} /></svg> {s.label}</span>)}</div>}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey={x} tickFormatter={xLabel} tick={TICK} tickLine={false} axisLine={{ stroke: "var(--line)" }} minTickGap={28} />
          <YAxis tickFormatter={compact} tick={TICK} tickLine={false} axisLine={false} width={58} />
          {reference != null && <ReferenceLine y={reference} stroke="var(--ink-2)" strokeDasharray="4 4" />}
          <Tooltip cursor={{ stroke: "var(--ink-2)" }} content={<Tip series={series} unit={unit} digits={digits} tipLabel={tipLabel} />} />
          {series.map((s) => <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} dot={data.length === 1} activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

export function Bars({ data, x, series, xLabel, tipLabel, unit, digits = 1, height = 260 }: Common & { series: Series }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey={x} tickFormatter={xLabel} tick={TICK} tickLine={false} axisLine={{ stroke: "var(--line)" }} minTickGap={16} />
        <YAxis tickFormatter={compact} tick={TICK} tickLine={false} axisLine={false} width={58} />
        <Tooltip cursor={{ fill: "var(--grid)" }} content={<Tip series={[series]} unit={unit} digits={digits} tipLabel={tipLabel} />} />
        <Bar dataKey={series.key} fill={series.color} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** 지역 비교: 이름과 값을 막대 옆에 직접 적는다. */
export function RankBars({ data }: { data: [string, number][] }) {
  const max = data[0]?.[1] || 1, sum = data.reduce((a, [, v]) => a + v, 0) || 1;
  return (
    <div className="scroll"><table className="rank">
      <thead><tr><th>지역</th><th className="bar"><span className="bar-note">막대는 가장 많은 지역 기준</span></th><th className="r">MWh</th><th className="r">비중</th></tr></thead>
      <tbody>{data.map(([r, v]) => (
        <tr key={r}><td>{r}</td><td style={{ verticalAlign: "middle" }}><div style={{ width: `${(v / max) * 100}%`, minWidth: 2, height: 14, background: "var(--s1)", borderRadius: "0 4px 4px 0" }} /></td>
          <td className="r">{num(v)}</td><td className="r">{num((v / sum) * 100, 1)}%</td></tr>
      ))}</tbody>
    </table></div>
  );
}

export function Card({ title, note, children, table }: { title: string; note?: ReactNode; children: ReactNode; table?: { head: string[]; rows: (string | number)[][] } }) {
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2>{note && <span className="sub small">{note}</span>}</div>
      {children}
      {table && (
        <details><summary>표로 보기</summary><div className="scroll"><table>
          <thead><tr>{table.head.map((h, i) => <th key={h} className={i ? "r" : ""}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} className={i ? "r" : ""}>{c}</td>)}</tr>)}</tbody>
        </table></div></details>
      )}
    </section>
  );
}
