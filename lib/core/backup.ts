// 전체 내려받기(zip) — 관리자가 설정에서 받는 팀 데이터 묶음 (2026-12 점검 「데이터 백업」).
//
// ── 무엇이 들어가는가 ────────────────────────────────────────────
// 업무 · 문서 · 회의(회의록 · 항목) · 팀 보고 · 월간 보고 · 목표 · 고객상담(연락처 빼고) · 구성원(이름 · 역할).
// **받는 사람이 화면에서 볼 수 있는 것만** 넣는다 — 화면의 규칙을 내려받기가 뚫으면 안 된다:
//   · 업무 · 문서: 남의 「나만」 항목은 뺀다(visibleTaskSql · 문서 공개 규칙)
//   · 업무일지: 쓴 사람만 보는 기록이라(lib/report/worklog.ts) **내 것만** 넣는다
//   · 월간 보고: 남의 것은 낸 것만(팀장 · 관리자가 읽는 범위)
//   · 고객상담: 연락처 칸은 넣지 않는다
//   · 플랫폼 고객 데이터(pf_*)는 **넣지 않는다**
// Claude 를 거친 세션은 받을 수 없다(라우트가 막는다).
//
// 압축 라이브러리를 새로 들이지 않으려고 zip 은 여기서 직접 만든다 — 각 파일을 deflate(zlib)로
// 줄이고 표준 zip 머리(로컬 · 중앙 디렉터리 · 끝 레코드)를 붙인다. 파일 수 · 크기가 작아 ZIP64 는 안 쓴다.
import { deflateRawSync } from "node:zlib";
import { query } from "./db";
import { toCsv } from "../files/csv";
import { visibleTaskSql } from "./visibility";

/* ── zip ────────────────────────────────────────────────────────── */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** MS-DOS 날짜 · 시각(zip 머리에 쓰는 모양) */
function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function buildZip(files: { name: string; data: string | Buffer }[], when = new Date()): Buffer {
  const { time, date } = dosTime(when);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = typeof f.data === "string" ? Buffer.from(f.data, "utf8") : f.data;
    const comp = deflateRawSync(raw);
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);           // 풀 때 필요한 판
    local.writeUInt16LE(0x0800, 6);       // 이름이 UTF-8
    local.writeUInt16LE(8, 8);            // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/* ── 모으기 ─────────────────────────────────────────────────────── */
const STATUS: Record<string, string> = { proposed: "제안", todo: "시작 전", doing: "진행", review: "검토", done: "완료", dropped: "중단" };
const day = (v: string | null) => (v ? v.slice(0, 10) : "");

