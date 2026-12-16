"use client";

// 팀 소개 (홈 › 팀 소개, 2026-12-16 대표) — 꼭 필요한 것만, 우리 방식으로.
//   위: 슬로건 한 줄(크게) + 보조 한 줄. 팀장 · 관리자가 그 자리에서 고친다.
//   숫자: 인원 · 지금 맡은 업무 · 7일 완료 — 상자 없이 숫자만. 업무 숫자는 실제 업무에서 센다(손으로 적지 않는다).
//   사람: 한 줄에 한 명(선으로 나눔) — 이니셜 · 이름 · 직급 · 직책 · 파트 · 업무 범위 · 맡은 업무 n.
//     본인 줄은 「고치기」, 팀장 · 관리자는 모든 줄. 업무 범위는 쉼표로 여러 개.
//   카드 줄 · 색 띠 · 상자 안 상자는 쓰지 않는다(CLAUDE.md 화면 디자인).
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { initial, personColors } from "@/lib/ed/core";
import { useMeta } from "../data";
import { api, useToast } from "../ui";

interface Profile { rank: string; title: string; part: string; scope: string[] }
interface Member { id: number; name: string; role: string; profile: Profile; open: number; done7: number }
interface View { intro: { slogan: string; line: string }; members: Member[]; canLead: boolean; meId: number; readOnly: boolean }

export default function TeamScreen() {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [editIntro, setEditIntro] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [toast, showToast] = useToast();
  const load = useCallback(() => api<View>("/api/ed/team").then(setV).catch((e) => setErr(e instanceof Error ? e.message : "읽지 못했습니다")), []);
  useEffect(() => { void load(); }, [load]);
  const meta = useMeta();
  // 달력 · 업무 화면과 같은 사람은 같은 색(meta.people 순서)
  const colors = useMemo(() => personColors(meta?.people ?? []), [meta]);

  if (err) return <div className="ed-page tm-page"><div className="ed-err">{err}</div></div>;
  if (!v) return <div className="ed-page tm-page" aria-busy="true"><div className="tm-skel" /></div>;

  const open = v.members.reduce((a, m) => a + m.open, 0);
  const done7 = v.members.reduce((a, m) => a + m.done7, 0);
  const canEdit = (id: number) => !v.readOnly && (v.canLead || id === v.meId);

  return (
    <div className="ed-page tm-page">
      <div className="ed-head"><h1 className="ed-h1">팀 소개</h1></div>

      <section className="tm-hero" aria-label="팀 슬로건">
        {editIntro ? (
          <IntroForm intro={v.intro} onCancel={() => setEditIntro(false)}
                     onSaved={(intro) => { setV({ ...v, intro }); setEditIntro(false); showToast("슬로건을 바꿨습니다"); }} />
        ) : (
          <>
            {v.intro.slogan
              ? <p className="tm-slogan" data-user-text>{v.intro.slogan}</p>
              : <p className="tm-slogan empty">슬로건을 정해 주세요</p>}
            {v.intro.line && <p className="tm-line" data-user-text>{v.intro.line}</p>}
            {v.canLead && <button type="button" className="tm-edit" onClick={() => setEditIntro(true)}>{v.intro.slogan ? "고치기" : "정하기"}</button>}
          </>
        )}
        <dl className="tm-nums">
          <div><dt>인원</dt><dd className="tn">{v.members.length}<small>명</small></dd></div>
          <div title="팀 업무 중 시작 전 · 진행 · 검토"><dt>맡은 업무</dt><dd className="tn">{open}<small>건</small></dd></div>
          <div title="최근 7일 완료한 팀 업무"><dt>7일 완료</dt><dd className="tn">{done7}<small>건</small></dd></div>
        </dl>
      </section>

      <section className="tm-people" aria-label="팀원">
        <h2 className="tm-h2">사람</h2>
        <ul>
          {v.members.map((m) => (
            <li key={m.id} className={editId === m.id ? "on" : undefined} style={{ ["--pc" as string]: colors.get(m.id) ?? "var(--accent)" }}>
              {editId === m.id ? (
                <ProfileForm m={m} onCancel={() => setEditId(null)}
                             onSaved={(profile) => { setV({ ...v, members: v.members.map((x) => (x.id === m.id ? { ...x, profile } : x)) }); setEditId(null); showToast(`${m.name} 소개를 저장했습니다`); }} />
              ) : (
                <Row m={m} me={m.id === v.meId} canEdit={canEdit(m.id)} onEdit={() => setEditId(m.id)} />
              )}
            </li>
          ))}
        </ul>
      </section>
      {toast}
    </div>
  );
}

