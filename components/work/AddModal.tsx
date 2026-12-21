"use client";

// 등록 창 — 달력의 `+ 등록` · 칸의 `+` · 고른 날 한 번 더 · 칸 끌기, 한 줄 등록창의 `자세히` 로 연다.
//   업무: 이름 · 기간(하루 · 3일 · 1주 · 2주 한 번에, 또는 달력) · 담당 — 이 셋만 보인다(2026-12-16 대표: 설정할 게 너무 많다).
//         우선순위 · 반복 · 카테고리 · 목표 · 함께하는 사람 · 공개 · 상태 · 메모는 「더 정하기」에 접고, 접힌 값은 한 줄로 보인다.
//         담당을 남으로 고르면 [바로 맡기기 | 요청으로 보내기] — 요청은 받는 사람이 수락해야 업무가 된다(업무 요청 화면의 「+ 업무 요청」도 이 창).
//         목표는 업무를 만들 때 한 번에 저장한다(따로 저장하다 실패하면 「등록됨」만 보이던 것, 2026-12 점검).
//   일정: 이름 · 기간 · 팀/나만.
import { useState } from "react";
import { addDays, diffDays, md, PRIORITY_LABEL, RECUR_OPTS, todayKst, type RecurV } from "@/lib/core/rules";
import { areaOpts, canMakeGoal, createTask, dropArea, dropGoal, goalOpts, lastArea, makeArea, makeGoal, pickPeople, rememberArea, sendRequest, useMeta } from "@/components/common/data";
import Combo from "@/components/common/Combo";
import { PriPick } from "@/components/common/Pri";
import type { PriorityV } from "@/lib/core/rules";
import { api, emitChanged, Modal, Seg } from "@/components/common/ui";
import "@/styles/taskkit.css";

export interface AddPreset {
  start?: string; end?: string; title?: string; kind?: "task" | "event";
  /** 업무 — 담당 · 카테고리 · 목표를 채워 연다(한 줄 등록창 「자세히」 · 팀원 「업무 맡기기」) */
  who?: number; area?: number | null; goal?: number | null;
  /** 남에게 줄 때 — 바로 맡기기 · 요청으로 보내기 */
  send?: "assign" | "request";
}

/** 날짜 칸 — 누르면 바로 달력이 열린다(showPicker) */
export function DateIn({ value, onChange, min, max, label }: { value: string; onChange: (v: string) => void; min?: string; max?: string; label: string }) {
  return (
    <input type="date" className="ed-input am-date" aria-label={label} value={value} min={min} max={max}
           onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* 오래된 브라우저는 그냥 칸 */ } }}
           onChange={(e) => onChange(e.target.value)} />
  );
}

/** 기간 한 번에 — 시작일(없으면 기한 · 오늘)부터 n일 */
const SPANS = [{ n: 1, label: "하루" }, { n: 3, label: "3일" }, { n: 7, label: "1주" }, { n: 14, label: "2주" }];

