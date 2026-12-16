// 게시글 신고 → 자동 숨김 → 관리자 검토(숨김 확정 / 복구) 흐름
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers.js';

const FREE = { category: 'FREE', title: '산책 친구 구해요', body: '주말 아침에 같이 걸어요.' };

async function setup(t) {
  const f = await fixture(t);
  for (const u of ['writer', 'rep1', 'rep2', 'rep3', 'rep4', 'boss']) await f.signup(u);
  f.db.prepare("UPDATE users SET role='ADMIN' WHERE username='boss'").run();
  const p = (await f.request('/api/posts', { token: f.tok('writer'), method: 'POST', body: FREE })).data;
  const report = (who, body = { reason: 'SPAM' }, id = p.id) =>
    f.request(`/api/posts/${id}/report`, { token: f.tok(who), method: 'POST', body });
  const moderate = (who, action, note = '', id = p.id) =>
    f.request(`/api/admin/posts/${id}/moderation`, { token: f.tok(who), method: 'POST', body: { action, note } });
  const view = who => f.request(`/api/posts/${p.id}`, who ? { token: f.tok(who) } : {});
  return { f, p, report, moderate, view };
}

test('R01 신고는 로그인한 다른 사람이 한 번만, 본인 글·잘못된 사유·설명 없는 기타는 거절 (거절되면 저장 없음)', async t => {
  const { f, p, report } = await setup(t);
  const before = f.snapshot();
  assert.equal((await f.request(`/api/posts/${p.id}/report`, { method: 'POST', body: { reason: 'SPAM' } })).status, 401);
  assert.equal((await report('writer')).status, 403);
  assert.equal((await report('rep1', { reason: 'HATE' })).status, 400);
  assert.equal((await report('rep1', { reason: 'ETC', detail: ' ' })).status, 400);
  assert.equal((await report('rep1', { reason: 'SPAM', detail: 'x'.repeat(201) })).status, 400);
  assert.equal((await report('rep1', { reason: 'SPAM' }, 9999)).status, 404);
  assert.deepEqual(f.snapshot(), before);

  const ok = await report('rep1', { reason: 'ETC', detail: '산책과 관계없는 홍보 글이에요' });
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.data, { reported: true, hidden: false });
  const again = await report('rep1', { reason: 'ABUSE' });
  assert.equal(again.status, 409);
  assert.equal(again.data.code, 'ALREADY_REPORTED');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM post_reports').get().n, 1);
});

test('R02 신고 3건이 쌓이면 자동 숨김: 목록·상세·사진·댓글·추천에서 빠지고, 작성자·관리자만 본다', async t => {
  const { f, p, report, view } = await setup(t);
  assert.equal((await report('rep1')).data.hidden, false);
  assert.equal((await report('rep2', { reason: 'ABUSE' })).data.hidden, false);
  assert.equal((await view('rep1')).data.reportedByMe, true);
  assert.equal((await view('rep4')).data.reportedByMe, false);
  assert.equal((await report('rep3', { reason: 'PRIVACY' })).data.hidden, true);

  assert.equal((await f.request('/api/posts')).data.length, 0);
  assert.equal((await view()).status, 404);
  assert.equal((await view('rep4')).status, 404);
  assert.equal((await report('rep4')).status, 404, '숨긴 글은 더 신고할 수 없음');
  assert.equal((await f.request(`/api/posts/${p.id}/comments`, { token: f.tok('rep4'), method: 'POST', body: { body: '댓글' } })).status, 404);
  assert.equal((await f.request(`/api/posts/${p.id}/like`, { token: f.tok('rep4'), method: 'POST', body: {} })).status, 404);

  const mine = await view('writer');
  assert.equal(mine.status, 200);
  assert.equal(mine.data.isHidden, true);
  assert.equal(mine.data.moderation.action, 'AUTO_HIDE');
  assert.equal(mine.data.reports, undefined, '작성자에게는 신고자 목록을 보여주지 않음');
  assert.equal((await f.request(`/api/posts/${p.id}`, { token: f.tok('writer'), method: 'PUT', body: { ...FREE, title: '고쳤어요' } })).status, 409);

  const adminView = await view('boss');
  assert.equal(adminView.status, 200);
  assert.deepEqual(adminView.data.reports.map(r => r.reason), ['SPAM', 'ABUSE', 'PRIVACY']);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM post_moderation WHERE action='AUTO_HIDE' AND admin_id IS NULL").get().n, 1);
});

