"use client";

// 사용 요약 한 장 (2026-12-21) — 예산 시즌에 교사 · 학교에 보내는 「우리 반이 이만큼 썼다」.
//   인사이트 보고서 제안 0번의 결과물: 수업 수 · 참여 반 수 · 끝낸 챕터만 담는다. 학생 이름 · 개인 정보는 없다(수집도 안 한다).
//   연락할 회원 줄(만료 임박 · 예산 시즌)에서 연다. 인쇄 · PDF 로 저장하거나 글로 복사해 메일에 붙인다.
import { useMemo } from "react";
import type { PfClass, PfKit, PfPass, PfUser } from "@/lib/insight/words";
import { isPaid, seoulDate } from "@/lib/insight/words";
import { Modal } from "@/components/common/ui";

const dot = (iso: string | null) => (iso ? seoulDate(iso).replace(/-/g, ".") : "");

export function UsageSheet({ user, classes, passes, kits, onClose, onCopied }: {
  user: PfUser; classes: PfClass[]; passes: PfPass[]; kits: PfKit[]; onClose: () => void; onCopied: (t: string) => void;
}) {
  const d = useMemo(() => {
    const cl = classes.filter((c) => c.teacherId === user.id && c.sAll > 0).sort((a, b) => b.sAll - a.sAll);
    const kitName = new Map(kits.map((k) => [k.id, k.name]));
    const mine = passes.filter((p) => p.userId === user.id && p.isActive);
    const since = [...passes.filter((p) => p.userId === user.id).map((p) => p.startsAt ?? p.grantedAt).filter(Boolean) as string[]].sort()[0] ?? user.createdAt;
    const until = mine.map((p) => p.expiresAt).filter(Boolean).sort().pop() ?? null;
    const sel = cl.reduce((n, c) => n + c.chSel, 0), done = cl.reduce((n, c) => n + c.chDone, 0);
    return {
      cl, kitName, since, until, paid: mine.some(isPaid),
      lessons: user.sAll, // 반 없이 연 수업까지 — 반 표의 합보다 클 수 있다
      rooms: cl.length,
      kitsUsed: new Set(cl.map((c) => c.kitId)).size,
      rate: sel ? Math.round((done / sel) * 100) : null, sel, done,
    };
  }, [user, classes, passes, kits]);

  const school = user.school || "우리 반 수업";
  const text = [
    `${user.school ? `${user.school} ` : ""}에듀이노 사용 요약 (${dot(d.since)} ~ ${dot(new Date().toISOString())})`,
    `수업 ${d.lessons}회 · 참여 반 ${d.rooms}개 · 쓴 키트 ${d.kitsUsed}종${d.rate === null ? "" : ` · 고른 챕터 중 끝낸 비율 ${d.rate}%`}`,
    ...d.cl.map((c) => `- ${c.name || "이름 없는 반"}${d.kitsUsed > 1 ? ` · ${d.kitName.get(c.kitId) ?? "키트"}` : ""} · 수업 ${c.sAll}회${c.chSel ? ` · 챕터 ${c.chDone}/${c.chSel}` : ""}`),
    d.until ? (Date.parse(d.until) > Date.now() ? `이용권은 ${dot(d.until)}까지입니다.` : `이용권은 ${dot(d.until)}에 끝났습니다.`) : "",
    "학생 이름 · 개인 정보는 담지 않았습니다.",
  ].filter(Boolean).join("\n");

  return (
    <Modal onClose={onClose} label="사용 요약" width={640}>
      <article className="us-sheet">
        <header>
          <span className="us-brand">EDUINO · 사용 요약</span>
          <h2>{school}</h2>
          <span className="us-when tn">{dot(d.since)} ~ {dot(new Date().toISOString())}{d.kitsUsed === 1 && <> · {d.kitName.get(d.cl[0].kitId) ?? "키트"}</>}</span>
        </header>
        <dl className="us-nums">
          <div><dt>수업</dt><dd className="tn">{d.lessons}<small>회</small></dd></div>
          <div><dt>참여 반</dt><dd className="tn">{d.rooms}<small>개</small></dd></div>
          <div><dt>쓴 키트</dt><dd className="tn">{d.kitsUsed}<small>종</small></dd></div>
          <div title={d.sel ? `고른 챕터 ${d.sel}개 중 ${d.done}개 끝냄` : "고른 챕터 없음"}><dt>챕터 끝냄</dt><dd className="tn">{d.rate === null ? "없음" : d.rate}<small>{d.rate === null ? "" : "%"}</small></dd></div>
        </dl>
        {d.cl.length > 0 ? (
          <table className="us-rooms">
            <thead><tr><th>반</th>{d.kitsUsed > 1 && <th>키트</th>}<th>수업</th><th>챕터</th></tr></thead>
            <tbody>
              {d.cl.map((c) => (
                <tr key={c.id}>
                  <td>{c.name || "이름 없는 반"}</td>{d.kitsUsed > 1 && <td>{d.kitName.get(c.kitId) ?? "없음"}</td>}
                  <td className="tn">{c.sAll}</td>
                  <td className="tn">{c.chSel ? <><b>{c.chDone}</b>/{c.chSel}<i aria-hidden><i style={{ width: `${(c.chDone / c.chSel) * 100}%` }} /></i></> : "없음"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="us-none">반에서 연 수업이 아직 없습니다.</p>}
        <footer>
          {d.until && (Date.parse(d.until) > Date.now()
            ? <span>이용권 <b className="tn">{dot(d.until)}</b>까지{d.paid ? "" : " · 무료"}</span>
            : <span>이용권 <b className="tn">{dot(d.until)}</b>에 끝남</span>)}
          <span>학생 이름 · 개인 정보는 담지 않았습니다.</span>
        </footer>
        <div className="us-act">
          <button type="button" className="ed-btn sm" onClick={() => void navigator.clipboard?.writeText(text).then(() => onCopied("글로 복사했습니다, 메일에 붙이세요"), () => onCopied("복사하지 못했습니다"))}>글로 복사</button>
          <button type="button" className="ed-btn sm pri" onClick={() => window.print()}>인쇄 · PDF</button>
        </div>
      </article>
    </Modal>
  );
}
