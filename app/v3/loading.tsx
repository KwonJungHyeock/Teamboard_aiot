// 메뉴를 누른 뒤 화면이 오기 전까지 — 상단 메뉴는 그대로 두고 본문 자리에만 「불러오는 중」.
export default function V3Loading() {
  return (
    <div className="ed-page" aria-busy="true">
      <div className="ed-loading" role="status"><i aria-hidden="true" />불러오는 중</div>
    </div>
  );
}
