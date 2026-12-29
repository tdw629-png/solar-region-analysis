// 태양광 발전량 수집 함수
// 호출 권한: Cron(x-cron-secret) 또는 관리자 로그인 토큰. 둘 다 아니면 401.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { addDays, type ApiPage, isDate, parseBody, type Row, validateRow } from "./lib.ts";

const API = "https://apis.data.go.kr/B552115/PvAmountByLocHr/getPvAmountByLocHr";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const DAILY_CAP = 90; // 재시도 포함 하루 최대
const BACKFILL_CAP = 60; // 과거 수집은 여기까지만 써서 정기 수집 몫을 남긴다
const TIME_BUDGET = 100_000; // 함수 제한 시간 전에 멈추고 다음 실행에 넘긴다
const RETRY_WAIT = [1000, 3000, 9000]; // 최대 3회 재시도

class CollectError extends Error {
  constructor(message: string, readonly retryable = false, readonly quota = false) {
    super(message);
  }
}

type Rejected = { reason: string; row: unknown };

class Job {
  calls = 0;
  received = 0;
  saved = 0;
  rejectedCount = 0;
  rejected: Rejected[] = [];
  from: string | null = null;
  to: string | null = null;
  readonly startedAt = Date.now();
  constructor(readonly db: SupabaseClient, readonly key: string, readonly cap: number) {}

  get timeLeft() {
    return TIME_BUDGET - (Date.now() - this.startedAt);
  }

  async fetchPage(pageNo: number, numOfRows: number, tradeYmd?: string): Promise<ApiPage> {
    for (let attempt = 0;; attempt++) {
      const { data: used, error } = await this.db.rpc("reserve_api_call", { p_cap: this.cap });
      if (error) throw new CollectError(`호출 횟수 기록 실패: ${error.message}`);
      if (used === null) throw new CollectError(`하루 호출 제한(${this.cap}회)에 도달`, false, true);
      this.calls++;
      try {
        return await this.request(pageNo, numOfRows, tradeYmd);
      } catch (e) {
        const err = e instanceof CollectError ? e : new CollectError((e as Error).name, true);
        if (!err.retryable || attempt >= RETRY_WAIT.length) {
          throw attempt > 0 ? new CollectError(`${err.message} (재시도 ${attempt}회 후 실패)`) : err;
        }
        await new Promise((r) => setTimeout(r, RETRY_WAIT[attempt]));
      }
    }
  }

  private async request(pageNo: number, numOfRows: number, tradeYmd?: string): Promise<ApiPage> {
    const qs = `pageNo=${pageNo}&numOfRows=${numOfRows}&dataType=json` + (tradeYmd ? `&tradeYmd=${tradeYmd.replaceAll("-", "")}` : "");
    let res: Response, text: string;
    try {
      res = await fetch(`${API}?serviceKey=${this.key}&${qs}`, { signal: AbortSignal.timeout(40_000) });
      text = await res.text();
    } catch (e) {
      // 원래 메시지에는 키가 든 URL이 섞일 수 있어 종류만 남긴다.
      throw new CollectError((e as Error).name === "TimeoutError" ? "API 응답 시간 초과" : "API 연결 실패", true);
    }
    const parsed = parseBody(text, res.status);
    if (!parsed.ok) throw new CollectError(parsed.message, parsed.retryable);
    const expected = Math.max(0, Math.min(numOfRows, parsed.page.total - (pageNo - 1) * numOfRows));
    if (parsed.page.items.length !== expected) {
      throw new CollectError(`건수 불일치: ${expected}건이어야 하는데 ${parsed.page.items.length}건 (totalCount ${parsed.page.total})`, true);
    }
    return parsed.page;
  }

