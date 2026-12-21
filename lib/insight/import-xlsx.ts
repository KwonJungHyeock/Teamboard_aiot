// 「운영 분석 필요 자료 요청서」 엑셀 → 운영 분석 설정 · 내부 계정 규칙.
// 양식(시트 이름 · 칸 위치)은 우리가 만든 요청서 그대로다. 예시 줄(「(예시)」로 시작)은 건너뛴다.
import type { XCell, XSheets } from "../files/xlsx-read";

export interface ImportResult {
  settings: Record<string, unknown>;
  internal: { domains: string[]; schools: string[]; names: string[]; prefixes: string[] };
  summary: string[];
  warnings: string[];
}

const str = (v: XCell | undefined) => (v === undefined ? "" : String(v).trim());
const numOr = (v: XCell | undefined): number | null => {
  if (v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,%원\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const isExample = (v: XCell | undefined) => str(v).startsWith("(예시)");
function rows(sh: Record<string, XCell> | undefined, from: number, cols: string[]): Record<string, XCell | undefined>[] {
  if (!sh) return [];
  const max = Math.max(0, ...Object.keys(sh).map((k) => Number(k.replace(/^[A-Z]+/, "")) || 0));
  const out: Record<string, XCell | undefined>[] = [];
  for (let r = from; r <= max; r++) {
    const row: Record<string, XCell | undefined> = { _r: r };
    for (const c of cols) row[c] = sh[`${c}${r}`];
    out.push(row);
  }
  return out;
}

export function importRequestForm(x: XSheets, kits: { id: number; name: string }[], today: string): ImportResult {
  const settings: Record<string, unknown> = {};
  const summary: string[] = [], warnings: string[] = [];
  const need = ["A 가격", "B 비용", "C 콘텐츠연결", "D 목표기준", "E 내부계정"];
  const missing = need.filter((n) => !x[n]);
  if (missing.length === need.length) throw new Error("요청서 양식이 아닙니다 (A 가격 · B 비용 … 시트가 없습니다).");
  if (missing.length) warnings.push(`없는 시트: ${missing.join(", ")}`);

  // ── A 가격 ──
  const A = x["A 가격"];
  if (A) {
    const priceRows: Record<string, unknown>[] = [];
    let fees: { cafe24: number | null; pg: number | null } = { cafe24: null, pg: null };
    for (const r of rows(A, 5, ["A", "B", "C", "D", "E", "F", "G", "H"])) {
      const label = str(r.A);
      if (label === "카페24 판매 수수료율" || label === "결제(PG) 수수료율") {
        const v = numOr(r.C); const pct = v === null ? null : v <= 1 ? v * 100 : v;
        fees = { ...fees, [label.startsWith("카페24") ? "cafe24" : "pg"]: pct };
        continue;
      }
      if (!str(r.B) || isExample(r.B) || !["이용권 플랜", "키트 구매", "기관 계약", "프로모션"].includes(label)) continue;
      const name = str(r.B), days = numOr(r.E);
      const months = name.match(/(\d+)\s*개월/) ? Number(name.match(/(\d+)\s*개월/)![1]) : days ? Math.max(1, Math.round(days / 30)) : 0;
      const capacity = Number(name.match(/학생\s*(\d+)\s*명/)?.[1] ?? 1);
      priceRows.push({ group: label, name, months, capacity, price: numOr(r.C) ?? 0, ratio: numOr(r.G) ?? 1, free: str(r.H) === "예" });
    }
    settings.priceRows = priceRows; settings.fees = fees;
    const paid = priceRows.filter((p) => !p.free && (p.price as number) > 0);
    summary.push(`가격표 ${priceRows.length}줄 (유료 ${paid.length}줄)${fees.cafe24 === null && fees.pg === null ? " · 수수료율 비어 있음" : ""}`);
  }

  // ── B 비용 ──
  const B = x["B 비용"];
  if (B) {
    const fx = numOr(B["L4"]); if (fx) settings.fx = fx;
    const hist: Record<string, Record<string, { amount: number; currency: string }>> = {};
    const groupOf: Record<string, "aws" | "other"> = {};
    for (const r of rows(B, 6, ["A", "B", "C", "D", "E"])) {
      const m = str(r.A), item = str(r.C), amt = numOr(r.D);
      if (!/^\d{4}-\d{2}$/.test(m) || !item || amt === null || isExample(r.C)) continue;
      (hist[m] ??= {})[item] = { amount: amt, currency: str(r.E) === "KRW" ? "KRW" : "USD" };
      groupOf[item] = str(r.B) === "AWS" ? "aws" : "other";
    }
    settings.awsHistory = hist;
    // 매달 나가는 비용 = 이번 달을 뺀 가장 최근 달(다 끝난 달)의 실제 청구
    const thisMonth = today.slice(0, 7);
    const full = Object.keys(hist).filter((m) => m < thisMonth).sort();
    const base = full[full.length - 1];
    if (base) {
      settings.fixed = Object.entries(hist[base]).filter(([, v]) => v.amount > 0)
        .map(([name, v]) => ({ name: `${groupOf[name] === "aws" && !/^aws\b/i.test(name) ? "AWS · " : ""}${name}`, amount: v.amount, currency: v.currency, group: groupOf[name] ?? "other" }));
      const usd = Object.values(hist[base]).filter((v) => v.currency === "USD").reduce((a, v) => a + v.amount, 0);
      summary.push(`매달 비용: ${base} 실제 청구 기준 ${(settings.fixed as unknown[]).length}항목 (USD ${usd.toFixed(2)})`);
    } else warnings.push("다 끝난 달의 비용이 없어 매달 비용을 못 정했습니다.");
  }

  // ── C 콘텐츠연결 ──
  const C = x["C 콘텐츠연결"];
  if (C) {
    const map: Record<string, number[]> = {};
    const norm = (v: string) => v.replace(/\s+/g, "");
    for (const r of rows(C, 6, ["A", "C"])) {
      const proj = str(r.A), kit = str(r.C);
      if (!proj || isExample(r.A)) continue;
      if (kit.startsWith("공통")) { map[proj] = [0]; continue; }
      const k = kits.find((x) => norm(x.name) === norm(kit));
      if (k) map[proj] = [k.id];
      else if (kit && !kit.startsWith("기타")) warnings.push(`「${proj}」 → 「${kit}」 키트를 플랫폼 데이터에서 못 찾았습니다`);
    }
    settings.contentMap = map;
    summary.push(`콘텐츠 연결 ${Object.keys(map).length}개 (공통 ${Object.values(map).filter((v) => v[0] === 0).length})`);
  }

  // ── D 목표기준 ──
  const D = x["D 목표기준"];
  if (D) {
    const t: Record<string, unknown> = {};
    const keyOf: Record<string, string> = { "원가율": "costRatio", "7일 활성 비율": "activeRate", "유료 비율": "paidRate", "평균 활성지수": "avgScore" };
    for (const r of rows(D, 6, ["A", "C", "D", "E", "F"])) {
      const label = str(r.A);
      if (label.startsWith("월 매출 목표")) { t.revenueMonthly = numOr(r.E) ?? numOr(r.C); continue; }
      if (label.startsWith("갱신율")) { const v = numOr(r.E) ?? numOr(r.C); if (v !== null) settings.renewPct = v <= 1 ? v * 100 : v; continue; }
      const k = keyOf[label]; if (!k) continue;
      const g = numOr(r.E) ?? numOr(r.C), b = numOr(r.F) ?? numOr(r.D);
      if (g !== null && b !== null) t[k] = [g, b];
    }
    settings.targets = t;
    summary.push(`목표 기준 ${Object.keys(t).filter((k) => k !== "revenueMonthly").length}개${t.revenueMonthly ? ` · 월 매출 목표 ${Number(t.revenueMonthly).toLocaleString("ko-KR")}원` : " · 월 매출 목표 없음"}`);
  }

  // ── E 내부계정 ──
  const internal = { domains: [] as string[], schools: [] as string[], names: [] as string[], prefixes: [] as string[] };
  const E = x["E 내부계정"];
  if (E) {
    for (const r of rows(E, 6, ["A", "B", "C"])) {
      if (str(r.C) !== "예" || isExample(r.B)) continue;
      const kind = str(r.A), val = str(r.B);
      if (!val) continue;
      if (kind === "이메일 도메인") internal.domains.push(...val.split(/[,\s]+/).map((d) => d.toLowerCase().replace(/^@/, "")).filter((d) => d.includes(".")));
      else if (kind.startsWith("학교")) internal.schools.push(...val.split(/[·,]/).map((s) => s.trim()).filter(Boolean));
      else {
        const pre = val.match(/^([A-Za-z]+)\d+/);
        if (pre) { internal.prefixes.push(pre[1].toLowerCase()); continue; }
        const ko = val.replace(/\(.*\)/, "").trim(), en = val.match(/\(([^)]+)\)/)?.[1]?.trim();
        if (ko) internal.names.push(ko);
        if (en) internal.names.push(en);
      }
    }
    summary.push(`내부 계정 규칙: 도메인 ${internal.domains.length} · 학교 ${internal.schools.length} · 이름 ${internal.names.length} · 앞글자 ${internal.prefixes.length}`);
  }

  // ── F 알림 · G 내려받기 (다음 단계용으로 저장) ──
  const F = x["F 알림"];
  if (F) settings.alerts = rows(F, 6, ["A", "B", "C", "D"]).filter((r) => str(r.A) && !isExample(r.A))
    .map((r) => ({ situation: str(r.A), on: str(r.B) === "예", who: str(r.C), how: str(r.D) }));
  const G = x["G 내려받기"];
  if (G) settings.downloads = rows(G, 6, ["A", "B", "C", "D", "E", "F"]).filter((r) => str(r.A) && !isExample(r.A))
    .map((r) => ({ file: str(r.A), on: str(r.B) === "예", columns: str(r.C), format: str(r.D), fullEmail: str(r.E) === "예", cycle: str(r.F) }));
  if (F || G) summary.push(`알림 ${(settings.alerts as unknown[] | undefined)?.filter((a) => (a as { on: boolean }).on).length ?? 0}개 · 내려받기 ${(settings.downloads as unknown[] | undefined)?.filter((d) => (d as { on: boolean }).on).length ?? 0}개 (다음 단계에서 켭니다)`);
  return { settings, internal, summary, warnings };
}
