// 페이지 종류 표시 — 단색 선화(글 · 시트 · 회의록). 그림은 styles/docs.css 의 .dc-mk 가 그린다
import { docKind, KIND_WORD } from "./shared";

export function DocMark({ n }: { n: { icon: string; kind: string } }) {
  const k = docKind(n);
  return <i className={`dc-mk ${k}`} title={KIND_WORD[k]} aria-hidden="true" />;
}
