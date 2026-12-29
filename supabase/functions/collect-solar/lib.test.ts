import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, isDate, parseBody, validateRow } from "./lib.ts";

const now = new Date("2026-12-29T00:00:00Z");
const row = { tradeYmd: "20261109", tradeNo: "13", regionNm: "강원도", amgo: 167.895974 };
const why = (o: object, d?: string) => { const v = validateRow({ ...row, ...o }, d, now); return v.ok ? "ok" : v.reason; };
const body = (code: string, b: object = {}) => JSON.stringify({ response: { header: { resultCode: code }, body: b } });

test("정상 행", () => assert.deepEqual(validateRow(row, "2026-11-09", now), { ok: true, row: { d: "2026-11-09", h: 13, r: "강원도", v: 167.895974 } }));
test("0은 정상, 빈 값은 0으로 바꾸지 않는다", () => {
  assert.equal(why({ amgo: 0 }), "ok");
  for (const amgo of [null, "", undefined, "-", NaN]) assert.equal(why({ amgo }), "발전량 없음 또는 숫자 아님");
});
test("이상 값 거부", () => {
  assert.equal(why({ amgo: -1 }), "발전량 음수");
  assert.equal(why({ amgo: 1e6 }), "발전량 과다");
  for (const tradeNo of ["0", "25", "", "1.5", null]) assert.equal(why({ tradeNo }), "거래시간 범위 오류");
  assert.equal(why({ tradeYmd: "20260230" }), "거래일 형식 오류");
  assert.equal(why({ tradeYmd: "20270101" }), "거래일 범위 오류");
  assert.equal(why({}, "2026-11-08"), "요청한 날짜와 다름");
  assert.equal(why({ regionNm: "" }), "지역명 오류");
});
test("데이터 없음(03, 00+0건)은 오류가 아니다", () => {
  for (const t of [body("03"), body("00", { totalCount: "0", items: { item: [] } })]) assert.deepEqual(parseBody(t, 200), { ok: true, page: { total: 0, items: [] } });
});
test("한 건은 배열로, totalCount 누락은 오류", () => {
  assert.deepEqual(parseBody(body("00", { totalCount: 1, items: { item: row } }), 200), { ok: true, page: { total: 1, items: [row] } });
  assert.equal(parseBody(body("00"), 200).ok, false);
});
test("재시도 여부 구분", () => {
  const r = (t: string, s: number) => { const p = parseBody(t, s); return p.ok ? null : p.retryable; };
  assert.equal(r("<r><returnReasonCode>30</returnReasonCode></r>", 200), false);
  assert.equal(r("<r><returnReasonCode>22</returnReasonCode></r>", 200), false);
  assert.equal(r(body("04"), 200), true);
  assert.equal(r("Bad Gateway", 502), true);
  assert.equal(r("Unauthorized", 401), false);
});
test("날짜 계산", () => { assert.equal(addDays("2024-02-28", 1), "2024-02-29"); assert.equal(isDate("2025-02-29"), false); });
