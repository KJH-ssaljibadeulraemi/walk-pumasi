// 멍워크 화면 (프레임워크 없이 해시 라우팅)
// 화면은 상황 안내만 담당합니다. 권한·금액·상태 규칙은 모두 서버가 최종 검사합니다.

const $view = document.getElementById('view');
const $nav = document.getElementById('nav');
const SIZE = { SMALL: '소형견', MEDIUM: '중형견', LARGE: '대형견' };
const REQ_STATUS = { OPEN: '모집중', MATCHED: '매칭됨', COMPLETED: '완료', CANCELLED: '취소됨', NO_SHOW: '노쇼 환불' };
const APP_STATUS = { PENDING: '대기', ACCEPTED: '수락됨', REJECTED: '탈락', WITHDRAWN: '철회' };
const LEDGER = { SIGNUP: '가입 보너스', PURCHASE: '충전', HOLD: '산책 부탁 (발자국 걸어둠)', REFUND: '취소·노쇼 (돌려받음)', REWARD: '산책 적립', FEE: '수수료' };
const ACTION = { CREATE: '산책 부탁', APPLY: '지원', WITHDRAW: '지원 철회', ACCEPT: '산책러 수락', CANCEL: '부탁 취소', COMPLETE: '산책 완료', WALKER_CANCEL: '산책러 매칭 취소', NO_SHOW: '노쇼 신고' };
const CAT = { ROUTE: '추천 산책로', BOAST: '강아지 자랑', FREE: '자유·질문' };
const LEVEL = { EASY: '쉬움', NORMAL: '보통', HARD: '힘듦' };

// ---------- 상태 ----------
const state = { token: sessionStorage.getItem('token'), me: null, config: null, regions: null };

// ---------- 유틸 ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Number(v).toLocaleString('ko-KR');
const paw = v => `${n(v)} 🐾`;
const fmt = iso => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const ago = iso => {
  const m = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return '방금'; if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}시간 전`;
  const d = Math.floor(h / 24); return d < 7 ? `${d}일 전` : new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
};
const fmtPhone = p => !p ? '' : p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}`;
const photoUrl = d => `/api/dogs/${d.id}/photo?v=${encodeURIComponent(d.photoV)}`;
const postPhotoUrl = p => `/api/posts/${p.id}/photo?v=${encodeURIComponent(p.photoV)}`;
const place = o => `${esc(o.sigungu)} ${esc(o.dong)}`;
const badge = (cls, text) => `<span class="badge ${cls}">${esc(text)}</span>`;
const initial = name => `<span class="initial" aria-hidden="true">${esc(String(name || '?').trim()[0] || '?')}</span>`;
const dogBadges = dogs => dogs.map(d => `${badge('b-' + d.size, SIZE[d.size])} <b>${esc(d.name)}</b> <span class="muted small">${esc(d.breedName)}</span>`).join('<br>');

// ---------- 그림 (사진이 없을 때 쓰는 SVG 일러스트) ----------
const FUR = [['#f3d9a4', '#e2b878', '#fff4dc'], ['#d9a679', '#b97f50', '#f6e2cc'], ['#f4f1ec', '#d8cfc3', '#ffffff'],
  ['#6b584c', '#4a3b32', '#d9c6b3'], ['#e8c07d', '#8a6a45', '#fff1d6'], ['#c9a27e', '#7d5a3d', '#f3e3d1']];
