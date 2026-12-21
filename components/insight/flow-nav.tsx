// 흐름 탭 안의 두 화면 — 핵심 지표(숫자 다섯과 근거) · 분석(유입 · 수업 · 콘텐츠 · 비용) 사이를 오간다 (2026-12-21 탭 넷 개편)
import Link from "next/link";

export function FlowNav({ on }: { on: "pulse" | "an" }) {
  return (
    <nav className="ed-seg fl-nav" aria-label="흐름 화면">
      <Link href="/v3/pulse" className={on === "pulse" ? "on" : ""} aria-current={on === "pulse" ? "page" : undefined}>핵심 지표</Link>
      <Link href="/v3/an/in" className={on === "an" ? "on" : ""} aria-current={on === "an" ? "page" : undefined}>분석</Link>
    </nav>
  );
}
