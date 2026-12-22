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

/** 카페24 상품 사진(작게) — 없거나 못 불러오면 빈 자리만 */
function Thumb({ src, size }: { src?: string; size: "m" | "s" }) {
  const [bad, setBad] = useState(false);
  return src && !bad
    ? <img className={`by-ph ${size}`} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} />
    : <i className={`by-ph ${size}`} aria-hidden="true" />;
}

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
      {admin && <p title="값은 채팅에 붙이지 말고 Vercel 환경변수에 직접 넣습니다">Vercel 환경변수 CAFE24_MALL_ID · CAFE24_CLIENT_ID · CAFE24_CLIENT_SECRET</p>}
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
      {s.photos === false && admin && <p className="pf-note" title="카페24 개발자센터 앱 권한에 「상품 읽기」를 넣은 뒤 「다시 연결」">상품 사진은 상품 읽기 권한을 받으면 보입니다.</p>}
      {(pick || (!mapped && admin)) && <Pick view={view} onDone={() => { setPick(false); void load(); }} />}
      {!mapped ? <p className="pf-note">{admin ? "K-1 · K-2 · K-3 에 맞는 카페24 상품을 고르면 보입니다." : "관리자가 K-1 · K-2 · K-3 상품을 고르면 보입니다."}</p>
        : <Sales key={range} view={view} range={Number(range)} passes={passes} />}
      {(view.cut || s.cut) && <p className="pf-note">주문이 많아 일부만 보입니다(한 번에 5,000품목 · 한 구간 15,000건까지).</p>}
    </>
  );
}

/** 카페24 주문 상태 → 화면 단계(왼쪽부터 흐름 순서) */
type Stage = "wait" | "prep" | "ship" | "done" | "fixed" | "swap" | "ask" | "refund";
const STAGES: { k: Stage; label: string }[] = [
  { k: "wait", label: "결제 전" }, { k: "prep", label: "배송 준비" }, { k: "ship", label: "배송 중" }, { k: "done", label: "배송 완료" },
  { k: "fixed", label: "구매 확정" }, { k: "swap", label: "교환" }, { k: "ask", label: "취소 · 반품 요청" }, { k: "refund", label: "환불" },
];
const STAGE_LABEL = Object.fromEntries(STAGES.map((x) => [x.k, x.label])) as Record<Stage, string>;
function stageOf(status: string, kind: BuyKind): Stage {
  if (kind === "wait") return "wait";
  if (kind === "refund") return "refund";
  if (/^(C00|R00|R12)$/.test(status)) return "ask";
  if (/^E|^N01$/.test(status)) return "swap";
  if (status === "N30") return "ship";
  if (status === "N40") return "done";
  if (status === "N50") return "fixed";
  return "prep";
}

