# 🐾 멍워크 (MeongWalk)

> 바쁜 날, 이웃이 대신 산책시켜 주고 **발자국**을 적립하는 반려견 산책 품앗이 서비스

처음 이름은 "산책 품앗이"였고, 저장소 이름(`walk-pumasi`)과 코드 안의 식별자는 그대로 두었습니다.

웹서비스설계 Term Project (개인) · 202118025 김종호

| 바로 가기 | |
|---|---|
| 🌐 배포 주소 | http://s.jedutools.io:44130 (JCloud · Docker) |
| 🎬 시연 영상 (2분 50초) | [Google Drive](https://drive.google.com/file/d/1FFmADD4ZHXnQLqwXI1hKPSEzQTNlqWl5/view?usp=sharing) |
| 📄 보고서 | [docs/report.pdf](docs/report.pdf) |
| 🐞 버그·테스트 리포트 | [버그 01 DB 구조 변경 후 시작·초기화 실패](docs/reports/bug-01-db-startup-reset.md) · [버그 02 HTTP 배포에서만 충전 화면 오류](docs/reports/bug-02-http-charge-randomuuid.md) · [테스트 01 중복·동시 요청과 처리 도중 오류의 일관성](docs/reports/test-01-consistency.md) |
| 🤖 AI 활용 기록 | [docs/ai-chats](docs/ai-chats/README.md) |

## 포트폴리오 요약

<p>
  <img src="docs/images/deploy-fig03b.webp" width="49%" alt="지원자 수락과 자동 탈락">
  <img src="docs/images/deploy-fig14.webp" width="49%" alt="관리자 발자국 총량 점검">
</p>

*배포 주소에서 녹화한 화면: (왼쪽) 지원자 한 명 수락 → 나머지 자동 탈락·비상 연락처 공개, (오른쪽) 관리자 화면의 발자국 총량 "일치" 점검*

### 핵심
- **업무 흐름**: 부탁 올리기(발자국 걸기) → 이웃 지원 → 보호자 수락(나머지 자동 탈락) → 완료 확인(산책러 적립·수수료) / 취소·노쇼·산책러 매칭 취소
- **규칙은 서버가 최종 검사**: 인증 → 권한(본인·역할) → 상태·조건(같은 시·군·구 이웃만, 시작 시간, 15분 무료 취소 등) → 저장
- **일관성**: 상태·잔액·장부·이력을 한 트랜잭션(`BEGIN IMMEDIATE`)으로 묶고, 결제 요청 번호로 중복 충전 방지. 관리자 화면에서 "잔액 합 + 걸린 발자국 = 발행 총량"을 상시 점검
- **검증**: `node:test` 자동화 테스트 92개(권한·상태·중복·동시 요청·저장 실패 주입 후 롤백)
- **배포**: JCloud Ubuntu 인스턴스에 Docker로 배포, DB는 볼륨에 유지

### 내 역할 (개인 프로젝트)
- 주제와 업무 규칙을 직접 정함: 견종 크기별 차등 발자국, 천 단위 "발자국", 동네(시·군·구) 기준, 15분 무료 취소와 수수료 일부 산책러 보상, 1:1 채팅, 서비스 이름 "멍워크"
- 화면을 직접 사용하며 문구·디자인·개선 목록을 정리하고, 실행 중 오류(DB 초기화 실패, 예전 서버로 인한 API 404, HTTP 배포의 충전 화면 오류)를 발견·확인
- JCloud 인스턴스·키 페어 생성과 배포, 시연 계정 설정, 시연 영상 녹화·녹음
- 코드 작성은 AI(Claude)를 활용했고, 활용 범위와 내가 판단·수정한 부분은 [AI 활용 기록](docs/ai-chats/README.md)과 보고서 05장에 정리

## 서비스 소개

**보호자**가 반려견 산책 요청을 발자국을 걸고 올리면, **이웃(산책러)**이 지원합니다. 보호자가 한 명을 골라 매칭하고, 산책이 끝나면 보호자가 완료를 확인합니다. 이때 걸어둔 발자국이 산책러에게 적립됩니다.

| 항목 | 내용 |
|---|---|
| 발자국 단위 | 1 발자국 = 10원 (충전 화면에서만 원화 표시, 환전 불가) |
| 30분 기준 차감 | 소형견 1,000 · 중형견 1,500 · 대형견 2,000 (× 시간/30분, 여러 마리 합산) |
| 산책러 적립 / 수수료 | 80% / 20% |
| 가입 보너스 | 3,000 |
| 충전 (모의 결제) | 100 이상 · 100 단위 · 1회 최대 10,000 · 보유 한도 50,000 |

### 핵심 흐름과 상태

```
산책 요청:
  OPEN(모집중) ──수락(보호자)──────────▶ MATCHED(매칭)
  OPEN ◀────────산책러 매칭 취소─────── MATCHED   (산책러 본인 · 시작 2시간 전까지, 다시 모집)
  OPEN / MATCHED ──취소(보호자)───────▶ CANCELLED(환불)   (MATCHED는 시작 2시간 전까지, 매칭 15분 뒤부터 취소 수수료 10%)
  MATCHED ──완료 확인(보호자)─────────▶ COMPLETED(산책러 적립)  (시작 이후)
  MATCHED ──노쇼 신고(보호자)─────────▶ NO_SHOW(전액 환불)      (시작 이후 ~ 종료 후 24시간)

지원서:     PENDING(대기) ──▶ ACCEPTED(수락) / REJECTED(다른 사람 수락·요청 취소 시 자동 탈락, 산책러 매칭 취소 시 대기로 복구) / WITHDRAWN(본인 철회·매칭 취소)
```

| 행동 | 실행 주체 | 허용 조건 |
|---|---|---|
| 지원 | 같은 시·군·구 이웃 (보호자 본인 제외) | OPEN, 시작 전, 첫 지원 |
| 수락 | 요청한 보호자 | OPEN, 대기 지원서, 시작 전, 산책러 시간 겹침 없음 |
| 취소 | 요청한 보호자 | OPEN이면 언제나(전액 환불), MATCHED면 시작 2시간 전까지. 매칭 후 15분 안은 전액 환불, 그 뒤는 걸어둔 발자국의 10%를 취소 수수료로 빼고 환불하며 수수료는 산책러 2/3 · 플랫폼 1/3 |
| 산책러 매칭 취소 | 매칭된 산책러 본인 | MATCHED, 시작 2시간 전까지 → OPEN으로 되돌리고 자동 탈락했던 지원자를 대기로 복구. 취소한 산책러는 재지원 불가 |
| 완료 확인 | 요청한 보호자 | MATCHED, 시작 시간 이후 |
| 노쇼 신고 | 요청한 보호자 | MATCHED, 시작 시간 이후 ~ 종료 후 24시간 → 전액 환불, 적립·수수료 없음 |

COMPLETED · CANCELLED · NO_SHOW는 종료 상태로, 이후 변경은 409로 거절합니다.

### 주요 기능
- 회원가입·로그인 (scrypt + salt 비밀번호 해시, JWT), 가입 시 **우리 동네**(시·도 → 시·군·구 선택 + 동·읍·면 입력)
- **이웃 규칙**: 같은 시·군·구 사용자만 지원 가능, 목록은 우리 동네 / 우리 구 / 전체로 보기, 요청에는 작성 당시 동네를 기록(스냅샷)
- 반려견 등록·수정·삭제(비활성화). 견종을 고르면 크기가 자동으로 정해지고, "기타"는 직접 선택
- **반려견 사진**: 브라우저에서 정사각형 512px로 줄여 업로드 → 서버가 파일 앞부분(매직 바이트)으로 JPG·PNG·WEBP만 허용, 300KB 제한, 반려견 정보와 한 트랜잭션으로 DB에 저장
- 산책 산책 부탁 작성(발자국 걸어두기), 지원·철회, 수락(나머지 자동 탈락), 취소(환불), 완료(적립·수수료), **산책러 매칭 취소(재모집)**, **노쇼 신고(환불)**
- 발자국 충전(멱등성 키로 중복 결제 방지), 발자국 내역
- 관리자: 수수료 누적, 충전 내역, **발자국 총량 보존 점검**
- 진행 이력(누가, 언제, 어떤 상태로 바꿨는지)
- **비상 연락처**: 가입 시 휴대전화 번호 필수. 매칭된 산책(MATCHED) 동안에만 보호자 ↔ 산책러 서로에게 공개, 모집 중·종료 후·제3자에게는 비공개
- **커뮤니티**: 추천 산책로 · 강아지 자랑 · 자유·질문 게시판. 글(사진 1장)·댓글·추천, 우리 구 / 전국 보기, 최신순 / 추천순
- **추천 산책로**: 출발 지점 · 소요 시간 · 난이도를 함께 기록하고, 추천 수로 순위를 보여줌. 홈에 우리 구 인기 코스 3개 노출

## 사용 기술

| 구분 | 사용 |
|---|---|
| 런타임 | Node.js 22.13 이상 (24.x 권장) |
| 서버 | Express 5.3.0, jsonwebtoken 9.0.3 |
| DB | SQLite (Node 내장 `node:sqlite`, 파일 DB) |
| 화면 | HTML · CSS · JavaScript (프레임워크 없음, 서버가 정적 파일로 제공), 로고 글꼴 Jua(OFL, `public/fonts`에 포함), 사진이 없을 때는 SVG 일러스트 |
| 테스트 | Node 내장 `node:test` (92개) |

## 폴더 구조

```text
.
├── src/
│   ├── server.js       # 환경변수 읽기, 서버 실행
│   ├── app.js          # 라우트, 입력 형식 검사, 공통 오류 응답
│   ├── auth.js         # 비밀번호 해시, JWT 발급·검증, 관리자 검사
│   ├── service.js      # ⭐ 업무 규칙 + 트랜잭션 (인증 → 권한 → 상태·조건 → 저장)
│   ├── repository.js   # SQL (규칙 판단 없음)
│   ├── rules.js        # 금액·제한 상수, 금액 계산
│   ├── regions.js      # 시·도 → 시·군·구 목록 (2026.12 기준), 동 형식
│   ├── db.js           # 스키마, 견종 목록, 플랫폼 계정
│   └── errors.js
├── public/             # 화면 (index.html, app.js, style.css)
├── scripts/            # seed.js(예시 데이터), reset-db.js
├── tests/              # 자동화 테스트
├── docs/report.pdf     # 보고서
├── .env.example
└── Dockerfile
```

## 설치와 실행

```bash
node --version          # v22.13 이상
npm ci                  # 의존성 설치
npm test                # 자동화 테스트 (임시 DB 사용, 실제 DB에 영향 없음)

# 예시 데이터 넣기 (시연 계정 비밀번호는 환경변수로 지정)
DEMO_PASSWORD='8자이상비밀번호' npm run db:seed

npm start               # http://127.0.0.1:3000
```

Windows PowerShell에서는 `$env:DEMO_PASSWORD="8자이상비밀번호"; npm run db:seed`처럼 지정합니다.

`.env` 파일을 쓰려면 `.env.example`을 복사해 값을 채운 뒤 `npm run start:env`로 실행합니다.

### 환경변수

| 이름 | 설명 | 기본값 |
|---|---|---|
| `PORT` | 서버 포트 | `3000` |
| `HOST` | 접속 허용 주소. 외부 접속이 필요하면 `0.0.0.0` | `127.0.0.1` |
| `DB_PATH` | SQLite 파일 경로 | `data/app.sqlite` |
| `JWT_SECRET` | JWT 서명 키 (32자 이상) | 비어 있으면 `data/jwt-secret.txt` 자동 생성 |
| `DEMO_PASSWORD` | `db:seed` 시연 계정 공통 비밀번호 (8자 이상) | 없음 (필수) |

비밀번호·비밀키·토큰은 저장소에 넣지 않습니다. 시연 계정 정보는 LMS 제출란에 적습니다.

### DB 초기화와 예시 데이터

```bash
npm run db:reset -- --yes                     # DB 파일을 지우고 빈 스키마로 다시 생성
DEMO_PASSWORD='...' npm run db:seed           # 예시 데이터 추가
```

예시 데이터 계정은 다음과 같습니다.

| 아이디 | 역할 | 들어 있는 데이터 |
|---|---|---|
| `admin` | 관리자 | 관리자 화면 확인 |
| `bori_mom` | 보호자 · 마포구 망원1동 | 보리(골든리트리버)·콩이(말티즈), 지원자 2명이 있는 모집중 요청 |
| `coco_dad` | 보호자 · 마포구 서교동 | 코코(웰시코기), **시작 시간이 지난 매칭 산책** (완료 확인 또는 노쇼 신고 시연용) |
| `hodu_nuna` | 보호자 · 송파구 잠실본동 | 호두(포메라니안) 요청 — **다른 구 사용자는 지원 불가** 시연용 |
| `walker_min`(망원1동), `walker_ji`(서교동) | 산책러 · 마포구 | 지원 내역 |

## JCloud 배포

**배포 주소: http://s.jedutools.io:44130**

JCloud 인스턴스(Ubuntu 24.04, micro)는 내부 포트마다 공인 포트가 정해져 있습니다. 이 서버는 내부 3000번이 `s.jedutools.io:44130`, SSH(내부 7777번)가 `s.jedutools.io:14130`으로 연결됩니다. 실제 배포는 아래 **방법 B(Docker)**로 했습니다.

```bash
# 내 PC에서 접속 (키 파일은 저장소 밖에 보관)
ssh -i ~/.ssh/<키 페어>.pem -p 14130 ubuntu@s.jedutools.io

# 서버에서 한 번만: Docker 설치, JWT 비밀키를 권한 600 파일로 생성
sudo apt-get install -y docker.io
umask 077; echo "JWT_SECRET=$(openssl rand -hex 48)" > ~/walk.env

# 코드 받기 → 이미지 빌드 → 실행 (업데이트할 때도 같은 순서)
git clone https://github.com/KJH-ssaljibadeulraemi/walk-pumasi.git && cd walk-pumasi
sudo docker build -t walk-pumasi .
sudo docker rm -f walk-pumasi
sudo docker run -d --name walk-pumasi --restart unless-stopped -p 3000:3000 \
  --env-file ~/walk.env -e TZ=Asia/Seoul -v walk-data:/app/data walk-pumasi
```

DB는 `walk-data` 볼륨에 있어서 컨테이너를 다시 만들어도 데이터가 남습니다. 시연 계정 비밀번호는 로컬에서 쓰던 값과 다른 새 값으로 정했고, 서버에서 직접 입력해 화면·기록에 남지 않게 했습니다.

`HOST=0.0.0.0`으로 실행해야 다른 컴퓨터에서 접속할 수 있습니다. 화면은 API를 **상대 경로**(`/api/...`)로 호출하므로, 배포 주소에서 열면 localhost가 아닌 배포 서버의 API를 사용합니다.

**방법 A: Node로 직접 실행**
```bash
git clone <저장소 주소> && cd walk-pumasi
npm ci --omit=dev
export HOST=0.0.0.0 PORT=3000 JWT_SECRET='(32자 이상 임의 문자열)'
DEMO_PASSWORD='...' npm run db:seed
nohup npm start > server.log 2>&1 &
```

**방법 B: Docker**
```bash
docker build -t walk-pumasi .
docker run -d --name walk-pumasi --restart unless-stopped -p 3000:3000 \
  -e JWT_SECRET='(32자 이상)' -v walk-data:/app/data walk-pumasi
docker exec -e DEMO_PASSWORD='...' walk-pumasi node --no-warnings scripts/seed.js
```

배포 후에는 **다른 컴퓨터의 브라우저**에서 배포 주소로 접속해 로그인부터 산책 완료까지 확인합니다.

## 기능 확인 순서 (채점용)

1. `bori_mom` 로그인 → 모집중 요청 상세 → 지원자 2명 중 한 명 **수락** → 다른 한 명이 자동으로 **탈락**되는지 확인
2. 상단 발자국 잔액 → **내 활동 › 발자국 내역**에서 "산책 부탁 (발자국 걸어둠)" 기록 확인
3. `coco_dad` 로그인 → 내 활동 › 내 요청 → 매칭된 산책 → **산책 완료 확인** → `walker_min`의 발자국 적립 확인
4. (예외 흐름) 1번에서 수락된 산책러로 로그인 → 같은 요청에서 **매칭 취소하기** → 요청이 다시 모집중, 탈락했던 지원자가 대기로 복구 / `coco_dad`의 매칭 산책에서 완료 대신 **노쇼 신고** → 발자국 전액 환불
5. `walker_min`으로 송파구 호두 요청 열기 → 지원 버튼 대신 "송파구 이웃만" 안내 (API로 보내도 403)
6. 거절 확인: 같은 버튼 두 번(완료 재시도 → 409), 발자국보다 비싼 요청(부족 안내), 충전 150(단위 오류)
7. `admin` 로그인 → 관리자 화면에서 수수료 누적과 **발자국 총량 일치** 확인
8. `coco_dad`의 매칭된 산책 상세 → 산책러 **비상 연락처**가 보이는지, 다른 계정으로는 보이지 않는지 확인
9. **추천 산책로**에서 코스 열기 → 추천·댓글 → 우리 구 / 추천순 전환, 글쓰기에서 "추천 산책로"를 고르면 출발 지점·소요 시간·난이도 입력란이 나오는지 확인

> 이전 버전 DB(노쇼 규칙 추가 전)로 서버를 켜면 스키마가 맞지 않는다는 오류가 납니다. `npm run db:reset -- --yes` 후 다시 `db:seed` 하세요.
> 비상 연락처 열과 커뮤니티 테이블은 기존 DB에도 서버 시작 시 자동으로 추가됩니다(기존 데이터 유지). 예시 글까지 보려면 초기화 후 다시 `db:seed` 하세요.

## API 요약

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| POST | `/api/auth/signup` | 공개 | 가입 + 보너스 적립 |
| POST | `/api/auth/login` | 공개 | JWT 발급 |
| GET | `/api/regions` | 공개 | 시·도 → 시·군·구 목록 |
| PUT | `/api/me/region` | 로그인 | 내 동네 변경 |
| PUT | `/api/me/phone` | 로그인 | 비상 연락처 변경 |
| GET | `/api/me`, `/api/me/ledger`, `/api/me/requests`, `/api/me/applications`, `/api/me/walks` | 로그인 | 내 정보·내역 |
| GET | `/api/breeds` | 공개 | 견종 목록 |
| GET/POST | `/api/dogs` | 로그인 | 내 반려견 목록 / 등록 |
| PUT/DELETE | `/api/dogs/:id` | 주인 | 수정(사진 포함) / 비활성화 |
| GET | `/api/dogs/:id/photo` | 공개 | 반려견 사진 |
| GET | `/api/requests?scope=dong\|sigungu\|all` | 공개(동네 범위는 로그인) | 모집중 요청 |
| GET | `/api/requests/:id` | 로그인 | 상세 (지원자 목록은 보호자만, 비상 연락처는 매칭된 보호자·산책러만) |
| GET | `/api/requests/:id/history` | 보호자·산책러 | 진행 이력 |
| POST | `/api/requests` | 로그인 | 산책 부탁 작성 (발자국 걸어두기) |
| POST | `/api/requests/:id/apply` | 보호자 외 | 지원 |
| POST | `/api/applications/:id/withdraw` | 지원자 본인 | 지원 철회 |
| POST | `/api/applications/:id/accept` | 보호자 | 수락 (나머지 자동 탈락) |
| POST | `/api/requests/:id/cancel` | 보호자 | 취소 (환불, 매칭 15분 뒤부터 10% 취소 수수료). 상세 조회의 `cancelQuote`로 환불액을 미리 볼 수 있음 |
| POST | `/api/requests/:id/complete` | 보호자 | 완료 (적립·수수료) |
| POST | `/api/requests/:id/walker-cancel` | 매칭된 산책러 | 매칭 취소 → 다시 모집 (시작 2시간 전까지) |
| POST | `/api/requests/:id/no-show` | 보호자 | 노쇼 신고 → 전액 환불 (시작 후 ~ 종료 후 24시간) |
| GET | `/api/posts?category=ROUTE\|BOAST\|FREE&scope=all\|sigungu&sort=new\|likes&q=검색어` | 공개(우리 구는 로그인) | 커뮤니티 글 목록 (q: 제목·내용·출발 지점 검색, 30자 이하) |
| GET | `/api/posts/:id`, `/api/posts/:id/photo` | 공개 | 글 상세(댓글 포함) / 사진 |
| POST | `/api/posts` | 로그인 | 글쓰기 (추천 산책로는 출발 지점·소요 시간·난이도 필수) |
| PUT / DELETE | `/api/posts/:id` | 작성자 (삭제는 관리자도) | 글 수정 / 삭제 |
| POST | `/api/posts/:id/comments` | 로그인 | 댓글 |
| DELETE | `/api/comments/:id` | 작성자·관리자 | 댓글 삭제 |
| POST / DELETE | `/api/posts/:id/like` | 로그인 (본인 글 제외) | 추천 / 추천 취소 (한 사람당 1번) |
| POST | `/api/points/charge` | 로그인, `Idempotency-Key` 헤더 | 모의 충전 |
| GET | `/api/chats`, `/api/chats/unread` | 로그인 | 내 대화방 목록(마지막 메시지·안 읽은 수) / 안 읽은 메시지 수 |
| GET | `/api/requests/:id/chats/:walkerId?after=` | 보호자·그 산책러 | 대화방 열기(상대 메시지 읽음 처리), after 뒤 메시지만 |
| POST | `/api/requests/:id/chats/:walkerId` | 보호자·그 산책러 | 메시지 보내기 (1~500자, 산책러 첫 연락은 같은 시·군·구, 보호자는 지원자·먼저 연락한 산책러에게만, 다른 사람과 매칭·취소되면 409) |
| POST | `/api/posts/:id/report` | 로그인 (본인 글 제외) | 글 신고 (사유 SPAM\|ABUSE\|PRIVACY\|ETC, 한 글에 한 번, 대기 신고 3건이면 자동 숨김) |
| GET | `/api/admin/summary`, `/api/admin/purchases` | 관리자 | 관리자 요약 |
| GET | `/api/admin/reports` | 관리자 | 신고 검토 목록 (대기 신고가 있거나 숨긴 글) |
| POST | `/api/admin/posts/:id/moderation` | 관리자 | `{action: HIDE\|RESTORE, note}` 숨김 확정(신고 인정) / 다시 공개(신고 기각) |

오류 응답은 `{ code, message }` 형식입니다. 400 입력 오류, 401 인증 필요, 403 권한 없음, 404 대상 없음, 409 상태·규칙 위반입니다.

## 테스트

```bash
npm test
```

| 파일 | 내용 |
|---|---|
| `01-auth` | 가입 보너스, 비밀번호 해시 저장, 중복 아이디, 입력 오류, 로그인 실패, 토큰 없음·변조, 관리자 권한 |
| `02-walk-flow` | 정상 흐름과 포인트 이동, 금액 계산, 클라이언트 금액 거부, 견종 기반 크기, 자동 탈락, 환불, 충전, 비활성화 |
| `03-rules` | 권한 위반(403), 입력 오류(400), 상태 오류(409), 마리 수·시간 겹침·잔액 부족, 충전 규칙. **거절 시 모든 테이블이 그대로인지 스냅샷 비교** |
| `05-region` | 동네 저장, 다른 구 지원 403, 목록 범위·정렬, 동네 변경 후에도 요청 동네 유지 |
| `06-photo` | 사진 등록·교체·삭제, 이미지가 아닌 파일 400, 용량 초과 413, 남의 반려견 403, 사진 저장 실패 시 반려견 등록도 롤백 |
| `07-noshow-walker-cancel` | 산책러 매칭 취소(재모집·지원자 복구·재지원 409·2시간 규칙), 노쇼 신고(환불·권한·시간 창·종료 상태), 노쇼/완료 동시 요청, 저장 실패 시 롤백 |
| `08-community-contact` | 비상 연락처 저장·형식·공개 범위(매칭 중 당사자만), 글 작성 검증(산책로 정보), 목록 분류·우리 구·추천순, 수정·삭제 권한(관리자 삭제), 댓글, 추천 중복·동시 요청, 사진 저장 실패 시 글도 롤백, 검색(와일드카드 문자·길이 제한) |
| `09-messages` | 오류 문구의 조사(을/를, 은/는)가 받침에 맞는지, API 오류 문구에 "(를)" 같은 겸용 조사가 없는지 |
| `12-cancel-fee` | 모집 중·매칭 15분 안 무료, 15분 정각부터 10% 수수료와 나누기(장부·이력·미리 보기=실제), 나머지 처리, 재매칭 시 다시 계산, 저장 실패 롤백, 동시 취소 1번만 |
| `11-chat` | 질문·답장·대화방 목록·안 읽은 수·읽음 처리·새 메시지만 받기, 보호자 먼저 연락 제한, 다른 구·제3자·입력 오류 거절(저장 없음), 매칭·취소 후 읽기 전용 |
| `10-reports` | 신고 권한·중복·입력 오류, 3건 자동 숨김과 공개 범위(작성자·관리자만), 관리자 숨김 확정·다시 공개와 신고 상태, 동시 신고 1인 1건 |
| `04-consistency` | 중복 요청(완료·지원·수락·충전, 동시 요청 포함), **트리거로 저장 실패를 주입한 뒤 전체 롤백 확인**, 발자국 총량 보존 |

## 보고서

[docs/report.pdf](docs/report.pdf)
