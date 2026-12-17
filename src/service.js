// 업무 규칙과 트랜잭션 경계를 담당합니다.
// 모든 변경은 inTransaction() 안에서 "최신 상태 조회 → 권한 → 상태·조건 → 저장 → 장부·이력" 순서로 처리합니다.
// 도중에 규칙 위반(AppError)이나 저장 오류가 나면 ROLLBACK 되어 일부만 저장되는 일이 없습니다.
import { AppError, bad, missing, forbidden, conflict, invalidState, josa } from './errors.js';
import { hashPassword, publicUser } from './auth.js';
import * as R from './rules.js';
import { isValidRegion } from './regions.js';

const won = n => n.toLocaleString('ko-KR');

export function createService(repo, { now = () => new Date() } = {}) {
  const db = repo.db;

  function inTransaction(work) {
    db.exec('BEGIN IMMEDIATE'); // 쓰기 잠금을 먼저 잡아 동시 요청이 같은 최신 상태를 보지 못하게 합니다.
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* 이미 롤백됨 */ }
      throw e;
    }
  }

  const isUnique = (e, table) => typeof e?.message === 'string' && e.message.includes(`UNIQUE constraint failed: ${table}`);
  const nowIso = () => now().toISOString();

  return {
    nowIso,

    // ===== 회원가입: 사용자 생성 + 가입 보너스 적립 =====
    signup({ username, name, password, sido, sigungu, dong, phone = '' }) {
      if (!isValidRegion(sido, sigungu)) throw bad('시·도와 시·군·구를 목록에서 선택해주세요.');
      const { salt, hash } = hashPassword(password);
      return inTransaction(() => {
        if (repo.userByName(username)) throw conflict('USERNAME_TAKEN', '이미 사용 중인 아이디입니다.');
        let id;
        try { id = repo.insertUser({ username, name, salt, hash, sido, sigungu, dong, phone }); }
        catch (e) { if (isUnique(e, 'users')) throw conflict('USERNAME_TAKEN', '이미 사용 중인 아이디입니다.'); throw e; }
        repo.changePoints(id, R.SIGNUP_BONUS, 'SIGNUP');
        return publicUser(repo.user(id));
      });
    },

    // 동네 변경: 이미 올린 요청의 동네는 작성 당시 값(스냅샷)을 유지합니다.
    updateRegion(actor, { sido, sigungu, dong }) {
      if (!isValidRegion(sido, sigungu)) throw bad('시·도와 시·군·구를 목록에서 선택해주세요.');
      return inTransaction(() => { repo.updateRegion(actor.id, { sido, sigungu, dong }); return publicUser(repo.user(actor.id)); });
    },

    // 비상 연락처 변경 (형식 검사·하이픈 제거는 app.js에서)
    updatePhone(actor, phone) {
      return inTransaction(() => { repo.updatePhone(actor.id, phone); return publicUser(repo.user(actor.id)); });
    },

    // 비상 연락처 공개 범위: 매칭된 산책(MATCHED)에서 보호자 ↔ 산책러 서로에게만 상대 번호를 보여줍니다.
    // 모집 중·완료·취소 상태이거나 제3자이면 null.
    requestContact(viewer, r) {
      if (r.status !== 'MATCHED') return null;
      const otherId = r.ownerId === viewer.id ? r.walkerId : r.walkerId === viewer.id ? r.ownerId : null;
      if (!otherId) return null;
      const u = repo.user(otherId);
      return { name: u.name, phone: u.phone, role: otherId === r.walkerId ? 'WALKER' : 'OWNER' };
    },

    // ===== 채팅 (산책 요청별 1:1) =====
    // 대화방 = (요청, 산책러). 들어갈 수 있는 사람: 보호자, 그 산책러.
    // - 산책러가 먼저 말을 걸려면 같은 시·군·구 이웃이어야 합니다(지원 규칙과 동일).
    // - 보호자는 지원했거나 먼저 말을 건 산책러와만 대화할 수 있습니다(아무에게나 먼저 연락 불가).
    // - 보낼 수 있는 때: 모집 중이거나, 매칭·완료된 산책의 그 산책러와의 방. 다른 사람과 매칭됐거나 취소되면 읽기만.
    chatRoom(actor, requestId, walkerId, { afterId = 0 } = {}) {
      const { r, walker } = chatAccess(actor, requestId, walkerId);
      repo.markChatRead(requestId, walkerId, actor.id);   // 열어 본 사람 기준으로 상대 메시지를 읽음 처리
      return {
        request: { id: r.id, status: r.status, startAt: r.startAt, durationMin: r.durationMin, place: r.place, sigungu: r.sigungu, dong: r.dong,
          ownerId: r.ownerId, ownerName: r.ownerName, dogs: r.dogs.map(d => ({ id: d.id, name: d.name, breedName: d.breedName, photoV: d.photoV })) },
        walker: { id: walker.id, name: walker.name },
        role: actor.id === r.ownerId ? 'OWNER' : 'WALKER',
        ...chatSendable(r, walkerId),
        messages: repo.chatMessages(requestId, walkerId, { afterId, limit: R.CHAT_PAGE })
      };
    },

    sendChat(actor, requestId, walkerId, body) {
      return inTransaction(() => {
        const { r } = chatAccess(actor, requestId, walkerId);
        const { canSend, closedReason } = chatSendable(r, walkerId);
        if (!canSend) throw invalidState(closedReason);
        repo.markChatRead(requestId, walkerId, actor.id);   // 답장했다면 상대 메시지는 읽은 것
        const id = repo.insertChat(requestId, walkerId, actor.id, body);
        return repo.chatMessages(requestId, walkerId, { afterId: id - 1, limit: 1 })[0];
      });
    },

    // ===== 커뮤니티 =====
    // 글 작성: 글 + 사진을 한 트랜잭션으로 저장합니다. 지역은 작성자의 현재 동네(스냅샷)입니다.
    createPost(actor, input) {
      const fields = postFields(input);
      const image = input.photo == null ? null : parsePhoto(input.photo);
      return inTransaction(() => {
        const me = repo.user(actor.id);
        const id = repo.insertPost({ authorId: actor.id, sido: me.sido, sigungu: me.sigungu, dong: me.dong, ...fields });
        if (image) repo.setPostPhoto(id, image.mime, image.bytes);
        return repo.post(id, actor.id);
      });
    },

    // photo: undefined = 그대로, null = 사진 삭제, 문자열 = 새 사진
    updatePost(actor, postId, input) {
      const fields = postFields(input);
      const image = input.photo == null ? null : parsePhoto(input.photo);
      return inTransaction(() => {
        const post = repo.post(postId);
        if (!post) throw missing('글');
        if (post.authorId !== actor.id) throw forbidden('본인이 쓴 글만 수정할 수 있습니다.');
        if (post.isHidden) throw invalidState('숨김 처리된 글은 수정할 수 없습니다. 관리자 검토 결과를 기다려 주세요.');
        repo.updatePost(postId, fields);
        if (image) repo.setPostPhoto(postId, image.mime, image.bytes);
        else if (input.photo === null) repo.removePostPhoto(postId);
        return repo.post(postId, actor.id);
      });
    },

    // 삭제는 표시만 바꿉니다(댓글·추천 기록 보존). 작성자 또는 관리자만 가능합니다.
    deletePost(actor, postId) {
      return inTransaction(() => {
        const post = repo.post(postId);
        if (!post) throw missing('글');
        if (post.authorId !== actor.id && actor.role !== 'ADMIN') throw forbidden('본인이 쓴 글만 삭제할 수 있습니다.');
        repo.deletePost(postId);
        return { id: postId, deleted: true };
      });
    },

    // 숨긴 글은 작성자·관리자만 볼 수 있고, 다른 사람에게는 없는 글과 같습니다.
    viewPost(viewer, postId) {
      const post = repo.post(postId, viewer?.id || 0);
      if (!post) return null;
      const privileged = viewer && (viewer.id === post.authorId || viewer.role === 'ADMIN');
      if (post.isHidden && !privileged) return null;
      return {
        ...post, isHidden: !!post.isHidden,
        moderation: privileged ? repo.lastModeration(postId) || null : null,
        reports: viewer?.role === 'ADMIN' ? repo.reportsOf(postId) : undefined,
        reportedByMe: viewer && !privileged ? !!repo.reportOf(postId, viewer.id) : false
      };
    },

    // 신고: 로그인 사용자가 남의 글을 한 번만. 검토 대기 신고가 REPORT_AUTO_HIDE건이 되면 자동 숨김(같은 트랜잭션).
    reportPost(actor, postId, { reason, detail }) {
      if (reason === 'ETC' && detail.length < 2) throw bad('기타 사유는 내용을 2자 이상 적어주세요.');
      return inTransaction(() => {
        const post = repo.post(postId);
        if (!post || post.isHidden) throw missing('글');
        if (post.authorId === actor.id) throw forbidden('본인 글은 신고할 수 없습니다.');
        if (repo.reportOf(postId, actor.id)) throw conflict('ALREADY_REPORTED', '이미 신고한 글입니다.');
        repo.insertReport(postId, actor.id, reason, detail);
        const pending = repo.pendingReportCount(postId);
        let hidden = false;
        if (pending >= R.REPORT_AUTO_HIDE) {
          repo.setPostHidden(postId, true);
          repo.insertModeration(postId, null, 'AUTO_HIDE', `신고 ${pending}건 누적`);
          hidden = true;
        }
        return { reported: true, hidden };
      });
    },

    // 관리자 검토: HIDE = 신고를 받아들여 숨김, RESTORE = 문제없다고 보고 공개 유지(숨겼으면 다시 공개).
    moderatePost(admin, postId, { action, note }) {
      return inTransaction(() => {
        const post = repo.post(postId);
        if (!post) throw missing('글');
        const pending = repo.pendingReportCount(postId);
        if (action === 'HIDE') {
          if (post.isHidden) throw invalidState('이미 숨김 처리된 글입니다.');
          repo.setPostHidden(postId, true);
          repo.resolveReports(postId, 'ACCEPTED', admin.id);
        } else {
          if (!post.isHidden && pending === 0) throw invalidState('검토할 신고가 없는 글입니다.');
          repo.setPostHidden(postId, false);
          repo.resolveReports(postId, 'REJECTED', admin.id);
        }
        repo.insertModeration(postId, admin.id, action, note);
        return { id: postId, isHidden: action === 'HIDE', resolvedReports: pending };
      });
    },

    addComment(actor, postId, body) {
      return inTransaction(() => {
        const post = repo.post(postId);
        if (!post || post.isHidden) throw missing('글');
        const id = repo.insertComment(postId, actor.id, body);
        return repo.comments(postId).find(c => c.id === id);
      });
    },

    deleteComment(actor, commentId) {
      return inTransaction(() => {
        const c = repo.comment(commentId);
        if (!c || c.isDeleted || !repo.post(c.postId)) throw missing('댓글');
        if (c.authorId !== actor.id && actor.role !== 'ADMIN') throw forbidden('본인이 쓴 댓글만 삭제할 수 있습니다.');
        repo.deleteComment(commentId);
        return { id: commentId, deleted: true };
      });
    },

    // 추천: 같은 사람이 여러 번 눌러도 1번만 셉니다. 자기 글은 추천할 수 없습니다.
    setLike(actor, postId, on) {
      return inTransaction(() => {
        const post = repo.post(postId);
        if (!post || post.isHidden) throw missing('글');
        if (post.authorId === actor.id) throw forbidden('본인 글은 추천할 수 없습니다.');
        if (on) repo.like(postId, actor.id); else repo.unlike(postId, actor.id);
        const st = repo.likeState(postId, actor.id);
        return { liked: !!st.liked, likeCount: st.likeCount };
      });
    },

    // ===== 반려견 =====
    // 반려견 + 사진을 한 트랜잭션으로 저장합니다. (사진 저장이 실패하면 반려견도 등록되지 않음)
    createDog(actor, { name, breedId, size, breedName, note, photo }) {
      const resolved = resolveBreed(breedId, size, breedName);
      const image = photo == null ? null : parsePhoto(photo);
      return inTransaction(() => {
        const dog = repo.insertDog({ ownerId: actor.id, name, note, ...resolved });
        if (image) repo.setDogPhoto(dog.id, image.mime, image.bytes);
        return repo.dog(dog.id);
      });
    },

    // photo: undefined = 그대로, null = 사진 삭제, 문자열 = 새 사진
    updateDog(actor, dogId, { name, breedId, size, breedName, note, photo }) {
      const resolved = resolveBreed(breedId, size, breedName);
      const image = photo == null ? null : parsePhoto(photo);
      return inTransaction(() => {
        const dog = repo.dog(dogId);
        if (!dog || !dog.isActive) throw missing('반려견');
        if (dog.ownerId !== actor.id) throw forbidden('본인 반려견만 수정할 수 있습니다.');
        // 진행 중인 요청이 있으면 크기·견종 변경 불가 (요청 금액이 중간에 바뀌는 것을 막음)
        const sizeChanged = resolved.size !== dog.size || resolved.breedName !== dog.breedName;
        if (sizeChanged && repo.activeRequestCountForDog(dogId) > 0)
          throw conflict('DOG_IN_ACTIVE_REQUEST', '진행 중인 산책 요청에 포함된 반려견은 견종·크기를 바꿀 수 없습니다.');
        repo.updateDog(dogId, { name, note, ...resolved });
        if (image) repo.setDogPhoto(dogId, image.mime, image.bytes);
        else if (photo === null) repo.removeDogPhoto(dogId);
        return repo.dog(dogId);
      });
    },

    // 삭제 대신 비활성화: 과거 요청·이력이 이 반려견을 참조하므로 행을 지우지 않습니다.
    deactivateDog(actor, dogId) {
      return inTransaction(() => {
        const dog = repo.dog(dogId);
        if (!dog || !dog.isActive) throw missing('반려견');
        if (dog.ownerId !== actor.id) throw forbidden('본인 반려견만 삭제할 수 있습니다.');
        if (repo.activeRequestCountForDog(dogId) > 0)
          throw conflict('DOG_IN_ACTIVE_REQUEST', '진행 중인 산책 요청에 포함된 반려견은 삭제할 수 없습니다. 요청을 먼저 취소하거나 완료해주세요.');
        return repo.deactivateDog(dogId);
      });
    },

    // ===== 산책 요청 작성: 요청 + 반려견 연결 + 발자국 예치(HOLD) + 장부 + 이력 =====
    createRequest(actor, { dogIds, startAt, durationMin, place, memo }) {
      const start = new Date(startAt);
      if (Number.isNaN(start.getTime())) throw bad('산책 시작 시간이 올바르지 않습니다.');
      if (!R.DURATIONS.includes(durationMin)) throw bad('산책 시간은 30분, 60분, 90분 중에서 골라주세요.');
      const current = now();
      if (start <= current) throw bad('산책 시작 시간은 현재보다 이후여야 합니다.');
      if (start - current > R.MAX_DAYS_AHEAD * 86400000) throw bad(`산책은 ${R.MAX_DAYS_AHEAD}일 이내 일정만 요청할 수 있습니다.`);
      if (new Set(dogIds).size !== dogIds.length) throw bad('같은 반려견을 두 번 선택했습니다.');
      if (dogIds.length < 1 || dogIds.length > R.MAX_DOGS_PER_WALK) throw bad(`반려견은 1~${R.MAX_DOGS_PER_WALK}마리까지 함께 산책할 수 있습니다.`);
      const startIso = start.toISOString();
      const endIso = new Date(start.getTime() + durationMin * 60000).toISOString();

      return inTransaction(() => {
        const dogs = dogIds.map(id => repo.dog(id));
        if (dogs.some(d => !d || !d.isActive)) throw missing('반려견');
        if (dogs.some(d => d.ownerId !== actor.id)) throw forbidden('본인 반려견만 산책 요청에 넣을 수 있습니다.');
        const large = dogs.filter(d => d.size === 'LARGE').length;
        if (large > R.MAX_LARGE_DOGS_PER_WALK)
          throw conflict('TOO_MANY_LARGE_DOGS', `안전을 위해 대형견은 한 번에 ${R.MAX_LARGE_DOGS_PER_WALK}마리까지만 맡길 수 있습니다.`);
        const clash = repo.dogTimeConflicts(dogIds, startIso, endIso);
        if (clash.length) {
          const names = [...new Set(clash.map(c => dogs.find(d => d.id === c.dogId).name))].join(', ');
          throw conflict('DOG_TIME_CONFLICT', `${josa(names, '은는')} 같은 시간대에 이미 진행 중인 산책 요청이 있습니다.`);
        }
        // 금액은 서버가 반려견 크기로 직접 계산합니다. 클라이언트가 보낸 금액은 받지 않습니다.
        const price = R.priceWalk(dogs.map(d => d.size), durationMin);
        const owner = repo.user(actor.id);
        if (owner.points < price.cost)
          throw conflict('INSUFFICIENT_POINTS', `발자국이 부족합니다. (보유 ${won(owner.points)} / 필요 ${won(price.cost)}) 충전 후 다시 시도해주세요.`);

        // 요청 지역 = 작성 시점 보호자의 동네 (스냅샷)
        const id = repo.insertRequest({ ownerId: actor.id, sido: owner.sido, sigungu: owner.sigungu, dong: owner.dong, startAt: startIso, endAt: endIso, durationMin, place, memo, ...price });
        dogs.forEach((d, i) => repo.insertRequestDog(id, d.id, d.size, price.perDog[i]));
        repo.changePoints(actor.id, -price.cost, 'HOLD', { requestId: id });
        repo.addHistory({ requestId: id, actorId: actor.id, action: 'CREATE', toStatus: 'OPEN', note: `발자국 ${won(price.cost)} 걸어둠` });
        return repo.request(id);
      });
    },

    // ===== 지원 =====
    apply(actor, requestId, message) {
      return inTransaction(() => {
        const r = repo.request(requestId);
        if (!r) throw missing('산책 요청');
        if (r.ownerId === actor.id) throw forbidden('본인 요청에는 지원할 수 없습니다.');
        // 이웃 품앗이: 같은 시·군·구에 사는 사용자만 지원할 수 있습니다. (지역은 DB의 최신 값으로 확인)
        const me = repo.user(actor.id);
        if (me.sido !== r.sido || me.sigungu !== r.sigungu)
          throw forbidden(`${r.sigungu} 이웃만 지원할 수 있어요. (내 동네: ${me.sigungu} ${me.dong})`);
        if (r.status !== 'OPEN') throw invalidState('모집이 끝난 요청입니다.');
        if (new Date(r.startAt) <= now()) throw invalidState('이미 시작 시간이 지난 요청입니다.');
        if (repo.applicationByWalker(requestId, actor.id)) throw conflict('ALREADY_APPLIED', '이미 이 요청에 지원했습니다.');
        let app;
        try { app = repo.insertApplication(requestId, actor.id, message); }
        catch (e) { if (isUnique(e, 'walk_applications')) throw conflict('ALREADY_APPLIED', '이미 이 요청에 지원했습니다.'); throw e; }
        repo.addHistory({ requestId, actorId: actor.id, action: 'APPLY', fromStatus: 'OPEN', toStatus: 'OPEN', note: `지원 #${app.id}` });
        return app;
      });
    },

    withdraw(actor, applicationId) {
      return inTransaction(() => {
        const app = repo.application(applicationId);
        if (!app) throw missing('지원서');
        if (app.walkerId !== actor.id) throw forbidden('본인 지원서만 철회할 수 있습니다.');
        if (app.status !== 'PENDING') throw invalidState('대기 중인 지원서만 철회할 수 있습니다.');
        repo.setApplicationStatus(app.id, 'WITHDRAWN');
        repo.addHistory({ requestId: app.requestId, actorId: actor.id, action: 'WITHDRAW', fromStatus: 'OPEN', toStatus: 'OPEN', note: `지원 #${app.id} 철회` });
        return repo.application(app.id);
      });
    },

    // ===== 수락: 요청 MATCHED + 선택 지원서 ACCEPTED + 나머지 대기 지원서 전부 REJECTED + 이력 =====
    accept(actor, applicationId) {
      return inTransaction(() => {
        const app = repo.application(applicationId);
        if (!app) throw missing('지원서');
        const r = repo.request(app.requestId);
        if (r.ownerId !== actor.id) throw forbidden('요청을 올린 보호자만 지원자를 수락할 수 있습니다.');
        if (r.status !== 'OPEN') throw invalidState('이미 매칭됐거나 종료된 요청입니다.');
        if (app.status !== 'PENDING') throw invalidState('대기 중인 지원서만 수락할 수 있습니다.');
        if (new Date(r.startAt) <= now()) throw invalidState('시작 시간이 지난 요청은 매칭할 수 없습니다. 부탁을 취소하면 발자국을 돌려받을 수 있습니다.');
        if (repo.walkerTimeConflict(app.walkerId, r.startAt, r.endAt))
          throw conflict('WALKER_TIME_CONFLICT', `${app.walkerName}님은 같은 시간대에 이미 다른 산책이 매칭되어 있습니다.`);

        repo.setRequestStatus(r.id, 'MATCHED', app.walkerId, nowIso());
        repo.setApplicationStatus(app.id, 'ACCEPTED');
        const rejected = repo.rejectPending(r.id);
        repo.addHistory({ requestId: r.id, actorId: actor.id, action: 'ACCEPT', fromStatus: 'OPEN', toStatus: 'MATCHED',
          note: `${app.walkerName}님 수락, 나머지 ${rejected}명 자동 탈락` });
        return { request: repo.request(r.id), accepted: repo.application(app.id), rejectedCount: rejected };
      });
    },

    // ===== 보호자 취소: 요청 CANCELLED + 환불(REFUND) + 대기 지원서 탈락 + 이력 =====
    // 모집 중이거나 매칭 후 15분 안이면 전액 환불, 그 뒤에는 10% 취소 수수료를 산책러(REWARD) 2/3 · 플랫폼(FEE) 1/3로 나눕니다.
    cancelQuote: r => cancelQuote(r),

    cancel(actor, requestId) {
      return inTransaction(() => {
        const r = repo.request(requestId);
        if (!r) throw missing('산책 요청');
        if (r.ownerId !== actor.id) throw forbidden('요청을 올린 보호자만 취소할 수 있습니다.');
        if (r.status !== 'OPEN' && r.status !== 'MATCHED') throw invalidState('이미 완료되었거나 취소된 요청입니다.');
        if (r.status === 'MATCHED' && new Date(r.startAt) - now() < R.CANCEL_DEADLINE_MS)
          throw invalidState('매칭된 산책은 시작 2시간 전까지만 취소할 수 있습니다.');
        const q = cancelQuote(r);
        repo.setRequestStatus(r.id, 'CANCELLED');
        const rejected = repo.rejectPending(r.id);
        // 환불 + 산책러 보상 + 플랫폼 몫 = 걸어둔 발자국(cost). 한 트랜잭션이라 중간에 실패하면 모두 취소됩니다.
        repo.changePoints(actor.id, q.refund, 'REFUND', { requestId: r.id });
        if (q.walkerShare > 0) repo.changePoints(r.walkerId, q.walkerShare, 'REWARD', { requestId: r.id });
        if (q.platformShare > 0) repo.changePoints(repo.platformId(), q.platformShare, 'FEE', { requestId: r.id });
        repo.addHistory({ requestId: r.id, actorId: actor.id, action: 'CANCEL', fromStatus: r.status, toStatus: 'CANCELLED',
          note: (q.penalty ? `취소 수수료 ${won(q.penalty)} (${r.walkerName}님 보상 ${won(q.walkerShare)}, 플랫폼 ${won(q.platformShare)}), ` : '')
            + `발자국 ${won(q.refund)} 돌려받음${rejected ? `, 대기 지원 ${rejected}건 탈락` : ''}` });
        return repo.request(r.id);
      });
    },

    // ===== 완료: 요청 COMPLETED + 산책러 적립(REWARD) + 플랫폼 수수료(FEE) + 장부 + 이력 =====
    complete(actor, requestId) {
      return inTransaction(() => {
        const r = repo.request(requestId);
        if (!r) throw missing('산책 요청');
        if (r.ownerId !== actor.id) throw forbidden('요청을 올린 보호자만 산책 완료를 확인할 수 있습니다.');
        if (r.status !== 'MATCHED') throw invalidState(r.status === 'COMPLETED' ? '이미 완료 처리된 산책입니다.' : '매칭된 산책만 완료할 수 있습니다.');
        if (new Date(r.startAt) > now()) throw invalidState('산책 시작 시간 이후에 완료를 확인할 수 있습니다.');
        repo.setRequestStatus(r.id, 'COMPLETED');
        repo.changePoints(r.walkerId, r.reward, 'REWARD', { requestId: r.id });
        if (r.fee > 0) repo.changePoints(repo.platformId(), r.fee, 'FEE', { requestId: r.id });
        repo.addHistory({ requestId: r.id, actorId: actor.id, action: 'COMPLETE', fromStatus: 'MATCHED', toStatus: 'COMPLETED',
          note: `${r.walkerName}님 ${won(r.reward)} 발자국 적립` });
        return repo.request(r.id);
      });
    },

    // ===== 산책러 매칭 취소: 요청 MATCHED → OPEN(재모집) + 내 지원서 WITHDRAWN + 자동 탈락 지원서 대기 복구 + 이력 =====
    // 걸어둔 발자국은 그대로 예치 상태로 남습니다. 취소한 산책러는 같은 요청에 다시 지원할 수 없습니다(지원서 UNIQUE).
    walkerCancel(actor, requestId) {
      return inTransaction(() => {
        const r = repo.request(requestId);
        if (!r) throw missing('산책 요청');
        if (r.walkerId !== actor.id) throw forbidden('매칭된 산책러 본인만 매칭을 취소할 수 있습니다.');
        if (r.status !== 'MATCHED') throw invalidState('매칭 중인 산책만 취소할 수 있습니다.');
        if (new Date(r.startAt) - now() < R.CANCEL_DEADLINE_MS)
          throw invalidState('매칭된 산책은 시작 2시간 전까지만 취소할 수 있습니다. 보호자에게 직접 알려주세요.');
        const mine = repo.applicationByWalker(r.id, actor.id);
        repo.setRequestStatus(r.id, 'OPEN', null);
        if (mine) repo.setApplicationStatus(mine.id, 'WITHDRAWN');
        const restored = repo.restoreRejected(r.id);
        repo.addHistory({ requestId: r.id, actorId: actor.id, action: 'WALKER_CANCEL', fromStatus: 'MATCHED', toStatus: 'OPEN',
          note: `${r.walkerName}님 매칭 취소, 다시 모집${restored ? ` (탈락했던 지원 ${restored}건 대기로 복구)` : ''}` });
        return { request: repo.request(r.id), restoredCount: restored };
      });
    },

    // ===== 노쇼 신고: 요청 NO_SHOW(종료) + 예치 발자국 전액 환불(REFUND) + 이력 =====
    // 산책러가 오지 않으면 보호자는 완료 대신 노쇼를 신고해 발자국을 돌려받습니다. 산책러 적립·수수료는 없습니다.
    reportNoShow(actor, requestId) {
      return inTransaction(() => {
        const r = repo.request(requestId);
        if (!r) throw missing('산책 요청');
        if (r.ownerId !== actor.id) throw forbidden('요청을 올린 보호자만 노쇼를 신고할 수 있습니다.');
        if (r.status !== 'MATCHED') throw invalidState(r.status === 'NO_SHOW' ? '이미 노쇼로 처리된 산책입니다.' : '매칭된 산책만 노쇼를 신고할 수 있습니다.');
        const t = now();
        if (new Date(r.startAt) > t) throw invalidState('노쇼 신고는 산책 시작 시간 이후에 할 수 있습니다. 그 전에는 부탁을 취소해주세요.');
        if (t - new Date(r.endAt) > R.NO_SHOW_WINDOW_MS) throw invalidState('노쇼 신고는 산책 종료 후 24시간까지만 할 수 있습니다.');
        repo.setRequestStatus(r.id, 'NO_SHOW');
        repo.changePoints(actor.id, r.cost, 'REFUND', { requestId: r.id });
        repo.addHistory({ requestId: r.id, actorId: actor.id, action: 'NO_SHOW', fromStatus: 'MATCHED', toStatus: 'NO_SHOW',
          note: `${r.walkerName}님 노쇼 신고, 발자국 ${won(r.cost)} 돌려받음` });
        return repo.request(r.id);
      });
    },

    // ===== 충전(모의 결제): 같은 Idempotency-Key는 한 번만 반영 =====
    charge(actor, amount, key) {
      if (!Number.isSafeInteger(amount) || amount < R.CHARGE_MIN) throw bad(`최소 ${won(R.CHARGE_MIN)} 발자국부터 충전할 수 있습니다.`);
      if (amount % R.CHARGE_STEP !== 0) throw bad(`${won(R.CHARGE_STEP)} 발자국 단위로 충전할 수 있습니다.`);
      if (amount > R.CHARGE_MAX_PER_ONCE) throw bad(`한 번에 최대 ${won(R.CHARGE_MAX_PER_ONCE)} 발자국까지 충전할 수 있습니다.`);
      return inTransaction(() => {
        const prev = repo.purchaseByKey(actor.id, key);
        if (prev) {
          if (prev.amount !== amount) throw conflict('IDEMPOTENCY_CONFLICT', '같은 결제 요청 번호로 다른 금액을 충전할 수 없습니다.');
          return { purchase: prev, points: repo.user(actor.id).points, replayed: true };
        }
        const user = repo.user(actor.id);
        if (user.points + amount > R.BALANCE_LIMIT)
          throw conflict('BALANCE_LIMIT', `발자국은 최대 ${won(R.BALANCE_LIMIT)}까지 보유할 수 있습니다. (현재 ${won(user.points)})`);
        const purchaseId = repo.insertPurchase(actor.id, amount, amount * R.WON_PER_POINT, key);
        const points = repo.changePoints(actor.id, amount, 'PURCHASE', { purchaseId });
        return { purchase: repo.purchaseByKey(actor.id, key), points, replayed: false };
      });
    }
  };

  // 보호자가 지금 취소하면 얼마를 돌려받는지 계산합니다(화면 미리 보기와 실제 취소가 같은 계산을 씀).
  function cancelQuote(r) {
    const free = { penalty: 0, walkerShare: 0, platformShare: 0, refund: r.cost, freeUntil: null };
    if (r.status !== 'MATCHED') return free;
    const freeUntil = r.matchedAt ? new Date(new Date(r.matchedAt).getTime() + R.CANCEL_FREE_MS) : null;
    if (freeUntil && now() < freeUntil) return { ...free, freeUntil: freeUntil.toISOString() };
    return { ...R.cancelPenalty(r.cost), freeUntil: null };
  }

  // 채팅방에 들어갈 수 있는지 확인합니다. 통과하면 요청(r)과 산책러(walker)를 돌려줍니다.
  function chatAccess(actor, requestId, walkerId) {
    const r = repo.request(requestId);
    if (!r) throw missing('산책 요청');
    const walker = repo.user(walkerId);
    if (!walker || walker.role === 'SYSTEM' || walkerId === r.ownerId) throw missing('대화 상대');
    const started = repo.chatExists(requestId, walkerId) || !!repo.applicationByWalker(requestId, walkerId);
    if (actor.id === r.ownerId) {
      if (!started) throw forbidden('지원했거나 먼저 말을 건 산책러와만 대화할 수 있어요.');
    } else if (actor.id === walkerId) {
      // 처음 말을 거는 경우만 동네를 봅니다. (이미 시작한 대화는 이사 후에도 이어서 볼 수 있음)
      const me = repo.user(actor.id);
      if (!started && (me.sido !== r.sido || me.sigungu !== r.sigungu))
        throw forbidden(`${r.sigungu} 이웃만 대화할 수 있어요. (내 동네: ${me.sigungu} ${me.dong})`);
    } else {
      throw forbidden('이 대화에 참여한 사람만 볼 수 있어요.');
    }
    return { r, walker };
  }

  function chatSendable(r, walkerId) {
    if (r.status === 'OPEN') return { canSend: true, closedReason: null };
    if ((r.status === 'MATCHED' || r.status === 'COMPLETED') && r.walkerId === walkerId) return { canSend: true, closedReason: null };
    const closedReason = r.status === 'CANCELLED' ? '취소된 산책이라 더 이상 메시지를 보낼 수 없어요.'
      : r.status === 'NO_SHOW' ? '노쇼로 끝난 산책이라 더 이상 메시지를 보낼 수 없어요.'
      : '다른 산책러와 매칭된 요청이라 더 이상 메시지를 보낼 수 없어요.';
    return { canSend: false, closedReason };
  }

  // 사진 검사: data URL의 형식 표시는 믿지 않고, 실제 파일 앞부분(매직 바이트)으로 종류를 판별합니다.
  function parsePhoto(dataUrl) {
    const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) throw bad('사진 형식이 올바르지 않습니다.');
    const bytes = Buffer.from(m[1], 'base64');
    if (bytes.length > R.PHOTO_MAX_BYTES) throw new AppError(413, 'PHOTO_TOO_LARGE', `사진은 ${Math.round(R.PHOTO_MAX_BYTES / 1024)}KB 이하만 올릴 수 있습니다.`);
    const mime = sniffImage(bytes);
    if (!mime) throw bad('JPG, PNG, WEBP 사진만 올릴 수 있습니다.');
    return { mime, bytes };
  }

  // 글 항목 정리: 추천 산책로만 출발 지점·소요 시간·난이도를 받고, 다른 분류에서는 비웁니다.
  function postFields({ category, title, body, routePlace, routeMinutes, routeLevel }) {
    if (!R.POST_CATEGORIES.includes(category)) throw bad('게시판 분류를 선택해주세요.');
    if (category !== 'ROUTE') return { category, title, body, routePlace: null, routeMinutes: null, routeLevel: null };
    if (!routePlace) throw bad('추천 산책로는 출발 지점을 입력해주세요.');
    if (!Number.isSafeInteger(routeMinutes) || routeMinutes < R.ROUTE_MINUTES_MIN || routeMinutes > R.ROUTE_MINUTES_MAX)
      throw bad(`소요 시간은 ${R.ROUTE_MINUTES_MIN}~${R.ROUTE_MINUTES_MAX}분으로 입력해주세요.`);
    if (!R.ROUTE_LEVELS.includes(routeLevel)) throw bad('난이도를 선택해주세요.');
    return { category, title, body, routePlace, routeMinutes, routeLevel };
  }

  // 견종 목록에서 고르면 크기는 견종으로 정해집니다. "기타"(breedId 없음)일 때만 크기를 직접 고릅니다.
  function resolveBreed(breedId, size, breedName) {
    if (breedId != null) {
      const b = repo.breed(breedId);
      if (!b) throw bad('견종을 목록에서 다시 선택해주세요.');
      return { breedId: b.id, breedName: b.name, size: b.size };
    }
    if (!R.SIZES.includes(size)) throw bad('기타 견종은 크기(소형·중형·대형)를 선택해주세요.');
    return { breedId: null, breedName: breedName || '기타', size };
  }
}

export { AppError };

export function sniffImage(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