function Row({ m, me, canEdit, onEdit }: { m: Member; me: boolean; canEdit: boolean; onEdit: () => void }) {
  const p = m.profile;
  const empty = !p.rank && !p.title && !p.part && !p.scope.length;
  return (
    <div className="tm-row">
      <span className="tm-av" aria-hidden>{initial(m.name)}</span>
      <div className="tm-who">
        <b>{m.name}{me && <em>나</em>}</b>
        <span data-user-text>{[p.rank, p.title].filter(Boolean).join(" · ") || (m.role === "lead" ? "팀장" : "")}</span>
      </div>
      <div className="tm-what" data-user-text>
        {p.part && <span className="tm-part">{p.part}</span>}
        {p.scope.length > 0
          ? <span className="tm-scope">{p.scope.map((s, i) => <span key={i}>{s}</span>)}</span>
          : empty && <span className="tm-none">소개 없음</span>}
      </div>
      <Link href={`/v3/people/${m.id}`} className="tm-load" title="지금 맡은 팀 업무 · 최근 7일 완료">
        <b className="tn">{m.open}</b><span>맡은 업무</span>
        {m.done7 > 0 && <i className="tn">+{m.done7} 완료</i>}
      </Link>
      {canEdit ? <button type="button" className="tm-edit" onClick={onEdit}>{empty ? "채우기" : "고치기"}</button> : <span className="tm-edit-sp" />}
    </div>
  );
}

function IntroForm({ intro, onCancel, onSaved }: { intro: View["intro"]; onCancel: () => void; onSaved: (i: View["intro"]) => void }) {
  const [slogan, setSlogan] = useState(intro.slogan);
  const [line, setLine] = useState(intro.line);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try { const r = await api<{ intro: View["intro"] }>("/api/ed/team", { method: "PUT", body: { intro: { slogan, line } } }); onSaved(r.intro); }
    catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); setBusy(false); }
  };
  return (
    <div className="tm-form">
      <input className="ed-input tm-in-slogan" autoFocus value={slogan} maxLength={60} onChange={(e) => setSlogan(e.target.value)} placeholder="슬로건 (60자 안)" aria-label="슬로건" />
      <input className="ed-input" value={line} maxLength={80} onChange={(e) => setLine(e.target.value)} placeholder="보조 한 줄 (선택)" aria-label="보조 한 줄" />
      {err && <div className="ed-err">{err}</div>}
      <div className="tm-acts">
        <button type="button" className="ed-btn sm" onClick={onCancel}>취소</button>
        <button type="button" className="ed-btn sm pri" disabled={busy} onClick={() => void save()}>{busy ? "저장 중…" : "저장"}</button>
      </div>
    </div>
  );
}

function ProfileForm({ m, onCancel, onSaved }: { m: Member; onCancel: () => void; onSaved: (p: Profile) => void }) {
  const [rank, setRank] = useState(m.profile.rank);
  const [title, setTitle] = useState(m.profile.title);
  const [part, setPart] = useState(m.profile.part);
  const [scope, setScope] = useState(m.profile.scope.join(", "));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    const profile = { rank, title, part, scope: scope.split(/[,\n]/).map((s) => s.trim()).filter(Boolean) };
    try { const r = await api<{ profile: Profile }>("/api/ed/team", { method: "PUT", body: { id: m.id, profile } }); onSaved(r.profile); }
    catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); setBusy(false); }
  };
  const onKey = (e: React.KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
  return (
    <div className="tm-form tm-pform" onKeyDown={onKey}>
      <div className="tm-fh"><span className="tm-av" aria-hidden>{initial(m.name)}</span><b>{m.name}</b></div>
      <div className="tm-grid">
        <label><span>직급</span><input className="ed-input" autoFocus value={rank} maxLength={20} onChange={(e) => setRank(e.target.value)} placeholder="예: 매니저" /></label>
        <label><span>직책</span><input className="ed-input" value={title} maxLength={30} onChange={(e) => setTitle(e.target.value)} placeholder="예: 플랫폼 PM" /></label>
        <label><span>파트</span><input className="ed-input" value={part} maxLength={20} onChange={(e) => setPart(e.target.value)} placeholder="예: 기획" /></label>
      </div>
      <label className="tm-wide"><span title="쉼표로 여러 개, 최대 8개">업무 범위</span>
        <input className="ed-input" value={scope} onChange={(e) => setScope(e.target.value)} placeholder="예: 콘텐츠 기획, 고객 상담, 데이터 분석" />
      </label>
      {err && <div className="ed-err">{err}</div>}
      <div className="tm-acts">
        <button type="button" className="ed-btn sm" onClick={onCancel}>취소</button>
        <button type="button" className="ed-btn sm pri" disabled={busy} onClick={() => void save()}>{busy ? "저장 중…" : "저장"}</button>
      </div>
    </div>
  );
}
