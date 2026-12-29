// 응답 해석과 값 검증(외부 의존성 없음 → 단위 테스트 대상)
export type Row = { d: string; h: number; r: string; v: number };
export type ApiPage = { total: number; items: unknown[] };

export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
}

export function addDays(d: string, n: number): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

// 잠시 뒤 다시 부르면 풀릴 수 있는 오류 코드
const RETRYABLE = new Set(["01", "1", "02", "2", "04", "4", "05", "5", "99"]);
const CODE_NAMES: Record<string, string> = {
  "10": "잘못된 요청 값", "12": "없거나 폐기된 서비스", "20": "접근 거부(활용신청 확인)", "22": "하루 호출 한도 초과",
  "30": "등록되지 않은 인증키", "31": "활용기간 만료", "32": "등록되지 않은 IP",
};

export type Parsed = { ok: true; page: ApiPage } | { ok: false; message: string; retryable: boolean };

export function parseBody(text: string, httpStatus: number): Parsed {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    // 게이트웨이 오류는 dataType=json이어도 XML이나 일반 문자로 온다.
    const code = text.match(/<(?:returnReasonCode|resultCode)>\s*(\d+)\s*</)?.[1];
    if (code) return fromCode(code, httpStatus);
    return { ok: false, message: `API 응답을 읽을 수 없음 (HTTP ${httpStatus})`, retryable: httpStatus >= 500 || httpStatus === 200 };
  }
  const code = String(json?.response?.header?.resultCode ?? "");
  if (code !== "00" && code !== "0") {
    return code ? fromCode(code, httpStatus) : { ok: false, message: `API 응답 형식이 다름 (HTTP ${httpStatus})`, retryable: httpStatus >= 500 };
  }
  const body = json.response.body ?? {};
  const total = Number(body.totalCount);
  if (body.totalCount === undefined || !Number.isInteger(total) || total < 0) return { ok: false, message: "totalCount가 올바르지 않음", retryable: true };
  const item = body.items?.item;
  return { ok: true, page: { total, items: Array.isArray(item) ? item : item ? [item] : [] } };
}

function fromCode(code: string, httpStatus: number): Parsed {
  if (code === "03" || code === "3") return { ok: true, page: { total: 0, items: [] } }; // 데이터 없음은 오류가 아니다
  return { ok: false, message: `API 오류 ${code}: ${CODE_NAMES[code] ?? "제공기관 오류"} (HTTP ${httpStatus})`, retryable: RETRYABLE.has(code) };
}

// 한 지역의 1시간 발전량으로 나올 수 없는 값(전국 태양광 설비를 합쳐도 넘기 어려운 수준)
const MAX_MWH = 50_000;

export function validateRow(item: unknown, expectedDate?: string, now = new Date()): { ok: true; row: Row } | { ok: false; reason: string } {
  const x = (item ?? {}) as Record<string, unknown>;
  const ymd = String(x.tradeYmd ?? "").trim();
  const d = /^\d{8}$/.test(ymd) ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}` : "";
  if (!isDate(d)) return { ok: false, reason: "거래일 형식 오류" };
  if (d < "2000-01-01" || d > new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)) return { ok: false, reason: "거래일 범위 오류" };
  if (expectedDate && d !== expectedDate) return { ok: false, reason: "요청한 날짜와 다름" };
  const no = String(x.tradeNo ?? "").trim();
  const h = Number(no);
  if (!/^\d{1,2}$/.test(no) || h < 1 || h > 24) return { ok: false, reason: "거래시간 범위 오류" };
  const r = String(x.regionNm ?? "").trim();
  if (!/^[가-힣]{2,20}$/.test(r)) return { ok: false, reason: "지역명 오류" };
  const a = x.amgo;
  const v = typeof a === "number" ? a : typeof a === "string" && a.trim() !== "" ? Number(a) : NaN; // 빈 값을 0으로 바꾸지 않는다
  if (!Number.isFinite(v)) return { ok: false, reason: "발전량 없음 또는 숫자 아님" };
  if (v < 0) return { ok: false, reason: "발전량 음수" };
  if (v > MAX_MWH) return { ok: false, reason: "발전량 과다" };
  return { ok: true, row: { d, h, r, v } };
}
