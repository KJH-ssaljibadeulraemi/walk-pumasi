// 업무 규칙 상수: 숫자를 바꿀 때는 이 파일만 수정합니다.
// 1 발자국(P) = 10원. 원화 환산은 충전 화면에서만 보여줍니다.

export const SIZES = ['SMALL', 'MEDIUM', 'LARGE'];
export const SIZE_LABEL = { SMALL: '소형견', MEDIUM: '중형견', LARGE: '대형견' };

// 30분 기준 보호자 차감 발자국
export const COST_PER_30MIN = { SMALL: 1000, MEDIUM: 1500, LARGE: 2000 };

// 플랫폼 수수료 20% → 산책러 적립 80%
export const FEE_PERCENT = 20;

export const DURATIONS = [30, 60, 90];
export const MAX_DOGS_PER_WALK = 3;
export const MAX_LARGE_DOGS_PER_WALK = 2;

export const SIGNUP_BONUS = 3000;

export const PHOTO_MAX_BYTES = 300 * 1024; // 브라우저에서 512px로 줄여 보내므로 보통 30~80KB

export const CHARGE_MIN = 100;
export const CHARGE_STEP = 100;
export const CHARGE_MAX_PER_ONCE = 10000;
export const BALANCE_LIMIT = 50000;
export const WON_PER_POINT = 10;

export const CANCEL_DEADLINE_MS = 2 * 60 * 60 * 1000; // 매칭 후 취소는 시작 2시간 전까지
export const MAX_DAYS_AHEAD = 14;                      // 요청은 14일 이내 일정만
export const NO_SHOW_WINDOW_MS = 24 * 60 * 60 * 1000;  // 노쇼 신고는 시작 시간부터 산책 종료 후 24시간까지
export const CANCEL_FREE_MS = 15 * 60 * 1000;          // 매칭 후 15분 안에는 무료 취소(잘못 수락한 경우)
export const CANCEL_PENALTY_PERCENT = 10;              // 그 뒤 보호자 취소 시 걸어둔 발자국의 10%를 취소 수수료로

// 취소 수수료 나누기: 시간을 비워 둔 산책러 2/3, 플랫폼 1/3 (나누어떨어지지 않으면 산책러 쪽으로)
export function cancelPenalty(cost) {
  const penalty = Math.round(cost * CANCEL_PENALTY_PERCENT / 100);
  const platformShare = Math.floor(penalty / 3);
  return { penalty, walkerShare: penalty - platformShare, platformShare, refund: cost - penalty };
}

// 요청 금액 계산: 반려견별 크기 금액 합 × (시간 ÷ 30분)
export function priceWalk(sizes, durationMin) {
  const units = durationMin / 30;
  const perDog = sizes.map(s => COST_PER_30MIN[s] * units);
  const cost = perDog.reduce((a, b) => a + b, 0);
  const fee = cost * FEE_PERCENT / 100;
  return { perDog, cost, fee, reward: cost - fee };
}

// ---------- 커뮤니티 ----------
export const POST_CATEGORIES = ['ROUTE', 'BOAST', 'FREE'];          // 추천 산책로 · 우리 강아지 자랑 · 자유·질문
export const ROUTE_LEVELS = ['EASY', 'NORMAL', 'HARD'];              // 쉬움 · 보통 · 힘듦
export const ROUTE_MINUTES_MIN = 10;
export const ROUTE_MINUTES_MAX = 240;
export const POST_LIST_LIMIT = 60;
export const POST_SEARCH_MAX = 30;

// 휴대전화 번호: 010·011·016·017·018·019로 시작하는 10~11자리 (하이픈·공백은 저장 전에 뺍니다)
export const PHONE_PATTERN = /^01[016789]\d{7,8}$/;

// ---------- 게시글 신고 ----------
export const REPORT_REASONS = ['SPAM', 'ABUSE', 'PRIVACY', 'ETC'];  // 광고·도배 / 욕설·비방 / 개인정보 노출 / 기타
export const REPORT_AUTO_HIDE = 3;   // 검토 대기 신고가 이만큼 쌓이면 관리자 확인 전까지 자동으로 숨깁니다.
export const REPORT_DETAIL_MAX = 200;
export const MODERATION_NOTE_MAX = 200;

// ---------- 채팅 ----------
export const CHAT_MAX = 500;          // 메시지 1개 최대 글자 수
export const CHAT_PAGE = 200;         // 대화방에서 한 번에 불러오는 최근 메시지 수