  /** 검증을 통과한 행만 저장한다. 이상 값은 로그에 남긴다. */
  async save(items: unknown[], opts: { date?: string; cutoff?: string } = {}) {
    const rows = new Map<string, Row>();
    for (const item of items) {
      const v = validateRow(item, opts.date);
      if (!v.ok) {
        this.received++;
        this.rejectedCount++;
        if (this.rejected.length < 50) this.rejected.push({ reason: v.reason, row: item });
        continue;
      }
      if (opts.cutoff && v.row.d < opts.cutoff) continue;
      this.received++;
      rows.set(`${v.row.d}|${v.row.h}|${v.row.r}`, v.row);
      if (!this.from || v.row.d < this.from) this.from = v.row.d;
      if (!this.to || v.row.d > this.to) this.to = v.row.d;
    }
    if (rows.size === 0) return;
    const { data, error } = await this.db.rpc("upsert_generation", { p_rows: [...rows.values()] });
    if (error) throw new CollectError(`DB 저장 실패: ${error.message}`);
    this.saved += data as number;
  }
}

type Outcome = { status: "success" | "no_data" | "partial"; note?: string; next_from?: string };

/** 포털에 올라온 최신 거래일부터 days일을 다시 수집한다. 그 사이 여러 날이 한꺼번에 올라왔으면 빈 날까지 이어서 받는다. */
async function collectRecent(job: Job, days: number): Promise<Outcome> {
  const size = days <= 2 ? 1000 : 3200;
  const { data } = await job.db.from("solar_regions").select("last_date").order("last_date", { ascending: false }).limit(1);
  const dbLatest = data?.[0]?.last_date as string | undefined;
  let cutoff: string | undefined;
  for (let page = 1;; page++) {
    const res = await job.fetchPage(page, size);
    if (res.total === 0) return { status: "no_data", note: "API에 데이터 없음" };
    const dates = res.items.map((i) => validateRow(i)).flatMap((v) => (v.ok ? [v.row.d] : [])).sort();
    if (!cutoff) {
      if (dates.length === 0) throw new CollectError("첫 페이지에 올바른 행이 없음");
      cutoff = addDays(dates[dates.length - 1], -(days - 1));
      if (dbLatest && dbLatest < cutoff) cutoff = dbLatest;
    }
    await job.save(res.items, { cutoff });
    if ((dates.length > 0 && dates[0] < cutoff) || page * size >= res.total) return { status: "success" };
    if (job.timeLeft < 45_000) return { status: "partial", note: `${cutoff}까지 다 받지 못해 다음 실행에서 이어짐` };
  }
}

async function collectRange(job: Job, from: string, to: string): Promise<Outcome> {
  let empty = 0, total = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (job.timeLeft < 15_000) return { status: "partial", note: `${d}부터 남음`, next_from: d };
    try {
      for (let page = 1;; page++) {
        const res = await job.fetchPage(page, 500, d);
        if (res.total === 0) empty++;
        await job.save(res.items, { date: d });
        if (page * 500 >= res.total) break;
      }
    } catch (e) {
      if (e instanceof CollectError) throw new CollectError(`${d}: ${e.message}`, false, e.quota);
      throw e;
    }
    total++;
  }
  if (empty === total) return { status: "no_data", note: "해당 기간에 올라온 데이터 없음" };
  return { status: "success", note: empty ? `${total}일 중 ${empty}일은 데이터 없음` : undefined };
}

type Backfill = { next_page: number; page_size: number };

async function collectBackfill(job: Job, state: Backfill): Promise<Outcome> {
  let page = state.next_page;
  while (job.timeLeft > 45_000) {
    const res = await job.fetchPage(page, state.page_size);
    await job.save(res.items);
    const last = page * state.page_size >= res.total;
    page++;
    const { error } = await job.db.from("backfill_state")
      .update({ next_page: page, total_count: res.total, done: last, updated_at: new Date().toISOString() }).eq("id", true);
    if (error) throw new CollectError(`진행 위치 저장 실패: ${error.message}`);
    if (last) {
      const { count } = await job.db.from("solar_generation").select("*", { count: "exact", head: true });
      return (count ?? 0) >= res.total
        ? { status: "success", note: `과거 수집 완료: DB ${count}건 / API ${res.total}건` }
        : { status: "partial", note: `끝까지 받았지만 건수가 다름: DB ${count}건 / API ${res.total}건` };
    }
  }
  return { status: "success", note: `${page - 1}페이지까지 완료` };
}

