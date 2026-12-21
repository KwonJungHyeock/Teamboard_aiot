"use client";

// 인사이트 화면들이 같은 플랫폼 숫자를 따로 부르지 않게 — 주소별로 잠깐(5분) 같은 응답을 나눠 쓴다.
//   플랫폼 숫자는 하루 한 번(새벽) 바뀐다 — 탭을 오갈 때마다 142KB 를 다시 받지 않게 60초 → 5분(2026-12-21).
//   흐름 줄기 · 핵심 지표 · 분석 · 고객 응대가 한 화면에 함께 떠도 /api/ed/platform 은 한 번만 부르고, 접속기록도 한 줄만 남는다.
//   고친 뒤에는 { fresh: true } 로 새로 부른다.
import { api } from "@/components/common/ui";

const TTL = 5 * 60_000;
const memo = new Map<string, { at: number; p: Promise<unknown> }>();

export function pfGet<T>(url: string, opt?: { fresh?: boolean }): Promise<T> {
  const hit = memo.get(url);
  if (hit && !opt?.fresh && Date.now() - hit.at < TTL) return hit.p as Promise<T>;
  const p = api<T>(url);
  memo.set(url, { at: Date.now(), p });
  p.catch(() => { if (memo.get(url)?.p === p) memo.delete(url); });
  return p;
}
