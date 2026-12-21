"use client";

// 구성원 관리(관리자) — 추가 · 역할 · 관리자 권한 · 삭제.
// 「삭제」는 계정을 끈다(비활성) — 그 사람이 남긴 업무 · 기록은 그대로 남고, 「지운 구성원」에서 되살린다.
// 추가하면 임시 비밀번호가 **한 번만** 나온다. 그 사람은 처음 로그인하면 비밀번호부터 바꾼다.
// 비밀번호를 잊은 사람은 줄마다 있는 「임시 비밀번호 다시 발급」으로 같은 흐름을 한 번 더 탄다.
// 규칙은 lib/work/members.ts(서버와 같은 기준), API 는 /api/members 그대로.
import { useCallback, useEffect, useState } from "react";
import { initial, isEnter } from "@/lib/core/rules";
import { useMeta } from "@/components/common/data";
import {
  whyCannotLower, whyCannotDeactivate, grantFixedWhy, roleBlocked, grantOffBlocked, ROLE_LABEL, ROLE_CHOICES, type MemberRow,
} from "@/lib/work/members";

/** 임시 비밀번호를 한 번만 보여 주는 상자 — 추가할 때와 다시 발급할 때가 같은 모양을 쓴다 */
function Issued({ made, again, onDone }: { made: { name: string; email: string; pw: string }; again?: boolean; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const msg = `[통합업무관리] ${made.name}님 ${again ? "임시 비밀번호" : "계정"}\n주소: ${window.location.origin}\n아이디: ${made.email}\n임시 비밀번호: ${made.pw}\n로그인하면 비밀번호를 바꿔 주세요.`;
  return (
    <div className="mem-made" role="status">
      <div><b>{made.name}</b> {again ? "님의 임시 비밀번호를 다시 발급했습니다" : "계정을 만들었습니다"}. 아래 임시 비밀번호는 <b>지금 한 번만</b> 보입니다.</div>
      <div>아이디 <code>{made.email}</code> · 임시 비밀번호 <code>{made.pw}</code></div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="ed-btn sm" onClick={async () => { try { await navigator.clipboard.writeText(msg); setCopied(true); } catch { /* 직접 옮겨 적는다 */ } }}>{copied ? "복사됨 ✓" : "안내 문구 복사"}</button>
        <button type="button" className="ed-btn sm pri" onClick={onDone}>완료</button>
      </div>
    </div>
  );
}

function AddMember({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [made, setMade] = useState<{ name: string; email: string; pw: string } | null>(null);
  const ok = name.trim() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const add = async () => {
    if (!ok || busy) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/members", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: name.trim(), email: email.trim(), role }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(d.error ?? "추가하지 못했습니다"); return; }
    setMade({ name: name.trim(), email: email.trim().toLowerCase(), pw: d.tempPassword });
    setName(""); setEmail(""); setRole("member");
    await onDone();
  };
  return (
    <section className="ed-sec q" style={{ gap: 12 }}>
      <h2>구성원 추가</h2>
      {made ? (
        <Issued made={made} onDone={() => setMade(null)} />
      ) : (
        <div className="mem-add">
          <input className="ed-input" placeholder="이름" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="이름" />
          <input className="ed-input" placeholder="아이디(이메일)" value={email} type="email" onChange={(e) => setEmail(e.target.value)} aria-label="아이디(이메일)"
                 onKeyDown={(e) => { if (isEnter(e)) void add(); }} />
          <select className="ed-input" value={role} onChange={(e) => setRole(e.target.value)} aria-label="역할">
            {ROLE_CHOICES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <button type="button" className="ed-btn pri" disabled={!ok || busy} onClick={() => void add()}>{busy ? "추가 중" : "추가"}</button>
        </div>
      )}
      {err && <div className="ed-err" role="status">{err}</div>}
    </section>
  );
}

const ADMIN_MAX = 2;

export default function Members({ me }: { me: number }) {
  const [rows, setRows] = useState<MemberRow[] | null>(null);
  const meta = useMeta();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<Record<number, string>>({});
  const [reissued, setReissued] = useState<{ name: string; email: string; pw: string } | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/members", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) { setErr("불러오지 못했습니다"); return; }
    const d = await r.json().catch(() => ({}));
    setRows((d.members ?? []).map((m: { id: number; displayName: string; email: string | null; role: string; adminGrant: boolean; isActive: boolean }) =>
      ({ id: m.id, name: m.displayName, email: m.email, role: m.role, adminGrant: m.adminGrant === true, isActive: m.isActive !== false })));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const send = async (id: number, patch: Record<string, unknown>) => {
    setBusy(id); setNote((n) => ({ ...n, [id]: "" }));
    const r = await fetch(`/api/members/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setNote((n) => ({ ...n, [id]: d.error ?? "바꾸지 못했습니다" })); return; }
    await load();
  };
  // 비밀번호를 잊은 사람 — 지금 비밀번호는 바로 못 쓰게 되므로 한 번 묻는다
  const reissue = async (m: MemberRow) => {
    if (!window.confirm(`${m.name}님의 임시 비밀번호를 새로 만들까요?\n지금 비밀번호로는 더 로그인할 수 없고, 새 임시 비밀번호로 들어가 바로 바꾸게 됩니다.`)) return;
    setBusy(m.id); setNote((n) => ({ ...n, [m.id]: "" }));
    const r = await fetch(`/api/members/${m.id}/password`, { method: "POST" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(null);
    if (!r?.ok || !d.tempPassword) { setNote((n) => ({ ...n, [m.id]: d.error ?? "다시 발급하지 못했습니다" })); return; }
    setReissued({ name: m.name, email: m.email ?? "", pw: d.tempPassword });
  };
  const list = rows ?? [];
  const live = list.filter((m) => m.isActive);
  const gone = list.filter((m) => !m.isActive);
  // 팀 소개 「사람 정하기」에서 숨긴 계정(관리 계정 등)은 접어 둔다 — 지우지 않고, 펼치면 그대로 고칠 수 있다(2026-12-21 대표)
  const hiddenIds = new Set(meta?.team?.hidden ?? []);
  const shown = live.filter((m) => !hiddenIds.has(m.id)), quiet = live.filter((m) => hiddenIds.has(m.id));
  // 관리자 기준 2명(대표 · 팀장, 2026-12-17 개인정보 점검) — 넘으면 표시만 한다
  const admins = live.filter((m) => m.role === "admin" || m.adminGrant).length;
  const remove = (m: MemberRow) => {
    if (!window.confirm(`${m.name}님을 구성원에서 지울까요?\n로그인할 수 없게 되고 담당자 목록에서 빠집니다.\n남긴 업무 · 기록은 그대로 남고, 아래 「지운 구성원」에서 되살릴 수 있습니다.`)) return;
    void send(m.id, { isActive: false });
  };
  const row = (m: MemberRow) => {
    // 줄 아래 글은 고칠 수 없는 이유 · 오류만 — 삭제를 못 하는 이유는 삭제 버튼에 대면 보인다
    const why = note[m.id] || whyCannotLower(list, m);
    const offWhy = whyCannotDeactivate(list, m, me);
    const fixed = grantFixedWhy(m);
    return (
      <div key={m.id} className="mem-row">
        <span className="ed-av">{initial(m.name)}</span>
        <div className="mem-who"><b>{m.name}</b><small>{m.email || "—"}
          <button type="button" className="mem-pw" disabled={busy === m.id} onClick={() => void reissue(m)}>임시 비밀번호 다시 발급</button></small></div>
        <select className="ed-input mem-sel" aria-label={`${m.name} 역할`} value={m.role} disabled={busy === m.id} onChange={(e) => void send(m.id, { role: e.target.value })}>
          {ROLE_CHOICES.map((r) => <option key={r} value={r} disabled={r !== m.role && roleBlocked(list, m, r)}>{ROLE_LABEL[r]}</option>)}
        </select>
        {fixed ? <span className="ed-badge" title={fixed}>권한 고정</span> : (
          <button type="button" className={`ed-chip${m.adminGrant ? " on" : ""}`} disabled={busy === m.id || grantOffBlocked(list, m)}
                  aria-pressed={m.adminGrant} onClick={() => void send(m.id, { adminGrant: !m.adminGrant })}>관리자 권한{m.adminGrant ? " ✓" : ""}</button>
        )}
        <button type="button" className="ed-btn sm gh red" disabled={busy === m.id || offWhy !== null}
                title={offWhy ?? undefined} onClick={() => remove(m)}>삭제</button>
        {why && <div className="mem-why">{why}</div>}
      </div>
    );
  };
  return (
    <div className="ed-page">
      <div className="ed-head"><h1 className="ed-h1">구성원 관리</h1>
        {rows && <span className={`mem-admins${admins > ADMIN_MAX ? " over" : ""}`}
          title="관리자는 전체 이메일 · 수집 키 · 접속기록 · 역할 변경을 다룹니다. 개인정보 최소 권한 기준으로 대표 · 팀장 2명만 둡니다. 팀원은 관리자 권한 없이 일할 수 있습니다.">관리자 {admins}명 · 기준 {ADMIN_MAX}명</span>}</div>
      {err && <div className="ed-err">{err}</div>}
      <AddMember onDone={load} />
      {reissued && <Issued made={reissued} again onDone={() => setReissued(null)} />}
      <section className="ed-sec q" style={{ gap: 0, padding: "8px 22px" }}>
        {rows === null ? <div className="ed-empty">불러오는 중</div> : shown.length === 0 ? <div className="ed-empty">비어 있음</div> : shown.map(row)}
      </section>
      {quiet.length > 0 && (
        <details className="ed-sec q mem-quiet" style={{ gap: 0, padding: "12px 22px" }}>
          <summary title="팀 소개 「사람 정하기」에서 숨긴 계정 — 팀 화면 · 담당 고르기에 나오지 않습니다">팀에 안 보이는 계정 <b className="tn">{quiet.length}</b></summary>
          {quiet.map(row)}
        </details>
      )}
      {gone.length > 0 && (
        <section className="ed-sec q" style={{ gap: 0, padding: "12px 22px" }}>
          <h2 style={{ marginBottom: 6 }}>지운 구성원</h2>
          {gone.map((m) => (
            <div key={m.id} className="mem-off">
              <span className="ed-av">{initial(m.name)}</span>
              <div className="mem-who"><b>{m.name}</b><small>{m.email || "—"}</small></div>
              <button type="button" className="ed-btn sm" disabled={busy === m.id} onClick={() => void send(m.id, { isActive: true })}>되살리기</button>
              {note[m.id] && <span className="ed-err">{note[m.id]}</span>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
