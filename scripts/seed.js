// 시연·채점용 예시 데이터를 넣습니다.
// 비밀번호는 저장소에 넣지 않고 DEMO_PASSWORD 환경변수로 받습니다.
//   macOS/Linux:      DEMO_PASSWORD='8자이상비밀번호' npm run db:seed
//   Windows PowerShell: $env:DEMO_PASSWORD='8자이상비밀번호'; npm run db:seed
import { openDb } from '../src/db.js';
import { createRepository } from '../src/repository.js';
import { createService } from '../src/service.js';

const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 8) {
  const now = password ? ` 지금 값은 ${password.length}자입니다.` : '';
  console.error([
    `DEMO_PASSWORD 환경변수(8자 이상)를 지정해주세요.${now}`,
    "  macOS/Linux:        DEMO_PASSWORD='MyDemoPass1' npm run db:seed",
    "  Windows PowerShell: $env:DEMO_PASSWORD='MyDemoPass1'; npm run db:seed"
  ].join('\n'));
  process.exit(1);
}

const db = openDb(process.env.DB_PATH);
const repo = createRepository(db);
if (repo.userByName('admin')) {
  console.log('이미 예시 데이터가 있습니다. 다시 넣으려면 npm run db:reset 후 실행하세요.');
  process.exit(0);
}

const HOUR = 3600000;
const at = (hoursFromNow) => {
  const d = new Date(Date.now() + hoursFromNow * HOUR);
  d.setMinutes(0, 0, 0);
  return d.toISOString();
};
const live = createService(repo);
// "3시간 전" 시점의 서비스: 이미 시작 시간이 지난 매칭 산책(완료 확인 시연용)을 만들 때 사용
const past = createService(repo, { now: () => new Date(Date.now() - 3 * HOUR) });
const breedId = name => repo.breeds().find(b => b.name === name).id;

const MANGWON = { sido: '서울특별시', sigungu: '마포구', dong: '망원1동' };
const SEOGYO = { sido: '서울특별시', sigungu: '마포구', dong: '서교동' };
const JAMSIL = { sido: '서울특별시', sigungu: '송파구', dong: '잠실본동' };

const admin = live.signup({ username: 'admin', name: '운영자', password, phone: '01000000001', ...MANGWON });
db.prepare("UPDATE users SET role='ADMIN' WHERE id=?").run(admin.id);

const bori = live.signup({ username: 'bori_mom', name: '보리맘', password, phone: '01000000002', ...MANGWON });
const walker1 = live.signup({ username: 'walker_min', name: '산책러 민수', password, phone: '01000000003', ...MANGWON });
const walker2 = live.signup({ username: 'walker_ji', name: '산책러 지은', password, phone: '01000000004', ...SEOGYO });
const coco = live.signup({ username: 'coco_dad', name: '코코아빠', password, phone: '01000000005', ...SEOGYO });
const hodu = live.signup({ username: 'hodu_nuna', name: '호두누나', password, phone: '01000000006', ...JAMSIL });

live.charge(bori, 5000, 'seed-bori-charge-1');

const 보리 = live.createDog(bori, { name: '보리', breedId: breedId('골든리트리버'), note: '사람을 좋아해요. 당김이 조금 있어요.' });
const 콩이 = live.createDog(bori, { name: '콩이', breedId: breedId('말티즈'), note: '겁이 많아요.' });
const 코코 = live.createDog(coco, { name: '코코', breedId: breedId('웰시코기'), note: '' });
live.createDog(coco, { name: '두부', breedId: null, size: 'SMALL', breedName: '믹스견', note: '6kg 믹스' });

const 호두 = live.createDog(hodu, { name: '호두', breedId: breedId('포메라니안'), note: '' });
live.createRequest(hodu, { dogIds: [호두.id], startAt: at(30), durationMin: 30, place: '석촌호수 동호 입구', memo: '송파구 요청 (다른 구 지원 불가 시연용)' });

