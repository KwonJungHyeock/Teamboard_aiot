// 에이전트 지능 (PRD 12장) — Claude 하나만 쓴다(2026-12 · OpenAI 경로 · 데모 모드 정리).
// 키는 서버 환경변수(ANTHROPIC_API_KEY)에만 존재하며 클라이언트에 노출되지 않는다.
import Anthropic from "@anthropic-ai/sdk";

const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
const NO_KEY = "Claude 키(ANTHROPIC_API_KEY)가 연결되지 않았습니다.";

/** Claude 키가 있는가 */
export const aiReady = (): boolean => !!process.env.ANTHROPIC_API_KEY;
export const aiModel = (): string => ANTHROPIC_MODEL;

let anthropicClient: Anthropic | null = null;
function client(): Anthropic {
  if (!aiReady()) throw new Error(NO_KEY);
  return (anthropicClient ??= new Anthropic());
}

/** 글 한 편 — 시스템 지시 + 사용자 글을 받아 답 글을 돌려준다(주간 브리핑 · 성과 AI). 키가 없으면 던진다 */
export async function completeText(system: string, user: string): Promise<string> {
  const response = await client().messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 8192,
    system,
    messages: [{ role: "user", content: user }],
  });
  return response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

// ---------- 스트리밍 (월간 보고 AI 초안) ----------
// 글을 조각조각 흘려 보낸다. 거절(refusal)로 끝나면 오류를 던진다.
export async function* streamText(system: string, user: string): AsyncGenerator<string> {
  const c = client();
  const params = {
    model: ANTHROPIC_MODEL,
    max_tokens: 16000,
    system,
    messages: [{ role: "user" as const, content: user }],
  };
  // 안전 분류기가 거절하면 서버가 다른 모델로 이어 쓰게 한다(server-side fallback).
  // 이 기능을 모르는 환경이면 400 이 나므로, 그때만 한 번 빼고 다시 부른다.
  let stream;
  try {
    stream = c.beta.messages.stream({
      ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    } as unknown as Parameters<typeof c.beta.messages.stream>[0]);
    for await (const ev of stream) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield ev.delta.text;
    }
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    const plain = c.messages.stream(params);
    for await (const ev of plain) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield ev.delta.text;
    }
    const fin = await plain.finalMessage();
    if ((fin.stop_reason as string) === "refusal") throw new Error("AI 가 이 요청을 처리하지 않았습니다.");
    return;
  }
  const fin = await stream.finalMessage();
  if ((fin.stop_reason as string) === "refusal") throw new Error("AI 가 이 요청을 처리하지 않았습니다.");
}
