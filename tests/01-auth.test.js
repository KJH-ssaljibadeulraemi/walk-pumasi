import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, HOME } from './helpers.js';

test('A01 회원가입: 가입 보너스 3,000 발자국 적립 + 장부 기록', async t => {
  const f = await fixture(t);
  const u = await f.signup('newbie', '새내기');
  assert.equal(u.points, 3000);
  const ledger = await f.request('/api/me/ledger', { token: u.token });
  assert.deepEqual(ledger.data.map(l => [l.type, l.amount]), [['SIGNUP', 3000]]);
  f.assertConsistent(assert);
});

test('A02 비밀번호는 원문이 아니라 salt + 해시로 저장된다', async t => {
  const f = await fixture(t);
  await f.signup('hashcheck');
  const row = f.db.prepare('SELECT salt,password_hash FROM users WHERE username=?').get('hashcheck');
  assert.notEqual(row.password_hash, 'Password123!');
  assert.match(row.password_hash, /^[0-9a-f]{128}$/);
  assert.match(row.salt, /^[0-9a-f]{32}$/);
});

test('A03 중복 아이디 가입은 409, 사용자·장부가 추가되지 않는다', async t => {
  const f = await fixture(t);
  await f.signup('dupuser');
  const before = f.snapshot();
  const r = await f.request('/api/auth/signup', { method: 'POST', body: { username: 'dupuser', name: 'x', password: 'Password123!', phone: '01012345678', ...HOME } });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'USERNAME_TAKEN');
  assert.deepEqual(f.snapshot(), before);
});

test('A04 가입 입력 오류는 400 (짧은 비밀번호, 아이디 형식, 허용하지 않는 필드, 비상 연락처)', async t => {
  const f = await fixture(t);
  const cases = [
    { username: 'abcd', name: 'n', password: 'short', phone: '01012345678', ...HOME },
    { username: 'AB CD', name: 'n', password: 'Password123!', phone: '01012345678', ...HOME },
    { username: 'abcd', name: 'n', password: 'Password123!', phone: '01012345678', role: 'ADMIN', ...HOME },
    { username: 'abcd', name: '', password: 'Password123!', phone: '01012345678', ...HOME },
    { username: 'abcd', name: 'n', password: 'Password123!', phone: '01012345678', ...HOME, sigungu: '해운대구' },   // 서울에 없는 구
    { username: 'abcd', name: 'n', password: 'Password123!', phone: '01012345678', ...HOME, dong: '망원' },        // 동/읍/면 형식 아님
    { username: 'abcd', name: 'n', password: 'Password123!', phone: '01012345678', sido: '서울특별시', sigungu: '마포구' }, // 동 누락
    { username: 'abcd', name: 'n', password: 'Password123!', ...HOME },                         // 비상 연락처 누락
    { username: 'abcd', name: 'n', password: 'Password123!', phone: '02-123-4567', ...HOME },   // 휴대전화 아님
    { username: 'abcd', name: 'n', password: 'Password123!', phone: '010-12-34', ...HOME }      // 자릿수 부족
  ];
  for (const body of cases) {
    const r = await f.request('/api/auth/signup', { method: 'POST', body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM users WHERE role='USER'").get().n, 0);
});

test('A05 로그인: 올바른 비밀번호만 토큰 발급, 틀리면 401', async t => {
  const f = await fixture(t);
  await f.signup('loginuser');
  const ok = await f.request('/api/auth/login', { method: 'POST', body: { username: 'loginuser', password: 'Password123!' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.data.accessToken);
  const wrong = await f.request('/api/auth/login', { method: 'POST', body: { username: 'loginuser', password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  const platform = await f.request('/api/auth/login', { method: 'POST', body: { username: '__platform__', password: '-' } });
  assert.equal(platform.status, 401, '플랫폼 계정은 로그인할 수 없다');
});

test('A06 토큰 없음·변조 토큰은 401', async t => {
  const f = await fixture(t);
  const u = await f.signup('tokenuser');
  assert.equal((await f.request('/api/me')).status, 401);
  assert.equal((await f.request('/api/me', { token: u.token.slice(0, -2) + 'xx' })).status, 401);
  assert.equal((await f.request('/api/me', { token: u.token })).status, 200);
});

test('A07 관리자 API는 일반 사용자에게 403', async t => {
  const f = await fixture(t);
  await f.signup('normal');
  await f.signup('boss');
  f.db.prepare("UPDATE users SET role='ADMIN' WHERE username='boss'").run();
  assert.equal((await f.request('/api/admin/summary', { token: f.tok('normal') })).status, 403);
  const ok = await f.request('/api/admin/summary', { token: f.tok('boss') });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.conservation.ok, true);
});