const BACK = ['#fff5d6', '#eef6ec', '#fdf0e8', '#edf3fa', '#f5f0fa', '#fff0ef'];
const pawShape = (x, y, s, r) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><ellipse cy="5" rx="7" ry="6"/><ellipse cx="-8" cy="-3" rx="3" ry="3.8"/><ellipse cx="-3" cy="-8" rx="3" ry="3.8"/><ellipse cx="3" cy="-8" rx="3" ry="3.8"/><ellipse cx="8" cy="-3" rx="3" ry="3.8"/></g>`;
function dogArt(seed = 1, { bg = true } = {}) {
  const [fur, ear, muzzle] = FUR[seed % FUR.length];
  const ears = seed % 3 === 1
    ? `<path d="M-40 -18 L-31 -66 L-8 -36 Z" fill="${ear}"/><path d="M40 -18 L31 -66 L8 -36 Z" fill="${ear}"/>`
    : `<ellipse cx="-40" cy="-10" rx="15" ry="31" fill="${ear}" transform="rotate(18 -40 -10)"/><ellipse cx="40" cy="-10" rx="15" ry="31" fill="${ear}" transform="rotate(-18 40 -10)"/>`;
  return `<svg viewBox="0 0 240 180" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" role="img" aria-label="강아지 그림">
    ${bg ? `<rect width="240" height="180" fill="${BACK[(seed * 5 + 2) % BACK.length]}"/><g fill="${ear}" opacity=".16">${pawShape(36, 40, 1.2, -20)}${pawShape(200, 140, 1.4, 25)}${pawShape(206, 36, .9, 10)}${pawShape(30, 146, .9, -35)}</g>` : ''}
    <g transform="translate(120 100)">${ears}
      <ellipse rx="44" ry="41" fill="${fur}"/><ellipse cy="17" rx="22" ry="16" fill="${muzzle}"/>
      <ellipse cy="26" rx="5" ry="6.5" fill="#ef8b8b"/>
      <path d="M-8 19 Q0 26 8 19" stroke="#2b2320" stroke-width="2.4" fill="${muzzle}" stroke-linecap="round"/>
      <circle cx="-16" cy="-6" r="5" fill="#2b2320"/><circle cx="16" cy="-6" r="5" fill="#2b2320"/>
      <circle cx="-14.5" cy="-7.5" r="1.6" fill="#fff"/><circle cx="17.5" cy="-7.5" r="1.6" fill="#fff"/>
      <ellipse cy="9" rx="7.5" ry="5.5" fill="#2b2320"/>
      <circle cx="-29" cy="12" r="6" fill="#f3a0a0" opacity=".45"/><circle cx="29" cy="12" r="6" fill="#f3a0a0" opacity=".45"/>
    </g></svg>`;
}
const ROUTES_ART = [
  { d: 'M24 160 C 80 124, 62 96, 120 98 S 196 64, 218 42', s: [24, 160], e: [218, 42] },
  { d: 'M16 148 C 70 150, 92 104, 140 112 S 192 74, 226 62', s: [16, 148], e: [226, 62] },
  { d: 'M34 166 C 44 114, 122 142, 130 94 S 206 84, 214 38', s: [34, 166], e: [214, 38] }
];
function routeArt(seed = 1) {
  const r = ROUTES_ART[seed % 3], sky = ['#eef6ec', '#fff6dc', '#edf3fa', '#fdf0e8'][seed % 4];
  const trees = [[44, 104], [92, 86], [168, 98], [196, 122], [70, 132]].map(([x, y], i) => i % 2 === seed % 2 ? '' :
    `<rect x="${x - 1.5}" y="${y}" width="3" height="10" fill="#8a6a45"/><circle cx="${x}" cy="${y - 4}" r="10" fill="#8cc79a"/>`).join('');
  return `<svg viewBox="0 0 240 180" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" role="img" aria-label="산책로 그림">
    <rect width="240" height="180" fill="${sky}"/><circle cx="196" cy="30" r="14" fill="#fbe39a"/>
    <path d="M0 116 Q60 78 120 106 T240 92 V180 H0Z" fill="#d4ebd7"/><path d="M0 146 Q80 116 150 140 T240 128 V180 H0Z" fill="#bfe0c7"/>
    ${trees}
    <path d="${r.d}" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round"/>
    <path d="${r.d}" stroke="#e2b42a" stroke-width="3.2" fill="none" stroke-dasharray="1 9" stroke-linecap="round"/>
    <circle cx="${r.s[0]}" cy="${r.s[1]}" r="6" fill="#fff" stroke="#1f1c19" stroke-width="2.5"/>
    <g transform="translate(${r.e[0]} ${r.e[1] - 14})"><path d="M0 14 C -9 3 -9 -9 0 -9 C 9 -9 9 3 0 14Z" fill="#d9672f"/><circle cy="-2" r="3.4" fill="#fff"/></g>
  </svg>`;
}
const dogFace = d => d.photoV ? `<img src="${photoUrl(d)}" alt="${esc(d.name)}" loading="lazy">` : dogArt(d.id);
const avatars = (dogs, cls = '') => `<div class="avatars ${cls}">${dogs.map(d => `<span class="avatar" title="${esc(d.name)}">${dogFace(d)}</span>`).join('')}</div>`;

// 사진 줄이기. square: 정사각형으로 가운데 잘라 512px (반려견), 아니면 긴 변 1024px까지 비율 유지 (게시글). 서버 한도 300KB 안으로.
async function shrinkPhoto(file, { square = true } = {}) {
  if (!file.type.startsWith('image/')) throw new Error('사진 파일만 올릴 수 있어요.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('이 사진은 열 수 없어요. JPG나 PNG로 바꿔서 올려주세요.')); i.src = url; });
    const W = img.naturalWidth, H = img.naturalHeight;
    for (const max of square ? [512] : [1024, 800, 640]) {
      let sx = 0, sy = 0, sw = W, sh = H, ow, oh;
      if (square) { const side = Math.min(W, H); sx = (W - side) / 2; sy = (H - side) / 2; sw = sh = side; ow = oh = Math.min(max, side); }
      else { const k = Math.min(1, max / Math.max(W, H)); ow = Math.round(W * k); oh = Math.round(H * k); }
      const c = Object.assign(document.createElement('canvas'), { width: ow, height: oh });
      c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, ow, oh);
      for (const q of [0.85, 0.72, 0.6, 0.48]) {
        const data = c.toDataURL('image/jpeg', q);
        if (data.length * 0.75 < 290 * 1024) return data;
      }
    }
    throw new Error('사진이 너무 커요. 다른 사진을 골라주세요.');
  } finally { URL.revokeObjectURL(url); }
}

function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', 2800);
}

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(path, {   // 상대 경로: 배포된 서버의 API를 그대로 호출 (localhost 하드코딩 없음)
    method,
    headers: { ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* 본문 없음 */ }
  if (res.status === 401 && state.token) { logout(false); toast('로그인이 만료되었습니다. 다시 로그인해주세요.', true); location.hash = '#/login'; }
  if (!res.ok) { const e = new Error(data?.message || `요청 실패 (${res.status})`); e.status = res.status; e.code = data?.code; throw e; }
  return data;
}

async function refreshMe() {
  if (!state.token) { state.me = null; return; }
  try { state.me = await api('/api/me'); } catch { state.me = null; }
}
function setSession(token, user) { state.token = token; state.me = user; sessionStorage.setItem('token', token); }
function logout(go = true) { state.token = null; state.me = null; sessionStorage.removeItem('token'); if (go) location.hash = '#/'; renderNav(); }

// 버튼 처리 공통: 진행 중 비활성화(중복 클릭 방지) + 오류 안내
async function act(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
}

// ---------- 내비게이션 ----------
function renderNav() {
  const here = location.hash || '#/';
  const link = (href, text, match = h => h === href) => `<a href="${href}" class="${match(here) ? 'active' : ''}"${match(here) ? ' aria-current="page"' : ''}>${text}</a>`;
  const main = link('#/', '산책 모집', h => h === '#/' || h.startsWith('#/requests'))
    + link('#/community', '커뮤니티', h => (h.startsWith('#/community') && h !== '#/community/ROUTE') || h.startsWith('#/posts') || h.startsWith('#/write'))
    + link('#/community/ROUTE', '추천 산책로');
  if (!state.me) {
    $nav.innerHTML = main + '<span class="sep"></span>' + `<a href="#/login" class="quiet">로그인</a><a href="#/signup" class="cta">회원가입</a>`;
    return;
  }
  $nav.innerHTML = main + link('#/chats', '채팅<span class="nav-badge" id="chatBadge" hidden></span>', h => h.startsWith('#/chats')) + link('#/me', '내 활동') + link('#/dogs', '내 반려견')
    + (state.me.role === 'ADMIN' ? link('#/admin', '관리자') : '')
    + '<span class="sep"></span>'
    + `<a href="#/charge" class="points-chip" title="발자국 충전">${paw(state.me.points)}</a>`
    + `<button id="logout" class="quiet">로그아웃</button>`
    + `<a href="#/new" class="cta">산책 부탁하기</a>`;
  document.getElementById('logout').onclick = () => { logout(); toast('로그아웃했습니다.'); };
  updateUnread();
}

// ---------- 카드 ----------
function walkCard(r) {
  const me = state.me;
  const neighbor = me && r.sigungu === me.region.sigungu && r.dong === me.region.dong;
  const shot = r.dogs.find(d => d.photoV);
  return `<a class="card feed-card" href="#/requests/${r.id}">
    <div class="fc-head">${initial(r.ownerName)}<span class="fc-name">${esc(r.ownerName)}</span>
      <span class="pill ${neighbor ? 'pill-yellow' : ''}">${neighbor ? '우리 동네' : esc(r.dong)}</span></div>
    <div class="fc-media">${shot ? `<img src="${photoUrl(shot)}" alt="${esc(shot.name)} 사진" loading="lazy">` : dogArt(r.dogs[0].id)}
      <span class="media-chip">${r.durationMin}분 산책</span>${r.dogs.length > 1 ? `<span class="media-chip right">${r.dogs.length}마리</span>` : ''}</div>
    <div class="fc-body">
      <div class="fc-title">${r.dogs.map(d => esc(d.name)).join(' & ')} 산책 부탁해요</div>
      <div class="meta">${esc(fmt(r.startAt))}</div>
      <div class="meta">${place(r)} · ${esc(r.place)}</div>
      <div class="fc-foot"><span>${[...new Set(r.dogs.map(d => d.size))].map(s => badge('b-' + s, SIZE[s])).join(' ')} <span class="meta small">지원 ${r.pendingCount}명</span></span>
        <span class="reward">+${paw(r.reward)}</span></div>
    </div></a>`;
}

function postCard(p, { rank } = {}) {
  const media = p.photoV ? `<img src="${postPhotoUrl(p)}" alt="" loading="lazy">` : p.category === 'ROUTE' ? routeArt(p.id) : '';
  return `<a class="card feed-card" href="#/posts/${p.id}">
    <div class="fc-head">${initial(p.authorName)}<span class="fc-name">${esc(p.authorName)}</span><span class="pill">${CAT[p.category]}</span></div>
    ${media ? `<div class="fc-media">${media}${rank ? `<span class="rank">${rank}위</span>` : ''}
      ${p.category === 'ROUTE' ? `<span class="media-chip">약 ${p.routeMinutes}분 · ${LEVEL[p.routeLevel]}</span>` : ''}</div>` : ''}
    <div class="fc-body">
      <div class="fc-title">${esc(p.title)}</div>
      ${p.category === 'ROUTE' ? `<div class="meta">출발 ${esc(p.routePlace)}</div>` : ''}
      ${media ? '' : `<p class="excerpt">${esc(p.body)}</p>`}
      <div class="fc-stats"><span class="${p.likedByMe ? 'liked' : ''}">♥ ${p.likeCount}</span><span>댓글 ${p.commentCount}</span><span>${esc(p.sigungu)} · ${ago(p.createdAt)}</span></div>
    </div></a>`;
}

// ---------- 화면들 ----------
const views = {};

views.home = async () => {
  const me = state.me;
  const scope = me ? (sessionStorage.getItem('scope') || 'sigungu') : 'all';
  const routeQ = me ? 'category=ROUTE&sort=likes&scope=sigungu' : 'category=ROUTE&sort=likes';
  let [list, routes, posts] = await Promise.all([
    api(`/api/requests${me ? `?scope=${scope}` : ''}`), api(`/api/posts?${routeQ}`), api('/api/posts')]);
  const routeLocal = !me || routes.length > 0;
  if (!routeLocal) routes = await api('/api/posts?category=ROUTE&sort=likes');
  const community = posts.filter(p => p.category !== 'ROUTE').slice(0, 6);

  const quick = [['#/new', '🦮', '산책 부탁하기'], ['#walks', '🐕', '산책 지원하기'], ['#/community/ROUTE', '🗺️', '추천 산책로'],
    ['#/community/BOAST', '📸', '강아지 자랑'], ['#/community/FREE', '💬', '자유·질문'], ['#/charge', '🐾', '발자국 충전']];
  const hero = `<section class="hero-band">
    <p class="hero-tag">우리 동네 강아지 산책, 이웃과 나눠요 🐾</p>
    <div class="hero-art" aria-hidden="true"><div>${dogArt(0, { bg: false })}</div><div>${dogArt(4, { bg: false })}</div></div>
    <h1>${me ? `${esc(me.name)}님, 오늘은 누구랑 걸어볼까요?` : '바쁜 날엔 부탁하고, 여유로운 날엔 걸어주고'}</h1>
    <p class="lead">산책을 대신해 주면 <b>발자국</b>이 쌓이고, 모은 발자국으로 우리 아이 산책을 이웃에게 부탁할 수 있어요.</p>
    <div class="hero-cta">${me ? '<a class="btn primary" href="#/new">산책 부탁하기</a><a class="btn" href="#walks">모집중인 산책 보기</a>'
      : `<a class="btn primary" href="#/signup">가입하고 ${paw(state.config.signupBonus)} 받기</a><a class="btn" href="#/login">로그인</a>`}</div>
    <div class="quick">${quick.map(([h, i, t]) => `<a href="${h}"><span class="ico">${i}</span>${t}</a>`).join('')}</div>
  </section>`;

  // 목록 필터(화면에서만 거름): 반려견 크기, 산책 시간, 시간대
  const filt = JSON.parse(sessionStorage.getItem('walkFilter') || '{}');
  const slotOf = iso => { const h = new Date(iso).getHours(); return h < 12 ? 'am' : h < 18 ? 'pm' : 'eve'; };
  const FILTERS = {
    size: ['크기', { SMALL: '소형견', MEDIUM: '중형견', LARGE: '대형견' }, r => r.dogs.map(d => d.size)],
    dur: ['시간', { 30: '30분', 60: '60분', 90: '90분' }, r => [String(r.durationMin)]],
    slot: ['시간대', { am: '오전', pm: '오후', eve: '저녁' }, r => [slotOf(r.startAt)]]
  };
  const total = list.length;
  list = list.filter(r => Object.entries(FILTERS).every(([k, [, , get]]) => !filt[k] || get(r).includes(filt[k])));
  const active = Object.values(filt).some(Boolean);
  const filterBar = `<div class="filters" role="group" aria-label="모집중인 산책 거르기">${Object.entries(FILTERS).map(([k, [label, opts]]) =>
    `<div class="f-group"><span class="f-label">${label}</span>${Object.entries(opts).map(([v, t]) =>
      `<button class="chip ${filt[k] === v ? 'on' : ''}" data-f="${k}" data-v="${v}" aria-pressed="${filt[k] === v}">${t}</button>`).join('')}</div>`).join('')}
    ${active ? `<button class="chip clear" data-fclear>필터 지우기 (${list.length}/${total})</button>` : ''}</div>`;

  const scopes = { dong: `우리 동네`, sigungu: `우리 구`, all: '전체' };
  const seg = me ? `<div class="seg">${Object.entries(scopes).map(([k, v]) => `<button data-scope="${k}" class="${k === scope ? 'on' : ''}">${v}</button>`).join('')}</div>` : '';
  const walks = `<section class="section" id="walks">
    <div class="section-head"><div><h2>모집중인 산책<span class="count">${list.length}</span></h2>
      <p>${me ? `${esc(scope === 'dong' ? me.region.dong : scope === 'sigungu' ? me.region.sigungu : '전국')} 이웃의 부탁이에요. 지원하고 수락되면 발자국을 받아요.` : '로그인하면 우리 동네 부탁만 모아 볼 수 있어요.'}</p></div>${seg}</div>
    ${total ? filterBar : ''}
    ${list.length ? `<div class="grid">${list.map(walkCard).join('')}</div>`
      : `<div class="card empty">${active && total ? '조건에 맞는 산책이 없어요. 필터를 바꿔 보세요.' : scope === 'all' ? '지금 모집중인 산책이 없어요.' : '이 범위에는 모집중인 산책이 없어요. 범위를 넓혀 보세요.'}</div>`}
  </section>`;

  const routeSec = `<section class="section">
    <div class="section-head"><div><h2>${me && routeLocal ? `${esc(me.region.sigungu)} 추천 산책로` : '추천 산책로'}</h2>
      <p>이웃들이 추천을 많이 누른 코스예요.${me && !routeLocal ? ` 아직 ${esc(me.region.sigungu)} 코스가 없어 전체에서 보여드려요.` : ''}</p></div>
      <a class="more" href="#/community/ROUTE">전체보기 →</a></div>
    ${routes.length ? `<div class="grid">${routes.slice(0, 3).map((p, i) => postCard(p, { rank: i + 1 })).join('')}</div>`
      : `<div class="card empty">아직 추천 산책로가 없어요. <a href="#/write/ROUTE">첫 코스를 소개해 주세요</a></div>`}
  </section>`;

  const comm = `<section class="section">
    <div class="section-head"><div><h2>커뮤니티 새 글</h2><p>강아지 자랑, 산책 질문을 나눠요.</p></div><a class="more" href="#/community">전체보기 →</a></div>
    ${community.length ? `<div class="masonry">${community.map(p => postCard(p)).join('')}</div>` : '<div class="card empty">아직 글이 없어요.</div>'}
  </section>`;

  $view.innerHTML = hero + walks + routeSec + comm;
  $view.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => { sessionStorage.setItem('scope', b.dataset.scope); views.home().then(() => document.getElementById('walks').scrollIntoView()); });
  const keepWalks = () => views.home().then(() => document.getElementById('walks').scrollIntoView());
  $view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    filt[b.dataset.f] = filt[b.dataset.f] === b.dataset.v ? '' : b.dataset.v;
    sessionStorage.setItem('walkFilter', JSON.stringify(filt)); keepWalks();
  });
  const fc = $view.querySelector('[data-fclear]');
  if (fc) fc.onclick = () => { sessionStorage.removeItem('walkFilter'); keepWalks(); };
  $view.querySelectorAll('a[href="#walks"]').forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById('walks').scrollIntoView({ behavior: 'smooth' }); });
};

views.login = async () => {
  $view.innerHTML = `<div class="narrow" style="max-width:460px"><h1>로그인</h1><p class="sub">다시 만나서 반가워요.</p><form class="card" id="f">
    <label style="margin-top:0">아이디<input name="username" autocomplete="username" required></label>
    <label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="error" id="err"></p>
    <button class="btn primary block">로그인</button>
    <p class="small muted" style="text-align:center;margin-bottom:0">계정이 없나요? <a href="#/signup">회원가입</a>하면 ${paw(state.config.signupBonus)}을 드려요.</p></form></div>`;
  const f = document.getElementById('f');
  f.onsubmit = e => { e.preventDefault(); act(f.querySelector('button'), async () => {
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value } });
      setSession(r.accessToken, r.user); toast(`${r.user.name}님 반가워요!`); location.hash = '#/';
    } catch (err) { document.getElementById('err').textContent = err.message; }
  }); };
};

// 동네 입력: 시·도 → 시·군·구는 목록에서, 동·읍·면은 직접 입력
function regionFields(cur = {}) {
  return `<label>우리 동네 <span class="muted small">(같은 시·군·구 이웃끼리 산책을 주고받아요)</span></label>
    <div class="region-row"><select name="sido" required><option value="">시·도 선택</option>${Object.keys(state.regions)
      .map(s => `<option ${s === cur.sido ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    <select name="sigungu" required data-cur="${esc(cur.sigungu || '')}"><option value="">시·군·구 선택</option></select></div>
    <input name="dong" placeholder="동·읍·면 (예: 망원1동, 진접읍)" value="${esc(cur.dong || '')}" maxlength="13" required style="margin-top:10px">`;
}
function bindRegion(f) {
  const fill = () => {
    const list = state.regions[f.sido.value] || [];
    const cur = f.sigungu.dataset.cur;
    f.sigungu.innerHTML = '<option value="">시·군·구 선택</option>' + list.map(g => `<option ${g === cur ? 'selected' : ''}>${esc(g)}</option>`).join('');
  };
  f.sido.onchange = () => { f.sigungu.dataset.cur = ''; fill(); };
  fill();
}
const readRegion = f => ({ sido: f.sido.value, sigungu: f.sigungu.value, dong: f.dong.value.trim() });
const phoneField = (value = '') => `<label>비상 연락처 <span class="muted small">(휴대전화)</span>
  <input name="phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="010-1234-5678" maxlength="13" value="${esc(fmtPhone(value))}" required></label>
  <div class="hint">산책 중 급한 일이 생겼을 때 쓰여요. 매칭된 산책의 보호자와 산책러에게만, 매칭 기간 동안만 보여요.</div>`;

views.signup = async () => {
  $view.innerHTML = `<div class="narrow" style="max-width:520px"><h1>회원가입</h1><p class="sub">가입하면 <b>${paw(state.config.signupBonus)}</b>을 바로 적립해 드려요.</p>
    <form class="card" id="f">
    <label style="margin-top:0">아이디 <span class="muted small">(영문 소문자·숫자·_ 4~20자)</span><input name="username" autocomplete="username" maxlength="20" required aria-describedby="m-username"></label>
    <div class="field-msg" id="m-username" aria-live="polite"></div>
    <label>닉네임<input name="name" maxlength="20" required aria-describedby="m-name"></label>
    <div class="field-msg" id="m-name" aria-live="polite"></div>
    <label>비밀번호 <span class="muted small">(8자 이상)</span></label>
    <div class="pw-row"><input name="password" type="password" autocomplete="new-password" maxlength="72" required aria-describedby="m-password">
      <button type="button" class="btn sm" id="pwToggle" aria-pressed="false">보기</button></div>
    <div class="field-msg" id="m-password" aria-live="polite"></div>
    ${phoneField()}
    <div class="field-msg" id="m-phone" aria-live="polite"></div>
    ${regionFields()}
    <p class="error" id="err"></p>
    <button class="btn primary block">가입하기</button></form></div>`;
  const f = document.getElementById('f');
  bindRegion(f);
  // 입력하는 동안 형식을 미리 알려 줍니다. 최종 검사는 서버가 다시 합니다.
  const checks = {
    username: v => !v ? '' : !/^[a-z0-9_]+$/.test(v) ? ['영문 소문자, 숫자, _만 쓸 수 있어요.', 'bad'] : v.length < 4 ? [`${4 - v.length}자 더 입력해 주세요.`, 'bad'] : ['좋아요!', 'ok'],
    name: v => !v.trim() ? '' : ['좋아요!', 'ok'],
    password: v => !v ? '' : v.length < 8 ? [`${8 - v.length}자 더 입력해 주세요. (${v.length}/8)`, 'bad'] : ['사용할 수 있는 길이예요.', 'ok'],
    phone: v => { const d = v.replace(/[-\s]/g, ''); return !d ? '' : /^01[016789]\d{7,8}$/.test(d) ? ['좋아요!', 'ok'] : !/^\d*$/.test(d) ? ['숫자만 입력해 주세요.', 'bad'] : ['010으로 시작하는 휴대전화 번호를 입력해 주세요.', 'bad']; }
  };
  const show = (k, final = false) => {
    const el = document.getElementById('m-' + k), r = checks[k](f[k].value);
    const [msg, cls] = r || ['', ''];
    // 입력 중에는 "좋아요"와 형식 오류만, 칸을 벗어날 때는 "더 입력" 안내까지 보여 줍니다.
    el.textContent = cls === 'bad' && !final && /더 입력/.test(msg) ? '' : msg;
    el.className = 'field-msg ' + (el.textContent ? cls : '');
    f[k].setAttribute('aria-invalid', cls === 'bad' && el.textContent ? 'true' : 'false');
  };
  Object.keys(checks).forEach(k => { f[k].addEventListener('input', () => show(k)); f[k].addEventListener('blur', () => show(k, true)); });
  // 전화번호는 입력하는 대로 010-1234-5678 모양으로 맞춰 줍니다.
  f.phone.addEventListener('input', () => {
    const d = f.phone.value.replace(/\D/g, '').slice(0, 11);
    f.phone.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : d.length < 11 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  });
  const pwt = document.getElementById('pwToggle');
  pwt.onclick = () => { const on = f.password.type === 'password'; f.password.type = on ? 'text' : 'password'; pwt.textContent = on ? '숨기기' : '보기'; pwt.setAttribute('aria-pressed', String(on)); };
  f.onsubmit = e => { e.preventDefault(); act(f.querySelector('button.primary'), async () => {
    try {
      const r = await api('/api/auth/signup', { method: 'POST', body: { username: f.username.value.trim(), name: f.name.value.trim(), password: f.password.value, phone: f.phone.value, ...readRegion(f) } });
      setSession(r.accessToken, r.user); toast(`가입 완료! ${paw(r.user.points)}이 적립됐어요.`); location.hash = '#/dogs';
    } catch (err) { document.getElementById('err').textContent = err.message; }
  }); };
};

// 산책 진행 단계: 부탁 → 매칭 → 산책 → 완료. 취소·노쇼는 도달한 단계 뒤에 끝 표시를 붙입니다.
function progress(r, started) {
  const steps = ['부탁 올림', '산책러 매칭', started ? '산책 시간' : '산책 예정', '완료 확인'];
  // reached: 지금 진행 중인 단계(1부터). 끝난 상태(취소·노쇼)는 지나온 단계까지만 보여줍니다.
  const reached = { OPEN: 2, MATCHED: 3, COMPLETED: 4, NO_SHOW: 3, CANCELLED: r.walkerName ? 2 : 1 }[r.status];
  const end = { CANCELLED: '부탁 취소', NO_SHOW: '노쇼 · 환불' }[r.status];
  const shown = end ? steps.slice(0, reached) : steps;
  const finished = end || r.status === 'COMPLETED';
  const hint = {
    OPEN: '이웃의 지원을 기다리고 있어요.', MATCHED: started ? '산책이 끝나면 보호자가 완료를 확인해요.' : '약속 시간에 만나서 산책해요.',
    COMPLETED: '산책이 끝나고 발자국이 적립됐어요.', CANCELLED: '부탁이 취소되어 걸어둔 발자국을 돌려받았어요.', NO_SHOW: '산책러가 오지 않아 걸어둔 발자국을 돌려받았어요.'
  }[r.status];
  return `<ol class="steps" aria-label="진행 단계">${shown.map((s, i) => {
    const cls = finished || i < reached - 1 ? 'done' : i === reached - 1 ? 'now' : '';
    return `<li class="${cls}" ${cls === 'now' ? 'aria-current="step"' : ''}><span class="dot">${cls === 'done' ? '✓' : i + 1}</span>${s}</li>`;
  }).join('')}${end ? `<li class="end"><span class="dot">!</span>${end}</li>` : ''}</ol><p class="small muted steps-hint">${hint}</p>`;
}

views.detail = async (id) => {
  const r = await api(`/api/requests/${id}`);
  const nowMs = Date.now();
  const started = new Date(r.startAt) <= new Date(nowMs);
  const beforeDeadline = new Date(r.startAt) - nowMs >= 2 * 3600000;   // 매칭 취소 가능 (시작 2시간 전까지)
  const noShowOpen = started && nowMs - new Date(r.endAt) <= 24 * 3600000; // 노쇼 신고 가능 (종료 후 24시간까지)
  const v = r.viewer;
  let actions = '';
  if (v.isOwner) {
    const q = r.cancelQuote;
    if (r.status === 'OPEN' || (r.status === 'MATCHED' && beforeDeadline)) {
      actions += `<button class="btn danger" id="cancel">부탁 취소하기 (${paw(q.refund)} 돌려받기)</button>`;
      if (q.freeUntil) actions += `<span class="muted small">매칭 후 15분 무료 취소 · <b>${hhmm(q.freeUntil)}</b>까지 (이후엔 취소 수수료 10%)</span>`;
      else if (q.penalty) actions += `<span class="muted small">취소 수수료 ${paw(q.penalty)} · 이 중 ${paw(q.walkerShare)}은 시간을 비워 둔 ${esc(r.walkerName)}님께 보상돼요</span>`;
    }
    if (r.status === 'MATCHED') actions += started
      ? `<button class="btn green" id="complete">산책 완료 확인 → ${esc(r.walkerName)}님께 ${paw(r.reward)} 적립</button>`
        + (noShowOpen ? `<button class="btn danger" id="noshow">산책러가 오지 않았어요 (노쇼 신고 · ${paw(r.cost)} 돌려받기)</button>` : '')
      : `<span class="muted small">산책 시작 시간 이후에 완료를 확인할 수 있어요.${beforeDeadline ? '' : ' 시작 2시간 전부터는 취소할 수 없어요.'}</span>`;
  } else if (v.isWalker && r.status === 'MATCHED') {
    actions = beforeDeadline
      ? `<button class="btn danger" id="walkercancel">매칭 취소하기 (다시 모집으로 돌아가요)</button>`
      : `<span class="muted small">시작 2시간 전부터는 매칭을 취소할 수 없어요. 꼭 약속 장소에 나가주세요!</span>`;
  } else if (r.status === 'OPEN') {
    const my = r.myApplication;
    const neighbor = state.me.region.sido === r.sido && state.me.region.sigungu === r.sigungu;
    if (!my && !neighbor) actions = `<div class="notice">${esc(r.sigungu)} 이웃만 지원할 수 있어요. 내 동네는 ${place(state.me.region)}이에요.</div>`;
    else if (!my) actions = started ? '<span class="muted">시작 시간이 지나 지원할 수 없어요.</span>'
      : `<input id="msg" placeholder="보호자에게 한마디 (선택)" maxlength="200" style="max-width:340px"><button class="btn primary" id="apply">지원하기</button>`;
    else actions = `내 지원: ${badge('s-' + my.status, APP_STATUS[my.status])}` + (my.status === 'PENDING' ? ` <button class="btn sm danger" id="withdraw">지원 철회</button>` : '');
  } else if (r.myApplication) {
    actions = `내 지원: ${badge('s-' + r.myApplication.status, APP_STATUS[r.myApplication.status])}`;
  }
  // 채팅: 산책러(지원자·같은 구 이웃·매칭된 산책러)는 보호자와, 보호자는 지원자 표에서 각 산책러와
  const canAsk = !v.isOwner && (v.isWalker || r.myApplication || (r.status === 'OPEN' && state.me.region.sido === r.sido && state.me.region.sigungu === r.sigungu));
  if (canAsk) actions += `<a class="btn" href="${chatHref(r.id, state.me.id)}">💬 ${esc(r.ownerName)}님과 채팅</a>`;
  const c = r.contact;
  const contact = c ? `<div class="contact-box"><div><div class="small" style="opacity:.8">${c.role === 'WALKER' ? '산책러' : '보호자'} 비상 연락처</div>
      <b>${esc(c.name)}</b>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(fmtPhone(c.phone))}</a>` : ' <span class="small">· 아직 연락처를 등록하지 않았어요</span>'}</div>
      <span class="small" style="opacity:.8">매칭된 동안에만 서로에게 보여요</span></div>` : '';

  $view.innerHTML = `<div class="narrow"><a href="#/" class="back">← 산책 모집</a>
    <div class="row between"><h1>${r.dogs.map(d => esc(d.name)).join(' & ')} 산책 부탁해요</h1>${badge('s-' + r.status, REQ_STATUS[r.status])}</div>
    ${progress(r, started)}
    <div class="card">
      <div class="detail-head">${avatars(r.dogs, 'lg')}<div>${dogBadges(r.dogs)}</div></div>
      <dl class="info-list">
        <dt>일시</dt><dd><b>${esc(fmt(r.startAt))}</b> · ${r.durationMin}분</dd>
        <dt>만나는 곳</dt><dd>${place(r)} · ${esc(r.place)}</dd>
        ${r.memo ? `<dt>메모</dt><dd>${esc(r.memo)}</dd>` : ''}
        <dt>보호자</dt><dd>${esc(r.ownerName)}${r.walkerName ? ` · 산책러 <b>${esc(r.walkerName)}</b>` : ''}</dd>
        <dt>발자국</dt><dd>${v.isOwner ? `걸어둔 발자국 <span class="cost">${paw(r.cost)}</span> <span class="muted small">(산책러 적립 ${paw(r.reward)} + 수수료 ${paw(r.fee)})</span>` : `산책 완료 시 <span class="reward">${paw(r.reward)} 적립</span>`}</dd>
      </dl>
    </div>
    ${contact}
    <div class="row" style="margin:10px 0 4px">${actions}</div>
    ${v.isOwner ? `<h2 style="margin:30px 0 12px">지원자 <span class="count">${r.applications.length}</span></h2>${r.applications.length ? `<div class="card"><table>
      <tr><th>산책러</th><th>메시지</th><th>상태</th><th></th></tr>
      ${r.applications.map(a => `<tr><td><b>${esc(a.walkerName)}</b></td><td class="muted">${esc(a.message) || '-'}</td>
        <td>${badge('s-' + a.status, APP_STATUS[a.status])}</td>
        <td class="num"><a class="btn sm" href="${chatHref(r.id, a.walkerId)}">채팅</a> ${r.status === 'OPEN' && a.status === 'PENDING' && !started ? `<button class="btn sm primary" data-accept="${a.id}">수락</button>` : ''}</td></tr>`).join('')}
      </table><p class="small muted" style="margin-bottom:0">한 명을 수락하면 나머지 지원자는 자동으로 탈락 처리돼요. 지원 전에 질문한 이웃과의 대화는 <a href="#/chats">채팅</a>에서 볼 수 있어요.</p></div>` : '<div class="card muted">아직 지원자가 없어요.</div>'}` : ''}
    ${(v.isOwner || v.isWalker) ? '<h2 style="margin:30px 0 12px">진행 이력</h2><div class="card"><ul class="timeline" id="hist"></ul></div>' : ''}</div>`;

  const on = (sel, fn) => { const b = document.getElementById(sel); if (b) b.onclick = () => act(b, fn); };
  const reload = async (msg) => { toast(msg); await refreshMe(); renderNav(); await views.detail(id); };
  on('cancel', async () => {
    const q = r.cancelQuote;
    const msg = q.penalty ? `지금 취소하면 취소 수수료 ${n(q.penalty)} 발자국을 빼고 ${n(q.refund)} 발자국을 돌려받아요.
(${r.walkerName}님 보상 ${n(q.walkerShare)} · 플랫폼 ${n(q.platformShare)})

정말 취소할까요?` : `산책 부탁을 취소할까요? 걸어둔 발자국 ${n(q.refund)}개를 전부 돌려받아요.`;
    if (!confirm(msg)) return; await api(`/api/requests/${id}/cancel`, { method: 'POST', body: {} }); await reload(r.cancelQuote.penalty ? `취소했어요. ${n(r.cancelQuote.refund)} 발자국을 돌려받았어요.` : '부탁을 취소하고 발자국을 전부 돌려받았어요.'); });
  on('noshow', async () => { if (!confirm(`${r.walkerName}님이 오지 않았나요? 노쇼로 신고하면 산책은 종료되고 걸어둔 발자국을 전부 돌려받아요.`)) return; await api(`/api/requests/${id}/no-show`, { method: 'POST', body: {} }); await reload('노쇼로 처리하고 발자국을 돌려받았어요.'); });
  on('walkercancel', async () => { if (!confirm('매칭을 취소할까요? 이 요청은 다시 모집 상태가 되고, 같은 요청에 다시 지원할 수 없어요.')) return; await api(`/api/requests/${id}/walker-cancel`, { method: 'POST', body: {} }); await reload('매칭을 취소했어요. 보호자가 다른 산책러를 고를 수 있어요.'); });
  on('complete', async () => { await api(`/api/requests/${id}/complete`, { method: 'POST', body: {} }); await reload('산책 완료! 산책러에게 발자국이 적립됐어요.'); });
  on('apply', async () => { await api(`/api/requests/${id}/apply`, { method: 'POST', body: { message: document.getElementById('msg').value } }); await reload('지원했어요. 보호자의 수락을 기다려주세요.'); });
  on('withdraw', async () => { await api(`/api/applications/${r.myApplication.id}/withdraw`, { method: 'POST', body: {} }); await reload('지원을 철회했어요.'); });
  $view.querySelectorAll('[data-accept]').forEach(b => b.onclick = () => act(b, async () => {
    const res = await api(`/api/applications/${b.dataset.accept}/accept`, { method: 'POST', body: {} });
    await reload(`매칭 완료! 나머지 ${res.rejectedCount}명은 자동 탈락 처리됐어요.`);
  }));
  const hist = document.getElementById('hist');
  if (hist) {
    const h = await api(`/api/requests/${id}/history`);
    hist.innerHTML = h.map(x => `<li><b>${ACTION[x.action]}</b> <span class="muted small">${esc(x.actorName)} · ${esc(fmt(x.createdAt))}</span>${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ''}</li>`).join('');
  }
};

views.newRequest = async () => {
  const dogs = await api('/api/dogs');
  const cfg = state.config;
  if (!dogs.length) { $view.innerHTML = `<div class="narrow"><h1>산책 부탁하기</h1><div class="card empty">먼저 반려견을 등록해주세요.<br><br><a class="btn primary" href="#/dogs">반려견 등록하러 가기</a></div></div>`; return; }
  const def = new Date(Date.now() + 26 * 3600000); def.setMinutes(0, 0, 0);
  const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  $view.innerHTML = `<div class="narrow"><h1>산책 부탁하기</h1><p class="sub">부탁을 올리면 필요한 발자국을 <b>미리 걸어두고</b>, 산책이 끝나면 산책러에게 전해져요. 매칭 전이나 산책 2시간 전까지 취소하면 전부 돌려받아요.</p>
    <form class="card form wide" id="f">
      <label style="margin-top:0">함께 산책할 반려견 <span class="muted small">(최대 ${cfg.maxDogs}마리, 대형견은 ${cfg.maxLargeDogs}마리까지)</span></label>
      <div class="choice">${dogs.map(d => `<label><input type="checkbox" name="dog" value="${d.id}" data-size="${d.size}"><span class="avatar" style="width:30px;height:30px;border:0">${dogFace(d)}</span> ${esc(d.name)} ${badge('b-' + d.size, SIZE[d.size])}</label>`).join('')}</div>
      <label>시작 시간<input type="datetime-local" name="startAt" value="${local(def)}" min="${local(new Date())}" required></label>
      <label>산책 시간</label>
      <div class="choice">${cfg.durations.map((m, i) => `<label><input type="radio" name="duration" value="${m}" ${i === 0 ? 'checked' : ''}> ${m}분</label>`).join('')}</div>
      <label>만나는 장소<input name="place" maxlength="60" placeholder="예: 망원한강공원 2번 출입구" required></label>
      <label>메모 <span class="muted small">(선택)</span><textarea name="memo" maxlength="300" placeholder="반려견 성격, 주의할 점 등"></textarea></label>
      <div class="preview" id="preview"></div>
      <p class="error" id="err"></p>
      <button class="btn primary block" style="margin-top:8px">산책 부탁 올리기</button>
    </form></div>`;
  const f = document.getElementById('f');
  const preview = () => {
    const sizes = [...f.querySelectorAll('input[name=dog]:checked')].map(x => x.dataset.size);
    const minutes = Number(f.querySelector('input[name=duration]:checked').value);
    // 화면의 금액은 미리보기일 뿐이며, 실제 금액은 서버가 다시 계산합니다.
    const cost = sizes.reduce((s, z) => s + cfg.costPer30Min[z] * minutes / 30, 0);
    const fee = cost * cfg.feePercent / 100;
    const lack = cost > state.me.points;
    document.getElementById('preview').innerHTML = sizes.length
      ? `필요한 발자국 <span class="cost">${paw(cost)}</span> <span class="muted small">(산책러 적립 ${paw(cost - fee)} + 수수료 ${paw(fee)})</span><br>
         <span class="small ${lack ? 'minus' : 'muted'}">보유 ${paw(state.me.points)}${lack ? ` · ${paw(cost - state.me.points)} 부족 → <a href="#/charge">충전하기</a>` : ''}</span>`
      : '<span class="muted">반려견을 선택하면 예상 발자국이 표시돼요.</span>';
  };
  f.oninput = preview; preview();
  f.onsubmit = e => { e.preventDefault(); act(f.querySelector('button'), async () => {
    const err = document.getElementById('err'); err.textContent = '';
    try {
      const dogIds = [...f.querySelectorAll('input[name=dog]:checked')].map(x => Number(x.value));
      const r = await api('/api/requests', { method: 'POST', body: {
        dogIds, startAt: new Date(f.startAt.value).toISOString(),
        durationMin: Number(f.querySelector('input[name=duration]:checked').value),
        place: f.place.value, memo: f.memo.value } });
      await refreshMe(); renderNav(); toast(`산책 부탁을 올렸어요! ${paw(r.cost)}을 걸어뒀어요.`); location.hash = `#/requests/${r.id}`;
    } catch (ex) { err.textContent = ex.message; }
  }); };
};

