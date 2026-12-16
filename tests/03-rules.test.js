// 권한 위반 · 입력 오류 · 상태 오류: 서버가 거절하고 데이터는 그대로 유지되는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup, HOUR } from './helpers.js';

// 거절 응답 + 전체 데이터 불변을 함께 확인
async function rejected(f, promise, status, code) {
  const before = f.snapshot();
  const r = await promise();
  assert.equal(r.status, status, JSON.stringify(r.data));
  if (code) assert.equal(r.data.code, code);
  assert.ok(r.data.message, '실패 이유 메시지가 있어야 한다');
  assert.deepEqual(f.snapshot(), before, '거절된 요청은 데이터를 바꾸지 않아야 한다');
  return r;
}

test('P01 본인 요청에는 지원할 수 없다 (403)', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  await rejected(f, () => f.apply('owner', r.data.id), 403);
});

test('P02 다른 사람이 수락·취소·완료할 수 없다 (403)', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const a = await f.apply('walker1', r.data.id);
  await rejected(f, () => f.accept('walker2', a.data.id), 403);
  await rejected(f, () => f.accept('walker1', a.data.id), 403);  // 지원자 본인도 수락 불가
  await rejected(f, () => f.cancel('walker1', r.data.id), 403);
  await f.accept('owner', a.data.id);
  f.clock.now = new Date(f.clock.now.getTime() + 25 * HOUR);
  await rejected(f, () => f.complete('walker1', r.data.id), 403); // 산책러가 스스로 완료 처리 불가
});

test('P03 남의 지원서 철회, 남의 반려견 수정·삭제·요청 포함 불가 (403)', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const a = await f.apply('walker1', r.data.id);
  await rejected(f, () => f.withdraw('walker2', a.data.id), 403);
  await rejected(f, () => f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('walker1'), method: 'PUT', body: { name: '내꺼', breedId: f.breedId('말티즈') } }), 403);
  await rejected(f, () => f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('walker1'), method: 'DELETE' }), 403);
  await rejected(f, () => f.createRequest('walker1', [f.dog.id]), 403);
});

test('P04 지원자 목록은 보호자만 볼 수 있다', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  await f.apply('walker1', r.data.id);
  const asOwner = await f.request(`/api/requests/${r.data.id}`, { token: f.tok('owner') });
  assert.equal(asOwner.data.applications.length, 1);
  const asWalker = await f.request(`/api/requests/${r.data.id}`, { token: f.tok('walker2') });
  assert.equal(asWalker.data.applications, undefined);
  assert.equal((await f.request(`/api/requests/${r.data.id}/history`, { token: f.tok('walker2') })).status, 403);
});

test('I01 요청 입력 오류는 400 (과거 시간, 잘못된 산책 시간, 장소 누락, 반려견 없음, 같은 반려견 두 번)', async t => {
  const f = await basicSetup(t);
  await rejected(f, () => f.createRequest('owner', [f.dog.id], { startInHours: -1 }), 400);
  await rejected(f, () => f.createRequest('owner', [f.dog.id], { durationMin: 45 }), 400);
  await rejected(f, () => f.createRequest('owner', [f.dog.id], { place: '' }), 400);
  await rejected(f, () => f.createRequest('owner', []), 400);
  await rejected(f, () => f.createRequest('owner', [f.dog.id, f.dog.id]), 400);
  await rejected(f, () => f.createRequest('owner', [f.dog.id], { startInHours: 24 * 15 }), 400);
});

test('I02 마리 수 제한: 4마리 400, 대형견 3마리 409', async t => {
  const f = await basicSetup(t);
  await f.charge('owner', 10000);
  const l2 = (await f.addDog('owner', '사모예드', '구름')).data;
  const l3 = (await f.addDog('owner', '진돗개', '백구')).data;
  const l4 = (await f.addDog('owner', '시베리안허스키', '설이')).data;
  await rejected(f, () => f.createRequest('owner', [f.dog.id, l2.id, l3.id, l4.id]), 400);
  await rejected(f, () => f.createRequest('owner', [f.dog.id, l2.id, l4.id]), 409, 'TOO_MANY_LARGE_DOGS');
  const ok = await f.createRequest('owner', [f.dog.id, l2.id, l3.id]); // 대형 2 + 중형 1
  assert.equal(ok.status, 201);
});

test('I03 발자국 부족이면 409, 요청·예치 모두 저장되지 않는다', async t => {
  const f = await basicSetup(t);
  const r = await rejected(f, () => f.createRequest('owner', [f.dog.id], { durationMin: 90 }), 409, 'INSUFFICIENT_POINTS'); // 6000 필요
  assert.match(r.data.message, /보유 3,000/);
});

