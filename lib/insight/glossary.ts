// 용어 · 출처 — 관리자 화면(eduinoai.kr/admin/reports)의 용어는 그대로, 뜻과 출처를 붙인다.
//   now: 지금 업무관리에 있음 / 아니면 수집 2차에서 들어옴. 화면마다 「?」 버튼과 숫자 이름 툴팁이 이걸 쓴다.
/** 숫자의 출처 — 화면의 출처 표(components/insight/charts.tsx SrcBadge)도 이 이름을 쓴다 */
export type Source = "AWS DB" | "AWS 지표" | "Vercel" | "직접 입력" | "계산" | "수집 2차";
export interface Gl { cat: string; term: string; plain: string; src: Source; now: boolean; where?: string }
export const GLOSS: Gl[] = [
  { cat: "회원 · 로그인", term: "가입 회원", plain: "탈퇴 · 내부 계정을 뺀 플랫폼 가입자 수", src: "AWS DB", now: true, where: "핵심 지표" },
  { cat: "회원 · 로그인", term: "최근 7일 접속", plain: "마지막 로그인이 7일 안인 회원 수", src: "AWS DB", now: true, where: "핵심 지표" },
  { cat: "회원 · 로그인", term: "활성지수", plain: "최근성 40 + 최근 14일 수업 40 + 30일 접속 20 (0~100). 60 이상 활발", src: "계산", now: true, where: "전체 데이터 → 회원" },
  { cat: "회원 · 로그인", term: "활성 주차율", plain: "가입 후 지난 주 중 한 번이라도 들어온 주의 비율 (관리자 통계 → 로그인)", src: "수집 2차", now: false },
  { cat: "회원 · 로그인", term: "세션 종료 사유", plain: "로그아웃 · 만료 · 탈퇴 · 접속 중 — 어떻게 나갔나", src: "수집 2차", now: false },
  { cat: "회원 · 로그인", term: "이용 시간", plain: "로그인부터 마지막 요청까지 (요청 없이 읽기만 한 시간은 빠짐)", src: "수집 2차", now: false },
  { cat: "이용권", term: "이용 중 이용권", plain: "기간 안이고 끝나지 않은 이용권 (곧 만료 포함)", src: "AWS DB", now: true, where: "전체 데이터 → 이용권" },
  { cat: "이용권", term: "2주 안 만료", plain: "14일 안에 끝나는 이용 중 이용권 — 연장 연락 대상", src: "AWS DB", now: true, where: "전체 데이터 → 이용권" },
  { cat: "이용권", term: "받고 시작 안 함", plain: "무료권 등을 받았지만 아직 「사용」을 안 누른 것 (시작 기한 안)", src: "AWS DB", now: true, where: "전체 데이터 → 이용권" },
  { cat: "이용권", term: "주문 현황", plain: "카페24 실제 결제 — 들어오면 추정 매출 대신 실제 매출로 계산", src: "수집 2차", now: false },
  { cat: "수업", term: "수업 횟수", plain: "교사가 수업을 연 횟수 (클래스 없이 연 수업 포함)", src: "AWS DB", now: true, where: "전체 데이터 → 클래스" },
  { cat: "수업", term: "클래스 활성지수", plain: "최근성 40 + 14일 수업 40 + 진도 20 — 클래스로 연 수업만 셈", src: "계산", now: true, where: "전체 데이터 → 클래스" },
  { cat: "수업", term: "학생 참여 수업 비율", plain: "학생이 1명 이상 들어온 수업 ÷ 전체 수업", src: "수집 2차", now: false },
  { cat: "수업", term: "정원 대비 실제 접속", plain: "최대 동시 접속 학생 ÷ 클래스 정원 (중앙값)", src: "수집 2차", now: false },
  { cat: "수업", term: "시간 제외 수업", plain: "챕터 기록이 없거나 24시간을 넘어 수업 시간 계산에서 뺀 수업", src: "수집 2차", now: false },
  { cat: "콘텐츠 학습", term: "평균 진도율", plain: "학습 단위(교사 × 상품)마다 진입한 마지막 챕터 ÷ 전체 챕터의 평균 (추정)", src: "수집 2차", now: false },
  { cat: "콘텐츠 학습", term: "전 챕터 진행 비율", plain: "모든 챕터에 들어가 본 학습 단위 ÷ 전체 학습 단위", src: "수집 2차", now: false },
  { cat: "콘텐츠 학습", term: "이탈 많은 지점", plain: "다음 챕터로 가지 않고 멈춘 학습 단위가 가장 많은 챕터", src: "수집 2차", now: false },
  { cat: "콘텐츠 학습", term: "챕터 소요 시간 중앙값", plain: "한 챕터에 머문 시간의 가운데 값 (1분~3시간만)", src: "수집 2차", now: false },
  { cat: "트래픽", term: "방문자 · 페이지뷰", plain: "Vercel 이 센 익명 방문자와 본 페이지 수 (학습 프로그램 · 플랫폼 화면)", src: "Vercel", now: true, where: "전체 데이터 → 방문" },
  { cat: "트래픽", term: "나가는 데이터", plain: "앱 서버(EC2)가 밖으로 보낸 양 — 많을수록 전송비", src: "수집 2차", now: false },
  { cat: "트래픽", term: "예상 전송비", plain: "나가는 데이터 × GB당 $0.126 (무료 100GB 차감 전)", src: "수집 2차", now: false },
  { cat: "인프라", term: "CPU 크레딧 잔량", plain: "순간 성능을 낼 수 있는 여유 — 0 이 되면 서버가 느려짐", src: "수집 2차", now: false },
  { cat: "인프라", term: "메모리 사용률", plain: "앱 서버 메모리를 얼마나 쓰고 있나", src: "수집 2차", now: false },
  { cat: "인프라", term: "DB 연결 수 · IOPS", plain: "DB 에 붙어 있는 연결 수 · 초당 DB 를 읽고 쓴 횟수", src: "수집 2차", now: false },
  { cat: "인프라", term: "남은 저장 공간", plain: "DB 디스크에 남은 용량", src: "수집 2차", now: false },
  { cat: "비용", term: "Vercel 비용", plain: "Vercel 청구 API — 서비스 · 프로젝트 · 날짜별, 매일 새벽 4시 갱신", src: "Vercel", now: true, where: "비용 · 매출" },
  { cat: "비용", term: "AWS 비용", plain: "지금은 요청서(청구서) 값, 수집 2차부터 Cost Explorer 자동", src: "직접 입력", now: true, where: "비용 · 매출" },
  { cat: "비용", term: "회원 1명당 월 비용", plain: "한 달 서버 · 운영비 ÷ 30일 안에 들어온 고객", src: "계산", now: true, where: "핵심 지표" },
];

