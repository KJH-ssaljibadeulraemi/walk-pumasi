// 중복 요청 · 처리 도중 오류 · 동시 요청: 일부만 저장되거나 두 번 처리되지 않는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup, HOUR } from './helpers.js';

// 특정 저장 단계에서 DB 오류를 일으키는 테스트 전용 트리거 (서비스 코드에는 특별 처리를 넣지 않음)
function injectFailure(db, name, sql) {
  db.exec(`CREATE TRIGGER ${name} ${sql} BEGIN SELECT RAISE(ABORT, 'TEST_INJECTED_FAILURE'); END;`);
}

async function matched(f) {
  const r = await f.createRequest('owner', [f.dog.id]);
  const a = await f.apply('walker1', r.data.id);
  await f.apply('walker2', r.data.id);
  await f.accept('owner', a.data.id);
  return r.data;
}

test('D01 완료를 두 번 눌러도 적립은 한 번만', async t => {
  const f = await basicSetup(t);
  const r = await matched(f);
  f.clock.now = new Date(f.clock.now.getTime() + 25 * HOUR);
  assert.equal((await f.complete('owner', r.id)).status, 200);
  const second = await f.complete('owner', r.id);
  assert.equal(second.status, 409);
  assert.equal(f.points('walker1'), 4600);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM point_ledger WHERE type='REWARD'").get().n, 1);
  f.assertConsistent(assert);
});

test('D02 완료 요청이 동시에 두 번 들어와도 적립은 한 번만', async t => {
  const f = await basicSetup(t);
  const r = await matched(f);
  f.clock.now = new Date(f.clock.now.getTime() + 25 * HOUR);
  const results = await Promise.all([f.complete('owner', r.id), f.complete('owner', r.id), f.complete('owner', r.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409, 409]);
  assert.equal(f.points('walker1'), 4600);
  f.assertConsistent(assert);
});

test('D03 같은 요청에 두 번 지원하면 409, 지원서는 1건', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const results = await Promise.all([f.apply('walker1', r.data.id), f.apply('walker1', r.data.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [201, 409]);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM walk_applications').get().n, 1);
});

test('D04 서로 다른 지원자를 동시에 수락해도 한 명만 매칭', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const a1 = await f.apply('walker1', r.data.id);
  const a2 = await f.apply('walker2', r.data.id);
  const results = await Promise.all([f.accept('owner', a1.data.id), f.accept('owner', a2.data.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  const accepted = f.db.prepare("SELECT COUNT(*) n FROM walk_applications WHERE status='ACCEPTED'").get().n;
  assert.equal(accepted, 1);
});

test('D05 같은 결제 요청 번호로 충전을 두 번 보내면 한 번만 충전', async t => {
  const f = await basicSetup(t);
  const key = 'pay-key-0001';
  const first = await f.charge('owner', 1000, key);
  const second = await f.charge('owner', 1000, key);
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.data.replayed, true);
  assert.equal(f.points('owner'), 4000);
  const conflict = await f.charge('owner', 2000, key);
  assert.equal(conflict.status, 409);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM purchases').get().n, 1);
  f.assertConsistent(assert);
});

test('D06 같은 키로 동시에 충전해도 한 번만 반영', async t => {
  const f = await basicSetup(t);
  const results = await Promise.all(Array.from({ length: 5 }, () => f.charge('owner', 1000, 'same-key-xyz')));
  assert.equal(results.filter(r => r.status === 201).length, 1);
  assert.equal(f.points('owner'), 4000);
});

test('D07 잔액이 1건분만 있을 때 요청을 동시에 두 번 만들면 한 건만 성공', async t => {
  const f = await basicSetup(t);
  const results = await Promise.all([
    f.createRequest('owner', [f.dog.id], { durationMin: 60 }),  // 4000 필요, 잔액 3000 → 둘 다 실패해야 함
    f.createRequest('owner', [f.dog.id], { startInHours: 30 })  // 2000
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const small = (await f.addDog('owner', '말티즈', '콩이')).data;
  const twice = await Promise.all([
    f.createRequest('owner', [small.id], { startInHours: 40 }),
    f.createRequest('owner', [small.id], { startInHours: 50 })
  ]); // 잔액 1000, 각 1000 → 하나만
  assert.deepEqual(twice.map(r => r.status).sort(), [201, 409]);
  assert.equal(f.points('owner'), 0);
  f.assertConsistent(assert);
});

test('F01 완료 중 적립 장부 저장 실패 → 상태·잔액·수수료 모두 원래대로', async t => {
  const f = await basicSetup(t);
  const r = await matched(f);
  f.clock.now = new Date(f.clock.now.getTime() + 25 * HOUR);
  injectFailure(f.db, 'fail_reward', "BEFORE INSERT ON point_ledger WHEN NEW.type='FEE'"); // 적립 다음 단계에서 실패
  const before = f.snapshot();
  const res = await f.complete('owner', r.id);
  assert.equal(res.status, 500);
  assert.deepEqual(f.snapshot(), before);
  f.db.exec('DROP TRIGGER fail_reward');
  assert.equal((await f.complete('owner', r.id)).status, 200, '오류가 사라지면 정상 처리된다');
  f.assertConsistent(assert);
});

test('F02 요청 작성 중 예치 장부 저장 실패 → 요청·반려견 연결·잔액 모두 저장 안 됨', async t => {
  const f = await basicSetup(t);
  injectFailure(f.db, 'fail_hold', "BEFORE INSERT ON point_ledger WHEN NEW.type='HOLD'");
  const before = f.snapshot();
  assert.equal((await f.createRequest('owner', [f.dog.id])).status, 500);
  assert.deepEqual(f.snapshot(), before);
});

test('F03 수락 중 이력 저장 실패 → 매칭·수락·자동 탈락 모두 되돌림', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  const a = await f.apply('walker1', r.data.id);
  await f.apply('walker2', r.data.id);
  injectFailure(f.db, 'fail_accept', "BEFORE INSERT ON request_history WHEN NEW.action='ACCEPT'");
  const before = f.snapshot();
  assert.equal((await f.accept('owner', a.data.id)).status, 500);
  assert.deepEqual(f.snapshot(), before);
});

test('F04 취소 중 환불 장부 저장 실패 → 취소되지 않고 예치 상태 유지', async t => {
  const f = await basicSetup(t);
  const r = await f.createRequest('owner', [f.dog.id]);
  injectFailure(f.db, 'fail_refund', "BEFORE INSERT ON point_ledger WHEN NEW.type='REFUND'");
  const before = f.snapshot();
  assert.equal((await f.cancel('owner', r.data.id)).status, 500);
  assert.deepEqual(f.snapshot(), before);
  f.assertConsistent(assert);
});

test('F05 충전 중 장부 저장 실패 → 결제 기록도 남지 않아 같은 키로 재시도 가능', async t => {
  const f = await basicSetup(t);
  injectFailure(f.db, 'fail_purchase', "BEFORE INSERT ON point_ledger WHEN NEW.type='PURCHASE'");
  const before = f.snapshot();
  assert.equal((await f.charge('owner', 1000, 'retry-key-01')).status, 500);
  assert.deepEqual(f.snapshot(), before);
  f.db.exec('DROP TRIGGER fail_purchase');
  assert.equal((await f.charge('owner', 1000, 'retry-key-01')).status, 201);
  assert.equal(f.points('owner'), 4000);
});
