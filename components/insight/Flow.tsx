"use client";

// 흐름 (/v3/flow, 인사이트 둘째 탭 2026-12-21) — 「이번 주 어디서 새나」.
//   전에 따로 있던 핵심 지표(/v3/pulse) · 분석(/v3/an/*) 두 화면을 하나로 합쳤다. 위에서 아래로:
//   ① 흐름 줄기(최근 4주 가입한 같은 사람들이 어디까지 왔나, lib/insight/flow.ts) — 단계를 누르면 그 구간으로
//   ② 네 구간 탭(유입 · 수업 · 콘텐츠 · 비용·매출) → 고른 구간의 결론 · 숫자 · 그림(an-stages.tsx)
//   ③ 그 구간에 속한 핵심 지표의 근거 · 명단(key-proof.tsx) — 수업: 수업 연 선생님 · 7일 접속 · 시작 안 함 / 비용·매출: 만료 · 1명당 비용
//   주소: ?s=구간 · ?k=핵심 지표(옛 /v3/pulse?k= 는 middleware 가 여기로 넘긴다)
import { useEffect, useMemo, useState } from "react";
import { compute, type CalcInput } from "@/lib/insight/calc";
import { flowModel, type FlowKey } from "@/lib/insight/flow";
import type { WebIn } from "@/lib/insight/analysis";
import type { WebView } from "@/lib/insight/vercel-web";
import { useToast } from "@/components/common/ui";
import { pfGet } from "./pf-cache";
import { Glossary } from "./platform-help";
import { HowTo } from "./how-to";
import { RequestUpload } from "./request-upload";
import { FlowSpine } from "./flow-spine";
import { AnalysisView, type AnRaw } from "./an-stages";
import type { StageKey } from "./an-kit";
import { KEYS, KeyProof, type Key, type KeyIns, type KeyRaw } from "./key-proof";

const STAGES: StageKey[] = ["in", "run", "content", "money"];
/** 구간마다 흐름 줄기에서 진하게 보일 단계 · 단계를 누르면 가는 구간 · 구간 아래 근거 */
const LIT: Record<StageKey, FlowKey[]> = { in: ["signup"], run: ["pass", "class"], content: ["class"], money: ["paid"] };
const GO: Record<FlowKey, StageKey> = { signup: "in", pass: "run", class: "run", paid: "money" };
const PROOF: Record<StageKey, Key[]> = { in: [], run: ["ns", "active7", "before"], content: [], money: ["soon", "cost"] };
const stageOfKey = (k: Key): StageKey => (STAGES.find((s) => PROOF[s].includes(k)) ?? "run");

const DAY = 86_400_000;
const kst = (iso: string) => { const s = new Date(Date.parse(iso) + 9 * 3_600_000).toISOString(); return `${s.slice(5, 7)}.${s.slice(8, 10)} ${s.slice(11, 16)}`; };

export default function Flow() {
  const [raw, setRaw] = useState<(KeyRaw & AnRaw) | null>(null);
  const [ins, setIns] = useState<KeyIns | null>(null);
  const [web, setWeb] = useState<WebIn | null>(null);
  const [err, setErr] = useState("");
  const [stage, setStage] = useState<StageKey>("run");
  const [key, setKey] = useState<Key | null>(null);
  const [toast, show] = useToast();

  const load = async (fresh = true) => {
    try {
      const [r, i] = await Promise.all([pfGet<KeyRaw & AnRaw>("/api/ed/platform", { fresh }), pfGet<KeyIns>("/api/ed/platform/insights", { fresh })]);
      setRaw(r); setIns(i); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  };
  useEffect(() => {
    void load(false);
    pfGet<WebView>("/api/ed/platform/web").then((w) => {
      const f = w.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setWeb(f ? { v7: f.v7?.visitors ?? null, p7: f.p7?.visitors ?? null, refs: f.refs ?? [] } : null);
    }).catch(() => setWeb(null));
    try {
      const q = new URLSearchParams(window.location.search);
      const s = q.get("s"), k = q.get("k") === "s14" ? "ns" : q.get("k");
      if (k && KEYS.includes(k as Key)) { setKey(k as Key); setStage(stageOfKey(k as Key)); }
      else if (s && STAGES.includes(s as StageKey)) setStage(s as StageKey);
    } catch { /* 주소 없음 */ }
  }, []);

  const input = useMemo<CalcInput | null>(() => (raw?.latest && ins ? {
    now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
    internal: raw.internal, prevUserScore: raw.prevScore.u, quality: raw.latest.extra.quality,
    cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings,
  } : null), [raw, ins]);
  const C = useMemo(() => (input ? compute(input) : null), [input]);
  const model = useMemo(() => (input ? flowModel(input) : null), [input]);

  const mark = (s: StageKey, k: Key | null) => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("s", s);
      if (k) u.searchParams.set("k", k); else u.searchParams.delete("k");
      window.history.replaceState(null, "", u);
    } catch { /* 주소 없음 */ }
  };
  const go = (s: StageKey) => { setStage(s); setKey(null); mark(s, null); };
  const pick = (k: Key | null) => { setKey(k); mark(stage, k); };

  const head = <h1 className="ed-h1">흐름</h1>;
  if (err) return <div className="ed-page pf lin">{head}<div className="ed-err">{err}</div></div>;
  if (!raw || !ins) return <div className="ed-page pf lin">{head}<div className="ed-empty">불러오는 중</div></div>;
  if (!raw.latest || !C || !model) return (
    <div className="ed-page pf lin">{head}
      <div className="pf-empty"><b>플랫폼 데이터가 아직 없습니다.</b><p>매일 새벽 4시 플랫폼 수집기가 보내면 나타납니다.</p></div></div>
  );
  const stale = Math.floor((Date.now() - Date.parse(raw.latest.takenAt)) / DAY);

  return (
    <div className="ed-page pf kp in lin an-page">
      <div className="pf-head">
        {head}
        <span className="pf-when">{kst(raw.latest.takenAt)} 기준</span>
        {stale >= 2 && <span className="pf-old" role="status" title="플랫폼 쪽 수집기가 돌고 있는지 확인하세요">{stale}일 지남</span>}
        <span className="pf-sp" />
        <HowTo on="flow" />
        <Glossary />
      </div>
      {ins.admin && !(ins.settings.priceRows ?? []).length && (
        <RequestUpload big kits={raw.kits} internal={raw.internal} onDone={(t) => { show(t); void load(); }} />
      )}

      <FlowSpine model={model} active={LIT[stage]} onNode={(k) => go(GO[k])} hrefOf={(k) => `?s=${GO[k]}`} />

      <AnalysisView stage={stage} raw={raw} ins={ins} web={web} onGo={go}
        proof={PROOF[stage].length ? <KeyProof raw={raw} ins={ins} C={C} keys={PROOF[stage]} sel={key} onPick={pick} /> : null} />
      {toast}
    </div>
  );
}
