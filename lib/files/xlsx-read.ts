// 엑셀(.xlsx) 읽기 — 화면 쪽. 시트 이름 → { "A5": 값 } 로 돌려준다.
// xlsx 는 XML 몇 개를 zip 으로 묶은 것이라 fflate(zip) + DOMParser 로 충분하다(내보내기 lib/files/xlsx.ts 와 같은 방식).
// 수식 칸은 저장된 값(<v>)을 읽는다. 날짜는 숫자(엑셀 일련번호) 그대로다.
import { strFromU8, unzipSync } from "fflate";

export type XCell = string | number;
export type XSheets = Record<string, Record<string, XCell>>;

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const kids = (n: Element | Document, tag: string) => Array.from(n.getElementsByTagName(tag));

export function readXlsx(buf: ArrayBuffer): XSheets {
  const files = unzipSync(new Uint8Array(buf));
  const get = (p: string) => (files[p] ? strFromU8(files[p]) : "");
  if (!get("xl/workbook.xml")) throw new Error("엑셀(.xlsx) 파일이 아닙니다.");
  const shared = kids(xml(get("xl/sharedStrings.xml") || "<sst/>"), "si").map((si) => kids(si, "t").map((t) => t.textContent ?? "").join(""));
  const rels = new Map(kids(xml(get("xl/_rels/workbook.xml.rels")), "Relationship").map((r) => [r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? ""]));
  const out: XSheets = {};
  for (const sh of kids(xml(get("xl/workbook.xml")), "sheet")) {
    const name = sh.getAttribute("name") ?? "";
    const rid = sh.getAttribute("r:id") ?? sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? "";
    const target = (rels.get(rid) ?? "").replace(/^\/?(xl\/)?/, "");
    const doc = xml(get(`xl/${target}`));
    const cells: Record<string, XCell> = {};
    for (const c of kids(doc, "c")) {
      const ref = c.getAttribute("r") ?? "", t = c.getAttribute("t");
      let v: XCell | null = null;
      if (t === "s") v = shared[Number(kids(c, "v")[0]?.textContent ?? -1)] ?? null;
      else if (t === "inlineStr") v = kids(c, "t").map((x) => x.textContent ?? "").join("");
      else if (t === "str" || t === "b" || t === "e") v = kids(c, "v")[0]?.textContent ?? null;
      else { const s = kids(c, "v")[0]?.textContent; v = s === undefined || s === null || s === "" ? null : Number(s); }
      if (v !== null && v !== "") cells[ref] = v;
    }
    out[name] = cells;
  }
  return out;
}
