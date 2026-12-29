# 지역별·시간별 태양광 발전량 분석

한국전력거래소 「지역별 시간별 태양광 발전량 정보」를 매시간 수집해 보여 주는 웹입니다.
Next.js(정적 내보내기) + TypeScript + Supabase로 만들었습니다.

## 데이터 특징 (2026-12-29 실제 응답 기준)

- 최신 데이터는 2026-11-09로, 약 50일 늦게 공개됩니다. 그래서 "최근 2일·7일"은 오늘이 아니라 **공개된 최신 거래일부터** 셉니다.
- `tradeNo`는 1~24이고 끝나는 시각 기준으로 해석합니다(13 = 12~13시). 문서에는 설명이 없어 발전량이 가장 높은 시간대로 판단했습니다.
- `amgo`는 MWh입니다. ESS 충·방전이 섞여 밤에도 값이 있습니다.
- 데이터가 없으면 코드 03이 아니라 00과 `totalCount` 0으로 옵니다. 둘 다 `no_data`로 기록합니다.
- 전남광주통합특별시가 2026-08-14부터 광주시·전라남도와 함께 나옵니다.
- 원본에 빠진 날이 있습니다. 2026-05-28~30은 제주도만, 2026-06-01~07은 제주도만 빼고 있습니다(다시 받아도 같음). 이런 날은 평균과 전년 비교에서 빼고 화면에 안내합니다.

## 키를 넣는 위치

| 값 | 위치 |
|---|---|
| 공공데이터포털 인증키 | Supabase > Edge Functions > Secrets > `DATA_GO_KR_SERVICE_KEY` |
| Cron 호출용 비밀값 | Vault `cron_secret` (마이그레이션이 자동 생성) |
| Supabase 주소와 publishable 키 | 배포 서비스의 환경변수. 로컬은 `.env.local` (둘 다 공개되는 값) |

`service_role`, `sb_secret_` 키는 웹에 넣지 않습니다.

## 수집 일정

| Cron 이름 | 시각(한국) | 하는 일 | 호출 |
|---|---|---|---|
| `solar-recent-hourly` | 매시 7분 | 최신 거래일부터 2일 | 1회 |
| `solar-weekly-daily` | 매일 04:23 | 최신 거래일부터 7일 | 1회 |
| `solar-backfill` | 매시 15·35·55분 | 과거 데이터. 하루 총 60회까지만 쓰고 끝나면 멈춤 | 가변 |
| `solar-log-cleanup` | 월요일 03:41 | 180일 지난 로그 정리 | 0회 |

- 모든 호출은 재시도까지 `api_usage`에 세며 하루 90회에서 막힙니다.
- 여러 날이 한꺼번에 공개되면 DB의 마지막 날짜까지 이어서 받습니다.

## 로컬 실행

```bash
npm install
cp .env.example .env.local   # 값 채우기
npm run dev                  # http://localhost:3000
npm test && npm run typecheck && npm run build
```

## 배포 (GitHub Pages)

1. 저장소 Settings > Pages에서 Source를 **GitHub Actions**로 고릅니다.
2. `main`에 올리면 `.github/workflows/pages.yml`이 테스트와 빌드를 거쳐 배포합니다.
3. Supabase > Authentication > URL Configuration의 Site URL과 Redirect URLs에 배포 주소를 넣습니다.
4. 가입을 외부에 열려면 Supabase > Authentication > SMTP를 설정합니다. 기본 메일은 발송 대상과 횟수가 제한됩니다.

Vercel에 배포할 때는 환경변수 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`만 넣으면 됩니다(`NEXT_PUBLIC_BASE_PATH`는 비워 둠).

DB와 함수를 새 프로젝트에 다시 만들 때는 `invoke_collector` 마이그레이션의 `project_url`을 새 주소로 바꾼 뒤
`supabase db push`, `supabase functions deploy collect-solar`를 실행합니다.

## 관리자 지정

웹에서 가입한 뒤 Supabase SQL Editor에서 실행합니다.

```sql
insert into public.admins (user_id) select id from auth.users where email = '본인 이메일';
```

## 배포 후 확인

1. 로그인하지 않고 분석 화면이 열리고 `/admin/`은 로그인을 요구하는지
2. 일반 계정으로 `/admin/`에 들어가면 "권한이 없습니다"가 나오는지
3. 관리자로 "최근 2일" 재수집 → 성공, 저장·변경 0건(이미 받은 값)인지
4. 기간 지정으로 어제 날짜를 재수집 → "데이터 없음"인지
5. 다른 계정에서 내 발전 기록이 보이지 않는지
6. 한 시간 뒤 수집 기록에 "최근 2일"이 자동으로 추가되는지
