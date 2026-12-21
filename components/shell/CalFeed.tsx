"use client";

// 「달력 앱에 연결」 — 구독 주소(.ics). 계정 메뉴에서 연다(2026-12-17, 홈 머리에서 옮김).
// 주소는 만들 때 한 번만 보인다(서버는 열쇠를 저장하지 않는다). 팀 일정 · 내 기한만, 상담은 담지 않는다.
import { useEffect, useState } from "react";
import { api, Drawer } from "@/components/common/ui";

type St = { connected: boolean; createdAt: string | null; lastUsedAt: string | null };

export default function CalFeed({ onClose, onToast }: { onClose: () => void; onToast: (t: string) => void }) {
  const [st, setSt] = useState<St | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api<St>("/api/ics").then(setSt).catch(() => setSt({ connected: false, createdAt: null, lastUsedAt: null })); }, []);
  const make = async () => {
    if (st?.connected && !window.confirm("새 주소를 만들면 예전 주소로 연결한 달력은 더 이상 새로 받지 못합니다. 만들까요?")) return;
    setBusy(true);
    try { const r = await api<St & { url: string }>("/api/ics", { method: "POST" }); setUrl(r.url); setSt(r); }
    catch (e) { onToast(e instanceof Error ? e.message : "주소를 만들지 못했습니다"); }
    finally { setBusy(false); }
  };
  const cut = async () => {
    if (!window.confirm("연결을 끊을까요? 달력 앱에 이미 받은 일정은 앱에서 구독을 지워야 사라집니다.")) return;
    setBusy(true);
    try { setSt(await api<St>("/api/ics", { method: "DELETE" })); setUrl(null); onToast("달력 연결을 끊었습니다"); }
    catch (e) { onToast(e instanceof Error ? e.message : "끊지 못했습니다"); }
    finally { setBusy(false); }
  };
  const copy = async () => { if (!url) return; try { await navigator.clipboard.writeText(url); onToast("주소를 복사했습니다"); } catch { onToast("복사하지 못했습니다 · 주소를 눌러 복사하세요"); } };
  return (
    <Drawer onClose={onClose} width={420} label="달력 앱에 연결">
      <div className="dh">
        <div style={{ flex: 1, fontSize: 20, fontWeight: 700 }} title="구글 · 아이폰 달력에 팀 일정과 내 업무 기한이 보입니다(몇 시간마다 새로 받음). 고객상담은 담지 않습니다.">달력 앱에 연결</div>
        <button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button>
      </div>
      <div className="db ed-feed">
        <p>구글 · 아이폰 달력에 <strong>팀 일정 · 내 기한</strong>이 보입니다.</p>
        {url ? (
          <>
            <input className="ed-input" readOnly value={url} aria-label="구독 주소" onFocus={(e) => e.currentTarget.select()} />
            <div className="ed-feedb"><button type="button" className="ed-btn sm pri" onClick={() => void copy()}>주소 복사</button></div>
            <small>이 주소는 지금 한 번만 보입니다 — 비밀번호처럼 다루세요.<br />
              구글: 다른 캘린더 ＋ → URL로 추가 · 아이폰: 설정 → 캘린더 → 계정 → 구독 캘린더 추가</small>
          </>
        ) : (
          <small>{!st ? "불러오는 중" : st.connected ? `연결됨${st.lastUsedAt ? " · 달력 앱이 받아 가는 중" : " · 아직 받아 간 적 없음"}` : "아직 연결하지 않았습니다"}</small>
        )}
        <div className="ed-feedb">
          <button type="button" className="ed-btn sm" disabled={busy || !st} onClick={() => void make()}>{st?.connected ? "새 주소 만들기" : "주소 만들기"}</button>
          {st?.connected && <button type="button" className="ed-btn sm gh red" disabled={busy} onClick={() => void cut()}>연결 끊기</button>}
        </div>
      </div>
    </Drawer>
  );
}
