// v3 경로 뿌리 — 로그인 확인 · 열린 화면 밖 주소 막기 · 공통 프레임.
//
// 열린 화면 목록은 상단 메뉴와 **같은 파일**(`lib/nav/menu.ts`)에서 온다 — 두 벌이 되면
// 「메뉴에 있는데 막히는」 자리가 생긴다.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLiveSession, sessionProblem, SESSION_COOKIE } from "@/lib/core/auth";
import { isNine } from "@/lib/nav/menu";
import { V3_BASE } from "@/lib/nav/routes";
import { notYetHref, notYetOf } from "@/lib/nav/not-yet";
import { PATH_HEADER } from "@/middleware";
import Frame from "@/components/shell/Frame";
import { isAdmin, roleLabel } from "@/lib/core/types";
import { isLeadUser } from "@/lib/work/task-permission";
import { aiReady } from "@/lib/ai/llm";

export const dynamic = "force-dynamic";

export default async function V3Layout({ children }: { children: React.ReactNode }) {
  const here = headers().get(PATH_HEADER) ?? "";
  const live = await getLiveSession();
  if (!live) {
    // 기간이 끝났으면 「로그인이 만료되었습니다」, 계정이 꺼졌으면 「비활성화된 계정」 — 보던 주소를 싣는다
    const why = sessionProblem(cookies().get(SESSION_COOKIE)?.value);
    redirect(`/api/auth/logout?reason=${why}${here ? `&next=${encodeURIComponent(here)}` : ""}`);
  }
  // 열린 화면 밖의 v3 주소는 전부 막음 화면으로(이름을 아는 곳이면 그 이름으로)
  if (here && !isNine(here)) {
    const first = here.replace(`${V3_BASE}/`, "").split("?")[0].split("/")[0];
    redirect(notYetOf(first) ? notYetHref(first) : `${V3_BASE}/not-yet`);
  }
  // 임시 비밀번호로 들어온 사람 — 비밀번호를 바꿀 때까지 내 정보로 보낸다
  if (live.mustChangePassword && here && !here.startsWith(`${V3_BASE}/me`)) redirect(`${V3_BASE}/me?pw=1`);
  const u = live.user;
  const user = {
    id: u.id, name: u.name,
    // 팀장 항목(설정 · 성과 분석 · 정리 필요)은 **화면과 같은 함수**로 가린다 — isLeadUser
    lead: isLeadUser(u), admin: isAdmin(u), mustChange: live.mustChangePassword,
    roleLabel: `${roleLabel(u.role)}${u.adminGrant && u.role !== "admin" ? " · 관리자 권한" : ""}`,
  };
  // 서버에 Claude 키가 없으면 머리줄의 에이전트 버튼을 뺀다(「내 정보 › Claude 연결」에는 남는다)
  const agent = aiReady();
  return <Frame user={user} agent={agent}>{children}</Frame>;
}
