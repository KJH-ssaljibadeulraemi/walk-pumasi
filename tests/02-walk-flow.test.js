import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup, HOUR } from './helpers.js';

test('W01 정상 흐름: 작성(예치) → 지원 → 수락 → 완료 → 산책러 적립·수수료', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id], { durationMin: 30 });
  assert.equal(r.status, 201);
  assert.equal(r.data.status, 'OPEN');
  assert.equal(r.data.cost, 2000);            // 대형견 30분
  assert.equal(f.points('owner'), 1000);      // 3000 - 2000 예치

  const a = await f.apply('walker1', r.data.id);
  assert.equal(a.status, 201);
  const acc = await f.accept('owner', a.data.id);
  assert.equal(acc.status, 200);
  assert.equal(acc.data.request.status, 'MATCHED');

  f.clock.now = new Date(f.clock.now.getTime() + 25 * HOUR); // 산책 시작 이후
  const done = await f.complete('owner', r.data.id);
  assert.equal(done.status, 200);
  assert.equal(done.data.status, 'COMPLETED');
  assert.equal(f.points('walker1'), 3000 + 1600); // 80% 적립
  assert.equal(f.platformPoints(), 400);          // 20% 수수료
  assert.equal(f.points('owner'), 1000);

  const hist = await f.request(`/api/requests/${r.data.id}/history`, { token: f.tok('owner') });
  assert.deepEqual(hist.data.map(h => h.action), ['CREATE', 'APPLY', 'ACCEPT', 'COMPLETE']);
  f.assertConsistent(assert);
});

test('W02 금액 계산: 대형 1 + 소형 1, 60분 → (2000 + 1000) × 2 = 6,000', async t => {
  const f = await basicSetup(t);
  await f.charge('owner', 5000);
  const small = (await f.addDog('owner', '말티즈', '콩이')).data;
  assert.equal(small.size, 'SMALL');
  const r = await f.createRequest('owner', [f.dog.id, small.id], { durationMin: 60 });
  assert.equal(r.status, 201);
  assert.equal(r.data.cost, 6000);
  assert.equal(r.data.reward, 4800);
  assert.equal(r.data.fee, 1200);
  assert.deepEqual(r.data.dogs.map(d => d.cost).sort((a, b) => a - b), [2000, 4000]);
});

test('W03 화면이 보낸 금액은 받지 않는다 (cost 필드 → 400, 저장 없음)', async t => {
  const f = await basicSetup(t);
  const before = f.snapshot();
  const r = await f.createRequest('owner', [f.dog.id], { cost: 1 });
  assert.equal(r.status, 400);
  assert.deepEqual(f.snapshot(), before);
});

test('W04 견종을 고르면 크기는 서버가 견종으로 정한다 (크기를 속여 보내도 무시)', async t => {
  const f = await basicSetup(t);
  const r = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '몽이', breedId: f.breedId('사모예드'), size: 'SMALL' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.size, 'LARGE');
  const etc = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '두부', breedName: '믹스견', size: 'MEDIUM' } });
  assert.equal(etc.data.size, 'MEDIUM');
  const noSize = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '두부' } });
  assert.equal(noSize.status, 400);
});

test('W05 수락하면 나머지 대기 지원자는 자동 탈락', async t => {
  const f = await basicSetup(t);
  await f.signup('walker3');
  const r = await f.createRequest('owner', [f.dog.id]);
  const a1 = await f.apply('walker1', r.data.id);
  const a2 = await f.apply('walker2', r.data.id);
  const a3 = await f.apply('walker3', r.data.id);
  const acc = await f.accept('owner', a2.data.id);
  assert.equal(acc.data.rejectedCount, 2);
  const apps = (await f.request(`/api/requests/${r.data.id}`, { token: f.tok('owner') })).data.applications;
  assert.deepEqual(apps.map(a => [a.id, a.status]), [[a1.data.id, 'REJECTED'], [a2.data.id, 'ACCEPTED'], [a3.data.id, 'REJECTED']]);
});

test('W06 모집중 취소 → 전액 환불, 대기 지원 탈락', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  await f.apply('walker1', r.data.id);
  assert.equal(f.points('owner'), 1000);
  const c = await f.cancel('owner', r.data.id);
  assert.equal(c.status, 200);
  assert.equal(c.data.status, 'CANCELLED');
  assert.equal(f.points('owner'), 3000);
  const mine = await f.request('/api/me/applications', { token: f.tok('walker1') });
  assert.equal(mine.data[0].status, 'REJECTED');
  f.assertConsistent(assert);
});

test('W07 매칭 후 취소: 시작 2시간 전까지는 가능(취소 수수료 제외 환불), 그 이후는 409', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id], { startInHours: 3 });
  const a = await f.apply('walker1', r.data.id);
  await f.accept('owner', a.data.id);

  f.clock.now = new Date(f.clock.now.getTime() + 1.5 * HOUR); // 시작 1.5시간 전
  const late = await f.cancel('owner', r.data.id);
  assert.equal(late.status, 409);
  assert.equal(f.points('owner'), 1000);

  f.clock.now = new Date(f.clock.now.getTime() - 1 * HOUR);   // 시작 2.5시간 전
  const ok = await f.cancel('owner', r.data.id);
  assert.equal(ok.status, 200);
  // 매칭 30분 뒤 취소라 15분 무료 취소는 지났음 → 2,000의 10%(200)를 뺀 1,800 환불 (자세한 규칙은 12-cancel-fee)
  assert.equal(f.points('owner'), 2800);
  f.assertConsistent(assert);
});

test('W08 충전: 금액만큼 증가, 장부·결제 기록', async t => {
  const f = await basicSetup(t);
  const c = await f.charge('owner', 1300);
  assert.equal(c.status, 201);
  assert.equal(c.data.points, 4300);
  assert.equal(c.data.purchase.priceKrw, 13000);
  f.assertConsistent(assert);
});

test('W09 반려견 삭제는 비활성화로 처리 (목록에서 사라지지만 행은 남음)', async t => {
  const f = await basicSetup(t);
  const d = await f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('owner'), method: 'DELETE' });
  assert.equal(d.status, 200);
  assert.equal(d.data.isActive, 0);
  const list = await f.request('/api/dogs', { token: f.tok('owner') });
  assert.equal(list.data.length, 0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM dogs').get().n, 1);
});
