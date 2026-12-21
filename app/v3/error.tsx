"use client";

// 화면 하나가 오류 나도 **상단 메뉴는 남는다** — 이 경계는 v3 레이아웃(Frame) 안쪽에 선다.
// 원문 스택은 보이지 않고 오류 번호(digest)만 남긴다.
import Link from "next/link";
import { useEffect } from "react";
import { reportError } from "@/lib/core/report-error";

export default function V3Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("[v3-error]", error); reportError(error); }, [error]);
  return (
    <div className="ed-page">
      <section className="ed-sec q" style={{ alignItems: "flex-start", gap: 12 }}>
        <h1 className="ed-h1" style={{ fontSize: 22 }}>이 화면을 그리지 못했습니다</h1>
        <p style={{ margin: 0, color: "var(--sub)", fontSize: 14 }}>
          다시 시도해도 같으면 다른 메뉴로 옮겨 쓰고, 팀장에게 알려 주세요.{error.digest ? ` (오류 번호 ${error.digest})` : ""}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="ed-btn pri" onClick={reset}>다시 시도</button>
          <Link className="ed-btn" href="/v3/calendar">홈으로</Link>
        </div>
      </section>
    </div>
  );
}
