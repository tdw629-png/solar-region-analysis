export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
export const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

export const num = (v: number | null | undefined, digits = 0) =>
  v == null ? "–" : v.toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** 큰 MWh 값은 GWh로 줄인다. */
export const energy = (mwh: number | null | undefined): [string, string] =>
  mwh == null ? ["–", ""] : mwh >= 10_000 ? [num(mwh / 1000, 1), "GWh"] : [num(mwh, 1), "MWh"];

/** 거래시간 13 → 12~13시 */
export const hourRange = (h: number) => `${h - 1}~${h}시`;

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "–";

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" })); // BOM: 엑셀 한글 깨짐 방지
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
