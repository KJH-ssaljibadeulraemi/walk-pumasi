# 버그 리포트 01 — DB 구조가 바뀐 뒤 서버가 켜지지 않고, 초기화도 실패한 문제

- 프로젝트: 멍워크 (처음 이름 산책 품앗이, 웹서비스설계 Term Project)
- 작성: 김종호 (202118025)
- 발생일: 2026-12-16
- 관련 커밋
  - `dd0f4cb` fix: DB 파일이 잠겨 있을 때 초기화 실패 이유 안내
  - `3d783ed` fix: 시드 비밀번호 예시가 규칙(8자 이상)에 맞지 않던 문제
  - 서버 시작 시 DB 버전 검사·자동 열 추가: `src/db.js` 의 `openDb()` (git 저장소를 만들기 전에 수정해 첫 커밋 `feat: DB 스키마`에 포함)

---

## 1. 오류 상황과 재현 방법

이 문제는 한 번에 세 단계로 이어졌다.

### ① 서버가 시작되자마자 종료됨
노쇼 규칙(산책 상태 `NO_SHOW`)을 추가한 코드를 받은 뒤, 예전에 만든 `data/app.sqlite`를 그대로 둔 채 `npm start`를 실행했다.

```text
> node --no-warnings src/server.js

Error: DB 스키마가 이전 버전입니다. npm run db:reset -- --yes 로 다시 만든 뒤 예시 데이터를 넣어주세요.
    at openDb (src/db.js:154:11)
    at src/server.js:28:12
Node.js v24.22.1
```

**재현**: 노쇼 규칙 추가 전 버전으로 DB를 만든 뒤, 현재 코드로 `npm start`.

### ② 안내대로 초기화했더니 EPERM 오류
안내에 따라 `npm run db:reset -- --yes`를 실행했지만, 원인 설명 없이 Node 내부 오류만 출력되고 멈췄다.

```text
Error: EPERM, Permission denied: '...\data\app.sqlite'
    at rmSync (node:fs:1282:18)
    at scripts/reset-db.js:11:56
  code: 'EPERM'
```

**재현**: 서버(또는 DB 파일을 연 다른 프로그램)를 켜 둔 상태에서 `npm run db:reset -- --yes`.
같은 증상을 다른 프로세스가 DB 파일을 연 상태로 만들어 다시 재현했다.

### ③ 예시 데이터 넣기도 실패
README 예시를 그대로 따라 `DEMO_PASSWORD='원하는비밀번호'`로 시드를 실행했더니 거절됐다.
`원하는비밀번호`는 7자라서 시연 계정 비밀번호 규칙(8자 이상)에 걸렸고, 오류 문구는 몇 자인지 알려주지 않았다.
또 README의 첫 예시는 macOS/Linux 문법이어서 Windows PowerShell에서는 그대로 쓸 수 없었다.

> 당시 터미널 화면은 캡처해 두지 못해, 위 오류 문구는 터미널 출력을 그대로 옮겨 적었다.

---

## 2. 원인

| 단계 | 원인 |
|---|---|
| ① | SQLite의 `CREATE TABLE IF NOT EXISTS`는 **이미 있는 테이블을 바꾸지 않는다.** 예전 DB의 `walk_requests.status` CHECK 제약에는 `NO_SHOW`가 없어서, 그대로 두면 노쇼 처리 시 저장이 실패한다. SQLite는 기존 CHECK 제약을 `ALTER`로 바꿀 수 없다. |
| ② | Windows에서는 **다른 프로그램이 열고 있는 파일을 지울 수 없다.** 실행 중인 서버, VS Code, OneDrive 동기화가 DB 파일을 잡고 있었다. 초기화 스크립트는 이 경우를 처리하지 않았다. |
| ③ | 문서의 **예시 값 자체가 규칙을 어겼다.** 오류 문구도 현재 길이와 OS별 입력 방법을 알려주지 않았다. |

오류 문구만으로는 원인을 알 수 없어 화면을 캡처해 물어봤다. 코드가 아니라 **내 컴퓨터에 남아 있던 예전 DB 파일**이 새 코드와 맞지 않은 것이었고, 초기화가 실패한 것도 그 파일을 서버가 열고 있었기 때문이었다.

---

## 3. 수정 내용

### ① 서버 시작 시 DB 버전 검사 (`src/db.js` `openDb()`)
- 예전 구조의 DB면 **잘못된 상태로 실행되지 않도록** 바로 멈추고, 해결 명령을 안내한다.
  데이터가 꼬인 채 실행되는 것보다 시작 단계에서 막는 편이 안전하다고 판단했다.
