"use client";

// 설정(팀장 · 관리자) — 가오픈 날짜 · 진척 편집자 · 보고 파트 순서 · 전체 내려받기(관리자). 칸마다 따로 저장한다.
// Notion 연결은 2026-12-17 걷어냄 — 저장한 값을 읽는 곳이 없었다.
import { useEffect, useState } from "react";
import ErrorLog from "./ErrorLog";
import CustomerData from "./CustomerData";

interface Person { id: number; name: string }
interface Platform { open: { openAt: string }; editor: { id: number; name: string } | null; people: Person[] }

const seoulDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString().slice(0, 10);

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  return { ok: !!r?.ok, data: r ? await r.json().catch(() => null) : null };
}

/** 보고 파트 순서 — 팀 기본값. 새 보고가 이 순서로 시작한다(보고마다 바꿀 수 있다) */
const PARTS: Record<string, string> = { platform: "플랫폼", rnd: "R&D", etc: "기타" };
function ReportOrder() {
  const [order, setOrder] = useState<string[] | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { void fetch("/api/team-reports/settings", { cache: "no-store" }).then((r) => r.json()).then((d) => setOrder(d.partOrder)).catch(() => {}); }, []);
  const move = async (i: number, k: number) => {
    if (!order) return;
    const o = [...order]; const [x] = o.splice(i, 1); o.splice(i + k, 0, x); setOrder(o);
    const r = await send("/api/team-reports/settings", "PUT", { partOrder: o });
    setMsg(r.ok ? "저장됨 ✓" : r.data?.error ?? "저장하지 못했습니다");
  };
  return (
    <section className="ed-sec q q3">
      <h2>보고 파트 순서</h2>
      {order && order.map((p, i) => (
        <div key={p} className="ed-row"><span className="k">{i + 1}. {PARTS[p]}</span><span className="ed-sp" />
          <button type="button" className="ed-btn sm" disabled={i === 0} onClick={() => void move(i, -1)} aria-label="위로">↑</button>
          <button type="button" className="ed-btn sm" disabled={i === order.length - 1} onClick={() => void move(i, 1)} aria-label="아래로">↓</button></div>
      ))}
      {msg && <div className="ed-ok" role="status">{msg}</div>}
    </section>
  );
}

/** 전체 내려받기(zip) — 관리자만. 서버가 다시 막는다(/api/settings/backup) */
function Backup() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const run = async () => {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/settings/backup", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) {
      const d = r ? await r.json().catch(() => ({})) : {};
      setBusy(false); setMsg({ ok: false, t: d.error ?? "내려받지 못했습니다" }); return;
    }
    const blob = await r.blob();
    const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "teamboard.zip";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setBusy(false); setMsg({ ok: true, t: "내려받았습니다 ✓" });
  };
  return (
    <section className="ed-sec q q4">
      <h2>전체 내려받기</h2>
      <p className="me-faint" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
        업무 · 문서 · 회의록 · 팀 실적 보고 · 월간 보고 · 목표 · 고객상담을 CSV 파일로 묶어 zip 하나로 받습니다.
        내가 화면에서 볼 수 있는 것만 담기고, 업무일지는 내 것만, 고객 연락처와 플랫폼 고객 데이터는 빠집니다.
      </p>
      <div><button type="button" className="ed-btn pri" disabled={busy} onClick={() => void run()}>{busy ? "만드는 중" : "zip 내려받기"}</button></div>
      {msg && <div className={msg.ok ? "ed-ok" : "ed-err"} role="status">{msg.t}</div>}
    </section>
  );
}

export default function Settings({ admin = false }: { admin?: boolean }) {
  const [p, setP] = useState<Platform | null>(null);
  const [openDay, setOpenDay] = useState("");
  const [editor, setEditor] = useState("");
  const [note, setNote] = useState<Record<string, { ok: boolean; t: string }>>({});
  const say = (k: string, ok: boolean, t: string) => setNote((m) => ({ ...m, [k]: { ok, t } }));

  const load = async () => {
    const a = await send("/api/settings/platform", "GET");
    if (a.ok) { setP(a.data); setOpenDay(seoulDay(a.data.open.openAt)); setEditor(a.data.editor ? String(a.data.editor.id) : ""); }
  };
  useEffect(() => { void load(); }, []);

  const saveOpen = async () => {
    const r = await send("/api/settings/platform", "PUT", { openAt: `${openDay}T00:00:00+09:00` });
    say("open", r.ok, r.ok ? "저장됨 ✓" : r.data?.error ?? "저장하지 못했습니다"); if (r.ok) void load();
  };
  const saveEditor = async () => {
    const r = await send("/api/settings/platform", "PUT", { progressEditorId: editor ? Number(editor) : null });
    say("editor", r.ok, r.ok ? "저장됨 ✓" : r.data?.error ?? "저장하지 못했습니다"); if (r.ok) void load();
  };
  const Note = ({ k }: { k: string }) => note[k] ? <div className={note[k].ok ? "ed-ok" : "ed-err"} role="status">{note[k].t}</div> : null;

  return (
    <div className="ed-page set-page">
      <div className="ed-head"><h1 className="ed-h1">설정</h1></div>
      {!p ? <div className="ed-empty">불러오는 중</div> : (
        <>
          <section className="ed-sec q">
            <h2 title="플랫폼을 처음 연 날 — 고객 화면 숫자의 기준일">가오픈 날짜</h2>
            <div className="me-pw">
              <input type="date" className="ed-input" aria-label="가오픈 날짜" value={openDay} onChange={(e) => setOpenDay(e.target.value)} />
              <button type="button" className="ed-btn pri" disabled={!openDay || openDay === seoulDay(p.open.openAt)} onClick={() => void saveOpen()}>저장</button>
            </div>
            <Note k="open" />
          </section>
          <section className="ed-sec q q1">
            <h2 title="업무 진척(%)을 고칠 수 있는 단 한 사람">진척 편집자</h2>
            <div className="me-pw">
              <select className="ed-input" aria-label="진척 편집자" value={editor} onChange={(e) => setEditor(e.target.value)}>
                <option value="">지정 안 함</option>
                {p.people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button type="button" className="ed-btn pri" disabled={editor === (p.editor ? String(p.editor.id) : "")} onClick={() => void saveEditor()}>저장</button>
            </div>
            <Note k="editor" />
          </section>
          <ReportOrder />
          {admin && <CustomerData />}
          {admin && <Backup />}
          {admin && <ErrorLog />}
        </>
      )}
    </div>
  );
}
