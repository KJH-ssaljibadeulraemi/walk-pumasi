// SQL만 담당합니다. 이 파일의 함수는 권한·업무 규칙을 검사하지 않습니다.
// 규칙 판단과 트랜잭션 경계는 service.js에서 결정합니다.
import { PLATFORM_USERNAME } from './db.js';

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

export function createRepository(db) {
  const requestSelect = `SELECT r.id, r.owner_id AS ownerId, o.name AS ownerName,
    r.walker_id AS walkerId, w.name AS walkerName, r.matched_at AS matchedAt, r.sido, r.sigungu, r.dong, r.start_at AS startAt, r.end_at AS endAt,
    r.duration_min AS durationMin, r.place, r.memo, r.cost, r.reward, r.fee, r.status,
    r.created_at AS createdAt, r.updated_at AS updatedAt,
    (SELECT COUNT(*) FROM walk_applications a WHERE a.request_id=r.id AND a.status='PENDING') AS pendingCount
    FROM walk_requests r JOIN users o ON o.id=r.owner_id LEFT JOIN users w ON w.id=r.walker_id`;
  const appSelect = `SELECT a.id, a.request_id AS requestId, a.walker_id AS walkerId, u.name AS walkerName,
    a.message, a.status, a.created_at AS createdAt, a.updated_at AS updatedAt
    FROM walk_applications a JOIN users u ON u.id=a.walker_id`;
  const dogSelect = `SELECT d.id, d.owner_id AS ownerId, d.name, d.breed_id AS breedId, d.breed_name AS breedName,
    d.size, d.note, d.is_active AS isActive, d.created_at AS createdAt, d.updated_at AS updatedAt, p.updated_at AS photoV
    FROM dogs d LEFT JOIN dog_photos p ON p.dog_id=d.id`;
  // 첫 번째 ? 는 보는 사람 id (추천 여부 계산용, 비로그인은 0)
  const postSelect = `SELECT p.id, p.author_id AS authorId, u.name AS authorName, p.category, p.title, p.body,
    p.sido, p.sigungu, p.dong, p.route_place AS routePlace, p.route_minutes AS routeMinutes, p.route_level AS routeLevel,
    p.created_at AS createdAt, p.updated_at AS updatedAt, ph.updated_at AS photoV, p.is_hidden AS isHidden,
    (SELECT COUNT(*) FROM post_likes l WHERE l.post_id=p.id) AS likeCount,
    (SELECT COUNT(*) FROM post_comments c WHERE c.post_id=p.id AND c.is_deleted=0) AS commentCount,
    EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id=p.id AND l.user_id=?) AS likedByMe
    FROM posts p JOIN users u ON u.id=p.author_id LEFT JOIN post_photos ph ON ph.post_id=p.id`;

  const repo = {
    db,

    // ---------- 사용자 ----------
    user(id) { return db.prepare('SELECT * FROM users WHERE id=?').get(id); },
    userByName(username) { return db.prepare('SELECT * FROM users WHERE username=?').get(username); },
    insertUser({ username, name, salt, hash, sido, sigungu, dong, phone = '', role = 'USER' }) {
      const r = db.prepare('INSERT INTO users(username,name,role,salt,password_hash,points,sido,sigungu,dong,phone) VALUES (?,?,?,?,?,0,?,?,?,?)')
        .run(username, name, role, salt, hash, sido, sigungu, dong, phone);
      return Number(r.lastInsertRowid);
    },
    updateRegion(id, { sido, sigungu, dong }) {
      db.prepare('UPDATE users SET sido=?, sigungu=?, dong=? WHERE id=?').run(sido, sigungu, dong, id);
    },
    updatePhone(id, phone) { db.prepare('UPDATE users SET phone=? WHERE id=?').run(phone, id); },
    platformId() { return db.prepare('SELECT id FROM users WHERE username=?').get(PLATFORM_USERNAME).id; },

    // 잔액 변경 + 장부 기록을 항상 함께 수행합니다. (트랜잭션은 호출하는 서비스가 엽니다)
    changePoints(userId, amount, type, { requestId = null, purchaseId = null } = {}) {
      db.prepare('UPDATE users SET points = points + ? WHERE id=?').run(amount, userId);
      const balance = db.prepare('SELECT points FROM users WHERE id=?').get(userId).points;
      db.prepare(`INSERT INTO point_ledger(user_id,type,amount,balance_after,request_id,purchase_id)
        VALUES (?,?,?,?,?,?)`).run(userId, type, amount, balance, requestId, purchaseId);
      return balance;
    },
    ledger(userId) {
      return db.prepare(`SELECT l.id, l.type, l.amount, l.balance_after AS balanceAfter, l.request_id AS requestId,
        l.purchase_id AS purchaseId, l.created_at AS createdAt, r.status AS requestStatus
        FROM point_ledger l LEFT JOIN walk_requests r ON r.id=l.request_id WHERE l.user_id=? ORDER BY l.id DESC`).all(userId);
    },

    // ---------- 견종 · 반려견 ----------
    breeds() { return db.prepare('SELECT id,name,size FROM breeds ORDER BY CASE size WHEN \'SMALL\' THEN 1 WHEN \'MEDIUM\' THEN 2 ELSE 3 END, name').all(); },
    breed(id) { return db.prepare('SELECT id,name,size FROM breeds WHERE id=?').get(id); },
    dog(id) { return db.prepare(dogSelect + ' WHERE d.id=?').get(id); },
    dogsOf(ownerId) { return db.prepare(dogSelect + ' WHERE d.owner_id=? AND d.is_active=1 ORDER BY d.id').all(ownerId); },
    setDogPhoto(dogId, mime, bytes) {
      db.prepare(`INSERT INTO dog_photos(dog_id,mime,data) VALUES (?,?,?)
        ON CONFLICT(dog_id) DO UPDATE SET mime=excluded.mime, data=excluded.data, updated_at=${NOW}`).run(dogId, mime, bytes);
    },
    removeDogPhoto(dogId) { db.prepare('DELETE FROM dog_photos WHERE dog_id=?').run(dogId); },
    dogPhoto(dogId) { return db.prepare('SELECT mime, data, updated_at AS updatedAt FROM dog_photos WHERE dog_id=?').get(dogId); },
    insertDog({ ownerId, name, breedId, breedName, size, note }) {
      const r = db.prepare('INSERT INTO dogs(owner_id,name,breed_id,breed_name,size,note) VALUES (?,?,?,?,?,?)')
        .run(ownerId, name, breedId, breedName, size, note);
      return repo.dog(Number(r.lastInsertRowid));
    },
    updateDog(id, { name, breedId, breedName, size, note }) {
      db.prepare(`UPDATE dogs SET name=?,breed_id=?,breed_name=?,size=?,note=?,updated_at=${NOW} WHERE id=?`)
        .run(name, breedId, breedName, size, note, id);
      return repo.dog(id);
    },
    deactivateDog(id) {
      db.prepare(`UPDATE dogs SET is_active=0,updated_at=${NOW} WHERE id=?`).run(id);
      return repo.dog(id);
    },
    activeRequestCountForDog(dogId) {
      return db.prepare(`SELECT COUNT(*) AS n FROM walk_request_dogs d JOIN walk_requests r ON r.id=d.request_id
        WHERE d.dog_id=? AND r.status IN ('OPEN','MATCHED')`).get(dogId).n;
    },

    // ---------- 산책 요청 ----------
    request(id) {
      const r = db.prepare(requestSelect + ' WHERE r.id=?').get(id);
      if (r) r.dogs = repo.requestDogs(id);
      return r;
    },
    requestDogs(requestId) {
      return db.prepare(`SELECT d.id, d.name, d.breed_name AS breedName, x.size_at_request AS size, x.cost_at_request AS cost, p.updated_at AS photoV
        FROM walk_request_dogs x JOIN dogs d ON d.id=x.dog_id LEFT JOIN dog_photos p ON p.dog_id=d.id
        WHERE x.request_id=? ORDER BY d.id`).all(requestId);
    },
    // scope: all(전체) / sigungu(같은 시·군·구) / dong(같은 동네)
    openRequests(nowIso, { scope = 'all', sido, sigungu, dong } = {}) {
      let where = `r.status='OPEN' AND r.start_at > ?`; const args = [nowIso];
      if (scope === 'sigungu' || scope === 'dong') { where += ' AND r.sido=? AND r.sigungu=?'; args.push(sido, sigungu); }
      if (scope === 'dong') { where += ' AND r.dong=?'; args.push(dong); }
      const order = dong ? 'CASE WHEN r.sido=? AND r.sigungu=? AND r.dong=? THEN 0 ELSE 1 END, ' : '';
      if (dong) args.push(sido, sigungu, dong);
      const rows = db.prepare(requestSelect + ` WHERE ${where} ORDER BY ${order}r.start_at, r.id`).all(...args);
      return rows.map(r => ({ ...r, dogs: repo.requestDogs(r.id) }));
    },
    requestsOfOwner(ownerId) {
      const rows = db.prepare(requestSelect + ' WHERE r.owner_id=? ORDER BY r.start_at DESC, r.id DESC').all(ownerId);
      return rows.map(r => ({ ...r, dogs: repo.requestDogs(r.id) }));
    },
    requestsOfWalker(walkerId) {
      const rows = db.prepare(requestSelect + ` WHERE r.walker_id=? AND r.status IN ('MATCHED','COMPLETED','NO_SHOW') ORDER BY r.start_at DESC`).all(walkerId);
      return rows.map(r => ({ ...r, dogs: repo.requestDogs(r.id) }));
    },
    // 같은 반려견이 시간이 겹치는 진행 중(OPEN·MATCHED) 요청에 포함돼 있는지
    dogTimeConflicts(dogIds, startIso, endIso) {
      if (!dogIds.length) return [];
      const marks = dogIds.map(() => '?').join(',');
      return db.prepare(`SELECT DISTINCT x.dog_id AS dogId, r.id AS requestId FROM walk_request_dogs x
        JOIN walk_requests r ON r.id=x.request_id
        WHERE x.dog_id IN (${marks}) AND r.status IN ('OPEN','MATCHED') AND r.start_at < ? AND r.end_at > ?`)
        .all(...dogIds, endIso, startIso);
    },
    // 산책러가 같은 시간대에 이미 매칭된 산책이 있는지
    walkerTimeConflict(walkerId, startIso, endIso) {
      return db.prepare(`SELECT id FROM walk_requests WHERE walker_id=? AND status='MATCHED'
        AND start_at < ? AND end_at > ? LIMIT 1`).get(walkerId, endIso, startIso);
    },
    insertRequest({ ownerId, sido, sigungu, dong, startAt, endAt, durationMin, place, memo, cost, reward, fee }) {
      const r = db.prepare(`INSERT INTO walk_requests(owner_id,sido,sigungu,dong,start_at,end_at,duration_min,place,memo,cost,reward,fee)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(ownerId, sido, sigungu, dong, startAt, endAt, durationMin, place, memo, cost, reward, fee);
      return Number(r.lastInsertRowid);
    },
    insertRequestDog(requestId, dogId, size, cost) {
      db.prepare('INSERT INTO walk_request_dogs(request_id,dog_id,size_at_request,cost_at_request) VALUES (?,?,?,?)')
        .run(requestId, dogId, size, cost);
    },
    // walkerId를 주면 산책러와 매칭 시각도 함께 바꿉니다(매칭: 산책러+시각, 매칭 취소: null+null).
    setRequestStatus(id, status, walkerId, matchedAt = null) {
      if (walkerId === undefined) db.prepare(`UPDATE walk_requests SET status=?,updated_at=${NOW} WHERE id=?`).run(status, id);
      else db.prepare(`UPDATE walk_requests SET status=?,walker_id=?,matched_at=?,updated_at=${NOW} WHERE id=?`).run(status, walkerId, walkerId ? matchedAt : null, id);
    },

    // ---------- 지원 ----------
    application(id) { return db.prepare(appSelect + ' WHERE a.id=?').get(id); },
    applicationByWalker(requestId, walkerId) { return db.prepare(appSelect + ' WHERE a.request_id=? AND a.walker_id=?').get(requestId, walkerId); },
    applicationsFor(requestId) { return db.prepare(appSelect + ' WHERE a.request_id=? ORDER BY a.id').all(requestId); },
    applicationsOf(walkerId) {
      return db.prepare(`SELECT a.id, a.request_id AS requestId, a.status, a.message, a.created_at AS createdAt,
        r.start_at AS startAt, r.duration_min AS durationMin, r.place, r.sigungu, r.dong, r.reward, r.status AS requestStatus, o.name AS ownerName
        FROM walk_applications a JOIN walk_requests r ON r.id=a.request_id JOIN users o ON o.id=r.owner_id
        WHERE a.walker_id=? ORDER BY a.id DESC`).all(walkerId);
    },
    insertApplication(requestId, walkerId, message) {
      const r = db.prepare('INSERT INTO walk_applications(request_id,walker_id,message) VALUES (?,?,?)').run(requestId, walkerId, message);
      return repo.application(Number(r.lastInsertRowid));
    },
    setApplicationStatus(id, status) {
      db.prepare(`UPDATE walk_applications SET status=?,updated_at=${NOW} WHERE id=?`).run(status, id);
    },
    // 대기 중인 나머지 지원서를 한 번에 탈락 처리하고 처리한 건수를 돌려줍니다.
    rejectPending(requestId) {
      return Number(db.prepare(`UPDATE walk_applications SET status='REJECTED',updated_at=${NOW}
        WHERE request_id=? AND status='PENDING'`).run(requestId).changes);
    },

    // 산책러가 매칭을 취소해 모집을 다시 열 때, 수락 시 자동 탈락했던 지원서를 대기로 되돌립니다.
    restoreRejected(requestId) {
      return Number(db.prepare(`UPDATE walk_applications SET status='PENDING',updated_at=${NOW}
        WHERE request_id=? AND status='REJECTED'`).run(requestId).changes);
    },

    // ---------- 이력 ----------
    addHistory({ requestId, actorId, action, fromStatus = null, toStatus, note = '' }) {
      db.prepare(`INSERT INTO request_history(request_id,actor_id,action,from_status,to_status,note) VALUES (?,?,?,?,?,?)`)
        .run(requestId, actorId, action, fromStatus, toStatus, note);
    },
    history(requestId) {
      return db.prepare(`SELECT h.id, h.action, h.from_status AS fromStatus, h.to_status AS toStatus, h.note,
        h.actor_id AS actorId, u.name AS actorName, h.created_at AS createdAt
        FROM request_history h JOIN users u ON u.id=h.actor_id WHERE h.request_id=? ORDER BY h.id`).all(requestId);
    },

    // ---------- 충전 ----------
    purchaseByKey(userId, key) {
      return db.prepare(`SELECT id, amount, price_krw AS priceKrw, idempotency_key AS idempotencyKey, created_at AS createdAt
        FROM purchases WHERE user_id=? AND idempotency_key=?`).get(userId, key);
    },
    insertPurchase(userId, amount, priceKrw, key) {
      const r = db.prepare('INSERT INTO purchases(user_id,amount,price_krw,idempotency_key) VALUES (?,?,?,?)').run(userId, amount, priceKrw, key);
      return Number(r.lastInsertRowid);
    },

    // ---------- 커뮤니티 ----------
    // viewerId가 있으면 그 사람이 추천했는지(likedByMe)도 함께 돌려줍니다.
    posts({ category, scope = 'all', sido, sigungu, sort = 'new', q = '', viewerId = 0, limit = 60 } = {}) {
      let where = 'p.is_deleted=0 AND p.is_hidden=0'; const args = [viewerId];   // 숨긴 글은 목록·검색에서 빠집니다.
      if (category) { where += ' AND p.category=?'; args.push(category); }
      if (q) {
        // 검색어 안의 %, _ 는 와일드카드가 아니라 글자 그대로 찾습니다.
        const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
        where += " AND (p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\' OR COALESCE(p.route_place,'') LIKE ? ESCAPE '\\')";
        args.push(like, like, like);
      }
      if (scope === 'sigungu') { where += ' AND p.sido=? AND p.sigungu=?'; args.push(sido, sigungu); }
      const order = sort === 'likes' ? 'likeCount DESC, p.id DESC' : 'p.id DESC';
      args.push(limit);
      return db.prepare(postSelect + ` WHERE ${where} ORDER BY ${order} LIMIT ?`).all(...args);
    },
    post(id, viewerId = 0) { return db.prepare(postSelect + ' WHERE p.id=? AND p.is_deleted=0').get(viewerId, id); },
    insertPost({ authorId, category, title, body, sido, sigungu, dong, routePlace, routeMinutes, routeLevel }) {
      const r = db.prepare(`INSERT INTO posts(author_id,category,title,body,sido,sigungu,dong,route_place,route_minutes,route_level)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(authorId, category, title, body, sido, sigungu, dong, routePlace, routeMinutes, routeLevel);
      return Number(r.lastInsertRowid);
    },
    updatePost(id, { category, title, body, routePlace, routeMinutes, routeLevel }) {
      db.prepare(`UPDATE posts SET category=?,title=?,body=?,route_place=?,route_minutes=?,route_level=?,updated_at=${NOW} WHERE id=?`)
        .run(category, title, body, routePlace, routeMinutes, routeLevel, id);
    },
    deletePost(id) { db.prepare(`UPDATE posts SET is_deleted=1,updated_at=${NOW} WHERE id=?`).run(id); },
    setPostPhoto(postId, mime, bytes) {
      db.prepare(`INSERT INTO post_photos(post_id,mime,data) VALUES (?,?,?)
        ON CONFLICT(post_id) DO UPDATE SET mime=excluded.mime, data=excluded.data, updated_at=${NOW}`).run(postId, mime, bytes);
    },
    removePostPhoto(postId) { db.prepare('DELETE FROM post_photos WHERE post_id=?').run(postId); },
    postPhoto(postId) {
      return db.prepare(`SELECT ph.mime, ph.data FROM post_photos ph JOIN posts p ON p.id=ph.post_id
        WHERE ph.post_id=? AND p.is_deleted=0 AND p.is_hidden=0`).get(postId);
    },
    comments(postId) {
      return db.prepare(`SELECT c.id, c.post_id AS postId, c.author_id AS authorId, u.name AS authorName, c.body, c.created_at AS createdAt
        FROM post_comments c JOIN users u ON u.id=c.author_id WHERE c.post_id=? AND c.is_deleted=0 ORDER BY c.id`).all(postId);
    },
    comment(id) {
      return db.prepare(`SELECT c.id, c.post_id AS postId, c.author_id AS authorId, c.body, c.is_deleted AS isDeleted
        FROM post_comments c WHERE c.id=?`).get(id);
    },
    insertComment(postId, authorId, body) {
      const r = db.prepare('INSERT INTO post_comments(post_id,author_id,body) VALUES (?,?,?)').run(postId, authorId, body);
      return Number(r.lastInsertRowid);
    },
    deleteComment(id) { db.prepare('UPDATE post_comments SET is_deleted=1 WHERE id=?').run(id); },
    // 추천은 기본키(post_id, user_id)로 중복을 막으므로 여러 번 눌러도 한 번만 기록됩니다.
    like(postId, userId) { db.prepare('INSERT OR IGNORE INTO post_likes(post_id,user_id) VALUES (?,?)').run(postId, userId); },
    unlike(postId, userId) { db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(postId, userId); },
    likeState(postId, userId) {
      return db.prepare(`SELECT (SELECT COUNT(*) FROM post_likes WHERE post_id=?) AS likeCount,
        EXISTS(SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?) AS liked`).get(postId, postId, userId);
    },

    // ---------- 채팅 ----------
    chatExists(requestId, walkerId) { return !!db.prepare('SELECT 1 FROM chat_messages WHERE request_id=? AND walker_id=? LIMIT 1').get(requestId, walkerId); },
    insertChat(requestId, walkerId, senderId, body) {
      const r = db.prepare('INSERT INTO chat_messages(request_id,walker_id,sender_id,body) VALUES (?,?,?,?)').run(requestId, walkerId, senderId, body);
      return Number(r.lastInsertRowid);
    },
    // 최근 limit개를 시간 순서로. afterId를 주면 그 뒤 메시지만(새 메시지 확인용).
    chatMessages(requestId, walkerId, { afterId = 0, limit = 200 } = {}) {
      return db.prepare(`SELECT * FROM (SELECT m.id, m.sender_id AS senderId, m.body, m.read_at AS readAt, m.created_at AS createdAt
        FROM chat_messages m WHERE m.request_id=? AND m.walker_id=? AND m.id>? ORDER BY m.id DESC LIMIT ?) ORDER BY id`)
        .all(requestId, walkerId, afterId, limit);
    },
    // 상대가 보낸 안 읽은 메시지를 읽음으로 표시
    markChatRead(requestId, walkerId, readerId) {
      db.prepare(`UPDATE chat_messages SET read_at=${NOW} WHERE request_id=? AND walker_id=? AND sender_id<>? AND read_at IS NULL`)
        .run(requestId, walkerId, readerId);
    },
    // 내가 들어간 대화방 목록: 내가 보호자인 요청의 방 + 내가 산책러인 방
    chatRooms(userId) {
      return db.prepare(`SELECT m.request_id AS requestId, m.walker_id AS walkerId, r.owner_id AS ownerId, r.status, r.start_at AS startAt,
          r.dong, o.name AS ownerName, w.name AS walkerName,
          (SELECT GROUP_CONCAT(d.name, ', ') FROM walk_request_dogs x JOIN dogs d ON d.id=x.dog_id WHERE x.request_id=r.id) AS dogNames,
          (SELECT body FROM chat_messages l WHERE l.request_id=m.request_id AND l.walker_id=m.walker_id ORDER BY l.id DESC LIMIT 1) AS lastBody,
          MAX(m.created_at) AS lastAt, MAX(m.id) AS lastId,
          SUM(CASE WHEN m.sender_id<>? AND m.read_at IS NULL THEN 1 ELSE 0 END) AS unread
        FROM chat_messages m JOIN walk_requests r ON r.id=m.request_id JOIN users o ON o.id=r.owner_id JOIN users w ON w.id=m.walker_id
        WHERE r.owner_id=? OR m.walker_id=?
        GROUP BY m.request_id, m.walker_id ORDER BY lastId DESC`).all(userId, userId, userId);
    },
    chatUnread(userId) {
      return db.prepare(`SELECT COUNT(*) AS n FROM chat_messages m JOIN walk_requests r ON r.id=m.request_id
        WHERE (r.owner_id=? OR m.walker_id=?) AND m.sender_id<>? AND m.read_at IS NULL`).get(userId, userId, userId).n;
    },

    // ---------- 게시글 신고·숨김 ----------
    reportOf(postId, userId) { return db.prepare('SELECT id, status FROM post_reports WHERE post_id=? AND reporter_id=?').get(postId, userId); },
    insertReport(postId, userId, reason, detail) {
      const r = db.prepare('INSERT INTO post_reports(post_id,reporter_id,reason,detail) VALUES (?,?,?,?)').run(postId, userId, reason, detail);
      return Number(r.lastInsertRowid);
    },
    pendingReportCount(postId) { return db.prepare("SELECT COUNT(*) AS n FROM post_reports WHERE post_id=? AND status='PENDING'").get(postId).n; },
    // 검토 대기 신고를 한꺼번에 처리합니다. 바뀐 건수를 돌려줍니다.
    resolveReports(postId, status, adminId) {
      return Number(db.prepare(`UPDATE post_reports SET status=?, resolved_by=?, resolved_at=${NOW} WHERE post_id=? AND status='PENDING'`)
        .run(status, adminId, postId).changes);
    },
    setPostHidden(postId, hidden) { db.prepare(`UPDATE posts SET is_hidden=? WHERE id=?`).run(hidden ? 1 : 0, postId); },
    insertModeration(postId, adminId, action, note = '') {
      db.prepare('INSERT INTO post_moderation(post_id,admin_id,action,note) VALUES (?,?,?,?)').run(postId, adminId, action, note);
    },
    lastModeration(postId) {
      return db.prepare(`SELECT m.action, m.note, m.created_at AS createdAt, u.name AS adminName FROM post_moderation m
        LEFT JOIN users u ON u.id=m.admin_id WHERE m.post_id=? ORDER BY m.id DESC LIMIT 1`).get(postId);
    },
    // 관리자 검토 목록: 검토 대기 신고가 있거나 숨김 상태인 글
    reportQueue() {
      return db.prepare(`SELECT p.id, p.title, p.category, p.is_hidden AS isHidden, u.name AS authorName, p.created_at AS createdAt,
          (SELECT COUNT(*) FROM post_reports r WHERE r.post_id=p.id AND r.status='PENDING') AS pending,
          (SELECT COUNT(*) FROM post_reports r WHERE r.post_id=p.id) AS total,
          (SELECT MAX(r.created_at) FROM post_reports r WHERE r.post_id=p.id) AS lastReportedAt
        FROM posts p JOIN users u ON u.id=p.author_id
        WHERE p.is_deleted=0 AND (p.is_hidden=1 OR EXISTS(SELECT 1 FROM post_reports r WHERE r.post_id=p.id AND r.status='PENDING'))
        ORDER BY pending DESC, lastReportedAt DESC`).all();
    },
    reportsOf(postId) {
      return db.prepare(`SELECT r.id, r.reason, r.detail, r.status, r.created_at AS createdAt, u.name AS reporterName
        FROM post_reports r JOIN users u ON u.id=r.reporter_id WHERE r.post_id=? ORDER BY r.id`).all(postId);
    },

    // ---------- 관리자 ----------
    adminSummary() {
      const one = sql => db.prepare(sql).get();
      const platform = one(`SELECT points FROM users WHERE role='SYSTEM'`).points;
      const sums = one(`SELECT
          COALESCE(SUM(CASE WHEN type='SIGNUP' THEN amount END),0) AS signup,
          COALESCE(SUM(CASE WHEN type='PURCHASE' THEN amount END),0) AS purchase,
          COALESCE(SUM(CASE WHEN type='FEE' THEN amount END),0) AS fee
        FROM point_ledger`);
      const userPoints = one(`SELECT COALESCE(SUM(points),0) AS n FROM users`).n;
      const held = one(`SELECT COALESCE(SUM(cost),0) AS n FROM walk_requests WHERE status IN ('OPEN','MATCHED')`).n;
      const mismatched = db.prepare(`SELECT u.id, u.username, u.points, COALESCE(SUM(l.amount),0) AS ledgerSum
        FROM users u LEFT JOIN point_ledger l ON l.user_id=u.id GROUP BY u.id HAVING u.points <> ledgerSum`).all();
      const counts = one(`SELECT
          (SELECT COUNT(*) FROM users WHERE role='USER') AS users,
          (SELECT COUNT(*) FROM walk_requests) AS requests,
          (SELECT COUNT(*) FROM walk_requests WHERE status='COMPLETED') AS completed,
          (SELECT COUNT(*) FROM purchases) AS purchases,
          (SELECT COALESCE(SUM(price_krw),0) FROM purchases) AS purchaseKrw`);
      return {
        platformPoints: platform, feeTotal: sums.fee, ...counts,
        // 발자국 총량 보존: 사용자 잔액 합 + 예치 중 = 가입 보너스 + 충전
        conservation: { userPoints, held, issued: sums.signup + sums.purchase, ok: userPoints + held === sums.signup + sums.purchase },
        ledgerMismatches: mismatched
      };
    },
    recentPurchases() {
      return db.prepare(`SELECT p.id, u.username, u.name, p.amount, p.price_krw AS priceKrw, p.created_at AS createdAt
        FROM purchases p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 50`).all();
    }
  };
  return repo;
}
