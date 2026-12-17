import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const defaultDbPath = fileURLToPath(new URL('../data/app.sqlite', import.meta.url));
export const PLATFORM_USERNAME = '__platform__';

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

const SCHEMA = `
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN ('USER','ADMIN','SYSTEM')),
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
  sido TEXT NOT NULL DEFAULT '',
  sigungu TEXT NOT NULL DEFAULT '',
  dong TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',  -- 산책 중 비상 연락처(숫자만). 매칭된 상대에게만 보여줍니다.
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS breeds (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  size TEXT NOT NULL CHECK(size IN ('SMALL','MEDIUM','LARGE'))
);

CREATE TABLE IF NOT EXISTS dogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  breed_id INTEGER REFERENCES breeds(id),
  breed_name TEXT NOT NULL,
  size TEXT NOT NULL CHECK(size IN ('SMALL','MEDIUM','LARGE')),
  note TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

-- 반려견 사진: 반려견 1마리당 1장. DB에 함께 저장해 반려견 정보와 같은 트랜잭션으로 처리합니다.
CREATE TABLE IF NOT EXISTS dog_photos (
  dog_id INTEGER PRIMARY KEY REFERENCES dogs(id),
  mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS walk_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  sido TEXT NOT NULL,
  sigungu TEXT NOT NULL,
  dong TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  duration_min INTEGER NOT NULL CHECK(duration_min IN (30,60,90)),
  place TEXT NOT NULL,
  memo TEXT NOT NULL DEFAULT '',
  cost INTEGER NOT NULL CHECK(cost > 0),
  reward INTEGER NOT NULL CHECK(reward > 0),
  fee INTEGER NOT NULL CHECK(fee >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','MATCHED','COMPLETED','CANCELLED','NO_SHOW')),
  walker_id INTEGER REFERENCES users(id),
  matched_at TEXT,   -- 수락(매칭)된 시각: 15분 무료 취소 기준
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  CHECK(cost = reward + fee),
  CHECK((status IN ('MATCHED','COMPLETED','NO_SHOW')) = (walker_id IS NOT NULL) OR status = 'CANCELLED')
);

-- 요청 시점의 크기·금액을 스냅샷으로 저장합니다.
CREATE TABLE IF NOT EXISTS walk_request_dogs (
  request_id INTEGER NOT NULL REFERENCES walk_requests(id),
  dog_id INTEGER NOT NULL REFERENCES dogs(id),
  size_at_request TEXT NOT NULL CHECK(size_at_request IN ('SMALL','MEDIUM','LARGE')),
  cost_at_request INTEGER NOT NULL CHECK(cost_at_request > 0),
  PRIMARY KEY(request_id, dog_id)
);

CREATE TABLE IF NOT EXISTS walk_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES walk_requests(id),
  walker_id INTEGER NOT NULL REFERENCES users(id),
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REJECTED','WITHDRAWN')),
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  UNIQUE(request_id, walker_id)
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK(amount > 0),
  price_krw INTEGER NOT NULL CHECK(price_krw > 0),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  UNIQUE(user_id, idempotency_key)
);

-- 발자국 장부: users.points = 해당 사용자 amount 합계가 항상 성립해야 합니다.
CREATE TABLE IF NOT EXISTS point_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK(type IN ('SIGNUP','PURCHASE','HOLD','REFUND','REWARD','FEE')),
  amount INTEGER NOT NULL CHECK(amount <> 0),
  balance_after INTEGER NOT NULL CHECK(balance_after >= 0),
  request_id INTEGER REFERENCES walk_requests(id),
  purchase_id INTEGER REFERENCES purchases(id),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS request_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES walk_requests(id),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK(action IN ('CREATE','APPLY','WITHDRAW','ACCEPT','CANCEL','COMPLETE','WALKER_CANCEL','NO_SHOW')),
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

-- 커뮤니티: 추천 산책로(ROUTE) · 우리 강아지 자랑(BOAST) · 자유·질문(FREE)
-- 글의 지역은 작성 당시 작성자의 동네를 스냅샷으로 저장합니다. (동네를 바꿔도 글 위치는 그대로)
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK(category IN ('ROUTE','BOAST','FREE')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  sido TEXT NOT NULL,
  sigungu TEXT NOT NULL,
  dong TEXT NOT NULL,
  route_place TEXT,
  route_minutes INTEGER CHECK(route_minutes IS NULL OR route_minutes BETWEEN 10 AND 240),
  route_level TEXT CHECK(route_level IS NULL OR route_level IN ('EASY','NORMAL','HARD')),
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
  -- 신고 누적 또는 관리자 판단으로 숨긴 글: 작성자·관리자만 볼 수 있습니다.
  is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0,1)),
  created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  -- 추천 산책로만 출발 지점·소요 시간·난이도를 가집니다.
  CHECK((category = 'ROUTE') = (route_place IS NOT NULL AND route_minutes IS NOT NULL AND route_level IS NOT NULL)),
  CHECK(category = 'ROUTE' OR (route_place IS NULL AND route_minutes IS NULL AND route_level IS NULL))
);

CREATE TABLE IF NOT EXISTS post_photos (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id),
  mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS post_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id),
  author_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

-- 추천(좋아요): 한 사람이 한 글에 한 번만. 기본키로 중복을 막습니다.
CREATE TABLE IF NOT EXISTS post_likes (
  post_id INTEGER NOT NULL REFERENCES posts(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT ${NOW},
  PRIMARY KEY(post_id, user_id)
);

-- 게시글 신고: 한 사람이 한 글을 한 번만 신고합니다. 관리자 처리 전에는 PENDING.
--   ACCEPTED = 신고가 받아들여져 글을 숨김, REJECTED = 문제없다고 보고 글을 유지
CREATE TABLE IF NOT EXISTS post_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id),
  reporter_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK(reason IN ('SPAM','ABUSE','PRIVACY','ETC')),
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REJECTED')),
  resolved_by INTEGER REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  UNIQUE(post_id, reporter_id),
  CHECK(reason <> 'ETC' OR length(detail) >= 2),
  CHECK((status = 'PENDING') = (resolved_at IS NULL))
);

-- 숨김·복구 기록: 자동 숨김(AUTO_HIDE)은 처리자가 없습니다.
CREATE TABLE IF NOT EXISTS post_moderation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id),
  admin_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL CHECK(action IN ('AUTO_HIDE','HIDE','RESTORE')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ${NOW},
  CHECK((action = 'AUTO_HIDE') = (admin_id IS NULL))
);

-- 산책 요청별 1:1 채팅: 대화방 = (요청, 산책러). 보내는 사람은 보호자 또는 그 산책러.
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES walk_requests(id),
  walker_id INTEGER NOT NULL REFERENCES users(id),
  sender_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX IF NOT EXISTS idx_chat_room ON chat_messages(request_id, walker_id, id);
CREATE INDEX IF NOT EXISTS idx_chat_walker ON chat_messages(walker_id, id);

CREATE INDEX IF NOT EXISTS idx_reports_post ON post_reports(post_id, status);
CREATE INDEX IF NOT EXISTS idx_moderation_post ON post_moderation(post_id, id);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category, is_deleted, id);
CREATE INDEX IF NOT EXISTS idx_posts_region ON posts(sido, sigungu, is_deleted);
CREATE INDEX IF NOT EXISTS idx_comments_post ON post_comments(post_id, id);
CREATE INDEX IF NOT EXISTS idx_requests_status_time ON walk_requests(status, start_at);
CREATE INDEX IF NOT EXISTS idx_requests_region ON walk_requests(sido, sigungu, status);
CREATE INDEX IF NOT EXISTS idx_applications_walker ON walk_applications(walker_id, status);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON point_ledger(user_id, id);
`;

