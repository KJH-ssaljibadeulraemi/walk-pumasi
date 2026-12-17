import express from 'express';
import { fileURLToPath } from 'node:url';
import { createAuth, publicUser } from './auth.js';
import { createRepository } from './repository.js';
import { createService } from './service.js';
import { AppError, bad, missing, forbidden, josa } from './errors.js';
import * as R from './rules.js';
import { REGIONS, DONG_PATTERN } from './regions.js';

// ---------- 입력 형식 검사 (값의 업무 규칙은 service.js에서 검사) ----------
function positiveId(value) {
  if (!/^[1-9]\d{0,9}$/.test(String(value))) throw bad();
  return Number(value);
}
function body(req, spec) {
  const b = req.body === undefined ? {} : req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad();
  const unknown = Object.keys(b).filter(k => !(k in spec));
  if (unknown.length) throw bad(`허용하지 않는 항목입니다: ${unknown.join(', ')}`);
  const out = {};
  for (const [key, check] of Object.entries(spec)) out[key] = check(b[key], key);
  return out;
}
const text = (label, min, max, { optional = false, pattern } = {}) => (v) => {
  if (v === undefined || v === null || v === '') {
    if (optional) return '';
    throw bad(`${josa(label, '을를')} 입력해주세요.`);
  }
  if (typeof v !== 'string') throw bad(`${label} 형식이 올바르지 않습니다.`);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad(`${josa(label, '은는')} ${min}~${max}자로 입력해주세요.`);
  if (pattern && !pattern.test(s)) throw bad(`${label} 형식이 올바르지 않습니다.`);
  return s;
};
const int = (label, { optional = false } = {}) => (v) => {
  if (v === undefined || v === null) { if (optional) return null; throw bad(`${josa(label, '을를')} 입력해주세요.`); }
  if (!Number.isSafeInteger(v)) throw bad(`${josa(label, '은는')} 정수여야 합니다.`);
  return v;
};
const oneOf = (label, values, { optional = false } = {}) => (v) => {
  if (v === undefined || v === null) { if (optional) return null; throw bad(`${josa(label, '을를')} 선택해주세요.`); }
  if (!values.includes(v)) throw bad(`${label} 값이 올바르지 않습니다.`);
  return v;
};
const idList = label => (v) => {
  if (!Array.isArray(v) || v.some(x => !Number.isSafeInteger(x) || x < 1)) throw bad(`${josa(label, '을를')} 선택해주세요.`);
  return v;
};

// 휴대전화: 하이픈·공백을 빼고 숫자만 저장합니다.
const phone = (v) => {
  if (typeof v !== 'string' || !v.trim()) throw bad('비상 연락처(휴대전화 번호)를 입력해주세요.');
  const digits = v.replace(/[-\s]/g, '');
  if (!R.PHONE_PATTERN.test(digits)) throw bad('휴대전화 번호 형식이 올바르지 않습니다. (예: 010-1234-5678)');
  return digits;
};
const photoField = (v) => { if (v === undefined || v === null) return v; if (typeof v !== 'string') throw bad('사진 형식이 올바르지 않습니다.'); return v; };

const postSpec = {
  category: oneOf('게시판 분류', R.POST_CATEGORIES),
  title: text('제목', 2, 60),
  body: text('내용', 2, 2000),
  routePlace: text('출발 지점', 2, 60, { optional: true }),
  routeMinutes: int('소요 시간', { optional: true }),
  routeLevel: oneOf('난이도', R.ROUTE_LEVELS, { optional: true }),
  photo: photoField
};

const regionSpec = {
  sido: text('시·도', 2, 20),
  sigungu: text('시·군·구', 2, 20),
  dong: text('동·읍·면', 2, 13, { pattern: DONG_PATTERN })
};

const dogSpec = {
  name: text('이름', 1, 20),
  breedId: int('견종', { optional: true }),
  breedName: text('견종 이름', 1, 20, { optional: true }),
  size: oneOf('크기', R.SIZES, { optional: true }),
  note: text('특이사항', 0, 200, { optional: true }),
  photo: photoField
};

