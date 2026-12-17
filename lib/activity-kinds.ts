// 활동 분류 라벨 (MD-P-2026-007) — 서버·클라이언트가 함께 쓰는 순수 상수.
// 새 알림 타입을 만들지 않고, 기존 (type, ref_type) 조합을 이 7종으로 갈라 표시한다.

export type ActivityKind = "mention" | "assign" | "reply" | "approval" | "deadline" | "decision" | "share" | "system";
export type Channel = "human" | "system";

export const ACTIVITY_KINDS: ActivityKind[] = [
  "mention", "assign", "reply", "approval", "deadline", "decision", "share", "system",
];

export const KIND_LABEL: Record<ActivityKind, string> = {
  mention: "멘션",
  assign: "배정",
  reply: "답글",
  approval: "승인 요청",
  deadline: "마감",
  decision: "결정",
  share: "공유",
  system: "시스템",
};