// 발자국 내역: 이번 달 요약 + 월별로 묶은 표
function ledgerPane(ledger) {
  if (!ledger.length) return '<p class="empty">아직 발자국 내역이 없어요.</p>';
  const ym = iso => { const d = new Date(iso); return `${d.getFullYear()}년 ${d.getMonth() + 1}월`; };
  const thisMonth = ym(new Date().toISOString());
  const sum = (rows, test) => rows.filter(test).reduce((a, l) => a + l.amount, 0);
  const cur = ledger.filter(l => ym(l.createdAt) === thisMonth);
  const earned = sum(cur, l => l.type === 'REWARD'), charged = sum(cur, l => l.type === 'PURCHASE' || l.type === 'SIGNUP');
  const net = sum(cur, l => l.type === 'HOLD' || l.type === 'REFUND');   // 걸어둔 것 − 돌려받은 것
  const summary = `<div class="ledger-sum" aria-label="${thisMonth} 요약">
    <div><span>${thisMonth} 산책 적립·보상</span><b class="plus">+${n(earned)}</b></div>
    <div><span>충전·가입 보너스</span><b>+${n(charged)}</b></div>
    <div><span>산책 부탁에 쓴 발자국</span><b class="minus">${n(net)}</b></div></div>`;
  const months = [...new Set(ledger.map(l => ym(l.createdAt)))];
  return summary + months.map(m => `<h3 class="month">${m}</h3><table><tr><th>일시</th><th>내용</th><th class="num">변동</th><th class="num">잔액</th></tr>${
    ledger.filter(l => ym(l.createdAt) === m).map(l => `<tr>
      <td class="small">${esc(fmt(l.createdAt))}</td><td>${l.type === 'REWARD' && l.requestStatus === 'CANCELLED' ? '취소 보상' : l.type === 'FEE' && l.requestStatus === 'CANCELLED' ? '취소 수수료' : LEDGER[l.type]}${l.requestId ? ` <a class="small muted" href="#/requests/${l.requestId}">#${l.requestId}</a>` : ''}</td>
      <td class="num ${l.amount > 0 ? 'plus' : 'minus'}">${l.amount > 0 ? '+' : ''}${n(l.amount)}</td><td class="num">${n(l.balanceAfter)}</td></tr>`).join('')}</table>`).join('');
}

