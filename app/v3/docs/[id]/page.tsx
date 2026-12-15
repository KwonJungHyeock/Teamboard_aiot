// 문서 한 장 — 페이지(글) 또는 표. key 로 페이지마다 새로 그린다(저장 상태가 다른 페이지로 새지 않게)
import { notFound } from "next/navigation";
import PageView from "@/components/ed/docs/PageView";

export default function V3Doc({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  return <PageView key={id} id={id} />;
}
