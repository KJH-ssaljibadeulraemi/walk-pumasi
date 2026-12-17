// 산책 요청별 보호자 ↔ 산책러 1:1 채팅
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup } from './helpers.js';

const JAMSIL = { sido: '서울특별시', sigungu: '송파구', dong: '잠실본동' };

async function setup(t) {
  const f = await basicSetup(t);
  const req = (await f.createRequest('owner', [f.dog.id])).data;
  const uid = name => f.db.prepare('SELECT id FROM users WHERE username=?').get(name).id;
  const room = (who, walker, q = '', id = req.id) => f.request(`/api/requests/${id}/chats/${uid(walker)}${q}`, { token: f.tok(who) });
  const send = (who, walker, body, id = req.id) => f.request(`/api/requests/${id}/chats/${uid(walker)}`, { token: f.tok(who), method: 'POST', body: { body } });
  return { f, req, uid, room, send };
}

test('CH01 산책러가 먼저 질문하고 보호자가 답한다. 내 쪽 대화방 목록과 안 읽은 수, 읽음 처리', async t => {
  const { f, req, uid, room, send } = await setup(t);
  const first = await send('walker1', 'walker1', '안녕하세요! 보리가 다른 강아지와도 잘 지내나요?');
  assert.equal(first.status, 201);
  assert.equal(first.data.senderId, uid('walker1'));

  // 보호자 쪽: 안 읽은 1개, 목록에 산책러1 방
  assert.equal((await f.request('/api/chats/unread', { token: f.tok('owner') })).data.unread, 1);
  const rooms = (await f.request('/api/chats', { token: f.tok('owner') })).data;
  assert.deepEqual(rooms.map(r => [r.requestId, r.walkerName, r.unread, r.dogNames]), [[req.id, '산책러1', 1, '보리']]);

  // 보호자가 방을 열면 읽음 처리, 답장
  const opened = await room('owner', 'walker1');
  assert.equal(opened.status, 200);
  assert.equal(opened.data.role, 'OWNER');
  assert.equal(opened.data.canSend, true);
  assert.equal(opened.data.messages.length, 1);
  assert.equal((await f.request('/api/chats/unread', { token: f.tok('owner') })).data.unread, 0);
  const reply = await send('owner', 'walker1', '네, 순해요. 다만 큰 소리에 놀라요.');
  assert.equal(reply.status, 201);

  // 산책러는 새 메시지만 받아볼 수 있다(after)
  const fresh = await room('walker1', 'walker1', `?after=${first.data.id}`);
  assert.deepEqual(fresh.data.messages.map(m => m.body), ['네, 순해요. 다만 큰 소리에 놀라요.']);
  assert.equal(fresh.data.role, 'WALKER');
  assert.ok((await room('owner', 'walker1')).data.messages[0].readAt, '산책러가 연 뒤에는 보호자 화면에서 첫 메시지가 읽음');
  assert.equal((await f.request('/api/chats', { token: f.tok('walker1') })).data[0].ownerName, '보호자');
});

test('CH02 보호자는 지원자에게는 먼저 말을 걸 수 있지만, 아무 이웃에게나 먼저 걸 수는 없다', async t => {
  const { f, req, room, send } = await setup(t);
  const before = f.snapshot();
  assert.equal((await send('owner', 'walker2', '산책 가능하세요?')).status, 403);
  assert.equal((await room('owner', 'walker2')).status, 403);
  assert.deepEqual(f.snapshot(), before);

  await f.apply('walker2', req.id);
  assert.equal((await room('owner', 'walker2')).status, 200, '지원자와는 메시지 없이도 방을 열 수 있음');
  assert.equal((await send('owner', 'walker2', '지원 고마워요. 내일 시간 괜찮으세요?')).status, 201);
  // 답장하면 상대 메시지는 읽음 처리된다
  await send('walker2', 'walker2', '네 괜찮아요!');
  assert.equal((await send('owner', 'walker2', '좋아요')).status, 201);
  assert.equal((await f.request('/api/chats/unread', { token: f.tok('owner') })).data.unread, 0);
});

test('CH03 다른 구 사용자·제3자·보호자 자신과의 방은 막히고, 잘못된 입력은 400 (저장 없음)', async t => {
  const { f, req, uid, room, send } = await setup(t);
  await f.signup('farwalker', '먼동네', JAMSIL);
  await send('walker1', 'walker1', '질문 있어요');
  const before = f.snapshot();

  assert.equal((await send('farwalker', 'farwalker', '저도 할래요')).status, 403);
  assert.equal((await room('walker2', 'walker1')).status, 403, '남의 대화방은 볼 수 없음');
  assert.equal((await send('walker2', 'walker1', '끼어들기')).status, 403);
  assert.equal((await f.request(`/api/requests/${req.id}/chats/${uid('owner')}`, { token: f.tok('owner') })).status, 404);
  assert.equal((await f.request(`/api/requests/${req.id}/chats/${uid('walker1')}`)).status, 401);
  assert.equal((await send('walker1', 'walker1', '')).status, 400);
  assert.equal((await send('walker1', 'walker1', 'x'.repeat(501))).status, 400);
  assert.equal((await room('walker1', 'walker1', '?after=-1')).status, 400);
  assert.equal((await send('walker1', 'walker1', '없는 요청', 9999)).status, 404);
  assert.deepEqual(f.snapshot(), before);
});

test('CH04 매칭되면 매칭된 산책러와만 대화가 이어지고, 다른 지원자 방과 취소된 산책은 읽기만 된다', async t => {
  const { f, req, room, send } = await setup(t);
  const a1 = (await f.apply('walker1', req.id)).data;
  await f.apply('walker2', req.id);
  await send('walker2', 'walker2', '저도 가능해요!');
  await f.accept('owner', a1.id);

  assert.equal((await send('owner', 'walker1', '내일 뵈어요')).status, 201);
  const closed = await room('walker2', 'walker2');
  assert.equal(closed.data.canSend, false);
  assert.match(closed.data.closedReason, /다른 산책러와 매칭/);
  const rejected = await send('walker2', 'walker2', '혹시 취소되면 연락 주세요');
  assert.equal(rejected.status, 409);
  assert.equal((await send('owner', 'walker2', '죄송해요')).status, 409);

  await f.cancel('owner', req.id);
  assert.equal((await send('walker1', 'walker1', '취소됐네요')).status, 409);
  assert.equal((await room('walker1', 'walker1')).data.messages.length, 1, '취소 후에도 지난 대화는 읽을 수 있음');
});
