export type HourMode = "auto" | "end" | "start";
export type MyRow = { trade_date: string; trade_hour: number; kwh: number };
export type ParseResult = { rows: MyRow[]; errors: string[]; mode: "end" | "start"; guessed: boolean };

function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (c === "," && !quoted) { out.push(cur.trim()); cur = ""; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

function parseDate(s: string): string | null {
  const m = s.match(/^(\d{4})[-./]?\s?(\d{1,2})[-./]?\s?(\d{1,2})\.?$/);
  if (!m) return null;
  const d = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d ? d : null;
}

/** 날짜, 시간, 발전량(kWh) 열을 읽는다. 시간은 1~24(끝나는 시각)로 통일한다. */
export function parseMyCsv(text: string, mode: HourMode = "auto"): ParseResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const headerAt = lines.findIndex((l) => l.trim() !== "");
  const head = headerAt < 0 ? [] : splitLine(lines[headerAt]).map((h) => h.toLowerCase().replace(/\s/g, ""));
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  const cd = find(/날짜|거래일|일자|date/), ch = find(/시간|시각|hour|time/), ck = find(/발전량|kwh/);
  const fail = (e: string): ParseResult => ({ rows: [], errors: [e], mode: "end", guessed: false });
  if (cd < 0 || ch < 0 || ck < 0) return fail("첫 줄에 날짜, 시간, 발전량(kWh) 열 이름이 있어야 합니다.");
  if (/mwh/.test(head[ck])) return fail("발전량 단위가 MWh입니다. kWh로 바꿔서 올려 주세요.");

  const raw: { line: number; d: string; h: number; k: number }[] = [];
  const errors: string[] = [];
  lines.forEach((l, i) => {
    if (i <= headerAt || l.trim() === "") return;
    const c = splitLine(l), n = i + 1;
    const d = parseDate(c[cd] ?? "");
    const hm = (c[ch] ?? "").match(/^(\d{1,2})(?::00(?::00)?|시)?$/);
    const ks = (c[ck] ?? "").replaceAll(",", "");
    const k = ks === "" ? NaN : Number(ks);
    if (!d) errors.push(`${n}행: 날짜를 읽을 수 없습니다 (${c[cd] ?? ""})`);
    else if (!hm || Number(hm[1]) > 24) errors.push(`${n}행: 시간은 0~24 사이의 정시여야 합니다 (${c[ch] ?? ""})`);
    else if (!Number.isFinite(k) || k < 0) errors.push(`${n}행: 발전량은 0 이상의 숫자여야 합니다 (${c[ck] ?? ""})`);
    else raw.push({ line: n, d, h: Number(hm[1]), k });
  });

  const has0 = raw.some((r) => r.h === 0), has24 = raw.some((r) => r.h === 24);
  const resolved = mode !== "auto" ? mode : has0 && !has24 ? "start" : "end";
  const seen = new Set<string>();
  const rows: MyRow[] = [];
  for (const r of raw) {
    const h = resolved === "start" ? r.h + 1 : r.h;
    const id = `${r.d}|${h}`;
    if (h < 1 || h > 24) errors.push(`${r.line}행: 시간 ${r.h}은 선택한 시간 표기와 맞지 않습니다`);
    else if (seen.has(id)) errors.push(`${r.line}행: 같은 날짜·시간이 두 번 있습니다`);
    else { seen.add(id); rows.push({ trade_date: r.d, trade_hour: h, kwh: r.k }); }
  }
  return { rows, errors, mode: resolved, guessed: mode === "auto" && !has0 && !has24 };
}

/** UTF-8이 아니면 엑셀 기본 저장 형식(EUC-KR)으로 읽는다. */
export function decodeCsv(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}
