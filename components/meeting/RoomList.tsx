"use client";

// 회의 — 목록 · 새 회의 · 회의 예약 · 이름 · 날짜로 찾기 · 결정 찾기 (디자인 v1.0 프레임에 맞춘 단순한 형태, 시안 없음).
//   2026-12 점검: 회의 이름 · 날짜(12-15 · 2026-12-15)로 찾기 · 「더 보기」(예전엔 최근 60일 · 40개만) ·
//   「예약」(시간 · 참석자 — 홈 달력에도 보이고 그 시간에 「시작」) · 회의를 지운 뒤 「되돌리기」.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isEnter, md } from "@/lib/core/rules";
import { useFocusParam, useToast } from "@/components/common/ui";
import { canStart, planEnded, planWhen, ReserveModal, usePlannedMeetings, useStartPlanned } from "./MeetingPlan";

interface Summary { id: number; title: string; status: "live" | "ended"; startedAt: string; endedAt: string | null; startedBy: string; present: number; attendees: number; decisions: number; actions: number }
interface Found { itemId: number; body: string; votes: number; decidedAt: string; meetingId: number; meetingTitle: string; meetingAt: string; by: string }

const kst = (s: string) => new Date(Date.parse(s.replace(" ", "T").replace(/\+00$/, "Z").replace(/([+-]\d\d)$/, "$1:00")) + 9 * 3600e3).toISOString();
const when = (s: string) => { const d = kst(s); return `${md(d.slice(0, 10))} ${d.slice(11, 16)}`; };

