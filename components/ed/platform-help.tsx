"use client";

// 「?」 용어 · 출처 — 인사이트 메뉴 화면 어디서나 연다. 수집 2차 항목은 접어 둔다(실제 데이터와 섞이지 않게).
//   같은 목록을 「전체 데이터 › 용어」 탭에서는 펼쳐서 보여 준다(GlossaryList).
import { useState } from "react";
import { GLOSS } from "@/lib/platform-glossary";
import { Modal } from "./ui";
import { SrcBadge } from "./charts";

export function GlossaryList() {
  const [later, setLater] = useState(false);
  const list = GLOSS.filter((g) => g.now || later);
  const cats = Array.from(new Set(list.map((g) => g.cat)));
  return (
    <>
      <label className="in-check"><input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} /> 수집 2차 항목도 ({GLOSS.filter((g) => !g.now).length}개)</label>
      {cats.map((c) => (
        <div key={c} className="dc-dict">
          <h3 className="pu-gh">{c}</h3>
          {list.filter((g) => g.cat === c).map((g) => (
            <div key={g.term} className={g.now ? "" : "later"}>
              <span><b>{g.term}</b><SrcBadge src={g.src} /></span>
              <small>{g.plain}{g.where ? ` · 「${g.where}」` : ""}</small>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

export function Glossary() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ed-btn sm pu-help" onClick={() => setOpen(true)} aria-label="용어 · 출처 보기">? 용어 · 출처</button>
      {open && (
        <Modal onClose={() => setOpen(false)} label="용어 · 출처" width={640}>
          <div className="pf-key">
            <h2>용어 · 출처</h2>
            <p>관리자 통계 화면의 용어를 그대로 씁니다. 숫자 이름 옆 「?」에도 같은 설명이 나와요.</p>
            <GlossaryList />
          </div>
        </Modal>
      )}
    </>
  );
}
