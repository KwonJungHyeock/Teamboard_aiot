"use client";

// 팀 소개 (홈 › 팀 소개) v3 — 2026-12-17 대표: 틀에 갇히지 말고 리드해라.
//   ① 표지 — 슬로건(`*낱말*` 강조) · 보조 한 줄, 오른쪽에 팀 구성(파트 → 사람).
//   ② 사람 판 — 사람마다 세로 판 하나(색 = 그 사람 색, 큰 성 글자가 배경). 올리거나 누르면 그 판이 넓게 펼쳐지고
//      파트 · 이름 · 직급·직책 · 업무 범위 · 지금 맡은 업무가 순서대로 올라온다. 접힌 판은 세로 이름만.
//   ③ 업무 현황 — 진행 · 검토 · 시작 전 · 이번 주 마감 · 늦음 · 이번 달 끝냄(숫자 한 줄, 누르면 그 조건의 업무) / 카테고리별 막대 / 이번 주 마감 / 최근 끝낸 일.
//      늦은 일이 있으면 「늦은 일 정리 →」(지남 칸 — 기한을 다시 잡거나 보류). 1440×900 첫 화면에 업무 현황 숫자까지 보이게 표지 · 판을 줄였다.
//   ④ 팀 한눈에 — 우리가 맡은 일 · 일하는 방식(팀장이 「슬로건 고치기」에서) · 이번 팀 목표 · 다가오는 팀 일정.
//   2026-12-17 대표: 함께 일한 그래프 · 업무 숫자는 뺐다 / 사람 판은 작게, 팀 전반 정보를 한 화면에.
//   색 띠 · 카드 줄 · 상자 안 상자 없음. 무한 반복 움직임 없음.
//   2026-12-21 포스터 순간 — 하루 처음 열 때 한 번: 비행기가 왼쪽에서 날아와 띠 그림 자리에 내려앉고(TeamFly),
//      슬로건 낱말이 차례로 올라오고 강조 낱말은 아래부터 노랗게 차오른 뒤 사람 판이 올라온다(.tm-page.fly).
import Link from "next/link";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addDays, initial, personColors, todayKst, wd } from "@/lib/core/rules";
import { useMeta } from "@/components/common/data";
import { api, useToast } from "@/components/common/ui";

interface Profile { rank: string; title: string; part: string; scope: string[]; photo: string }
interface Member { id: number; name: string; role: string | null; profile: Profile; now: { id: number; title: string; status: string }[] }
interface View {
  intro: { slogan: string; line: string; does: string[]; ways: string[] }; members: Member[]; canLead: boolean; meId: number; readOnly: boolean;
  goals: { id: number; title: string; period: string; progress: number | null }[];
  events: { id: number; title: string; date: string; time: string }[];
  work: Work;
  hidden: { id: number; name: string }[];
}

interface Work {
  doing: number; review: number; todo: number; late: number; dueWeek: number; doneMonth: number;
  areas: { id: number; name: string; todo: number; doing: number; review: number; doneMonth: number }[];
  due: { id: number; title: string; due: string; start: string; who: number | null; whoName: string | null; status: string }[];
  done: { id: number; title: string; at: string; who: number | null; whoName: string | null }[];
}

/** `*낱말*` → 강조. fly 면 낱말마다 쪼개 차례(--i)를 단다 — 띄어쓰기는 그대로 */
function Slogan({ text, fly }: { text: string; fly?: boolean }) {
  const parts = text.split(/(\*[^*]+\*)/g).filter(Boolean);
  const isEm = (p: string) => p.startsWith("*") && p.endsWith("*") && p.length > 2;
  if (!fly) return <>{parts.map((p, i) => (isEm(p) ? <em key={i}>{p.slice(1, -1)}</em> : <span key={i}>{p}</span>))}</>;
  let n = 0;
  return <>{parts.map((p, i) => {
    const em = isEm(p);
    return <Fragment key={i}>{(em ? p.slice(1, -1) : p).split(/(\s+)/).map((w, j) => {
      if (!w) return null;
      if (/^\s+$/.test(w)) return " ";
      const st = { ["--i" as string]: n++ };
      return em ? <em key={j} className="w" style={st}>{w}</em> : <span key={j} className="w" style={st}>{w}</span>;
    })}</Fragment>;
  })}</>;
}