views.me = async () => {
  const [reqs, apps, walks, ledger] = await Promise.all([api('/api/me/requests'), api('/api/me/applications'), api('/api/me/walks'), api('/api/me/ledger')]);
  await refreshMe(); renderNav();
  const tab = sessionStorage.getItem('meTab') || 'reqs';
  const reqRow = r => `<tr><td><a href="#/requests/${r.id}">${esc(fmt(r.startAt))}</a></td><td>${r.dogs.map(d => esc(d.name)).join(', ')}</td>
    <td>${badge('s-' + r.status, REQ_STATUS[r.status])}</td><td>${esc(r.walkerName || '-')}</td><td class="num">${paw(r.cost)}</td></tr>`;
  const panes = {
    reqs: reqs.length ? `<table><tr><th>시간</th><th>반려견</th><th>상태</th><th>산책러</th><th class="num">걸어둔 발자국</th></tr>${reqs.map(reqRow).join('')}</table>` : '<p class="empty">아직 부탁한 산책이 없어요.</p>',
    apps: apps.length ? `<table><tr><th>시간</th><th>보호자</th><th>장소</th><th>지원</th><th class="num">적립</th></tr>${apps.map(a => `<tr>
      <td><a href="#/requests/${a.requestId}">${esc(fmt(a.startAt))}</a></td><td>${esc(a.ownerName)}</td><td>${esc(a.place)}</td>
      <td>${badge('s-' + a.status, APP_STATUS[a.status])}</td><td class="num">${paw(a.reward)}</td></tr>`).join('')}</table>` : '<p class="empty">아직 지원한 산책이 없어요.</p>',
    walks: walks.length ? `<table><tr><th>시간</th><th>보호자</th><th>반려견</th><th>상태</th><th class="num">적립</th></tr>${walks.map(r => `<tr>
      <td><a href="#/requests/${r.id}">${esc(fmt(r.startAt))}</a></td><td>${esc(r.ownerName)}</td><td>${r.dogs.map(d => esc(d.name)).join(', ')}</td>
      <td>${badge('s-' + r.status, REQ_STATUS[r.status])}</td><td class="num reward">${paw(r.reward)}</td></tr>`).join('')}</table>` : '<p class="empty">매칭된 산책이 없어요.</p>',
    ledger: ledgerPane(ledger)
  };
  const names = { reqs: `내가 부탁한 산책 (${reqs.length})`, apps: `내가 지원한 산책 (${apps.length})`, walks: `내가 맡은 산책 (${walks.length})`, ledger: '발자국 내역' };
  $view.innerHTML = `<h1>${esc(state.me.name)}님의 활동</h1><p class="sub">보유 발자국 <b class="cost">${paw(state.me.points)}</b> · <a href="#/charge">충전하기</a></p>
    ${state.me.phone ? '' : '<div class="notice yellow">비상 연락처가 아직 없어요. 아래에서 등록하면 매칭된 상대가 급할 때 연락할 수 있어요.</div>'}
    <div class="tabs">${Object.keys(names).map(k => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${names[k]}</button>`).join('')}</div>
    <p class="small muted" style="margin:-4px 0 12px">${{ reqs: '내 반려견 산책을 이웃에게 부탁한 내역이에요. (보호자)', apps: '다른 보호자의 부탁에 손을 든 내역이에요. 수락 대기 중이거나 탈락한 것도 보여요. (산책러)', walks: '지원해서 수락된, 내가 실제로 맡은 산책이에요.', ledger: '발자국이 들어오고 나간 기록이에요.' }[tab]}</p>
    <div class="card">${panes[tab]}</div>
    <div class="grid" style="margin-top:30px">
      <form class="card" id="pf"><h3>비상 연락처</h3><div class="muted small">현재: ${state.me.phone ? esc(fmtPhone(state.me.phone)) : '등록 안 됨'}</div>
        ${phoneField(state.me.phone)}<p class="error" id="perr"></p><button class="btn dark">연락처 저장</button></form>
      <form class="card" id="rf"><h3>내 동네</h3><div class="muted small">현재: ${esc(state.me.region.sido)} ${place(state.me.region)} · 이미 올린 요청의 동네는 바뀌지 않아요.</div>
        ${regionFields(state.me.region)}<p class="error" id="rerr"></p><button class="btn dark">동네 변경</button></form>
    </div>`;
  const rf = document.getElementById('rf'); bindRegion(rf);
  rf.onsubmit = e => { e.preventDefault(); act(rf.querySelector('button'), async () => {
    try { state.me = await api('/api/me/region', { method: 'PUT', body: readRegion(rf) }); renderNav(); toast('동네를 바꿨어요.'); views.me(); }
    catch (ex) { document.getElementById('rerr').textContent = ex.message; }
  }); };
  const pf = document.getElementById('pf');
  pf.onsubmit = e => { e.preventDefault(); act(pf.querySelector('button'), async () => {
    try { state.me = await api('/api/me/phone', { method: 'PUT', body: { phone: pf.phone.value } }); toast('비상 연락처를 저장했어요.'); views.me(); }
    catch (ex) { document.getElementById('perr').textContent = ex.message; }
  }); };
  $view.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { sessionStorage.setItem('meTab', b.dataset.tab); views.me(); });
};

views.dogs = async () => {
  const [dogs, breeds] = await Promise.all([api('/api/dogs'), api('/api/breeds')]);
  const editing = Number(sessionStorage.getItem('editDog')) || null;
  const cur = dogs.find(d => d.id === editing);
  const groups = ['SMALL', 'MEDIUM', 'LARGE'].map(s => `<optgroup label="${SIZE[s]}">${breeds.filter(b => b.size === s)
    .map(b => `<option value="${b.id}" ${cur?.breedId === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</optgroup>`).join('');
  const c = state.config.costPer30Min;
  $view.innerHTML = `<h1>내 반려견</h1><p class="sub">견종을 고르면 크기가 자동으로 정해지고, 크기에 따라 30분 산책 발자국이 달라져요.
    ${badge('b-SMALL', '소형견')} ${paw(c.SMALL)} · ${badge('b-MEDIUM', '중형견')} ${paw(c.MEDIUM)} · ${badge('b-LARGE', '대형견')} ${paw(c.LARGE)}</p>
    ${dogs.length ? `<div class="grid">${dogs.map(d => `<div class="card feed-card">
      <div class="fc-media">${dogFace(d)}</div>
      <div class="fc-body"><div class="row between"><span class="fc-title" style="margin:0">${esc(d.name)}</span>${badge('b-' + d.size, SIZE[d.size])}</div>
      <div class="muted small">${esc(d.breedName)}</div>${d.note ? `<div class="small" style="margin-top:6px">${esc(d.note)}</div>` : ''}
      ${d.photoV ? '' : '<div class="hint">사진을 올리면 산책 부탁 카드에 사진이 나와요.</div>'}
      <div class="row" style="margin-top:12px"><button class="btn sm" data-edit="${d.id}">수정</button><button class="btn sm danger" data-del="${d.id}">삭제</button></div></div></div>`).join('')}</div>`
      : '<div class="card empty">아직 등록한 반려견이 없어요.</div>'}
    <h2 style="margin:34px 0 12px">${cur ? `${esc(cur.name)} 수정` : '반려견 등록'}</h2>
    <form class="form card" id="f">
      <label style="margin-top:0">사진 <span class="muted small">(선택 · 정사각형으로 잘려서 저장돼요)</span></label>
      <div class="photo-pick">
        <div class="photo-preview" id="pv">${cur?.photoV ? `<img src="${photoUrl(cur)}" alt="">` : '사진 없음'}</div>
        <div><div class="row"><label class="btn sm" for="photo" style="margin:0">사진 고르기</label>
          <button type="button" class="btn sm danger" id="rmPhoto" ${cur?.photoV ? '' : 'hidden'}>사진 빼기</button></div>
          <input type="file" id="photo" accept="image/jpeg,image/png,image/webp,image/*" hidden>
          <div class="small muted" id="photoMsg" style="margin-top:6px">JPG · PNG · WEBP</div></div>
      </div>
      <label>이름<input name="name" maxlength="20" value="${esc(cur?.name)}" required></label>
      <label>견종<select name="breed">${groups}<option value="etc" ${cur && !cur.breedId ? 'selected' : ''}>기타 (직접 입력)</option></select></label>
      <div id="etc" hidden>
        <label>견종 이름<input name="breedName" maxlength="20" value="${esc(cur && !cur.breedId ? cur.breedName : '')}" placeholder="예: 믹스견"></label>
        <label>크기</label><div class="choice">${['SMALL', 'MEDIUM', 'LARGE'].map(s => `<label><input type="radio" name="size" value="${s}" ${cur?.size === s ? 'checked' : ''}> ${SIZE[s]}</label>`).join('')}</div>
      </div>
      <label>특이사항 <span class="muted small">(선택)</span><textarea name="note" maxlength="200">${esc(cur?.note)}</textarea></label>
      <p class="error" id="err"></p>
      <div class="row"><button class="btn primary">${cur ? '저장' : '등록'}</button>${cur ? '<button type="button" class="btn" id="cancelEdit">취소</button>' : ''}</div>
    </form>`;
  const f = document.getElementById('f');
  // photo: undefined = 그대로, null = 사진 빼기, 문자열 = 새 사진
  let photo;
  const pv = document.getElementById('pv'), rm = document.getElementById('rmPhoto'), msg = document.getElementById('photoMsg');
  document.getElementById('photo').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    msg.textContent = '사진을 줄이는 중…';
    try { photo = await shrinkPhoto(file); pv.innerHTML = `<img src="${photo}" alt="">`; rm.hidden = false; msg.textContent = `준비 완료 (${Math.round(photo.length * 0.75 / 1024)}KB)`; }
    catch (ex) { msg.textContent = ex.message; toast(ex.message, true); }
    e.target.value = '';
  };
  rm.onclick = () => { photo = cur?.photoV ? null : undefined; pv.innerHTML = '사진 없음'; rm.hidden = true; msg.textContent = 'JPG · PNG · WEBP'; };
  const toggle = () => { document.getElementById('etc').hidden = f.breed.value !== 'etc'; };
  f.breed.onchange = toggle; toggle();
  const cancelEdit = document.getElementById('cancelEdit');
  if (cancelEdit) cancelEdit.onclick = () => { sessionStorage.removeItem('editDog'); views.dogs(); };
  $view.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { sessionStorage.setItem('editDog', b.dataset.edit); views.dogs().then(() => document.getElementById('f').scrollIntoView({ behavior: 'smooth' })); });
  $view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => act(b, async () => {
    if (!confirm('이 반려견을 삭제할까요? (과거 산책 기록은 남아요)')) return;
    await api(`/api/dogs/${b.dataset.del}`, { method: 'DELETE' }); toast('삭제했어요.'); views.dogs();
  }));
  f.onsubmit = e => { e.preventDefault(); act(f.querySelector('button.primary'), async () => {
    const etc = f.breed.value === 'etc';
    const body = { name: f.name.value, note: f.note.value, ...(photo !== undefined ? { photo } : {}), ...(etc
      ? { breedName: f.breedName.value || '기타', size: f.querySelector('input[name=size]:checked')?.value }
      : { breedId: Number(f.breed.value) }) };
    try {
      await api(cur ? `/api/dogs/${cur.id}` : '/api/dogs', { method: cur ? 'PUT' : 'POST', body });
      sessionStorage.removeItem('editDog'); toast(cur ? '수정했어요.' : '등록했어요!'); views.dogs();
    } catch (ex) { document.getElementById('err').textContent = ex.message; }
  }); };
};

