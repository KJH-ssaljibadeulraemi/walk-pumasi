// 동네(지역) 규칙: 같은 시·군·구 이웃만 지원, 목록 필터, 요청 지역 스냅샷
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup, HOME } from './helpers.js';

const SONGPA = { sido: '서울특별시', sigungu: '송파구', dong: '잠실본동' };

test('R01 가입한 동네가 내 정보에 저장되고, 요청에는 작성 당시 동네가 기록된다', async t => {
  const f = await basicSetup(t);
  const me = await f.request('/api/me', { token: f.tok('owner') });
  assert.deepEqual(me.data.region, HOME);
  const r = await f.createRequest('owner', [f.dog.id]);
  assert.equal(r.data.sigungu, '마포구');
  assert.equal(r.data.dong, '망원1동');
});

test('R02 다른 시·군·구 사용자는 지원할 수 없다 (403, 데이터 변화 없음)', async t => {
  const f = await basicSetup(t);
  await f.signup('farwalker', '먼이웃', SONGPA);
  const r = await f.createRequest('owner', [f.dog.id]);
  const before = f.snapshot();
  const res = await f.apply('farwalker', r.data.id);
  assert.equal(res.status, 403);
  assert.match(res.data.message, /마포구 이웃만/);
  assert.deepEqual(f.snapshot(), before);
  // 같은 구의 다른 동은 지원 가능
  await f.signup('nearwalker', '옆동네', { ...HOME, dong: '서교동' });
  assert.equal((await f.apply('nearwalker', r.data.id)).status, 201);
});

test('R03 목록: 로그인하면 내 시·군·구가 기본, 같은 동네가 먼저, scope로 범위 선택', async t => {
  const f = await basicSetup(t);
  await f.signup('seogyo', '서교', { ...HOME, dong: '서교동' });
  await f.signup('songpa', '송파', SONGPA);
  const d1 = (await f.addDog('seogyo', '비글')).data;
  const d2 = (await f.addDog('songpa', '말티즈')).data;
  await f.createRequest('seogyo', [d1.id], { startInHours: 5 });   // 마포구 서교동 (더 이른 시간)
  await f.createRequest('owner', [f.dog.id], { startInHours: 10 }); // 마포구 망원1동
  await f.createRequest('songpa', [d2.id], { startInHours: 3 });    // 송파구

  const mine = await f.request('/api/requests', { token: f.tok('walker1') }); // walker1 = 망원1동
  assert.deepEqual(mine.data.map(r => r.dong), ['망원1동', '서교동'], '같은 구만, 같은 동네가 먼저');
  const dong = await f.request('/api/requests?scope=dong', { token: f.tok('walker1') });
  assert.deepEqual(dong.data.map(r => r.dong), ['망원1동']);
  const all = await f.request('/api/requests?scope=all', { token: f.tok('walker1') });
  assert.equal(all.data.length, 3);
  const guest = await f.request('/api/requests');
  assert.equal(guest.data.length, 3, '비로그인은 전체');
  assert.equal((await f.request('/api/requests?scope=dong')).status, 401);
  assert.equal((await f.request('/api/requests?scope=world', { token: f.tok('walker1') })).status, 400);
});

test('R04 동네를 바꿔도 이미 올린 요청의 동네는 그대로 (스냅샷)', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const moved = await f.request('/api/me/region', { token: f.tok('owner'), method: 'PUT', body: SONGPA });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.region.sigungu, '송파구');
  const again = await f.request(`/api/requests/${r.data.id}`, { token: f.tok('owner') });
  assert.equal(again.data.sigungu, '마포구');
  const bad = await f.request('/api/me/region', { token: f.tok('owner'), method: 'PUT', body: { ...SONGPA, sigungu: '없는구' } });
  assert.equal(bad.status, 400);
});
