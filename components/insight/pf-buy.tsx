"use client";

// 전체 데이터 › 구매 — K-1 · K-2 · K-3 카페24 판매 · 환불을 따로 본다 (2026-12-22)
//   서버: /api/ed/cafe24 (lib/insight/cafe24.ts). 주문자 정보는 받지 않는다 — 주문번호도 가린 값 앞 6자만.
//   매출 「비용」 표(플랫폼 이용권 기록)는 그대로 두고 여기서 나란히 본다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, Seg } from "@/components/common/ui";
import type { BuyKind, BuyView, C24Code, Cafe24Status } from "@/lib/insight/cafe24";
import type { PfPass } from "@/lib/insight/words";

type Range = "30" | "90" | "365";
const DAY = 86_400_000;
const KIND: Record<BuyKind, string> = { sold: "판매", refund: "환불", wait: "결제 전" };
const n = (v: number) => v.toLocaleString("ko-KR");
const won = (v: number) => `${n(Math.round(v))}원`;
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString();
const md = (iso: string | null) => (iso ? `${kst(iso).slice(5, 7)}.${kst(iso).slice(8, 10)}` : "없음");
const mdhm = (iso: string) => `${md(iso)} ${kst(iso).slice(11, 16)}`;
/** 주소의 ?cafe24= 는 코드만 — 문구는 이 표에서(lib/insight/cafe24.ts C24_NOTE 와 같은 말) */
const NOTE: Record<C24Code, string> = {
  ok: "카페24를 연결했습니다. 「새로 받기」를 누르세요.", state: "연결 확인값이 맞지 않습니다. 다시 눌러 주세요.",
  mall: "다른 쇼핑몰에서 온 승인입니다.", scope: "주문 읽기 권한이 승인되지 않았습니다.",
  token: "카페24가 토큰을 주지 않았습니다. 다시 연결해 주세요.", admin: "카페24 연결은 관리자가 합니다.",
  env: "카페24 환경변수가 아직 없습니다.", fail: "연결하지 못했습니다. 다시 눌러 주세요.",
};

export default function Buy({ passes, admin }: { passes: PfPass[]; admin: boolean }) {
  const [d, setD] = useState<{ status: Cafe24Status; view: BuyView | null } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [range, setRange] = useState<Range>("90");
  const [pick, setPick] = useState(false);
  const load = useCallback(() => api<{ status: Cafe24Status; view: BuyView | null }>("/api/ed/cafe24").then((x) => { setD(x); setErr(""); }).catch((e) => setErr(e instanceof Error ? e.message : "불러오지 못했습니다")), []);
  useEffect(() => {
    void load();
    const q = new URLSearchParams(window.location.search).get("cafe24");
    if (q) setNote(NOTE[q as C24Code] ?? NOTE.fail);
  }, [load]);
  const sync = async () => {
    setBusy(true); setNote("");
    try {
      // 한 번에 30초까지 — 남았으면 이어 부른다(첫 연결 1년치)
      let total = 0;
      for (let i = 0; i < 20; i++) {
        const r = await api<{ items: number; more: boolean }>("/api/ed/cafe24/sync", { method: "POST" });
        total += r.items;
        if (!r.more) break;
        setNote(`받는 중 · 품목 ${n(total)}개`);
      }
      setNote(`품목 ${n(total)}개를 받았습니다.`); await load();
    }
    catch (e) { setNote(e instanceof Error ? e.message : "받지 못했습니다"); }
    finally { setBusy(false); }
  };

  if (err) return <div className="ed-err">{err}</div>;
  if (!d) return <div className="ed-empty">불러오는 중</div>;
  const { status: s, view } = d;
  if (!s.ready) return (
    <div className="by-wait">
      <b>카페24 연결 준비 중</b>
      {admin && <p title="값은 채팅에 붙이지 말고 Vercel 환경변수에 직접 넣습니다">Vercel 환경변수 CAFE24_MALL_ID · CAFE24_CLIENT_ID · CAFE24_CLIENT_SECRET · CAFE24_TOKEN_KEY</p>}
    </div>
  );
  if (!s.connected) return (
    <div className="by-wait">
      <b>{s.broken ? "카페24 연결이 끊겼습니다" : s.refreshExp ? "카페24 연결이 끝났습니다" : "카페24가 아직 연결되지 않았습니다"}</b>
      {s.canConnect ? <a className="ed-btn sm pri" href="/api/ed/cafe24/connect">카페24 연결</a> : <p>관리자가 연결하면 보입니다.</p>}
      {note && <p className="pf-note" role="status">{note}</p>}
    </div>
  );
  if (!view) return <div className="by-wait"><b>구매 숫자는 팀원이 봅니다.</b></div>;
  const mapped = view.products.some((p) => p.productNo !== null);
  return (
    <>
      <div className="by-bar">
        <Seg<Range> value={range} onChange={setRange} options={[{ v: "30", label: "30일" }, { v: "90", label: "90일" }, { v: "365", label: "1년" }]} />
        <span className="pf-sp" />
        <span className="pf-when" title={`연결은 ${md(s.refreshExp)}까지(2주 동안 안 쓰면 끝남, 받을 때마다 늘어남)`}>{s.lastSync ? `${mdhm(s.lastSync)} 받음` : "아직 안 받음"}</span>
        <button type="button" className="ed-btn sm" onClick={() => void sync()} disabled={busy}>{busy ? "받는 중" : s.syncing ? "이어 받기" : "새로 받기"}</button>
        {admin && <button type="button" className="ed-btn sm gh" onClick={() => setPick((p) => !p)}>상품 고르기</button>}
        {s.canConnect && <a className="ed-btn sm gh" href="/api/ed/cafe24/connect" title="연결이 이상할 때 카페24 승인을 다시 받습니다">다시 연결</a>}
      </div>
      {note && <p className="pf-note" role="status">{note}</p>}
      {s.lastError && <p className="pf-note by-bad" role="status">{s.lastError}</p>}
      {(pick || (!mapped && admin)) && <Pick view={view} onDone={() => { setPick(false); void load(); }} />}
      {!mapped ? <p className="pf-note">{admin ? "K-1 · K-2 · K-3 에 맞는 카페24 상품을 고르면 보입니다." : "관리자가 K-1 · K-2 · K-3 상품을 고르면 보입니다."}</p>
        : <Sales key={range} view={view} range={Number(range)} passes={passes} />}
      {(view.cut || s.cut) && <p className="pf-note">주문이 많아 일부만 보입니다(한 번에 5,000품목 · 한 구간 15,000건까지).</p>}
    </>
  );
}