// ---------- 커뮤니티 ----------
views.community = async (cat) => {
  const me = state.me;
  const scope = me ? (sessionStorage.getItem('postScope') || 'all') : 'all';
  const sort = sessionStorage.getItem('postSort') || (cat === 'ROUTE' ? 'likes' : 'new');
  const search = sessionStorage.getItem('postQ') || '';
  const q = new URLSearchParams({ ...(cat ? { category: cat } : {}), scope, sort, ...(search ? { q: search } : {}) });
  const list = await api(`/api/posts?${q}`);
  const isRoute = cat === 'ROUTE';
  const title = isRoute ? (scope === 'sigungu' ? `${esc(me.region.sigungu)} 추천 산책로` : '추천 산책로') : cat ? CAT[cat] : '커뮤니티';
  const desc = { ROUTE: '이웃들이 직접 걸어보고 추천하는 산책 코스예요. 그늘, 음수대, 난이도를 확인하고 걸어보세요.',
    BOAST: '산책 다녀온 우리 아이를 자랑해 주세요.', FREE: '산책 준비물, 훈련, 동네 정보까지 무엇이든 물어보세요.' }[cat] || '강아지 키우는 이웃들의 이야기 공간이에요.';
  const tabs = `<div class="cat-tabs">${[['', '전체'], ['ROUTE', CAT.ROUTE], ['BOAST', CAT.BOAST], ['FREE', CAT.FREE]]
    .map(([k, v]) => `<a href="#/community${k ? '/' + k : ''}" class="${(cat || '') === k ? 'on' : ''}">${v}</a>`).join('')}</div>`;
  const tools = `<div class="toolbar"><div class="row">
      ${me ? `<div class="seg">${[['all', '전국'], ['sigungu', `우리 구 (${esc(me.region.sigungu)})`]].map(([k, v]) => `<button data-pscope="${k}" class="${k === scope ? 'on' : ''}">${v}</button>`).join('')}</div>` : ''}
      <form class="search" id="sf" role="search"><input name="q" type="search" maxlength="30" placeholder="제목·내용·장소 검색" value="${esc(search)}" aria-label="커뮤니티 글 검색"><button class="btn sm dark">검색</button></form>
      <div class="seg">${[['new', '최신순'], ['likes', '추천순']].map(([k, v]) => `<button data-sort="${k}" class="${k === sort ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <a class="btn primary" href="${me ? `#/write${cat ? '/' + cat : ''}` : '#/login'}">${isRoute ? '산책로 추천하기' : '글쓰기'}</a></div>`;
  $view.innerHTML = `<div class="section-head" style="margin-bottom:18px"><div><h1>${title}</h1><p>${desc}</p></div></div>${tabs}${tools}
    ${search ? `<p class="search-note">'<b>${esc(search)}</b>' 검색 결과 ${list.length}건 <button class="btn sm" id="sclear">검색 지우기</button></p>` : ''}
    ${list.length ? (isRoute ? `<div class="grid">${list.map((p, i) => postCard(p, { rank: sort === 'likes' && i < 3 ? i + 1 : 0 })).join('')}</div>`
      : `<div class="masonry">${list.map(p => postCard(p)).join('')}</div>`)
      : `<div class="card empty">${search ? '검색 결과가 없어요. 다른 낱말로 찾아보세요.' : scope === 'sigungu' ? '우리 구에는 아직 글이 없어요. 전국으로 넓혀 보세요.' : '아직 글이 없어요. 첫 글을 남겨 주세요!'}</div>`}`;
  $view.querySelectorAll('[data-pscope]').forEach(b => b.onclick = () => { sessionStorage.setItem('postScope', b.dataset.pscope); views.community(cat); });
  $view.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { sessionStorage.setItem('postSort', b.dataset.sort); views.community(cat); });
  document.getElementById('sf').onsubmit = e => { e.preventDefault(); sessionStorage.setItem('postQ', e.target.q.value.trim()); views.community(cat); };
  const sc = document.getElementById('sclear');
  if (sc) sc.onclick = () => { sessionStorage.removeItem('postQ'); views.community(cat); };
};

