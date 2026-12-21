"use client";

// 「?」 용어 · 출처 — 인사이트 메뉴 화면 어디서나 연다. 수집 2차 항목은 접어 둔다(실제 데이터와 섞이지 않게).
//   같은 목록을 「전체 데이터 › 용어」 탭에서는 펼쳐서 보여 준다(GlossaryList).
import { useState } from "react";
import { GLOSS } from "@/lib/insight/glossary";
import { ALWAYS_OUT, AVAIL_LABEL, HISTORY, METRICS, WEEK_RULE } from "@/lib/insight/metric-catalog";
import { Modal } from "@/components/common/ui";
import { SrcBadge } from "./charts";

/** 지표 정의 — lib/insight/metric-catalog.ts 를 그대로 보여 준다(정의 한 곳) */
function MetricDefs() {
  const h = HISTORY[0];
  return (
    <div className="dc-dict">
      <h3 className="pu-gh" title={`${WEEK_RULE} · 늘 빼는 것: ${ALWAYS_OUT}`}>지표 정의 <small>{h.on.slice(5).replace("-", ".")} 바뀜</small></h3>
      {METRICS.map((m) => (
        <div key={m.key} title={[m.window, m.per ? `분모: ${m.per}` : "", m.out ?? "", m.next ?? ""].filter(Boolean).join("\n")}>
          <span><b>{m.name}</b>{m.north && <em className="kp-ns">북극성</em>}<small className="md-v">v{m.v} · {AVAIL_LABEL[m.avail]} · {m.owner}</small></span>
          <small>{m.how}</small>
        </div>
      ))}
    </div>
  );
}

export function GlossaryList() {
  const [later, setLater] = useState(false);
  const list = GLOSS.filter((g) => g.now || later);
  const cats = Array.from(new Set(list.map((g) => g.cat)));
  return (
    <>
      <MetricDefs />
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
