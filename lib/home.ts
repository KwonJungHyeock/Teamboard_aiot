// 날짜 · 시각 도우미 두 개 — 여러 화면과 API 가 쓴다.
// (옛 홈 대시보드 집계 `buildHomeSummary` 는 그 화면 · 라우트와 함께 2026-12 점검에서 지웠다.)

/** 오늘(KST 달력 날짜, YYYY-MM-DD) */
export function kstToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

/** pg의 "YYYY-MM-DD HH:MM:SS+00" 텍스트를 전 브라우저 호환 ISO로 정규화 */
export function isoify(ts: string): string {
  let out = ts.replace(" ", "T");
  if (/[+-]\d{2}$/.test(out)) out += ":00";
  return out;
}