export default function RoomList({ initial, decisions: initDec }: { initial: Summary[]; decisions: Found[] }) {
  const router = useRouter();
  const path = usePathname();
  const newIn = useRef<HTMLInputElement>(null);
  useFocusParam("1", newIn);
  const sp = useSearchParams();
  const [list, setList] = useState(initial);
  // 서버는 한 번에 40개까지 준다 — 그보다 적으면 더 없다(전에는 30 으로 판정해 30~40개일 때 「더 보기」가 헛돌았다)
  const [more, setMore] = useState(initial.length >= 40);
  const [paged, setPaged] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [mq, setMq] = useState("");
  const [dec, setDec] = useState(initDec);
  const [reserve, setReserve] = useState(false);
  const [toast, showToast] = useToast();
  const t = useRef<ReturnType<typeof setTimeout>>();
  const mt = useRef<ReturnType<typeof setTimeout>>();
  const planned = usePlannedMeetings(14);
  const startPlanned = useStartPlanned(showToast);
  const [, tick] = useState(0);
  useEffect(() => { const iv = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(iv); }, []);

  const fetchList = async (query: string, before?: string) => {
    const u = `/api/meetings?q=${encodeURIComponent(query)}${before ? `&before=${encodeURIComponent(before)}` : ""}`;
    const r = await fetch(u, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return null;
    return (await r.json()) as { meetings: Summary[]; more: boolean };
  };
  // 10초마다 새로(첫 쪽만 — 「더 보기」로 늘린 목록은 진행 중 회의만 맞춘다)
  const qRef = useRef(mq); qRef.current = mq;
  const pagedRef = useRef(paged); pagedRef.current = paged;
  useEffect(() => {
    const iv = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const d = await fetchList(qRef.current);
      if (!d) return;
      if (!pagedRef.current) { setList(d.meetings); setMore(d.more); }
      else setList((xs) => [...d.meetings.filter((m) => m.status === "live"), ...xs.filter((m) => m.status === "ended")]);
    }, 10000);
    return () => clearInterval(iv);
  }, []);
  // 회의 찾기 — 잠깐 멈추면
  useEffect(() => {
    clearTimeout(mt.current);
    mt.current = setTimeout(async () => {
      const d = await fetchList(mq);
      if (d) { setList(d.meetings); setMore(d.more); setPaged(false); }
    }, 250);
    return () => clearTimeout(mt.current);
  }, [mq]);
  useEffect(() => {
    clearTimeout(t.current);
    t.current = setTimeout(async () => {
      const r = await fetch(`/api/meetings/decisions?q=${encodeURIComponent(q)}`, { cache: "no-store" }).catch(() => null);
      if (r?.ok) setDec(((await r.json()).decisions ?? []).slice(0, 30));
    }, 250);
    return () => clearTimeout(t.current);
  }, [q]);
  // 회의 화면에서 지우고 왔으면 — 「되돌리기」
  useEffect(() => {
    const id = Number(sp.get("deleted"));
    if (!Number.isInteger(id) || id <= 0) return;
    router.replace(path, { scroll: false });
    showToast("회의를 지웠습니다", { label: "되돌리기", run: async () => {
      const r = await fetch(`/api/meetings/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restore: true }) }).catch(() => null);
      if (!r?.ok) { showToast("되돌리지 못했습니다"); return; }
      const d = await fetchList(mq); if (d) { setList(d.meetings); setMore(d.more); setPaged(false); }
      showToast("되돌렸습니다");
    } });
  }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = async () => {
    const last = list.filter((m) => m.status === "ended").at(-1);
    if (!last) return;
    const d = await fetchList(mq, last.startedAt);
    if (!d) return showToast("더 불러오지 못했습니다");
    setList((xs) => [...xs, ...d.meetings.filter((m) => !xs.some((x) => x.id === m.id))]);
    setMore(d.more); setPaged(true);
  };

  const start = async () => {
    const v = title.trim();
    if (!v || busy) return;
    setBusy(true);
    const r = await fetch("/api/meetings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: v }) }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { const d = await r?.json().catch(() => null); return showToast(d?.error ?? "회의를 열지 못했습니다"); }
    const d = await r.json();
    router.push(`/v3/room/${d.id}`);
  };

  const live = list.filter((m) => m.status === "live");
  const past = list.filter((m) => m.status === "ended");

  return (
    <>
      <div className="ed-head"><h1 className="ed-h1">회의</h1></div>
      <div className="ed-comp q">
        <span className="plus">+</span>
        <input ref={newIn} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="새 회의 이름 · Enter 면 바로 시작" aria-label="새 회의"
               onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void start(); } }} />
        <div className="opts">
          <button type="button" className="ed-comp-more" onClick={() => setReserve(true)} title="시간 · 참석자를 정해 미리 잡기">예약</button>
          <button type="button" className={`add${title.trim() && !busy ? "" : " off"}`} onClick={() => void start()}>지금 열기</button>
        </div>
      </div>
      <div className="rl-main">
        <section className="rl-sec q q1">
          {live.length > 0 && <div className="rl-gh">진행 중</div>}
          {live.map((m, i) => (
            <Link key={m.id} href={`/v3/room/${m.id}`} className="rl-row live" style={{ animationDelay: `${(i * 0.04).toFixed(2)}s` }}>
              <span className="dt"><i /></span>
              <span className="tt">{m.title}</span>
              <span className="mt">{m.startedBy} · {when(m.startedAt)}</span>
              <span className="nb tn">{m.present}명</span>
              <span className="go">들어가기</span>
            </Link>
          ))}
          {planned.length > 0 && <div className="rl-gh">예약</div>}
          {planned.map((p) => {
            const now = canStart(p);
            return (
              <div key={`p${p.id}`} className="rl-row plan">
                <span className="dt"><i /></span>
                <span className="tt">{p.title}</span>
                <span className="mt">{planWhen(p)}{p.participantIds.length ? ` · ${p.participantIds.length}명` : ""}</span>
                {planEnded(p)
                  ? <Link className="go" href={`/v3/room/${p.meetingId}`}>기록 보기</Link>
                  : p.meetingLive
                  ? <button type="button" className="go" onClick={() => void startPlanned(p)}>들어가기</button>
                  : now ? <button type="button" className="go soon" onClick={() => void startPlanned(p)}>시작</button>
                    : <span className="nb">{p.createdByName ?? ""}</span>}
              </div>
            );
          })}
          <div className="rl-gh">지난 회의</div>
          <div className="rl-tools">
            <input value={mq} onChange={(e) => setMq(e.target.value)} placeholder="회의 이름 · 날짜(12-15) 찾기" aria-label="회의 찾기" />
          </div>
          {past.map((m, i) => (
            <Link key={m.id} href={`/v3/room/${m.id}`} className="rl-row" style={{ animationDelay: `${(Math.min(12, live.length + i) * 0.03).toFixed(2)}s` }}>
              <span className="dt"><i /></span>
              <span className="tt">{m.title}</span>
              <span className="mt">{m.startedBy} · {when(m.startedAt)}</span>
              <span className="nb tn">결정 {m.decisions} · 할 일 {m.actions}</span>
            </Link>
          ))}
          {!past.length && <div className="rl-empty">{mq.trim() ? "찾는 회의가 없습니다" : "끝난 회의 없음"}</div>}
          {more && <button type="button" className="ed-btn sm rl-morebtn" onClick={() => void loadMore()}>더 보기</button>}
        </section>
        <aside className="rl-dec q q2">
          <div className="rl-dh"><span>결정</span></div>
          <div className="rl-sr"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="결정 찾기" aria-label="결정 찾기" /></div>
          <div className="rl-dl">
            {dec.map((d) => (
              <Link key={d.itemId} href={`/v3/room/${d.meetingId}`} className="rl-d">
                <b>{d.body}</b><small>{d.meetingTitle} · {md(kst(d.decidedAt).slice(0, 10))}</small>
              </Link>
            ))}
            {!dec.length && <div className="rl-empty">{q.trim() ? "찾는 결정이 없습니다" : "회의에서 「확정」한 결정이 여기 모입니다"}</div>}
          </div>
        </aside>
      </div>
      {reserve && <ReserveModal title={title.trim()} onClose={() => setReserve(false)} onDone={(msg) => { setTitle(""); showToast(`${msg} · 시작 10분 전부터 「시작」을 누를 수 있습니다`); }} />}
      {toast}
    </>
  );
}
