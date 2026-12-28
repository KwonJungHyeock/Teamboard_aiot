// 세션/인증 — 메일플러그 SSO 방식 확정 전까지 이메일+비밀번호 (PRD 16장 열린 질문).
// 세션은 HMAC 서명 쿠키. 비밀키는 AUTH_SECRET.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { queryUnmigrated } from "./db";
import { hasLead, isAdmin, type Role, type SessionUser } from "./types";

export const SESSION_COOKIE = "tb_session";
export const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7일 — 쓰는 동안은 자동으로 늘어난다(renewSessionToken)
/** 늘려도 여기까지 — 로그인한 때부터 30일이 지나면 다시 로그인한다 */
export const SESSION_MAX_SEC = 60 * 60 * 24 * 30;
/** 쿠키 옵션 — 로그인 · 연장 · 비밀번호 변경이 같은 값을 쓴다 */
export const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_TTL_SEC,
};

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET 환경변수가 설정되지 않았습니다.");
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

/**
 * `account.admin_grant` 를 **컬럼이 아직 없어도 던지지 않게** 읽는다 (039 §A).
 *
 * 0031 때 마이그레이션 하나가 실패하자 팀 전원이 로그인조차 못 했다. 그래서
 * 로그인·라이브 세션 조회에 §5 예외를 뒀다(`queryUnmigrated`). 그런데 그 조회에
 * `ac.admin_grant` 를 그냥 적으면 **0034 가 안 끝난 순간 로그인이 다시 죽는다** —
 * 예외를 뚫어 놓고 그 옆에 같은 구멍을 내는 셈이다.
 *
 * `to_jsonb(행) ->> '이름'` 은 그 키가 없으면 NULL 을 낸다. 던지지 않는다.
 * 컬럼이 없다 → NULL → **권한 없음**으로 읽힌다. 없는 값을 권한 있음으로
 * 읽는 쪽이 훨씬 나쁘므로 이 방향이 맞다.
 */
// 052 §A 에서 「팀 현황」도 이 칸을 읽는다. 사본을 뜨면 한쪽만 고쳐져서
// 0034 안 된 환경에서 그 화면만 500 이 난다 — 그래서 내보낸다.
// 별칭은 `ac` = account 다(여기 쿼리들과 같게 맞춰 쓸 것).
export const ADMIN_GRANT_SQL = `(to_jsonb(ac) ->> 'admin_grant')::boolean AS admin_grant`;

/**
 * `authAt` — 처음 로그인한 때(초). 연장해도 그대로 따라가서 최대 수명(`SESSION_MAX_SEC`)을 센다.
 * 없으면 지금이다(새 로그인).
 */
