"use client";

// 한 줄 등록창 — 모든 업무 화면이 같은 모양을 쓴다. **글 + Enter, 자세히** 뿐(2026-12-17 줄임).
//   업무 | 일정 전환 · `···` 옵션(담당 · 카테고리 · 기한 · 목표)은 걷어냈다 — 일정은 홈 「+ 등록」, 나머지는 `자세히`(등록 창).
//   적기 시작하면 아래에 기한 추천(오늘 · 내일 · 이번 주 금요일 · 다음 주)이 뜬다. 카테고리는 마지막에 고른 것을 기억한다.
//   조합 중(한글) Enter 는 무시한다.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { catColor, isEnter, md, todayKst, wd, addDays, friOf, mondayOf } from "@/lib/ed/core";
import { createTask, lastArea, rememberArea, useMeta } from "./data";
import { useTaskKeys, useToast } from "./ui";
import AddModal, { type AddPreset } from "./AddModal";
import "../../app/ed-taskkit.css";

const DUE_OPTS = (today: string) => [
  { label: "오늘", v: today },
  { label: "내일", v: addDays(today, 1) },
  friOf(today),
  { label: "다음 주", v: addDays(mondayOf(today), 7) },
];

export default function Composer({ placeholder, onAdded, hotkey }: {
  placeholder?: string; onAdded?: (id: number, title: string) => void;
  /** N 키로 이 칸에 — 업무 화면에서만 켠다 */
  hotkey?: boolean;
}) {
  const meta = useMeta();
  const today = todayKst();
  const [text, setText] = useState("");
  const [due, setDue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [focus, setFocus] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [toast, showToast] = useToast();
  const router = useRouter();
  const path = usePathname();
  const [detail, setDetail] = useState<AddPreset | null>(null);
  useTaskKeys({ n: hotkey ? () => input.current?.focus() : undefined });

  // 카테고리 — 이 브라우저에서 마지막에 고른 것(지워졌으면 기타)
  const [remembered, setRemembered] = useState<number | null>(null);
  useEffect(() => { setRemembered(lastArea()); }, []);
  const area = meta && remembered && meta.areas.some((a) => a.id === remembered) ? remembered : null;
  const me = meta?.me.id;
  const title = text.trim();
  const dueLabel = (d: string) => DUE_OPTS(today).find((x) => x.v === d)?.label ?? `${md(d)}(${wd(d)})`;

  const openTask = (id: number) => router.push(`${path}?task=${id}`, { scroll: false });
  // 기한을 안 골랐으면 등록 창에서도 「기한 없음」 그대로(전에는 오늘로 바뀌었다)
  const openDetail = () => { setDetail({ title, kind: "task", start: due ?? undefined, end: due ?? "", who: me, area }); setText(""); setDue(null); };

  const ready = title.length > 0 && !busy;
  const add = async () => {
    if (!ready || !meta || !me) return;
    setBusy(true); setErr("");
    try {
      const body: Record<string, unknown> = { title, assigneeId: me, dueDate: due, status: "todo" };
      if (area) body.areaId = area;
      const { id } = await createTask(body);
      rememberArea(area);
      setText(""); setDue(null);
      if (onAdded) onAdded(id, title);
      else showToast(`업무 등록 · ${due ? md(due) : "기한 없음"}`, id ? { label: "열기", run: () => openTask(id) } : undefined);
    } catch (e) { setErr(e instanceof Error ? e.message : "추가하지 못했습니다"); }
    finally { setBusy(false); input.current?.focus(); }
  };

  const areaName = meta?.areas.find((a) => a.id === area)?.name;
  return (
    <div className="cp-wrap"
         onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocus(false); }}>
      <div className="ed-comp tk">
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void add(); } }}
               placeholder={placeholder ?? `할 일 · Enter${hotkey ? "  (N)" : ""}`} aria-label="새 업무" />
        <div className="toks">
          {areaName && <span className="tkn" title="카테고리 — 바꾸려면 자세히"><i style={{ background: catColor(areaName) }} />{areaName}</span>}
          {due && <button type="button" className="tkn amb" title="기한 빼기" onClick={() => setDue(null)}>{dueLabel(due)} ✕</button>}
        </div>
        <button type="button" className="ed-comp-more" onClick={openDetail} title="담당 · 기간 · 카테고리 · 목표 · 반복 · 공개까지 등록 창에서">자세히</button>
        <button type="button" className={`add${ready ? "" : " off"}`} onClick={() => void add()} disabled={!ready}>추가</button>
        {err && <div className="cerr">{err}</div>}
      </div>
      {focus && !due && !!title && (
        <div className="cp-hint">
          <span className="cp-due" aria-label="기한 추천">
            {DUE_OPTS(today).map((o) => (
              <button key={o.label} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setDue(o.v)}>{o.label}</button>
            ))}
          </span>
        </div>
      )}
      {toast}
      {detail && <AddModal preset={detail} onClose={() => setDetail(null)}
        onDone={(msg, id) => { showToast(msg, id ? { label: "열기", run: () => openTask(id) } : undefined); if (id) onAdded?.(id, ""); }} />}
    </div>
  );
}
