"use client";

// 팀 소개 (홈 › 팀 소개) v3 — 2026-12-17 대표: 틀에 갇히지 말고 리드해라.
//   ① 표지 — 화면을 꽉 채우는 슬로건(`*낱말*` 강조) · 보조 한 줄, 오른쪽에 숫자 셋(사람 · 푸는 중 · 12주 해결)을 선으로만.
//   ② 사람 판 — 사람마다 세로 판 하나(색 = 그 사람 색, 큰 성 글자가 배경). 올리거나 누르면 그 판이 넓게 펼쳐지고
//      파트 · 이름 · 직급·직책 · 업무 범위 · 지금 맡은 업무 · 12주 막대가 순서대로 올라온다. 접힌 판은 세로 이름만.
//   ③ 함께 — 별자리(선 = 같은 업무를 함께 한 횟수)와 12주 동안 푼 문제가 쌓이는 곡선.
//   업무 숫자는 실제 업무에서 센다(완료 = 주담당 기준). 색 띠 · 카드 줄 · 상자 안 상자 없음. 무한 반복 움직임 없음.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { initial, personColors } from "@/lib/ed/core";
import { useMeta } from "../data";
import { api, useToast } from "../ui";

interface Profile { rank: string; title: string; part: string; scope: string[]; photo: string }
interface Member { id: number; name: string; role: string | null; profile: Profile; open: number; done7: number; weeks: number[]; now: { id: number; title: string; status: string }[] }
interface View {
  intro: { slogan: string; line: string }; members: Member[]; canLead: boolean; meId: number; readOnly: boolean;
  weeks: number[]; links: { a: number; b: number; n: number }[]; shared: number;
  hidden: { id: number; name: string }[];
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** `*낱말*` → 강조 */
function Slogan({ text }: { text: string }) {
  const parts = text.split(/(\*[^*]+\*)/g).filter(Boolean);
  return <>{parts.map((p, i) => (p.startsWith("*") && p.endsWith("*") && p.length > 2 ? <em key={i}>{p.slice(1, -1)}</em> : <span key={i}>{p}</span>))}</>;
}

export default function TeamScreen() {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [editIntro, setEditIntro] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [setup, setSetup] = useState(false);
  const [toast, showToast] = useToast();
  const strip = useRef<HTMLElement>(null);
  const load = useCallback(() => api<View>("/api/ed/team").then(setV).catch((e) => setErr(e instanceof Error ? e.message : "읽지 못했습니다")), []);
  // `?fill=` — 붙여넣을 줄을 담은 주소로 열면 「사람 정하기」가 채워진 채 열린다(저장은 사람이 누른다). 주소에서는 바로 지운다
  const [fill, setFill] = useState<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    const f = u.searchParams.get("fill");
    if (f === null) return;
    setFill(f.slice(0, 4000));
    u.searchParams.delete("fill");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  }, []);
  useEffect(() => { if (fill && v?.canLead) setSetup(true); }, [fill, v?.canLead]);
  useEffect(() => { void load(); }, [load]);
  const meta = useMeta();
  // 달력 · 업무 화면과 같은 사람은 같은 색(meta.people 순서)
  const colors = useMemo(() => personColors(meta?.people ?? []), [meta]);
  const colorOf = (id: number) => colors.get(id) ?? "var(--accent)";

  if (err) return <div className="ed-page tm-page"><div className="ed-err">{err}</div></div>;
  if (!v) return <div className="ed-page tm-page" aria-busy="true"><div className="tm-skel" /></div>;

  const open = sum(v.members.map((m) => m.open));
  const solved = sum(v.weeks);
  const canEdit = (id: number) => !v.readOnly && (v.canLead || id === v.meId);
  const on = sel !== null && v.members.some((m) => m.id === sel) ? sel : v.members[0]?.id ?? null;
  const pick = (id: number) => { setSel(id); strip.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
  const editing = v.members.find((m) => m.id === editId) ?? null;
  const ties = v.members.length >= 2 && (v.links.length > 0 || solved > 0);

  return (
    <div className="ed-page tm-page">
      {/* 제목은 하위 탭(팀 소개)과 슬로건이 대신한다 — 읽는 기계에만 */}
      <h1 className="tm-vh">팀 소개</h1>

      {/* ① 표지 — 슬로건이 주인공, 숫자 셋은 오른쪽 아래에 세로로(상자 없이) */}
      <section className="tm-cover" aria-label="팀 슬로건">
        <div className="tm-lead">
          {editIntro ? (
            <IntroForm intro={v.intro} onCancel={() => setEditIntro(false)}
                       onSaved={(intro) => { setV({ ...v, intro }); setEditIntro(false); showToast("슬로건을 바꿨습니다"); }} />
          ) : (
            <>
              <p className="tm-slogan" data-user-text><Slogan text={v.intro.slogan} /></p>
              {v.intro.line && <p className="tm-line" data-user-text>{v.intro.line}</p>}
              {v.canLead && <button type="button" className="tm-edit" onClick={() => setEditIntro(true)}>슬로건 고치기</button>}
            </>
          )}
        </div>
        <dl className="tm-nums">
          <div><dt>사람</dt><dd className="tn">{v.members.length}</dd></div>
          <div title="지금 맡고 있는 팀 업무(시작 전 · 진행 · 검토)"><dt>푸는 중</dt><dd className="tn">{open}</dd></div>
          <div title="최근 12주 완료한 팀 업무"><dt>12주 해결</dt><dd className="tn">{solved}</dd></div>
        </dl>
      </section>

      {/* ② 사람 — 세로로 긴 판이 나란히. 올리거나 누르면 그 사람 판이 펼쳐진다 */}
      <section className="tm-people" aria-label="팀원" ref={strip}>
        <div className="tm-ph">
          <h2 className="tm-h2">사람</h2>
          {v.canLead && !setup && <button type="button" className="tm-edit" onClick={() => setSetup(true)} title="보일 사람 · 순서 · 소개를 한 번에">사람 정하기</button>}
        </div>
        {setup && <Setup v={v} initial={fill ?? undefined} onClose={() => { setSetup(false); setFill(null); }} onSaved={() => { setSetup(false); setFill(null); void load(); showToast("사람 · 순서 · 소개를 정했습니다"); }} />}
        <ul className="tm-acc" style={{ ["--n" as string]: v.members.length }}>
          {v.members.map((m, i) => (
            <Panel key={m.id} m={m} i={i} on={m.id === on} me={m.id === v.meId} color={colorOf(m.id)}
                   canEdit={canEdit(m.id)} canOpen={v.canLead || m.id === v.meId}
                   onPick={() => setSel(m.id)} onEdit={() => { setSel(m.id); setEditId(m.id); }} />
          ))}
        </ul>
        {editing && (
          <div className="tm-editbox" style={{ ["--pc" as string]: colorOf(editing.id) }}>
            <ProfileForm m={editing} onCancel={() => setEditId(null)}
                         onSaved={(profile) => { setV({ ...v, members: v.members.map((x) => (x.id === editing.id ? { ...x, profile } : x)) }); setEditId(null); showToast(`${editing.name} 소개를 저장했습니다`); }} />
          </div>
        )}
      </section>

      {/* ③ 함께 — 누가 누구와 일했는지(별자리) · 팀이 푼 문제가 쌓인 길. 쌓인 게 없으면 통째로 숨긴다 */}
      {ties && (
        <section className="tm-ties" aria-label="함께 일한 사이">
          <Constellation v={v} hot={hot ?? on} setHot={setHot} colorOf={colorOf} onPick={pick} />
          <div className="tm-tside">
            <h2 className="tm-h2">함께 한 일 <b className="tn">{v.shared}</b></h2>
            {solved > 0 && <Growth weeks={v.weeks} />}
          </div>
        </section>
      )}
      {toast}
    </div>
  );
}

