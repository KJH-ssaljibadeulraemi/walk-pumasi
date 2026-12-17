// 테스트마다 임시 DB·임의 포트로 서버를 띄웁니다. 시계(now)는 테스트가 직접 조절합니다.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

export const HOUR = 3600000;
export const HOME = { sido: '서울특별시', sigungu: '마포구', dong: '망원1동' };
export const BASE_TIME = new Date('2026-12-20T09:00:00.000Z');

export async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'walk-test-'));
  const db = openDb(join(dir, 'test.sqlite'));
  const clock = { now: new Date(BASE_TIME) };
  const server = createApp({ db, secret: randomBytes(48).toString('hex'), now: () => clock.now }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(r => server.close(r)); db.close(); rmSync(dir, { recursive: true, force: true }); });

  async function request(path, { token, method = 'GET', body, headers = {} } = {}) {
    const r = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    return { status: r.status, data: await r.json() };
  }

  const users = {};
  async function signup(username, name = username, region = HOME) {
    const r = await request('/api/auth/signup', { method: 'POST', body: { username, name, password: 'Password123!', phone: '010-1234-5678', ...region } });
    if (r.status !== 201) throw new Error(`signup failed: ${JSON.stringify(r.data)}`);
    users[username] = { ...r.data.user, token: r.data.accessToken };
    return users[username];
  }
  const tok = name => users[name].token;
  const breedId = name => db.prepare('SELECT id FROM breeds WHERE name=?').get(name).id;
  const points = name => db.prepare('SELECT points FROM users WHERE username=?').get(name).points;
  const platformPoints = () => db.prepare("SELECT points FROM users WHERE role='SYSTEM'").get().points;

  const api = {
    db, base, clock, request, signup, users, tok, breedId, points, platformPoints,
    at: hours => new Date(clock.now.getTime() + hours * HOUR).toISOString(),
    addDog: (owner, breed, name = breed) => request('/api/dogs', { token: tok(owner), method: 'POST', body: { name, breedId: breedId(breed) } }),
    createRequest: (owner, dogIds, { startInHours = 24, durationMin = 30, place = '망원한강공원', ...extra } = {}) =>
      request('/api/requests', { token: tok(owner), method: 'POST', body: { dogIds, startAt: api.at(startInHours), durationMin, place, ...extra } }),
    apply: (walker, id) => request(`/api/requests/${id}/apply`, { token: tok(walker), method: 'POST', body: {} }),
    accept: (owner, appId) => request(`/api/applications/${appId}/accept`, { token: tok(owner), method: 'POST', body: {} }),
    withdraw: (walker, appId) => request(`/api/applications/${appId}/withdraw`, { token: tok(walker), method: 'POST', body: {} }),
    cancel: (owner, id) => request(`/api/requests/${id}/cancel`, { token: tok(owner), method: 'POST', body: {} }),
    complete: (owner, id) => request(`/api/requests/${id}/complete`, { token: tok(owner), method: 'POST', body: {} }),
    charge: (user, amount, key = randomUUID()) =>
      request('/api/points/charge', { token: tok(user), method: 'POST', body: { amount }, headers: { 'Idempotency-Key': key } }),
    // 테이블 전체 스냅샷: 실패한 요청 전후로 데이터가 그대로인지 비교할 때 사용
    snapshot: () => Object.fromEntries(['users', 'dogs', 'dog_photos', 'walk_requests', 'walk_request_dogs', 'walk_applications', 'point_ledger', 'purchases', 'request_history', 'posts', 'post_photos', 'post_comments', 'post_likes', 'post_reports', 'post_moderation', 'chat_messages']
      .map(tbl => [tbl, db.prepare(`SELECT * FROM ${tbl} ORDER BY rowid`).all()])),
    // 발자국 일관성: 모든 사용자 잔액 = 장부 합계, 전체 총량 보존
    assertConsistent(assert) {
      const mism = db.prepare(`SELECT u.username FROM users u LEFT JOIN point_ledger l ON l.user_id=u.id
        GROUP BY u.id HAVING u.points <> COALESCE(SUM(l.amount),0)`).all();
      assert.deepEqual(mism, [], '사용자 잔액과 장부 합계가 일치해야 합니다');
      const s = db.prepare(`SELECT
        (SELECT COALESCE(SUM(points),0) FROM users) AS pts,
        (SELECT COALESCE(SUM(cost),0) FROM walk_requests WHERE status IN ('OPEN','MATCHED')) AS held,
        (SELECT COALESCE(SUM(amount),0) FROM point_ledger WHERE type IN ('SIGNUP','PURCHASE')) AS issued`).get();
      assert.equal(s.pts + s.held, s.issued, '잔액 합 + 예치 중 = 발행 총량');
    }
  };
  return api;
}

// 보호자 1명(보리: 대형견) + 산책러 2명 기본 세팅
export async function basicSetup(t) {
  const f = await fixture(t);
  await f.signup('owner', '보호자');
  await f.signup('walker1', '산책러1');
  await f.signup('walker2', '산책러2');
  const dog = (await f.addDog('owner', '골든리트리버', '보리')).data;
  return { ...f, dog };
}
