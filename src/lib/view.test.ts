import assert from "node:assert/strict";
import { test } from "node:test";
import { assignSlots, previousPeriod, readView, writeView } from "./view.ts";

const base = { from: "2026-10-11", to: "2026-11-09", regions: [] };
const read = (s: string) => readView(s, base, "2025-12-01", "2026-11-09", ["강원도", "제주도"]);

test("주소의 조건을 쓰고 다시 읽으면 같다", () => {
  const v = { from: "2026-09-01", to: "2026-09-30", regions: ["제주도", "강원도"] };
  assert.deepEqual(read(writeView("", v)), v);
});
test("범위 밖 날짜는 맞추고 잘못된 값은 기본값을 쓴다", () => {
  assert.deepEqual(read("?from=2020-01-01&to=2030-01-01"), { from: "2025-12-01", to: "2026-11-09", regions: [] });
  assert.deepEqual(read("?from=2026-02-31&to=2026-03-01&region=없는곳"), base);
  assert.deepEqual(read("?from=2026-05-02&to=2026-05-01"), base);
});
test("다른 주소 값은 지우지 않는다", () => assert.match(writeView("?code=abc&region=제주도", base), /^\?code=abc&from=2026-10-11&to=2026-11-09$/));
test("직전 기간은 같은 길이이고 데이터가 없으면 null", () => {
  assert.deepEqual(previousPeriod("2026-10-11", 30, "2025-12-01", []), { from: "2026-09-11", to: "2026-10-10" });
  assert.equal(previousPeriod("2025-12-10", 30, "2025-12-01", []), null);
  assert.equal(previousPeriod("2026-09-01", 30, "2025-12-01", [{ name: "통합", first_date: "2026-08-14" }]), null);
});
test("지역을 빼도 남은 지역의 색은 그대로다", () => {
  const a = assignSlots({}, ["가", "나", "다"]);
  assert.deepEqual(assignSlots(a, ["나", "다"]), { 나: 1, 다: 2 });
  assert.deepEqual(assignSlots({ 나: 1, 다: 2 }, ["나", "다", "라"]), { 나: 1, 다: 2, 라: 0 });
});
