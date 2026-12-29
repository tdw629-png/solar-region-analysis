/** 주소(?from=&to=&region=)에 담긴 조회 조건. 링크를 공유하면 같은 화면이 열린다. */
export type View = { from: string; to: string; regions: string[] };
type Region = { name: string; first_date: string };

const isDate = (s: string | null): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

/** 수집 범위를 벗어난 날짜는 범위 안으로 맞추고, 읽을 수 없는 값은 기본값을 쓴다. */
export function readView(search: string, fallback: View, first: string, last: string, names: string[]): View {
  const q = new URLSearchParams(search);
  const clamp = (d: string) => (d < first ? first : d > last ? last : d);
  const f = q.get("from"), t = q.get("to");
  const dates = isDate(f) && isDate(t) && f <= t ? { from: clamp(f), to: clamp(t) } : { from: fallback.from, to: fallback.to };
  const regions = [...new Set((q.get("region") ?? "").split(","))].filter((r) => names.includes(r));
  return { ...dates, regions };
}

/** 로그인 등 다른 값은 그대로 두고 조회 조건만 바꾼다. */
export function writeView(search: string, view: View): string {
  const q = new URLSearchParams(search);
  q.set("from", view.from); q.set("to", view.to);
  if (view.regions.length) q.set("region", view.regions.join(",")); else q.delete("region");
  return `?${q}`;
}

/** 바로 앞의 같은 길이 기간. 고른 지역 중 하나라도 그때 데이터가 없으면 null. */
export function previousPeriod(from: string, days: number, first: string, picked: Region[]): { from: string; to: string } | null {
  const shift = (n: number) => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const start = shift(-days);
  return start < first || picked.some((r) => r.first_date > start) ? null : { from: start, to: shift(-1) };
}

/** 고른 지역의 색 번호. 다른 지역을 빼도 남은 지역의 색은 바뀌지 않는다. */
export function assignSlots(prev: Record<string, number>, names: string[]): Record<string, number> {
  const next: Record<string, number> = {};
  for (const n of names) if (n in prev) next[n] = prev[n];
  for (const n of names) if (!(n in next)) { let i = 0; while (Object.values(next).includes(i)) i++; next[n] = i; }
  return next;
}