test('R03 관리자 복구: 숨김을 풀고 대기 신고를 기각(REJECTED), 처리 기록을 남긴다', async t => {
  const { f, p, report, moderate, view } = await setup(t);
  for (const u of ['rep1', 'rep2', 'rep3']) await report(u);
  const queue = await f.request('/api/admin/reports', { token: f.tok('boss') });
  assert.equal(queue.status, 200);
  assert.deepEqual(queue.data.map(q => [q.id, q.pending, q.isHidden]), [[p.id, 3, 1]]);

  const r = await moderate('boss', 'RESTORE', '단순 모임 글이라 문제없음');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { id: p.id, isHidden: false, resolvedReports: 3 });
  assert.equal((await view()).status, 200);
  assert.equal((await f.request('/api/posts')).data.length, 1);
  assert.deepEqual(f.db.prepare('SELECT DISTINCT status FROM post_reports').all().map(x => x.status), ['REJECTED']);
  assert.equal((await f.request('/api/admin/reports', { token: f.tok('boss') })).data.length, 0, '처리하면 검토 목록에서 빠짐');
  assert.equal((await view('writer')).data.moderation.action, 'RESTORE');

  // 이미 신고했던 사람은 다시 신고할 수 없고, 새 사람의 신고는 다시 대기 상태로 쌓인다.
  assert.equal((await report('rep1')).status, 409);
  assert.equal((await report('rep4')).data.hidden, false, '기각된 신고는 자동 숨김 건수에 들어가지 않음');
});

test('R04 관리자 숨김: 신고를 인정(ACCEPTED)하고 숨긴다. 일반 사용자는 검토할 수 없고, 같은 처리를 두 번 하면 409', async t => {
  const { f, p, report, moderate, view } = await setup(t);
  await report('rep1', { reason: 'ABUSE' });
  const before = f.snapshot();
  assert.equal((await moderate('rep2', 'HIDE')).status, 403);
  assert.equal((await f.request('/api/admin/reports', { token: f.tok('rep2') })).status, 403);
  assert.equal((await moderate('boss', 'DELETE')).status, 400);
  assert.equal((await moderate('boss', 'HIDE', 'x'.repeat(201))).status, 400);
  assert.deepEqual(f.snapshot(), before);

  assert.equal((await moderate('boss', 'HIDE', '욕설 확인')).status, 200);
  assert.equal((await view('rep2')).status, 404);
  assert.equal(f.db.prepare("SELECT status FROM post_reports WHERE post_id=?").get(p.id).status, 'ACCEPTED');
  assert.equal((await moderate('boss', 'HIDE')).status, 409);

  // 신고가 없는 공개 글을 '복구'할 수는 없다.
  const other = (await f.request('/api/posts', { token: f.tok('rep3'), method: 'POST', body: FREE })).data;
  assert.equal((await moderate('boss', 'RESTORE', '', other.id)).status, 409);
  // 숨긴 글도 작성자는 삭제할 수 있다.
  assert.equal((await f.request(`/api/posts/${p.id}`, { token: f.tok('writer'), method: 'DELETE' })).status, 200);
  assert.equal((await f.request('/api/admin/reports', { token: f.tok('boss') })).data.length, 0, '삭제한 글은 검토 목록에서 빠짐');
});

test('R05 동시에 신고해도 한 사람당 1건, 자동 숨김 기록도 1번만 남는다', async t => {
  const { f, report } = await setup(t);
  const results = await Promise.all([report('rep1'), report('rep1'), report('rep2'), report('rep3'), report('rep4')]);
  const codes = results.map(r => r.status).sort();
  // r1 중복은 409, 세 번째 신고에서 숨겨진 뒤 들어온 신고는 404
  assert.equal(codes.filter(c => c === 201).length, 3);
  assert.ok(codes.every(c => [201, 404, 409].includes(c)), String(codes));
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM post_reports').get().n, 3);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM post_moderation').get().n, 1);
  assert.equal(results.filter(r => r.data?.hidden).length, 1);
});