export default function AddModal({ preset, onClose, onDone }: { preset?: AddPreset; onClose: () => void; onDone?: (msg: string, taskId?: number) => void }) {
  const meta = useMeta();
  const today = todayKst();
  const [kind, setKind] = useState<"task" | "event">(preset?.kind ?? "task");
  const [title, setTitle] = useState(preset?.title ?? "");
  // 하루짜리는 기한만. 끌어서 고른 기간이면 시작일까지 채운다
  const ranged = !!preset?.start && !!preset?.end && preset.end > preset.start;
  const [start, setStart] = useState(ranged ? preset!.start! : "");
  const [due, setDue] = useState(preset?.end ?? preset?.start ?? today);
  const [evStart, setEvStart] = useState(preset?.start ?? today);
  const [evEnd, setEvEnd] = useState(preset?.end ?? preset?.start ?? today);
  const [evTime, setEvTime] = useState(""); // 팀 일정 시작 시각(선택) — 비우면 종일
  const [who, setWho] = useState<number | "">(preset?.who ?? "");
  // 카테고리 — 고르지 않고 열면 이 브라우저에서 마지막에 고른 것
  const [area, setArea] = useState<number | null>(preset?.area !== undefined ? preset.area : lastArea());
  const [goal, setGoal] = useState<number | null>(preset?.goal ?? null);
  const [send, setSend] = useState<"assign" | "request">(preset?.send ?? "assign");
  const [recur, setRecur] = useState<RecurV>("");
  const [scope, setScope] = useState<"team" | "private">("team");
  const [status, setStatus] = useState<"todo" | "doing">("todo");
  const [memo, setMemo] = useState("");
  const [pri, setPri] = useState<PriorityV>("mid");
  const [members, setMembers] = useState<number[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const me = meta?.me.id;
  const personal = scope === "private";
  const assignee = personal ? me : (who === "" ? me : who);
  // 남에게 — 바로 맡기기 · 요청으로 보내기. 요청은 받는 사람을 골라야 한다(나에게는 요청하지 않는다)
  const asRequest = kind === "task" && !personal && send === "request";
  const showSend = kind === "task" && !personal && (asRequest || (!!assignee && assignee !== me));
  const areaOk = area === null || !meta || meta.areas.some((a) => a.id === area);
  const taskOk = !!title.trim() && (!start || !due || start <= due) && (!asRequest || (!!assignee && assignee !== me));
  const evOk = !!title.trim() && !!evStart && !!evEnd && evEnd >= evStart;
  const ok = (kind === "task" ? taskOk : evOk) && !busy;
  const fail = (e: unknown) => setErr(e instanceof Error ? e.message : "처리하지 못했습니다");
  const base = start || due || today;
  const spanN = due ? (start ? diffDays(due, start) + 1 : 1) : 0;
  const setSpan = (n: number) => { if (n === 1) { setStart(""); setDue(base); } else { setStart(base); setDue(addDays(base, n - 1)); } };
  const areaName = area === null || !areaOk ? "기타" : meta?.areas.find((a) => a.id === area)?.name ?? "기타";
  const goalName = goal === null ? "목표 없음" : (meta?.goals.find((g) => g.id === goal)?.title ?? "목표").slice(0, 14);
  const foldSum = [PRIORITY_LABEL[pri] ?? "보통", areaName, goalName, recur ? (recur === "weekly" ? "매주" : "매월") : null,
    members.length ? `함께 ${members.length}명` : null, personal ? "나만" : null, status === "doing" ? "진행 중" : null, memo.trim() ? "메모" : null].filter(Boolean).join(" · ");

  const submit = async () => {
    if (!ok) return;
    setBusy(true); setErr("");
    try {
      if (asRequest) {
        await sendRequest({ toId: Number(assignee), title: title.trim(), priority: pri, dueDate: due || null, body: memo.trim() });
        const nm = meta?.people.find((p) => p.id === assignee)?.name ?? "";
        onDone?.(`${nm} 님에게 요청했습니다 · 수락하면 업무가 됩니다`);
      } else if (kind === "task") {
        const body: Record<string, unknown> = { title: title.trim(), assigneeId: assignee, status, visibility: scope, startDate: start || null, dueDate: due || null, priority: pri };
        if (area !== null && areaOk) body.areaId = area;
        if (memo.trim()) body.description = memo.trim();
        const with_ = members.filter((m) => m !== assignee);
        if (!personal && with_.length) body.memberIds = with_;
        // 목표 · 반복은 만들 때 한 번에 — 목표를 붙일 수 없으면 업무도 만들지 않고 사유가 돌아온다
        if (goal !== null) body.goalIds = [goal];
        if (recur) body.recur = recur;
        const { id } = await createTask(body);
        if (areaOk) rememberArea(area);
        onDone?.(`업무 등록 · ${start && due ? `${md(start)}~${md(due)}` : due ? md(due) : "기한 없음"}${recur ? ` · ${recur === "weekly" ? "매주" : "매월"} 반복` : ""}`, id);
      } else {
        await api(personal ? "/api/personal-events" : "/api/events", { method: "POST", body: { title: title.trim(), startDate: evStart, endDate: evEnd, ...(!personal && evTime ? { startTime: evTime } : {}) } });
        emitChanged();
        onDone?.(`일정 등록 · ${md(evStart)}${!personal && evTime ? ` ${evTime}` : ""}${evEnd !== evStart ? `~${md(evEnd)}` : ""}${personal ? " · 나만" : ""}`);
      }
      onClose();
    } catch (e) { fail(e); setBusy(false); }
  };
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } };
  const others = pickPeople(meta).filter((p) => p.id !== assignee);
  const nm = (p: { id: number; name: string }) => (p.id === me ? `나 · ${p.name}` : p.name);

  return (
    <Modal onClose={onClose} label="등록" width={520}>
      <div className="am-h">
        <Seg value={kind} onChange={(v) => { setKind(v); setErr(""); }} options={[{ v: "task", label: "업무" }, { v: "event", label: "일정" }]} />
        <span style={{ flex: 1 }} />
        <button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button>
      </div>
      <div className="am-b">
        <input className="ed-input am-title" autoFocus value={title} maxLength={kind === "task" ? 200 : 120} onChange={(e) => setTitle(e.target.value)} onKeyDown={onEnter}
               placeholder={kind === "task" ? "업무 이름" : "일정 이름"} aria-label="이름" />

        {kind === "task" ? (
          <>
            {asRequest ? (
              <div className="am-f">
                <span>기한 <small>선택</small></span>
                <div className="am-dates"><DateIn label="기한" value={due} min={today} onChange={setDue} /><i /><span /></div>
              </div>
            ) : (
            <div className="am-f">
              <span>기간</span>
              <div className="am-dates">
                <DateIn label="시작일" value={start} max={due || undefined} onChange={setStart} />
                <i>~</i>
                <DateIn label="기한" value={due} min={start || undefined} onChange={setDue} />
              </div>
              <div className="am-spans" role="group" aria-label="기간 한 번에">
                {SPANS.map((o) => (
                  <button key={o.n} type="button" className={spanN === o.n ? "on" : undefined} aria-pressed={spanN === o.n} onClick={() => setSpan(o.n)}>{o.label}</button>
                ))}
              </div>
            </div>
            )}
            <label className="am-f">
              <span>{asRequest ? "받는 사람" : "담당"}</span>
              <select className="ed-input" value={asRequest && assignee === me ? "" : assignee ?? ""} disabled={personal} onChange={(e) => setWho(e.target.value ? Number(e.target.value) : "")}>
                {asRequest && assignee === me && <option value="">받는 사람 고르기</option>}
                {pickPeople(meta, [typeof assignee === "number" ? assignee : null]).filter((p) => !asRequest || p.id !== me).map((p) => <option key={p.id} value={p.id}>{nm(p)}</option>)}
              </select>
            </label>
            {showSend && (
              <div className="am-f am-send">
                <span>보내는 방법</span>
                <Seg value={send} onChange={setSend} options={[{ v: "assign", label: "바로 맡기기" }, { v: "request", label: "요청으로 보내기" }]} />
                <em className="am-hint">{asRequest ? "받는 사람이 수락하면 그 사람의 업무가 됩니다. 거절하면 사유가 돌아옵니다." : "수락 없이 바로 그 사람이 담당이 되고 알림이 갑니다."}</em>
              </div>
            )}
            {asRequest ? (
              <>
                <div className="am-f"><span>우선순위</span><PriPick full value={pri} onChange={setPri} /></div>
                <textarea className="ed-input" rows={3} value={memo} maxLength={4000} onChange={(e) => setMemo(e.target.value)} placeholder="자세한 내용 (선택)" aria-label="자세한 내용" />
              </>
            ) : <>
            <button type="button" className="am-more" aria-expanded={more} onClick={() => setMore((x) => !x)} title="우선순위 · 반복 · 카테고리 · 목표 · 함께하는 사람 · 공개 · 상태 · 메모">
              {more ? "접기" : <>더 정하기 <em>{foldSum}</em></>}<span>{more ? "▴" : "▾"}</span>
            </button>
            {more && (
              <>
                <div className="am-f">
                  <span>우선순위</span>
                  <PriPick full value={pri} onChange={setPri} />
                </div>
                <div className="am-grid">
                  <div className="am-f">
                    <span>카테고리</span>
                    <Combo label="카테고리" value={areaOk ? area : null} options={areaOpts(meta)} none="기타" onPick={setArea}
                           onCreate={async (name) => { try { setArea(await makeArea(name)); } catch (e) { fail(e); } }}
                           onRemove={async (o) => { try { if (await dropArea(o) && area === o.id) setArea(null); } catch (e) { fail(e); } }} />
                  </div>
                  <div className="am-f">
                    <span title="완료하면 다음 회차가 저절로 생깁니다">반복</span>
                    <Seg value={recur} onChange={setRecur} options={RECUR_OPTS.map((o) => ({ v: o.v, label: o.label }))} />
                  </div>
                </div>
                <div className="am-f">
                  <span title="달성률 · 보고에 집계">목표</span>
                  <Combo label="목표" value={goal} options={goalOpts(meta, personal)} none="없음 (상시 업무)" onPick={setGoal}
                         onCreate={canMakeGoal(meta, personal) ? async (t) => { try { setGoal(await makeGoal(t, personal)); } catch (e) { fail(e); } } : undefined}
                         onRemove={async (o) => { try { if (await dropGoal(o) && goal === o.id) setGoal(null); } catch (e) { fail(e); } }} />
                </div>
                {!personal && others.length > 0 && (
                  <div className="am-f">
                    <span>함께하는 사람</span>
                    <div className="am-checks">
                      {others.map((p) => (
                        <label key={p.id} className={`am-radio${members.includes(p.id) ? " on" : ""}`}>
                          <input type="checkbox" checked={members.includes(p.id)}
                                 onChange={(e) => setMembers((xs) => e.target.checked ? [...xs, p.id] : xs.filter((x) => x !== p.id))} />
                          <span>{nm(p)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div className="am-grid">
                  <div className="am-f">
                    <span>공개</span>
                    <Seg value={scope} onChange={(v) => { setScope(v); setGoal(null); }} options={[{ v: "team", label: "팀" }, { v: "private", label: "나만" }]} />
                  </div>
                  <div className="am-f">
                    <span>상태</span>
                    <Seg value={status} onChange={setStatus} options={[{ v: "todo", label: "할 일" }, { v: "doing", label: "진행 중" }]} />
                  </div>
                </div>
                <textarea className="ed-input" rows={2} value={memo} maxLength={4000} onChange={(e) => setMemo(e.target.value)} placeholder="메모" aria-label="메모" />
              </>
            )}
            </>}
          </>
        ) : (
          <>
            <div className="am-f">
              <span>기간</span>
              <div className="am-dates">
                <DateIn label="시작일" value={evStart} onChange={(v) => { setEvStart(v); if (v && evEnd < v) setEvEnd(v); }} />
                <i>~</i>
                <DateIn label="종료일" value={evEnd} min={evStart} onChange={setEvEnd} />
              </div>
            </div>
            {scope === "team" && (
              <div className="am-f">
                <span>시각</span>
                <input type="time" className="ed-input am-date" aria-label="시작 시각(비우면 종일)" title="비우면 종일" step={300} value={evTime} onChange={(e) => setEvTime(e.target.value)} />
              </div>
            )}
            <div className="am-f">
              <span>공개</span>
              <Seg value={scope} onChange={setScope} options={[{ v: "team", label: "팀" }, { v: "private", label: "나만" }]} />
            </div>
          </>
        )}
        {err && <div className="ed-err">{err}</div>}
      </div>
      <div className="am-foot">
        <span style={{ flex: 1 }} />
        <button type="button" className="ed-btn sm" onClick={onClose}>취소</button>
        <button type="button" className="ed-btn sm pri" onClick={() => void submit()} disabled={!ok}>{busy ? (asRequest ? "보내는 중…" : "등록 중…") : asRequest ? "요청 보내기" : "등록"}</button>
      </div>
    </Modal>
  );
}
