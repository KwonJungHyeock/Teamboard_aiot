"use client";

// 「보는 법」 — 인사이트 네 탭(현황 · 흐름 · 고객 · 원본) 머리에 같은 단추 하나. 누르면 네 탭 지도와 지금 탭을 읽는 법.
//   글은 줄이고(탭마다 세 줄), 자세한 용어는 옆 「? 용어 · 출처」에 둔다. 2026-12-21 대표 요청.
import { useState } from "react";
import Link from "next/link";
import { Modal } from "@/components/common/ui";

export type HowTab = "now" | "flow" | "consult" | "platform";
const TABS: { k: HowTab; n: number; name: string; q: string; when: string; lines: string[] }[] = [
  { k: "now", n: 1, name: "현황", q: "오늘 무슨 일이 있나", when: "매일 아침", lines: [
    "위 노란 궤적: 방문 → 가입 → 수업 → 매출. 숫자 바로 아래 그림이 그 숫자의 하루 모양",
    "「어제 하루」로 보이면 새벽 묶음 기준 · 「N분 전 받음」이면 10분마다 새로 받는 오늘",
    "아래 세 칸: 오늘 가입한 사람 · 수업 중인 반 · 매출로 이어질 사람(누르면 고객 탭)",
  ] },
  { k: "flow", n: 2, name: "흐름", q: "어디서 새나", when: "매주 월요일", lines: [
    "줄기: 최근 4주 가입한 선생님이 어디까지 왔나 — 가장 가늘어지는 곳이 새는 곳",
    "구간 탭(유입 · 수업 · 콘텐츠 · 비용·매출)에서 빨간 「가장 많이 멈춤」부터 본다",
    "맨 아래 근거 · 명단: 계산식 · 검산 ✓ · 사람 목록 — 숫자를 믿어도 되는지 여기서",
  ] },
  { k: "consult", n: 3, name: "고객", q: "오늘 누구에게 연락하나", when: "매일", lines: [
    "연락할 회원: 새로 가입 · 시작 안 함 · 만료 임박 · 유료 미접속 순서로 묶여 있다",
    "연락하면 바로 기록 — 오늘 팀 미션 숫자가 같이 올라간다",
    "상담 기록: 들어온 문의와 담당 · 진행 상태",
  ] },
  { k: "platform", n: 4, name: "원본", q: "숫자의 근거 표", when: "궁금할 때", lines: [
    "회원 · 이용권 · 클래스 · 날짜별 · 방문 · 비용 표 — 다른 탭 숫자의 원래 줄",
    "내부 계정(직원 · 테스트)은 여기서 정하고, 모든 숫자에서 빠진다",
    "비용 탭 아래 「비용 · 매출 자세히」: 가격표 · 고정비를 넣는 곳(관리자)",
  ] },
];

export function HowTo({ on }: { on: HowTab }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<HowTab>(on);
  const T = TABS.find((t) => t.k === sel)!;
  return (
    <>
      <button type="button" className="ed-btn sm pu-help" onClick={() => { setSel(on); setOpen(true); }} aria-label="인사이트 보는 법">보는 법</button>
      {open && (
        <Modal onClose={() => setOpen(false)} label="인사이트 보는 법" width={680}>
          <div className="pf-key ht">
            <h2>인사이트 보는 법</h2>
            <ol className="ht-map" aria-label="네 탭">
              {TABS.map((t) => (
                <li key={t.k}>
                  <button type="button" className={t.k === sel ? "on" : ""} aria-pressed={t.k === sel} onClick={() => setSel(t.k)}>
                    <i>{t.n}</i><b>{t.name}</b><small>{t.q}</small>
                  </button>
                </li>
              ))}
            </ol>
            <div className="ht-tab">
              <h3>{T.name} <small>{T.when}</small></h3>
              <ul>{T.lines.map((l) => <li key={l}>{l}</li>)}</ul>
              {T.k !== on && <Link href={`/v3/${T.k}`} className="ht-go" onClick={() => setOpen(false)}>{T.name} 열기 →</Link>}
            </div>
            <p className="ht-week">한 주: <b>월</b> 흐름에서 새는 곳 → <b>매일</b> 현황 · 고객 연락 → 숫자가 이상하면 원본</p>
          </div>
        </Modal>
      )}
    </>
  );
}
