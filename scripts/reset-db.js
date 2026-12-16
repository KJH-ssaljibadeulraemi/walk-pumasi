// 로컬 DB 파일만 지우고 빈 스키마(견종·플랫폼 계정)로 다시 만듭니다. 서버를 먼저 종료하세요.
import { rmSync, existsSync, statSync } from 'node:fs';
import { defaultDbPath, openDb } from '../src/db.js';

const dbPath = process.env.DB_PATH || defaultDbPath;
if (!process.argv.includes('--yes')) {
  console.log(`다음 DB를 초기화합니다: ${dbPath}\n계속하려면: npm run db:reset -- --yes`);
  process.exit(0);
}
if (existsSync(dbPath) && !statSync(dbPath).isFile()) throw new Error('DB_PATH는 파일이어야 합니다.');
try {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(dbPath + suffix, { force: true });
} catch (e) {
  // Windows에서는 다른 프로그램이 파일을 열고 있으면 지울 수 없습니다(EPERM/EBUSY).
  if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
  console.error(`DB 파일을 지울 수 없습니다(${e.code}): 다른 프로그램이 파일을 사용 중입니다.\n` +
    '1) 실행 중인 서버(npm start)를 Ctrl+C로 끄고\n' +
    '2) VS Code 등에서 연 data 폴더의 DB 파일 탭을 닫은 뒤\n' +
    '3) OneDrive 동기화 중이면 잠시 기다렸다가 다시 실행하세요.');
  process.exit(1);
}
openDb(dbPath).close();
console.log('초기화 완료. 예시 데이터: DEMO_PASSWORD=... npm run db:seed');
