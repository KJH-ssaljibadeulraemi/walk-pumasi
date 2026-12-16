// 비상 연락처(공개 범위) · 커뮤니티 게시판(추천 산책로·자랑·자유) · 댓글 · 추천
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, basicSetup } from './helpers.js';

const PNG_1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const png = `data:image/png;base64,${PNG_1x1}`;
const JAMSIL = { sido: '서울특별시', sigungu: '송파구', dong: '잠실본동' };
const ROUTE = { category: 'ROUTE', title: '망원한강공원 한 바퀴', body: '그늘이 많고 물 마실 곳이 있어요.', routePlace: '망원한강공원 2번 출입구', routeMinutes: 40, routeLevel: 'EASY' };

const post = (f, user, body) => f.request('/api/posts', { token: f.tok(user), method: 'POST', body });

test('C01 비상 연락처는 숫자만 저장되고, 본인이 바꿀 수 있다 (형식 오류는 400)', async t => {
  const f = await fixture(t);
  await f.signup('phoneuser');
  assert.equal(f.db.prepare("SELECT phone FROM users WHERE username='phoneuser'").get().phone, '01012345678');
  const me = await f.request('/api/me', { token: f.tok('phoneuser') });
  assert.equal(me.data.phone, '01012345678');

  const ok = await f.request('/api/me/phone', { token: f.tok('phoneuser'), method: 'PUT', body: { phone: '010 9876 5432' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.phone, '01098765432');
  const before = f.snapshot();
  for (const phone of ['', '02-123-4567', '010-1234-56789', 'abc', 1012345678]) {
    const r = await f.request('/api/me/phone', { token: f.tok('phoneuser'), method: 'PUT', body: { phone } });
    assert.equal(r.status, 400, String(phone));
  }
  assert.deepEqual(f.snapshot(), before);
});

test('C02 연락처는 매칭된 산책의 보호자 ↔ 산책러에게만 보인다', async t => {
  const f = await basicSetup(t);
  await f.request('/api/me/phone', { token: f.tok('walker1'), method: 'PUT', body: { phone: '010-1111-2222' } });
  await f.request('/api/me/phone', { token: f.tok('owner'), method: 'PUT', body: { phone: '010-3333-4444' } });
  const req = (await f.createRequest('owner', [f.dog.id])).data;
  const a1 = (await f.apply('walker1', req.id)).data;
  await f.apply('walker2', req.id);
  const view = async who => (await f.request(`/api/requests/${req.id}`, { token: f.tok(who) })).data.contact;

  // 모집 중: 아무에게도 공개하지 않음
  assert.equal(await view('owner'), null);
  assert.equal(await view('walker1'), null);

  await f.accept('owner', a1.id);
  assert.deepEqual(await view('owner'), { name: '산책러1', phone: '01011112222', role: 'WALKER' });
  assert.deepEqual(await view('walker1'), { name: '보호자', phone: '01033334444', role: 'OWNER' });
  assert.equal(await view('walker2'), null, '탈락한 지원자에게는 보이지 않음');

  // 산책이 끝나면 다시 비공개
  f.clock.now = new Date(f.clock.now.getTime() + 25 * 3600000);
  assert.equal((await f.complete('owner', req.id)).status, 200);
  assert.equal(await view('owner'), null);
  assert.equal(await view('walker1'), null);
});

test('P01 추천 산책로 글 작성: 산책로 정보가 필요하고, 다른 분류는 산책로 정보를 저장하지 않는다', async t => {
  const f = await basicSetup(t);
  const r = await post(f, 'owner', ROUTE);
  assert.equal(r.status, 201);
  assert.equal(r.data.routeMinutes, 40);
  assert.equal(r.data.sigungu, '마포구', '작성자 동네로 지역이 정해짐');

  const free = await post(f, 'owner', { ...ROUTE, category: 'FREE', title: '산책 질문 있어요' });
  assert.equal(free.status, 201);
  assert.equal(free.data.routePlace, null);
  assert.equal(free.data.routeMinutes, null);

  const before = f.snapshot();
  const bads = [
    { ...ROUTE, routePlace: undefined },
    { ...ROUTE, routeMinutes: 5 },
    { ...ROUTE, routeMinutes: 300 },
    { ...ROUTE, routeLevel: 'EXTREME' },
    { ...ROUTE, category: 'NOTICE' },
    { ...ROUTE, title: '' },
    { ...ROUTE, authorId: 999 }
  ];
  for (const body of bads) assert.equal((await post(f, 'owner', body)).status, 400, JSON.stringify(body));
  assert.equal((await f.request('/api/posts', { method: 'POST', body: ROUTE })).status, 401);
  assert.deepEqual(f.snapshot(), before);
});

test('P02 목록: 비로그인도 읽을 수 있고, 분류·우리 구·추천순으로 볼 수 있다', async t => {
  const f = await basicSetup(t);
  await f.signup('songpa', '송파주민', JAMSIL);
  const a = (await post(f, 'owner', ROUTE)).data;
  const b = (await post(f, 'songpa', { ...ROUTE, title: '석촌호수 산책로', routePlace: '석촌호수 동호' })).data;
  await post(f, 'owner', { category: 'BOAST', title: '보리 자랑', body: '오늘 목욕했어요' });
  await f.request(`/api/posts/${b.id}/like`, { token: f.tok('walker1'), method: 'POST', body: {} });
  await f.request(`/api/posts/${b.id}/like`, { token: f.tok('walker2'), method: 'POST', body: {} });

  const all = await f.request('/api/posts');
  assert.equal(all.status, 200);
  assert.equal(all.data.length, 3);
  const routes = await f.request('/api/posts?category=ROUTE');
  assert.deepEqual(routes.data.map(p => p.id), [b.id, a.id], '최신순');
  const top = await f.request('/api/posts?category=ROUTE&sort=likes');
  assert.equal(top.data[0].id, b.id);
  assert.equal(top.data[0].likeCount, 2);
  const mine = await f.request('/api/posts?category=ROUTE&scope=sigungu', { token: f.tok('owner') });
  assert.deepEqual(mine.data.map(p => p.id), [a.id], '마포구 글만');
  assert.equal((await f.request('/api/posts?scope=sigungu')).status, 401);
  assert.equal((await f.request('/api/posts?category=HACK')).status, 400);
});

test('P03 글 수정·삭제는 작성자만 (관리자는 삭제 가능), 삭제한 글은 목록·상세·사진에서 사라진다', async t => {
  const f = await basicSetup(t);
  const p = (await post(f, 'owner', { ...ROUTE, photo: png })).data;
  const before = f.snapshot();
  assert.equal((await f.request(`/api/posts/${p.id}`, { token: f.tok('walker1'), method: 'PUT', body: { ...ROUTE, title: '남의 글 수정' } })).status, 403);
  assert.equal((await f.request(`/api/posts/${p.id}`, { token: f.tok('walker1'), method: 'DELETE' })).status, 403);
  assert.deepEqual(f.snapshot(), before);

  const edited = await f.request(`/api/posts/${p.id}`, { token: f.tok('owner'), method: 'PUT', body: { ...ROUTE, title: '망원 한강 코스 (수정)' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.title, '망원 한강 코스 (수정)');
  assert.ok(edited.data.photoV, '사진을 보내지 않으면 기존 사진 유지');

  f.db.prepare("UPDATE users SET role='ADMIN' WHERE username='walker2'").run();
  assert.equal((await f.request(`/api/posts/${p.id}`, { token: f.tok('walker2'), method: 'DELETE' })).status, 200);
  assert.equal((await f.request(`/api/posts/${p.id}`)).status, 404);
  assert.equal((await f.request('/api/posts')).data.length, 0);
  assert.equal((await fetch(`${f.base}/api/posts/${p.id}/photo`)).status, 404);
  assert.equal((await f.request(`/api/posts/${p.id}`, { token: f.tok('owner'), method: 'DELETE' })).status, 404);
});

test('P04 댓글: 로그인 사용자가 달고, 본인 댓글만 삭제할 수 있다', async t => {
  const f = await basicSetup(t);
  const p = (await post(f, 'owner', { category: 'FREE', title: '대형견 하네스 추천', body: '어떤 게 좋을까요?' })).data;
  const c = await f.request(`/api/posts/${p.id}/comments`, { token: f.tok('walker1'), method: 'POST', body: { body: 'H형 하네스 좋아요' } });
  assert.equal(c.status, 201);
  assert.equal(c.data.authorName, '산책러1');
  assert.equal((await f.request(`/api/posts/${p.id}/comments`, { method: 'POST', body: { body: '비로그인' } })).status, 401);
  assert.equal((await f.request(`/api/posts/${p.id}/comments`, { token: f.tok('walker1'), method: 'POST', body: { body: '   ' } })).status, 400);

  const detail = await f.request(`/api/posts/${p.id}`);
  assert.equal(detail.data.commentCount, 1);
  assert.equal(detail.data.comments[0].body, 'H형 하네스 좋아요');

  assert.equal((await f.request(`/api/comments/${c.data.id}`, { token: f.tok('owner'), method: 'DELETE' })).status, 403, '글쓴이라도 남의 댓글은 삭제 불가');
  assert.equal((await f.request(`/api/comments/${c.data.id}`, { token: f.tok('walker1'), method: 'DELETE' })).status, 200);
  assert.equal((await f.request(`/api/posts/${p.id}`)).data.comments.length, 0);
  assert.equal((await f.request(`/api/comments/${c.data.id}`, { token: f.tok('walker1'), method: 'DELETE' })).status, 404);

  await f.request(`/api/posts/${p.id}`, { token: f.tok('owner'), method: 'DELETE' });
  assert.equal((await f.request(`/api/posts/${p.id}/comments`, { token: f.tok('walker1'), method: 'POST', body: { body: '늦은 댓글' } })).status, 404);
});

test('P05 추천: 한 사람당 한 번(동시에 눌러도 1), 본인 글은 추천 불가, 취소 가능', async t => {
  const f = await basicSetup(t);
  const p = (await post(f, 'owner', ROUTE)).data;
  const like = who => f.request(`/api/posts/${p.id}/like`, { token: f.tok(who), method: 'POST', body: {} });
  const results = await Promise.all([like('walker1'), like('walker1'), like('walker1')]);
  assert.deepEqual(results.map(r => r.status), [200, 200, 200]);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM post_likes').get().n, 1);
  assert.deepEqual((await like('walker2')).data, { liked: true, likeCount: 2 });
  assert.equal((await like('owner')).status, 403);

  const viewed = await f.request(`/api/posts/${p.id}`, { token: f.tok('walker1') });
  assert.equal(viewed.data.likedByMe, 1);
  const off = await f.request(`/api/posts/${p.id}/like`, { token: f.tok('walker1'), method: 'DELETE' });
  assert.deepEqual(off.data, { liked: false, likeCount: 1 });
});

test('P06 사진과 함께 글 작성, 사진 저장이 실패하면 글도 저장되지 않는다 (트랜잭션)', async t => {
  const f = await basicSetup(t);
  const ok = await post(f, 'owner', { category: 'BOAST', title: '보리 산책 사진', body: '오늘 날씨 최고', photo: png });
  assert.equal(ok.status, 201);
  const res = await fetch(`${f.base}/api/posts/${ok.data.id}/photo`);
  assert.equal(res.headers.get('content-type'), 'image/png');

  const before = f.snapshot();
  const fake = `data:image/png;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}`;
  assert.equal((await post(f, 'owner', { category: 'BOAST', title: '가짜 사진', body: '...', photo: fake })).status, 400);
  f.db.exec(`CREATE TRIGGER fail_photo BEFORE INSERT ON post_photos BEGIN SELECT RAISE(ABORT, 'TEST_INJECTED_FAILURE'); END`);
  assert.equal((await post(f, 'owner', { category: 'BOAST', title: '저장 실패', body: '...', photo: png })).status, 500);
  assert.deepEqual(f.snapshot(), before, '글도 사진도 저장되지 않음');
});

test('P07 검색: 제목·내용·출발 지점에서 찾고, 분류와 함께 쓸 수 있으며, %·_는 글자 그대로, 너무 긴 검색어는 400', async t => {
  const f = await basicSetup(t);
  await post(f, 'owner', ROUTE);                                                                  // 출발 지점에 '망원한강공원'
  await post(f, 'owner', { category: 'FREE', title: '하네스 추천해 주세요', body: '가슴줄이 좋을까요?' });
  await post(f, 'walker1', { category: 'BOAST', title: '오늘 100% 신났어요', body: '공원에서 뛰어놀았어요.' });
  const find = async (q, extra = '') => (await f.request(`/api/posts?q=${encodeURIComponent(q)}${extra}`)).data.map(p => p.title);

  assert.deepEqual(await find('하네스'), ['하네스 추천해 주세요']);                               // 제목
  assert.deepEqual(await find('가슴줄'), ['하네스 추천해 주세요']);                               // 내용
  assert.deepEqual(await find('망원한강공원 2번'), ['망원한강공원 한 바퀴']);                     // 출발 지점
  assert.deepEqual(await find('공원', '&category=BOAST'), ['오늘 100% 신났어요']);                // 분류와 함께
  assert.deepEqual(await find('100%'), ['오늘 100% 신났어요']);
  assert.deepEqual(await find('%'), ['오늘 100% 신났어요'], '%는 모든 글이 아니라 % 글자만 찾는다');
  assert.deepEqual(await find('_'), []);
  assert.equal((await find('   ')).length, 3, '공백만 있으면 검색하지 않음');
  const long = await f.request(`/api/posts?q=${'가'.repeat(31)}`);
  assert.equal(long.status, 400);
});