const REPORT_REASON = { SPAM: '광고·도배', ABUSE: '욕설·비방', PRIVACY: '개인정보 노출', ETC: '기타' };
const MOD_ACTION = { AUTO_HIDE: '신고가 쌓여 자동으로 숨겨졌어요', HIDE: '관리자가 숨김 처리했어요', RESTORE: '관리자가 검토 후 다시 공개했어요' };

// 숨김 안내(작성자·관리자), 신고 폼(다른 사용자), 신고 내역과 처리 버튼(관리자)
function moderationBlock(p, me, mine, admin) {
  const m = p.moderation;
  const notice = p.isHidden
    ? `<div class="notice warn" role="note"><b>숨김 처리된 글이에요.</b> 다른 이웃에게는 보이지 않고 댓글·추천·수정도 막혀 있어요.
        ${m ? `<div class="small">${MOD_ACTION[m.action]}${m.adminName ? ` (${esc(m.adminName)})` : ''} · ${ago(m.createdAt)}${m.note ? ` — ${esc(m.note)}` : ''}</div>` : ''}</div>`
    : m?.action === 'RESTORE' && (mine || admin) ? `<div class="notice small">${MOD_ACTION.RESTORE} · ${ago(m.createdAt)}</div>` : '';
  const reportForm = me && !mine && !admin && !p.reportedByMe ? `<form id="rf" class="report-form" hidden>
      <b>이 글을 신고하는 이유</b>
      <div class="report-reasons">${Object.entries(REPORT_REASON).map(([k, v], i) => `<label><input type="radio" name="reason" value="${k}" ${i ? '' : 'checked'}> ${v}</label>`).join('')}</div>
      <textarea name="detail" maxlength="200" rows="2" placeholder="자세한 내용 (기타는 필수, 200자 이하)"></textarea>
      <p class="muted small">신고가 3건 쌓이면 관리자가 확인하기 전까지 글이 숨겨져요. 한 글에 한 번만 신고할 수 있어요.</p>
      <div class="row"><button class="btn sm danger">신고하기</button><button type="button" class="btn sm" id="rcancel">취소</button></div></form>` : '';
  const reports = admin && p.reports?.length ? `<div class="card report-admin"><b>신고 내역 ${p.reports.length}건</b>
      <ul>${p.reports.map(r => `<li><span class="pill">${REPORT_REASON[r.reason]}</span> ${esc(r.reporterName)} <span class="muted small">${ago(r.createdAt)} · ${{ PENDING: '검토 대기', ACCEPTED: '인정', REJECTED: '기각' }[r.status]}</span>${r.detail ? `<div class="small">${esc(r.detail)}</div>` : ''}</li>`).join('')}</ul>
      <form id="mf" class="row"><input name="note" maxlength="200" placeholder="처리 메모 (선택)" style="flex:1">
        ${p.isHidden ? '' : '<button class="btn sm danger" data-act="HIDE">숨기기</button>'}${p.isHidden ? '<button class="btn sm" data-act="RESTORE">다시 공개</button>' : p.reports.some(r => r.status === 'PENDING') ? '<button class="btn sm" data-act="RESTORE">문제없음</button>' : ''}</form></div>` : '';
  return { notice, reportForm, reports };
}

views.post = async (id) => {
  const p = await api(`/api/posts/${id}`);
  const me = state.me;
  const mine = me && p.authorId === me.id, admin = me?.role === 'ADMIN';
  const mod = moderationBlock(p, me, mine, admin);
  const reportBtn = !me || mine || admin ? '' : p.reportedByMe ? '<span class="btn sm" style="cursor:default" title="이미 신고한 글">신고함</span>'
    : '<button class="btn sm" id="report" aria-controls="rf" aria-expanded="false">신고</button>';
  const media = p.photoV ? `<img class="post-photo" src="${postPhotoUrl(p)}" alt="">` : p.category === 'ROUTE' ? `<div class="post-art">${routeArt(p.id)}</div>` : '';
  const likeBtn = !me ? `<a class="btn like-btn" href="#/login">♥ 추천 ${p.likeCount}</a>`
    : mine || p.isHidden ? `<span class="btn like-btn" style="cursor:default">♥ 추천 ${p.likeCount}</span>`
    : `<button class="btn like-btn ${p.likedByMe ? 'on' : ''}" id="like">♥ 추천 ${p.likeCount}</button>`;
  $view.innerHTML = `<div class="narrow"><a href="#/community/${p.category}" class="back">← ${CAT[p.category]}</a>
    <span class="pill pill-yellow">${CAT[p.category]}</span>
    <h1 style="margin-top:10px">${esc(p.title)}</h1>${mod.notice}
    <div class="row muted small">${initial(p.authorName)}<b style="color:var(--ink)">${esc(p.authorName)}</b> · ${esc(p.sigungu)} ${esc(p.dong)} · ${ago(p.createdAt)}${p.updatedAt !== p.createdAt ? ' (수정됨)' : ''}</div>
    ${media}
    ${p.category === 'ROUTE' ? `<div class="route-stats"><div><span class="muted small">출발 지점</span><b>${esc(p.routePlace)}</b></div>
      <div><span class="muted small">소요 시간</span><b>약 ${p.routeMinutes}분</b></div><div><span class="muted small">난이도</span><b>${badge('lv-' + p.routeLevel, LEVEL[p.routeLevel])}</b></div></div>` : ''}
    <div class="post-body">${esc(p.body)}</div>
    <div class="row between" style="padding-bottom:18px;border-bottom:1px solid var(--line)">${likeBtn}
      <div class="row">${reportBtn}${mine && !p.isHidden ? `<a class="btn sm" href="#/posts/${p.id}/edit">수정</a>` : ''}${mine || admin ? '<button class="btn sm danger" id="del">삭제</button>' : ''}</div></div>
    ${mod.reportForm}${mod.reports}
    <h2 style="margin:26px 0 6px">댓글 <span class="count">${p.comments.length}</span></h2>
    <ul class="comments">${p.comments.map(c => `<li>${initial(c.authorName)}<div style="flex:1"><b>${esc(c.authorName)}</b> <span class="muted small">${ago(c.createdAt)}</span>
      <div style="white-space:pre-wrap">${esc(c.body)}</div></div>${me && (c.authorId === me.id || admin) ? `<button class="btn sm" data-cdel="${c.id}">삭제</button>` : ''}</li>`).join('') || '<li class="muted">첫 댓글을 남겨 주세요.</li>'}</ul>
    ${p.isHidden ? '' : me ? `<form id="cf" class="row" style="margin-top:14px;flex-wrap:nowrap"><input name="body" maxlength="500" placeholder="댓글을 남겨 주세요" required><button class="btn dark">등록</button></form>`
      : '<p class="muted small"><a href="#/login">로그인</a>하면 댓글을 남길 수 있어요.</p>'}</div>`;

  const likeEl = document.getElementById('like');
  if (likeEl) likeEl.onclick = () => act(likeEl, async () => {
    const r = await api(`/api/posts/${id}/like`, { method: p.likedByMe ? 'DELETE' : 'POST', body: p.likedByMe ? undefined : {} });
    p.likedByMe = r.liked; p.likeCount = r.likeCount;
    likeEl.classList.toggle('on', r.liked); likeEl.textContent = `♥ 추천 ${r.likeCount}`;
  });
  const rBtn = document.getElementById('report'), rf = document.getElementById('rf');
  if (rBtn && rf) {
    const show = on => { rf.hidden = !on; rBtn.setAttribute('aria-expanded', on); if (on) rf.querySelector('input').focus(); };
    rBtn.onclick = () => show(rf.hidden);
    document.getElementById('rcancel').onclick = () => { show(false); rBtn.focus(); };
    rf.onsubmit = e => { e.preventDefault(); act(rf.querySelector('.danger'), async () => {
      const r = await api(`/api/posts/${id}/report`, { method: 'POST', body: { reason: rf.reason.value, detail: rf.detail.value } });
      if (r.hidden) { toast('신고했어요. 신고가 쌓여 관리자 확인 전까지 글이 숨겨졌어요.'); location.hash = `#/community/${p.category}`; }
      else { toast('신고했어요. 관리자가 확인할게요.'); await views.post(id); }
    }); };
  }
  const mf = document.getElementById('mf');
  if (mf) mf.querySelectorAll('[data-act]').forEach(b => b.onclick = e => { e.preventDefault(); act(b, async () => {
    const hide = b.dataset.act === 'HIDE';
    if (!confirm(hide ? '신고를 인정하고 이 글을 숨길까요?' : '신고를 기각하고 글을 공개 상태로 둘까요?')) return;
    await api(`/api/admin/posts/${id}/moderation`, { method: 'POST', body: { action: b.dataset.act, note: mf.note.value } });
    toast(hide ? '글을 숨겼어요.' : '신고를 기각하고 공개했어요.'); await views.post(id);
  }); });
  const del = document.getElementById('del');
  if (del) del.onclick = () => act(del, async () => {
    if (!confirm('이 글을 삭제할까요?')) return;
    await api(`/api/posts/${id}`, { method: 'DELETE' }); toast('글을 삭제했어요.'); location.hash = `#/community/${p.category}`;
  });
  const cf = document.getElementById('cf');
  if (cf) cf.onsubmit = e => { e.preventDefault(); act(cf.querySelector('button'), async () => {
    await api(`/api/posts/${id}/comments`, { method: 'POST', body: { body: cf.body.value } }); toast('댓글을 남겼어요.'); await views.post(id);
  }); };
  $view.querySelectorAll('[data-cdel]').forEach(b => b.onclick = () => act(b, async () => {
    if (!confirm('댓글을 삭제할까요?')) return;
    await api(`/api/comments/${b.dataset.cdel}`, { method: 'DELETE' }); toast('댓글을 삭제했어요.'); await views.post(id);
  }));
};

