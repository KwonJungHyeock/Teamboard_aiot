"use client";

// 설정 · 오류 기록 — 관리자만. 화면이 멈춘 것(screen) · 서버가 500 을 낸 것(api), 지난 7일.
//   숫자 둘이 먼저, 그 아래 마지막으로 난 순서. 같은 오류는 하루 안에서 한 줄로 묶여 「×n」.
import { useEffect, useState } from "react";
import type { ErrorSummary } from "@/lib/core/app-error";

const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
};

export default function ErrorLog() {
  const [d, setD] = useState<ErrorSummary | null>(null);
  const [fail, setFail] = useState(false);
  useEffect(() => {
    fetch("/api/settings/errors", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setD, () => setFail(true));
  }, []);
  return (
    <section className="ed-sec q set-err">
      <h2 title="화면이 멈춘 것 · 서버가 500 을 돌려준 것. 같은 오류는 하루 안에서 한 줄로 묶는다">오류 기록 <span className="me-faint">지난 7일</span></h2>
      {fail ? <div className="ed-err" role="status">불러오지 못했습니다</div> : !d ? <div className="me-faint">불러오는 중</div> : (
        <>
          <div className="se-nums">
            <div><b className={d.screen ? "on" : ""}>{d.screen}</b><span>화면 멈춤</span></div>
            <div><b className={d.api ? "on" : ""}>{d.api}</b><span>서버 오류</span></div>
          </div>
          {d.rows.length === 0 ? <div className="me-faint">없음 ✓</div> : (
            <ol className="se-list">
              {d.rows.map((r, i) => (
                <li key={i} title={r.message}>
                  <i className={`se-k ${r.source}`}>{r.source === "screen" ? "화면" : "서버"}</i>
                  <code>{r.path || "—"}</code>
                  <span className="se-msg">{r.message || "(글 없음)"}</span>
                  <em>{r.n > 1 ? `×${r.n}` : ""}</em>
                  <time>{when(r.lastAt)}</time>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
