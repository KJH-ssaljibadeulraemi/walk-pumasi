// 보호자 취소 수수료: 모집 중·매칭 후 15분 안은 무료, 그 뒤 10%를 산책러 2/3 · 플랫폼 1/3로 나눔
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup, HOUR } from './helpers.js';

const MIN = 60 * 1000;
const later = (f, ms) => { f.clock.now = new Date(f.clock.now.getTime() + ms); };

// 대형견(보리) 30분 = 2,000 걸고 산책러1과 매칭
async function matched(f, dogIds = [f.dog.id]) {
  const r = (await f.createRequest('owner', dogIds)).data;
  const a = (await f.apply('walker1', r.id)).data;
  await f.accept('owner', a.id);
  return r;
}
const detail = (f, who, id) => f.request(`/api/requests/${id}`, { token: f.tok(who) });

test('CF01 모집 중 취소는 언제든 전액 환불, 수수료 없음', async t => {
  const f = await basicSetup(t);
  const r = (await f.createRequest('owner', [f.dog.id])).data;
  await f.apply('walker1', r.id);
  later(f, 5 * HOUR);
  assert.deepEqual((await detail(f, 'owner', r.id)).data.cancelQuote, { penalty: 0, walkerShare: 0, platformShare: 0, refund: 2000, freeUntil: null });
  assert.equal((await f.cancel('owner', r.id)).status, 200);
  assert.equal(f.points('owner'), 3000);
  assert.equal(f.points('walker1'), 3000);
  assert.equal(f.platformPoints(), 0);
  f.assertConsistent(assert);
});

test('CF02 매칭 후 15분 안(14분 59초)은 무료 취소, 미리 보기에 무료 마감 시각이 나온다', async t => {
  const f = await basicSetup(t);
  const matchedAt = f.clock.now.getTime();
  const r = await matched(f);
  later(f, 15 * MIN - 1000);
  const q = (await detail(f, 'owner', r.id)).data.cancelQuote;
  assert.equal(q.penalty, 0);
  assert.equal(q.freeUntil, new Date(matchedAt + 15 * MIN).toISOString());
  assert.equal((await f.cancel('owner', r.id)).status, 200);
  assert.equal(f.points('owner'), 3000);
  assert.equal(f.points('walker1'), 3000);
  f.assertConsistent(assert);
});

test('CF03 매칭 후 15분이 되는 순간부터 10% 수수료: 2,000 → 보호자 1,800 환불, 산책러 +134, 플랫폼 +66', async t => {
  const f = await basicSetup(t);
  const r = await matched(f);
  later(f, 15 * MIN);
  const q = (await detail(f, 'owner', r.id)).data.cancelQuote;
  assert.deepEqual(q, { penalty: 200, walkerShare: 134, platformShare: 66, refund: 1800, freeUntil: null });
  assert.equal((await detail(f, 'walker1', r.id)).data.cancelQuote, undefined, '미리 보기는 보호자에게만');

  const res = await f.cancel('owner', r.id);
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'CANCELLED');
  assert.equal(f.points('owner'), 1000 + 1800, '미리 보기 금액과 실제 환불이 같다');
  assert.equal(f.points('walker1'), 3000 + 134);
  assert.equal(f.platformPoints(), 66);
  const ledger = f.db.prepare('SELECT type, amount FROM point_ledger WHERE request_id=? ORDER BY id').all(r.id).map(l => `${l.type} ${l.amount}`);
  assert.deepEqual(ledger, ['HOLD -2000', 'REFUND 1800', 'REWARD 134', 'FEE 66']);
  const note = f.db.prepare("SELECT note FROM request_history WHERE request_id=? AND action='CANCEL'").get(r.id).note;
  assert.match(note, /취소 수수료 200 \(산책러1님 보상 134, 플랫폼 66\), 발자국 1,800 돌려받음/);
  f.assertConsistent(assert);
});

test('CF04 나누어떨어지지 않으면 산책러 쪽으로: 1,000 → 수수료 100 = 산책러 67 + 플랫폼 33', async t => {
  const f = await basicSetup(t);
  const small = (await f.addDog('owner', '말티즈', '콩이')).data;
  const r = await matched(f, [small.id]);
  later(f, 1 * HOUR);
  assert.equal((await f.cancel('owner', r.id)).status, 200);
  assert.equal(f.points('owner'), 3000 - 100);
  assert.equal(f.points('walker1'), 3000 + 67);
  assert.equal(f.platformPoints(), 33);
  f.assertConsistent(assert);
});

test('CF05 산책러가 매칭을 취소하고 다른 산책러와 다시 매칭되면, 15분은 새 매칭 시각부터 다시 센다', async t => {
  const f = await basicSetup(t);
  const r = (await f.createRequest('owner', [f.dog.id])).data;
  const a1 = (await f.apply('walker1', r.id)).data;
  const a2 = (await f.apply('walker2', r.id)).data;
  await f.accept('owner', a1.id);
  later(f, 1 * HOUR);
  assert.equal((await f.request(`/api/requests/${r.id}/walker-cancel`, { token: f.tok('walker1'), method: 'POST', body: {} })).status, 200);
  assert.equal(f.db.prepare('SELECT matched_at FROM walk_requests WHERE id=?').get(r.id).matched_at, null, '재모집 중에는 매칭 시각이 없다');
  await f.accept('owner', a2.id);
  later(f, 10 * MIN);
  assert.equal((await detail(f, 'owner', r.id)).data.cancelQuote.penalty, 0);
  assert.equal((await f.cancel('owner', r.id)).status, 200);
  assert.equal(f.points('owner'), 3000);
  assert.equal(f.points('walker2'), 3000);
  f.assertConsistent(assert);
});

test('CF06 취소 중 플랫폼 몫 저장이 실패하면 환불·산책러 보상·상태 모두 원래대로', async t => {
  const f = await basicSetup(t);
  const r = await matched(f);
  later(f, 1 * HOUR);
  f.db.exec("CREATE TRIGGER fail_fee BEFORE INSERT ON point_ledger WHEN NEW.type='FEE' BEGIN SELECT RAISE(ABORT, 'TEST_INJECTED_FAILURE'); END;");
  const before = f.snapshot();
  assert.equal((await f.cancel('owner', r.id)).status, 500);
  assert.deepEqual(f.snapshot(), before);
  f.db.exec('DROP TRIGGER fail_fee');
  assert.equal((await f.cancel('owner', r.id)).status, 200, '오류가 사라지면 정상 처리된다');
  assert.equal(f.points('walker1'), 3134);
  f.assertConsistent(assert);
});

test('CF07 같은 취소를 동시에 두 번 보내도 수수료·보상은 한 번만', async t => {
  const f = await basicSetup(t);
  const r = await matched(f);
  later(f, 1 * HOUR);
  const codes = (await Promise.all([f.cancel('owner', r.id), f.cancel('owner', r.id)])).map(x => x.status).sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal(f.points('owner'), 2800);
  assert.equal(f.points('walker1'), 3134);
  assert.equal(f.platformPoints(), 66);
  f.assertConsistent(assert);
});
