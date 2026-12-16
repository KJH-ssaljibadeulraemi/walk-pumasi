import jwt from 'jsonwebtoken';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { AppError } from './errors.js';

const issuer = 'walk-pumasi', audience = 'walk-pumasi-web';

// 비밀번호는 사용자별 salt + scrypt(64바이트)로 해시해 저장합니다. 원문은 저장하지 않습니다.
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') };
}

export const publicUser = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, points: u.points,
  region: { sido: u.sido, sigungu: u.sigungu, dong: u.dong }, phone: u.phone });

export function createAuth(db, secret) {
  const invalid = () => new AppError(401, 'INVALID_CREDENTIALS', '아이디 또는 비밀번호가 올바르지 않습니다.');
  return {
    issue(user) {
      return jwt.sign({}, secret, { algorithm: 'HS256', subject: String(user.id), issuer, audience, expiresIn: '2h' });
    },
    login(username, password) {
      const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
      if (!user || user.role === 'SYSTEM') {
        scryptSync(password, 'timing-dummy-salt', 64); // 존재 여부에 따른 응답 시간 차이를 줄입니다.
        throw invalid();
      }
      const ok = timingSafeEqual(scryptSync(password, user.salt, 64), Buffer.from(user.password_hash, 'hex'));
      if (!ok) throw invalid();
      return { accessToken: this.issue(user), user: publicUser(user) };
    },
    // 인증: 토큰 검증 후 사용자·역할은 항상 DB에서 다시 읽습니다.
    middleware(req, _res, next) {
      const header = req.get('Authorization') || '';
      if (!header.startsWith('Bearer ')) return next(new AppError(401, 'TOKEN_REQUIRED', '로그인이 필요합니다.'));
      try {
        const payload = jwt.verify(header.slice(7), secret, { algorithms: ['HS256'], issuer, audience });
        if (typeof payload !== 'object' || !/^\d+$/.test(payload.sub)) throw new Error();
        const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(payload.sub));
        if (!user || user.role === 'SYSTEM') throw new Error();
        req.user = publicUser(user);
        next();
      } catch (e) {
        next(new AppError(401, e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
          '로그인이 만료되었거나 토큰이 유효하지 않습니다. 다시 로그인해주세요.'));
      }
    },
    requireAdmin(req, _res, next) {
      if (req.user?.role !== 'ADMIN') return next(new AppError(403, 'FORBIDDEN', '관리자만 접근할 수 있습니다.'));
      next();
    }
  };
}