test('I04 같은 반려견을 겹치는 시간에 다시 요청하면 409', async t => {
  const f = await basicSetup(t);
  await f.charge('owner', 5000);
  await f.createRequest('owner', [f.dog.id], { startInHours: 24, durationMin: 60 });
  await rejected(f, () => f.createRequest('owner', [f.dog.id], { startInHours: 24.5 }), 409, 'DOG_TIME_CONFLICT');
  const after = await f.createRequest('owner', [f.dog.id], { startInHours: 25 }); // 끝나는 시각부터는 가능
  assert.equal(after.status, 201);
});

test('I05 산책러는 같은 시간대에 두 건 매칭될 수 없다 (409)', async t => {
  const f = await basicSetup(t);
  await f.signup('owner2');
  const dog2 = (await f.addDog('owner2', '비글', '초코')).data;
  await f.charge('owner', 5000);
  const r1 = await f.createRequest('owner', [f.dog.id], { startInHours: 24, durationMin: 60 });
  const r2 = await f.createRequest('owner2', [dog2.id], { startInHours: 24.5, durationMin: 30 });
  const a1 = await f.apply('walker1', r1.data.id);
  const a2 = await f.apply('walker1', r2.data.id);
  await f.accept('owner', a1.data.id);
  await rejected(f, () => f.accept('owner2', a2.data.id), 409, 'WALKER_TIME_CONFLICT');
});

test('S01 상태 오류: 취소된 요청에 지원·수락·완료 불가, 완료 전 시간에는 완료 불가 (409)', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const a = await f.apply('walker1', r.data.id);
  await f.accept('owner', a.data.id);
  await rejected(f, () => f.complete('owner', r.data.id), 409);     // 아직 시작 전
  await rejected(f, () => f.apply('walker2', r.data.id), 409);      // 이미 매칭
  await f.cancel('owner', r.data.id);
  await rejected(f, () => f.cancel('owner', r.data.id), 409);
  f.clock.now = new Date(f.clock.now.getTime() + 25 * HOUR);
  await rejected(f, () => f.complete('owner', r.data.id), 409);
});

test('S02 탈락·철회된 지원서는 수락할 수 없다 (409)', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const a1 = await f.apply('walker1', r.data.id);
  const a2 = await f.apply('walker2', r.data.id);
  await f.withdraw('walker2', a2.data.id);
  await rejected(f, () => f.accept('owner', a2.data.id), 409);
  await f.accept('owner', a1.data.id);
  await rejected(f, () => f.withdraw('walker1', a1.data.id), 409); // 수락 후 철회 불가
});

test('S03 진행 중인 요청에 포함된 반려견은 삭제·크기 변경 불가 (409), 이름 수정은 가능', async t => {
  const f = await basicSetup(t);
  await f.createRequest('owner', [f.dog.id]);
  await rejected(f, () => f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('owner'), method: 'DELETE' }), 409);
  await rejected(f, () => f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('owner'), method: 'PUT', body: { name: '보리', breedId: f.breedId('말티즈') } }), 409);
  const rename = await f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('owner'), method: 'PUT', body: { name: '왕보리', breedId: f.breedId('골든리트리버') } });
  assert.equal(rename.status, 200);
});

test('S04 시작 시간이 지난 모집중 요청: 지원·수락 불가, 취소(환불)는 가능', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id], { startInHours: 2 });
  const a = await f.apply('walker1', r.data.id);
  f.clock.now = new Date(f.clock.now.getTime() + 3 * HOUR);
  await rejected(f, () => f.apply('walker2', r.data.id), 409);
  await rejected(f, () => f.accept('owner', a.data.id), 409);
  const list = await f.request('/api/requests');
  assert.equal(list.data.length, 0, '지난 요청은 모집 목록에 보이지 않는다');
  assert.equal((await f.cancel('owner', r.data.id)).status, 200);
  assert.equal(f.points('owner'), 3000);
});

test('C01 충전 규칙: 최소·단위·1회 최대 400, 보유 한도 초과 409', async t => {
  const f = await basicSetup(t);
  await rejected(f, () => f.charge('owner', 50), 400);
  await rejected(f, () => f.charge('owner', 150), 400);
  await rejected(f, () => f.charge('owner', 20000), 400);
  for (let i = 0; i < 4; i++) await f.charge('owner', 10000);            // 43,000
  await rejected(f, () => f.charge('owner', 7100), 409, 'BALANCE_LIMIT');  // 50,100 > 50,000
  assert.equal((await f.charge('owner', 7000)).status, 201);              // 정확히 50,000
  await rejected(f, () => f.request('/api/points/charge', { token: f.tok('owner'), method: 'POST', body: { amount: 1000 } }), 400); // 키 없음
});