function Sales({ view, range, passes }: { view: BuyView; range: number; passes: PfPass[] }) {
  const [now] = useState(() => Date.now());
  const from = now - range * DAY;
  const S = useMemo(() => {
    const rows = view.rows.filter((r) => Date.parse(r.at) >= from);
    const label = new Map(view.products.filter((p) => p.productNo !== null).map((p) => [p.productNo!, p.label]));
    // 달별 판매 수량(최근 12달) — 기간과 상관없이 흐름을 본다
    const months = Array.from({ length: 12 }, (_, i) => { const t = new Date(now + 9 * 3_600_000); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() - 11 + i); return t.toISOString().slice(0, 7); });
    const per = view.products.map((p) => {
      const mine = rows.filter((r) => r.productNo === p.productNo);
      const sold = mine.filter((r) => r.kind === "sold"), ref = mine.filter((r) => r.kind === "refund");
      const byM = new Map<string, number>();
      for (const r of view.rows) if (r.productNo === p.productNo && r.kind === "sold") { const m = kst(r.at).slice(0, 7); byM.set(m, (byM.get(m) ?? 0) + r.qty); }
      return {
        label: p.label, no: p.productNo, name: mine[0]?.productName ?? view.known.find((k) => k.productNo === p.productNo)?.name ?? "",
        qty: sold.reduce((a, r) => a + r.qty, 0), amount: sold.reduce((a, r) => a + r.amount, 0),
        refN: ref.reduce((a, r) => a + r.qty, 0), refAmt: ref.reduce((a, r) => a + r.amount, 0),
        wait: mine.filter((r) => r.kind === "wait").length, months: months.map((m) => ({ m, v: byM.get(m) ?? 0 })),
      };
    });
    const tot = { qty: per.reduce((a, p) => a + p.qty, 0), amount: per.reduce((a, p) => a + p.amount, 0), refN: per.reduce((a, p) => a + p.refN, 0), refAmt: per.reduce((a, p) => a + p.refAmt, 0) };
    const reg = passes.filter((p) => p.source === "purchase" && p.grantedAt && Date.parse(p.grantedAt) >= from).length;
    return { rows, label, per, tot, reg };
  }, [view, from, now, passes]);
  const [limit, setLimit] = useState(30);
  const max = Math.max(1, ...S.per.flatMap((p) => p.months.map((m) => m.v)));
  return (
    <>
      <p className="by-lead">
        <b>{n(S.tot.qty)}</b><small>개 판매</small>
        <b>{won(S.tot.amount)}</b><small>매출</small>
        <b className={S.tot.refN ? "bad" : ""}>{n(S.tot.refN)}</b><small>개 환불{S.tot.refAmt ? ` · ${won(S.tot.refAmt)}` : ""}</small>
      </p>
      <div className="pf-table">
        <div className="pf-tr hd buy"><span>상품</span><span>판매</span><span>매출</span><span>환불</span><span>최근 12달</span></div>
        {S.per.map((p) => (
          <div key={p.label} className="pf-tr buy">
            <span className="nm" title={p.no ? `카페24 상품번호 ${p.no}` : "상품을 고르지 않음"}><b>{p.label}</b><small>{p.no ? p.name || `상품 ${p.no}` : "고르기 전"}</small></span>
            <span>{n(p.qty)}개{p.wait ? <small title="주문은 했지만 아직 결제 전(무통장 입금 대기 등)">결제 전 {p.wait}건</small> : null}</span>
            <span>{won(p.amount)}</span>
            <span className={p.refN ? "bad" : ""}>{p.refN ? `${n(p.refN)}개 · ${won(p.refAmt)}` : "없음"}</span>
            <span className="by-spark" role="img" aria-label={p.months.map((m) => `${m.m} ${m.v}개`).join(", ")}>
              {p.months.map((m) => <i key={m.m} title={`${m.m.replace("-", ".")} · ${m.v}개`} style={{ height: `${Math.max(6, (m.v / max) * 100)}%` }} className={m.v ? "" : "z"} />)}
            </span>
          </div>
        ))}
      </div>
      <p className="pf-note" title="카페24에서 산 사람이 플랫폼에 등록한 구매 이용권 수(같은 기간 · 키트 구분 없음). 판매보다 많이 적으면 사고도 등록을 안 한 분이 있다는 뜻">
        같은 기간 플랫폼에 등록된 구매 이용권 {n(S.reg)}건 · 판매 {n(S.tot.qty)}개
      </p>
      <h2 className="pf-sec">주문 <small>{n(S.rows.length)}건</small></h2>
      <div className="pf-table">
        <div className="pf-tr hd buyo"><span>날짜</span><span>상품</span><span>수량</span><span>금액</span><span>상태</span><span>주문</span></div>
        {S.rows.length === 0 && <div className="ed-empty pf-none">이 기간 주문이 없습니다</div>}
        {S.rows.slice(0, limit).map((r, i) => (
          <div key={`${r.order}${i}`} className="pf-tr buyo">
            <span className="dt">{md(r.at)}</span><span>{S.label.get(r.productNo) ?? r.productNo}</span><span>{n(r.qty)}</span><span>{won(r.amount)}</span>
            <span className={`by-k ${r.kind}`} title={`카페24 상태 ${r.status}`}>{KIND[r.kind]}</span>
            <span className="by-id" title="주문번호를 가린 값 · 같은 값이면 같은 주문">{r.order}</span>
          </div>
        ))}
      </div>
      {S.rows.length > limit && <button type="button" className="ed-btn sm pf-more" onClick={() => setLimit((l) => l + 60)}>{n(S.rows.length - limit)}건 더 보기</button>}
    </>
  );
}

function Pick({ view, onDone }: { view: BuyView; onDone: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(view.products.map((p) => [p.label, p.productNo ? String(p.productNo) : ""])));
  const [err, setErr] = useState("");
  const save = async () => {
    try { await api("/api/ed/cafe24", { method: "PUT", body: v }); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };
  return (
    <div className="by-pick">
      {view.products.map((p) => (
        <label key={p.label}><b>{p.label}</b>
          <input inputMode="numeric" list="by-known" placeholder="카페24 상품번호" value={v[p.label]} onChange={(e) => setV({ ...v, [p.label]: e.target.value.replace(/\D/g, "") })} />
        </label>
      ))}
      <datalist id="by-known">{view.known.map((k) => <option key={k.productNo} value={k.productNo}>{k.name || `상품 ${k.productNo}`} · {n(k.n)}건</option>)}</datalist>
      <button type="button" className="ed-btn sm pri" onClick={() => void save()}>저장</button>
      {err && <span className="by-bad">{err}</span>}
    </div>
  );
}
