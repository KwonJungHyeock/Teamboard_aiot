// 없어진 기능 · 열 수 없는 화면 — 무엇이 대신하는지와 갈 길.
import Link from "next/link";
import { notYetOf, NOT_YET_BACK } from "@/lib/nav/not-yet";

export const dynamic = "force-dynamic";

export default function NotYet({ searchParams }: { searchParams: { k?: string } }) {
  const s = notYetOf(searchParams.k);
  return (
    <div className="ed-page">
      <div className="ed-head"><h1 className="ed-h1">{s ? s.label : "열 수 없는 화면"}</h1></div>
      <section className="ed-sec q" style={{ alignItems: "flex-start" }}>
        <div className="ed-empty">{s ? <>없어진 기능입니다 · 대신 <b>{s.instead.label}</b>에서 하세요</> : "없는 주소이거나 없어진 기능입니다"}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {s && <Link className="ed-btn pri" href={s.instead.href}>{s.instead.label} 열기</Link>}
          <Link className={s ? "ed-btn" : "ed-btn pri"} href={NOT_YET_BACK.href}>{NOT_YET_BACK.label}</Link>
        </div>
      </section>
    </div>
  );
}
