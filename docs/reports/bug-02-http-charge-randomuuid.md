# 버그 리포트 02 — 배포 주소(HTTP)에서만 발자국 충전 화면이 열리지 않은 문제

- 프로젝트: 멍워크 (웹서비스설계 Term Project)
- 작성: 김종호 (202118025)
- 발생일: 2026-12-18 (JCloud 배포 후, 시연 영상 녹화 준비 중)
- 관련 커밋: `489209b` fix: HTTP 배포 주소에서 충전 화면이 crypto.randomUUID 오류로 열리지 않던 문제
- 관련 코드: `public/app.js`의 `newKey()`, `views.charge`

---

## 1. 오류 상황

시연 영상 대본대로 배포 주소 **http://s.jedutools.io:44130** 에서 로그인한 뒤 상단의 **발자국 충전**을 눌렀더니, 충전 화면 대신 오류 화면이 나왔다.

![배포 주소의 충전 화면 오류](../images/bug02-before.webp)

> 화면에 "화면을 불러오지 못했어요 / **crypto.randomUUID is not a function**"이 표시됨. 주소창 왼쪽에 "주의 요함"(HTTP)이 보인다.

### 재현 방법
| 환경 | 주소 | 결과 |
|---|---|---|
| 내 컴퓨터 (개발) | `http://localhost:3000/#/charge` | 정상 |
| JCloud 배포 | `http://s.jedutools.io:44130/#/charge` | **오류** |

같은 코드인데 **주소에 따라서만** 결과가 달랐다. 그래서 개발하는 동안에는 한 번도 보지 못했고, 자동화 테스트(서버 API 테스트 92개)도 모두 통과한 상태였다.

---

## 2. 원인

충전 화면은 "같은 충전이 두 번 저장되지 않게" 화면을 열 때마다 **결제 요청 번호(Idempotency-Key)** 를 하나 만든다. 서버는 같은 번호로 다시 온 요청은 한 번만 충전한다 (테스트 리포트 01의 중복 요청 테스트).

이 번호를 만들 때 쓴 `crypto.randomUUID()`는 브라우저가 **보안 컨텍스트(HTTPS 또는 localhost)에서만** 제공하는 기능이다.

- 개발 주소 `localhost`는 HTTP여도 보안 컨텍스트로 취급된다 → 함수가 있음
- 배포 주소는 도메인 + **HTTP**라 보안 컨텍스트가 아니다 → 함수 자체가 `undefined`

배포 주소의 브라우저 콘솔에서 직접 확인한 값:

```js
window.isSecureContext   // false
typeof crypto.randomUUID // "undefined"
```

---

## 3. 수정 내용

보안 컨텍스트가 아니면 어디서나 제공되는 `crypto.getRandomValues()`로 16바이트 난수를 만들어 32자리 16진수 번호를 쓰도록 바꿨다.

```js
// 결제 요청 번호(Idempotency-Key). crypto.randomUUID는 HTTPS·localhost에서만 있어서
// HTTP 배포 주소에서도 동작하는 getRandomValues로 32자리 16진수를 만듭니다.
function newKey() {
  if (window.isSecureContext && crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}
```

- 충전 화면에서 `crypto.randomUUID()`를 부르던 세 곳(화면 열 때, 금액 입력할 때, +버튼 누를 때)을 모두 `newKey()`로 바꿨다.
- 서버가 받는 형식은 `^[A-Za-z0-9_-]{8,64}$`이라 32자리 16진수도 그대로 통과한다. **서버 코드는 바꾸지 않았다.**
- 같은 종류의 문제가 더 있는지 HTTPS 전용 기능(`navigator.clipboard`, `crypto.subtle`, `geolocation` 등)을 검색했지만 사용하는 곳이 없었다.

---

## 4. 수정 후 확인

| 확인 | 방법 | 결과 |
|---|---|---|
| 자동화 테스트 | `npm test` | 92개 중 92개 통과 |
| 배포 반영 | 서버에서 `git pull` → Docker 이미지 다시 빌드 → 컨테이너 재시작 (DB 볼륨은 유지) | 배포 주소의 `app.js`에 `newKey` 포함 확인 |
| 대체 번호 형식 | 배포 주소(보안 컨텍스트 아님) 콘솔에서 `getRandomValues`로 만든 값이 서버 형식 정규식을 통과하는지 확인 | 통과 (예: `1466f1f481c85745de22c9dfb0f5c50b`) |
| 실제 화면 | 배포 주소에서 강력 새로고침(`Ctrl+Shift+R`) 후 충전 화면 열기 | 충전 화면 정상 표시 (아래 그림) |

![수정 후 배포 주소의 충전 화면](../images/bug02-after.webp)

수정 뒤 이 화면으로 시연 영상의 "충전 단위 오류" 장면(150 입력)까지 녹화했다.

---

## 5. 배운 점

- **개발 환경과 배포 환경은 "같은 코드"여도 브라우저가 주는 기능이 다를 수 있다.** localhost는 특별 취급되어 HTTPS처럼 동작하기 때문에, HTTP 배포에서만 생기는 문제는 로컬 테스트로 잡을 수 없었다.
- 서버 API 테스트는 화면(브라우저) 코드의 오류를 잡지 못한다. 배포 후 **배포 주소에서 핵심 흐름을 직접 한 번씩 눌러 보는 확인**이 필요하다는 것을 알았다 (안내문 06장 "다른 컴퓨터에서 배포 주소로 접속해 확인").
- 근본적으로는 배포 주소에 HTTPS를 적용하는 것이 맞다. 지금은 JCloud가 정해 준 포트로 서비스하고 있어 보고서의 "알려진 제한사항"에 HTTP 문제를 남겼다.
