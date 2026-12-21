"use client";

// 업무 상세 드로어(460px) — 어느 화면이든 `?task=ID` 로 연다 (DESIGN.md 5.3).
//   수정 요청 박스 · 맡긴 일(담당 + 확인 요청 · 수정 요청) · 상태 · 담당/공개 · 함께하는 사람 · 기간(달력) · 카테고리/목표(고르거나 적기) ·
//   반복(없음 · 매주 · 매월) · 체크리스트(하위 업무 = 항목) · 설명 · 파일 · 댓글 · 하단 삭제 / 닫기
// 저장은 기존 `/api/tasks/:id` PATCH(고치는 대로 저장된다 — 아래 큰 버튼은 「닫기」). 체크리스트 항목은 하위 업무로 만든다(진척에 그대로 잡힌다).
// 2026-12 점검: 삭제는 한 번 묻고 5초 「되돌리기」 · 댓글(누가 · 언제) · 파일 붙이기 · 반복 · 담당을 남으로 바꾸면 한 번 묻는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { ago, dueBadge, initial, isEnter, md, RECUR_OPTS, STATUS_LABEL, todayKst, type EdTask, type RecurV, type Status } from "@/lib/core/rules";
import { areaOpts, canMakeGoal, createTask, deleteTask, dropArea, dropGoal, goalOpts, makeArea, makeGoal, loadRevisions, patchTask, pickPeople, restoreTask, useMeta, type Revision } from "@/components/common/data";
import Combo from "@/components/common/Combo";
import { DateIn } from "./AddModal";
import { PriPick } from "@/components/common/Pri";
import { api, Drawer, emitChanged, flashToast, Seg, useToast } from "@/components/common/ui";
import { sizeText, uploadTaskFile } from "./task-upload";
import "@/styles/taskkit.css";

interface Act { id: number; message: string; created_at?: string; createdAt?: string }
interface Comment { id: number; body: string; created_at: string; author_name: string; author_id?: number }
interface TFile { id: number; name: string; size: number; mime: string; url: string; byName: string | null; createdAt: string; canRemove: boolean }
const pgIso = (v: string) => v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00");

// 기록 안의 주소 — 옛 상세의 「첨부」처럼 아래에 다시 보인다(저장하는 것은 없다)
const linksIn = (text: string) => Array.from(new Set(text.match(/https?:\/\/[^\s)>\]]+/g) ?? [])).slice(0, 12);
const host = (u: string) => { try { const h = new URL(u).hostname.replace(/^www\./, ""); return h; } catch { return u; } };

interface Detail {
  id: number; title: string; description: string; status: string; assigneeId: number | null; assigneeName: string | null;
  createdByName: string | null; createdById: number | null; visibility: string; priority?: string; areaId: number; areaName: string; dueDate: string | null; startDate?: string | null; goalIds: number[]; parentTaskId: number | null;
  /** 담당 · 만든 사람 · 팀장만 고친다(QA 1) — 나머지는 보기 전용 + 「수정 요청」 */
  canEdit?: boolean; dropReason?: string | null;
  /** 함께하는 사람(0048) */
  members?: { id: number; name: string }[];
  /** 이 업무에 걸린 업무일지(팀장은 모두, 그 밖에는 내 것만) */
  logs?: { id: number; loggedOn: string; body: string; who: string; mine: boolean }[];
  /** 반복(0057) — weekly · monthly */
  recur?: string | null;
}