/** 12주 동안 푼 문제가 쌓이는 곡선 — 주마다 몇 건이었는지는 올려 보면 */
function Growth({ weeks }: { weeks: number[] }) {
  const W = 560, H = 120, P = 6;
  const cum = weeks.reduce<number[]>((a, n) => [...a, (a[a.length - 1] ?? 0) + n], []);
  const max = Math.max(1, cum[cum.length - 1] ?? 0);
  const x = (i: number) => P + (i * (W - P * 2)) / Math.max(1, weeks.length - 1);
  const y = (n: number) => H - 4 - (n / max) * (H - 16);
  const line = cum.map((n, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(" ");
  const area = `${line} L${x(cum.length - 1).toFixed(1)},${H - 4} L${x(0).toFixed(1)},${H - 4} Z`;
  const last = weeks[weeks.length - 1] ?? 0;
  return (
    <figure className="tm-grow" aria-label={`12주 동안 푼 문제 ${max}건, 이번 주 ${last}건`}>
      <figcaption><b>푼 문제가 쌓인 길</b><span className="tn">이번 주 +{last}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img">
        <defs>
          <linearGradient id="tmGrowFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--accent)" stopOpacity=".28" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={P} x2={W - P} y1={H - 4} y2={H - 4} className="tm-base" />
        <path d={area} fill="url(#tmGrowFill)" className="tm-area" />
        <path d={line} className="tm-curve" pathLength={1} />
        {cum.map((n, i) => (
          <g key={i} className="tm-wk">
            <rect x={x(i) - (W - P * 2) / weeks.length / 2} y={0} width={(W - P * 2) / weeks.length} height={H - 4} />
            <circle cx={x(i)} cy={y(n)} r={i === cum.length - 1 ? 5 : 3} className={i === cum.length - 1 ? "now" : undefined} />
            <title>{`${i === cum.length - 1 ? "이번 주" : `${cum.length - 1 - i}주 전`} · 그 주 ${weeks[i]}건 · 누적 ${n}건`}</title>
          </g>
        ))}
      </svg>
      <div className="tm-axl"><span>12주 전</span>{!cum[cum.length - 1] && <em>아직 쌓인 해결이 없습니다</em>}<span>이번 주</span></div>
    </figure>
  );
}

/** 별자리 — 가운데 함께 한 일, 둘레에 사람, 선 = 같은 업무를 함께 한 횟수 */
function Constellation({ v, hot, setHot, colorOf, onPick }: {
  v: View; hot: number | null; setHot: (id: number | null) => void; colorOf: (id: number) => string; onPick: (id: number) => void;
}) {
  const S = 440, C = S / 2, R = 152;
  const n = v.members.length;
  const solvedOf = (m: Member) => sum(m.weeks);
  const maxSolved = Math.max(1, ...v.members.map(solvedOf));
  const maxLink = Math.max(1, ...v.links.map((l) => l.n));
  const pos = new Map(v.members.map((m, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, n);
    return [m.id, { x: C + R * Math.cos(a), y: C + R * Math.sin(a), a }];
  }));
  const on = (l: { a: number; b: number }) => hot !== null && (l.a === hot || l.b === hot);
  return (
    <figure className="tm-sky" aria-label="함께 일한 사이" onPointerLeave={() => setHot(null)}>
      <svg viewBox={`0 0 ${S} ${S}`} role="img">
        <circle cx={C} cy={C} r={R} className="tm-orbit" />
        {v.links.map((l, i) => {
          const p = pos.get(l.a)!, q = pos.get(l.b)!;
          const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
          const cx = C + (mx - C) * 0.25, cy = C + (my - C) * 0.25;
          return (
            <path key={`${l.a}-${l.b}`} d={`M${p.x},${p.y} Q${cx},${cy} ${q.x},${q.y}`} pathLength={1}
                  className={`tm-link${on(l) ? " on" : hot !== null ? " dim" : ""}`}
                  style={{ strokeWidth: 1.2 + 4.8 * (l.n / maxLink), ["--d" as string]: `${0.35 + i * 0.05}s`, ["--lc" as string]: on(l) ? colorOf(hot!) : undefined }}>
              <title>{`${v.members.find((m) => m.id === l.a)?.name} · ${v.members.find((m) => m.id === l.b)?.name} — 함께 한 업무 ${l.n}건`}</title>
            </path>
          );
        })}
        <circle cx={C} cy={C} r={58} className="tm-orbit in" />
        <text x={C} y={C + 4} textAnchor="middle" className={`tm-core tn${v.shared ? "" : " z"}`}>{v.shared}</text>
        <text x={C} y={C + 28} textAnchor="middle" className="tm-core-l">함께 한 일</text>
        <title>최근 180일, 둘 이상이 함께 한 팀 업무</title>
        {v.members.map((m, i) => {
          const p = pos.get(m.id)!;
          const r = 15 + 13 * Math.sqrt(solvedOf(m) / maxSolved);
          const lx = C + (R + r + 16) * Math.cos(p.a), ly = C + (R + r + 16) * Math.sin(p.a);
          const anchor = Math.abs(Math.cos(p.a)) < 0.3 ? "middle" : Math.cos(p.a) > 0 ? "start" : "end";
          const dim = hot !== null && hot !== m.id && !v.links.some((l) => on(l) && (l.a === m.id || l.b === m.id));
          return (
            <g key={m.id} className={`tm-node${hot === m.id ? " hot" : ""}${dim ? " dim" : ""}`} role="button" tabIndex={0}
               aria-label={`${m.name} · 12주 해결 ${solvedOf(m)}건`} style={{ ["--pc" as string]: colorOf(m.id), ["--d" as string]: `${0.1 + i * 0.06}s` }}
               onPointerEnter={() => setHot(m.id)} onFocus={() => setHot(m.id)} onClick={() => onPick(m.id)}
               onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(m.id); } }}>
              <g style={{ transformOrigin: `${p.x}px ${p.y}px` }} className="tm-dot">
                <circle cx={p.x} cy={p.y} r={r + 6} className="halo" />
                <circle cx={p.x} cy={p.y} r={r} className="body" />
                <text x={p.x} y={p.y + 5} textAnchor="middle" className="ini">{initial(m.name)}</text>
              </g>
              <text x={lx} y={ly + 4} textAnchor={anchor} className="nm">{m.name}</text>
              <title>{`${m.name} · 12주 해결 ${solvedOf(m)}건 · 푸는 중 ${m.open}건`}</title>
            </g>
          );
        })}
      </svg>
      <figcaption>{v.links.length ? "크기 = 12주 해결 · 선 = 함께 한 업무" : "함께 한 업무가 생기면 선으로 이어집니다"}</figcaption>
    </figure>
  );
}

