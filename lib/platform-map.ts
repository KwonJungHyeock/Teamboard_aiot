// 요약 「제품별 수업 활성」 · 「지역별 수업」 — 수업(class)의 키트 · 학교 이름에서 센다(내부 계정 교사 수업은 뺌).
//   활성 지수 = 최근 7일 수업 ÷ 평소 한 주(30일 수업 ÷ 4.3) × 100 → 100 이면 평소만큼, 150 이면 평소보다 1.5배
//   둘은 서로 거른다: 제품을 고르면 지역이 그 제품만, 지역을 고르면 제품이 그 지역만.
import { REGIONS, regionOf, type Region } from "./kr-region";
import { passLive, passState, type PfClass, type PfKit, type PfPass } from "./platform-words";

export interface KitStat { id: number; name: string; s7: number; s14: number; s30: number; weeks: number[]; classes7: number; teachers: number; holders: number; index: number }
export interface RegionStat { region: Region; s7: number; s30: number; classes7: number; schools: number; members: number }
/** unknownList — 지역을 못 읽은 수업 학교(제품 고름과 상관없이 전체), 30일 수업 많은 순. 관리자가 지역을 정하는 데 쓴다 */
export interface MapModel { kits: KitStat[]; regions: RegionStat[]; unknownSchools: number; knownSchools: number; unknownList: { school: string; s30: number; classes: number }[] }

const WEEK_SHARE = 30 / 7;
export const activityIndex = (s7: number, s30: number) => (s30 > 0 ? Math.round((s7 / Math.max(1, s30 / WEEK_SHARE)) * 100) : s7 > 0 ? 200 : 0);

/** 최근 4주 수업(오래된 주 → 이번 주). 수집은 7 · 14 · 30일 합만 주므로 3 · 4주 전은 15~30일 합을 날 수로 나눠 어림 */
export function weeksOf(s7: number, s14: number, s30: number): number[] {
  const w2 = Math.max(0, s14 - s7), old = Math.max(0, s30 - s14) * (7 / 16);
  return [Math.round(old), Math.round(old), w2, s7];
}

export function mapModel(o: {
  classes: PfClass[]; kits: PfKit[]; passes: PfPass[]; memberSchools: string[]; customerIds: Set<number>; now: number;
  focusKit?: number | null; focusRegion?: Region | null; overrides?: Record<string, string>;
}): MapModel {
  const reg = new Map<string, Region | null>();
  const R = (school: string) => { if (!reg.has(school)) reg.set(school, regionOf(school, o.overrides)); return reg.get(school)!; };
  const live = o.classes.filter((c) => !c.archivedAt && o.customerIds.has(c.teacherId));

  // 제품 — 지역을 골랐으면 그 지역 수업만
  const inRegion = o.focusRegion ? live.filter((c) => R(c.school) === o.focusRegion) : live;
  const holders = new Map<number, Set<number>>();
  for (const p of o.passes) if (o.customerIds.has(p.userId) && passLive(passState(p, o.now))) holders.set(p.kitId, (holders.get(p.kitId) ?? new Set()).add(p.userId));
  const kits: KitStat[] = o.kits.map((k) => {
    const cs = inRegion.filter((c) => c.kitId === k.id);
    const s7 = cs.reduce((a, c) => a + c.s7, 0), s14 = cs.reduce((a, c) => a + c.s14, 0), s30 = cs.reduce((a, c) => a + c.s30, 0);
    return {
      id: k.id, name: k.name, s7, s14, s30, weeks: weeksOf(s7, s14, s30), classes7: cs.filter((c) => c.s7 > 0).length,
      teachers: new Set(cs.filter((c) => c.s30 > 0).map((c) => c.teacherId)).size,
      holders: o.focusRegion ? 0 : holders.get(k.id)?.size ?? 0, index: activityIndex(s7, s30),
    };
  }).filter((k) => k.s30 > 0 || k.holders > 0).sort((a, b) => b.s30 - a.s30 || b.holders - a.holders);

  // 지역 — 제품을 골랐으면 그 제품 수업만
  const ofKit = o.focusKit ? live.filter((c) => c.kitId === o.focusKit) : live;
  const by = new Map<Region, RegionStat>(REGIONS.map((r) => [r, { region: r, s7: 0, s30: 0, classes7: 0, schools: 0, members: 0 }]));
  const schoolSeen = new Map<Region, Set<string>>();
  const known = new Set<string>(), unknown = new Set<string>();
  for (const c of ofKit) {
    const r = R(c.school); const nm = c.school.trim();
    if (!r) { if (nm && c.s30 > 0) unknown.add(nm); continue; }
    const x = by.get(r)!; x.s7 += c.s7; x.s30 += c.s30; if (c.s7 > 0) x.classes7++;
    if (c.s30 > 0 && nm) { known.add(nm); const s = schoolSeen.get(r) ?? new Set(); s.add(nm); schoolSeen.set(r, s); }
  }
  schoolSeen.forEach((s, r) => { by.get(r)!.schools = s.size; });
  if (!o.focusKit) for (const sc of o.memberSchools) { const r = R(sc); if (r) by.get(r)!.members++; }
  const ul = new Map<string, { school: string; s30: number; classes: number }>();
  for (const c of live) {
    const nm = c.school.trim();
    if (!nm || R(c.school)) continue;
    const x = ul.get(nm) ?? { school: nm, s30: 0, classes: 0 }; x.s30 += c.s30; x.classes++; ul.set(nm, x);
  }
  const unknownList = Array.from(ul.values()).sort((a, b) => b.s30 - a.s30 || b.classes - a.classes);
  return { kits, regions: Array.from(by.values()), unknownSchools: unknown.size, knownSchools: known.size, unknownList };
}

/** 제품 이름은 「시리즈, 제품(코드)」 꼴이 많아 그림에는 제품 부분만 — 전체 이름은 툴팁으로 */
export const shortKit = (n: string) => {
  const t = n.replace(/\s*\([^)]*\)\s*/g, " ").trim().split(/,\s*/).pop() || n;
  return t.length > 14 ? `${t.slice(0, 13)}…` : t;
};
