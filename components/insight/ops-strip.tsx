"use client";

// 관제 줄 — 요약 맨 위. 수집기 심장 박동 · 최근 30일 일별 막대 · 다음 수집까지 · 연락 실시간 연결 · 마지막 연락 한 줄.
import { useEffect, useState } from "react";

const KST = 9 * 3_600_000;
const hm = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
const ago = (iso: string, now: number) => { const m = Math.round((now - Date.parse(iso)) / 60_000); return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
const next4 = (now: number) => { const k = new Date(now + KST); const at = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 4) - KST; return at > now ? at : at + 86_400_000; };

type Imp = { takenAt: string; source: string };
const kday = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);

/** 일별 막대 — 하루 한 줄. 수집기가 보냄 · 손으로만 올림 · 안 옴 · (처음 받기 전) · 오늘 아직 */
function Rods({ imports, now }: { imports: Imp[]; now: number }) {
  const by = new Map<string, Imp[]>();
  for (const i of imports) { const d = kday(Date.parse(i.takenAt)); by.set(d, [...(by.get(d) ?? []), i]); }
  const first = imports.reduce((m, i) => Math.min(m, Date.parse(i.takenAt)), now);
  const today = kday(now), firstDay = kday(first);
  const days = Array.from({ length: 30 }, (_, k) => kday(now - (29 - k) * 86_400_000)).map((d) => {
    const xs = by.get(d) ?? [];
    const col = xs.find((x) => x.source === "collector");
    const st = col ? "ok" : xs.length ? "hand" : d < firstDay ? "pre" : d === today ? "wait" : "miss";
    const at = (col ?? xs[0]) ? new Date(Date.parse((col ?? xs[0]).takenAt) + KST).toISOString().slice(11, 16) : "";
    const say = { ok: `수집기 ${at}`, hand: `손으로 올림 ${at}`, miss: "안 옴", pre: "받기 전", wait: "오늘 아직" }[st];
    return { d, st, say: `${Number(d.slice(5, 7))}.${Number(d.slice(8))} · ${say}` };
  });
  const counted = days.filter((x) => x.st !== "pre" && x.st !== "wait");
  const ok = counted.filter((x) => x.st === "ok").length;
  return (
    <span className="ops-rods" role="img" aria-label={`최근 30일 중 ${counted.length}일 가운데 수집기 ${ok}일`} title={`최근 30일 · 수집기 ${ok} / ${counted.length}일`}>
      {days.map((x, k) => <i key={x.d} className={x.st} data-tip={x.say} style={{ ["--i" as string]: k }} />)}
    </span>
  );
}

export function OpsStrip({ takenAt, collector, openSessions, last, polling, imports }: {
  takenAt: string; collector: boolean; openSessions?: number; imports?: Imp[];
  last?: { who: string; what: string; at: string } | null; polling: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const age = now - Date.parse(takenAt);
  const ok = collector && age < 30 * 3_600_000;
  return (
    <div className="ops" role="status" aria-live="polite">
      <span className={`ops-i ${ok ? "ok" : "warn"}`}><i className="beat" />{ok ? "수집기 정상" : "수집 늦음"}{imports && imports.length > 0 && <Rods imports={imports} now={now} />}<small>{ago(takenAt, now)} 받음 · 다음 {hm(next4(now) - now)} 뒤</small></span>
      {openSessions !== undefined && <span className="ops-i"><i className="dot live" />받을 때 열려 있던 수업<b>{openSessions}</b></span>}
      <span className={`ops-i ${polling ? "ok" : ""}`}><i className={`dot ${polling ? "live" : ""}`} />연락 기록 {polling ? "실시간 연결" : "멈춤"}</span>
      <span className="ops-tick">{last ? <><b>{last.who}</b> {last.what}<small>{ago(last.at, now)}</small></> : <small>오늘 남긴 연락이 아직 없어요</small>}</span>
    </div>
  );
}