// 1) 모집중 요청 (지원자 2명) — 수락·자동 탈락 시연용
const open1 = live.createRequest(bori, { dogIds: [보리.id, 콩이.id], startAt: at(26), durationMin: 60, place: '한강공원 망원지구 입구', memo: '보리는 왼쪽, 콩이는 오른쪽에서 걸어요.' });
live.apply(walker1, open1.id, '대형견 산책 경험 많아요!');
live.apply(walker2, open1.id, '근처 살아서 시간 맞출 수 있어요.');

// 2) 모집중 요청 (지원자 없음)
live.createRequest(coco, { dogIds: [코코.id], startAt: at(50), durationMin: 30, place: '망원동 주민센터 앞', memo: '' });

// 3) 이미 시작 시간이 지난 매칭 산책 — 보호자가 "완료 확인"을 누르는 시연용
const matched = past.createRequest(coco, { dogIds: [코코.id], startAt: at(-1), durationMin: 30, place: '성미산 입구', memo: '' });
const app3 = past.apply(walker1, matched.id, '');
past.accept(coco, app3.id);

// 4) 커뮤니티: 추천 산책로 · 강아지 자랑 · 자유·질문 + 댓글·추천
const route = (who, title, body, routePlace, routeMinutes, routeLevel) =>
  live.createPost(who, { category: 'ROUTE', title, body, routePlace, routeMinutes, routeLevel });
const r1 = route(bori, '망원한강공원 강변 코스', '2번 출입구에서 성산대교 방향으로 걷는 평지 코스예요. 음수대가 두 군데 있고 자전거 도로와 분리돼 있어 대형견도 편해요.', '망원한강공원 2번 출입구', 40, 'EASY');
const r2 = route(coco, '성미산 둘레길 짧은 코스', '흙길이라 발바닥에 부담이 적어요. 오르막이 조금 있어서 에너지 넘치는 친구들한테 추천해요.', '성미산 마을극장 앞', 30, 'NORMAL');
const r3 = route(walker2, '경의선숲길 연남동 구간', '나무 그늘이 길게 이어져서 여름 낮에도 걷기 좋아요. 주말 오후엔 사람이 많으니 아침을 추천!', '홍대입구역 3번 출구', 50, 'EASY');
route(hodu, '석촌호수 한 바퀴', '동호·서호 합쳐 한 바퀴 2.5km 정도예요. 벚꽃철엔 붐비니 이른 아침에 가세요.', '석촌호수 동호 입구', 45, 'EASY');
const b1 = live.createPost(bori, { category: 'BOAST', title: '보리 첫 품앗이 산책 다녀왔어요', body: '민수님이 사진까지 보내주셨어요. 덕분에 보리가 오늘 푹 자네요 🐾' });
live.createPost(coco, { category: 'BOAST', title: '코코 미용하고 왔어요', body: '여름 맞이 짧게 잘랐어요. 엉덩이가 더 동그래졌어요.' });
const f1 = live.createPost(hodu, { category: 'FREE', title: '소형견 겨울 산책 옷 추천해주세요', body: '포메라니안인데 털이 있어도 옷을 입혀야 할까요?' });
live.addComment(walker1, r1.id, '저도 여기 자주 가요. 해 질 녘이 제일 예뻐요!');
live.addComment(coco, r1.id, '음수대 정보 감사해요.');
live.addComment(bori, f1.id, '영하로 내려가면 얇은 패딩 정도는 입혀요.');
live.addComment(walker2, b1.id, '보리 너무 귀여워요!');
for (const who of [walker1, walker2, coco]) live.setLike(who, r1.id, true);
for (const who of [bori, walker1]) live.setLike(who, r3.id, true);
live.setLike(walker2, r2.id, true);
live.setLike(coco, b1.id, true);

console.log('예시 데이터를 넣었습니다. 계정: admin, bori_mom, coco_dad, hodu_nuna, walker_min, walker_ji (비밀번호: 방금 DEMO_PASSWORD로 입력한 값)');
db.close();
