"use client";

// 학교 지역 정하기 (관리자) — 이름으로 시도를 못 읽은 학교만 줄로 놓고, 시도를 고르면 바로 저장된다.
//   이미 정한 학교도 아래에 있어 바꾸거나 「이름으로」(지움)로 되돌린다. 숫자는 30일 수업.
import { useState } from "react";
import { REGIONS, type Region } from "@/lib/insight/kr-region";
import { api, Modal } from "@/components/common/ui";

export function RegionFix({ unknown, regions, onClose, onSaved, onErr }: {
  unknown: { school: string; s30: number; classes: number }[];
  regions: Record<string, Region>;
  onClose: () => void; onSaved: (r: Record<string, Region>) => void; onErr: (m: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const set = async (school: string, region: string) => {
    setBusy(school);
    try { const r = await api<{ regions: Record<string, Region> }>("/api/ed/platform/regions", { method: "PUT", body: { school, region: region || null } }); onSaved(r.regions); }
    catch (e) { onErr(e instanceof Error ? e.message : "저장하지 못했습니다"); }
    finally { setBusy(null); }
  };
  const done = Object.keys(regions).sort((a, b) => a.localeCompare(b, "ko"));
  const Pick = ({ school, value }: { school: string; value: string }) => (
    <select className="ed-input sm" value={value} disabled={busy === school} aria-label={`${school} 지역`} onChange={(e) => void set(school, e.target.value)}>
      <option value="">{value ? "이름으로" : "모름"}</option>
      {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
    </select>
  );
  return (
    <Modal onClose={onClose} label="학교 지역" width={520}>
      <div className="rf">
        <h2 title="학교 이름으로 시도를 못 읽은 곳만 — 고르면 바로 저장">학교 지역 <small>모름 {unknown.length}곳</small></h2>
        {unknown.length === 0 ? <p className="rf-empty">모르는 학교 없음</p> : (
          <ul className="rf-list">
            {unknown.map((u) => (
              <li key={u.school}><b>{u.school}</b><span className="n">{u.s30}회</span><Pick school={u.school} value="" /></li>
            ))}
          </ul>
        )}
        {done.length > 0 && <>
          <h3>정한 학교 <small>{done.length}곳</small></h3>
          <ul className="rf-list">
            {done.map((s) => <li key={s}><b>{s}</b><span className="n" /><Pick school={s} value={regions[s]} /></li>)}
          </ul>
        </>}
        <p className="rf-foot"><button type="button" className="ed-btn" onClick={onClose}>닫기</button></p>
      </div>
    </Modal>
  );
}