const BREEDS = [
  ['말티즈', 'SMALL'], ['토이 푸들', 'SMALL'], ['포메라니안', 'SMALL'], ['치와와', 'SMALL'],
  ['시츄', 'SMALL'], ['요크셔테리어', 'SMALL'], ['비숑 프리제', 'SMALL'], ['닥스훈트', 'SMALL'], ['말티푸', 'SMALL'],
  ['비글', 'MEDIUM'], ['웰시코기', 'MEDIUM'], ['시바견', 'MEDIUM'], ['진돗개', 'MEDIUM'], ['보더콜리', 'MEDIUM'],
  ['프렌치불독', 'MEDIUM'], ['코카스파니엘', 'MEDIUM'], ['스피츠', 'MEDIUM'],
  ['골든리트리버', 'LARGE'], ['래브라도리트리버', 'LARGE'], ['시베리안허스키', 'LARGE'],
  ['사모예드', 'LARGE'], ['저먼셰퍼드', 'LARGE'], ['알래스칸 말라뮤트', 'LARGE']
];

export function openDb(path = defaultDbPath) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  // CREATE TABLE IF NOT EXISTS는 기존 테이블을 바꾸지 않으므로, 노쇼 규칙 추가 전 DB면 다시 만들도록 안내합니다.
  const reqSql = db.prepare("SELECT sql FROM sqlite_master WHERE name='walk_requests'").get()?.sql || '';
  if (!reqSql.includes('NO_SHOW')) {
    db.close();
    throw new Error('DB 스키마가 이전 버전입니다. npm run db:reset -- --yes 로 다시 만든 뒤 예시 데이터를 넣어주세요.');
  }
  // 비상 연락처 추가 전 DB: 데이터를 지우지 않고 열만 추가합니다.
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'phone'))
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  // 취소 수수료 추가 전 DB: 매칭 시각 열을 추가하고, 매칭 중인 요청은 마지막 수락 이력 시각으로 채웁니다.
  if (!db.prepare('PRAGMA table_info(walk_requests)').all().some(c => c.name === 'matched_at')) {
    db.exec('ALTER TABLE walk_requests ADD COLUMN matched_at TEXT');
    db.exec(`UPDATE walk_requests SET matched_at=(SELECT MAX(h.created_at) FROM request_history h WHERE h.request_id=walk_requests.id AND h.action='ACCEPT')
      WHERE status='MATCHED'`);
  }
  // 게시글 신고 추가 전 DB: 숨김 열만 추가합니다(신고 표는 위 CREATE TABLE IF NOT EXISTS로 생김).
  if (!db.prepare('PRAGMA table_info(posts)').all().some(c => c.name === 'is_hidden'))
    db.exec('ALTER TABLE posts ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0,1))');
  db.exec('BEGIN');
  try {
    const insertBreed = db.prepare('INSERT OR IGNORE INTO breeds(id,name,size) VALUES (?,?,?)');
    BREEDS.forEach(([name, size], i) => insertBreed.run(i + 1, name, size));
    // 수수료를 적립받는 플랫폼 계정 (로그인 불가)
    db.prepare(`INSERT OR IGNORE INTO users(username,name,role,salt,password_hash,points)
      VALUES (?, '플랫폼', 'SYSTEM', '-', '-', 0)`).run(PLATFORM_USERNAME);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return db;
}
