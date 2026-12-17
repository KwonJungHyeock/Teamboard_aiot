"use client";

// 「팀 보고」 목록 — 월간 · 분기 · 연간 탭, 기간별 카드(작성중 · 확정 · PDF). 만들기는 팀장.
//   불러오기 실패는 오류로(빈 목록으로 보이지 않게), 빈 화면 안내는 팀장 · 팀원을 나눠 쓴다(2026-12).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, Seg, useToast } from "../ui";
import { todayKst } from "@/lib/ed/core";

type Kind = "month" | "quarter" | "year";
const KIND_WORD: Record<Kind, string> = { month: "월간", quarter: "분기", year: "연간" };
interface Row { id: number; kind: Kind; start: string; label: string; title: string; status: "draft" | "final"; pdf: boolean; items: number; updatedAt: string;
  counts: { total: number; done: number; doing: number; todo: number } | null }

/** 팀 보고 안의 두 갈래(팀장) — 팀 보고서 · 팀원 월간 보고(예전 「내 월간 보고 › 팀원 보고 확인」, 2026-12-17 옮김) */
const shiftMon = (m: string, d: number) => {
  const [y, mo] = m.split("-").map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + d, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
};

export function ReportsSwitch({ on, waiting = 0 }: { on: "reports" | "members"; waiting?: number }) {
  const router = useRouter();
  return (
    <div className="ed-seg rep-sw" role="tablist">
      <button type="button" role="tab" aria-selected={on === "reports"} className={on === "reports" ? "on" : undefined} onClick={() => router.push("/v3/reports")}>팀 보고서</button>
      <button type="button" role="tab" aria-selected={on === "members"} className={on === "members" ? "on" : undefined} onClick={() => router.push("/v3/reports?v=members")}>
        팀원 월간 보고{waiting > 0 && <small className="tn"> {waiting}</small>}
      </button>
    </div>
  );
}

export default function TeamReports({ lead = false }: { lead?: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("month");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [err, setErr] = useState("");
  const today = todayKst();
  const [pick, setPick] = useState(today.slice(0, 7));
  const [toast, showToast] = useToast();
  const load = useCallback(async () => {
    setErr("");
    try {
      const d = await api<{ reports: Row[]; canEdit: boolean }>(`/api/team-reports?kind=${kind}`);
      setRows(d.reports ?? []); setCanEdit(!!d.canEdit);
    } catch (e) { setRows(null); setErr(e instanceof Error ? e.message : "팀 보고를 불러오지 못했습니다"); }
  }, [kind]);
  useEffect(() => { void load(); }, [load]);

  const years = Array.from({ length: 3 }, (_, i) => String(Number(today.slice(0, 4)) - 1 + i));
  const create = async () => {
    const start = kind === "month" ? `${pick}-01` : kind === "quarter" ? `${pick.slice(0, 4)}-${String((Number(pick.slice(6)) - 1) * 3 + 1).padStart(2, "0")}-01` : `${pick.slice(0, 4)}-01-01`;
    try { const r = await api<{ id: number }>("/api/team-reports", { method: "POST", body: { kind, periodStart: start } }); router.push(`/v3/reports/${r.id}`); }
    catch (e) { showToast(e instanceof Error ? e.message : "만들지 못했습니다"); }
  };
  const setK = (k: Kind) => {
    setKind(k);
    setPick(k === "month" ? today.slice(0, 7) : k === "quarter" ? `${today.slice(0, 4)}-Q${Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1}` : today.slice(0, 4));
  };

  return (
    <div className="ed-page trp">
      <div className="trp-top">
        <h1 className="ed-h1">팀 보고</h1>
        {lead && <ReportsSwitch on="reports" />}
        <Seg value={kind} onChange={setK} options={[{ v: "month", label: "월간" }, { v: "quarter", label: "분기" }, { v: "year", label: "연간" }]} />
      </div>
      {canEdit && (
        <div className="trp-new">
          {/* 브라우저 달 고르개는 영어(「December 2026」)로 나와서 ‹ 2026년 12월 › 로 바꿨다(2026-12-17) */}
          {kind === "month" && (
            <div className="log-mon rep-mon">
              <button type="button" onClick={() => setPick(shiftMon(pick, -1))} aria-label="이전 달">‹</button>
              <span className="tn">{pick.slice(0, 4)}년 {Number(pick.slice(5, 7))}월</span>
              <button type="button" onClick={() => setPick(shiftMon(pick, 1))} aria-label="다음 달">›</button>
            </div>
          )}
          {kind === "quarter" && (
            <select className="ed-input" value={pick} onChange={(e) => setPick(e.target.value)} style={{ width: 170 }}>
              {years.flatMap((y) => [1, 2, 3, 4].map((q) => <option key={`${y}-${q}`} value={`${y}-Q${q}`}>{y}년 {q}분기</option>))}
            </select>
          )}
          {kind === "year" && <select className="ed-input" value={pick} onChange={(e) => setPick(e.target.value)} style={{ width: 170 }}>{years.map((y) => <option key={y} value={y}>{y}년</option>)}</select>}
          <button type="button" className="ed-btn pri" onClick={() => void create()}>보고 만들기</button>
        </div>
      )}
      {err ? <div className="ed-err trp-err">{err} <button type="button" className="ed-btn sm" onClick={() => void load()}>다시 불러오기</button></div>
        : rows === null ? <div className="ed-empty">불러오는 중</div>
        : rows.length === 0 ? <div className="ed-empty">{`${KIND_WORD[kind]} 보고 없음`}</div> : (
        <div className="trp-cards">
          {rows.map((r) => (
            <div key={r.id} className="trp-card">
              <Link href={`/v3/reports/${r.id}`} style={{ color: "inherit", textDecoration: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="trp-row"><span className={`trp-st${r.status === "final" ? " final" : ""}`}>{r.status === "final" ? "확정" : "작성중"}</span><small>{r.label}</small></div>
                <b>{r.title}</b>
                <div className="n">{r.counts && <><span>업무 {r.counts.total}</span><span>완료 {r.counts.done}</span></>}<span>상세 {r.items}건</span></div>
              </Link>
              {r.pdf && <a className="ed-btn sm" style={{ alignSelf: "flex-start" }} href={`/api/team-reports/${r.id}/pdf`}>PDF 받기</a>}
            </div>
          ))}
        </div>
      )}
      {toast}
    </div>
  );
}