export default function TaskDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const meta = useMeta();
  const today = todayKst();
  const [t, setT] = useState<Detail | null>(null);
  const [createdById, setCreatedById] = useState<number | null>(null);
  const [checks, setChecks] = useState<EdTask[]>([]);
  const [rev, setRev] = useState<Revision | null>(null);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [memo, setMemo] = useState("");
  const [checkText, setCheckText] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const [pinged, setPinged] = useState(false);
  const [acts, setActs] = useState<Act[]>([]);
  // 상태를 바꾼 뒤 「무엇을 했나요」 한 줄 — 업무일지에 이 업무로 걸어 남긴다(선택, 2026-11)
  const [note, setNote] = useState<{ status: string; text: string } | null>(null);
  const [toast, showToast] = useToast();
  const [comments, setComments] = useState<Comment[]>([]);
  const [said, setSaid] = useState("");
  const [files, setFiles] = useState<TFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const filePick = useRef<HTMLInputElement>(null);

  const loadFiles = useCallback(async () => {
    const f = await api<{ files: TFile[] }>(`/api/tasks/${id}/files`).catch(() => ({ files: [] as TFile[] }));
    setFiles(f.files);
  }, [id]);
  const loadComments = useCallback(async () => {
    const c = await api<{ comments: Comment[] }>(`/api/tasks/${id}/comments`).catch(() => ({ comments: [] as Comment[] }));
    setComments(c.comments);
  }, [id]);
  const load = useCallback(async () => {
    // 파일 · 댓글은 따로 — 서랍은 업무 본문이 오면 바로 연다
    void loadFiles(); void loadComments();
    try {
      const [d, kids, r] = await Promise.all([
        api<{ task: Detail; activity?: Act[] }>(`/api/tasks/${id}`),
        api<{ tasks: EdTask[] }>(`/api/tasks?parent=${id}`),
        loadRevisions(),
      ]);
      setActs(d.activity ?? []);
      setT(d.task); setTitle(d.task.title); setMemo(d.task.description ?? ""); setCreatedById(d.task.createdById);
      setChecks(kids.tasks.filter((k) => k.parentTaskId === id).sort((a, b) => a.id - b.id));
      setRev(r.find((x) => x.taskId === id) ?? null);
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, [id, loadFiles, loadComments]);
  useEffect(() => { void load(); }, [load]);

  const save = async (body: Record<string, unknown>) => {
    if (!t) return;
    const prev = t;
    setT({ ...t, ...body } as Detail);
    try {
      const r = await patchTask(id, body);
      // 반복 업무를 끝냈으면 서버가 다음 회차를 만들었다
      if (r.next) showToast(`반복 업무 · 다음 회차를 만들었습니다${r.next.dueDate ? ` (기한 ${md(r.next.dueDate)})` : ""}`);
    } catch (e) { setT(prev); showToast(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };

  if (err) return <Drawer onClose={onClose} label="업무"><div className="dh"><div style={{ flex: 1 }} className="ed-err">{err}</div><button type="button" className="ed-x" onClick={onClose}>✕</button></div></Drawer>;
  if (!t || !meta) return <Drawer onClose={onClose} label="업무"><div className="dh"><div style={{ flex: 1 }} className="ed-empty">불러오는 중</div><button type="button" className="ed-x" onClick={onClose}>✕</button></div></Drawer>;

  const me = meta.me.id;
  const delegated = t.assigneeId !== me && createdById === me;
  const canAskFix = t.assigneeId !== me && !(t.members ?? []).some((m) => m.id === me);
  const done = checks.filter((c) => c.status === "done").length;
  const pct = checks.length ? Math.round((done / checks.length) * 100) : 0;
  const db = dueBadge(t.dueDate, t.status, today);

  const addCheck = async () => {
    const txt = checkText.trim();
    if (!txt) return;
    setCheckText("");
    try { await createTask({ title: txt, parentTaskId: id, assigneeId: t.assigneeId ?? me, status: "todo" }); await load(); }
    catch (e) { showToast(e instanceof Error ? e.message : "항목을 더하지 못했습니다"); }
  };
  const toggleCheck = async (c: EdTask) => {
    const next = c.status === "done" ? "todo" : "done";
    setChecks((xs) => xs.map((x) => (x.id === c.id ? { ...x, status: next } : x)));
    try { await patchTask(c.id, { status: next }); } catch { void load(); }
  };
  const removeCheck = async (c: EdTask) => {
    setChecks((xs) => xs.filter((x) => x.id !== c.id));
    try {
      await deleteTask(c.id);
      showToast(`「${c.title}」 항목을 지웠습니다`, { label: "되돌리기", run: () => void restoreTask(c.id).then(load).catch(() => showToast("되살리지 못했습니다")) });
    } catch { void load(); }
  };
  const fixDone = async () => {
    try { await api("/api/revisions", { method: "PATCH", body: { taskId: id } }); setRev(null); emitChanged(); }
    catch (e) { showToast(e instanceof Error ? e.message : "처리하지 못했습니다"); }
  };
  const sendFix = async () => {
    try { await api("/api/revisions", { method: "POST", body: { taskId: id, memo: ask ?? "" } }); setAsk(null); await load(); emitChanged(); showToast("수정 요청을 보냈습니다"); }
    catch (e) { showToast(e instanceof Error ? e.message : "보내지 못했습니다"); }
  };
  const ping = async () => {
    try { await api(`/api/tasks/${id}/nudge`, { method: "POST" }); setPinged(true); }
    catch (e) { showToast(e instanceof Error ? e.message : "보내지 못했습니다"); }
  };
  // ── 카테고리 · 목표 — 고르거나 적기(Combo). 만들기 · 지우기 규칙은 data.ts 하나 ──
  const personal = t.visibility === "private";
  const fail = (e: unknown) => showToast(e instanceof Error ? e.message : "처리하지 못했습니다");

  const addNote = async () => {
    const body = note?.text.trim();
    if (!body) return;
    try {
      await api("/api/worklog", { method: "POST", body: { body, taskId: id } });
      setNote(null); showToast("업무일지에 남겼습니다"); await load(); emitChanged({ kind: "log" });
    } catch (e) { showToast(e instanceof Error ? e.message : "남기지 못했습니다"); }
  };
  // 삭제 — 한 번 묻고, 지운 뒤 5초 동안 「되돌리기」(드로어가 닫혀도 남는 알림 줄)
  const remove = async () => {
    if (!window.confirm(`「${t.title}」 업무를 지울까요?\n지운 뒤 5초 안에 「되돌리기」로 되살릴 수 있습니다.`)) return;
    try {
      await deleteTask(id);
      onClose();
      flashToast("업무를 지웠습니다", { label: "되돌리기", run: () => {
        void restoreTask(id).then(() => flashToast("되살렸습니다", undefined, 2500)).catch((e) => flashToast(e instanceof Error ? e.message : "되살리지 못했습니다"));
      } });
    } catch (e) { showToast(e instanceof Error ? e.message : "삭제하지 못했습니다"); }
  };
  // 댓글 — 두 사람이 같이 써도 덮이지 않는다. 담당 · 함께하는 사람 · 만든 사람에게 알림
  const sendComment = async () => {
    const body = said.trim();
    if (!body) return;
    try { await api(`/api/tasks/${id}/comments`, { method: "POST", body: { body } }); setSaid(""); await loadComments(); }
    catch (e) { showToast(e instanceof Error ? e.message : "남기지 못했습니다"); }
  };
  // 파일 — 문서 화면과 같은 올리기. 빼면 「되돌리기」
  const addFiles = async (list: FileList | null) => {
    const fs = Array.from(list ?? []);
    if (!fs.length) return;
    setUploading((n) => n + fs.length);
    for (const f of fs) {
      try { await uploadTaskFile(id, f); } catch (e) { showToast(e instanceof Error ? e.message : "올리지 못했습니다"); }
      setUploading((n) => n - 1);
    }
    await loadFiles();
    if (filePick.current) filePick.current.value = "";
  };
  const removeFile = async (f: TFile) => {
    setFiles((xs) => xs.filter((x) => x.id !== f.id));
    try {
      await api(`/api/tasks/${id}/files?file=${f.id}`, { method: "DELETE" });
      showToast(`「${f.name}」을(를) 뺐습니다`, { label: "되돌리기", run: () => void api(`/api/tasks/${id}/files`, { method: "PATCH", body: { file: f.id, restore: true } }).then(loadFiles).catch(() => showToast("되살리지 못했습니다")) });
    } catch (e) { showToast(e instanceof Error ? e.message : "빼지 못했습니다"); void loadFiles(); }
  };
  // 담당을 남으로 — 수락 없이 바로 넘어간다는 것을 한 번 알린다(받는 사람의 수락이 필요하면 「업무 요청」)
  const changeAssignee = (pid: number) => {
    const p = meta.people.find((x) => x.id === pid);
    if (!p || p.id === t.assigneeId) return;
    if (p.id !== me && !window.confirm(`${p.name} 님에게 바로 넘길까요?\n수락 없이 담당이 바뀌고 알림이 갑니다.\n수락을 받고 넘기려면 업무 요청 화면의 「+ 업무 요청」을 쓰세요.`)) return;
    void save({ assigneeId: p.id, assigneeName: p.name, members: (t.members ?? []).filter((m) => m.id !== p.id) });
  };
  const ro = t.canEdit === false;
  const finish = async () => {
    if (!ro && title.trim() && title.trim() !== t.title) await save({ title: title.trim() });
    if (!ro && memo !== (t.description ?? "")) await save({ description: memo });
    onClose();
  };
  // 중단 — 사유가 있어야 한다(진척 분모에서 빠지므로). 중단한 업무는 목록에서 내려간다
  const drop = async () => {
    const why = window.prompt("중단 사유를 적어 주세요");
    if (!why || !why.trim()) return;
    await save({ status: "dropped", dropReason: why.trim() });
  };

  return (
    <Drawer onClose={() => void finish()} label="업무 상세">
      <div className="dh">
        <textarea className="tt" rows={2} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="제목" readOnly={ro}
                  onBlur={() => { if (title.trim() && title.trim() !== t.title) void save({ title: title.trim() }); }}
                  onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />
        <button type="button" className="ed-x" onClick={() => void finish()} aria-label="닫기">✕</button>
      </div>
      <div className="db">
        {ro && <div className="tdr-ro">보기 전용 · 고칠 것은 아래 「수정 요청」으로</div>}
        {t.status === "dropped" && (
          <div className="tdr-ro drop">중단한 업무{t.dropReason ? ` · ${t.dropReason}` : ""}
            {!ro && <button type="button" className="ed-btn sm" onClick={() => void save({ status: "todo" })}>되살리기</button>}</div>
        )}
        {rev && (
          <div className="ed-box">
            <div className="tdr-fix"><span>수정 요청 · {rev.requesterName}</span>{rev.memo || "내용 없음"}</div>
            {t.assigneeId === me || rev.requesterId === me
              ? <button type="button" className="ed-btn pri sm tdr-al" onClick={() => void fixDone()}>수정 완료</button> : null}
          </div>
        )}
        <fieldset className="tdr-fs" disabled={ro}>
        <div className="ed-field">
          <span className="tdr-fh">상태
            {!ro && t.status !== "dropped" && !t.parentTaskId && <button type="button" className="tdr-tidy" onClick={() => void drop()}>중단…</button>}
          </span>
          <Seg full value={(["todo", "doing", "review", "hold", "done"].includes(t.status) ? t.status : "todo") as Status}
               options={(["todo", "doing", "review", "hold", "done"] as Status[]).map((s) => ({ v: s, label: STATUS_LABEL[s] }))}
               onChange={(s) => { if (!ro && s !== t.status) { void save({ status: s }); setNote({ status: s, text: "" }); } }} />
          {note && !ro && (
            <div className="tdr-note">
              <input className="ed-input" autoFocus value={note.text} maxLength={500} aria-label="진척 메모"
                     placeholder={`${STATUS_LABEL[note.status as Status] ?? ""}으로 바꿨습니다 — 무엇을 했나요? (업무일지에 남음)`}
                     onChange={(e) => setNote({ ...note, text: e.target.value })}
                     onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void addNote(); } else if (e.key === "Escape") { e.preventDefault(); setNote(null); } }} />
              <button type="button" className="ed-btn sm pri" disabled={!note.text.trim()} onClick={() => void addNote()}>남기기</button>
              <button type="button" className="ed-btn sm gh" onClick={() => setNote(null)}>건너뛰기</button>
            </div>
          )}
        </div>
        {!t.parentTaskId && (
          <div className="ed-field">
            <span>우선순위</span>
            <PriPick full value={t.priority} onChange={(v) => { if (v !== t.priority) void save({ priority: v }); }} />
          </div>
        )}
        {!t.parentTaskId && (
          <div className="tdr-two">
            <label className="ed-field">
              <span>담당</span>
              <select className="ed-input" value={t.assigneeId ?? ""} disabled={t.visibility === "private"}
                      onChange={(e) => changeAssignee(Number(e.target.value))}>
                {t.assigneeId === null && <option value="">담당 없음</option>}
                {pickPeople(meta, [t.assigneeId]).map((p) => <option key={p.id} value={p.id}>{p.id === me ? `나 · ${p.name}` : p.name}</option>)}
              </select>
            </label>
            {t.createdById === me ? (
              <div className="ed-field">
                <span>공개</span>
                <Seg full value={t.visibility === "private" ? "private" : "team"}
                     options={[{ v: "team", label: "팀" }, { v: "private", label: "나만" }]}
                     onChange={(v) => void save({ visibility: v })} />
              </div>
            ) : <span />}
          </div>
        )}
        {!t.parentTaskId && t.visibility !== "private" && (
          <div className="ed-field">
            <span>함께하는 사람</span>
            <div className="ed-chips">
              {(t.members ?? []).map((m) => (
                <button key={m.id} type="button" className="ed-chip on tdr-mem" aria-label={`${m.name} 빼기`}
                        onClick={() => { const next = (t.members ?? []).filter((x) => x.id !== m.id); void save({ memberIds: next.map((x) => x.id), members: next }); }}>
                  {m.id === me ? `나 · ${m.name}` : m.name}<b aria-hidden="true">✕</b>
                </button>
              ))}
              {pickPeople(meta).some((p) => p.id !== t.assigneeId && !(t.members ?? []).some((m) => m.id === p.id)) && (
                <select className="ed-chip tdr-addsel" value="" aria-label="함께하는 사람 더하기"
                        onChange={(e) => { const p = meta.people.find((x) => x.id === Number(e.target.value)); if (!p) return; const next = [...(t.members ?? []), p]; void save({ memberIds: next.map((x) => x.id), members: next }); }}>
                  <option value="">+ 더하기</option>
                  {pickPeople(meta).filter((p) => p.id !== t.assigneeId && !(t.members ?? []).some((m) => m.id === p.id))
                    .map((p) => <option key={p.id} value={p.id}>{p.id === me ? `나 · ${p.name}` : p.name}</option>)}
                </select>
              )}
            </div>
          </div>
        )}
        <div className="ed-field">
          <span>{t.parentTaskId ? "기한" : "기간"} {t.dueDate && <em className={`tdr-due ${db.tone}`}>{db.text}</em>}</span>
          <div className="am-dates">
            {!t.parentTaskId ? (
              <DateIn label="시작일" value={t.startDate ?? ""} max={t.dueDate ?? undefined} onChange={(v) => void save({ startDate: v || null })} />
            ) : <span />}
            <i>~</i>
            <DateIn label="기한" value={t.dueDate ?? ""} min={t.startDate ?? undefined} onChange={(v) => void save({ dueDate: v || null })} />
          </div>
        </div>
        {!t.parentTaskId && (
          <div className="ed-field">
            <span>반복 <small className="tdr-sm">{t.recur ? "완료하면 다음 회차가 저절로 생깁니다" : ""}</small></span>
            <Seg full value={(t.recur ?? "") as RecurV} options={RECUR_OPTS.map((o) => ({ v: o.v, label: o.label }))}
                 onChange={(v) => { if (v !== (t.recur ?? "")) void save({ recur: v || null }); }} />
          </div>
        )}
        <div className="tdr-two">
          <div className="ed-field">
            <span>카테고리</span>
            <Combo label="카테고리" value={t.areaId} options={areaOpts(meta)} disabled={!!t.parentTaskId || ro}
                   onPick={(id) => { const a = id === null ? meta.areas.find((x) => x.name === "기타") : meta.areas.find((x) => x.id === id); if (a) void save({ areaId: a.id, areaName: a.name }); }}
                   onCreate={async (name) => { try { const id = await makeArea(name); await save({ areaId: id, areaName: name }); } catch (e) { fail(e); } }}
                   onRemove={async (o) => { try { const msg = await dropArea(o); if (msg) { showToast(msg); await load(); } } catch (e) { fail(e); } }} />
          </div>
          {!t.parentTaskId && (
            <div className="ed-field">
              <span>목표</span>
              <Combo label="목표" value={t.goalIds[0] ?? null} options={goalOpts(meta, personal)} none="없음 (상시 업무)" disabled={ro}
                     onPick={(id) => void save({ goalIds: id === null ? [] : [id] })}
                     onCreate={canMakeGoal(meta, personal) ? async (title) => { try { const id = await makeGoal(title, personal); await save({ goalIds: [id] }); } catch (e) { fail(e); } } : undefined}
                     onRemove={async (o) => { try { if (await dropGoal(o) && t.goalIds.includes(o.id)) await save({ goalIds: t.goalIds.filter((x) => x !== o.id) }); } catch (e) { fail(e); } }} />
            </div>
          )}
        </div>
        </fieldset>
        {canAskFix && (
          <div className="tdr-owner">
            <span className="ed-face lg">{initial(t.assigneeName)}</span>
            <div style={{ flex: 1, minWidth: 0 }}><b>{t.assigneeName ?? "담당 없음"}</b><small>{delegated ? "맡긴 일" : "담당"}</small></div>
            {delegated && <button type="button" className="tdr-ping" onClick={() => void ping()} disabled={pinged}>{pinged ? "요청함 ✓" : "확인 요청"}</button>}
            {!rev && <button type="button" className="tdr-ping" onClick={() => setAsk(ask === null ? "" : null)}>수정 요청</button>}
          </div>
        )}
        {ask !== null && (
          <div className="ed-box">
            <textarea className="ed-input" rows={2} placeholder="고칠 내용" value={ask} onChange={(e) => setAsk(e.target.value)} autoFocus />
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="ed-btn pri sm" onClick={() => void sendFix()}>보내기</button>
              <button type="button" className="ed-btn sm" onClick={() => setAsk(null)}>취소</button>
            </div>
          </div>
        )}
        {!t.parentTaskId && (
          <div className="ed-field" style={{ gap: 8 }}>
            <div className="tdr-ch"><span className="ed-label">체크리스트</span><span className="tn">{checks.length ? `${pct}%` : ""}</span></div>
            <div className="ed-bar"><i style={{ width: `${pct}%` }} /></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {checks.map((c) => (
                <div key={c.id} className={`ed-crow${c.status === "done" ? " done" : ""}`}>
                  <button type="button" className={`ed-check sm${c.status === "done" ? " on" : ""}`} disabled={ro} onClick={() => void toggleCheck(c)} aria-label="항목 완료">{c.status === "done" ? "✓" : ""}</button>
                  <span>{c.title}</span>
                  {!ro && <button type="button" className="rm" onClick={() => void removeCheck(c)} aria-label="항목 삭제">✕</button>}
                </div>
              ))}
            </div>
            {!ro && <input className="ed-input" value={checkText} onChange={(e) => setCheckText(e.target.value)} placeholder="+ 항목"
                   onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void addCheck(); } }} />}
          </div>
        )}
        <div className="ed-field">
          <span>설명 <small className="tdr-sm">무엇을 · 왜 — 이야기는 아래 댓글로</small></span>
          <textarea className="ed-input" rows={4} placeholder={ro ? "" : "이 업무가 무엇인지 적어 두세요"} value={memo} readOnly={ro} onChange={(e) => setMemo(e.target.value)}
                    onBlur={() => { if (memo !== (t.description ?? "")) void save({ description: memo }); }} />
        </div>
        {linksIn(memo).length > 0 && (
          <div className="ed-field" style={{ gap: 6 }}>
            <span>링크</span>
            {linksIn(memo).map((u) => <a key={u} className="tdr-link" href={u} target="_blank" rel="noreferrer noopener"><b>{host(u)}</b><em>{u}</em></a>)}
          </div>
        )}
        <div className="ed-field tdr-files">
          <span className="tdr-fh">파일 {files.length > 0 && <em className="tn">{files.length}</em>}
            <button type="button" className="tdr-tidy" onClick={() => filePick.current?.click()} disabled={uploading > 0}>{uploading ? "올리는 중…" : "+ 파일 붙이기"}</button>
          </span>
          <input ref={filePick} type="file" multiple hidden onChange={(e) => void addFiles(e.target.files)} aria-label="파일 고르기" />
          {files.map((f) => (
            <div key={f.id} className="tdr-file">
              <a href={`${f.url}?dl=1`} title={`${f.name} 내려받기`}><b>{f.name}</b><em>{sizeText(f.size)} · {f.byName ?? ""} · {ago(pgIso(f.createdAt))}</em></a>
              {f.canRemove && <button type="button" className="rm" onClick={() => void removeFile(f)} aria-label={`${f.name} 빼기`}>✕</button>}
            </div>
          ))}
          {files.length === 0 && !uploading && <div className="tdr-none">붙인 파일 없음</div>}
        </div>
        <div className="ed-field tdr-cm">
          <span>댓글 {comments.length > 0 && <em className="tn">{comments.length}</em>}</span>
          {comments.map((c) => (
            <div key={c.id} className={`tdr-c${c.author_id === me ? " mine" : ""}`}>
              <div className="h"><b>{c.author_id === me ? "나" : c.author_name}</b><em>{ago(pgIso(c.created_at))}</em></div>
              <p>{c.body}</p>
            </div>
          ))}
          <div className="tdr-say">
            <input className="ed-input" value={said} maxLength={2000} placeholder="댓글 — @이름 으로 부르기 · Enter" aria-label="댓글"
                   onChange={(e) => setSaid(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void sendComment(); } }} />
            <button type="button" className="ed-btn sm pri" disabled={!said.trim()} onClick={() => void sendComment()}>남기기</button>
          </div>
        </div>
        {(t.logs ?? []).length > 0 && (
          <div className="ed-field" style={{ gap: 2 }}>
            <span style={{ paddingBottom: 6 }}>업무일지</span>
            {t.logs!.slice(0, 10).map((l) => (
              <div key={l.id} className="tdr-act"><span><b className="tdr-lw">{l.mine ? "나" : l.who}</b>{l.body}</span><em>{Number(l.loggedOn.slice(5, 7))}.{Number(l.loggedOn.slice(8, 10))}</em></div>
            ))}
          </div>
        )}
        {acts.length > 0 && (
          <div className="ed-field" style={{ gap: 2 }}>
            <span style={{ paddingBottom: 6 }}>활동</span>
            {acts.slice(0, 8).map((a) => (
              <div key={a.id} className="tdr-act"><span>{a.message}</span><em>{ago(String(a.createdAt ?? a.created_at ?? "").replace(" ", "T").replace(/\+00$/, "Z"))}</em></div>
            ))}
          </div>
        )}
      </div>
      <div className="df">
        {!ro && <button type="button" className="ed-btn gh red" style={{ padding: "10px 4px" }} onClick={() => void remove()}>삭제</button>}
        <button type="button" className="ed-btn pri lg" style={{ marginLeft: "auto" }} onClick={() => void finish()} title="고친 것은 바로 저장됩니다">닫기</button>
      </div>
      {toast}
    </Drawer>
  );
}
