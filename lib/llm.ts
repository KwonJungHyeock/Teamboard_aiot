// 에이전트 지능 (PRD 12장) — 공급자 교체 가능 레이어.
// LLM_PROVIDER(openai|anthropic)로 선택. 미지정 시 설정된 API 키 기준 자동 선택.
// 키는 서버 환경변수에만 존재하며 클라이언트에 노출되지 않는다.
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-5.1";

type Provider = "anthropic" | "openai" | "mock";

function resolveProvider(): Provider {
  const explicit = process.env.LLM_PROVIDER;
  if (explicit === "openai" || explicit === "anthropic" || explicit === "mock") return explicit;
  // 2026-10 — Claude 키가 있으면 Claude 가 먼저다(두 키가 다 있으면 Claude)
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.OPENAI_API_KEY) return "openai";
  // 키가 하나도 없으면 데모 모드 — 승인 게이트 흐름을 키 없이 시험할 수 있게 함
  return "mock";
}

/** LLM 키 미연결(데모 모드) 여부 — 승인 대기 등에서 "데모 초안" 표기용. */
export function isDemoMode(): boolean {
  return resolveProvider() === "mock";
}

// ---------- 프롬프트 (공급자 무관) ----------

// ---------- 공급자별 호출 ----------

let anthropicClient: Anthropic | null = null;
async function completeWithAnthropic(system: string, user: string): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다.");
  }
  if (!anthropicClient) anthropicClient = new Anthropic();
  const response = await anthropicClient.messages.create({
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

let openaiClient: OpenAI | null = null;
async function completeWithOpenAI(system: string, user: string): Promise<string> {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY 환경변수가 설정되지 않았습니다.");
  }
  if (!openaiClient) openaiClient = new OpenAI();
  const response = await openaiClient.chat.completions.create({
    model: OPENAI_MODEL,
    max_completion_tokens: 8192,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  return (response.choices[0]?.message?.content ?? "").trim();
}

// ---------- 공개 인터페이스 ----------

/**
 * 글 한 편 — 시스템 지시 + 사용자 글을 받아 답 글을 돌려준다(주간 브리핑 · `lib/brief.ts`).
 * 키가 없으면(데모) 던진다 — 부르는 쪽이 `isDemoMode()` 로 먼저 갈라야 한다.
 */
export async function completeText(system: string, user: string): Promise<string> {
  const provider = resolveProvider();
  if (provider === "mock") throw new Error("LLM 키가 연결되지 않았습니다(데모 모드).");
  return provider === "openai" ? completeWithOpenAI(system, user) : completeWithAnthropic(system, user);
}

export interface DraftResult {
  title: string;
  body: string;
}

// ---------- 스트리밍 (2026-10 리디자인 · 월간 보고 AI 초안) ----------
//
// 글을 조각조각 흘려 보낸다. Claude 가 아니면(OpenAI · 데모) 완성된 글을 잘라서 흘린다 —
// 화면은 공급자를 몰라도 된다. 거절(refusal)로 끝나면 오류를 던진다.
export async function* streamText(system: string, user: string, demo: () => string): AsyncGenerator<string> {
  const provider = resolveProvider();
  if (provider === "anthropic") {
    if (!anthropicClient) anthropicClient = new Anthropic();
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
      stream = anthropicClient.beta.messages.stream({
        ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      } as unknown as Parameters<typeof anthropicClient.beta.messages.stream>[0]);
      for await (const ev of stream) {
        if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield ev.delta.text;
      }
    } catch (e) {
      if (!(e instanceof Anthropic.BadRequestError)) throw e;
      const plain = anthropicClient.messages.stream(params);
      for await (const ev of plain) {
        if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield ev.delta.text;
      }
      const fin = await plain.finalMessage();
      if ((fin.stop_reason as string) === "refusal") throw new Error("AI 가 이 요청을 처리하지 않았습니다.");
      return;
    }
    const fin = await stream.finalMessage();
    if ((fin.stop_reason as string) === "refusal") throw new Error("AI 가 이 요청을 처리하지 않았습니다.");
    return;
  }
  const text = provider === "openai" ? await completeWithOpenAI(system, user) : demo();
  for (let i = 0; i < text.length; i += 12) {
    yield text.slice(i, i + 12);
    if (provider === "mock") await new Promise((r) => setTimeout(r, 18));
  }
}

/** 지금 쓰는 공급자 · 모델 — 화면에 「데모」 표시를 할지 정한다 */
export function llmInfo(): { provider: Provider; model: string | null } {
  const p = resolveProvider();
  return { provider: p, model: p === "anthropic" ? ANTHROPIC_MODEL : p === "openai" ? OPENAI_MODEL : null };
}
