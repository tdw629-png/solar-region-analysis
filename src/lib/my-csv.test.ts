import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeCsv, parseMyCsv } from "./my-csv.ts";

test("1~24 표기", () => {
  const r = parseMyCsv("날짜,시간,발전량(kWh)\n2026-11-09,13,\"1,234.5\"\n20261109,24,0\n");
  assert.deepEqual(r.rows, [{ trade_date: "2026-11-09", trade_hour: 13, kwh: 1234.5 }, { trade_date: "2026-11-09", trade_hour: 24, kwh: 0 }]);
  assert.equal(r.mode, "end");
});
test("0시가 있으면 시작 시각으로 보고 +1", () => {
  const r = parseMyCsv("date,hour,kwh\n2026/11/9,0,0\n2026/11/9,12:00,5");
  assert.equal(r.mode, "start");
  assert.deepEqual(r.rows.map((x) => x.trade_hour), [1, 13]);
});
test("0도 24도 없으면 추정했다고 알린다", () => assert.equal(parseMyCsv("날짜,시간,발전량\n2026-11-09,13,1").guessed, true));
test("오류 행은 빼고 이유를 남긴다", () => {
  const r = parseMyCsv("날짜,시간,발전량\n2026-02-30,1,1\n2026-11-09,25,1\n2026-11-09,1,\n2026-11-09,2,-1\n2026-11-09,3,1\n2026-11-09,3,2");
  assert.equal(r.rows.length, 1);
  assert.equal(r.errors.length, 5);
});
test("열 이름·단위 확인", () => {
  assert.match(parseMyCsv("a,b\n1,2").errors[0], /열 이름/);
  assert.match(parseMyCsv("날짜,시간,발전량(MWh)\n").errors[0], /MWh/);
});
test("EUC-KR 파일", () => assert.equal(decodeCsv(new Uint8Array([0xb3, 0xaf, 0xc2, 0xa5]).buffer), "날짜"));