- 반대로 **열 추가만으로 해결되는 변경**(비상 연락처 `phone`)은 데이터를 지우지 않고 자동으로 열을 추가한다.

```js
if (!reqSql.includes('NO_SHOW')) {
  db.close();
  throw new Error('DB 스키마가 이전 버전입니다. npm run db:reset -- --yes 로 다시 만든 뒤 예시 데이터를 넣어주세요.');
}
if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'phone'))
  db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
```

### ② 초기화 실패 이유 안내 (`scripts/reset-db.js`, 커밋 `dd0f4cb`)
`EPERM`/`EBUSY`일 때만 잡아서 원인과 해결 순서를 보여 주고 종료 코드 1로 끝낸다. 다른 오류는 그대로 던진다.

```js
} catch (e) {
  if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
  console.error(`DB 파일을 지울 수 없습니다(${e.code}): 다른 프로그램이 파일을 사용 중입니다. ...`);
  process.exit(1);
}
```

### ③ 시드 안내 수정 (`scripts/seed.js`, `README.md`, 커밋 `3d783ed`)
- 예시 값을 `8자이상비밀번호`(8자)로 바꿨다.
- 오류 시 **지금 입력한 길이**와 macOS/Linux, PowerShell **두 가지 입력 방법**을 함께 보여 준다.

---

## 4. 수정 후 확인 결과

| 확인 | 방법 | 결과 |
|---|---|---|
| 기존 DB 자동 보강 | 예전 `app.sqlite` **복사본**으로 서버 시작 | `users.phone` 열이 추가되고 게시판 테이블이 생김. 원본은 그대로 |
| 잠긴 파일 초기화 | 다른 프로세스가 DB를 연 상태에서 `db:reset -- --yes` | 아래 안내문 출력, 종료 코드 1 |
| 잠금 해제 후 초기화 | 프로세스 종료 뒤 다시 실행 | `초기화 완료`, 종료 코드 0 |
| 시드 7자 | `DEMO_PASSWORD='원하는비밀번호'` | `지금 값은 7자입니다.` + 입력 방법 안내, 종료 코드 1 |
| 시드 미입력 | 환경변수 없이 실행 | 입력 방법 안내, 종료 코드 1 |
| 시드 정상 | `DEMO_PASSWORD='8자이상비밀번호'` | 예시 계정 6개 생성, 종료 코드 0 |
| 회귀 확인 | `npm test` | 73개 모두 통과 |

잠긴 파일일 때 새 출력:

```text
DB 파일을 지울 수 없습니다(EPERM): 다른 프로그램이 파일을 사용 중입니다.
1) 실행 중인 서버(npm start)를 Ctrl+C로 끄고
2) VS Code 등에서 연 data 폴더의 DB 파일 탭을 닫은 뒤
3) OneDrive 동기화 중이면 잠시 기다렸다가 다시 실행하세요.
```

수정 후 같은 상황을 임시 DB(`DB_PATH`)로 다시 실행해 확인했다 (2026-12-18).

**서버가 DB를 연 상태에서 초기화** → Node 내부 오류 대신 원인과 해결 순서를 안내하고 종료 코드 1로 멈춘다.

![수정 후: 잠긴 DB 초기화 안내](../images/bug01-locked-reset.webp)

**서버를 끈 뒤 초기화 → 예시 데이터 → 서버 시작** → 모두 정상, 서버가 켜진 뒤 API도 200으로 응답한다.

![수정 후: 초기화 → 예시 데이터 → 서버 시작](../images/bug01-reset-seed-start.webp)

---

## 5. 배운 점 / 남은 한계

- 개발 중 DB 구조를 바꾸면 **이미 만들어진 DB 파일**도 함께 고려해야 한다. 코드만 바꾸면 내 컴퓨터와 배포 서버의 DB가 서로 다른 구조가 될 수 있다.
- 한계: 지금은 버전을 확인하는 방식이 "특정 단어가 있는지"로 단순하다. 변경이 더 많아지면 `PRAGMA user_version` 같은 버전 번호로 단계별 변경(migration)을 관리해야 한다.
- JCloud 배포(2026-12-17)는 빈 Docker 볼륨에서 새로 시작해 예전 DB가 없었다. 이후 구조 변경(매칭 시각 `matched_at`, 글 숨김 `is_hidden`, 채팅·신고 테이블)은 모두 **열·테이블 추가**로만 해서 `openDb()`가 자동으로 보강하므로, 서버 DB를 지우지 않고 `git pull` → 이미지 다시 빌드만으로 업데이트할 수 있다. 서버를 끄지 않고 DB를 지워야 할 때는 컨테이너를 먼저 멈춘다(`docker rm -f`).