/** 관리자 한 사람(`me`)이 받는 묶음. 파일 이름 → 내용 */
export async function collectBackup(me: number, today: string): Promise<{ name: string; data: string }[]> {
  const [tasks, docs, docRows, meetings, items, teamReports, monthly, worklogs, goals, consults, consultNotes, members] = await Promise.all([
    query<Record<string, string | null>>(
      `SELECT t.id, t.title, t.status, a.display_name AS assignee, t.start_date::text, t.due_date::text, t.priority, (CASE WHEN t.status = 'done' THEN 100 ELSE t.progress END)::text AS progress,
              t.visibility, t.created_at::text, t.completed_at::text, t.description
         FROM task t LEFT JOIN actor a ON a.id = t.assignee_id
        WHERE t.is_active AND ${visibleTaskSql("$1")} ORDER BY t.id`, [me]),
    query<Record<string, string | null>>(
      `SELECT p.id, p.parent_id::text, p.kind, p.title, p.visibility, c.display_name AS created_by, p.updated_at::text, p.body_text
         FROM doc_page p LEFT JOIN actor c ON c.id = p.created_by
        WHERE p.is_active AND (p.visibility = 'team' OR p.created_by = $1) ORDER BY p.id`, [me]),
    query<Record<string, string | null>>(
      `SELECT r.page_id::text, r.id::text, r.cells::text FROM doc_row r JOIN doc_page p ON p.id = r.page_id
        WHERE r.is_active AND p.is_active AND (p.visibility = 'team' OR p.created_by = $1) ORDER BY r.page_id, r.sort_order, r.id`, [me]),
    query<Record<string, string | null>>(
      `SELECT m.id, m.title, m.status, a.display_name AS started_by, m.started_at::text, m.ended_at::text, m.notes
         FROM meeting m LEFT JOIN actor a ON a.id = m.started_by ORDER BY m.id`),
    query<Record<string, string | null>>(
      `SELECT i.meeting_id::text, i.kind, i.body, i.url, a.display_name AS created_by, i.created_at::text
         FROM meeting_item i LEFT JOIN actor a ON a.id = i.created_by WHERE i.is_active ORDER BY i.meeting_id, i.position, i.id`),
    query<Record<string, string | null>>(
      `SELECT r.id, r.kind, r.period_start::text, r.period_end::text, r.title, r.status, r.headline, r.finalized_at::text
         FROM team_report r WHERE r.is_active ORDER BY r.period_start, r.id`),
    query<Record<string, string | null>>(
      `SELECT r.id, a.display_name AS writer, r.month, r.status, r.submitted_at::text, r.lead_comment, r.body
         FROM monthly_report r JOIN actor a ON a.id = r.actor_id
        WHERE r.status = 'submitted' OR r.actor_id = $1 ORDER BY r.month, r.id`, [me]),
    query<Record<string, string | null>>(
      `SELECT w.id, w.logged_on::text, c.name AS category, w.body
         FROM work_log w LEFT JOIN work_log_category c ON c.id = w.category_id
        WHERE w.is_active AND w.owner_actor_id = $1 ORDER BY w.logged_on, w.id`, [me]),
    query<Record<string, string | null>>(
      `SELECT g.id, g.parent_id::text, g.level, g.period, g.title, g.description, a.display_name AS owner, g.progress::text
         FROM goal g LEFT JOIN actor a ON a.id = g.owner_actor_id WHERE g.is_active ORDER BY g.id`),
    // 연락처(contact)는 **고르지 않는다**
    query<Record<string, string | null>>(
      `SELECT c.id, c.received_on::text, c.kind, c.customer, c.channel, c.status, o.display_name AS owner, c.next_on::text, c.request, c.body
         FROM consult c LEFT JOIN actor o ON o.id = c.owner_id WHERE c.is_active ORDER BY c.received_on, c.id`),
    query<Record<string, string | null>>(
      `SELECT n.consult_id::text, a.display_name AS author, n.created_at::text, n.body
         FROM consult_note n JOIN consult c ON c.id = n.consult_id AND c.is_active JOIN actor a ON a.id = n.author_id
        ORDER BY n.consult_id, n.id`),
    query<Record<string, string | null>>(
      `SELECT a.display_name, ac.role, a.is_active::text FROM actor a JOIN account ac ON ac.actor_id = a.id
        WHERE a.type = 'human' ORDER BY a.id`),
  ]);
  const v = (r: Record<string, string | null>, k: string) => r[k] ?? "";
  const readme = [
    `통합업무관리 전체 내려받기 — ${today}`,
    "",
    "CSV 파일은 엑셀에서 바로 열립니다(UTF-8).",
    "",
    "들어 있는 것",
    "  업무.csv · 문서.csv · 문서-표-행.csv · 회의.csv · 회의-항목.csv · 팀보고.csv · 월간보고.csv",
    "  업무일지.csv · 목표.csv · 고객상담.csv · 고객상담-기록.csv · 구성원.csv",
    "",
    "받는 사람이 화면에서 볼 수 있는 것만 담았습니다",
    "  · 다른 사람의 「나만」 업무 · 문서는 빠집니다",
    "  · 업무일지는 쓴 사람만 보는 기록이라 내 것만 담았습니다",
    "  · 월간 보고는 다른 사람 것은 낸 것만 담았습니다",
    "  · 고객상담의 연락처, 플랫폼 고객 데이터는 담지 않았습니다",
    "  · 첨부 파일은 담지 않았습니다(각 화면에서 받으세요)",
    "",
  ].join("\r\n");
  return [
    { name: "읽어 보기.txt", data: readme },
    { name: "업무.csv", data: toCsv(["번호", "제목", "상태", "담당", "시작", "마감", "우선순위", "진척", "공개", "만든 때", "끝낸 때", "설명"],
      tasks.map((r) => [r.id, r.title, STATUS[v(r, "status")] ?? r.status, r.assignee, day(r.start_date), day(r.due_date), r.priority, r.progress,
        r.visibility === "private" ? "나만" : "팀", r.created_at, r.completed_at, r.description])) },
    { name: "문서.csv", data: toCsv(["번호", "상위 번호", "종류", "제목", "공개", "만든 사람", "고친 때", "본문"],
      docs.map((r) => [r.id, r.parent_id, r.kind === "db" ? "표" : "페이지", r.title, r.visibility === "private" ? "나만" : "팀", r.created_by, r.updated_at, r.body_text])) },
    { name: "문서-표-행.csv", data: toCsv(["문서 번호", "행 번호", "칸(JSON)"], docRows.map((r) => [r.page_id, r.id, r.cells])) },
    { name: "회의.csv", data: toCsv(["번호", "제목", "상태", "연 사람", "시작", "끝", "회의록"],
      meetings.map((r) => [r.id, r.title, r.status === "live" ? "진행 중" : "끝남", r.started_by, r.started_at, r.ended_at, r.notes])) },
    { name: "회의-항목.csv", data: toCsv(["회의 번호", "종류", "내용", "주소", "적은 사람", "적은 때"],
      items.map((r) => [r.meeting_id, r.kind, r.body, r.url, r.created_by, r.created_at])) },
    { name: "팀보고.csv", data: toCsv(["번호", "종류", "시작", "끝", "제목", "상태", "한 줄 요약", "확정한 때"],
      teamReports.map((r) => [r.id, r.kind, r.period_start, r.period_end, r.title, r.status, r.headline, r.finalized_at])) },
    { name: "월간보고.csv", data: toCsv(["번호", "쓴 사람", "달", "상태", "낸 때", "팀장 코멘트", "본문"],
      monthly.map((r) => [r.id, r.writer, r.month, r.status === "submitted" ? "냄" : "초안", r.submitted_at, r.lead_comment, r.body])) },
    { name: "업무일지.csv", data: toCsv(["번호", "날짜", "카테고리", "내용"], worklogs.map((r) => [r.id, r.logged_on, r.category, r.body])) },
    { name: "목표.csv", data: toCsv(["번호", "상위 번호", "단계", "기간", "제목", "설명", "담당", "진척"],
      goals.map((r) => [r.id, r.parent_id, r.level, r.period, r.title, r.description, r.owner, r.progress])) },
    { name: "고객상담.csv", data: toCsv(["번호", "받은 날", "종류", "고객", "경로", "상태", "담당", "다음 연락", "요청", "내용"],
      consults.map((r) => [r.id, r.received_on, r.kind, r.customer, r.channel, r.status, r.owner, r.next_on, r.request, r.body])) },
    { name: "고객상담-기록.csv", data: toCsv(["상담 번호", "적은 사람", "적은 때", "내용"], consultNotes.map((r) => [r.consult_id, r.author, r.created_at, r.body])) },
    { name: "구성원.csv", data: toCsv(["이름", "역할", "활성"], members.map((r) => [r.display_name, r.role, r.is_active === "true" ? "예" : "아니오"])) },
  ];
}
