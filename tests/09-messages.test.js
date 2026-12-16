// 사용자에게 보이는 오류 문구: 받침에 맞는 조사(을/를, 은/는)를 쓰는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { josa } from '../src/errors.js';
import { basicSetup } from './helpers.js';

test('E01 josa: 받침이 있으면 을·은, 없으면 를·는, 한글이 아니면 둘 다', () => {
  assert.equal(josa('산책 요청', '을를'), '산책 요청을');
  assert.equal(josa('반려견', '을를'), '반려견을');
  assert.equal(josa('사진', '을를'), '사진을');
  assert.equal(josa('지원서', '을를'), '지원서를');
  assert.equal(josa('비밀번호', '은는'), '비밀번호는');
  assert.equal(josa('닉네임', '은는'), '닉네임은');
  assert.equal(josa('보리, 콩이', '은는'), '보리, 콩이는');
  assert.equal(josa('API', '을를'), 'API을(를)');
});

test('E02 API 오류 문구에 "(를)" 같은 겸용 조사가 나오지 않는다', async t => {
  const f = await basicSetup(t);
  const nf = await f.request('/api/requests/9999', { token: f.tok('owner') });
  assert.equal(nf.status, 404);
  assert.equal(nf.data.message, '산책 요청을 찾을 수 없습니다.');
  const app = await f.request('/api/applications/9999/accept', { token: f.tok('owner'), method: 'POST', body: {} });
  assert.equal(app.data.message, '지원서를 찾을 수 없습니다.');
});