/** 사진(없으면 사람 색 · 이니셜로 만든 그림) — 카드의 얼굴. 글은 그림 밖, 아래에 둔다 */
function Portrait({ m, me }: { m: Member; me?: boolean }) {
  const p = m.profile;
  return (
    <figure className={`tm-por${p.photo ? " ph" : ""}`} data-figure>
      {p.photo ? <img src={p.photo} alt={`${m.name} 사진`} /> : <span className="tm-gen" aria-hidden>{initial(m.name)}</span>}
      <figcaption>
        <b>{m.name}{me && <em>나</em>}</b>
        <span data-user-text>{[p.rank, p.title].filter(Boolean).join(" · ") || (m.role === "lead" ? "팀장" : "\u00a0")}</span>
      </figcaption>
    </figure>
  );
}

/** 사람 판 — 접히면 세로 이름, 펼치면 그 사람 소개 · 지금 맡은 일 · 12주. 판 자체가 그림(사진 또는 사람 색 + 큰 이니셜) */
function Panel({ m, i, on, me, color, canEdit, canOpen, onPick, onEdit }: {
  m: Member; i: number; on: boolean; me: boolean; color: string; canEdit: boolean; canOpen: boolean; onPick: () => void; onEdit: () => void;
}) {
  const p = m.profile;
  const empty = !p.rank && !p.title && !p.part && !p.scope.length && !p.photo;
  const max = Math.max(1, ...m.weeks);
  const total = sum(m.weeks);
  const sub = [p.rank, p.title].filter(Boolean).join(" · ") || (m.role === "lead" ? "팀장" : "");
  return (
    <li className={`tm-pan${on ? " on" : ""}${p.photo ? " ph" : ""}`} style={{ ["--pc" as string]: color, ["--i" as string]: i }}
        onPointerEnter={onPick} onFocus={onPick} onClick={onPick}
        tabIndex={on ? -1 : 0} aria-expanded={on} aria-label={on ? undefined : `${m.name} 펼치기`}
        onKeyDown={(e) => { if (!on && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(); } }}>
      {p.photo ? <img className="tm-img" src={p.photo} alt="" /> : <span className="tm-gen" aria-hidden>{initial(m.name)}</span>}
      <span className="tm-pv" aria-hidden>{m.name}</span>
      <div className="tm-pd" aria-hidden={!on}>
        {canEdit && <button type="button" className={`tm-cedit${empty ? " ask" : ""}`} tabIndex={on ? 0 : -1} onClick={(e) => { e.stopPropagation(); onEdit(); }}>{empty ? "소개 채우기" : "고치기"}</button>}
        <div className="tm-pb" data-user-text>
          {p.part && <span className="tm-pk">{p.part}</span>}
          <h3>{m.name}{me && <em>나</em>}</h3>
          {sub && <span className="tm-ps">{sub}</span>}
          {p.scope.length > 0 && <ul className="tm-sc">{p.scope.map((s, k) => <li key={k}>{s}</li>)}</ul>}
          {m.now.length > 0 && (
            <div className="tm-now">
              <span>지금</span>
              {m.now.map((t) => <Link key={t.id} href={`/v3/about?task=${t.id}`} scroll={false} tabIndex={on ? 0 : -1} title={t.title}>{t.title}</Link>)}
            </div>
          )}
          <div className="tm-pf">
            <span title="지금 맡고 있는 팀 업무"><b className="tn">{m.open}</b>푸는 중</span>
            <span title={`12주 해결 · 주마다 ${m.weeks.join(" · ")}`}>
              {total > 0 && <i className="bars" aria-hidden>{m.weeks.map((n, k) => <i key={k} style={{ height: `${n ? 20 + (n / max) * 80 : 8}%` }} />)}</i>}
              <b className="tn">{total}</b>12주 해결
            </span>
            {canOpen && <Link href={`/v3/people/${m.id}`} className="tm-go" tabIndex={on ? 0 : -1}>성과 카드 →</Link>}
          </div>
        </div>
      </div>
    </li>
  );
}

