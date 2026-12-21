"use client";

// 「팀 보고」 목록 — 월간 · 분기 · 연간 탭, 기간별 카드(작성중 · 확정 · PDF). 만들기는 팀장.
//   불러오기 실패는 오류로(빈 목록으로 보이지 않게), 빈 화면 안내는 팀장 · 팀원을 나눠 쓴다(2026-12).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, Seg, useToast } from "@/components/common/ui";
import { todayKst } from "@/lib/core/rules";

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
      <button type="button" role="tab" aria-selected={on === "reports"} className={on === "reports" ? "on" : undefined} onClick={() => router.push("/v3/reports")}>팀 실적 보고</button>
      <button type="button" role="tab" aria-selected={on === "members"} className={on === "members" ? "on" : undefined} onClick={() => router.push("/v3/reports?v=members")}>
        팀원 보고 확인{waiting > 0 && <small className="tn"> {waiting}</small>}
      </button>
    </div>
  );
}

interface TeamRow { actorId: number; name: string; state: "none" | "writing" | "submitted" | "read" }
const ST_WORD: Record<TeamRow["state"], string> = { none: "미작성", writing: "작성 중", submitted: "제출함", read: "읽음" };

export default function TeamReports({ lead = false, members = null }: { lead?: boolean; members?: { month: string; due: string } | null }) {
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
    } catch (e) { setRows(null); setErr(e instanceof Error ? e.message : "팀 실적 보고를 불러오지 못했습니다"); }
  }, [kind]);
  useEffect(() => { void load(); }, [load]);
  // 팀원 월간 보고 — 팀장만. 사람마다 한 칸(이름 + 상태 낱말), 누르면 그 사람 보고를 읽고 확인
  const [team, setTeam] = useState<TeamRow[] | null>(null);
  useEffect(() => {
    if (!members) return;
    void api<{ team: TeamRow[] }>(`/api/ed/report/team?m=${members.month}`).then((d) => setTeam(d.team)).catch(() => setTeam([]));
  }, [members]);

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
        <h1 className="ed-h1">팀 실적 보고</h1>
        <Seg value={kind} onChange={setK} options={[{ v: "month", label: "월간" }, { v: "quarter", label: "분기" }, { v: "year", label: "연간" }]} />
      </div>
      {members && team && team.length > 0 && (() => {
        const mo = Number(members.month.slice(5, 7));
        const left = Math.round((Date.parse(`${members.due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
        const wait = team.filter((p) => p.state === "submitted").length;
        return (
          <div className="trp-mem">
            <Link href={`/v3/reports?v=members&m=${members.month}`} className="h">
              <b>{mo}월 팀원 보고</b>
              <span className="tn">{team.filter((p) => p.state === "submitted" || p.state === "read").length}/{team.length}</span>
              <small>마감 {Number(members.due.slice(5, 7))}.{Number(members.due.slice(8))}{left >= 0 ? ` · D-${left}` : " · 지남"}</small>
            </Link>
            <div className="ppl">
              {team.map((p) => (
                <Link key={p.actorId} href={`/v3/reports?v=members&m=${members.month}`} className={`p ${p.state}`} title={`${p.name} · ${ST_WORD[p.state]}`}>
                  <i />{p.name}<em>{ST_WORD[p.state]}</em>
                </Link>
              ))}
            </div>
            {wait > 0 && <Link href={`/v3/reports?v=members&m=${members.month}`} className="go">확인 {wait}건</Link>}
          </div>
        );
      })()}
      <section className="trp-sheet">
        <div className="trp-sh">
          <b>{KIND_WORD[kind]} 실적 보고</b><span className="tn">{rows?.length ?? ""}</span>
          <span style={{ flex: 1 }} />
          {canEdit && (<>
            {kind === "month" && (
              <div className="log-mon rep-mon">
                <button type="button" onClick={() => setPick(shiftMon(pick, -1))} aria-label="이전 달">‹</button>
                <span className="tn">{pick.slice(0, 4)}년 {Number(pick.slice(5, 7))}월</span>
                <button type="button" onClick={() => setPick(shiftMon(pick, 1))} aria-label="다음 달">›</button>
              </div>
            )}
            {kind === "quarter" && (
              <select className="ed-input" value={pick} onChange={(e) => setPick(e.target.value)} style={{ width: 150 }}>
                {years.flatMap((y) => [1, 2, 3, 4].map((q) => <option key={`${y}-${q}`} value={`${y}-Q${q}`}>{y}년 {q}분기</option>))}
              </select>
            )}
            {kind === "year" && <select className="ed-input" value={pick} onChange={(e) => setPick(e.target.value)} style={{ width: 120 }}>{years.map((y) => <option key={y} value={y}>{y}년</option>)}</select>}
            <button type="button" className="ed-btn pri sm" onClick={() => void create()}>만들기</button>
          </>)}
        </div>
        {err ? <div className="ed-err trp-err">{err} <button type="button" className="ed-btn sm" onClick={() => void load()}>다시 불러오기</button></div>
          : rows === null ? <div className="ed-empty">불러오는 중</div>
          : rows.length === 0 ? <div className="ed-empty">{`${KIND_WORD[kind]} 실적 보고 없음`}</div> : (
          <div className="trp-rows" data-user-text>
            {rows.map((r) => (
              <div key={r.id} className="trp-ln">
                <Link href={`/v3/reports/${r.id}`} className="m">
                  <span className={`st${r.status === "final" ? " final" : ""}`}><i />{r.status === "final" ? "발표본" : "초안"}</span>
                  <b>{r.title}</b>
                  <small>{r.label}</small>
                  <span className="n tn">{r.counts ? `업무 ${r.counts.total} · 완료 ${r.counts.done}` : `상세 ${r.items}건`}</span>
                </Link>
                {r.pdf ? <a className="pdf" href={`/api/team-reports/${r.id}/pdf`}>PDF</a> : <span className="pdf" />}
              </div>
            ))}
          </div>
        )}
      </section>
      {toast}
    </div>
  );
}
