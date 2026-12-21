"use client";

// 시트 — 노션 표처럼 열마다 종류를 정하고, 구글 시트처럼 칸을 바로 고친다.
//   열: 이름 · 글 · 숫자 · 날짜 · 선택 · 사람 · 체크 · 링크. 머리를 누르면 이름 · 종류 · 정렬 · 옮기기 · 지우기
//   칸: 고치고 Enter(또는 다른 칸으로) → 그 칸만 저장. Enter 는 아래 칸으로 내려간다
//   붙여넣기: 구글 시트 · 엑셀에서 복사한 여러 칸 → 줄을 더한다(첫 줄이 열 이름과 맞으면 머리로 본다)
//   CSV 가져오기 · 엑셀 내려받기
//   열 바꾸기(이름 · 종류 · 순서)는 판 번호를 같이 보낸다 — 누가 먼저 바꿨으면 덮어쓰지 않고 「새로 불러오기」를 띄운다
//   줄 ✕ 는 바로 지우고 몇 초 동안 「되돌리기」
import { useMemo, useRef, useState } from "react";
import { coerceCell, COL_TYPES, colTypeLabel, newColId, parseDelimited, type Cells, type ColType, type DocCol } from "@/lib/docs/words";
import { downloadXlsx } from "@/lib/files/xlsx";
import { useMeta } from "@/components/common/data";
import { api, useToast } from "@/components/common/ui";
import { emitDocs } from "./shared";

export interface DbRow { id: number; cells: Cells; sortOrder: number; updatedAt: string }
const MARK: Record<string, string> = { title: "Aa", text: "≡", number: "#", date: "▤", select: "▾", person: "◉", check: "☑", url: "↗" };

