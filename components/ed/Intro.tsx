"use client";

// 시작 인트로 (2026-12-18 대표 제안) — 하루 처음 열 때 한 번만, 2초 남짓.
//   짙은 남색 바탕 위 노란 종이비행기 하나, 그 그림자는 로켓 — 「오늘의 작은 일이 크게 자란다」(팀 구호 Come grow with us).
//   불편하면 안 쓴다: 누르거나 아무 키나 누르면 바로 넘어가고, 같은 날 다시 열면 나오지 않는다.
//   움직임 줄이기 설정 · 자동 점검 브라우저에서는 나오지 않는다.
//   깜빡임 없이: INTRO_BOOT 가 HTML 을 읽는 순간 html 에 ed-intro-on 을 달아 바탕부터 덮고, 이 조각이 이어받는다.
import { useEffect, useLayoutEffect, useState } from "react";

const KEY = "ed-intro-day";
const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

/** Frame 맨 앞에 넣는 짧은 스크립트 — 그날 처음이면 바탕을 먼저 덮는다. 4초 뒤에는 무조건 걷는다(안전장치). */
export const INTRO_BOOT = `(function(){try{var h=document.documentElement;if(navigator.webdriver||matchMedia('(prefers-reduced-motion: reduce)').matches)return;var d=new Date(Date.now()+324e5).toISOString().slice(0,10);if(localStorage.getItem('${KEY}')===d)return;h.classList.add('ed-intro-on');setTimeout(function(){h.classList.remove('ed-intro-on')},4000)}catch(e){}})()`;

export default function Intro() {
  const [st, setSt] = useState<"off" | "on" | "out">("off");
  useLayoutEffect(() => {
    if (!document.documentElement.classList.contains("ed-intro-on")) return;
    setSt("on");
    try { localStorage.setItem(KEY, today()); } catch { /* 저장 못 하면 다음에 또 나온다 */ }
  }, []);
  useEffect(() => {
    if (st !== "on") return;
    const t = setTimeout(() => setSt("out"), 1900);
    // 아무 키나 누르면 넘어간다 — 그 키가 화면 바로가기(N 등)로 새지 않게 막는다
    const onKey = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); setSt("out"); };
    window.addEventListener("keydown", onKey, true);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey, true); };
  }, [st]);
  useEffect(() => {
    if (st !== "out") return;
    document.documentElement.classList.remove("ed-intro-on");
    const t = setTimeout(() => setSt("off"), 700);
    return () => clearTimeout(t);
  }, [st]);
  if (st === "off") return null;

  return (
    <div className={`ei ${st}`} aria-hidden="true" onClick={() => setSt("out")}>
      <p className="ei-line">COME GROW WITH US.</p>
      <div className="ei-stage">
        {/* 그림자: 로켓 — 비행기가 자라 갈 모습 */}
        <svg className="ei-shadow" viewBox="0 0 100 220">
          <path d="M50 0C71 26 79 62 79 110V160H21V110C21 62 29 26 50 0Z M21 118L0 178L21 166Z M79 118L100 178L79 166Z M35 160H65L59 182H41Z" />
        </svg>
        {/* 종이비행기: 면마다 빛을 달리해 접힌 결이 보이게 */}
        <svg className="ei-plane" viewBox="0 0 240 150">
          <path className="f1" d="M232 8L8 74L98 88Z" />
          <path className="f4" d="M98 88L86 146L124 96Z" />
          <path className="f2" d="M232 8L86 146L124 96Z" />
          <path className="f3" d="M232 8L124 96L196 104Q204 104 206 96Z" />
        </svg>
      </div>
      <span className="ei-brand">에듀이노 · 통합업무관리</span>
    </div>
  );
}
