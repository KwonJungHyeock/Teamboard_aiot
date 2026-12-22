// 카페24 주문 — K-1 · K-2 · K-3 구매를 따로 본다 (2026-12-22 대표 요청)
//   연결: 관리자가 화면에서 「카페24 연결」 → 카페24 승인(OAuth 2.0, 주문 읽기 mall.read_order 만) → 콜백이 토큰을 받는다.
//   토큰: config 표 한 줄(cafe24_auth)에 AES-256-GCM 으로 암호화. 갱신은 행 잠금으로 한 번에 하나만
//         (카페24는 갱신 때 refresh token 도 새로 주고 예전 것을 끊는다 — 둘이 동시에 갱신하면 연결이 끊긴다).
//         카페24 호출은 모두 시간 제한(10~15초) — 잠금을 쥔 채 멈추지 않게.
//   주문: GET /api/v2/admin/orders?embed=items — 받는 즉시 허용한 칸만 남긴다.
//         주문자 이름 · 이메일 · 회원 아이디 · 전화 · 주소는 받아도 버리고, 원문 · 오류 본문은 남기지 않는다.
//         주문번호 · 품목번호는 HMAC 으로 바꿔 저장(날짜+순번이라 그냥 해시는 되돌려 찾을 수 있다).
//         HMAC 소금은 DB(config cafe24_salt)에 따로 둔다 — 토큰 키를 바꿔도 같은 품목이 두 번 세지지 않게.
//   받기: 한 번 누르면 30초까지만 받고 어디까지 받았는지(job) 남긴다 — 화면이 「더 받기」를 이어 부른다.
//         첫 연결은 1년, 그다음은 최근 90일 + 최근 90일 취소 · 반품 요청분(오래된 주문이 나중에 환불되는 것)을 다시 훑는다.
//   근거 문서: apidocs.cafe24.com — guide/oauth2-authentication · admin/get-orders · admin/get-orders-by-order-id-items · guide/api-quota
//   환경변수: CAFE24_MALL_ID · CAFE24_CLIENT_ID · CAFE24_CLIENT_SECRET · CAFE24_REDIRECT_URI(없으면 요청 주소로)
//            CAFE24_TOKEN_KEY 는 골라 넣는다 — 없으면 CLIENT_SECRET 으로 암호화 키를 만든다(그 비밀을 바꾸면 카페24를 다시 연결)
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { query, queryOne, withTx } from "../core/db";
import { isAdmin, type SessionUser } from "../core/types";
import { viaClaude } from "../ai/claude-guard";
import { PfError } from "./platform";

const AUTH_KEY = "cafe24_auth", PRODUCTS_KEY = "cafe24_products", SALT_KEY = "cafe24_salt", IMAGES_KEY = "cafe24_images";
/** 주문 읽기는 꼭, 상품 읽기는 사진용(없으면 사진만 빠진다) */
const SCOPE = "mall.read_order", SCOPE_PRODUCT = "mall.read_product";
const DAY = 86_400_000;
/** 매번 다시 훑는 기간 — 카페24 한 번 조회는 3개월까지 */
const RESCAN_DAYS = 90;
/** 처음 연결하면 이만큼 거슬러 받는다(90일씩 나눠서) */
const FIRST_DAYS = 365;
const PAGE = 500, MAX_OFFSET = 15000, BUDGET_MS = 30_000, VIEW_LIMIT = 5000;
export const LABELS = ["K-1", "K-2", "K-3"] as const;
export type KLabel = (typeof LABELS)[number];
/** 상품 이름 · 고른 옵션에서 K-1 · K-2 · K-3 찾기 — 앞이 영문 · 숫자(SK-1)거나 뒤가 숫자(K-10)면 아니다 */
const K_FIND = /(?:^|[^0-9a-z])k\s?-?\s?([123])(?![0-9])/i;
export const kOf = (text: string): KLabel | null => { const m = K_FIND.exec(text); return m ? (`K-${m[1]}` as KLabel) : null; };
/** 같은 규칙의 SQL 판(후보만 거른다 — 최종 판정은 kOf) */
const K_SQL = "(^|[^0-9a-z])k ?-? ?[123]([^0-9]|$)";

