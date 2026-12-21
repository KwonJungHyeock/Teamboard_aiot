"use client";

// 시작 인트로 (2026-12-18 대표 제안) — 하루 처음 열 때 한 번만, 2초 남짓.
//   짙은 남색 바탕 위 노란 종이비행기 하나, 그 그림자는 로켓 — 「오늘의 작은 일이 크게 자란다」(팀 구호 Come grow with us).
//   불편하면 안 쓴다: 누르거나 아무 키나 누르면 바로 넘어가고, 같은 날 다시 열면 나오지 않는다.
//   움직임 줄이기 설정 · 자동 점검 브라우저에서는 나오지 않는다.
//   깜빡임 없이: INTRO_BOOT 가 HTML 을 읽는 순간 html 에 ed-intro-on 을 달아 바탕부터 덮고, 이 조각이 이어받는다.
import { useEffect, useLayoutEffect, useState } from "react";

const KEY = "ed-intro-day";
/** 비행 길 — 화면 왼쪽 아래 밖에서 들어와, 원래 자리(코 끝 288,115)에 원래 기울기(−25.5°)로 내려앉는다 */
const FLY = "M-170 480 C40 440 60 230 180 180 C230 160 252 132 288 115";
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
        {/* 종이비행기: 왼쪽 아래에서 날아오며 지나간 길을 노란 선으로 남긴다(2026-12-21 모션 시안 — 선 그리기 인트로).
            선 끝 = 비행기 코. 면마다 빛을 달리해 접힌 결이 보이게 */}
        <svg className="ei-fly" viewBox="0 0 420 420">
          <path className="ei-trail" d={FLY} pathLength={1} strokeDasharray="1 1" strokeDashoffset="1">
            <animate attributeName="stroke-dashoffset" values="1;0" begin=".1s" dur="1.1s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".2 .8 .2 1" />
            <animate attributeName="stroke-opacity" values="1;.28" begin="1.3s" dur=".5s" fill="freeze" />
          </path>
          <g opacity="0">
            <set attributeName="opacity" to="1" begin=".1s" fill="freeze" />
            <animateMotion path={FLY} rotate="auto" begin=".1s" dur="1.1s" fill="freeze" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines=".2 .8 .2 1" />
            <g className="ei-plane" transform="rotate(25.5) scale(.7) translate(-232 -8)">
              <path className="f1" d="M232 8L8 74L98 88Z" />
              <path className="f4" d="M98 88L86 146L124 96Z" />
              <path className="f2" d="M232 8L86 146L124 96Z" />
              <path className="f3" d="M232 8L124 96L196 104Q204 104 206 96Z" />
            </g>
          </g>
        </svg>
      </div>
      <span className="ei-brand">에듀이노 · 통합업무관리</span>
    </div>
  );
}
