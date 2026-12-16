// 매칭 이후 예외 흐름: 산책러 매칭 취소(MATCHED → OPEN), 보호자 노쇼 신고(MATCHED → NO_SHOW, 전액 환불)
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup, HOUR } from './helpers.js';

const post = (f, user, path) => f.request(path, { token: f.tok(user), method: 'POST', body: {} });
const walkerCancel = (f, user, id) => post(f, user, `/api/requests/${id}/walker-cancel`);
const noShow = (f, user, id) => post(f, user, `/api/requests/${id}/no-show`);
const advance = (f, hours) => { f.clock.now = new Date(f.clock.now.getTime() + hours * HOUR); };

// 보리(대형견 30분, 2,000) 요청에 walker1·walker2 지원 → walker1 수락 (walker2 자동 탈락)
async function matched(f, startInHours = 24) {
  const r = (await f.createRequest('owner', [f.dog.id], { startInHours })).data;
  const a1 = (await f.apply('walker1', r.id)).data;
  const a2 = (await f.apply('walker2', r.id)).data;
  assert.equal((await f.accept('owner', a1.id)).status, 200);
  return { r, a1, a2 };
}
const appStatus = (f, id) => f.db.prepare('SELECT status FROM walk_applications WHERE id=?').get(id).status;
const reqRow = (f, id) => ({ ...f.db.prepare('SELECT status, walker_id AS walkerId FROM walk_requests WHERE id=?').get(id) });

// ---------- 산책러 매칭 취소 ----------

test('M01 산책러가 매칭을 취소하면 다시 모집중, 탈락했던 지원자는 대기로 복구, 발자국은 계속 예치', async t => {
  const f = await basicSetup(t);
  const { r, a1, a2 } = await matched(f);
  assert.equal(appStatus(f, a2.id), 'REJECTED');
  const res = await walkerCancel(f, 'walker1', r.id);
  assert.equal(res.status, 200);
  assert.equal(res.data.restoredCount, 1);
  assert.deepEqual(reqRow(f, r.id), { status: 'OPEN', walkerId: null });
  assert.equal(appStatus(f, a1.id), 'WITHDRAWN');
  assert.equal(appStatus(f, a2.id), 'PENDING');
  assert.equal(f.points('owner'), 1000, '보호자 발자국은 환불되지 않고 예치 상태 유지');
  const h = f.db.prepare("SELECT from_status AS f, to_status AS t FROM request_history WHERE action='WALKER_CANCEL'").all();
  assert.deepEqual(h.map(x => ({ ...x })), [{ f: 'MATCHED', t: 'OPEN' }]);
  // 보호자는 다른 지원자를 다시 수락할 수 있고, 취소한 산책러는 다시 지원할 수 없음
  assert.equal((await f.accept('owner', a2.id)).status, 200);
  assert.equal(reqRow(f, r.id).walkerId, f.users.walker2.id);
  f.assertConsistent(assert);
});

test('M02 취소한 산책러는 같은 요청에 다시 지원할 수 없다 (409)', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  await walkerCancel(f, 'walker1', r.id);
  assert.equal((await f.apply('walker1', r.id)).status, 409);
});

test('M03 매칭된 산책러가 아니면 매칭 취소 불가 (403), 데이터 변화 없음', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  const before = f.snapshot();
  assert.equal((await walkerCancel(f, 'walker2', r.id)).status, 403);
  assert.equal((await walkerCancel(f, 'owner', r.id)).status, 403);
  assert.deepEqual(f.snapshot(), before);
});

test('M04 시작 2시간 전부터는 산책러도 매칭 취소 불가 (409), 데이터 변화 없음', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  advance(f, 22.5); // 시작 1시간 30분 전
  const before = f.snapshot();
  const res = await walkerCancel(f, 'walker1', r.id);
  assert.equal(res.status, 409);
  assert.match(res.data.message, /2시간 전/);
  assert.deepEqual(f.snapshot(), before);
});

test('M05 완료된 산책은 매칭 취소 불가 (409), 두 번 취소해도 한 번만 반영', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  const results = await Promise.all([walkerCancel(f, 'walker1', r.id), walkerCancel(f, 'walker1', r.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 403]); // 두 번째는 이미 매칭 해제되어 본인 산책이 아님
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM request_history WHERE action='WALKER_CANCEL'").get().n, 1);

  const f2 = await basicSetup(t);
  const m = await matched(f2);
  advance(f2, 25);
  await f2.complete('owner', m.r.id);
  assert.equal((await walkerCancel(f2, 'walker1', m.r.id)).status, 409);
});

// ---------- 노쇼 신고 ----------