/** 오늘 처음 여는가 — 움직임 줄이기 · 좁은 화면(띠 그림이 없음) · 시작 인트로가 도는 중 · 자동 점검 브라우저면 아니다 */
const FLY_KEY = "tm-fly-day";
function flyToday() {
  try {
    if (navigator.webdriver || matchMedia("(prefers-reduced-motion: reduce), (max-width: 1180px)").matches) return false;
    if (document.documentElement.classList.contains("ed-intro-on")) return false; // 인트로가 같은 비행을 이미 보여 준다
    const d = todayKst();
    if (localStorage.getItem(FLY_KEY) === d) return false;
    localStorage.setItem(FLY_KEY, d);
    return true;
  } catch { return false; }
}

/**
 * 비행 — 띠 배경의 비행기 · 로켓 그림자(styles/skin.css, 63% 60px / 190px)를 숨기고 같은 자리에 다시 그려,
 * 왼쪽 밖에서 날아와 그 자리에 내려앉게 한다. 지나온 길은 노란 선으로 남았다가 옅어진다. 창 너비가 바뀌면 거둔다(띠 그림이 돌아온다).
 */
function TeamFly() {
  const ref = useRef<HTMLSpanElement>(null);
  const [app, setApp] = useState<{ el: HTMLElement; W: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.closest<HTMLElement>(".ed-app.sk:not(.slim)");
    if (!el) return;
    setApp({ el, W: el.clientWidth });
    const w0 = window.innerWidth;
    const off = () => { if (window.innerWidth !== w0) setApp(null); };
    window.addEventListener("resize", off);
    return () => window.removeEventListener("resize", off);
  }, []);
  return <><span ref={ref} hidden />{app && createPortal(<FlySvg W={app.W} />, app.el)}</>;
}

const ROCKET = "M50 0C71 26 79 62 79 110V160H21V110C21 62 29 26 50 0Z M21 118L0 178L21 166Z M79 118L100 178L79 166Z M35 160H65L59 182H41Z";
function FlySvg({ W }: { W: number }) {
  const s = 190 / 420, ox = 0.63 * (W - 190), oy = 60;                       // 띠 그림 자리(420 칸 → 190px)
  const N = { x: ox + (126 + 232 * 0.7) * s, y: oy + (109 + 8 * 0.7) * s };  // 비행기 코
  const a = (-25.5 * Math.PI) / 180, k = 230;                                 // 내려앉을 때 기울기 = 그림 속 기울기
  const c2 = { x: N.x - Math.cos(a) * k, y: N.y - Math.sin(a) * k };
  const f = (v: number) => v.toFixed(1);
  const head = `M -60 338 C 260 334 ${f(N.x - 420)} 330 ${f(c2.x)} ${f(c2.y)}`;
  const ease = { calcMode: "spline", keyTimes: "0;1", keySplines: ".3 .1 .2 1" } as const;
  return (
    <svg className="tm-fly" viewBox={`0 0 ${W} 500`} aria-hidden>
      <defs>
        <linearGradient id="tmf-y" gradientUnits="userSpaceOnUse" x1="0" x2={f(N.x)} y1="0" y2="0">
          <stop offset="0" stopColor="#ffc72c" stopOpacity="0" /><stop offset=".45" stopColor="#ffc72c" stopOpacity=".55" /><stop offset="1" stopColor="#ffd451" />
        </linearGradient>
        <filter id="tmf-b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
      </defs>
      <g filter="url(#tmf-b)" opacity="0">
        <animate attributeName="opacity" to=".62" begin="1.2s" dur="1.2s" fill="freeze" />
        <g transform={`translate(${f(ox)} ${oy}) scale(${s.toFixed(4)})`}><g transform="translate(139 150) rotate(58 72 130) scale(1.43)"><path fill="#020c15" d={ROCKET} /></g></g>
      </g>
      <path className="tr" d={`${head} S ${f(N.x)} ${f(N.y)} ${f(N.x)} ${f(N.y)}`} pathLength={1} strokeDasharray="1 1" strokeDashoffset="1">
        <animate attributeName="stroke-dashoffset" values="1;0" begin=".15s" dur="1.25s" fill="freeze" {...ease} />
        <animate attributeName="stroke-opacity" values="1;.32" begin="1.9s" dur=".8s" fill="freeze" />
      </path>
      <g className="pl" opacity="0">
        <set attributeName="opacity" to="1" begin=".15s" fill="freeze" />
        <animateMotion path={`${head} L ${f(N.x)} ${f(N.y)}`} begin=".15s" dur="1.25s" fill="freeze" rotate="auto" keyPoints="0;1" {...ease} />
        <g transform={`rotate(25.5) scale(${(0.7 * s).toFixed(4)}) translate(-232 -8)`}>
          <path d="M232 8L8 74L98 88Z" fill="#ffc72c" /><path d="M98 88L86 146L124 96Z" fill="#c98a05" />
          <path d="M232 8L86 146L124 96Z" fill="#f0ac10" /><path d="M232 8L124 96L196 104Q204 104 206 96Z" fill="#ffd451" />
        </g>
      </g>
    </svg>
  );
}

