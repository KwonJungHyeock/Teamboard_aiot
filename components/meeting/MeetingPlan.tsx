"use client";

// 회의 예약 (2026-12 점검) — 홈 · 회의 목록이 같이 쓴다.
//   예약: 이름 · 날짜 · 시작 시각 · (끝 시각) · 참석자 → 일정(isMeeting)으로 저장. 달력에 시각과 함께 보인다
//   시작: 시작 10분 전부터 「시작」 단추 — 누르면 회의가 열리고 참석자에게 알림. 이미 열렸으면 「들어가기」
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { addDays, isEnter, md, todayKst } from "@/lib/core/rules";
import { pickPeople, useMeta } from "@/components/common/data";
import { api, emitChanged, Modal, useOnChanged } from "@/components/common/ui";

export interface PlannedMeeting {
  id: number; title: string; startDate: string; startTime: string | null; endTime: string | null;
  meetingId: number | null; meetingLive: boolean; participantIds: number[]; createdByName: string | null;
}
interface EventRow extends PlannedMeeting { isMeeting: boolean; startAt: string }

/** 오늘부터 며칠 안의 회의 예약 — 끝난 것(그날 끝 시각이 지난 것)은 뺀다 */
export function usePlannedMeetings(days = 14): PlannedMeeting[] {
  const [xs, setXs] = useState<PlannedMeeting[]>([]);
  const load = useCallback(async () => {
    const from = todayKst();
    try {
      const d = await api<{ events: EventRow[] }>(`/api/events?from=${from}&to=${addDays(from, days + 1)}`);
      const now = Date.now();
      setXs(d.events.filter((e) => e.isMeeting && Date.parse(e.startAt) + 4 * 3600e3 > now)
        .map((e) => ({ id: e.id, title: e.title, startDate: e.startDate, startTime: e.startTime, endTime: e.endTime,
          meetingId: e.meetingId, meetingLive: e.meetingLive, participantIds: e.participantIds, createdByName: e.createdByName })));
    } catch { setXs([]); }
  }, [days]);
  useEffect(() => { void load(); const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000); return () => clearInterval(t); }, [load]);
  useOnChanged(() => { void load(); });
  return xs;
}

/** 지금 시작할 수 있는가 — 시작 10분 전부터 */
export const canStart = (p: PlannedMeeting, now = Date.now()) => {
  if (!p.startTime) return false;
  const at = Date.parse(`${p.startDate}T${p.startTime}:00+09:00`);
  return now >= at - 10 * 60e3;
};
/** 예약으로 연 회의가 이미 끝났는가 — 그때는 「시작」 대신 「기록 보기」(전에는 다시 「시작」이 떠 회의 · 알림이 한 번 더 생겼다) */
export const planEnded = (p: PlannedMeeting) => !!p.meetingId && !p.meetingLive;
export const planWhen = (p: PlannedMeeting) => `${p.startDate === todayKst() ? "오늘" : md(p.startDate)} ${p.startTime ?? ""}${p.endTime ? `–${p.endTime}` : ""}`.trim();

/** 예약으로 회의 열기(이미 열렸으면 그 회의) — 회의 화면으로 옮긴다 */
export function useStartPlanned(onError: (msg: string) => void) {
  const router = useRouter();
  return async (p: PlannedMeeting) => {
    if (p.meetingId && p.meetingLive) { router.push(`/v3/room/${p.meetingId}`); return; }
    try { const r = await api<{ id: number }>(`/api/events/${p.id}/start`, { method: "POST" }); router.push(`/v3/room/${r.id}`); }
    catch (e) { onError(e instanceof Error ? e.message : "회의를 열지 못했습니다"); }
  };
}

/** 회의 예약 창 */
// 주간 지표 리뷰 축소판(2026-12-21) — 숫자는 회의실 「+ 지표」가 그날 값으로 붙이고, 예약에는 볼 차례만 적는다
const WEEK_AGENDA = ["지난주 숫자 · 수업 연 선생님과 수업 수", "가장 많이 멈춘 단계 한 곳", "누가 · 언제까지 연락"].join("\n");