function Sales({ view, range, passes }: { view: BuyView; range: number; passes: PfPass[] }) {
  const [now] = useState(() => Date.now());
  const [showCo, setShowCo] = useState(false);
  const from = now - range * DAY;
  const S = useMemo(() => {
    const rows = view.rows.filter((r) => Date.parse(r.at) >= from).map((r) => ({ ...r, stage: stageOf(r.status, r.kind) }));
    const label = new Map(view.products.filter((p) => p.productNo !== null).map((p) => [p.productNo!, p.label]));
    const per = view.products.map((p) => {
      const mine = rows.filter((r) => r.productNo === p.productNo);
      const sold = mine.filter((r) => r.kind === "sold"), ref = mine.filter((r) => r.kind === "refund");
      const st = Object.fromEntries(STAGES.map((x) => [x.k, 0])) as Record<Stage, number>;
      for (const r of mine) st[r.stage] += r.qty;
      return {
        label: p.label, no: p.productNo, name: mine[0]?.productName ?? view.known.find((k) => k.productNo === p.productNo)?.name ?? "",
        qty: sold.reduce((a, r) => a + r.qty, 0), amount: sold.reduce((a, r) => a + r.amount, 0),
        refN: ref.reduce((a, r) => a + r.qty, 0), refAmt: ref.reduce((a, r) => a + r.amount, 0), st,
      };
    });
    const tot = { qty: per.reduce((a, p) => a + p.qty, 0), amount: per.reduce((a, p) => a + p.amount, 0), refN: per.reduce((a, p) => a + p.refN, 0), refAmt: per.reduce((a, p) => a + p.refAmt, 0) };
    const reg = passes.filter((p) => p.source === "purchase" && p.grantedAt && Date.parse(p.grantedAt) >= from).length;
    // 같이 산 상품 — 이 기간 K 판매 주문에 함께 담긴 다른 상품
    const kOrders = new Set(rows.filter((r) => r.kind === "sold").map((r) => r.order));
    const coMap = new Map<number, { no: number; name: string; orders: Set<string>; qty: number; amount: number }>();
    for (const c of view.co) {
      if (!kOrders.has(c.order)) continue;
      const g = coMap.get(c.productNo) ?? { no: c.productNo, name: c.productName, orders: new Set<string>(), qty: 0, amount: 0 };
      g.orders.add(c.order); g.qty += c.qty; g.amount += c.amount; coMap.set(c.productNo, g);
    }
    const co = Array.from(coMap.values()).sort((a, b) => b.orders.size - a.orders.size || b.qty - a.qty);
    const withCo = new Set(view.co.filter((c) => kOrders.has(c.order)).map((c) => c.order)).size;
    return { rows, label, per, tot, reg, co, kOrders: kOrders.size, withCo };
  }, [view, from, passes]);
  const [limit, setLimit] = useState(30);
  const [coLimit, setCoLimit] = useState(20);
  return (
    <>
      <p className="by-lead">
        <b>{n(S.tot.qty)}</b><small>개 판매</small>
        <b>{won(S.tot.amount)}</b><small>매출</small>
        <b className={S.tot.refN ? "bad" : ""}>{n(S.tot.refN)}</b><small>개 환불{S.tot.refAmt ? ` · ${won(S.tot.refAmt)}` : ""}</small>
      </p>
      <div className="pf-table">
        <div className="pf-tr hd buy"><span>상품</span><span>판매</span><span>매출</span><span>환불</span><span>주문 단계</span></div>
        {S.per.map((p) => {
          const all = STAGES.reduce((a, x) => a + p.st[x.k], 0);
          // 글은 아직 안 끝난 단계 중 많은 셋만 — 나머지는 막대 · 툴팁으로
          const open = STAGES.filter((x) => p.st[x.k] && x.k !== "done" && x.k !== "fixed").sort((x, y) => p.st[y.k] - p.st[x.k]).slice(0, 3);
          return (
            <div key={p.label} className="pf-tr buy">
              <span className="nm by-nm" title={p.no ? `카페24 상품번호 ${p.no}` : "상품을 고르지 않음"}>
                <Thumb src={p.no ? view.img[p.no] : undefined} size="m" />
                <span><b>{p.label}</b><small>{p.no ? p.name || `상품 ${p.no}` : "고르기 전"}</small></span>
              </span>
              <span>{n(p.qty)}개</span>
              <span>{won(p.amount)}</span>
              <span className={p.refN ? "bad" : ""}>{p.refN ? `${n(p.refN)}개 · ${won(p.refAmt)}` : "없음"}</span>
              <span className="by-st">
                <i className="by-stbar" role="img" aria-label={STAGES.filter((x) => p.st[x.k]).map((x) => `${x.label} ${p.st[x.k]}개`).join(", ") || "주문 없음"}>
                  {all > 0 && STAGES.filter((x) => p.st[x.k]).map((x) => <b key={x.k} className={`s-${x.k}`} style={{ flexGrow: p.st[x.k] }} title={`${x.label} ${p.st[x.k]}개`} />)}
                </i>
                <small>{all === 0 ? "주문 없음" : open.length ? open.map((x) => `${x.label} ${p.st[x.k]}`).join(" · ") : "모두 배송 완료"}</small>
              </span>
            </div>
          );
        })}
      </div>
      <p className="by-keys" aria-hidden="true">{STAGES.map((x) => <span key={x.k}><i className={`s-${x.k}`} />{x.label}</span>)}</p>
      <p className="pf-note" title="카페24에서 산 사람이 플랫폼에 등록한 구매 이용권 수(같은 기간 · 키트 구분 없음). 판매보다 많이 적으면 사고도 등록을 안 한 분이 있다는 뜻">
        같은 기간 플랫폼에 등록된 구매 이용권 {n(S.reg)}건 · 판매 {n(S.tot.qty)}개
      </p>

      <div className="by-co-h">
        <button type="button" className="ed-btn sm" aria-expanded={showCo} onClick={() => setShowCo((x) => !x)}>
          {showCo ? "같이 산 상품 접기" : `같이 산 상품 보기 · ${n(S.co.length)}종`}
        </button>
        {showCo && S.kOrders > 0 && (
          <span className="pf-note" title="추가구성상품도 같은 주문에 따로 담기므로 여기에 함께 나옵니다">
            K 주문 {n(S.kOrders)}건 중 {n(S.withCo)}건({Math.round((S.withCo / S.kOrders) * 100)}%)에 다른 상품이 같이 담김
          </span>
        )}
      </div>
      {showCo && (
        <>
          <div className="pf-table">
            <div className="pf-tr hd byc"><span>같이 산 상품</span><span>주문</span><span>수량</span><span>금액</span></div>
            {S.co.length === 0 && <div className="ed-empty pf-none">이 기간 같이 산 상품이 없습니다</div>}
            {S.co.slice(0, coLimit).map((c) => (
              <div key={c.no} className="pf-tr byc">
                <span className="nm by-nm" title={`카페24 상품번호 ${c.no}`}><Thumb src={view.img[c.no]} size="s" /><span>{c.name || `상품 ${c.no}`}</span></span>
                <span>{n(c.orders.size)}건<small>{Math.round((c.orders.size / Math.max(1, S.kOrders)) * 100)}%</small></span>
                <span>{n(c.qty)}</span><span>{won(c.amount)}</span>
              </div>
            ))}
          </div>
          {S.co.length > coLimit && <button type="button" className="ed-btn sm pf-more" onClick={() => setCoLimit((l) => l + 40)}>{n(S.co.length - coLimit)}종 더 보기</button>}
        </>
      )}

      <h2 className="pf-sec">주문 <small>{n(S.rows.length)}건</small></h2>
      <div className="pf-table">
        <div className="pf-tr hd buyo"><span>날짜</span><span>상품</span><span>수량</span><span>금액</span><span>단계</span><span>주문</span></div>
        {S.rows.length === 0 && <div className="ed-empty pf-none">이 기간 주문이 없습니다</div>}
        {S.rows.slice(0, limit).map((r, i) => (
          <div key={`${r.order}${i}`} className="pf-tr buyo">
            <span className="dt">{md(r.at)}</span><span>{S.label.get(r.productNo) ?? r.productNo}</span><span>{n(r.qty)}</span><span>{won(r.amount)}</span>
            <span className={`by-k ${r.stage}`} title={`카페24 상태 ${r.status}`}>{STAGE_LABEL[r.stage]}</span>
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
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const save = async () => {
    try { await api("/api/ed/cafe24", { method: "PUT", body: v }); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };
  const t = q.trim().toLowerCase();
  const list = view.known.filter((k) => !t || k.name.toLowerCase().includes(t) || String(k.productNo) === t).slice(0, 80);
  const opt = (k: BuyView["known"][number]) => <option key={k.productNo} value={k.productNo}>{k.name || `상품 ${k.productNo}`} · {k.productNo} · {md(k.first)}부터 · {n(k.n)}건</option>;
  return (
    <div className="by-pick">
      <label className="by-find"><b>찾기</b>
        <input type="search" placeholder="상품 이름 · 번호" value={q} onChange={(e) => setQ(e.target.value)} title="최근에 처음 팔린 상품이 위에 있습니다" />
        {t && <small>{n(list.length)}종</small>}
      </label>
      {view.products.map((p) => {
        const cur = view.known.find((k) => String(k.productNo) === v[p.label]);
        return (
          <label key={p.label}><Thumb src={v[p.label] ? view.img[v[p.label]] : undefined} size="s" /><b>{p.label}</b>
            <select value={v[p.label]} onChange={(e) => setV({ ...v, [p.label]: e.target.value })}>
              <option value="">고르지 않음</option>
              {cur && !list.includes(cur) && opt(cur)}
              {list.map(opt)}
            </select>
          </label>
        );
      })}
      <button type="button" className="ed-btn sm pri" onClick={() => void save()}>저장</button>
      {err && <span className="by-bad">{err}</span>}
    </div>
  );
}
