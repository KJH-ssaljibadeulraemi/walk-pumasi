// 반려견 사진: 형식·용량 검사, 권한, 트랜잭션(사진 저장 실패 시 반려견도 저장 안 됨)
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicSetup } from './helpers.js';

const PNG_1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const png = `data:image/png;base64,${PNG_1x1}`;
const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const jpeg = `data:image/jpeg;base64,${jpegBytes.toString('base64')}`;

test('PH01 사진과 함께 반려견 등록 → 사진 조회 가능 (형식은 파일 내용으로 판별)', async t => {
  const f = await basicSetup(t);
  // data URL에는 jpeg라고 적었지만 실제 내용은 PNG → image/png로 저장
  const r = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '사진견', breedId: f.breedId('말티즈'), photo: `data:image/jpeg;base64,${PNG_1x1}` } });
  assert.equal(r.status, 201);
  assert.ok(r.data.photoV);
  const res = await fetch(`${f.base}/api/dogs/${r.data.id}/photo`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('PH02 이미지가 아닌 파일·형식 오류는 400, 반려견도 등록되지 않는다', async t => {
  const f = await basicSetup(t);
  const before = f.snapshot();
  const fake = `data:image/png;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}`;
  for (const photo of [fake, 'not-a-data-url', 123]) {
    const r = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '가짜', breedId: f.breedId('말티즈'), photo } });
    assert.equal(r.status, 400, String(photo).slice(0, 30));
  }
  assert.deepEqual(f.snapshot(), before);
});

test('PH03 300KB 초과 사진은 413, 데이터 변화 없음', async t => {
  const f = await basicSetup(t);
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(301 * 1024)]);
  const before = f.snapshot();
  const r = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '큰사진', breedId: f.breedId('말티즈'), photo: `data:image/jpeg;base64,${big.toString('base64')}` } });
  assert.equal(r.status, 413);
  assert.deepEqual(f.snapshot(), before);
});

test('PH04 사진 교체·삭제, 사진을 안 보내면 기존 사진 유지', async t => {
  const f = await basicSetup(t);
  const url = `/api/dogs/${f.dog.id}`;
  const body = extra => ({ name: '보리', breedId: f.breedId('골든리트리버'), ...extra });
  assert.ok((await f.request(url, { token: f.tok('owner'), method: 'PUT', body: body({ photo: png }) })).data.photoV);
  const kept = await f.request(url, { token: f.tok('owner'), method: 'PUT', body: body({ note: '메모만 수정' }) });
  assert.ok(kept.data.photoV, '사진 필드가 없으면 그대로');
  await f.request(url, { token: f.tok('owner'), method: 'PUT', body: body({ photo: jpeg }) });
  assert.equal((await fetch(`${f.base}/api/dogs/${f.dog.id}/photo`)).headers.get('content-type'), 'image/jpeg');
  const removed = await f.request(url, { token: f.tok('owner'), method: 'PUT', body: body({ photo: null }) });
  assert.equal(removed.data.photoV, null);
  assert.equal((await fetch(`${f.base}/api/dogs/${f.dog.id}/photo`)).status, 404);
});

test('PH05 남의 반려견 사진은 바꿀 수 없다 (403)', async t => {
  const f = await basicSetup(t);
  const before = f.snapshot();
  const r = await f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('walker1'), method: 'PUT', body: { name: '보리', breedId: f.breedId('골든리트리버'), photo: png } });
  assert.equal(r.status, 403);
  assert.deepEqual(f.snapshot(), before);
});

test('PH06 사진 저장이 실패하면 반려견 등록도 되돌린다 (트랜잭션)', async t => {
  const f = await basicSetup(t);
  f.db.exec(`CREATE TRIGGER fail_photo BEFORE INSERT ON dog_photos BEGIN SELECT RAISE(ABORT,'TEST_INJECTED_FAILURE'); END;`);
  const before = f.snapshot();
  const r = await f.request('/api/dogs', { token: f.tok('owner'), method: 'POST', body: { name: '실패견', breedId: f.breedId('말티즈'), photo: png } });
  assert.equal(r.status, 500);
  assert.deepEqual(f.snapshot(), before);
});

test('PH07 요청 목록의 반려견에도 사진 정보가 포함된다', async t => {
  const f = await basicSetup(t);
  await f.request(`/api/dogs/${f.dog.id}`, { token: f.tok('owner'), method: 'PUT', body: { name: '보리', breedId: f.breedId('골든리트리버'), photo: png } });
  await f.createRequest('owner', [f.dog.id]);
  const list = await f.request('/api/requests');
  assert.ok(list.data[0].dogs[0].photoV);
});