/**
 * 사람 정하기(팀장 · 관리자) — 보일 사람 · 순서. 아래 칸에 한 줄에 한 사람씩 붙여 넣으면
 * 그 순서대로 보이고(없는 사람은 숨김) 소개까지 채운다: `이름 | 직급 | 직책 | 파트 | 업무 범위(쉼표로)`
 */
function Setup({ v, initial: init, onClose, onSaved }: { v: View; initial?: string; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState(() => [...v.members.map((m) => ({ id: m.id, name: m.name, on: true })), ...v.hidden.map((h) => ({ ...h, on: false }))]);
  const [paste, setPaste] = useState(init ?? "");
  const [profiles, setProfiles] = useState<{ id: number; profile: Omit<Profile, "photo"> }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const move = (i: number, d: number) => setRows((xs) => { const j = i + d; if (j < 0 || j >= xs.length) return xs; const ys = [...xs]; [ys[i], ys[j]] = [ys[j], ys[i]]; return ys; });
  const apply = (text = paste) => {
    setErr("");
    const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
    const got: typeof profiles = [], miss: string[] = [];
    for (const l of lines) {
      const [name = "", rank = "", title = "", part = "", scope = ""] = l.split("|").map((x) => x.trim());
      const r = rows.find((x) => x.name === name) ?? rows.find((x) => name && x.name.startsWith(name));
      if (!r) { miss.push(name || l.slice(0, 10)); continue; }
      if (got.some((g) => g.id === r.id)) continue;
      got.push({ id: r.id, profile: { rank, title, part, scope: scope.split(/[,，]/).map((x) => x.trim()).filter(Boolean) } });
    }
    if (miss.length) { setErr(`이름을 못 찾았습니다: ${miss.join(", ")}`); return; }
    if (!got.length) { setErr("붙여 넣은 줄이 없습니다"); return; }
    const ids = got.map((g) => g.id);
    setRows((xs) => [...ids.map((id) => ({ ...xs.find((x) => x.id === id)!, on: true })), ...xs.filter((x) => !ids.includes(x.id)).map((x) => ({ ...x, on: false }))]);
    setProfiles(got);
  };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (init) { apply(init); box.current?.scrollIntoView({ behavior: "smooth", block: "start" }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await api("/api/ed/team", { method: "PUT", body: { setup: { order: rows.filter((r) => r.on).map((r) => r.id), hidden: rows.filter((r) => !r.on).map((r) => r.id), profiles } } });
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); setBusy(false); }
  };
  return (
    <div className="tm-setup" ref={box}>
      <ol className="tm-sl">
        {rows.map((r, i) => (
          <li key={r.id} className={r.on ? undefined : "off"}>
            <span className="n tn">{r.on ? rows.filter((x, k) => x.on && k <= i).length : "—"}</span>
            <b>{r.name}</b>
            {profiles.some((p) => p.id === r.id) && <em>소개 채움</em>}
            <span className="sp" />
            <button type="button" onClick={() => move(i, -1)} aria-label={`${r.name} 위로`} disabled={i === 0}>↑</button>
            <button type="button" onClick={() => move(i, 1)} aria-label={`${r.name} 아래로`} disabled={i === rows.length - 1}>↓</button>
            <button type="button" className="vis" aria-pressed={r.on} onClick={() => setRows((xs) => xs.map((x) => (x.id === r.id ? { ...x, on: !x.on } : x)))}>{r.on ? "보임" : "숨김"}</button>
          </li>
        ))}
      </ol>
      <div className="tm-paste">
        <textarea className="ed-input" rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="붙여 넣어 한 번에"
                  title="한 줄에 한 사람: 이름 | 직급 | 직책 | 파트 | 업무 범위(쉼표로). 적은 순서대로 보이고, 없는 사람은 숨김"
                  placeholder={"이름 | 직급 | 직책 | 파트 | 업무 범위(쉼표로)\n한 줄에 한 사람 · 적은 순서대로, 없는 사람은 숨김"} />
        <div className="tm-acts">
          <button type="button" className="ed-btn sm" onClick={() => apply()} disabled={!paste.trim()}>목록에 적용</button>
          <span style={{ flex: 1 }} />
          <button type="button" className="ed-btn sm" onClick={onClose}>취소</button>
          <button type="button" className="ed-btn sm pri" disabled={busy} onClick={() => void save()}>{busy ? "저장 중…" : "저장"}</button>
        </div>
        {err && <div className="ed-err">{err}</div>}
      </div>
    </div>
  );
}