/** 화면에 보일 문구는 이 표에서만 — 주소 · 오류에는 코드만 싣는다 */
const C24_NOTE = {
  ok: "카페24를 연결했습니다. 「새로 받기」를 누르세요.",
  state: "연결 확인값이 맞지 않습니다. 다시 눌러 주세요.",
  mall: "다른 쇼핑몰에서 온 승인입니다.",
  scope: "주문 읽기 권한이 승인되지 않았습니다.",
  token: "카페24가 토큰을 주지 않았습니다. 다시 연결해 주세요.",
  admin: "카페24 연결은 관리자가 합니다.",
  env: "카페24 환경변수가 아직 없습니다.",
  fail: "연결하지 못했습니다. 다시 눌러 주세요.",
} as const;
export type C24Code = keyof typeof C24_NOTE;
class C24Error extends PfError {
  constructor(public code: C24Code, status: number, public http = 0) { super(C24_NOTE[code], status); }
}
export const c24Code = (e: unknown): C24Code => (e instanceof C24Error ? e.code : "fail");

const env = () => {
  const mall = process.env.CAFE24_MALL_ID?.trim(), id = process.env.CAFE24_CLIENT_ID?.trim(), secret = process.env.CAFE24_CLIENT_SECRET?.trim();
  const own = process.env.CAFE24_TOKEN_KEY ?? "", key = own.length >= 32 ? own : `client-secret:${secret ?? ""}`;
  return { mall, id, secret, key, ready: !!(mall && id && secret && /^[a-z0-9_-]{2,40}$/i.test(mall)) };
};
const need = () => {
  const e = env();
  if (!e.ready) throw new C24Error("env", 503);
  return e as { mall: string; id: string; secret: string; key: string; ready: true };
};
const host = (mall: string) => `https://${mall}.cafe24api.com`;