export function createSessionToken(user: SessionUser, authAt?: number): string {
  const now = Math.floor(Date.now() / 1000);
  const at = authAt ?? now;
  const exp = Math.min(now + SESSION_TTL_SEC, at + SESSION_MAX_SEC);
  const payload = Buffer.from(JSON.stringify({ ...user, auth_at: at, exp })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** 서명을 확인한 토큰 본문. 서명이 틀리면 `null`. 만료는 여기서 보지 않는다 */
function signedPayload(token: string): Record<string, unknown> | null {
  const dot = token.lastIndexOf(".");
  if (dot < 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

/**
 * 쓰는 동안 세션을 늘린다(2026-12 점검 「로그인 만료」). 새 토큰을 내거나, 늘릴 때가 아니면 `null`.
 *
 *   · 서명이 맞고 아직 살아 있는 토큰만 — 만료된 것은 다시 로그인해야 한다
 *   · Claude 를 거친 세션(`via`)은 늘리지 않는다
 *   · 처음 로그인한 때부터 `SESSION_MAX_SEC` 를 넘지 않는다
 *   · 발급 뒤 12시간이 안 지났으면 그대로 둔다(쿠키를 매번 갈지 않는다)
 * 계정이 살아 있는지는 부르는 쪽이 `getLiveSession()` 으로 먼저 본다.
 */
export function renewSessionToken(token: string, live: SessionUser): string | null {
  const data = signedPayload(token);
  const now = Math.floor(Date.now() / 1000);
  if (!data || typeof data.exp !== "number" || data.exp < now || data.via) return null;
  const authAt = typeof data.auth_at === "number" ? data.auth_at : data.exp - SESSION_TTL_SEC;
  if (now - authAt >= SESSION_MAX_SEC) return null;
  if (data.exp - now > SESSION_TTL_SEC - 12 * 3600) return null;
  if (Math.min(now + SESSION_TTL_SEC, authAt + SESSION_MAX_SEC) <= data.exp) return null;
  return createSessionToken({ id: live.id, email: live.email, name: live.name, role: live.role, adminGrant: live.adminGrant }, authAt);
}

/**
 * 세션이 왜 없는가 — 로그인 화면이 다른 말을 하게(「로그인이 만료되었습니다」 vs 「비활성화된 계정」).
 * 서명이 맞고 아직 살아 있는 토큰인데 세션이 없다면 계정이 꺼진 것이다.
 */
export function sessionProblem(token: string | undefined): "expired" | "inactive" {
  if (!token) return "expired";
  const data = signedPayload(token);
  if (!data || typeof data.exp !== "number" || data.exp < Math.floor(Date.now() / 1000)) return "expired";
  return "inactive";
}

/** 토큰에 적힌 「처음 로그인한 때」(초). 서명이 틀리거나 칸이 없으면 0 */
function tokenAuthAt(token: string): number {
  const data = signedPayload(token);
  return data && typeof data.auth_at === "number" ? data.auth_at : 0;
}

export function verifySessionToken(token: string): SessionUser | null {
  const data = signedPayload(token);
  if (!data) return null;
  try {
    if (typeof data.exp !== "number" || data.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: data.id as number, email: data.email as string, name: data.name as string, role: data.role as Role,
      // 039 이전에 발급된 쿠키에는 이 칸이 없다. **없으면 권한 없음이다.**
      adminGrant: data.adminGrant === true,
      ...(data.via === "claude" ? { via: "claude" as const } : {}),
    };
  } catch {
    return null;
  }
}

export function getSession(): SessionUser | null {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/**
 * 라이브 세션 해석 (Phase 9) — 토큰 서명 검증 후 actor를 조회해 실시간 상태를 반영한다.
 * 한 번의 조회로 is_active·role·must_change_pw를 함께 가져와 추가 쿼리를 만들지 않는다.
 * 비활성 계정이면 세션을 무효(null)로 처리하고 activity_log(warn)에 기록한다.
 * `getSession` 은 서명만 본다(파일 주소 등). API 의 문은 `requireSession` 이다.
 */
export interface LiveSession {
  user: SessionUser;
  mustChangePassword: boolean;
}

/**
 * 한 요청 안에서는 **한 번만** 읽는다(2026-12-21 렉) — 화면 하나를 열 때 뿌리(layout)와 화면(page)이
 * 둘 다 부르는데, 둘 다 DB 를 읽으면 미국 동부 함수 → DB 왕복이 한 번 더 붙었다.
 * React `cache` 는 서버 컴포넌트 렌더 한 번 안에서만 기억한다 — 요청이 다르면 다시 읽는다.
 */
export const getLiveSession: () => Promise<LiveSession | null> =
  typeof cache === "function" ? cache(loadLiveSession) : loadLiveSession;

/**
 * 계정의 지금 상태 — 꺼졌는가 · 직책 · 관리자 권한 · 비밀번호를 바꾼 때(2026-12-28 전체 점검).
 * `pw_changed_at`(0078)도 `admin_grant` 처럼 **칸이 없어도 던지지 않게** 읽는다 — 없으면 NULL = 「바꾼 적 없음」.
 */
interface AccountNow { active: boolean; name: string; role: Role; mustChange: boolean; adminGrant: boolean; pwAt: number }
/** API 는 이만큼만 기억한다 — 한 화면이 API 를 여럿 부를 때 DB 왕복을 한 번으로. 끈 계정은 길어야 이 시간 뒤에 막힌다 */
const NOW_TTL_MS = 20_000;
const nowSeen = new Map<number, { at: number; v: AccountNow | null }>();

async function accountNow(id: number, fresh: boolean): Promise<AccountNow | null> {
  const hit = nowSeen.get(id);
  if (!fresh && hit && Date.now() - hit.at < NOW_TTL_MS) return hit.v;
  // 여기도 연다(`queryUnmigrated`). 로그인만 되고 그다음 요청이 전부 막히면 로그인이 열린 값을 못 한다.
  const row = await queryUnmigrated<{
    is_active: boolean; display_name: string; role: Role; must_change_pw: boolean; admin_grant: boolean | null; pw_at: string | null;
  }>(
    `SELECT a.is_active, a.display_name, ac.role, ac.must_change_pw, ${ADMIN_GRANT_SQL},
            floor(extract(epoch FROM (to_jsonb(ac) ->> 'pw_changed_at')::timestamptz))::text AS pw_at
     FROM actor a JOIN account ac ON ac.actor_id = a.id
     WHERE a.id = $1 AND a.type = 'human'`,
    [id]
  );
  const v = row ? { active: row.is_active, name: row.display_name, role: row.role, mustChange: row.must_change_pw,
    adminGrant: row.admin_grant === true, pwAt: Number(row.pw_at ?? 0) || 0 } : null;
  if (nowSeen.size > 500) nowSeen.clear();
  nowSeen.set(id, { at: Date.now(), v });
  return v;
}

/** 비밀번호를 바꾼 **뒤에** 로그인한 토큰인가 — 바꾸기 전에 로그인한 다른 기기는 여기서 끊긴다 */
const afterPwChange = (token: string, now: AccountNow) => now.pwAt === 0 || tokenAuthAt(token) >= now.pwAt;

async function loadLiveSession(): Promise<LiveSession | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const tokenUser = verifySessionToken(token);
  if (!tokenUser) return null;

  const now = await accountNow(tokenUser.id, true);
  if (!now || !now.active) {
    // 순환 참조 방지를 위해 동적 import
    // 기록은 best-effort 다. 이 로그를 못 남긴다고 **차단을 못 하면 안 된다** —
    // 게다가 마이그레이션이 깨진 상태에서는 이 쓰기 자체가 던진다(B-29 §5).
    try {
      const { logActivity } = await import("../activity");
      await logActivity({
        userId: null,
        message: `비활성/삭제 계정 세션 접근 차단 — actor#${tokenUser.id} (${tokenUser.email})`,
        level: "warn",
      });
    } catch (err) {
      // **삼켜도 되는 이유** — 이 함수의 본 동작은 **차단**이고 그건 이미 끝났다
      // (아래 return null). 기록은 그 사실을 남기는 부수 작업이다.
      // 마이그레이션이 깨진 상태에서는 이 쓰기가 던지는데(B-29 §5), 그때
      // 차단까지 못 하면 비활성 계정이 되레 통과한다. 순서가 뒤집힌다.
      // 삼키되 **조용히는 아니다** — 빈 catch 는 다음 사람에게 이유를 안 남긴다.
      console.error(
        `[auth] 비활성 계정 차단은 했으나 기록에 실패 — actor#${tokenUser.id}: ` +
        (err instanceof Error ? err.message : String(err))
      );
    }
    return null;
  }
  if (!afterPwChange(token, now)) return null;
  // 실시간 role·admin_grant·must_change_pw 반영 (승격·강등·권한 회수 즉시 적용).
  // 권한을 회수하면 **다음 요청부터** 막힌다 — 쿠키가 만료될 때까지 기다리지 않는다.
  return {
    user: {
      id: tokenUser.id, email: tokenUser.email, name: now.name, role: now.role,
      adminGrant: now.adminGrant,
      ...(tokenUser.via ? { via: tokenUser.via } : {}),
    },
    mustChangePassword: now.mustChange,
  };
}

/**
 * 라이브 「팀장 또는 관리자 권한」 — 설정 화면 · 설정 API 가 같이 쓴다(`isLeadUser` 와 같은 규칙).
 * 직책은 팀원인데 관리자 권한을 받은 사람도 통과한다. Claude 를 거친 세션은 설정을 못 바꾼다.
 */
export async function requireLiveLeadOrAdmin(opts: { write?: boolean } = {}): Promise<SessionUser> {
  const live = await getLiveSession();
  if (!live) throw new AuthError(401, "로그인이 만료되었습니다.");
  if (!(hasLead(live.user.role) || live.user.adminGrant)) throw new AuthError(403, "팀장 또는 관리자만 쓸 수 있습니다.");
  if (opts.write && live.user.via === "claude") throw new AuthError(403, "설정은 Claude 로 바꿀 수 없습니다. 화면에서 하세요.");
  return live.user;
}

/**
 * API 의 기본 문 — 쿠키 서명만이 아니라 **계정이 지금 살아 있는지**도 본다(2026-12-28 전체 점검).
 * 전에는 서명만 봐서, 끈 계정 · 강등된 계정이 남은 쿠키로 최대 7일 자료를 직접 요청할 수 있었다.
 *   · 꺼진 계정 → 401 (길어야 `NOW_TTL_MS` 뒤)
 *   · 비밀번호를 바꾸기 전에 로그인한 기기 → 401
 *   · 직책 · 관리자 권한은 쿠키가 아니라 DB 값. 이름은 쿠키 것을 둔다(Claude 를 거친 세션은 「이름 (Claude)」)
 */
export async function requireSession(): Promise<SessionUser> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  const session = token ? verifySessionToken(token) : null;
  if (!token || !session) throw new AuthError(401, "로그인이 필요합니다.");
  const now = await accountNow(session.id, false);
  if (!now || !now.active) throw new AuthError(401, "세션이 만료되었거나 비활성화된 계정입니다.");
  if (!afterPwChange(token, now)) throw new AuthError(401, "비밀번호가 바뀌었습니다. 다시 로그인해 주세요.");
  return { ...session, role: now.role, adminGrant: now.adminGrant };
}

/** 비밀번호를 바꾼 때를 적을 값(초) — 이 값으로 `pw_changed_at` 을 쓰고, **그 뒤에** 토큰을 새로 낸다 */
export const pwChangedNow = () => Math.floor(Date.now() / 1000);

/** 실시간 역할로 확인하는 관리자 게이트 — 강등 즉시 반영(토큰이 아니라 DB 기준). */
export async function requireLiveAdmin(): Promise<SessionUser> {
  const live = await getLiveSession();
  if (!live) throw new AuthError(401, "세션이 만료되었거나 비활성화된 계정입니다.");
  if (!isAdmin(live.user)) throw new AuthError(403, "관리자만 접근할 수 있습니다.");
  return live.user;
}

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** scrypt 해시 생성 — "salt:hash" 형식 (init-db 시드와 동일 방식). Phase 8 계정 발급용 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

/** 임시 비밀번호 생성 — 계정 발급 시 1회용 (사용자는 최초 로그인에 변경 강제) */
export function generateTempPassword(): string {
  return `Tb-${randomBytes(6).toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export async function authenticate(email: string, password: string): Promise<SessionUser | null> {
  // 신규 스키마: actor(type='human', is_active) + account 조인
  // `queryUnmigrated` — 마이그레이션이 깨져도 **로그인은 된다**(B-29 §5).
  // 0031 실패 때 팀 전원이 못 들어왔고 팀장도 원인을 볼 수 없었다. 손이 묶였다.
  const user = await queryUnmigrated<{
    id: number;
    email: string;
    name: string;
    role: Role;
    password_hash: string;
    admin_grant: boolean | null;
  }>(
    `SELECT a.id, ac.email, a.display_name AS name, ac.role, ac.password_hash, ${ADMIN_GRANT_SQL}
     FROM account ac JOIN actor a ON a.id = ac.actor_id
     WHERE ac.email = $1 AND a.is_active = true`,
    [email.trim().toLowerCase()]
  );
  if (!user) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  await queryUnmigrated("UPDATE account SET last_login_at = now() WHERE actor_id = $1", [user.id]);
  return {
    id: user.id, email: user.email, name: user.name, role: user.role,
    adminGrant: user.admin_grant === true,
  };
}
