"use client";

// 설정 › 고객 데이터(관리자) — 회원 · 요약 화면 머리에 있던 관리 단추를 한곳으로(2026-12-17).
//   데이터 올리기(수집 묶음 파일) · 내부 계정 규칙 · 수집 키 · 요청서 엑셀. 서버가 관리자 · Claude 경유를 다시 막는다.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PfInternal, PfKit, PfUser } from "@/lib/insight/words";
import { api, useToast } from "@/components/common/ui";
import { InternalModal, KeyModal } from "@/components/insight/Platform";
import { RequestUpload } from "@/components/insight/request-upload";

interface Raw { users: PfUser[]; kits: PfKit[]; internal: PfInternal; activityOk?: boolean; key: { prefix: string; createdAt: string; lastUsedAt: string | null } | null }
const n = (v: number) => v.toLocaleString("ko-KR");

export default function CustomerData() {
  const [v, setV] = useState<Raw | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<"key" | "internal" | null>(null);
  const [toast, show] = useToast();
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    try { setV(await api<Raw>("/api/ed/platform")); setErr(""); } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const upload = async (f: File) => {
    show("올리는 중");
    const r = await fetch("/api/ed/platform/ingest", { method: "POST", body: f });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { show(d.error ?? "올리지 못했습니다"); return; }
    show(`받았습니다 · 회원 ${n(d.counts.users)} · 이용권 ${n(d.counts.passes)} · 클래스 ${n(d.counts.classes)}`);
    void load();
  };
  return (
    <section className="ed-sec q" id="data">
      <h2 title="플랫폼(EduinoAI) 고객 데이터 관리 — 관리자만">고객 데이터</h2>
      {err ? <div className="ed-err">{err}</div> : !v ? <div className="ed-empty">불러오는 중</div> : (
        <div className="set-row">
          <input ref={file} type="file" accept=".json,.gz,application/json,application/gzip" hidden
                 onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
          <button type="button" className="ed-btn sm" title="수집기가 만든 묶음 파일(.json · .gz)을 바로 넣기" onClick={() => file.current?.click()}>데이터 올리기</button>
          <button type="button" className="ed-btn sm" title="우리 팀 · 테스트 계정을 회원 숫자에서 빼는 규칙" onClick={() => setOpen("internal")}>내부 계정</button>
          <button type="button" className="ed-btn sm" title="플랫폼 수집기에 넣는 열쇠" onClick={() => setOpen("key")}>수집 키{v.key ? "" : " 만들기"}</button>
          <RequestUpload kits={v.kits} internal={v.internal} onDone={(t) => { show(t); void load(); }} />
        </div>
      )}
      {v && open === "key" && <KeyModal v={v} onClose={() => setOpen(null)} onMade={load} />}
      {v && open === "internal" && <InternalModal v={v} onClose={() => setOpen(null)} onSaved={load} />}
      {toast}
    </section>
  );
}