export default function TeamScreen() {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [editIntro, setEditIntro] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [setup, setSetup] = useState(false);
  const [toast, showToast] = useToast();
  // 포스터 순간 — 처음 읽어 올 때 한 번만 정한다(다시 읽어도 또 돌지 않게)
  const [fly, setFly] = useState(false);
  const decided = useRef(false);
  const load = useCallback(() => api<View>("/api/ed/team").then((d) => { if (!decided.current) { decided.current = true; setFly(flyToday()); } setV(d); }).catch((e) => setErr(e instanceof Error ? e.message : "읽지 못했습니다")), []);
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

  const canEdit = (id: number) => !v.readOnly && (v.canLead || id === v.meId);
  const on = sel !== null && v.members.some((m) => m.id === sel) ? sel : v.members[0]?.id ?? null;
  const editing = v.members.find((m) => m.id === editId) ?? null;

  return (
    <div className={`ed-page tm-page${fly ? " fly" : ""}`}>
      {fly && <TeamFly />}
      {/* 제목은 하위 탭(팀 소개)과 슬로건이 대신한다 — 읽는 기계에만 */}
      <h1 className="tm-vh">팀 소개</h1>

      {/* ① 표지 — 슬로건이 주인공, 오른쪽에 팀 구성(파트 → 사람) */}
      <section className="tm-cover" aria-label="팀 슬로건">
        <div className="tm-lead">
          {editIntro ? (
            <IntroForm intro={v.intro} onCancel={() => setEditIntro(false)}
                       onSaved={(intro) => { setV({ ...v, intro }); setEditIntro(false); showToast("슬로건을 바꿨습니다"); }} />
          ) : (
            <>
              <p className="tm-slogan" data-user-text><Slogan text={v.intro.slogan} fly={fly} /></p>
              {v.intro.line && <p className="tm-line" data-user-text>{v.intro.line}</p>}
              {v.canLead && <button type="button" className="tm-edit" onClick={() => { setFly(false); setEditIntro(true); }}>슬로건 고치기</button>}
            </>
          )}
        </div>
        <Org members={v.members} colorOf={colorOf} />
      </section>

      {/* ② 사람 — 세로로 긴 판이 나란히. 올리거나 누르면 그 사람 판이 펼쳐진다 */}
      <section className="tm-people" aria-label="팀원">
        {v.canLead && !setup && (
          <div className="tm-ph"><button type="button" className="tm-edit" onClick={() => setSetup(true)} title="보일 사람 · 순서 · 소개를 한 번에">사람 정하기</button></div>
        )}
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

      {/* ③ 업무 현황 — 팀 업무가 지금 어디에 몰려 있고, 이번 주 무엇이 끝나야 하는지 */}
      <WorkNow w={v.work} colorOf={colorOf} />

      {/* ④ 팀 한눈에 — 맡은 일 · 일하는 방식 · 이번 목표 · 다가오는 일정. 칸은 여백과 위 선으로만 */}
      <section className="tm-info" aria-label="팀 한눈에">
        {v.intro.does.length > 0 && (
          <div className="tm-col">
            <h2 className="tm-h2">우리가 맡은 일</h2>
            <ol className="tm-does" data-user-text>{v.intro.does.map((x, i) => <li key={i}>{x}</li>)}</ol>
          </div>
        )}
        {v.intro.ways.length > 0 && (
          <div className="tm-col">
            <h2 className="tm-h2">일하는 방식</h2>
            <ul className="tm-ways" data-user-text>{v.intro.ways.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}
        <div className="tm-col">
          <h2 className="tm-h2">이번 팀 목표<Link href="/v3/goals" className="tm-more">목표 →</Link></h2>
          {v.goals.length ? (
            <ul className="tm-goals">
              {v.goals.map((g) => (
                <li key={g.id} title={`${PERIOD[g.period] ?? ""} 목표${g.progress === null ? "" : ` · 진척 ${g.progress}%`}`}>
                  <span className="t">{g.title}</span>
                  <b className="tn">{g.progress === null ? "–" : `${g.progress}%`}</b>
                  <i aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, g.progress ?? 0))}%` }} /></i>
                </li>
              ))}
            </ul>
          ) : <p className="tm-none">진행 중인 팀 목표 없음</p>}
        </div>
        <div className="tm-col">
          <h2 className="tm-h2">다가오는 팀 일정<Link href="/v3/calendar" className="tm-more">달력 →</Link></h2>
          {v.events.length ? (
            <ul className="tm-evs">
              {v.events.map((e) => (
                <li key={e.id}>
                  <span className="d tn">{dayLabel(e.date)}</span>
                  <span className="t" title={e.title}>{e.title}</span>
                  {e.time && <span className="h tn">{e.time}</span>}
                </li>
              ))}
            </ul>
          ) : <p className="tm-none">2주 안 팀 일정 없음</p>}
        </div>
      </section>
      {toast}
    </div>
  );
}

/** 업무 현황 — 숫자 한 줄(상자 없이) · 카테고리별 막대 · 이번 주 마감 · 최근 끝낸 일 */
function WorkNow({ w, colorOf }: { w: Work; colorOf: (id: number) => string }) {
  const today = todayKst();
  const max = Math.max(1, ...w.areas.map((a) => a.todo + a.doing + a.review));
  const open = w.doing + w.review + w.todo;
  const dueLabel = (d: string) => {
    if (d < today) { const n = Math.round((Date.parse(today) - Date.parse(d)) / 864e5); return { t: `${n}일 지남`, late: true }; }
    if (d === today) return { t: "오늘", late: false };
    if (d === addDays(today, 1)) return { t: "내일", late: false };
    return { t: `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))} ${wd(d)}`, late: false };
  };
  // 기한 막대 — 눈금(80%) = 마감. 시작~마감 중 지난 날 몫만큼 채우고, 늦으면 눈금 너머로(늦은 날 / 기간)
  const DAY = 864e5, md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
  const clocks = w.due.map((t) => {
    const span = Math.max(1, Math.round((Date.parse(t.due) - Date.parse(t.start)) / DAY) + 1);
    const used = Math.round((Date.parse(today) - Date.parse(t.start)) / DAY) + 1;
    const f = used / span, late = today > t.due;
    const st = late ? "late" : f >= 0.7 || t.due <= addDays(today, 1) ? "near" : "ok";
    const lateDays = late ? Math.round((Date.parse(today) - Date.parse(t.due)) / DAY) : 0;
    const w8 = late ? 80 + Math.min(20, (lateDays / span) * 80) : Math.max(4, Math.min(80, f * 80));
    const say = `${md(t.start)} 시작 · ${md(t.due)} 마감 · ${late ? `${lateDays}일 늦음` : `${span}일 중 ${Math.max(0, used)}일째`}`;
    return { t, l: dueLabel(t.due), c: { st, w: Math.round(w8), say } };
  });
  const lateN = clocks.filter((x) => x.c.st === "late").length, nearN = clocks.filter((x) => x.c.st === "near").length;
  const ago = (d: string) => {
    const n = Math.round((Date.parse(today) - Date.parse(d)) / 864e5);
    return n <= 0 ? "오늘" : n === 1 ? "어제" : `${n}일 전`;
  };
  const Who = ({ id, name }: { id: number | null; name: string | null }) =>
    name ? <span className="w" style={{ ["--pc" as string]: id ? colorOf(id) : "var(--faint)" }}>{name}</span> : <span className="w none">담당 없음</span>;
  return (
    <section className="tm-work" aria-label="업무 현황">
      <div className="tm-wh">
        <h2 className="tm-h2">업무 현황</h2>
        {/* 숫자를 누르면 그 조건으로 거른 전체 업무(팀 공개만) — 「이번 주 마감」은 거르기가 없어 달력으로 */}
        <div className="tm-wnums">
          <Link href="/v3/tasks?f=doing&vis=team" title="진행 · 검토 업무 보기"><b className="tn">{w.doing}</b>진행</Link>
          <Link href="/v3/tasks?f=doing&vis=team" title="진행 · 검토 업무 보기"><b className="tn">{w.review}</b>검토</Link>
          <Link href="/v3/tasks?f=todo&vis=team" title="시작 전 업무 보기"><b className="tn">{w.todo}</b>시작 전</Link>
          <Link href="/v3/calendar" title="이번 주 달력 보기"><b className="tn">{w.dueWeek}</b>이번 주 마감</Link>
          <Link href="/v3/tasks?f=over&vis=team" className={w.late ? "late" : ""} title="기한이 지난 남은 업무(보류 빼고) 보기"><b className="tn">{w.late}</b>늦음</Link>
          <Link href="/v3/tasks?f=done&vis=team" title="끝낸 업무 보기"><b className="tn">{w.doneMonth}</b>이번 달 끝냄</Link>
        </div>
        <span className="tm-wgo">
          {w.late > 0 && <Link href="/v3/tasks?f=over&vis=team" className="tm-fix" title="기한을 다시 잡거나 보류로 돌린다">늦은 일 정리 →</Link>}
          <Link href="/v3/tasks" className="tm-more">전체 업무 →</Link>
        </span>
      </div>
      <div className="tm-wgrid">
        <div className="tm-col">
          <h3 className="tm-h2">카테고리별
            <span className="tm-key" aria-hidden><i className="k-doing" />진행<i className="k-review" />검토<i className="k-todo" />시작 전</span>
          </h3>
          {w.areas.length ? (
            <ul className="tm-areas">
              {w.areas.map((a) => {
                const n = a.todo + a.doing + a.review;
                return (
                  <li key={a.id}>
                    <Link href={`/v3/tasks?area=${a.id}`} title={`${a.name} · 진행 ${a.doing} · 검토 ${a.review} · 시작 전 ${a.todo} · 이번 달 끝냄 ${a.doneMonth}`}>
                      <span className="n">{a.name}</span>
                      <span className="bar" aria-hidden>
                        <span style={{ width: `${(n / max) * 100}%` }}>
                          {a.doing > 0 && <i className="k-doing" style={{ flexGrow: a.doing }} />}
                          {a.review > 0 && <i className="k-review" style={{ flexGrow: a.review }} />}
                          {a.todo > 0 && <i className="k-todo" style={{ flexGrow: a.todo }} />}
                        </span>
                      </span>
                      <span className="c tn">{n}{a.doneMonth > 0 && <em> · 끝냄 {a.doneMonth}</em>}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <p className="tm-none">{open ? "카테고리 없음" : "남은 팀 업무 없음"}</p>}
        </div>
        <div className="tm-col">
          <h3 className="tm-h2">이번 주 마감 <b className="tn">{w.dueWeek}</b>
            {(lateN > 0 || nearN > 0) && <span className="tm-clk-sum">{lateN > 0 && <em className="late"><i />늦음 {lateN}</em>}{nearN > 0 && <em className="near"><i />임박 {nearN}</em>}</span>}</h3>
          {w.due.length ? (
            <ul className="tm-tl clk" data-user-text>
              {clocks.map(({ t, l, c }, i) => (
                <li key={t.id} className={c.st} style={{ ["--i" as string]: i }}>
                  <span className={`d tn${l.late ? " late" : ""}`}>{l.t}</span>
                  <Link href={`/v3/about?task=${t.id}`} scroll={false} className="t" title={t.title}>{t.title}</Link>
                  <Who id={t.who} name={t.whoName} />
                  {/* 기한 막대 — 시작부터 마감(눈금)까지 지난 몫. 눈금을 넘으면 늦음 */}
                  <span className="tm-clk" role="img" aria-label={c.say} data-tip={c.say}><i style={{ width: `${c.w}%` }} /><s /></span>
                </li>
              ))}
            </ul>
          ) : <p className="tm-none">이번 주 마감 없음</p>}
        </div>
        <div className="tm-col">
          <h3 className="tm-h2">최근 끝낸 일</h3>
          {w.done.length ? (
            <ul className="tm-tl" data-user-text>
              {w.done.map((t) => (
                <li key={t.id}>
                  <span className="d tn">{ago(t.at)}</span>
                  <Link href={`/v3/about?task=${t.id}`} scroll={false} className="t" title={t.title}>{t.title}</Link>
                  <Who id={t.who} name={t.whoName} />
                </li>
              ))}
            </ul>
          ) : <p className="tm-none">끝낸 팀 업무 없음</p>}
        </div>
      </div>
    </section>
  );
}

const PERIOD: Record<string, string> = { year: "올해", quarter: "이번 분기", month: "이번 달" };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
/** 2026-12-18 → 12.18 금 */
function dayLabel(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return `${m}.${dd} ${WD[new Date(y, m - 1, dd).getDay()]}`;
}

/** 팀 구성 — 파트마다 사람(색 점 + 이름). 파트를 안 적은 사람은 「그 밖」 */
function Org({ members, colorOf }: { members: Member[]; colorOf: (id: number) => string }) {
  const parts = new Map<string, Member[]>();
  for (const m of members) { const k = m.profile.part || "그 밖"; parts.set(k, [...(parts.get(k) ?? []), m]); }
  return (
    <div className="tm-org">
      <span className="tm-h2">팀 구성 <b className="tn">{members.length}명</b></span>
      <dl>
        {Array.from(parts, ([k, ms]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{ms.map((m) => <span key={m.id} style={{ ["--pc" as string]: colorOf(m.id) }}>{m.name}</span>)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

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
          {canOpen && <Link href={`/v3/people/${m.id}`} className="tm-go" tabIndex={on ? 0 : -1}>성과 카드 →</Link>}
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
  const [does, setDoes] = useState(intro.does.join("\n"));
  const [ways, setWays] = useState(intro.ways.join("\n"));
  const split = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try { const r = await api<{ intro: View["intro"] }>("/api/ed/team", { method: "PUT", body: { intro: { slogan, line, does: split(does), ways: split(ways) } } }); onSaved(r.intro); }
    catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); setBusy(false); }
  };
  return (
    <div className="tm-form">
      <input className="ed-input tm-in-slogan" autoFocus value={slogan} maxLength={60} onChange={(e) => setSlogan(e.target.value)} placeholder="슬로건 · *낱말* 은 강조" aria-label="슬로건" />
      <input className="ed-input" value={line} maxLength={80} onChange={(e) => setLine(e.target.value)} placeholder="보조 한 줄 (선택)" aria-label="보조 한 줄" />
      <div className="tm-grid2">
        <label>우리가 맡은 일<textarea className="ed-input" rows={4} value={does} onChange={(e) => setDoes(e.target.value)} placeholder="한 줄에 하나" /></label>
        <label>일하는 방식<textarea className="ed-input" rows={4} value={ways} onChange={(e) => setWays(e.target.value)} placeholder="한 줄에 하나" /></label>
      </div>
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
