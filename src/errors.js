export class AppError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const bad = (message = '요청 형식이 올바르지 않습니다.') => new AppError(400, 'BAD_INPUT', message);
// 받침 유무에 맞는 조사: josa('비밀번호', '은는') → '비밀번호는'. 한글이 아니면 '을(를)'처럼 둘 다 씁니다.
export function josa(word, pair) {
  const [withBatchim, without] = [...pair];
  const code = String(word).trim().slice(-1).charCodeAt(0) - 0xAC00;
  if (!(code >= 0 && code <= 11171)) return `${word}${withBatchim}(${without})`;
  return word + (code % 28 ? withBatchim : without);
}
export const missing = (what = '대상') => new AppError(404, 'NOT_FOUND', `${josa(what, '을를')} 찾을 수 없습니다.`);
export const forbidden = (message = '이 작업을 수행할 권한이 없습니다.') => new AppError(403, 'FORBIDDEN', message);
export const conflict = (code, message) => new AppError(409, code, message);
export const invalidState = (message = '현재 상태에서는 이 작업을 수행할 수 없습니다.') => new AppError(409, 'INVALID_STATE', message);