// ── 암호화 · 가림 ──
const tokenKey = () => createHash("sha256").update(`token:${need().key}`).digest();
function seal(v: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const body = Buffer.concat([c.update(v, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
function open(v: string): string {
  const [iv, tag, body] = v.split(".").map((s) => Buffer.from(s, "base64url"));
  const d = createDecipheriv("aes-256-gcm", tokenKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}
async function salt(): Promise<string> {
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING`, [SALT_KEY, JSON.stringify(randomBytes(32).toString("base64url"))]);
  return (await queryOne<{ value: string }>(`SELECT value FROM config WHERE key = $1`, [SALT_KEY]))!.value;
}
const masker = (s: string) => (v: string) => createHmac("sha256", s).update(v).digest("base64url").slice(0, 22);

// ── 연결 상태 ──
interface Win { t: "order_date" | "cancel_date" | "return_request_date"; from: number; to: number }
interface Job { plan: Win[]; i: number; offset: number }
interface AuthRow {
  mall: string; enc: string; accessExp: string; refreshExp: string; by: number; at: string;
  lastSync?: string | null; lastError?: string | null; broken?: boolean; job?: Job | null; runAt?: string | null; cut?: boolean;
  /** 상품 사진을 받았는지 — false 면 상품 읽기 권한이 없다 */
  photos?: boolean | null;
}
interface Tokens { access: string; refresh: string }
const authRow = async () => (await queryOne<{ value: AuthRow }>(`SELECT value FROM config WHERE key = $1`, [AUTH_KEY]))?.value ?? null;
/** 연결 줄의 일부 칸만 바꾼다(전체를 덮지 않는다) */
const patch = (v: Partial<AuthRow>) => query(`UPDATE config SET value = value || $2::jsonb WHERE key = $1`, [AUTH_KEY, JSON.stringify(v)]);

export interface Cafe24Status {
  ready: boolean; connected: boolean; broken: boolean; refreshExp: string | null; lastSync: string | null; lastError: string | null;
  syncing: boolean; cut: boolean; canConnect: boolean; photos: boolean | null;
}
export async function cafe24Status(s: SessionUser): Promise<Cafe24Status> {
  const e = env(), a = await authRow();
  const broken = !!a?.broken, live = !!a && a.mall === e.mall && Date.parse(a.refreshExp) > Date.now() && !broken;
  return {
    ready: e.ready, connected: live, broken, refreshExp: a?.refreshExp ?? null, lastSync: a?.lastSync ?? null, lastError: a?.lastError ?? null,
    syncing: !!a?.job, cut: !!a?.cut, canConnect: isAdmin(s) && !viaClaude(s), photos: a?.photos ?? null,
  };
}

/** 뷰어 · Claude 세션은 주문 숫자를 보지 않는다(플랫폼 고객 숫자와 같은 규칙) */
function mustSee(s: SessionUser) {
  if (s.role === "viewer" || viaClaude(s)) throw new PfError("구매 숫자는 팀원이 화면에서 봅니다.", 403);
}
function mustAdmin(s: SessionUser) {
  if (!isAdmin(s) || viaClaude(s)) throw new C24Error("admin", 403);
}

// ── 승인 (OAuth 2.0) ──
export function authorizeUrl(s: SessionUser, redirectUri: string): { url: string; state: string } {
  mustAdmin(s);
  const e = need(), state = randomBytes(24).toString("base64url");
  const u = new URL(`${host(e.mall)}/api/v2/oauth/authorize`);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", e.id);
  u.searchParams.set("state", state);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("scope", `${SCOPE},${SCOPE_PRODUCT}`);
  return { url: u.toString(), state };
}

interface TokenRes { access_token?: string; refresh_token?: string; expires_at?: string; refresh_token_expires_at?: string; mall_id?: string; scopes?: string[] }
/** 카페24 시각("2021-03-01T14:00:00.000" · "2017-07-10 15:55:51", 서울) → ISO, 못 읽으면 null */
function seoul(v: unknown): string | null {
  const s = (typeof v === "string" ? v : "").trim().replace(" ", "T");
  if (!s) return null;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}+09:00`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
/** 본문은 읽기만 — JSON 이 아니면 원문 조각이 오류에 섞이지 않게 정해진 문구로 */
async function body<T>(r: Response, what: string): Promise<T> {
  try { return (await r.json()) as T; } catch { throw new PfError(`카페24 ${what} 응답을 읽지 못했습니다.`, 502); }
}
async function tokenCall(form: Record<string, string>): Promise<TokenRes> {
  const e = need();
  let r: Response;
  try {
    r = await fetch(`${host(e.mall)}/api/v2/oauth/token`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Basic ${Buffer.from(`${e.id}:${e.secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
    });
  } catch { throw new C24Error("token", 504); }
  if (!r.ok) throw new C24Error("token", 502, r.status);
  const j = await body<TokenRes>(r, "토큰");
  if (!j.access_token || !j.refresh_token) throw new C24Error("token", 502);
  if (j.mall_id && j.mall_id !== e.mall) throw new C24Error("mall", 502);
  return j;
}
const tokenFields = (j: TokenRes) => ({
  mall: need().mall, enc: seal(JSON.stringify({ access: j.access_token!, refresh: j.refresh_token! } satisfies Tokens)),
  accessExp: seoul(j.expires_at) ?? new Date(Date.now() + 2 * 3600_000).toISOString(),
  refreshExp: seoul(j.refresh_token_expires_at) ?? new Date(Date.now() + 14 * DAY).toISOString(),
  at: new Date().toISOString(), broken: false, lastError: null,
});

/** 콜백: state · iss 확인 뒤 코드를 토큰으로 바꿔 저장 */
export async function finishConnect(s: SessionUser, p: { code: string | null; state: string | null; iss: string | null; cookieState: string | null; redirectUri: string }) {
  mustAdmin(s);
  const e = need();
  if (!p.code || !p.state || !p.cookieState || p.state !== p.cookieState) throw new C24Error("state", 400);
  if (p.iss && p.iss.replace(/\/$/, "") !== host(e.mall)) throw new C24Error("mall", 400);
  const j = await tokenCall({ grant_type: "authorization_code", code: p.code, redirect_uri: p.redirectUri });
  if (j.scopes && !j.scopes.includes(SCOPE)) throw new C24Error("scope", 400);
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = config.value || EXCLUDED.value`,
    [AUTH_KEY, JSON.stringify({ ...tokenFields(j), by: s.id, runAt: null })]);
}

/** 쓸 수 있는 access token — 5분 안에 끝나면 잠그고 갱신. 카페24가 거절하면 「끊김」으로 남겨 다시 연결 단추를 보인다 */
async function accessToken(): Promise<string> {
  const e = need();
  try {
    return await withTx(async (q) => {
      await q(`SET LOCAL lock_timeout = '15s'`);
      const a = (await q<{ value: AuthRow }>(`SELECT value FROM config WHERE key = $1 FOR UPDATE`, [AUTH_KEY]))[0]?.value;
      if (!a || a.mall !== e.mall) throw new PfError("카페24가 아직 연결되지 않았습니다.", 409);
      if (a.broken || Date.parse(a.refreshExp) <= Date.now()) throw new PfError("카페24 연결이 끊겼습니다. 관리자가 다시 연결해 주세요.", 409);
      let t: Tokens;
      try { t = JSON.parse(open(a.enc)) as Tokens; } catch { throw new C24Error("token", 409, 401); }
      if (Date.parse(a.accessExp) - Date.now() > 5 * 60_000) return t.access;
      const j = await tokenCall({ grant_type: "refresh_token", refresh_token: t.refresh });
      await q(`UPDATE config SET value = value || $2::jsonb WHERE key = $1`, [AUTH_KEY, JSON.stringify(tokenFields(j))]);
      return j.access_token!;
    });
  } catch (err) {
    if (err instanceof C24Error && (err.http === 400 || err.http === 401)) await patch({ broken: true });
    throw err;
  }
}

// ── 주문 받기 ──
/** 받은 품목에서 남기는 칸 — 이것 말고는 저장하지 않는다(구매자는 아래 BuyOrder, K 주문만) */
/** kOpt: 고른 옵션 글에 K-n 이 있으면 그 이름만(옵션 글 자체는 저장하지 않는다 — 직접 입력 옵션에 개인정보가 들어갈 수 있다) */
interface BuyItem { item: string; order: string; productNo: number; productName: string; kOpt: KLabel | null; qty: number; amount: number; status: string; orderedAt: string; paidAt: string | null; canceledAt: string | null; refundedAt: string | null }
type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** 구매자 — 팀원이 누가 샀는지 알아보도록 회원 아이디 · 이메일 · 주문자 이름 · 주문번호만 둔다(전화 · 주소는 받지 않는다). 2026-12-22 대표 결정 */
interface BuyOrder { order: string; orderId: string; memberId: string; email: string; name: string }
export function pickOrders(orders: unknown, mask: (v: string) => string): BuyOrder[] {
  if (!Array.isArray(orders)) return [];
  return (orders.slice(0, 1000) as Obj[]).flatMap((o) => {
    const orderId = o && typeof o === "object" ? str(o.order_id) : "";
    return orderId ? [{ order: mask(orderId), orderId: orderId.slice(0, 40), memberId: str(o.member_id).slice(0, 60), email: str(o.member_email).slice(0, 120), name: str(o.billing_name).slice(0, 60) }] : [];
  });
}
async function upsertOrders(list: BuyOrder[]) {
  if (!list.length) return;
  const vals: unknown[] = [], rows: string[] = [];
  list.forEach((o, i) => {
    rows.push(`(${[1, 2, 3, 4, 5].map((j) => `$${i * 5 + j}`).join(", ")}, now())`);
    vals.push(o.order, o.orderId, o.memberId, o.email, o.name);
  });
  await query(`INSERT INTO cafe24_order (order_key, order_id, member_id, email, name, synced_at) VALUES ${rows.join(", ")}
     ON CONFLICT (order_key) DO UPDATE SET order_id = EXCLUDED.order_id, member_id = EXCLUDED.member_id, email = EXCLUDED.email, name = EXCLUDED.name, synced_at = now()`, vals);
}

export function pickItems(orders: unknown, mask: (v: string) => string): BuyItem[] {
  if (!Array.isArray(orders)) return [];
  const out: BuyItem[] = [];
  for (const o of orders.slice(0, 1000) as Obj[]) {
    if (!o || typeof o !== "object") continue;
    const orderId = str(o.order_id);
    if (!orderId) continue;
    const paidAt = str(o.paid) === "T" ? seoul(o.payment_date) : null, orderedAt = seoul(o.order_date) ?? new Date().toISOString();
    const items = Array.isArray(o.items) ? (o.items as Obj[]) : [];
    for (const it of items.slice(0, 200)) {
      const code = str(it.order_item_code), pno = Math.trunc(num(it.product_no));
      if (!code || pno <= 0) continue;
      out.push({
        item: mask(code), order: mask(orderId), productNo: pno, productName: str(it.product_name).slice(0, 120), kOpt: kOf(str(it.option_value)),
        qty: Math.max(0, Math.trunc(num(it.quantity))), amount: num(it.payment_amount), status: str(it.order_status).slice(0, 4),
        orderedAt, paidAt, canceledAt: seoul(it.cancel_date), refundedAt: seoul(it.refund_date),
      });
    }
  }
  return out;
}

const ymd = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
function plan(first: boolean, now: number): Win[] {
  const out: Win[] = [], floor = now - (first ? FIRST_DAYS : RESCAN_DAYS) * DAY;
  for (let end = now; end > floor; end -= RESCAN_DAYS * DAY) out.push({ t: "order_date", from: Math.max(floor, end - (RESCAN_DAYS - 1) * DAY), to: end });
  const back = now - (RESCAN_DAYS - 1) * DAY;
  out.push({ t: "cancel_date", from: back, to: now }, { t: "return_request_date", from: back, to: now });
  return out;
}
async function page(token: string, w: Win, offset: number): Promise<unknown[]> {
  const u = new URL(`${host(need().mall)}/api/v2/admin/orders`);
  u.searchParams.set("start_date", ymd(w.from)); u.searchParams.set("end_date", ymd(w.to));
  u.searchParams.set("date_type", w.t); u.searchParams.set("embed", "items");
  u.searchParams.set("limit", String(PAGE)); u.searchParams.set("offset", String(offset));
  for (let tryN = 0; ; tryN++) {
    let r: Response;
    try { r = await fetch(u, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) }); }
    catch { throw new PfError("카페24가 제때 답하지 않았습니다. 잠시 뒤 다시 눌러 주세요.", 504); }
    if (r.status === 429 && tryN < 3) { await new Promise((ok) => setTimeout(ok, 1500 * (tryN + 1))); continue; }
    if (r.status === 401 || r.status === 403) throw new PfError(`카페24가 주문 읽기를 막았습니다(${r.status}). 관리자가 다시 연결해 주세요.`, 502);
    if (!r.ok) throw new PfError(`카페24 주문을 받지 못했습니다(${r.status}).`, 502);
    const orders = (await body<{ orders?: unknown }>(r, "주문")).orders;
    return Array.isArray(orders) ? orders : [];
  }
}

/** 새로 받기 — 30초까지 받고 멈춘다. more 면 화면이 다시 부른다. 동시에 둘이 돌지 않게 runAt 으로 막는다 */
export async function syncCafe24(s: SessionUser): Promise<{ items: number; more: boolean }> {
  mustSee(s);
  const got = await query<{ value: AuthRow }>(
    `UPDATE config SET value = value || jsonb_build_object('runAt', now()::text)
      WHERE key = $1 AND (value->>'runAt' IS NULL OR (value->>'runAt')::timestamptz < now() - interval '2 minutes') RETURNING value`, [AUTH_KEY]);
  if (!got.length) {
    if (!(await authRow())) throw new PfError("카페24가 아직 연결되지 않았습니다.", 409);
    throw new PfError("다른 분이 받는 중입니다. 잠시 뒤에 다시 눌러 주세요.", 409);
  }
  const a = got[0].value, start = Date.now();
  const job: Job = a.job ?? { plan: plan(!a.lastSync, start), i: 0, offset: 0 };
  let n = 0, cut = false;
  try {
    const token = await accessToken(), mask = masker(await salt());
    const pickNos = new Set(Object.values(await productPicks()).flat());
    while (job.i < job.plan.length && Date.now() - start < BUDGET_MS) {
      const orders = await page(token, job.plan[job.i], job.offset);
      const items = new Map(pickItems(orders, mask).map((it) => [it.item, it]));
      const list = Array.from(items.values());
      for (let k = 0; k < list.length; k += 200) await upsert(list.slice(k, k + 200));
      // 구매자는 K 가 든 주문만 남긴다(다른 상품만 산 손님 정보는 두지 않는다)
      const kOrders = new Set(list.filter((it) => kOf(it.productName) || it.kOpt || pickNos.has(it.productNo)).map((it) => it.order));
      const buyers = Array.from(new Map(pickOrders(orders, mask).filter((o) => kOrders.has(o.order)).map((o) => [o.order, o])).values());
      for (let k = 0; k < buyers.length; k += 200) await upsertOrders(buyers.slice(k, k + 200));
      n += list.length;
      if (orders.length < PAGE || job.offset + PAGE > MAX_OFFSET) { cut ||= orders.length >= PAGE; job.i++; job.offset = 0; }
      else job.offset += PAGE;
      await patch({ job });
    }
    const done = job.i >= job.plan.length;
    const photos = done ? await syncImages(token) : undefined;
    await patch(done ? { job: null, lastSync: new Date().toISOString(), lastError: null, cut, ...(photos === undefined ? {} : { photos }) } : { job, lastError: null });
    return { items: n, more: !done };
  } catch (err) {
    await patch({ lastError: err instanceof PfError ? err.message : "카페24 주문을 받는 중 오류" });
    throw err;
  } finally {
    await patch({ runAt: null });
  }
}

// ── 상품 사진 — K 상품 · 같이 산 상품 · 새 상품의 작은 사진 주소만 config 에 둔다(쇼핑몰에 공개된 사진) ──
const photoUrl = (v: unknown): string | null => {
  const t = str(v).trim(), u = t.startsWith("//") ? `https:${t}` : t.replace(/^http:\/\//, "https://");
  return /^https:\/\/[^\s"'<>]{4,480}$/.test(u) ? u : null;
};
/** 고른 상품번호의 사진 주소 — 한 번에 100개. 권한이 없으면 false, 카페24 쪽 오류면 undefined(이전 사진을 그대로 둔다) */
async function syncImages(token: string): Promise<boolean | undefined> {
  const ks = await kItems();
  const k = Array.from(new Set(ks.map((r) => r.product_no))), orders = Array.from(new Set(ks.map((r) => r.order_key)));
  const co = orders.length ? await query<{ product_no: number }>(
    `SELECT product_no FROM cafe24_item WHERE order_key = ANY($1::text[]) AND NOT (product_no = ANY($2::int[]))
      GROUP BY product_no ORDER BY count(DISTINCT order_key) DESC LIMIT 100`, [orders, k]) : [];
  const fresh = await query<{ product_no: number }>(`SELECT product_no FROM cafe24_item GROUP BY product_no ORDER BY min(ordered_at) DESC LIMIT 100`);
  const nos = Array.from(new Set([...k, ...co.map((r) => r.product_no), ...fresh.map((r) => r.product_no)])).slice(0, 300);
  const got: Record<string, string> = {};
  for (let i = 0; i < nos.length; i += 100) {
    const u = new URL(`${host(need().mall)}/api/v2/admin/products`);
    u.searchParams.set("product_no", nos.slice(i, i + 100).join(","));
    u.searchParams.set("fields", "product_no,tiny_image,small_image,list_image");
    u.searchParams.set("limit", "100");
    let r: Response;
    try { r = await fetch(u, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(10_000) }); }
    catch { return undefined; }
    if (r.status === 401 || r.status === 403) return false;
    if (!r.ok) return undefined;
    let list: unknown;
    try { list = (await r.json() as { products?: unknown }).products; } catch { return undefined; }
    if (!Array.isArray(list)) continue;
    for (const p of list as Record<string, unknown>[]) {
      const no = num(p.product_no), url = photoUrl(p.small_image) ?? photoUrl(p.tiny_image) ?? photoUrl(p.list_image);
      if (no > 0 && url) got[String(no)] = url;
    }
  }
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = config.value || EXCLUDED.value`, [IMAGES_KEY, JSON.stringify(got)]);
  return true;
}

async function upsert(items: BuyItem[]) {
  if (!items.length) return;
  const cols = ["item_key", "order_key", "product_no", "product_name", "k_opt", "qty", "amount", "status", "ordered_at", "paid_at", "canceled_at", "refunded_at"];
  const vals: unknown[] = [], rows: string[] = [];
  items.forEach((it, i) => {
    rows.push(`(${cols.map((_, j) => `$${i * cols.length + j + 1}`).join(", ")}, now())`);
    vals.push(it.item, it.order, it.productNo, it.productName, it.kOpt, it.qty, it.amount, it.status, it.orderedAt, it.paidAt, it.canceledAt, it.refundedAt);
  });
  await query(
    `INSERT INTO cafe24_item (${cols.join(", ")}, synced_at) VALUES ${rows.join(", ")}
     ON CONFLICT (item_key) DO UPDATE SET product_no = EXCLUDED.product_no, product_name = EXCLUDED.product_name, k_opt = EXCLUDED.k_opt, qty = EXCLUDED.qty,
       amount = EXCLUDED.amount, status = EXCLUDED.status, paid_at = EXCLUDED.paid_at, canceled_at = EXCLUDED.canceled_at,
       refunded_at = EXCLUDED.refunded_at, synced_at = now()`, vals);
}

// ── 보기 ──
export type BuyKind = "sold" | "refund" | "wait";
/** 환불로 세는 상태 — 취소 · 반품이 받아들여졌거나 끝난 것. 신청(C00 · R00) · 보류(R12) · 거절(C11 · R11) · 교환(E)은 판매 그대로 */
const REFUND = /^(C10|C3[456]|C4[0-3]|R10|R13|R20|R3[0-6]|R4[0-3])$/;
/** 상태 코드 → 판매 · 환불 · 결제 전. C47~C49 는 결제 전 취소라 세지 않는다 */
const kindOf = (status: string, paid: boolean): BuyKind | null =>
  /^C4[789]$/.test(status) ? null : !paid ? (REFUND.test(status) ? null : "wait") : REFUND.test(status) ? "refund" : "sold";

/** 구매자 칸 — 받은 적 없으면 null */
export interface Buyer { orderId: string; memberId: string; email: string; name: string }
interface BuyRow { order: string; buyer: Buyer | null; label: KLabel; productNo: number; productName: string; qty: number; amount: number; status: string; kind: BuyKind; at: string }
/** K 상품과 같은 주문에 든 다른 상품(추가구성상품 포함) — 판매로 센 것만. ks: 그 주문에 든 K */
interface CoRow { order: string; ks: KLabel[]; productNo: number; productName: string; qty: number; amount: number }
type Via = "name" | "option" | "pick";
export interface BuyView {
  /** K 마다 셈에 든 카페24 상품 — 이름에서 찾음 · 옵션에서 찾음 · 직접 고름 */
  products: { label: KLabel; items: { productNo: number; name: string; via: Via; n: number }[] }[];
  /** 관리자가 직접 고른 상품번호(있으면 그 K 는 이름 찾기 대신 이것만) */
  picks: Record<KLabel, number[]>;
  /** 직접 고르기 목록 — 처음 팔린 날이 최근인 상품부터 */
  known: { productNo: number; name: string; n: number; first: string }[];
  rows: BuyRow[]; co: CoRow[]; cut: boolean;
  /** 상품번호 → 작은 사진 주소(받은 것만) */
  img: Record<string, string>;
}

interface KRow { order_key: string; product_no: number; product_name: string; k_opt: KLabel | null; qty: number; amount: string; status: string; paid_at: string | null; at: string }
/** 최근 400일 K 품목 — 직접 고른 번호가 먼저, 없으면 상품 이름, 그다음 고른 옵션 */
async function kItems(): Promise<(KRow & { label: KLabel; via: Via })[]> {
  const picks = await productPicks();
  const byNo = new Map<number, KLabel>(), manual = new Set<KLabel>();
  for (const l of LABELS) for (const no of picks[l]) { byNo.set(no, l); manual.add(l); }
  const rows = await query<KRow>(
    `SELECT order_key, product_no, product_name, k_opt, qty, amount, status, paid_at,
            CASE WHEN status ~ '^[CR]' THEN coalesce(refunded_at, canceled_at, paid_at, ordered_at) ELSE coalesce(paid_at, ordered_at) END AS at
       FROM cafe24_item
      WHERE (product_no = ANY($1::int[]) OR product_name ~* $2 OR k_opt IS NOT NULL)
        AND greatest(ordered_at, coalesce(paid_at, ordered_at), coalesce(canceled_at, ordered_at), coalesce(refunded_at, ordered_at)) >= now() - interval '400 days'
      ORDER BY at DESC LIMIT ${VIEW_LIMIT}`, [Array.from(byNo.keys()), K_SQL]);
  return rows.flatMap((r) => {
    const pick = byNo.get(r.product_no);
    if (pick) return [{ ...r, label: pick, via: "pick" as Via }];
    const byName = kOf(r.product_name), auto = byName ?? r.k_opt;
    return auto && !manual.has(auto) ? [{ ...r, label: auto, via: (byName ? "name" : "option") as Via }] : [];
  });
}

export async function buyView(s: SessionUser): Promise<BuyView> {
  mustSee(s);
  const picks = await productPicks();
  const known = await query<{ product_no: number; name: string; n: string; first: string }>(
    `SELECT product_no, max(product_name) AS name, count(*) AS n, min(ordered_at) AS first FROM cafe24_item
      GROUP BY product_no ORDER BY min(ordered_at) DESC LIMIT 1000`);
  // 환불은 환불 · 취소한 날, 판매는 결제한 날(결제 전이면 주문한 날)에 센다
  const ks = await kItems();
  const kNos = new Set(ks.map((r) => r.product_no)), orderKs = new Map<string, Set<KLabel>>();
  for (const r of ks) orderKs.set(r.order_key, (orderKs.get(r.order_key) ?? new Set<KLabel>()).add(r.label));
  const co = orderKs.size ? await query<{ order_key: string; product_no: number; product_name: string; qty: number; amount: string; status: string; paid_at: string | null }>(
    `SELECT order_key, product_no, product_name, qty, amount, status, paid_at FROM cafe24_item
      WHERE order_key = ANY($1::text[]) AND NOT (product_no = ANY($2::int[])) LIMIT ${VIEW_LIMIT}`, [Array.from(orderKs.keys()), Array.from(kNos)]) : [];
  const img = (await queryOne<{ value: Record<string, string> }>(`SELECT value FROM config WHERE key = $1`, [IMAGES_KEY]))?.value ?? {};
  const buyers = new Map((orderKs.size ? await query<{ order_key: string; order_id: string; member_id: string; email: string; name: string }>(
    `SELECT order_key, order_id, member_id, email, name FROM cafe24_order WHERE order_key = ANY($1::text[])`, [Array.from(orderKs.keys())]) : [])
    .map((b) => [b.order_key, { orderId: b.order_id, memberId: b.member_id, email: b.email, name: b.name }]));
  const products = LABELS.map((label) => {
    const m = new Map<number, { productNo: number; name: string; via: Via; n: number }>();
    for (const r of ks) if (r.label === label) { const g = m.get(r.product_no) ?? { productNo: r.product_no, name: r.product_name, via: r.via, n: 0 }; g.n++; m.set(r.product_no, g); }
    return { label, items: Array.from(m.values()).sort((x, y) => y.n - x.n) };
  });
  return {
    products, picks, cut: ks.length >= VIEW_LIMIT || co.length >= VIEW_LIMIT, img,
    known: known.map((k) => ({ productNo: k.product_no, name: k.name, n: Number(k.n), first: new Date(k.first).toISOString() })),
    rows: ks.flatMap((r) => {
      const kind = kindOf(r.status, !!r.paid_at);
      return kind ? [{ order: r.order_key.slice(0, 6), buyer: buyers.get(r.order_key) ?? null, label: r.label, productNo: r.product_no, productName: r.product_name, qty: r.qty, amount: Number(r.amount), status: r.status, kind, at: new Date(r.at).toISOString() }] : [];
    }),
    co: co.flatMap((r) => (kindOf(r.status, !!r.paid_at) === "sold"
      ? [{ order: r.order_key.slice(0, 6), ks: Array.from(orderKs.get(r.order_key) ?? []), productNo: r.product_no, productName: r.product_name, qty: r.qty, amount: Number(r.amount) }] : [])),
  };
}

// ── K-1 · K-2 · K-3 직접 고르기 — 이름에 K-n 이 없는 상품을 더할 때만. 고른 K 는 이름 찾기 대신 고른 것만 센다 ──
async function productPicks(): Promise<Record<KLabel, number[]>> {
  const v = (await queryOne<{ value: unknown }>(`SELECT value FROM config WHERE key = $1`, [PRODUCTS_KEY]))?.value;
  const out = { "K-1": [], "K-2": [], "K-3": [] } as Record<KLabel, number[]>;
  // 옛 모양 [{label, productNo}] 도 읽는다
  if (Array.isArray(v)) for (const x of v as { label?: string; productNo?: number | null }[]) { if (x.productNo && LABELS.includes(x.label as KLabel)) out[x.label as KLabel].push(x.productNo); }
  else if (v && typeof v === "object") for (const l of LABELS) { const a = (v as Record<string, unknown>)[l]; if (Array.isArray(a)) out[l] = a.filter((n): n is number => Number.isInteger(n) && n > 0); }
  return out;
}
export async function setProducts(s: SessionUser, body: unknown) {
  mustAdmin(s);
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const next = { "K-1": [], "K-2": [], "K-3": [] } as Record<KLabel, number[]>;
  for (const l of LABELS) {
    const v = b[l];
    if (!Array.isArray(v)) continue;
    if (v.length > 20) throw new PfError(`${l} 상품이 너무 많습니다.`);
    for (const x of v) {
      const n = Number(x);
      if (!Number.isInteger(n) || n <= 0 || n > 10_000_000) throw new PfError(`${l} 상품번호가 이상합니다.`);
      if (!next[l].includes(n)) next[l].push(n);
    }
  }
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [PRODUCTS_KEY, JSON.stringify(next)]);
  return next;
}
