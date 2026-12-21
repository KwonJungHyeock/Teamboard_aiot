// 현황 10분 묶음 (0073) — 받기 · 꺼내기. 새벽 묶음(platform.ts ingest)과 따로 둔다: 그쪽 표는 건드리지 않는다.
//   받는 칸은 정해 둔 것만 남긴다(이름 · 이메일 · 연락처 · 결제 수단은 와도 버린다).
//   꺼낼 때는 「오늘(서울) 받은 것이고 6시간 안」일 때만 — 아니면 화면은 새벽 묶음의 어제 하루로 돌아간다.
import { query, queryOne } from "../core/db";
import { PfError } from "./platform";
import { seoulDate } from "./words";
import type { LiveBundle } from "./now";

export const MAX_LIVE_BYTES = 1024 * 1024;
const FRESH = 6 * 3_600_000;
const CAP = { signups: 500, sessions: 1000, payments: 1000 };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown, max: number) => (v === null || v === undefined ? "" : String(v)).slice(0, max);
const when = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const list = (v: unknown, name: keyof typeof CAP): Record<string, unknown>[] => {
  if (!Array.isArray(v)) throw new PfError(`묶음에 ${name} 목록이 없습니다.`);
  if (v.length > CAP[name]) throw new PfError(`${name} 가 너무 많습니다(${CAP[name]}개까지).`, 413);
  return v.map(obj);
};

export function readLive(raw: unknown): LiveBundle {
  const b = obj(raw);
  const takenAt = when(b.takenAt);
  if (!takenAt) throw new PfError("묶음에 수집 시각(takenAt)이 없습니다.");
  if (Date.parse(takenAt) > Date.now() + 10 * 60_000) throw new PfError("수집 시각이 미래입니다. 서버 시계를 확인하세요.");
  return {
    takenAt,
    signups: list(b.signups, "signups").flatMap((s) => {
      const at = when(s.createdAt);
      return at && num(s.id) > 0 ? [{ id: num(s.id), createdAt: at, accountType: str(s.accountType, 40), school: str(s.school, 200) }] : [];
    }),
    sessions: list(b.sessions, "sessions").flatMap((s) => {
      const at = when(s.startedAt);
      return at ? [{ classId: s.classId == null ? null : num(s.classId), className: str(s.className, 200), teacherId: num(s.teacherId), startedAt: at, endedAt: when(s.endedAt) }] : [];
    }),
    payments: list(b.payments, "payments").flatMap((p) => {
      const at = when(p.paidAt);
      return at ? [{ passId: num(p.passId), userId: num(p.userId), amount: Math.max(0, num(p.amount)), paidAt: at, refunded: p.refunded === true }] : [];
    }),
  };
}

/** 저장 — 받은 것보다 오래된 묶음이면 409 */
export async function saveLive(b: LiveBundle) {
  const r = await queryOne<{ taken_at: string }>(
    `INSERT INTO pf_live (id, taken_at, data) VALUES (1, $1, $2)
     ON CONFLICT (id) DO UPDATE SET taken_at = EXCLUDED.taken_at, received_at = now(), data = EXCLUDED.data
       WHERE pf_live.taken_at <= EXCLUDED.taken_at
     RETURNING taken_at::text`, [b.takenAt, JSON.stringify(b)]);
  if (!r) throw new PfError("이미 받은 것보다 오래된 묶음입니다.", 409);
  return { takenAt: b.takenAt, counts: { signups: b.signups.length, sessions: b.sessions.length, payments: b.payments.length } };
}

export async function latestLive(now = Date.now()): Promise<LiveBundle | null> {
  const rows = await query<{ data: LiveBundle }>(`SELECT data FROM pf_live WHERE id = 1`);
  const b = rows[0]?.data;
  if (!b) return null;
  const t = Date.parse(b.takenAt);
  return now - t <= FRESH && seoulDate(t) === seoulDate(now) ? b : null;
}