async function authorize(req: Request, db: SupabaseClient): Promise<"cron" | "admin" | null> {
  const secret = req.headers.get("x-cron-secret");
  if (secret) {
    const { data } = await db.rpc("verify_cron_secret", { p_secret: secret });
    return data === true ? "cron" : null;
  }
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return null;
  const { data } = await db.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
  return data ? "admin" : null;
}

Deno.serve(async (req) => {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply({ error: "POST만 지원합니다" }, 405);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  if (!(await authorize(req, db))) return reply({ error: "권한이 없습니다" }, 401);

  const body = await req.json().catch(() => ({}));
  const mode = body.mode as string;
  if (!["recent", "weekly", "range", "backfill"].includes(mode)) return reply({ error: "mode는 recent, weekly, range, backfill 중 하나여야 합니다" }, 400);
  if (mode === "range") {
    if (!isDate(body.from) || !isDate(body.to) || body.from > body.to) return reply({ error: "from, to를 YYYY-MM-DD로, from ≤ to로 보내 주세요" }, 400);
    if (addDays(body.from, 365) < body.to) return reply({ error: "한 번에 최대 366일까지 가능합니다" }, 400);
  }
  const raw = Deno.env.get("DATA_GO_KR_SERVICE_KEY")?.trim();
  if (!raw) return reply({ error: "DATA_GO_KR_SERVICE_KEY가 등록되지 않았습니다" }, 500);

  // 과거 수집은 끝났거나, 다른 실행이 진행 중이거나, 오늘 몫을 다 썼으면 로그 없이 넘어간다.
  let state: Backfill | undefined;
  if (mode === "backfill") {
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const { data: usage } = await db.from("api_usage").select("calls").eq("usage_day", today).maybeSingle();
    if ((usage?.calls ?? 0) >= BACKFILL_CAP) return reply({ status: "skipped", note: "오늘 과거 수집 몫을 모두 사용" });
    const { data } = await db.rpc("claim_backfill");
    state = data?.[0];
    if (!state) return reply({ status: "skipped", note: "완료됐거나 이미 실행 중" });
  }

  // 시간 초과 등으로 끝을 기록하지 못한 이전 로그를 정리한다.
  await db.from("collection_logs").update({ status: "failed", finished_at: new Date().toISOString(), error: "함수가 끝나기 전에 중단됨" })
    .eq("status", "running").lt("started_at", new Date(Date.now() - 600_000).toISOString());

  const { data: log, error: logError } = await db.from("collection_logs")
    .insert({ job_type: mode, target_from: body.from ?? null, target_to: body.to ?? null }).select("id").single();
  if (logError) return reply({ error: `로그 생성 실패: ${logError.message}` }, 500);

  const job = new Job(db, raw.includes("%") ? raw : encodeURIComponent(raw), mode === "backfill" ? BACKFILL_CAP : DAILY_CAP);
  let status: string, note: string | null = null, next_from: string | undefined;
  try {
    const r = mode === "recent" ? await collectRecent(job, 2)
      : mode === "weekly" ? await collectRecent(job, 7)
      : mode === "range" ? await collectRange(job, body.from, body.to)
      : await collectBackfill(job, state!);
    status = r.status;
    note = r.note ?? null;
    next_from = r.next_from;
  } catch (e) {
    const err = e as Error;
    const quota = e instanceof CollectError && e.quota;
    // 과거 수집이 오늘 몫을 다 쓰고 멈춘 것은 실패가 아니다.
    status = mode === "backfill" && quota ? "partial" : "failed";
    note = e instanceof CollectError ? err.message : `예상하지 못한 오류: ${err.name}`;
  }
  if (mode === "backfill") await db.from("backfill_state").update({ locked_until: null }).eq("id", true);

  const result = {
    status, rows_received: job.received, rows_saved: job.saved, rows_rejected: job.rejectedCount, api_calls: job.calls,
    target_from: body.from ?? job.from, target_to: body.to ?? job.to, error: note,
  };
  await db.from("collection_logs").update({
    ...result, finished_at: new Date().toISOString(), rejected_samples: job.rejected.length ? job.rejected : null,
  }).eq("id", log.id);
  return reply({ log_id: log.id, ...result, next_from }, status === "failed" ? 502 : 200);
});
