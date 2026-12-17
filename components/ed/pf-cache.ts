"use client";

// 인사이트 화면들이 같은 플랫폼 숫자를 따로 부르지 않게 — 주소별로 잠깐(60초) 같은 응답을 나눠 쓴다.
//   흐름 줄기 · 핵심 지표 · 분석 · 고객 응대가 한 화면에 함께 떠도 /api/ed/platform 은 한 번만 부르고, 접속기록도 한 줄만 남는다.
//   고친 뒤에는 pfDrop() 으로 비우거나 { fresh: true } 로 새로 부른다.
import { api } from "./ui";

const TTL = 60_000;
const memo = new Map<string, { at: number; p: Promise<unknown> }>();

export function pfGet<T>(url: string, opt?: { fresh?: boolean }): Promise<T> {
  const hit = memo.get(url);
  if (hit && !opt?.fresh && Date.now() - hit.at < TTL) return hit.p as Promise<T>;
  const p = api<T>(url);
  memo.set(url, { at: Date.now(), p });
  p.catch(() => { if (memo.get(url)?.p === p) memo.delete(url); });
  return p;
}

export function pfDrop(prefix = "/api/ed/platform") {
  for (const k of Array.from(memo.keys())) if (k.startsWith(prefix)) memo.delete(k);
}