/** 사진을 480×600(4:5)으로 잘라 줄인다 — WebP(안 되면 JPEG) data URL */
async function shrink(f: File): Promise<string> {
  if (!/^image\//.test(f.type)) throw new Error("그림 파일만 됩니다");
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("사진을 읽지 못했습니다")); i.src = url; });
    const W = 480, H = 600;
    const sc = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const sw = W / sc, sh = H / sc;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    c.getContext("2d")!.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 3, sw, sh, 0, 0, W, H);
    for (const q of [0.82, 0.7, 0.55, 0.4]) {
      let d = c.toDataURL("image/webp", q);
      if (!d.startsWith("data:image/webp")) d = c.toDataURL("image/jpeg", q);
      if (d.length <= 145_000) return d;
    }
    throw new Error("사진이 너무 큽니다");
  } finally { URL.revokeObjectURL(url); }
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
      <input className="ed-input tm-in-slogan" autoFocus value={slogan} maxLength={60} onChange={(e) => setSlogan(e.target.value)} placeholder="슬로건 · *낱말* 은 강조" aria-label="슬로건" />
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
  const [photo, setPhoto] = useState(m.profile.photo);
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    const profile = { rank, title, part, photo, scope: scope.split(/[,\n]/).map((s) => s.trim()).filter(Boolean) };
    try { const r = await api<{ profile: Profile }>("/api/ed/team", { method: "PUT", body: { id: m.id, profile } }); onSaved(r.profile); }
    catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); setBusy(false); }
  };
  const onKey = (e: React.KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
  return (
    <div className="tm-form tm-pform" onKeyDown={onKey}>
      <div className="tm-pedit">
      <div className="tm-pside">
        <Portrait m={{ ...m, profile: { ...m.profile, rank, title, photo } }} />
        <div className="tm-pbtn">
          <button type="button" className="ed-btn sm" onClick={() => pick.current?.click()}>{photo ? "사진 바꾸기" : "사진 올리기"}</button>
          {photo && <button type="button" className="ed-btn sm" onClick={() => setPhoto("")}>빼기</button>}
        </div>
        <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void shrink(f).then(setPhoto).catch((x) => setErr(x instanceof Error ? x.message : "사진을 넣지 못했습니다")); }} />
      </div>
      <div className="tm-pfields">
      <div className="tm-fh"><b>{m.name}</b></div>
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
      </div>
    </div>
  );
}
