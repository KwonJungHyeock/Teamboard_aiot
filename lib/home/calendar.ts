// 달력 화면이 서버에서 쓰는 것 — 가오픈일(KST 날짜) 하나만 남았다(2026-12 점검 「lib/v3 옛 파일」).
// 달 격자 · 주 보기를 세던 옛 함수들은 아무도 부르지 않아 지웠다.

/** 가오픈일(KST 달력 날짜). 달력에서 그 칸을 강조한다. */
export function openDay(openAtMs: number, timeZone = "Asia/Seoul"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(openAtMs));
}
