// 보고 글을 인쇄(=PDF 저장)한다 — 숨은 iframe 에 간단한 문서를 그려 브라우저 인쇄 창을 연다.
// 「PDF로 저장」은 브라우저 인쇄 창의 대상에서 고른다. 새 창을 열지 않아서 팝업 차단에 걸리지 않는다.
//   본문은 마크다운 몇 가지만 읽는다: `#` 제목 · `- ` 줄 · 빈 줄. 나머지는 그대로 문단.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function render(body: string): string {
  const out: string[] = [];
  let list = false;
  for (const raw of body.split("\n")) {
    const l = raw.trimEnd();
    const li = /^\s*[-*]\s+(.*)$/.exec(l);
    if (!li && list) { out.push("</ul>"); list = false; }
    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    if (h) out.push(`<h${h[1].length + 1}>${esc(h[2])}</h${h[1].length + 1}>`);
    else if (li) { if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${esc(li[1])}</li>`); }
    else if (l.trim()) out.push(`<p>${esc(l)}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("\n");
}

export interface PrintDoc { title: string; sub?: string; body: string }

export function printDocs(title: string, docs: PrintDoc[]): void {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4; margin: 18mm 16mm; }
    body { font-family: Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; color: #111; font-size: 11pt; line-height: 1.7; }
    section + section { page-break-before: always; }
    header { border-bottom: 1.5px solid #111; padding-bottom: 6px; margin-bottom: 14px; }
    header b { font-size: 15pt; } header small { display: block; color: #666; font-size: 9pt; margin-top: 2px; }
    h2 { font-size: 14pt; margin: 14px 0 6px; } h3 { font-size: 12pt; margin: 14px 0 4px; } h4 { font-size: 11pt; margin: 10px 0 4px; }
    ul { margin: 4px 0; padding-left: 18px; } p { margin: 4px 0; }
  </style></head><body>${docs.map((d) => `<section><header><b>${esc(d.title)}</b>${d.sub ? `<small>${esc(d.sub)}</small>` : ""}</header>${render(d.body)}</section>`).join("")}</body></html>`;
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(f);
  const w = f.contentWindow;
  if (!w) { f.remove(); return; }
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } finally { setTimeout(() => f.remove(), 1000); } }, 150);
}