export function ReserveModal({ title: t0 = "", date: d0, onClose, onDone }: { title?: string; date?: string; onClose: () => void; onDone: (msg: string) => void }) {
  const meta = useMeta();
  const [title, setTitle] = useState(t0);
  const [date, setDate] = useState(d0 ?? todayKst());
  const [start, setStart] = useState("14:00");
  const [end, setEnd] = useState("15:00");
  // 처음엔 아무도 안 고름 = 팀 전원(전에는 [나]로 시작해 시작 알림이 아무에게도 안 갔다, 2026-12-18)
  const [who, setWho] = useState<number[]>([]);
  const [agenda, setAgenda] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ok = !!title.trim() && !!date && !!start && (!end || end > start) && !busy;
  const save = async () => {
    if (!ok) return;
    setBusy(true); setErr("");
    try {
      await api("/api/events", { method: "POST", body: { title: title.trim(), startDate: date, startTime: start, endTime: end || undefined, participantIds: who, isMeeting: true, agenda } });
      emitChanged();
      onDone(`회의 예약 · ${md(date)} ${start}`);
      onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : "예약하지 못했습니다"); setBusy(false); }
  };
  const toggle = (id: number) => setWho((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  return (
    <Modal onClose={onClose} label="회의 예약" width={480}>
      <div className="am-h"><b className="rm-sh">회의 예약</b><span style={{ flex: 1 }} />
        <button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button></div>
      <div className="am-b">
        <input className="ed-input" value={title} maxLength={120} autoFocus placeholder="회의 이름" aria-label="회의 이름"
               onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void save(); } }} />
        <div className="am-grid">
          <label className="am-f"><span>날짜</span>
            <input type="date" className="ed-input" value={date} min={todayKst()} onChange={(e) => setDate(e.target.value)} /></label>
          <div className="am-f"><span>시간</span>
            <div className="am-dates">
              <input type="time" className="ed-input" aria-label="시작 시각" value={start} step={300} onChange={(e) => { const v = e.target.value; setStart(v); if (end && end <= v) setEnd(""); }} />
              <i>~</i>
              <input type="time" className="ed-input" aria-label="끝 시각" value={end} step={300} onChange={(e) => setEnd(e.target.value)} />
            </div></div>
        </div>
        <label className="am-f"><span>안건 <small>한 줄에 하나 · 열 때 안건 줄로 들어갑니다</small>
          <button type="button" className="am-wk" title="주간 지표 리뷰 안건 세 줄을 넣습니다 — 회의실에서 「+ 지표」로 그날 숫자를 붙입니다"
                  onClick={(e) => { e.preventDefault(); setAgenda((a) => [a.trim(), WEEK_AGENDA].filter(Boolean).join("\n")); if (!title.trim()) setTitle("주간 지표 리뷰"); }}>+ 주간 지표</button></span>
          <textarea className="ed-input am-agenda" rows={3} value={agenda} maxLength={2000} placeholder={"지난주 문의 정리\n1월 설명회 일정"}
                    onChange={(e) => setAgenda(e.target.value)} /></label>
        <div className="am-f">
          <span>참석자 <small>시작할 때 알림이 갑니다 · 아무도 안 고르면 팀 전원</small></span>
          <div className="am-checks">
            {pickPeople(meta, who).map((p) => (
              <label key={p.id} className={`am-radio${who.includes(p.id) ? " on" : ""}`}>
                <input type="checkbox" checked={who.includes(p.id)} onChange={() => toggle(p.id)} />
                <span>{p.id === meta?.me.id ? `나 · ${p.name}` : p.name}</span>
              </label>
            ))}
          </div>
        </div>
        {err && <div className="ed-err">{err}</div>}
      </div>
      <div className="am-foot"><span style={{ flex: 1 }} />
        <button type="button" className="ed-btn sm" onClick={onClose}>취소</button>
        <button type="button" className="ed-btn sm pri" disabled={!ok} onClick={() => void save()}>{busy ? "예약 중…" : "예약"}</button>
      </div>
    </Modal>
  );
}