// 글쓰기·수정: #/write, #/write/ROUTE, #/posts/:id/edit
views.write = async (cat, editId) => {
  const cur = editId ? await api(`/api/posts/${editId}`) : null;
  if (cur && cur.authorId !== state.me.id) throw new Error('본인이 쓴 글만 수정할 수 있어요.');
  const category = cur?.category || cat || 'BOAST';
  $view.innerHTML = `<div class="narrow"><a href="${cur ? `#/posts/${cur.id}` : '#/community'}" class="back">← 돌아가기</a>
    <h1>${cur ? '글 수정' : category === 'ROUTE' ? '산책로 추천하기' : '글쓰기'}</h1>
    <p class="sub">글에는 내 동네(${esc(state.me.region.sigungu)} ${esc(state.me.region.dong)})가 함께 표시돼요.</p>
    <form class="card form wide" id="f">
      <label style="margin-top:0">게시판</label>
      <div class="choice">${Object.entries(CAT).map(([k, v]) => `<label><input type="radio" name="category" value="${k}" ${k === category ? 'checked' : ''}> ${v}</label>`).join('')}</div>
      <label>제목<input name="title" maxlength="60" value="${esc(cur?.title)}" placeholder="예: 망원한강공원 강변 코스" required></label>
      <div id="routeBox">
        <div class="route-row"><label>출발 지점<input name="routePlace" maxlength="60" value="${esc(cur?.routePlace)}" placeholder="예: 망원한강공원 2번 출입구"></label>
          <label>소요 시간 (분)<input name="routeMinutes" type="number" min="10" max="240" step="5" value="${cur?.routeMinutes ?? 30}"></label></div>
        <label>난이도</label><div class="choice">${Object.entries(LEVEL).map(([k, v]) => `<label><input type="radio" name="routeLevel" value="${k}" ${k === (cur?.routeLevel || 'EASY') ? 'checked' : ''}> ${v}</label>`).join('')}</div>
      </div>
      <label>내용<textarea name="body" maxlength="2000" style="min-height:160px" placeholder="그늘, 음수대, 사람 많은 시간대 같은 정보를 적어 주면 이웃에게 큰 도움이 돼요." required>${esc(cur?.body)}</textarea></label>
      <label>사진 <span class="muted small">(선택 · 1장)</span></label>
      <div class="photo-pick">
        <div class="photo-preview wide" id="pv">${cur?.photoV ? `<img src="${postPhotoUrl(cur)}" alt="">` : '사진 없음'}</div>
        <div><div class="row"><label class="btn sm" for="photo" style="margin:0">사진 고르기</label>
          <button type="button" class="btn sm danger" id="rmPhoto" ${cur?.photoV ? '' : 'hidden'}>사진 빼기</button></div>
          <input type="file" id="photo" accept="image/jpeg,image/png,image/webp,image/*" hidden>
          <div class="small muted" id="photoMsg" style="margin-top:6px">JPG · PNG · WEBP</div></div>
      </div>
      <p class="error" id="err"></p>
      <button class="btn primary block">${cur ? '저장' : '올리기'}</button>
    </form></div>`;
  const f = document.getElementById('f');
  const sel = () => f.querySelector('input[name=category]:checked').value;
  const toggle = () => { document.getElementById('routeBox').hidden = sel() !== 'ROUTE'; };
  f.querySelectorAll('input[name=category]').forEach(x => x.onchange = toggle); toggle();
  let photo; // undefined = 그대로, null = 빼기, 문자열 = 새 사진
  const pv = document.getElementById('pv'), rm = document.getElementById('rmPhoto'), msg = document.getElementById('photoMsg');
  document.getElementById('photo').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    msg.textContent = '사진을 줄이는 중…';
    try { photo = await shrinkPhoto(file, { square: false }); pv.innerHTML = `<img src="${photo}" alt="">`; rm.hidden = false; msg.textContent = `준비 완료 (${Math.round(photo.length * 0.75 / 1024)}KB)`; }
    catch (ex) { msg.textContent = ex.message; toast(ex.message, true); }
    e.target.value = '';
  };
  rm.onclick = () => { photo = cur?.photoV ? null : undefined; pv.innerHTML = '사진 없음'; rm.hidden = true; msg.textContent = 'JPG · PNG · WEBP'; };
  f.onsubmit = e => { e.preventDefault(); act(f.querySelector('button.primary'), async () => {
    const category = sel();
    const body = { category, title: f.title.value, body: f.body.value, ...(photo !== undefined ? { photo } : {}),
      ...(category === 'ROUTE' ? { routePlace: f.routePlace.value, routeMinutes: Number(f.routeMinutes.value), routeLevel: f.querySelector('input[name=routeLevel]:checked').value } : {}) };
    try {
      const p = await api(cur ? `/api/posts/${cur.id}` : '/api/posts', { method: cur ? 'PUT' : 'POST', body });
      toast(cur ? '수정했어요.' : '글을 올렸어요!'); location.hash = `#/posts/${p.id}`;
    } catch (ex) { document.getElementById('err').textContent = ex.message; }
  }); };
};

// 결제 요청 번호(Idempotency-Key). crypto.randomUUID는 HTTPS·localhost에서만 있어서
// HTTP 배포 주소에서도 동작하는 getRandomValues로 32자리 16진수를 만듭니다.
function newKey() {
  if (window.isSecureContext && crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}

views.charge = async () => {
  await refreshMe(); renderNav();
  const c = state.config.charge;
  // 결제 요청 번호: 같은 화면에서 버튼을 여러 번 눌러도 서버는 한 번만 충전합니다.
  let key = newKey();
  $view.innerHTML = `<div class="narrow" style="max-width:560px"><h1>발자국 충전</h1><p class="sub">보유 <b class="cost">${paw(state.me.points)}</b> · 최대 ${paw(c.balanceLimit)}까지 보유할 수 있어요.</p>
    <form class="card" id="f">
      <div class="notice small" style="margin-top:0">모의 결제입니다. 실제로 돈이 나가지 않아요. (1 발자국 = ${c.wonPerPoint}원)</div>
      <label>충전할 발자국 <span class="muted small">(${n(c.min)} 이상, ${n(c.step)} 단위, 1회 최대 ${n(c.maxPerOnce)})</span>
        <input name="amount" type="number" min="${c.min}" step="${c.step}" max="${c.maxPerOnce}" value="1000" required></label>
      <div class="row" style="margin-top:8px">${[100, 500, 1000, 5000].map(v => `<button type="button" class="btn sm" data-add="${v}">+${n(v)}</button>`).join('')}
        <button type="button" class="btn sm" data-add="0">초기화</button></div>
      <div class="preview" id="won"></div>
      <p class="error" id="err"></p>
      <button class="btn primary block" style="margin-top:8px">충전하기</button>
    </form></div>`;
  const f = document.getElementById('f');
  const show = () => { document.getElementById('won').innerHTML = `결제 금액 <b class="big">${n((Number(f.amount.value) || 0) * c.wonPerPoint)}원</b> → <b>${paw(Number(f.amount.value) || 0)}</b>`; };
  f.amount.oninput = () => { key = newKey(); show(); };
  $view.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    const add = Number(b.dataset.add); f.amount.value = add ? (Number(f.amount.value) || 0) + add : 0; key = newKey(); show();
  });
  show();
  f.onsubmit = e => { e.preventDefault(); act(f.querySelector('button.primary'), async () => {
    const err = document.getElementById('err'); err.textContent = '';
    try {
      const r = await api('/api/points/charge', { method: 'POST', body: { amount: Number(f.amount.value) }, headers: { 'Idempotency-Key': key } });
      toast(r.replayed ? '이미 처리된 결제예요. (중복 충전 안 됨)' : `${paw(r.purchase.amount)} 충전 완료!`);
      await views.charge();
    } catch (ex) { err.textContent = ex.message; }
  }); };
};

