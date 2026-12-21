"use client";

// 요청서 엑셀 올리기 — 한 번에. 고르거나 끌어다 놓으면 바로 읽어서 설정 · 내부 계정 규칙에 넣는다(미리 보기 창 없음).
//   내부 계정 규칙은 지금 규칙에 더한다. 끝나면 무엇이 들어갔는지 한 줄로 알려 준다.
import { useRef, useState } from "react";
import { readXlsx } from "@/lib/files/xlsx-read";
import { importRequestForm } from "@/lib/insight/import-xlsx";
import type { PfInternal } from "@/lib/insight/words";
import { api } from "@/components/common/ui";

export function RequestUpload({ kits, internal, onDone, big }: {
  kits: { id: number; name: string }[]; internal: PfInternal; onDone: (summary: string) => void; big?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState("");
  const run = async (f: File) => {
    setBusy(true); setMsg("");
    try {
      const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
      const r = importRequestForm(readXlsx(await f.arrayBuffer()), kits, today);
      await api("/api/ed/platform/insights", { method: "PUT", body: r.settings });
      const u = (a: string[] = [], b: string[] = []) => Array.from(new Set([...a, ...b]));
      await api("/api/ed/platform/internal", { method: "PUT", body: {
        domains: u(internal.domains, r.internal.domains), schools: u(internal.schools, r.internal.schools),
        names: u(internal.names, r.internal.names), prefixes: u(internal.prefixes, r.internal.prefixes) } });
      onDone(`반영했습니다 · ${r.summary.slice(0, 3).join(" · ")}${r.warnings.length ? ` (확인: ${r.warnings[0]})` : ""}`);
    } catch (e) { setMsg(e instanceof Error ? e.message : "올리지 못했습니다"); }
    finally { setBusy(false); }
  };
  return (
    <div className={`ru${big ? " big" : ""}${over ? " over" : ""}`}
         onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
         onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) void run(f); }}>
      <input ref={ref} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(f); }} />
      <button type="button" className="ed-btn sm" disabled={busy} onClick={() => ref.current?.click()}>{busy ? "반영하는 중" : "요청서 엑셀 올리기"}</button>
      {big && <span>가격 · 비용 · 목표 · 내부 계정이 한 번에 들어가요. 파일을 여기로 끌어다 놓아도 됩니다.</span>}
      {msg && <em>{msg}</em>}
    </div>
  );
}
