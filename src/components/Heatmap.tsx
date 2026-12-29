"use client";
import { useEffect, useRef, useState } from "react";
import { hourRange, num } from "@/lib/format";

const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
const ZERO = { light: "#f1f3f6", dark: "#232527" };
const LEFT = 34, TOP = 4, BOTTOM = 22, ROW = 12;

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function colorAt(t: number, ramp: string[]) {
  const p = Math.min(Math.max(t, 0), 1) * (ramp.length - 1), i = Math.min(Math.floor(p), ramp.length - 2);
  const a = rgb(ramp[i]), b = rgb(ramp[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * (p - i))).join(",")})`;
}

/** 가로는 날짜, 세로는 1~24시 */
export default function Heatmap({ data }: { data: [string, number[]][] }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0), [dark, setDark] = useState(false);
  const [hover, setHover] = useState<{ i: number; h: number } | null>(null);
  const height = TOP + ROW * 24 + BOTTOM;
  const cell = data.length ? (width - LEFT) / data.length : 0;
  const max = Math.max(...data.flatMap(([, v]) => v), 0.001);
  const ramp = dark ? [...RAMP].reverse() : RAMP;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    if (box.current) ro.observe(box.current);
    const mq = matchMedia("(prefers-color-scheme: dark)"), on = () => setDark(mq.matches);
    on(); mq.addEventListener("change", on);
    return () => { ro.disconnect(); mq.removeEventListener("change", on); };
  }, []);

  useEffect(() => {
    const c = canvas.current, g = c?.getContext("2d");
    if (!c || !g || !width || !data.length) return;
    const dpr = devicePixelRatio || 1;
    c.width = width * dpr; c.height = height * dpr;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, width, height);
    const gap = cell > 6 ? 1 : 0;
    data.forEach(([, vals], i) => vals.forEach((v, h) => {
      g.fillStyle = v < max * 0.002 ? ZERO[dark ? "dark" : "light"] : colorAt(v / max, ramp);
      g.fillRect(LEFT + i * cell, TOP + h * ROW, Math.max(cell - gap, gap ? 1 : cell + 0.5), ROW - 1);
    }));
    g.fillStyle = getComputedStyle(c).getPropertyValue("--ink-2");
    g.font = "12px sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
    for (const h of [1, 6, 12, 18, 24]) g.fillText(`${h}시`, LEFT - 6, TOP + (h - 0.5) * ROW);
    g.textAlign = "center";
    const step = Math.max(1, Math.ceil(70 / cell));
    for (let i = 0; i < data.length; i += step) {
      const x = LEFT + (i + 0.5) * cell;
      if (x > LEFT + 14 && x < width - 24) g.fillText(data.length > 200 ? data[i][0].slice(2, 7).replace("-", ".") : data[i][0].slice(5).replace("-", "."), x, height - 9);
    }
  }, [data, width, dark, cell, height, max, ramp]);

  const move = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - LEFT) / cell), h = Math.floor((e.clientY - r.top - TOP) / ROW);
    setHover(i >= 0 && i < data.length && h >= 0 && h < 24 ? { i, h } : null);
  };
  const tipX = hover ? LEFT + (hover.i + 0.5) * cell : 0;
  return (
    <>
      <div className="heat" ref={box}>
        <canvas ref={canvas} style={{ height }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} role="img" aria-label="날짜와 시간별 발전량 히트맵. 값은 CSV로 내려받을 수 있습니다." />
        {hover && (
          <div className="tip" style={{ top: Math.min(TOP + hover.h * ROW + 14, height - 60), ...(tipX > width / 2 ? { right: width - tipX + 10 } : { left: tipX + 10 }) }}>
            <div className="sub">{data[hover.i][0]} {hourRange(hover.h + 1)}</div><b>{num(data[hover.i][1][hover.h], 1)}MWh</b>
          </div>
        )}
      </div>
      <p className="sub small">0<span className="ramp" style={{ background: `linear-gradient(90deg, ${ramp.join(",")})` }} />{num(max)}MWh</p>
    </>
  );
}