views.admin = async () => {
  const [s, purchases, reports] = await Promise.all([api('/api/admin/summary'), api('/api/admin/purchases'), api('/api/admin/reports')]);
  const c = s.conservation;
  $view.innerHTML = `<h1>관리자</h1><p class="sub">플랫폼 수수료와 발자국 흐름, 게시글 신고를 확인합니다.</p>
    <div class="grid">
      <div class="card"><div class="muted small">플랫폼 수수료 누적</div><div class="stat">${paw(s.feeTotal)}</div></div>
      <div class="card"><div class="muted small">충전 결제 (모의)</div><div class="stat">${n(s.purchaseKrw)}원</div><div class="muted small">${s.purchases}건</div></div>
      <div class="card"><div class="muted small">산책 요청 / 완료</div><div class="stat">${s.requests} / ${s.completed}</div><div class="muted small">회원 ${s.users}명</div></div>
    </div>
    <div class="card" style="margin-top:20px"><b>발자국 총량 점검</b>
      <div class="${c.ok ? 'notice' : 'notice warn'}">사용자 잔액 합 ${n(c.userPoints)} + 걸려 있는 발자국 ${n(c.held)} = <b>${n(c.userPoints + c.held)}</b>
        ${c.ok ? '=' : '≠'} 발행 총량(가입 보너스 + 충전) <b>${n(c.issued)}</b> ${c.ok ? '✅ 일치' : '⚠️ 불일치'}</div>
      <div class="small muted">잔액과 장부 합계가 다른 계정: ${s.ledgerMismatches.length ? s.ledgerMismatches.map(m => esc(m.username)).join(', ') : '없음 ✅'}</div>
    </div>
    <h2 style="margin:30px 0 12px">신고 검토 <span class="count">${reports.filter(r => r.pending).length}</span></h2>
    <p class="muted small" style="margin-top:-6px">검토 대기 신고가 있거나 숨김 상태인 글이에요. 글을 열어 신고 내역을 보고 숨기기·다시 공개를 고르세요.</p>
    <div class="card">${reports.length ? `<table><tr><th>글</th><th>작성자</th><th class="num">대기 / 전체 신고</th><th>상태</th><th>마지막 신고</th></tr>
      ${reports.map(r => `<tr><td><a href="#/posts/${r.id}">${esc(r.title)}</a> <span class="muted small">${CAT[r.category]}</span></td><td>${esc(r.authorName)}</td>
        <td class="num"><b>${r.pending}</b> / ${r.total}</td><td>${r.isHidden ? '<span class="pill pill-red">숨김</span>' : '<span class="pill">공개</span>'}</td>
        <td class="small">${r.lastReportedAt ? ago(r.lastReportedAt) : '-'}</td></tr>`).join('')}</table>` : '<p class="muted">검토할 신고가 없어요. ✅</p>'}</div>
    <h2 style="margin:30px 0 12px">최근 충전</h2><div class="card">${purchases.length ? `<table><tr><th>일시</th><th>회원</th><th class="num">발자국</th><th class="num">금액</th></tr>
      ${purchases.map(p => `<tr><td class="small">${esc(fmt(p.createdAt))}</td><td>${esc(p.name)} <span class="muted small">${esc(p.username)}</span></td><td class="num">${n(p.amount)}</td><td class="num">${n(p.priceKrw)}원</td></tr>`).join('')}</table>` : '<p class="muted">충전 내역이 없어요.</p>'}</div>`;
};

// ---------- 채팅 ----------
// 대화방 주소: #/chats/요청번호/산책러번호. 열려 있는 동안 3초마다 새 메시지를 확인합니다(웹소켓 대신 단순 폴링).
let roomTimer = null;
const chatHref = (rid, wid) => `#/chats/${rid}/${wid}`;
const hhmm = iso => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
const dayLabel = iso => new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });

views.chats = async () => {
  const rooms = await api('/api/chats');
  const me = state.me.id;
  $view.innerHTML = `<div class="narrow"><h1>채팅</h1><p class="sub">산책 부탁마다 보호자와 산책러가 1:1로 이야기해요. 궁금한 점은 지원하기 전에 물어봐도 좋아요.</p>
    ${rooms.length ? `<ul class="chat-rooms">${rooms.map(r => {
      const other = r.ownerId === me ? r.walkerName : r.ownerName;
      return `<li><a href="${chatHref(r.requestId, r.walkerId)}">${initial(other)}
        <div class="cr-main"><div class="row between"><b>${esc(other)} <span class="muted small">${r.ownerId === me ? '산책러' : '보호자'} · ${esc(r.dogNames || '')} 산책</span></b>
          <span class="muted small">${ago(r.lastAt)}</span></div>
          <div class="row between"><span class="cr-last">${esc(r.lastBody)}</span>${r.unread ? `<span class="nav-badge">${r.unread}</span>` : badge('s-' + r.status, REQ_STATUS[r.status])}</div></div></a></li>`;
    }).join('')}</ul>`
      : `<div class="card empty">아직 대화가 없어요. 산책 부탁 화면에서 <b>채팅하기</b>를 눌러 보호자에게 말을 걸어 보세요.</div>`}</div>`;
};

views.chat = async (rid, wid) => {
  let room = await api(`/api/requests/${rid}/chats/${wid}`);
  const meId = state.me.id, here = location.hash;
  const other = room.role === 'OWNER' ? room.walker.name : room.request.ownerName;
  const q = room.request;
  const renderLog = () => {
    let lastDay = '';
    return room.messages.map(m => {
      const day = dayLabel(m.createdAt), mine = m.senderId === meId;
      const sep = day !== lastDay ? `<li class="chat-day"><span>${day}</span></li>` : '';
      lastDay = day;
      return `${sep}<li class="bubble-row ${mine ? 'mine' : ''}"><div class="bubble">${esc(m.body)}</div>
        <span class="bubble-meta">${mine && m.readAt ? '<span class="read">읽음</span>' : ''}${hhmm(m.createdAt)}</span></li>`;
    }).join('') || `<li class="chat-empty muted">${room.role === 'WALKER' ? `${esc(other)}님에게 산책에 대해 궁금한 점을 물어보세요.<br>예) 강아지 성격, 리드줄 위치, 만나는 곳` : '아직 대화가 없어요.'}</li>`;
  };
  $view.innerHTML = `<div class="narrow chat-page"><a href="#/chats" class="back">← 채팅 목록</a>
    <h1 class="chat-title">${esc(other)} <span class="muted small">${room.role === 'OWNER' ? '산책러' : '보호자'}</span></h1>
    <a class="card chat-req" href="#/requests/${q.id}">${avatars(q.dogs, 'sm')}
      <div><b>${q.dogs.map(d => esc(d.name)).join(' & ')} 산책</b><div class="muted small">${esc(fmt(q.startAt))} · ${q.durationMin}분 · ${esc(q.dong)} ${esc(q.place)}</div></div>
      ${badge('s-' + q.status, REQ_STATUS[q.status])}</a>
    <ul class="chat-log" id="log" aria-live="polite" aria-label="대화 내용">${renderLog()}</ul>
    ${room.canSend ? `<form id="chatForm" class="chat-form"><label class="sr-only" for="chatInput">메시지</label>
        <textarea id="chatInput" name="body" rows="1" maxlength="500" placeholder="메시지 보내기" required></textarea><button class="btn primary">전송</button></form>
        <p class="muted small chat-tip">전화번호 같은 개인정보는 매칭된 뒤 상세 화면의 비상 연락처로 확인할 수 있어요.</p>`
      : `<div class="notice">${esc(room.closedReason)} 지난 대화는 계속 볼 수 있어요.</div>`}</div>`;

  const log = document.getElementById('log');
  const scrollDown = () => { log.scrollTop = log.scrollHeight; };
  scrollDown();
  const sig = () => room.messages.map(m => m.id + (m.readAt ? 'r' : '')).join(',');
  const refresh = async () => {
    const before = sig();
    room = await api(`/api/requests/${rid}/chats/${wid}`);
    if (location.hash !== here) return;
    if (sig() !== before) { const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60; log.innerHTML = renderLog(); if (atBottom) scrollDown(); updateUnread(); }
  };
  roomTimer = setInterval(() => { if (location.hash === here && !document.hidden) refresh().catch(() => {}); }, 3000);
  updateUnread();

  const form = document.getElementById('chatForm');
  if (!form) return;
  const input = form.body;
  // Enter = 전송, Shift+Enter = 줄바꿈 (한글 조합 중 Enter는 무시)
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; });
  form.onsubmit = e => { e.preventDefault(); if (!input.value.trim()) return; act(form.querySelector('button'), async () => {
    await api(`/api/requests/${rid}/chats/${wid}`, { method: 'POST', body: { body: input.value } });
    input.value = ''; input.style.height = 'auto';
    await refresh(); scrollDown(); input.focus();
  }); };
};

// 메뉴의 안 읽은 채팅 수: 로그인한 동안 20초마다 확인
async function updateUnread() {
  const el = document.getElementById('chatBadge');
  if (!el || !state.me) return;
  try { const { unread } = await api('/api/chats/unread'); el.textContent = unread > 99 ? '99+' : unread; el.hidden = !unread; } catch { /* 다음에 다시 확인 */ }
}
setInterval(() => { if (state.me && !document.hidden) updateUnread(); }, 20000);

// ---------- 라우터 ----------
const routes = [
  [/^#?\/?$/, views.home, false], [/^#\/login$/, views.login, false], [/^#\/signup$/, views.signup, false],
  [/^#\/requests\/(\d+)$/, views.detail, true], [/^#\/new$/, views.newRequest, true], [/^#\/me$/, views.me, true],
  [/^#\/dogs$/, views.dogs, true], [/^#\/charge$/, views.charge, true], [/^#\/admin$/, views.admin, true],
  [/^#\/community(?:\/(ROUTE|BOAST|FREE))?$/, views.community, false], [/^#\/posts\/(\d+)$/, views.post, false],
  [/^#\/chats$/, views.chats, true], [/^#\/chats\/(\d+)\/(\d+)$/, views.chat, true],
  [/^#\/write(?:\/(ROUTE|BOAST|FREE))?$/, views.write, true], [/^#\/posts\/(\d+)\/edit$/, id => views.write(null, id), true]
];
let moved = false; // 첫 로드에는 초점을 옮기지 않고, 이동할 때만 옮깁니다.
async function route() {
  const hash = location.hash || '#/';
  if (hash === '#walks' || hash === '#view') return; // 홈 안의 섹션 이동, 본문 건너뛰기
  clearInterval(roomTimer); // 대화방을 떠나면 새 메시지 확인을 멈춥니다.
  renderNav();
  for (const [re, view, needLogin] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    if (needLogin && !state.me) { toast('로그인이 필요해요.'); location.hash = '#/login'; return; }
    // 응답이 느릴 때만 자리표시를 보여 줍니다(빠르면 깜빡임 없이 바로 화면이 그려짐).
    const loading = setTimeout(() => { $view.innerHTML = skeleton(); }, 150);
    try { await view(...m.slice(1)); }
    catch (e) { $view.innerHTML = errorView(e); }
    finally { clearTimeout(loading); }
    window.scrollTo(0, 0);
    // 화면이 바뀌면 제목으로 초점을 옮겨, 화면 읽기 프로그램이 새 화면을 처음부터 읽게 합니다.
    const h1 = $view.querySelector('h1');
    if (h1 && moved) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
    return;
  }
  $view.innerHTML = errorView({ status: 404, message: '주소를 다시 확인해 주세요.' });
}

const skeleton = () => `<div class="sk-wrap" aria-busy="true" aria-label="불러오는 중">
  <div class="sk sk-title"></div><div class="sk sk-line"></div>
  <div class="grid">${'<div class="card sk-card"><div class="sk sk-media"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>'.repeat(3)}</div></div>`;

function errorView(e) {
  const title = { 404: '페이지를 찾을 수 없어요', 403: '볼 수 있는 권한이 없어요' }[e.status] || '화면을 불러오지 못했어요';
  return `<div class="narrow err-view"><div class="err-art">${dogArt(3, { bg: false })}</div>
    <h1>${title}</h1><p class="sub">${esc(e.message)}</p>
    <div class="row" style="justify-content:center"><a class="btn primary" href="#/">홈으로</a><button class="btn" data-reload>다시 시도</button></div></div>`;
}

(async () => {
  [state.config, state.regions] = await Promise.all([api('/api/config'), api('/api/regions')]);
  await refreshMe();
  window.addEventListener('hashchange', () => { moved = true; route(); });
  document.getElementById('skip').onclick = e => { e.preventDefault(); $view.focus(); };
  document.addEventListener('click', e => { if (e.target.closest('[data-reload]')) location.reload(); });
  route();
})();
