"use client";

// 관제 줄 — 요약 맨 위. 수집기 심장 박동 · 다음 수집까지 · 연락 실시간 연결 · 마지막 연락 한 줄.
import { useEffect, useState } from "react";

const KST = 9 * 3_600_000;
const hm = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
const ago = (iso: string, now: number) => { const m = Math.round((now - Date.parse(iso)) / 60_000); return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
const next4 = (now: number) => { const k = new Date(now + KST); const at = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 4) - KST; return at > now ? at : at + 86_400_000; };

export function OpsStrip({ takenAt, collector, openSessions, last, polling }: {
  takenAt: string; collector: boolean; openSessions?: number;
  last?: { who: string; what: string; at: string } | null; polling: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const age = now - Date.parse(takenAt);
  const ok = collector && age < 30 * 3_600_000;
  return (
    <div className="ops" role="status" aria-live="polite">
      <span className={`ops-i ${ok ? "ok" : "warn"}`}><i className="beat" />{ok ? "수집기 정상" : "수집 늦음"}<small>{ago(takenAt, now)} 받음 · 다음 {hm(next4(now) - now)} 뒤</small></span>
      {openSessions !== undefined && <span className="ops-i"><i className="dot live" />받을 때 열려 있던 수업<b>{openSessions}</b></span>}
      <span className={`ops-i ${polling ? "ok" : ""}`}><i className={`dot ${polling ? "live" : ""}`} />연락 기록 {polling ? "실시간 연결" : "멈춤"}</span>
      <span className="ops-tick">{last ? <><b>{last.who}</b> {last.what}<small>{ago(last.at, now)}</small></> : <small>오늘 남긴 연락이 아직 없어요</small>}</span>
    </div>
  );
}