export default function DbView({ pageId, schema: init, rows: initRows, editable, title, onSchema, compact, version, onReload }: {
  pageId: number; schema: DocCol[]; rows: DbRow[]; editable: boolean; title: string; onSchema: (s: DocCol[]) => void;
  /** 불러온 판 번호 — 있으면 열 바꾸기에 같이 보내 겹침을 막는다 */
  version?: number;
  /** 겹쳤을 때 「새로 불러오기」 */
  onReload?: () => void;
  /** 페이지 안에 끼운 표 — 안내 줄을 빼고 조금 작게 */
  compact?: boolean;
}) {
  const meta = useMeta();
  const [cols, setCols] = useState<DocCol[]>(init);
  const [rows, setRows] = useState<DbRow[]>(initRows);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [toast, show] = useToast();
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState("");
  const focusCol = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  // 이 시트 안에서만 찾는다 — 한 페이지에 시트가 둘이면 전에는 늘 첫 시트로 갔다(2026-12-18)
  const wrap = useRef<HTMLDivElement>(null);
  const ver = useRef<number | undefined>(version);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const flash = (t: string) => show(t);

  const people = meta?.people ?? [];
  const personName = (v: unknown) => people.find((p) => String(p.id) === String(v))?.name ?? "";
  const shown = (c: DocCol, v: unknown): string =>
    v === null || v === undefined || v === "" ? "" : c.type === "person" ? personName(v) : c.type === "check" ? (v ? "✓" : "") : String(v);

  // ── 저장 ──
  // 열 저장은 차례로(앞 저장의 새 판 번호로 다음을 보낸다). 겹치면 멈추고 새로 불러오기를 권한다
  const saveSchema = (next: DocCol[], ok?: string): Promise<void> => {
    if (stale) { flash(stale); return Promise.resolve(); }
    setCols(next); onSchema(next);
    chain.current = chain.current.then(async () => {
      const r = await fetch(`/api/ed/docs/${pageId}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ver.current !== undefined ? { schema: next, baseVersion: ver.current } : { schema: next }) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (r?.status === 409) {
        const m = d.error ?? "다른 사람이 열을 먼저 바꿨습니다. 새로 불러온 뒤 다시 바꿔 주세요.";
        setStale(m); show(m, onReload ? { label: "새로 불러오기", run: onReload } : undefined);
        return;
      }
      if (!r?.ok) { flash(d.error ?? "열을 저장하지 못했습니다"); return; }
      if (typeof d.version === "number") ver.current = d.version;
      emitDocs(); if (ok) flash(ok);
    });
    return chain.current;
  };
  const setCell = async (r: DbRow, c: DocCol, raw: unknown) => {
    const v = coerceCell(c.type, raw);
    if ((r.cells[c.id] ?? null) === v) return;
    setRows((xs) => xs.map((x) => (x.id === r.id ? { ...x, cells: { ...x.cells, [c.id]: v } } : x)));
    try {
      const d = await api<{ cells: Cells }>(`/api/ed/docs/${pageId}/rows/${r.id}`, { method: "PATCH", body: { cells: { [c.id]: v } } });
      setRows((xs) => xs.map((x) => (x.id === r.id ? { ...x, cells: d.cells } : x)));
    } catch (e) { flash(e instanceof Error ? e.message : "칸을 저장하지 못했습니다"); }
  };
  const addRow = async () => {
    try { const d = await api<{ rows: DbRow[] }>(`/api/ed/docs/${pageId}/rows`, { method: "POST", body: { cells: {} } }); setRows((xs) => [...xs, ...d.rows]);
      requestAnimationFrame(() => wrap.current?.querySelector<HTMLInputElement>(`.dc-db tbody tr:last-child [data-c="0"]`)?.focus()); }
    catch (e) { flash(e instanceof Error ? e.message : "줄을 더하지 못했습니다"); }
  };
  const delRow = async (r: DbRow) => {
    const at = rows.findIndex((x) => x.id === r.id);
    setRows((xs) => xs.filter((x) => x.id !== r.id));
    try { await api(`/api/ed/docs/${pageId}/rows/${r.id}`, { method: "DELETE" }); }
    catch (e) { setRows((xs) => (xs.some((x) => x.id === r.id) ? xs : [...xs.slice(0, at), r, ...xs.slice(at)])); flash(e instanceof Error ? e.message : "지우지 못했습니다"); return; }
    show("줄을 지웠습니다", { label: "되돌리기", run: () => void undoRow(r, at) });
  };
  const undoRow = async (r: DbRow, at: number) => {
    try {
      await api(`/api/ed/docs/${pageId}/rows/${r.id}`, { method: "POST", body: { restore: true } });
      setRows((xs) => (xs.some((x) => x.id === r.id) ? xs : [...xs.slice(0, at), r, ...xs.slice(at)]));
    } catch (e) { flash(e instanceof Error ? e.message : "되돌리지 못했습니다"); }
  };

  // ── 열 ──
  const addCol = () => { const c: DocCol = { id: newColId(), name: `열 ${cols.length + 1}`, type: "text", width: 150 }; void saveSchema([...cols, c]); setMenu(c.id); };
  const patchCol = (id: string, p: Partial<DocCol>) => void saveSchema(cols.map((c) => (c.id === id ? { ...c, ...p, ...(p.type === "select" && !c.options ? { options: [] } : {}) } : c)));
  const moveCol = (id: string, d: -1 | 1) => {
    const i = cols.findIndex((c) => c.id === id), j = i + d;
    if (i <= 0 || j <= 0 || j >= cols.length) return;   // 이름 열은 맨 앞에 둔다
    const n = [...cols]; [n[i], n[j]] = [n[j], n[i]]; void saveSchema(n);
  };
  const dropCol = (c: DocCol) => {
    if (!window.confirm(`「${c.name}」 열을 지울까요? (칸에 적힌 값은 보이지 않게 됩니다)`)) return;
    setMenu(null); void saveSchema(cols.filter((x) => x.id !== c.id), "열을 지웠습니다");
  };
  const addOption = (c: DocCol): string | null => {
    const o = window.prompt(`「${c.name}」에 더할 선택지`)?.trim();
    if (!o) return null;
    if (!(c.options ?? []).includes(o)) patchCol(c.id, { options: [...(c.options ?? []), o] });
    return o;
  };

  // ── 보이는 줄(찾기 · 정렬) ──
  const view = useMemo(() => {
    const w = q.trim().toLowerCase();
    let xs = w ? rows.filter((r) => cols.some((c) => shown(c, r.cells[c.id]).toLowerCase().includes(w))) : rows;
    if (sort) {
      const c = cols.find((x) => x.id === sort.id);
      if (c) xs = [...xs].sort((a, b) => {
        const va = a.cells[c.id], vb = b.cells[c.id];
        if (va === null || va === undefined || va === "") return 1;
        if (vb === null || vb === undefined || vb === "") return -1;
        if (c.type === "number") return (Number(va) - Number(vb)) * sort.dir;
        if (c.type === "check") return ((va ? 1 : 0) - (vb ? 1 : 0)) * sort.dir;
        return shown(c, va).localeCompare(shown(c, vb), "ko") * sort.dir;
      });
    }
    return xs;
  }, [rows, cols, q, sort, people]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 가져오기(붙여넣기 · CSV) ──
  const importGrid = async (grid: string[][], forceHeader: boolean) => {
    if (!grid.length || busy) return;
    const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const byName = new Map(cols.map((c) => [norm(c.name), c]));
    const first = grid[0].map(norm);
    const hits = first.filter((h) => h && byName.has(h)).length;
    const header = forceHeader || (hits > 0 && hits >= Math.ceil(first.filter(Boolean).length / 2));
    let next = [...cols];
    const made: string[] = [];
    let target: (DocCol | null)[];
    if (header) {
      target = grid[0].map((h) => {
        const k = norm(h);
        if (!k) return null;
        const hit = byName.get(k);
        if (hit) return hit;
        const c: DocCol = { id: newColId(), name: h.trim().slice(0, 60), type: "text", width: 150 };
        next.push(c); made.push(c.name); byName.set(k, c);
        return c;
      });
    } else {
      const start = Math.min(focusCol.current, next.length - 1);
      const width = Math.max(...grid.map((r) => r.length));
      target = Array.from({ length: width }, (_, i) => {
        const c = next[start + i];
        if (c) return c;
        const n: DocCol = { id: newColId(), name: `열 ${next.length + 1}`, type: "text", width: 150 };
        next.push(n); made.push(n.name);
        return n;
      });
    }
    const body = header ? grid.slice(1) : grid;
    if (!body.length) { flash("머리 줄만 있습니다. 붙일 줄이 없습니다"); return; }
    // 선택 열의 새 값은 선택지에 더한다 · 사람은 이름으로 찾는다
    let missPeople = 0;
    const out: Cells[] = body.map((r) => {
      const cells: Cells = {};
      target.forEach((c, i) => {
        if (!c) return;
        const raw = (r[i] ?? "").trim();
        if (!raw) return;
        if (c.type === "person") {
          const p = people.find((x) => x.name === raw || x.name.replace(/\s/g, "") === raw.replace(/\s/g, ""));
          if (p) cells[c.id] = String(p.id); else missPeople++;
          return;
        }
        if (c.type === "select") {
          const cur = next.find((x) => x.id === c.id)!;
          if (!(cur.options ?? []).includes(raw)) next = next.map((x) => (x.id === c.id ? { ...x, options: [...(x.options ?? []), raw.slice(0, 40)] } : x));
        }
        cells[c.id] = coerceCell(c.type as ColType, raw);
      });
      return cells;
    });
    setBusy(true);
    try {
      if (JSON.stringify(next) !== JSON.stringify(cols)) await saveSchema(next);
      const added: DbRow[] = [];
      for (let i = 0; i < out.length; i += 400) {
        const d = await api<{ rows: DbRow[] }>(`/api/ed/docs/${pageId}/rows`, { method: "POST", body: { rows: out.slice(i, i + 400) } });
        added.push(...d.rows);
      }
      setRows((xs) => [...xs, ...added]);
      flash(`${added.length}줄을 더했습니다${made.length ? ` · 새 열 ${made.join(", ")}` : ""}${missPeople ? ` · 이름이 맞지 않은 담당 ${missPeople}칸은 비웠습니다` : ""}`);
    } catch (e) { flash(e instanceof Error ? e.message : "가져오지 못했습니다"); }
    setBusy(false);
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (!editable) return;
    const t = e.clipboardData.getData("text/plain");
    if (!t || (!t.includes("\t") && !t.trim().includes("\n"))) return;   // 한 칸짜리는 그냥 그 칸에
    e.preventDefault();
    void importGrid(parseDelimited(t, "\t"), false);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const buf = await f.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) { try { text = new TextDecoder("euc-kr").decode(buf); } catch { /* 그대로 */ } }   // 엑셀 CSV(한글 윈도우)
    await importGrid(parseDelimited(text.replace(/^﻿/, ""), f.name.toLowerCase().endsWith(".tsv") ? "\t" : ","), true);
    if (fileRef.current) fileRef.current.value = "";
  };
  const exportXlsx = () => {
    const data = [cols.map((c) => c.name), ...view.map((r) => cols.map((c) => {
      const v = r.cells[c.id];
      return c.type === "number" && typeof v === "number" ? v : shown(c, v);
    }))];
    downloadXlsx(title || "시트", [{ name: title || "시트", rows: data, widths: cols.map((c) => Math.round((c.width ?? 150) / 7)) }]);
  };

  // Enter → 아래 칸
  const down = (e: React.KeyboardEvent<HTMLElement>, ri: number, ci: number) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    (e.target as HTMLElement).blur();
    const nx = wrap.current?.querySelector<HTMLElement>(`.dc-db [data-r="${ri + 1}"][data-c="${ci}"]`);
    if (nx) nx.focus(); else if (editable && ri === view.length - 1) void addRow();
  };

  const cellEditor = (r: DbRow, c: DocCol, ri: number, ci: number) => {
    const v = r.cells[c.id];
    const common = { "data-r": ri, "data-c": ci, onFocus: () => { focusCol.current = ci; }, disabled: !editable };
    switch (c.type) {
      case "check":
        return <input type="checkbox" {...common} className="ck" checked={!!v} onChange={(e) => void setCell(r, c, e.target.checked)} aria-label={c.name} />;
      case "date":
        return <input type="date" required {...common} className="in" value={typeof v === "string" ? v : ""} onChange={(e) => void setCell(r, c, e.target.value)} aria-label={c.name} />;
      case "select":
        return (
          <select {...common} className={`in sel${v ? " has" : ""}`} value={typeof v === "string" ? v : ""} aria-label={c.name}
                  onChange={(e) => { if (e.target.value === "__add") { const o = addOption(c); if (o) void setCell(r, c, o); } else void setCell(r, c, e.target.value); }}>
            <option value="" />
            {(c.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
            {typeof v === "string" && v && !(c.options ?? []).includes(v) && <option value={v}>{v}</option>}
            {editable && <option value="__add">+ 선택지 더하기…</option>}
          </select>
        );
      case "person":
        return (
          <select {...common} className="in sel" value={v ? String(v) : ""} onChange={(e) => void setCell(r, c, e.target.value)} aria-label={c.name}>
            <option value="" />
            {people.map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
          </select>
        );
      default:
        return (
          <span className="tx">
            <input {...common} className={`in${c.type === "number" ? " num" : ""}${c.type === "title" ? " ttl" : ""}`} key={`${r.id}:${c.id}:${String(v ?? "")}`}
                   defaultValue={v === null || v === undefined ? "" : String(v)} inputMode={c.type === "number" ? "decimal" : undefined} aria-label={c.name}
                   onBlur={(e) => void setCell(r, c, e.target.value)} onKeyDown={(e) => down(e, ri, ci)} />
            {c.type === "url" && typeof v === "string" && /^https?:\/\//i.test(v) && <a href={v} target="_blank" rel="noopener noreferrer" className="go" aria-label="링크 열기">↗</a>}
          </span>
        );
    }
  };

  return (
    <div ref={wrap} className={`dc-dbw${compact ? " compact" : ""}`} onPaste={onPaste}>
      <div className="dc-dbbar">
        <input className="ed-input dc-dbq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="시트에서 찾기" aria-label="시트에서 찾기" />
        {sort && <button type="button" className="dc-chip" onClick={() => setSort(null)}>정렬 · {cols.find((c) => c.id === sort.id)?.name} {sort.dir > 0 ? "↑" : "↓"} ✕</button>}
        <span className="dc-cnt">{view.length === rows.length ? `${rows.length}줄` : `${view.length} / ${rows.length}줄`}</span>
        <span style={{ flex: 1 }} />
        {editable && <>
          <input ref={fileRef} type="file" accept=".csv,.tsv,text/csv" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
          <button type="button" className="ed-btn sm" disabled={busy} onClick={() => fileRef.current?.click()}>CSV 가져오기</button>
        </>}
        <button type="button" className="ed-btn sm" onClick={exportXlsx} disabled={!rows.length}>엑셀</button>
      </div>
      {stale && (
        <div className="dc-conflict" role="alert">
          <span>{stale}</span>
          {onReload && <button type="button" className="ed-btn sm pri" onClick={onReload}>새로 불러오기</button>}
        </div>
      )}
      {editable && !compact && <p className="dc-dbhint">구글 시트 · 엑셀에서 여러 칸을 복사해 시트 위에서 붙여 넣으면 줄이 더해집니다. 첫 줄이 열 이름과 같으면 머리로 봅니다.</p>}
      <div className="dc-dbscroll">
        <table className="dc-db">
          <colgroup>{cols.map((c) => <col key={c.id} style={{ width: c.width ?? 150 }} />)}<col style={{ width: 44 }} /></colgroup>
          <thead>
            <tr>
              {cols.map((c, ci) => (
                <th key={c.id}>
                  <button type="button" className="hd" onClick={() => setMenu(menu === c.id ? null : c.id)} aria-expanded={menu === c.id}>
                    <i>{MARK[c.type]}</i><span>{c.name}</span>{sort?.id === c.id && <em>{sort.dir > 0 ? "↑" : "↓"}</em>}
                  </button>
                  {menu === c.id && (
                    <div className="dc-colmenu" onMouseLeave={() => setMenu(null)} onKeyDown={(e) => { if (e.key === "Escape") setMenu(null); }}>
                      {editable && <input className="ed-input" defaultValue={c.name} maxLength={60} aria-label="열 이름" autoFocus
                                          onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== c.name) patchCol(c.id, { name: n }); }}
                                          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) (e.target as HTMLInputElement).blur(); }} />}
                      {editable && c.type !== "title" && (
                        <label className="ty">종류
                          <select value={c.type} onChange={(e) => patchCol(c.id, { type: e.target.value as ColType })}>
                            {COL_TYPES.filter((t) => t.key !== "title").map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                          </select>
                        </label>
                      )}
                      {editable && c.type === "select" && (
                        <div className="opts">
                          {(c.options ?? []).map((o) => (
                            <span key={o}>{o}<button type="button" aria-label={`${o} 빼기`} onClick={() => patchCol(c.id, { options: (c.options ?? []).filter((x) => x !== o) })}>✕</button></span>
                          ))}
                          <button type="button" className="add" onClick={() => addOption(c)}>+ 선택지</button>
                        </div>
                      )}
                      <div className="acts">
                        <button type="button" onClick={() => { setSort({ id: c.id, dir: 1 }); setMenu(null); }}>오름차순</button>
                        <button type="button" onClick={() => { setSort({ id: c.id, dir: -1 }); setMenu(null); }}>내림차순</button>
                        {editable && ci > 1 && <button type="button" onClick={() => moveCol(c.id, -1)}>← 왼쪽</button>}
                        {editable && ci > 0 && ci < cols.length - 1 && <button type="button" onClick={() => moveCol(c.id, 1)}>오른쪽 →</button>}
                        {editable && c.type !== "title" && <button type="button" className="rm" onClick={() => dropCol(c)}>열 지우기</button>}
                      </div>
                      <small>{colTypeLabel(c.type)} 열</small>
                    </div>
                  )}
                </th>
              ))}
              <th className="plus">{editable && <button type="button" onClick={addCol} aria-label="열 더하기" title="열 더하기">+</button>}</th>
            </tr>
          </thead>
          <tbody>
            {view.map((r, ri) => (
              <tr key={r.id}>
                {cols.map((c, ci) => <td key={c.id} className={`t-${c.type}`}>{cellEditor(r, c, ri, ci)}</td>)}
                <td className="rmc">{editable && <button type="button" aria-label="줄 지우기" title="줄 지우기" onClick={() => void delRow(r)}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {view.length === 0 && <div className="dc-none">{rows.length ? "찾는 줄이 없습니다" : "아직 줄이 없습니다"}</div>}
      </div>
      {editable && <button type="button" className="dc-addrow" onClick={() => void addRow()} disabled={busy}>+ 새 줄</button>}
      {toast}
    </div>
  );
}
