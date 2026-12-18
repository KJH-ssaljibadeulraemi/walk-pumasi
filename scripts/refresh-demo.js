// 시연 데이터의 날짜를 다시 맞춥니다.
// 예시 데이터는 넣은 시각 기준으로 "26시간 뒤" 같은 일정이 만들어지므로, 하루가 지나면
// 모집 중 요청의 시작 시간이 지나 수락 시연을 할 수 없습니다.
// 시작이 3시간 안으로 다가왔거나 지난 모집 중(OPEN) 요청을 보호자가 취소(전액 환불)하고,
// 같은 시각의 다음 날짜로 다시 올린 뒤 대기 중이던 지원자가 다시 지원하게 합니다.
// 모든 변경은 실제 서비스 규칙(createRequest·cancel·apply)을 그대로 거칩니다.
//   npm run db:refresh   (Docker: sudo docker exec walk-pumasi node --no-warnings scripts/refresh-demo.js)
import { openDb } from '../src/db.js';
import { createRepository } from '../src/repository.js';
import { createService } from '../src/service.js';

const HOUR = 3600000;
const db = openDb(process.env.DB_PATH);
const repo = createRepository(db);
const svc = createService(repo);

const stale = db.prepare(`SELECT id FROM walk_requests WHERE status='OPEN' AND start_at <= ?`)
  .all(new Date(Date.now() + 3 * HOUR).toISOString());

if (stale.length === 0) console.log('다시 맞출 모집 중 요청이 없습니다.');
for (const { id } of stale) {
  const r = repo.request(id);
  const owner = repo.user(r.ownerId);
  const pending = repo.applicationsFor(id).filter(a => a.status === 'PENDING');

  let start = new Date(r.startAt).getTime();
  while (start < Date.now() + 20 * HOUR) start += 24 * HOUR;

  svc.cancel(owner, id);
  const next = svc.createRequest(owner, {
    dogIds: r.dogs.map(d => d.id), startAt: new Date(start).toISOString(),
    durationMin: r.durationMin, place: r.place, memo: r.memo
  });
  for (const a of pending) svc.apply(repo.user(a.walkerId), next.id, a.message);
  console.log(`#${id} ${r.place} → #${next.id} ${new Date(start).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} (지원자 ${pending.length}명 다시 지원)`);
}
