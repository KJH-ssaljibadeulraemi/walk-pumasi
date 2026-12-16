import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

// 환경변수: PORT, HOST, DB_PATH, JWT_SECRET  (.env.example 참고)
const dataDir = fileURLToPath(new URL('../data/', import.meta.url));
mkdirSync(dataDir, { recursive: true });

let secret = process.env.JWT_SECRET;
if (!secret) {
  // 로컬 개발 편의: 없으면 data/jwt-secret.txt를 만들어 재사용합니다. (data/는 Git에 올리지 않음)
  const keyPath = fileURLToPath(new URL('../data/jwt-secret.txt', import.meta.url));
  try { secret = readFileSync(keyPath, 'utf8').trim(); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    secret = randomBytes(48).toString('hex');
    writeFileSync(keyPath, secret, { mode: 0o600, flag: 'wx' });
  }
}
if (secret.length < 32) throw new Error('JWT_SECRET은 32자 이상이어야 합니다.');

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT는 1~65535 정수여야 합니다.');
const host = process.env.HOST || '127.0.0.1';

const db = openDb(process.env.DB_PATH);
const server = createApp({ db, secret }).listen(port, host, () => {
  console.log(`🐾 산책 품앗이 실행: http://${host}:${port}`);
  if (host === '127.0.0.1') console.log('   (외부 접속을 허용하려면 HOST=0.0.0.0 으로 실행하세요)');
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