test('N01 시작 후 보호자가 노쇼를 신고하면 NO_SHOW + 전액 환불, 산책러 적립·수수료 없음', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  advance(f, 24.5);
  const res = await noShow(f, 'owner', r.id);
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'NO_SHOW');
  assert.equal(f.points('owner'), 3000, '걸어둔 2,000 전액 환불');
  assert.equal(f.points('walker1'), 3000, '산책러 적립 없음');
  assert.equal(f.platformPoints(), 0, '수수료 없음');
  const ledger = f.db.prepare("SELECT type, amount FROM point_ledger WHERE request_id=? ORDER BY id").all(r.id).map(x => ({ ...x }));
  assert.deepEqual(ledger, [{ type: 'HOLD', amount: -2000 }, { type: 'REFUND', amount: 2000 }]);
  f.assertConsistent(assert);
});

test('N02 노쇼 처리 후에는 완료·재신고 불가 (409), 완료 후에는 노쇼 신고 불가 (409)', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  advance(f, 24.5);
  await noShow(f, 'owner', r.id);
  assert.equal((await noShow(f, 'owner', r.id)).status, 409);
  assert.equal((await f.complete('owner', r.id)).status, 409);
  assert.equal(f.points('walker1'), 3000);

  const f2 = await basicSetup(t);
  const m = await matched(f2);
  advance(f2, 24.5);
  await f2.complete('owner', m.r.id);
  assert.equal((await noShow(f2, 'owner', m.r.id)).status, 409);
  assert.equal(f2.points('owner'), 1000, '완료 후 환불되지 않음');
  f2.assertConsistent(assert);
});

test('N03 노쇼 신고 권한·시간 규칙: 보호자만, 시작 이후 ~ 종료 후 24시간까지', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  const before = f.snapshot();
  assert.equal((await noShow(f, 'owner', r.id)).status, 409, '시작 전에는 신고 불가 (취소를 사용)');
  advance(f, 24.5);
  assert.equal((await noShow(f, 'walker1', r.id)).status, 403, '산책러는 신고 불가');
  assert.equal((await noShow(f, 'walker2', r.id)).status, 403, '제3자는 신고 불가');
  assert.deepEqual(f.snapshot(), before);
  // 종료(24h + 30분) 후 24시간이 지나면 신고 불가
  f.clock.now = new Date(new Date(r.endAt).getTime() + 24 * HOUR + 1000);
  const late = await noShow(f, 'owner', r.id);
  assert.equal(late.status, 409);
  assert.match(late.data.message, /24시간/);
  assert.deepEqual(f.snapshot(), before);
});

test('N04 모집중(매칭 전) 요청은 노쇼 신고 불가 (409)', async t => {
  const f = await basicSetup(t);
  const r = (await f.createRequest('owner', [f.dog.id])).data;
  advance(f, 24.5);
  assert.equal((await noShow(f, 'owner', r.id)).status, 409);
});

test('N05 노쇼 신고와 완료가 동시에 들어와도 하나만 반영', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  advance(f, 24.5);
  const results = await Promise.all([noShow(f, 'owner', r.id), f.complete('owner', r.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  const status = reqRow(f, r.id).status;
  assert.ok(status === 'NO_SHOW' || status === 'COMPLETED');
  // 환불과 적립이 둘 다 일어나지 않았는지
  const types = f.db.prepare("SELECT type FROM point_ledger WHERE request_id=? AND type IN ('REFUND','REWARD')").all(r.id);
  assert.equal(types.length, 1);
  f.assertConsistent(assert);
});

test('N06 노쇼 환불 저장 중 오류가 나면 상태 변경까지 모두 되돌린다 (트랜잭션)', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  advance(f, 24.5);
  f.db.exec(`CREATE TRIGGER fail_refund BEFORE INSERT ON point_ledger WHEN NEW.type='REFUND'
    BEGIN SELECT RAISE(ABORT, 'TEST_INJECTED_FAILURE'); END;`);
  const before = f.snapshot();
  assert.equal((await noShow(f, 'owner', r.id)).status, 500);
  assert.deepEqual(f.snapshot(), before, '요청 상태·잔액·이력 모두 그대로');
  assert.equal(reqRow(f, r.id).status, 'MATCHED');
  f.db.exec('DROP TRIGGER fail_refund');
  assert.equal((await noShow(f, 'owner', r.id)).status, 200, '오류 원인이 사라지면 다시 처리 가능');
  f.assertConsistent(assert);
});

test('M06 매칭 취소 중 오류가 나면 지원서 복구까지 모두 되돌린다 (트랜잭션)', async t => {
  const f = await basicSetup(t);
  const { r } = await matched(f);
  f.db.exec(`CREATE TRIGGER fail_hist BEFORE INSERT ON request_history WHEN NEW.action='WALKER_CANCEL'
    BEGIN SELECT RAISE(ABORT, 'TEST_INJECTED_FAILURE'); END;`);
  const before = f.snapshot();
  assert.equal((await walkerCancel(f, 'walker1', r.id)).status, 500);
  assert.deepEqual(f.snapshot(), before);
});