export function createApp({ db, secret, now }) {
  const app = express();
  const repo = createRepository(db);
  const auth = createAuth(db, secret);
  const service = createService(repo, { now });
  const login = auth.middleware;

  app.disable('x-powered-by');
  // 반려견·글 등록/수정만 사진(base64)이 들어오므로 본문 한도를 크게, 나머지는 작게 둡니다.
  const smallJson = express.json({ limit: '16kb' }), photoJson = express.json({ limit: '512kb' });
  const withPhoto = path => path.startsWith('/api/dogs') || /^\/api\/posts(\/\d+)?$/.test(path);
  app.use((req, res, next) => (withPhoto(req.path) ? photoJson : smallJson)(req, res, next));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/config', (_req, res) => res.json({
    costPer30Min: R.COST_PER_30MIN, feePercent: R.FEE_PERCENT, durations: R.DURATIONS,
    maxDogs: R.MAX_DOGS_PER_WALK, maxLargeDogs: R.MAX_LARGE_DOGS_PER_WALK, signupBonus: R.SIGNUP_BONUS,
    charge: { min: R.CHARGE_MIN, step: R.CHARGE_STEP, maxPerOnce: R.CHARGE_MAX_PER_ONCE, balanceLimit: R.BALANCE_LIMIT, wonPerPoint: R.WON_PER_POINT },
    serverTime: service.nowIso()
  }));

  // ---------- 인증 ----------
  app.post('/api/auth/signup', (req, res) => {
    const b = body(req, {
      username: text('아이디', 4, 20, { pattern: /^[a-z0-9_]+$/ }),
      name: text('닉네임', 1, 20),
      password: (v) => { if (typeof v !== 'string' || v.length < 8 || v.length > 72) throw bad('비밀번호는 8~72자로 입력해주세요.'); return v; },
      phone,
      ...regionSpec
    });
    const user = service.signup(b);
    res.status(201).json({ accessToken: auth.issue(user), user });
  });
  app.post('/api/auth/login', (req, res) => {
    const b = body(req, {
      username: text('아이디', 1, 40),
      password: (v) => { if (typeof v !== 'string' || !v || v.length > 100) throw bad('비밀번호를 입력해주세요.'); return v; }
    });
    res.json(auth.login(b.username, b.password));
  });
  app.get('/api/me', login, (req, res) => res.json(req.user));
  app.put('/api/me/region', login, (req, res) => res.json(service.updateRegion(req.user, body(req, regionSpec))));
  app.put('/api/me/phone', login, (req, res) => res.json(service.updatePhone(req.user, body(req, { phone }).phone)));
  app.get('/api/regions', (_req, res) => res.json(REGIONS));
  app.get('/api/me/ledger', login, (req, res) => res.json(repo.ledger(req.user.id)));

  // ---------- 채팅 (산책 요청별 1:1, 대화방 = 요청 + 산책러) ----------
  app.get('/api/chats', login, (req, res) => res.json(repo.chatRooms(req.user.id)));
  app.get('/api/chats/unread', login, (req, res) => res.json({ unread: repo.chatUnread(req.user.id) }));
  // ?after=마지막 메시지 번호 → 그 뒤 메시지만 (화면이 몇 초마다 새 메시지를 확인할 때 사용). 열면 상대 메시지를 읽음 처리.
  app.get('/api/requests/:id/chats/:walkerId', login, (req, res) => {
    const after = req.query.after === undefined ? 0 : Number(req.query.after);
    if (!Number.isSafeInteger(after) || after < 0) throw bad('after는 0 이상의 정수여야 합니다.');
    res.json(service.chatRoom(req.user, positiveId(req.params.id), positiveId(req.params.walkerId), { afterId: after }));
  });
  app.post('/api/requests/:id/chats/:walkerId', login, (req, res) => {
    const id = positiveId(req.params.id), walkerId = positiveId(req.params.walkerId);
    const b = body(req, { body: text('메시지', 1, R.CHAT_MAX) });
    res.status(201).json(service.sendChat(req.user, id, walkerId, b.body));
  });
  app.get('/api/me/requests', login, (req, res) => res.json(repo.requestsOfOwner(req.user.id)));
  app.get('/api/me/applications', login, (req, res) => res.json(repo.applicationsOf(req.user.id)));
  app.get('/api/me/walks', login, (req, res) => res.json(repo.requestsOfWalker(req.user.id)));

  // ---------- 견종 · 반려견 ----------
  app.get('/api/breeds', (_req, res) => res.json(repo.breeds()));
  app.get('/api/dogs', login, (req, res) => res.json(repo.dogsOf(req.user.id)));
  app.post('/api/dogs', login, (req, res) => res.status(201).json(service.createDog(req.user, body(req, dogSpec))));
  app.put('/api/dogs/:id', login, (req, res) => res.json(service.updateDog(req.user, positiveId(req.params.id), body(req, dogSpec))));
  // 사진은 목록(비로그인 포함)에서도 보이므로 공개합니다. ?v=수정시각 으로 바뀔 때만 새로 받습니다.
  app.get('/api/dogs/:id/photo', (req, res) => {
    const p = repo.dogPhoto(positiveId(req.params.id));
    if (!p) throw missing('사진');
    res.set({ 'Content-Type': p.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(p.data));
  });
  app.delete('/api/dogs/:id', login, (req, res) => res.json(service.deactivateDog(req.user, positiveId(req.params.id))));

  // ---------- 산책 요청 ----------
  // 로그인했으면 내 동네 기준(scope=sigungu 기본), 아니면 전체
  const optionalLogin = (req, res, next) => req.get('Authorization') ? login(req, res, next) : next();
  app.get('/api/requests', optionalLogin, (req, res) => {
    const scope = req.query.scope ?? (req.user ? 'sigungu' : 'all');
    if (!['all', 'sigungu', 'dong'].includes(scope)) throw bad('scope는 all, sigungu, dong 중 하나입니다.');
    if (scope !== 'all' && !req.user) throw new AppError(401, 'TOKEN_REQUIRED', '내 동네 보기는 로그인이 필요합니다.');
    res.json(repo.openRequests(service.nowIso(), { scope, ...(req.user?.region || {}) }));
  });
  app.get('/api/requests/:id', login, (req, res) => {
    const r = repo.request(positiveId(req.params.id));
    if (!r) throw missing('산책 요청');
    const isOwner = r.ownerId === req.user.id;
    res.json({
      ...r,
      viewer: { isOwner, isWalker: r.walkerId === req.user.id },
      // 지원자 목록은 보호자만, 산책러는 자기 지원서만 볼 수 있습니다.
      applications: isOwner ? repo.applicationsFor(r.id) : undefined,
      // 보호자가 지금 취소하면 돌려받는 발자국(15분 무료 취소, 이후 10% 수수료)
      cancelQuote: isOwner && (r.status === 'OPEN' || r.status === 'MATCHED') ? service.cancelQuote(r) : undefined,
      myApplication: isOwner ? undefined : (repo.applicationByWalker(r.id, req.user.id) || null),
      // 비상 연락처: 매칭된 산책의 보호자 ↔ 산책러에게만 상대 번호 공개
      contact: service.requestContact(req.user, r)
    });
  });
  app.get('/api/requests/:id/history', login, (req, res) => {
    const r = repo.request(positiveId(req.params.id));
    if (!r) throw missing('산책 요청');
    if (r.ownerId !== req.user.id && r.walkerId !== req.user.id) throw forbidden('보호자와 매칭된 산책러만 이력을 볼 수 있습니다.');
    res.json(repo.history(r.id));
  });
  app.post('/api/requests', login, (req, res) => {
    const b = body(req, {
      dogIds: idList('반려견'),
      startAt: text('시작 시간', 10, 40),
      durationMin: oneOf('산책 시간', R.DURATIONS),
      place: text('만나는 장소', 2, 60),
      memo: text('메모', 0, 300, { optional: true })
    });
    const r = service.createRequest(req.user, b);
    res.status(201).location(`/api/requests/${r.id}`).json(r);
  });
  app.post('/api/requests/:id/apply', login, (req, res) => {
    const id = positiveId(req.params.id);
    const b = body(req, { message: text('지원 메시지', 0, 200, { optional: true }) });
    res.status(201).json(service.apply(req.user, id, b.message));
  });
  for (const [path, action] of [['cancel', 'cancel'], ['complete', 'complete'], ['walker-cancel', 'walkerCancel'], ['no-show', 'reportNoShow']]) {
    app.post(`/api/requests/:id/${path}`, login, (req, res) => {
      const id = positiveId(req.params.id); body(req, {});
      res.json(service[action](req.user, id));
    });
  }
  for (const action of ['accept', 'withdraw']) {
    app.post(`/api/applications/:id/${action}`, login, (req, res) => {
      const id = positiveId(req.params.id); body(req, {});
      res.json(service[action](req.user, id));
    });
  }

  // ---------- 커뮤니티 (읽기는 누구나, 쓰기는 로그인) ----------
  app.get('/api/posts', optionalLogin, (req, res) => {
    const { category, scope = 'all', sort = 'new' } = req.query;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length > R.POST_SEARCH_MAX) throw bad(`검색어는 ${R.POST_SEARCH_MAX}자 이하로 입력해주세요.`);
    if (category !== undefined && !R.POST_CATEGORIES.includes(category)) throw bad('category 값이 올바르지 않습니다.');
    if (!['all', 'sigungu'].includes(scope)) throw bad('scope는 all, sigungu 중 하나입니다.');
    if (!['new', 'likes'].includes(sort)) throw bad('sort는 new, likes 중 하나입니다.');
    if (scope === 'sigungu' && !req.user) throw new AppError(401, 'TOKEN_REQUIRED', '내 동네 보기는 로그인이 필요합니다.');
    res.json(repo.posts({ category, scope, sort, q, ...(req.user?.region || {}), viewerId: req.user?.id || 0, limit: R.POST_LIST_LIMIT }));
  });
  app.get('/api/posts/:id', optionalLogin, (req, res) => {
    const post = service.viewPost(req.user, positiveId(req.params.id));
    if (!post) throw missing('글');
    res.json({ ...post, comments: repo.comments(post.id) });
  });
  app.post('/api/posts', login, (req, res) => {
    const p = service.createPost(req.user, body(req, postSpec));
    res.status(201).location(`/api/posts/${p.id}`).json(p);
  });
  app.put('/api/posts/:id', login, (req, res) => res.json(service.updatePost(req.user, positiveId(req.params.id), body(req, postSpec))));
  app.delete('/api/posts/:id', login, (req, res) => res.json(service.deletePost(req.user, positiveId(req.params.id))));
  app.get('/api/posts/:id/photo', (req, res) => {
    const p = repo.postPhoto(positiveId(req.params.id));
    if (!p) throw missing('사진');
    res.set({ 'Content-Type': p.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(p.data));
  });
  app.post('/api/posts/:id/comments', login, (req, res) => {
    const id = positiveId(req.params.id);
    res.status(201).json(service.addComment(req.user, id, body(req, { body: text('댓글', 1, 500) }).body));
  });
  app.delete('/api/comments/:id', login, (req, res) => res.json(service.deleteComment(req.user, positiveId(req.params.id))));
  app.post('/api/posts/:id/like', login, (req, res) => { const id = positiveId(req.params.id); body(req, {}); res.json(service.setLike(req.user, id, true)); });
  // 신고: 사유(광고·욕설·개인정보·기타)와 설명. 3건이 쌓이면 관리자 확인 전까지 자동 숨김.
  app.post('/api/posts/:id/report', login, (req, res) => {
    const id = positiveId(req.params.id);
    const b = body(req, { reason: oneOf('신고 사유', R.REPORT_REASONS), detail: text('신고 내용', 0, R.REPORT_DETAIL_MAX, { optional: true }) });
    res.status(201).json(service.reportPost(req.user, id, b));
  });
  app.delete('/api/posts/:id/like', login, (req, res) => res.json(service.setLike(req.user, positiveId(req.params.id), false)));

  // ---------- 발자국 충전 (모의 결제) ----------
  app.post('/api/points/charge', login, (req, res) => {
    const key = req.get('Idempotency-Key') || '';
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw bad('결제 요청 번호(Idempotency-Key)가 필요합니다.');
    const b = body(req, { amount: int('충전 발자국') });
    const result = service.charge(req.user, b.amount, key);
    res.status(result.replayed ? 200 : 201).json(result);
  });

  // ---------- 관리자 ----------
  app.get('/api/admin/summary', login, auth.requireAdmin, (_req, res) => res.json(repo.adminSummary()));
  // 신고 검토: 대기 신고가 있거나 숨긴 글 목록 → 숨김(신고 인정) 또는 복구(신고 기각)
  app.get('/api/admin/reports', login, auth.requireAdmin, (_req, res) => res.json(repo.reportQueue()));
  app.post('/api/admin/posts/:id/moderation', login, auth.requireAdmin, (req, res) => {
    const id = positiveId(req.params.id);
    const b = body(req, { action: oneOf('처리', ['HIDE', 'RESTORE']), note: text('처리 메모', 0, R.MODERATION_NOTE_MAX, { optional: true }) });
    res.json(service.moderatePost(req.user, id, b));
  });
  app.get('/api/admin/purchases', login, auth.requireAdmin, (_req, res) => res.json(repo.recentPurchases()));

  app.use('/api', (_req, _res, next) => next(missing('API')));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') err = new AppError(413, 'PAYLOAD_TOO_LARGE', '보낸 데이터가 너무 큽니다. (사진은 300KB 이하)');
    else if (err.type === 'entity.parse.failed') err = bad();
    const status = err instanceof AppError ? err.status : 500;
    if (status === 401) res.set('WWW-Authenticate', 'Bearer');
    if (status === 500) console.error('[500]', err.message);
    res.status(status).json({
      code: status === 500 ? 'INTERNAL_ERROR' : err.code,
      message: status === 500 ? '서버에서 처리하지 못했습니다. 변경 내용은 저장되지 않았습니다.' : err.message
    });
  });

  return app;
}

export { publicUser };
