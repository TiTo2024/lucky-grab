/* =====================================================================
   LUCKY GRAB — 메인 디스플레이 (순수 Canvas 3D 렌더러)
   외부 라이브러리 없이 원근 투영 + 스프라이트로 입체 인형뽑기를 그립니다.
   ===================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- utils */
  const TAU = Math.PI * 2;
  const MIN_GIFT_STOCK = 5;
  const MAX_GIFT_STOCK = 6;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const rand = (a, b) => a + Math.random() * (b - a);
  const nowSec = () => performance.now() / 1000;

  function hexToRgb(hex) {
    let h = String(hex || '#888').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (Number.isNaN(n)) return { r: 136, g: 136, b: 136 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function mixHex(hex, target, t) {
    const a = hexToRgb(hex), b = hexToRgb(target);
    return `rgb(${Math.round(lerp(a.r, b.r, t))},${Math.round(lerp(a.g, b.g, t))},${Math.round(lerp(a.b, b.b, t))})`;
  }
  function rgba(hex, alpha) {
    const c = hexToRgb(hex);
    return `rgba(${c.r},${c.g},${c.b},${alpha})`;
  }

  /* ------------------------------------------------------------------ dom */
  const $ = (id) => document.getElementById(id);
  const scene = $('scene');
  const ctx = scene.getContext('2d');
  const fxCanvas = $('fx');
  const fxc = fxCanvas.getContext('2d');
  const elStatus = $('statusChip');
  const elDot = $('statusDot');
  const elStatusText = $('statusText');
  const elQueue = $('queueText');
  const elQrPanel = $('qrPanel');
  const elQr = $('qrCode');
  const elQrUrl = $('qrUrl');
  const elPrizeList = $('prizeList');
  const elBanner = $('banner');
  const elBannerPrize = $('bannerPrize');
  const elBannerPlayer = $('bannerPlayer');
  const elBannerGlow = $('bannerGlow');
  const elBrandSub = $('brandSub');
  const elKbHint = $('kbHint');

  /* ---------------------------------------------------------------- state */
  const DEFAULT_PRIZES = [
    { id: 'americano', name: 'Starbucks Americano', color: '#34d399', emoji: '☕', weight: 30, quantity: 8, remaining: 8 },
    { id: 'cu3000', name: '$3 Mobile Gift Card', color: '#a78bfa', emoji: '🎟️', weight: 25, quantity: 5, remaining: 5 },
    { id: 'baskin', name: 'Single Regular Ice Cream', color: '#f472b6', emoji: '🍦', weight: 20, quantity: 4, remaining: 4 },
    { id: 'chicken', name: 'Chicken Gift Card', color: '#f59e0b', emoji: '🍗', weight: 15, quantity: 2, remaining: 2 },
    { id: 'giftcard', name: '$10 Gift Card', color: '#fbbf24', emoji: '💳', weight: 7, quantity: 2, remaining: 2 },
    { id: 'airpods', name: 'AirPods Pro', color: '#38bdf8', emoji: '🎧', weight: 3, quantity: 1, remaining: 1 },
    { id: 'christmas-gift', name: 'Christmas Gift Box', color: '#dc2626', emoji: '🎁', kind: 'gift-box', weight: 10, quantity: 5, remaining: 5 }
  ];

  const DEFAULT_UI_SETTINGS = {
    fontScale: 100,
    titlePosition: 'top-center',
    qrPosition: 'right',
    qrSize: 100,
    qrVisible: true,
    theme: 'auto',     // 분위기 템플릿: auto = 이번 달 자동
    view: 'full',      // full = 기계 안쪽을 화면 가득 / machine = 기계 전체 모양
    skin: 'neon'       // 기계 템플릿: neon = 똑똑똑 네온 / concrete = 콘크리트 크리스마스
  };

  function loadLocalUiSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem('luckygrab:uiSettings') || '{}');
      // 예전 설정(크게 보기 이전)이면 QR을 아래 가운데로 옮김
      if (raw && raw.view === undefined) raw.qrPosition = 'bottom-center';
      return Object.assign({}, DEFAULT_UI_SETTINGS, raw || {});
    } catch (_) {
      return Object.assign({}, DEFAULT_UI_SETTINGS);
    }
  }

  const S = {
    connected: false,
    standalone: false,
    relayConnected: false,
    room: '',
    controllerCount: 0,
    phase: 'idle',
    activeLabel: null,
    queueLength: 0,
    players: [],
    prizes: [],
    config: null,
    lastPrize: null,
    qrExpanded: true,
    padVisible: false,   // 조작은 QR(휴대폰)로 — 🎮 버튼으로 켤 수 있음
    uiSettings: loadLocalUiSettings()
  };

  /* --------------------------------------------------------------- canvas */
  let W = 0, H = 0, DPR = 1;
  let bgGrad = null;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [scene, fxCanvas]) {
      c.width = Math.round(W * DPR);
      c.height = Math.round(H * DPR);
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    fxc.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (typeof fitBoxToScreen === 'function' && fitBoxToScreen() && typeof capsules !== 'undefined' && capsules.length && !anim) {
      buildPile();
      pourPile();
    }

    bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#0a0718');
    bgGrad.addColorStop(0.42, '#0e0a24');
    bgGrad.addColorStop(0.75, '#160f2e');
    bgGrad.addColorStop(1, '#07050f');

    layout.target = computeTargetRect();
    if (layout.cur.w <= 1) layout.cur = Object.assign({}, layout.target);
    fitCamera();
  }

  /* --------------------------------------------------------------- camera */
  const FOV = (42 * Math.PI) / 180;
  const cam = {
    dist: 11,
    pitch: 0.44,
    eye: [0, 6, 9],
    target: [0, 2.1, 0],
    basis: { f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] },
    fpx: 800,
    cx: 0,
    cy: 0
  };

  const layout = {
    target: { x: 0, y: 0, w: 1, h: 1 },
    cur: { x: 0, y: 0, w: 1, h: 1 }
  };

  function computeTargetRect() {
    if (((S.uiSettings || {}).view !== 'machine')) {
      // 크게 보기: 기계 안쪽이 화면을 거의 꽉 채움 (아래 경품 줄만 남김)
      return { x: 0, y: 0, w: W, h: H };
    }
    const portrait = W / H < 0.95;
    if (portrait) {
      return { x: W * 0.04, y: H * 0.125, w: W * 0.92, h: H * 0.635 };
    }
    const u = S.uiSettings || DEFAULT_UI_SETTINGS;
    const qrSide = S.qrExpanded && u.qrVisible !== false && u.qrPosition === 'right';
    return {
      x: W * (qrSide ? 0.028 : 0.09),
      y: H * 0.105,
      w: W * (qrSide ? 0.705 : 0.815),
      h: H * 0.775
    };
  }

  // 실제로 보이는 윤곽(앞면 기준)에 가깝게 잡아 화면을 꽉 채웁니다.
  const FIT_POINTS = [];
  for (const x of [-3.36, 3.36]) {
    FIT_POINTS.push([x, 5.54, 2.03]);   // 간판 위
    FIT_POINTS.push([x, 4.18, -2.05]);  // 유리 상자 위(뒤)
    FIT_POINTS.push([x, -1.02, 2.3]);   // 받침 아래(앞)
    FIT_POINTS.push([x, -1.02, -2.26]); // 받침 아래(뒤)
  }

  function setBasis(dist) {
    const full = ((S.uiSettings || {}).view !== 'machine');
    cam.pitch = full ? 0.035 : (W / H < 0.95 ? 0.40 : 0.455);   // 크게 보기는 정면에서 보는 모양
    const ty = full ? 1.9 : 2.05;
    cam.eye = [0, ty + Math.sin(cam.pitch) * dist, Math.cos(cam.pitch) * dist];
    cam.target = [0, ty, 0];
    const f = norm(sub(cam.target, cam.eye));
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    cam.basis = { f, r, u };
    cam.fpx = H / 2 / Math.tan(FOV / 2);
  }

  function project(p) {
    const dx = p[0] - cam.eye[0];
    const dy = p[1] - cam.eye[1];
    const dz = p[2] - cam.eye[2];
    const b = cam.basis;
    const zc = dx * b.f[0] + dy * b.f[1] + dz * b.f[2];
    if (zc < 0.25) return null;
    const xc = dx * b.r[0] + dy * b.r[1] + dz * b.r[2];
    const yc = dx * b.u[0] + dy * b.u[1] + dz * b.u[2];
    const s = cam.fpx / zc;
    return { x: cam.cx + xc * s, y: cam.cy - yc * s, s, z: zc };
  }

  // 크게 보기: 유리 앞면(안쪽 공간)만 맞춤
  const FIT_FULL = [];
  function updateFitFull() {
    FIT_FULL.length = 0;
    for (const x of [-BOX.hx, BOX.hx]) {
      FIT_FULL.push([x, -0.02, BOX.hz]);
      FIT_FULL.push([x, BOX.top - 0.45, BOX.hz]);   // 천장은 화면 밖으로 (줄만 보이게)
    }
  }
  // 크게 보기: 화면 가로·세로 비율에 맞춰 기계 상자 폭을 늘려 화면을 꽉 채움
  let lastHx = 3.0;
  function fitBoxToScreen() {
    const full = ((S.uiSettings || {}).view !== 'machine');
    let hx = 3.0;
    if (full && W && H) {
      // 앞유리 높이(바닥~천장)와 화면 비율로 필요한 폭 계산 (원근 때문에 약간 덜 넓게)
      hx = clamp((BOX.top - 0.4) * (W / H) / 2 * 0.97, 3.0, 5.2);
    }
    if (Math.abs(hx - lastHx) < 0.02 && FIT_FULL.length) return false;
    lastHx = hx;
    BOX.hx = hx;
    PILE.spanX = 2 * hx - 1.4;
    CHUTE.x1 = hx - 0.28;
    CHUTE.x0 = CHUTE.x1 - 1.0;
    CHUTE_C[0] = (CHUTE.x0 + CHUTE.x1) / 2;
    updateFitFull();
    return true;
  }
  function measure() {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of (((S.uiSettings || {}).view !== 'machine') ? FIT_FULL : FIT_POINTS)) {
      const q = project(p);
      if (!q) continue;
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  }

  function fitCamera() {
    const r = layout.cur;
    let dist = cam.dist;
    for (let i = 0; i < 5; i++) {
      setBasis(dist);
      cam.cx = 0; cam.cy = 0;
      const b = measure();
      const s = Math.min(r.w / Math.max(1, b.w), r.h / Math.max(1, b.h));
      dist = dist / clamp(s, 0.05, 4);
    }
    setBasis(dist);
    cam.cx = 0; cam.cy = 0;
    const b = measure();
    cam.cx = r.x + r.w / 2 - b.cx;
    cam.cy = r.y + r.h / 2 - b.cy;
    cam.dist = dist;
  }

  /* -------------------------------------------------------------- vectors */
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  /* -------------------------------------------------------------- geometry */
  const BOX = { hx: 3.0, hz: 1.98, top: 4.15 };
  const BASE = { x: 3.24, y0: -0.98, z: 2.22 };
  const CHUTE = { x0: 1.72, x1: 2.72, z0: 0.70, z1: 1.78 };
  const CHUTE_C = [(CHUTE.x0 + CHUTE.x1) / 2, 0.02, (CHUTE.z0 + CHUTE.z1) / 2];

  /* 똑똑똑 브랜드 3색 (분홍 · 노랑 · 하늘) — 구슬 색 */
  const BRAND = ['#E10098', '#FFD600', '#00A3FF'];
  const brandColor = () => BRAND[Math.floor(Math.random() * BRAND.length)];
  // 간판에 넣을 똑똑똑 마크 (3칸 로고)
  /* ------------------------------------------------- 월별 분위기 템플릿 */
  // bok: 배경 네온빛 3가지, bulbs: 간판 전구 색, sub: 간판 아랫줄, deco: 간판 양옆 장식, fall: 내리는 것
  const THEMES = {
    brand: { name: 'Default', bok: ['225,0,152', '0,163,255', '255,214,0'], bulbs: ['#fff3c4'], sub: 'Scan QR and grab a prize!', deco: [], fall: 'none' },
    m01: { name: 'January New Year', bok: ['255,120,60', '255,214,0', '225,0,152'], bulbs: ['#ffb347', '#ffe066', '#ff6b6b'], sub: 'Happy New Year! 🧧', deco: ['🌅', '🧧'], fall: ['✨', '🧧'] },
    m02: { name: 'February School Start', bok: ['120,200,255', '255,214,0', '255,150,200'], bulbs: ['#9bd7ff', '#fff3a3'], sub: 'A new school year awaits!', deco: ['🎒', '✏️'], fall: 'snow' },
    m03: { name: 'March Spring', bok: ['120,230,120', '255,230,120', '0,163,255'], bulbs: ['#b6f5a1', '#fff3a3'], sub: 'Spring is in the air!', deco: ['🌱', '🦋'], fall: ['🌱', '🦋', '🌼'] },
    m04: { name: 'April Cherry Blossoms', bok: ['255,150,200', '255,200,230', '225,0,152'], bulbs: ['#ffc0dd', '#ffffff'], sub: 'Cherry Blossom Lucky Grab', deco: ['🌸', '🌸'], fall: ['🌸', '🌸', '🌷'] },
    m05: { name: 'May Children’s Day', bok: ['0,163,255', '255,214,0', '225,0,152'], bulbs: ['#ff6bb4', '#ffe066', '#5cc8ff', '#7be07b'], sub: 'Happy Children’s Day! 🎈', deco: ['🎈', '🎁'], fall: ['🎈', '🎉', '🎊'] },
    m06: { name: 'June Early Summer', bok: ['120,230,160', '255,240,120', '0,200,255'], bulbs: ['#c6ff8a', '#fff59a'], sub: 'Fresh Early Summer!', deco: ['🍋', '🌿'], fall: ['🍃', '🍋'] },
    m07: { name: 'July Ocean', bok: ['0,180,255', '0,230,230', '255,214,0'], bulbs: ['#7fe3ff', '#ffffff'], sub: 'Splash into the cool ocean!', deco: ['🐚', '🦀'], fall: 'bubble' },
    m08: { name: 'August Summer Night', bok: ['80,90,255', '200,120,255', '255,214,0'], bulbs: ['#c9b6ff', '#fff3a3'], sub: 'Wishing upon the stars!', deco: ['🌠', '⭐'], fall: ['⭐', '✨', '🌠'] },
    m09: { name: 'September Harvest Festival', bok: ['255,200,80', '255,140,60', '225,0,152'], bulbs: ['#ffd36b', '#ff9a5a'], sub: 'Have a wonderful harvest festival!', deco: ['🌕', '🏮'], fall: ['🍂', '🌾'] },
    m10: { name: 'October Halloween', bok: ['255,130,0', '150,60,255', '120,255,90'], bulbs: ['#ff9a2e', '#b77bff', '#9dff6b'], sub: 'Trick or Treat! 🎃', deco: ['🎃', '👻'], fall: ['🦇', '🍬', '🎃'] },
    m11: { name: 'November Autumn Leaves', bok: ['255,120,40', '220,60,40', '255,200,60'], bulbs: ['#ffb25a', '#ff7a4a'], sub: 'Enjoy the colorful autumn!', deco: ['🍁', '🍂'], fall: ['🍁', '🍂', '🍁'] },
    m12: { name: 'December Christmas', bok: ['230,30,60', '40,200,90', '255,214,0'], bulbs: ['#ff4d5e', '#4ee38a', '#ffd84d', '#ffffff'], sub: 'Merry Christmas! 🎄', deco: ['🎄', '🎅'], fall: 'snow' }
  };
  function curTheme() {
    let id = (S.uiSettings && S.uiSettings.theme) || 'auto';
    if (id === 'auto') id = 'm' + String(new Date().getMonth() + 1).padStart(2, '0');
    return THEMES[id] || THEMES.brand;
  }
  // 화면 위로 내리는 것 (눈·꽃잎·낙엽·별·방울)
  const seasonBits = [];
  for (let i = 0; i < 46; i++) {
    seasonBits.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random(), sp: 0.25 + Math.random() * 0.5, ph: Math.random() * TAU, k: i });
  }
  function drawSeason(dt) {
    const th = curTheme();
    if (!th.fall || th.fall === 'none') return;
    const md = Math.min(W, H);
    ctx.save();
    for (const b of seasonBits) {
      const up = th.fall === 'bubble';
      b.y += (up ? -1 : 1) * b.sp * dt * 0.09;
      if (b.y > 1.05) { b.y = -0.05; b.x = Math.random(); }
      if (b.y < -0.05) { b.y = 1.05; b.x = Math.random(); }
      const x = (b.x + Math.sin(clock.t * 0.8 + b.ph) * 0.02) * W;
      const y = b.y * H;
      if (th.fall === 'snow') {
        ctx.globalAlpha = 0.55 + 0.35 * b.s / 1.5;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, md * 0.004 * b.s, 0, TAU);
        ctx.fill();
      } else if (up) {
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = 'rgba(200,245,255,0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, md * 0.007 * b.s, 0, TAU);
        ctx.stroke();
      } else if (b.k % 2 === 0) {   // 이모지는 절반만 (너무 복잡하지 않게)
        const em = th.fall[b.k % th.fall.length];
        ctx.globalAlpha = 0.8;
        ctx.font = `${Math.round(md * 0.02 * b.s)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.textAlign = 'center';
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(clock.t + b.ph) * 0.6);
        ctx.fillText(em, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /* ------------------------------------------------ 콘크리트 벽 질감 */
  let concreteTex = null;
  function concreteTexture() {
    if (concreteTex) return concreteTex;
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 768;
    const g = c.getContext('2d');
    g.fillStyle = '#9a968f';
    g.fillRect(0, 0, c.width, c.height);
    // 얼룩 (노출 콘크리트의 구름 같은 색 차이)
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * c.width, y = Math.random() * c.height, r = 40 + Math.random() * 200;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() < 0.5;
      gr.addColorStop(0, dark ? 'rgba(60,58,54,0.10)' : 'rgba(225,222,214,0.10)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 고운 모래 알갱이
    const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(id, 0, 0);
    // 거푸집 이음선 + 폼타이 구멍 (노출 콘크리트 특유의 점 격자)
    g.strokeStyle = 'rgba(70,68,64,0.25)';
    g.lineWidth = 2;
    for (let x = 0; x <= c.width; x += 256) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke(); }
    for (let y = 0; y <= c.height; y += 192) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    for (let x = 64; x < c.width; x += 128) {
      for (let y = 48; y < c.height; y += 96) {
        g.fillStyle = 'rgba(55,52,48,0.55)';
        g.beginPath(); g.arc(x, y, 4.5, 0, TAU); g.fill();
        g.fillStyle = 'rgba(230,226,218,0.35)';
        g.beginPath(); g.arc(x - 1, y - 1.5, 2.2, 0, TAU); g.fill();
      }
    }
    concreteTex = c;
    return c;
  }
  // 3D 사각면(4점)에 질감 그리기 — 위·아래 변을 따라 가로 띠로 잘라 원근을 흉내
  function drawTexturedQuad(pts, tex, shade, cover) {
    const P = pts.map(project);
    if (P.some((q) => !q)) return;
    poly3(pts, '#948f88');   // 바탕색 먼저 (띠 사이 틈이 비어 보이지 않게)
    let sx = 0, sy = 0, sw = tex.width, sh = tex.height;
    if (cover) {
      const targetWidth = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]);
      const targetHeight = Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1], pts[3][2] - pts[0][2]);
      const targetRatio = targetWidth / targetHeight;
      const imageRatio = tex.width / tex.height;
      if (imageRatio > targetRatio) {
        sw = tex.height * targetRatio;
        sx = (tex.width - sw) / 2;
      } else {
        sh = tex.width / targetRatio;
        sy = (tex.height - sh) / 2;
      }
    }
    // P: 0=왼아래 1=오른아래 2=오른위 3=왼위
    const strips = 24;
    for (let i = 0; i < strips; i++) {
      const u0 = i / strips, u1 = (i + 1) / strips;
      const bl = { x: lerp(P[0].x, P[1].x, u0), y: lerp(P[0].y, P[1].y, u0) };
      const br = { x: lerp(P[0].x, P[1].x, u1), y: lerp(P[0].y, P[1].y, u1) };
      const tl = { x: lerp(P[3].x, P[2].x, u0), y: lerp(P[3].y, P[2].y, u0) };
      const tr = { x: lerp(P[3].x, P[2].x, u1), y: lerp(P[3].y, P[2].y, u1) };
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(bl.x - 0.5, bl.y); ctx.lineTo(br.x + 0.5, br.y); ctx.lineTo(tr.x + 0.5, tr.y); ctx.lineTo(tl.x - 0.5, tl.y);
      ctx.closePath();
      ctx.clip();
      // 띠 하나를 (왼위→오른위, 왼위→왼아래) 기준 아핀 변환으로
      const stripWidth = sw / strips;
      const ax = (tr.x - tl.x) / stripWidth, ay = (tr.y - tl.y) / stripWidth;
      const bx = (bl.x - tl.x) / sh, by = (bl.y - tl.y) / sh;
      ctx.setTransform(DPR * ax, DPR * ay, DPR * bx, DPR * by, DPR * tl.x, DPR * tl.y);
      ctx.drawImage(tex, sx + i * stripWidth, sy, stripWidth + 1, sh, 0, 0, stripWidth + 1, sh);
      ctx.restore();
    }
    if (shade) poly3(pts, shade);
  }

  // 콘크리트 3면 벽 + 바닥 + 위에서 떨어지는 부드러운 빛
  function drawConcreteInterior() {
    const { hx, hz, top } = BOX;
    const tex = wallImage.complete && wallImage.naturalWidth ? wallImage : concreteTexture();
    const T = top + 1.2;
    // 바닥
    {
      const floor = [[-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz]];
      if (wallImage.complete && wallImage.naturalWidth) drawTexturedQuad(floor, wallImage, null);
      else {
        const pf = project([0, 0, hz]), pb = project([0, 0, -hz]);
        const fg = ctx.createLinearGradient(0, pb ? pb.y : H * 0.7, 0, pf ? pf.y : H);
        fg.addColorStop(0, '#7d7972');
        fg.addColorStop(1, '#5d5a54');
        poly3(floor, fg);
      }
    }
    // 뒷벽 (가장 밝음)
    if (backPhotoImage.complete && backPhotoImage.naturalWidth) {
      drawTexturedQuad([[-hx, 0, -hz], [hx, 0, -hz], [hx, T, -hz], [-hx, T, -hz]], backPhotoImage, null, true);
    } else {
      drawTexturedQuad([[-hx, 0, -hz], [hx, 0, -hz], [hx, T, -hz], [-hx, T, -hz]], tex, null);
    }
    // 왼쪽·오른쪽 벽 (그늘)
    drawTexturedQuad([[-hx, 0, hz], [-hx, 0, -hz], [-hx, T, -hz], [-hx, T, hz]], tex, 'rgba(20,18,16,0.28)');
    drawTexturedQuad([[hx, 0, -hz], [hx, 0, hz], [hx, T, hz], [hx, T, -hz]], tex, 'rgba(20,18,16,0.36)');
    // 위에서 내려오는 빛 + 모서리 어둠 (AO)
    const pc = project([0, top * 0.8, -hz]);
    if (pc) {
      const lg = ctx.createRadialGradient(pc.x, pc.y, 0, pc.x, pc.y, Math.max(W, H) * 0.75);
      lg.addColorStop(0, 'rgba(255,248,235,0.14)');
      lg.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, W, H);
    }
    for (const x of [-hx, hx]) line3([x, 0, -hz], [x, T, -hz], 'rgba(40,38,34,0.45)', 3);
    line3([-hx, 0.005, -hz], [hx, 0.005, -hz], 'rgba(40,38,34,0.5)', 3);
    // 천장 쪽 거푸집 턱 (사진처럼 위쪽에 가로 띠)
    poly3([[-hx, top - 0.05, -hz + 0.02], [hx, top - 0.05, -hz + 0.02], [hx, top + 0.2, -hz + 0.02], [-hx, top + 0.2, -hz + 0.02]], 'rgba(70,68,63,0.35)');
  }

  /* --------------------------------------------------------------- sprites */
  const spriteCache = new Map();
  const wallImage = new Image();
  wallImage.onload = () => spriteCache.clear();
  wallImage.src = 'images/download%20(4).jfif?v=202612061712';
  const backPhotoImage = new Image();
  backPhotoImage.src = 'images/back.png?v=202612061712';
  const giftBoxImage = new Image();
  giftBoxImage.onload = () => spriteCache.clear();
  giftBoxImage.src = 'images/christmas-cutouts.png';

  function giftBoxSprite() {
    const key = 'gift-box';
    if (spriteCache.has(key)) return spriteCache.get(key);
    const SZ = 200, c = document.createElement('canvas');
    c.width = c.height = SZ;
    const g = c.getContext('2d');
    if (giftBoxImage.complete && giftBoxImage.naturalWidth) {
      const source = document.createElement('canvas');
      source.width = giftBoxImage.naturalWidth;
      source.height = giftBoxImage.naturalHeight;
      const sg = source.getContext('2d');
      sg.drawImage(giftBoxImage, 0, 0);
      const pixels = sg.getImageData(0, 0, source.width, source.height);
      for (let i = 0; i < pixels.data.length; i += 4) {
        if (pixels.data[i] > 246 && pixels.data[i + 1] > 246 && pixels.data[i + 2] > 246) {
          pixels.data[i + 3] = 0;
        }
      }
      sg.putImageData(pixels, 0, 0);
      g.drawImage(source, 48, 48, source.width - 96, source.height - 96, 10, 0, 180, 200);
    } else {
      g.fillStyle = '#dc2626';
      g.fillRect(42, 72, 116, 100);
      g.fillStyle = '#fbbf24';
      g.fillRect(88, 72, 24, 100);
      g.fillRect(42, 108, 116, 20);
      g.beginPath();
      g.ellipse(76, 62, 28, 15, -0.5, 0, TAU);
      g.ellipse(124, 62, 28, 15, 0.5, 0, TAU);
      g.fill();
    }
    spriteCache.set(key, c);
    return c;
  }
  // 불투명 젖빛 유리구슬(frosted glass) — 속은 안 비치고, 빛이 안에서 퍼져 은은하게 빛남
  // 금·은 크리스마스 장식볼 (콘크리트 템플릿) — 무광 흰·금, 줄무늬, 방울 뭉치
  const ORN = ['#dfe4e8', '#d7c27d', '#e9ecef', '#cdb46a'];
  function ornamentSprite(color, variant) {
    const key = 'orn|' + color + '|' + variant;
    if (spriteCache.has(key)) return spriteCache.get(key);
    const SZ = 200, c = document.createElement('canvas');
    c.width = c.height = SZ;
    const g = c.getContext('2d');
    const cx = SZ / 2, cy = SZ / 2, R = SZ / 2 - 8;
    const style = variant % 8;   // 0~3 매끈한 무광, 4·5 줄무늬, 6 꽃잎 줄무늬, 7 방울 뭉치
    const shadeBall = (x, y, r, col) => {
      const b = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r);
      b.addColorStop(0, mixHex(col, '#ffffff', 0.55));
      b.addColorStop(0.55, col);
      b.addColorStop(1, mixHex(col, '#3a352c', 0.45));
      g.fillStyle = b;
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    };
    if (style === 7) {
      // 방울 뭉치: 작은 구슬 7개
      const rr = R * 0.42;
      const pts = [[0, 0]].concat([0, 1, 2, 3, 4, 5].map((i) => [Math.cos(i * TAU / 6 + variant) * rr * 1.25, Math.sin(i * TAU / 6 + variant) * rr * 1.25]));
      pts.sort((a, b) => a[1] - b[1]);
      for (const [dx, dy] of pts) shadeBall(cx + dx, cy + dy, rr, color);
    } else {
      shadeBall(cx, cy, R, color);
      if (style >= 4) {
        g.save();
        g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
        g.translate(cx, cy);
        g.rotate(variant * 0.7);
        const n = style === 6 ? 10 : 7;
        for (let i = 0; i < n; i++) {
          // 공 표면을 따라 휘는 세로 줄무늬
          const t = (i + 0.5) / n * 2 - 1;
          g.beginPath();
          g.ellipse(0, 0, Math.abs(t) * R + 1, R, 0, 0, TAU);
          g.strokeStyle = style === 6 ? 'rgba(120,100,50,0.35)' : 'rgba(110,120,130,0.35)';
          g.lineWidth = R * (style === 6 ? 0.06 : 0.09);
          g.stroke();
        }
        g.restore();
        // 줄무늬 입체감 다시
        const o = g.createRadialGradient(cx - R * 0.35, cy - R * 0.45, R * 0.05, cx, cy, R);
        o.addColorStop(0, 'rgba(255,255,255,0.35)');
        o.addColorStop(0.6, 'rgba(255,255,255,0)');
        o.addColorStop(1, 'rgba(40,35,25,0.3)');
        g.fillStyle = o;
        g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
      }
    }
    spriteCache.set(key, c);
    return c;
  }

  // variant: 구슬마다 다른 회전 모양 (0~23) — 같은 색이라도 글자 방향·위치가 섞여 보이게
  function capsuleSprite(color, variant, kind) {
    if (kind === 'gift-box') return giftBoxSprite();
    if ((((S.uiSettings || {}).skin) === 'concrete')) {
      const v = Number(variant) || 0;
      return ornamentSprite(ORN[(BRAND.indexOf(color) + v) % ORN.length], v);
    }
    const col = color || BRAND[0];
    const v = Number(variant) || 0;
    const key = col + '|' + v;
    if (spriteCache.has(key)) return spriteCache.get(key);
    const SZ = 200;
    const c = document.createElement('canvas');
    c.width = c.height = SZ;
    const g = c.getContext('2d');
    const cx = SZ / 2, cy = SZ / 2, R = SZ / 2 - 8;

    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.clip();

    // 1) 몸통 — 속은 진하고 가장자리로 갈수록 빛이 퍼져 밝아지는 젖빛 유리 (프레넬 느낌)
    const body = g.createRadialGradient(cx + R * 0.08, cy + R * 0.08, R * 0.05, cx, cy, R);
    body.addColorStop(0, mixHex(col, '#ffffff', 0.12));
    body.addColorStop(0.55, mixHex(col, '#ffffff', 0.22));
    body.addColorStop(0.85, mixHex(col, '#ffffff', 0.42));
    body.addColorStop(1, mixHex(col, '#ffffff', 0.62));
    g.fillStyle = body;
    g.fillRect(0, 0, SZ, SZ);

    // 그늘 쪽(오른쪽 위 ~ 가운데)을 아주 살짝 깊게
    const shade = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    shade.addColorStop(0, 'rgba(255,255,255,0.10)');
    shade.addColorStop(0.55, 'rgba(40,10,60,0.10)');
    shade.addColorStop(1, 'rgba(40,10,60,0)');
    g.fillStyle = shade;
    g.fillRect(0, 0, SZ, SZ);

    // 2) 빛이 유리를 통과해 반대쪽 아래에 모이는 밝은 빛(코스틱) — 유리구슬다운 핵심
    const caus = g.createRadialGradient(cx + R * 0.32, cy + R * 0.5, 0, cx + R * 0.32, cy + R * 0.5, R * 0.55);
    caus.addColorStop(0, rgba(mixHex(col, '#ffffff', 0.85), 0.85));
    caus.addColorStop(0.45, rgba(mixHex(col, '#ffffff', 0.55), 0.35));
    caus.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = caus;
    g.fillRect(0, 0, SZ, SZ);

    // 3) '똑' 글자 — 구슬이 굴러 돌아간 것처럼 방향·위치를 구슬마다 다르게
    //    (가장자리 쪽으로 갈수록 둥근 면을 따라 눌려 보이고 흐려짐)
    // 4) 젖빛 표면의 고운 알갱이 (frosted 질감)
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * TAU, rr = Math.sqrt(Math.random()) * R;
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.035)';
      g.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.6, 1.6);
    }

    // 5) 창문빛 하이라이트 — 왼쪽 위에 둥글고 부드럽게 (젖빛이라 경계가 흐림)
    g.save();
    try { g.filter = 'blur(4px)'; } catch (e) { /* noop */ }
    g.translate(cx - R * 0.36, cy - R * 0.46);
    g.rotate(-0.55);
    g.fillStyle = 'rgba(255,255,255,0.62)';
    g.beginPath();
    g.ellipse(0, 0, R * 0.36, R * 0.2, 0, 0, TAU);
    g.fill();
    g.restore();
    // 아주 작은 두 번째 반사(오른쪽 아래 테두리)
    g.save();
    try { g.filter = 'blur(2px)'; } catch (e) { /* noop */ }
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.beginPath();
    g.ellipse(cx + R * 0.6, cy + R * 0.55, R * 0.09, R * 0.05, -0.8, 0, TAU);
    g.fill();
    g.restore();
    g.restore();   // 원 클립 끝

    // 6) 테두리 전체에 얇은 유리 광 (왼쪽 위가 더 환함)
    g.save();
    try { g.filter = 'blur(1.5px)'; } catch (e) { /* noop */ }
    const edge = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    edge.addColorStop(0, 'rgba(255,255,255,0.85)');
    edge.addColorStop(0.5, 'rgba(255,255,255,0.25)');
    edge.addColorStop(1, 'rgba(255,255,255,0.5)');
    g.beginPath();
    g.arc(cx, cy, R - 2, 0, TAU);
    g.strokeStyle = edge;
    g.lineWidth = R * 0.05;
    g.stroke();
    g.restore();

    spriteCache.set(key, c);
    return c;
  }

  /* ------------------------------------------------------------------ pile */
  const PILE = { spanX: 4.6, spanZ: 3.1, r: 0.40 };   // 구슬 크기 (0.444에서 10% 줄임)
  const CLAW_S = 1.08;  // 구슬 크기에 맞춘 집게 크기
  let capsules = [];

  function pilePrize(excludeGiftBoxes) {
    const prizes = S.prizes.length ? S.prizes : [{ id: 'x', color: '#8b5cf6', name: '?' }];
    const pool = excludeGiftBoxes ? prizes.filter((p) => p.kind !== 'gift-box') : prizes;
    if (!pool.length) return { id: 'display-ball', color: '#8b5cf6', name: 'Ball', kind: '' };
    const weights = pool.map((p) => Math.max(0.05, p.remaining ?? 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  function constrainVisibleGiftBoxes() {
    const gifts = S.prizes.filter((p) => p.kind === 'gift-box');
    if (!gifts.length || !capsules.length) return;

    const stock = gifts.reduce((total, p) => total + (p.remaining || 0), 0);
    const target = Math.min(capsules.length, clamp(stock, MIN_GIFT_STOCK, MAX_GIFT_STOCK));
    const giftAssignments = [];
    for (const prize of gifts) {
      for (let count = 0; count < Math.floor(prize.remaining || 0) && giftAssignments.length < target; count++) {
        giftAssignments.push(prize);
      }
    }
    while (giftAssignments.length < target) giftAssignments.push(gifts[0]);

    const slots = capsules.slice();
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    for (let i = 0; i < slots.length; i++) {
      if (i < target) {
        slots[i].prize = giftAssignments[i];
        slots[i].kind = 'gift-box';
      } else if (slots[i].kind === 'gift-box') {
        slots[i].prize = pilePrize(true);
        slots[i].kind = slots[i].prize.kind || '';
      }
    }
  }

  function buildPile() {
    capsules = [];
    const cols = Math.max(6, Math.round(PILE.spanX / 0.82) + 1), rows = 4;   // 상자가 넓어지면 구슬도 더
    for (let layer = 0; layer < 3; layer++) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = -PILE.spanX / 2 + (c / (cols - 1)) * PILE.spanX + rand(-0.07, 0.07);
          const z = -PILE.spanZ / 2 + (r / (rows - 1)) * PILE.spanZ + rand(-0.07, 0.07);
          const e = Math.pow(x / (PILE.spanX / 2 + 0.35), 2) * 0.9 + Math.pow(z / (PILE.spanZ / 2 + 0.35), 2) * 1.0;
          if (e > 1.02) continue;
          // 배출구 자리는 비워 둡니다
          // 위로 갈수록 가운데로 모이는 둑 모양
          const skip = layer === 0 ? 0 : layer === 1 ? 0.05 + e * 0.42 : 0.32 + e * 0.55;
          if (Math.random() < skip) continue;
          const y = PILE.r + layer * PILE.r * 1.58 + (1 - e) * 0.04 * layer + rand(-0.03, 0.03);
          const prize = pilePrize();
          capsules.push({
            x, y, z,
            ox: 0, oy: 0, oz: 0,
            vx: 0, vy: 0, vz: 0,
            r: PILE.r * rand(0.93, 1.05),
            prize,
            kind: prize.kind || '',
            color: brandColor(),
            variant: Math.floor(Math.random() * 24),   // 글자 회전 모양
            phase: Math.random() * TAU,
            // 쏟아지기: 위에서 떨어져 통통 튀며 자리 잡기
            dy: 0, dvy: 0, delay: 0
          });
        }
      }
    }
    constrainVisibleGiftBoxes();
  }

  // 처음(또는 재고 채울 때) 구슬이 위에서 우르르 쏟아지게
  // 집게 등장 연출: 'wait'(구슬 쏟아지는 중, 집게는 화면 위에 숨음) → 'enter'(내려옴) → 'done'
  const intro = { state: 'wait', t: 0 };
  function pileSettled() {
    for (const c of capsules) if (c.delay > 0 || c.dy > 0.001 || Math.abs(c.dvy || 0) > 0.01) return false;
    return true;
  }
  function pourPile() {
    if (!anim) { intro.state = 'wait'; intro.t = 0; crane.hubY = BOX.top + 2.4; }
    // 아래층부터, 가운데 위에서 쏟아지는 느낌으로 순서 정하기
    const order = capsules.slice().sort((a, b) => a.y - b.y);
    order.forEach((c, i) => {
      c.dy = 3.4 + Math.random() * 1.6;          // 기계 천장 근처에서 시작
      c.dvy = -Math.random() * 1.5;
      c.delay = i * 0.022 + Math.random() * 0.12; // 차례로 와르르
      c.bounces = 0;
      c.ox = rand(-1.4, 1.4) * 0.35;              // 살짝 흩어졌다가 제자리로
      c.oz = rand(-1, 1) * 0.25;
    });
    pourSoundT = 0;
  }
  let pourSoundT = 0;

  // 구슬이 밀려도 배출구 벽 안으로 파고들지 않게
  function keepOutOfChute(c) {
    const m = c.r + 0.03;
    const px = c.x + c.ox, pz = c.z + c.oz;
    if (px > CHUTE.x0 - m && pz > CHUTE.z0 - m && c.y < CH_H + c.r) {
      const dx = px - (CHUTE.x0 - m), dz = pz - (CHUTE.z0 - m);
      if (dx < dz) { c.ox -= dx; c.vx = Math.min(0, c.vx); }
      else { c.oz -= dz; c.vz = Math.min(0, c.vz); }
    }
  }

  function updatePile(dt) {
    pourSoundT -= dt;
    for (const c of capsules) {
      if (c.delay > 0) { c.delay -= dt; continue; }
      if (c.dy > 0 || c.dvy !== 0) {
        c.dvy -= 14 * dt;
        c.dy += c.dvy * dt;
        if (c.dy <= 0) {
          c.dy = 0;
          if (c.dvy < -1.2 && c.bounces < 3) {
            c.dvy = -c.dvy * 0.38;   // 통통 튀기
            c.bounces++;
            if (pourSoundT <= 0) { Sound.clack(); pourSoundT = 0.05; }
          } else {
            c.dvy = 0;
          }
        }
      }
    }
    for (const c of capsules) {
      if (c.delay > 0) continue;
      if (c.vx || c.vy || c.vz || c.ox || c.oy || c.oz) {
        const k = 120, d = 11;
        c.vx += (-c.ox * k - c.vx * d) * dt;
        c.vy += (-c.oy * k - c.vy * d) * dt;
        c.vz += (-c.oz * k - c.vz * d) * dt;
        c.ox += c.vx * dt;
        c.oy += c.vy * dt;
        c.oz += c.vz * dt;
        if (Math.abs(c.ox) < 0.0005 && Math.abs(c.vx) < 0.0005) { c.ox = 0; c.vx = 0; }
        if (Math.abs(c.oy) < 0.0005 && Math.abs(c.vy) < 0.0005) { c.oy = 0; c.vy = 0; }
        if (Math.abs(c.oz) < 0.0005 && Math.abs(c.vz) < 0.0005) { c.oz = 0; c.vz = 0; }
      }
    }
  }

  // 집게 발이 구슬 사이로 파고들면 주변 구슬이 바깥으로 밀리고 들썩임
  function pushPile(cx, cz, clawBottom, openness, dt, skip) {
    const reach = 0.55 + 0.75 * openness;
    for (const c of capsules) {
      if (c === skip || c.delay > 0) continue;
      const dx = c.x + c.ox - cx, dz = c.z + c.oz - cz;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d > reach) continue;
      const depth = c.y + c.r + 0.1 - clawBottom;
      if (depth <= 0) continue;
      const f = (1 - d / reach) * Math.min(1, depth / 0.5);
      c.vx += (dx / d) * f * 70 * dt + (Math.random() - 0.5) * f * 8 * dt;
      c.vz += (dz / d) * f * 70 * dt + (Math.random() - 0.5) * f * 8 * dt;
      c.vy += f * 32 * dt;
      if (f > 0.35 && Math.random() < 0.04) Sound.clack();
    }
  }

  function nudgePile(cx, cz, strength) {
    for (const c of capsules) {
      const dx = c.x - cx, dz = c.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.95) continue;
      const f = (1 - dist / 0.95) * strength;
      c.vx += (Math.random() - 0.5) * f;
      c.vz += (Math.random() - 0.5) * f;
      c.vy += Math.random() * f * 0.6;
    }
  }

  /* ----------------------------------------------------------------- crane */
  const REST_Y = 3.75;  // 집게가 쉬는 높이 (화면 위쪽 끝 가까이)
  const crane = {
    x: 0, z: 0, hubY: REST_Y,
    vx: 0, vz: 0,
    open: 0.55,        // 0 = 다 붙음, 1 = 활짝 (평소 세 발 공통)
    po: [0.55, 0.55, 0.55],   // 발 3개 각각의 벌림 (뽑을 때는 발마다 따로 움직이고 따로 막힘)
    sway: 0,
    swayV: 0           // 와이어 흔들림 속도
  };
  const input = { x: 0, z: 0 };   // 서버에서 온 컨트롤러 입력
  const kb = { x: 0, z: 0 };      // 키보드 입력
  const tp = { x: 0, z: 0 };      // 화면 터치패드 입력

  let anim = null;                // 뽑기 애니메이션 상태
  let falling = null;             // 떨어지는 캡슐
  const hookStates = new Map();
  const HOOK_START_X = [-1.35, 0, 1.35];

  function captureCrane() {
    return {
      x: crane.x, z: crane.z, hubY: crane.hubY, vx: crane.vx, vz: crane.vz,
      open: crane.open, po: crane.po.slice(), sway: crane.sway, swayV: crane.swayV
    };
  }

  function applyCrane(state) {
    Object.assign(crane, state);
    crane.po = state.po.slice();
  }

  function getHookState(id, label) {
    let hook = hookStates.get(id);
    if (!hook) {
      const state = captureCrane();
      state.x = HOOK_START_X[hookStates.size % HOOK_START_X.length];
      state.z = 0;
      hook = { id, label: label || 'Player', crane: state, input: { x: 0, z: 0 }, anim: null };
      hookStates.set(id, hook);
    } else if (label) {
      hook.label = label;
    }
    return hook;
  }

  function withHookState(hook, callback) {
    const previous = {
      crane: captureCrane(),
      input: { x: input.x, z: input.z },
      kb: { x: kb.x, z: kb.z },
      tp: { x: tp.x, z: tp.z },
      anim
    };
    applyCrane(hook.crane);
    input.x = hook.input.x; input.z = hook.input.z;
    anim = hook.anim;
    if (hook.id !== 'local' && hook.id !== 'standalone') {
      kb.x = 0; kb.z = 0; tp.x = 0; tp.z = 0;
    }
    try {
      callback();
    } finally {
      hook.crane = captureCrane();
      hook.input.x = input.x; hook.input.z = input.z;
      hook.anim = anim;
      applyCrane(previous.crane);
      input.x = previous.input.x; input.z = previous.input.z;
      kb.x = previous.kb.x; kb.z = previous.kb.z;
      tp.x = previous.tp.x; tp.z = previous.tp.z;
      anim = previous.anim;
    }
  }

  function syncHookStates(players) {
    const active = new Set();
    for (const player of Array.isArray(players) ? players : []) {
      if (!player || typeof player.id !== 'string') continue;
      active.add(player.id);
      getHookState(player.id, player.label);
    }
    for (const [id, hook] of hookStates) {
      if (id === 'local' || id === 'standalone') continue;
      if (active.has(id)) continue;
      if (S.phase !== 'result' && hook.anim && hook.anim.grabbed && !capsules.includes(hook.anim.grabbed)) {
        capsules.push(hook.anim.grabbed);
      }
      hookStates.delete(id);
    }
  }

  // 사람 손처럼: 부드럽게 다가가 → 감싸 쥐고 → 무게를 느끼며 천천히 들어 올림
  const TIMELINE = {
    openEnd: 0.45,      // 구슬 위로 다가가며 집게 벌리기
    descendEnd: 1.55,   // 내려가기 (끝에서 천천히)
    closeEnd: 2.25,     // 손가락으로 감싸 쥐기 (닿을수록 느리게)
    tenseEnd: 2.5,      // 쥔 채 잠깐 힘주기 (줄이 팽팽해짐)
    liftEnd: 3.45,      // 무게감 있게 들어 올리기
    travelEnd: 4.4,     // 배출구로 옮기기
    releaseEnd: 4.9,
    homeEnd: 5.6
  };
  const GRIP = 0.5;       // 구슬을 쥐었을 때 집게 벌림 (손가락 끝이 구슬 표면에 닿는 정도)
  const HOLD_DY = 0.62 * CLAW_S;   // 쥐었을 때 집게 몸통 아래 구슬 중심까지 거리

  /* =================================================================
     인형뽑기 집게 물리
     - 버튼 → 중력 가속도로 수직 낙하 → 닿으면 반동 후 가라앉음
     - 발 3개에 각각 충돌체(손끝·갈고리·가운데 3점)가 있고, 발은 경첩처럼
       '벌림'만 바뀜(0.12~1.15 사이로 제한). 모터가 발을 오므리다 구슬에 닿으면 막힘
     - 구슬을 집게 가운데로 끌어오는 보정은 없음. 발이 구슬을 밀고 조일 뿐
     - 다 오므렸을 때 구슬 중심이 포켓 반경 안 + 발 2개 이상 닿음 + 쥐는 힘×마찰 ≥ 무게
       일 때만 들림. 아니면 발끝이 곡면을 스치며 헛돌고 구슬은 빠짐
     - 들고 올라갈 때 구슬은 자유 물체(중력·감쇠)로 발 충돌체 위에 얹혀 있음
       → 중심이 어긋나 있으면 올라가다 굴러 떨어질 수 있음
     ================================================================= */
  const PRONG_ANGLES = [Math.PI * 0.5, Math.PI * 1.1666, Math.PI * 1.8333];
  const PHYS = {
    gravity: 9.5,        // 집게 낙하 중력
    ballGravity: 9.8,    // 구슬 중력
    openMax: 1.15, openMin: 0.12,   // 발 경첩 각도 제한
    closeSpeed: 1.55,    // 모터가 발을 오므리는 속도(벌림/초)
    holdSqueeze: 0.8,    // 들고 있을 때 계속 조이는 힘(벌림/초)
    tipR: 0.05,          // 발 충돌체 반지름 (CLAW_S 곱함)
    pocketR: 0.6,        // 포켓 반경 = 구슬 반지름 × 이 값
    gripTorque: 1.0, friction: 0.55, ballWeight: 0.9,   // 쥐는 힘 판정
    damping: 2.2         // 쥔 구슬 흔들림 감쇠
  };

  // 발 i의 충돌점 (그리기와 같은 모양) — 벌림 o
  function prongColliders(i, o) {
    const K = CLAW_S;
    const ang = PRONG_ANGLES[i];
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const cxw = crane.x + crane.sway * 0.12 * 0.4;
    const spread = (0.16 + 0.58 * o) * K;
    const H0 = crane.hubY;
    const at = (rad, y) => [cxw + ca * rad, y, crane.z + sa * rad];
    const t = at(spread * 0.62, H0 - 0.86 * K);
    const h = at(spread * 0.62 - 0.13 * K, H0 - 0.95 * K);
    const m = at(spread * 0.8, H0 - 0.62 * K);
    const mt = [(m[0] + t[0]) / 2, (m[1] + t[1]) / 2, (m[2] + t[2]) / 2];
    const th = [(t[0] + h[0]) / 2, (t[1] + h[1]) / 2, (t[2] + h[2]) / 2];
    return [t, h, m, mt, th];   // 손가락을 따라 5점 — 구슬이 점 사이로 새지 않게
  }
  // 실제 인형뽑기처럼 세 발은 한 모터·링크로 함께 움직임: 가장 많이 막힌 발의 각도를 셋이 공유
  function linkProngs(po) {
    const o = Math.max(po[0], po[1], po[2]);
    po[0] = po[1] = po[2] = o;
  }
  // 벌림이 1 바뀔 때 손끝이 움직이는 거리 (발을 막을 때 쓰는 환산값)
  const OPEN_TO_DIST = 0.58 * 0.62;

  // 집게 몸통 바로 아래 포켓 중심 (구슬이 잘 잡혔을 때 있는 자리)
  function pocketCenter() {
    return [crane.x + crane.sway * 0.12 * 0.4, crane.hubY - HOLD_DY, crane.z];
  }

  // 구슬(위치 p, 반지름 r)과 발 충돌 → { pen, n, i } 목록
  function prongContacts(p, r, po) {
    const out = [];
    const cr = PHYS.tipR * CLAW_S;
    for (let i = 0; i < 3; i++) {
      for (const q of prongColliders(i, po[i])) {
        const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
        const d = Math.hypot(dx, dy, dz) || 1e-4;
        const pen = r + cr - d;
        if (pen > 0) out.push({ i, pen, n: [dx / d, dy / d, dz / d] });
      }
    }
    return out;
  }

  // 더미 구슬 c의 현재 위치
  const ballPos = (c) => [c.x + c.ox, c.y + c.oy + (c.dy || 0), c.z + c.oz];

  // 발 ↔ 더미 구슬 충돌 풀기: 구슬은 밀리고(더미 스프링이 버팀), 발은 막혀 덜 오므라짐
  // ballShare: 겹친 만큼 중 구슬이 밀려나는 비율 (나머지는 발이 막힘)
  function resolvePronsVsPile(po, ballShare, touched) {
    for (const c of capsules) {
      if (c.delay > 0) continue;
      if (Math.hypot(c.x + c.ox - crane.x, c.z + c.oz - crane.z) > 1.3) continue;
      const cs = prongContacts(ballPos(c), c.r, po);
      for (const k of cs) {
        // 구슬 밀기 (아래로는 거의 못 감 — 더미가 받침)
        c.ox += k.n[0] * k.pen * ballShare;
        c.oz += k.n[2] * k.pen * ballShare;
        c.oy = Math.max(-0.04, c.oy + k.n[1] * k.pen * ballShare);
        c.vx += k.n[0] * k.pen * ballShare * 30;
        c.vz += k.n[2] * k.pen * ballShare * 30;
        // 발 막기: 남은 겹침만큼 다시 벌어짐
        po[k.i] = Math.min(PHYS.openMax, po[k.i] + (k.pen * (1 - ballShare)) / (OPEN_TO_DIST * CLAW_S));
        if (touched) {
          touched.set(c, (touched.get(c) || new Set()).add(k.i));
        }
      }
    }
  }

  // 낙하 중 멈출 높이 판단: 몸통이 구슬 윗면에 닿거나, 발이 구슬을 깊게 찌르거나, 바닥
  function dropBlocked() {
    const K = CLAW_S;
    const bodyR = 0.17 * K;
    for (const c of capsules) {
      if (c.delay > 0) continue;
      const p = ballPos(c);
      const d = Math.hypot(p[0] - crane.x, p[2] - crane.z);
      // 몸통 바닥(구슬 중심이 포켓에 있을 때 구슬 윗면과 맞닿는 높이)
      if (d < c.r + bodyR) {
        const top = d < c.r ? p[1] + Math.sqrt(c.r * c.r - d * d) : p[1];
        if (crane.hubY - (HOLD_DY - c.r) <= top) return true;
      }
    }
    // 발 끝이 구슬을 위에서 찍음 (말랑한 더미라 조금은 파고듦)
    for (const c of capsules) {
      if (c.delay > 0) continue;
      const cs = prongContacts(ballPos(c), c.r, crane.po);
      for (const k of cs) if (k.pen > 0.13 && k.n[1] < -0.3) return true;
    }
    return crane.hubY <= 0.95 * K + 0.02;
  }

  function startGrabAnim(prize, playerLabel, canMiss, playerId) {
    if (anim) return;
    anim = {
      t: 0, phase: 'open', pt: 0,
      prize, playerLabel, playerId, canMiss: !!canMiss,
      cx: crane.x, cz: crane.z,
      vy: 0, impactV: 0, landY: crane.hubY,
      startHub: crane.hubY,
      stall: 0,
      grabbed: null,     // 쥔 구슬의 더미 정보 (색·모양·원래 자리)
      ball: null,        // 쥔 구슬 자유 물체 { x,y,z, vx,vy,vz, r }
      color: brandColor(), variant: 0, kind: '',
      held: false, dropped: false, droppedSent: false, outcomePending: false, slipped: false,
      capsulePos: null
    };
    crane.po = [crane.open, crane.open, crane.open];
  }

  // 쥔 구슬이 빠짐 → 원래 자리 쪽으로 중력 낙하해 더미로 돌아감 (통통 튐)
  function slipBall(a, why) {
    const b = a.ball, c = a.grabbed;
    if (!b || !c) return;
    c.ox = b.x - c.x; c.oz = b.z - c.z; c.oy = 0;
    c.vx = b.vx * 0.5; c.vz = b.vz * 0.5; c.vy = 0;
    c.dy = Math.max(0, b.y - c.y); c.dvy = Math.min(0, b.vy); c.delay = 0; c.bounces = 0;
    capsules.push(c);
    a.ball = null; a.held = false; a.capsulePos = null; a.slipped = true;
    a.grabbed = null;
    Sound.clack();
    nudgePile(c.x, c.z, 0.4);
  }

  // 쥔 구슬 물리 한 단계: 중력 → 발 충돌체에 얹힘 → 감쇠
  function stepHeldBall(a, dt) {
    const b = a.ball;
    // 집게(포켓)가 이번 프레임에 움직인 속도 — 닿은 손가락이 마찰로 구슬을 함께 끌고 감
    const pcNow = pocketCenter();
    const cv = a.lastPc ? [(pcNow[0] - a.lastPc[0]) / dt, (pcNow[1] - a.lastPc[1]) / dt, (pcNow[2] - a.lastPc[2]) / dt] : [0, 0, 0];
    a.lastPc = pcNow;
    const steps = 4, h = dt / steps;
    for (let s = 0; s < steps; s++) {
      b.vy -= PHYS.ballGravity * h;
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      // 발은 계속 살짝 조이는 힘을 줌 (쥐는 토크)
      for (let i = 0; i < 3; i++) crane.po[i] = Math.max(PHYS.openMin, crane.po[i] - PHYS.holdSqueeze * h);
      const cs = prongContacts([b.x, b.y, b.z], b.r, crane.po);
      for (const k of cs) {
        // 구슬 85%, 발 15% 나눠서 겹침 풀기 (모터가 잡고 있어 발은 조금만 벌어짐)
        const share = 0.85;
        b.x += k.n[0] * k.pen * share; b.y += k.n[1] * k.pen * share; b.z += k.n[2] * k.pen * share;
        crane.po[k.i] = Math.min(PHYS.openMax, crane.po[k.i] + (k.pen * (1 - share)) / (OPEN_TO_DIST * CLAW_S));
        linkProngs(crane.po);
        // 닿은 방향 속도 제거 + 마찰(접선 속도 줄임)
        const vn = b.vx * k.n[0] + b.vy * k.n[1] + b.vz * k.n[2];
        if (vn < 0) { b.vx -= vn * k.n[0]; b.vy -= vn * k.n[1]; b.vz -= vn * k.n[2]; }
        // 마찰: 닿은 손가락 속도 쪽으로 구슬 속도가 따라감 (젖빛 유리라 적당히 미끄러움)
        const mu = PHYS.friction * 0.35;
        b.vx = lerp(b.vx, cv[0], mu); b.vz = lerp(b.vz, cv[2], mu);
        if (cv[1] > 0) b.vy = Math.max(b.vy, lerp(b.vy, cv[1], mu));
      }
      // 몸통 바닥에 머리가 닿으면 막힘
      const pc = pocketCenter();
      const topLimit = pc[1] + 0.02;
      if (b.y > topLimit) { b.y = topLimit; if (b.vy > 0) b.vy = 0; }
      const damp = Math.exp(-PHYS.damping * h);
      b.vx *= damp; b.vy *= damp; b.vz *= damp;
    }
    a.capsulePos = [b.x, b.y, b.z];
    // 손 밖으로 빠졌는지 (포켓 아래로 많이 처지거나 옆으로 벗어남)
    const pc = pocketCenter();
    const off = Math.hypot(b.x - pc[0], b.z - pc[2]);
    if (b.y < pc[1] - b.r * 1.1 || off > b.r * 1.15) {
      if (!a.canMiss) {   // 서버 모드(무조건 당첨)는 놓치지 않게 붙잡아 둠
        b.x = pc[0]; b.y = pc[1]; b.z = pc[2]; b.vx = b.vy = b.vz = 0;
      } else {
        slipBall(a, 'fell');
      }
    }
  }

  function removeCapsule(c) {
    const i = capsules.indexOf(c);
    if (i >= 0) capsules.splice(i, 1);
    nudgePile(c.x, c.z, 1.4);
  }

  function updateCrane(dt) {
    if (anim) { updateAnim(dt); return; }
    if (intro.state !== 'done') {
      // 구슬이 모두 자리 잡으면 집게가 위에서 스르륵 내려와 살짝 출렁이며 멈춤
      crane.open = lerp(crane.open, 0.55, Math.min(1, dt * 6));
      crane.po[0] = crane.po[1] = crane.po[2] = crane.open;
      if (intro.state === 'wait') {
        crane.hubY = BOX.top + 2.4;
        if (pileSettled()) { intro.t += dt; if (intro.t > 0.35) { intro.state = 'enter'; intro.t = 0; } }
      } else {
        intro.t += dt;
        const k = Math.min(1, intro.t / 1.3);
        const e = 1 - Math.pow(1 - k, 3);
        crane.hubY = lerp(BOX.top + 2.4, REST_Y, e) + Math.sin(k * Math.PI * 3) * (1 - k) * 0.06;
        crane.swayV += Math.sin(intro.t * 9) * (1 - k) * 0.6 * dt;
        if (k >= 1) { intro.state = 'done'; crane.hubY = REST_Y; }
      }
      crane.swayV *= Math.exp(-4 * dt); crane.sway += crane.swayV * dt;
      return;
    }

    const ix = clamp(input.x + kb.x + tp.x, -1, 1);
    const iz = clamp(input.z + kb.z + tp.z, -1, 1);
    const speed = 2.55;

    const tvx = ix * speed;
    const tvz = iz * speed;
    const accel = Math.min(1, dt * 9);
    crane.vx += (tvx - crane.vx) * accel;
    crane.vz += (tvz - crane.vz) * accel;

    const prevX = crane.x;
    crane.x = clamp(crane.x + crane.vx * dt, -(BOX.hx - 0.4), BOX.hx - 0.4);
    crane.z = clamp(crane.z + crane.vz * dt, -(BOX.hz - 0.12), 1.34);   // 맨 뒤 벽까지
    crane.sway = lerp(crane.sway, (crane.x - prevX) * 6, Math.min(1, dt * 8));
    crane.hubY = lerp(crane.hubY, REST_Y + Math.sin(nowSec() * 1.4) * 0.02, Math.min(1, dt * 4));
    crane.open = lerp(crane.open, 0.55, Math.min(1, dt * 6));
    crane.po[0] = crane.po[1] = crane.po[2] = crane.open;
  }

  function updateAllCranes(dt) {
    if (!hookStates.size) {
      updateCrane(dt);
      return;
    }
    for (const hook of hookStates.values()) {
      withHookState(hook, () => updateCrane(dt));
    }
  }

  function updateAnim(dt) {
    const a = anim;
    a.t += dt;
    a.pt += dt;
    const prevX = crane.x, prevZ = crane.z, prevHub = crane.hubY;
    const next = (ph) => { a.phase = ph; a.pt = 0; };
    const allPo = (v) => { crane.po[0] = crane.po[1] = crane.po[2] = v; };

    switch (a.phase) {
      case 'open': {          // 1) 버튼 → 집게가 덜컥 벌어짐 (아직 안 떨어짐)
        const k = Math.min(1, a.pt / 0.28);
        allPo(lerp(0.55, PHYS.openMax, easeOut(k)));
        crane.hubY = a.startHub + Math.sin(k * Math.PI) * 0.03;
        if (k >= 1) next('drop');
        break;
      }
      case 'drop': {          // 2) 중력 가속 수직 낙하 — 등속이 아니라 점점 빨라짐
        const steps = 3, h = dt / steps;
        for (let s = 0; s < steps; s++) {
          a.vy -= PHYS.gravity * h;
          crane.hubY += a.vy * h;
          if (dropBlocked()) {
            a.impactV = Math.min(3.5, -a.vy);
            a.vy = 0;
            a.landY = crane.hubY;
            Sound.thud();
            nudgePile(crane.x, crane.z, 0.5 + a.impactV * 0.3);   // 쿵! 주변이 튐
            next('impact');
            break;
          }
        }
        pushPile(crane.x, crane.z, crane.hubY - 0.95 * CLAW_S, PHYS.openMax, dt, null);
        resolvePronsVsPile(crane.po, 0.9, null);   // 내려가며 발이 구슬을 비집음
        break;
      }
      case 'impact': {        // 3) 충격 반동 — 감쇠 진동 후 살짝 가라앉음
        const k = a.pt / 0.36;
        const amp = 0.045 * a.impactV;
        crane.hubY = a.landY + Math.exp(-k * 4.5) * Math.sin(k * Math.PI * 2.4) * amp - 0.025 * Math.min(1, k * 2);
        for (let i = 0; i < 3; i++) crane.po[i] = PHYS.openMax + Math.exp(-k * 4) * Math.sin(k * Math.PI * 3 + i) * 0.05;
        if (k >= 1) { a.landY = crane.hubY; next('close'); }
        break;
      }
      case 'close': {         // 4) 모터가 발 3개를 오므림 → 닿으면 각각 막힘
        crane.hubY = a.landY;
        const before = crane.po.slice();
        for (let i = 0; i < 3; i++) crane.po[i] = Math.max(PHYS.openMin, crane.po[i] - PHYS.closeSpeed * dt);
        const touched = new Map();
        // 발이 구슬을 밀고(55%) 발도 막힘(45%) — 구슬을 끌어오는 보정은 없음
        for (let it = 0; it < 3; it++) { resolvePronsVsPile(crane.po, 0.55, touched); linkProngs(crane.po); }
        const moved = Math.abs(crane.po[0] - before[0]) + Math.abs(crane.po[1] - before[1]) + Math.abs(crane.po[2] - before[2]);
        a.stall = moved < 0.004 ? a.stall + dt : 0;
        a.lastTouched = touched;
        const done = crane.po.every((v) => v <= PHYS.openMin + 1e-3) || a.stall > 0.14 || a.pt > 1.1;
        if (done) {
          // 판정: 발 2개 이상 닿은 구슬 중, 중심이 포켓 반경 안에 있는 것
          const pc = pocketCenter();
          let best = null, bestOff = Infinity;
          touched.forEach((set, c) => {
            const p = ballPos(c);
            const off = Math.hypot(p[0] - pc[0], p[2] - pc[2]);
            if (set.size >= 2 && off < bestOff) { best = c; bestOff = off; }
          });
          if (!best && !a.canMiss) {
            let nearestOff = Infinity;
            for (const c of capsules) {
              const p = ballPos(c);
              const off = Math.hypot(p[0] - pc[0], p[2] - pc[2]);
              if (off < nearestOff) { best = c; nearestOff = off; }
            }
            if (best) {
              best.x = pc[0]; best.y = pc[1]; best.z = pc[2];
              best.ox = best.oy = best.oz = best.dy = best.dvy = 0;
              best.vx = best.vy = best.vz = 0;
            }
          }
          let ok = false;
          if (best) {
            if (!a.canMiss) {
              ok = true;
            } else {
              const pocket = best.r * PHYS.pocketR;
              const centered = 1 - bestOff / pocket;                   // 1 = 정중앙, 0 = 포켓 끝
              const contacts = touched.get(best);
              const hold = contacts
                ? PHYS.gripTorque * PHYS.friction * Math.max(0, centered) * (contacts.size / 3)
                : 0;
              ok = !!contacts && contacts.size >= 2 && bestOff < pocket &&
                hold * 2.2 >= PHYS.ballWeight * PHYS.friction;
            }
          }
          if (ok) {
            const p = ballPos(best);
            a.ball = { x: p[0], y: p[1], z: p[2], vx: 0, vy: 0, vz: 0, r: best.r };
            a.grabbed = best;
            a.color = best.color;
            a.variant = best.variant || 0;
            a.kind = best.kind || '';
            const capsuleIndex = capsules.indexOf(best);
            if (capsuleIndex >= 0) capsules.splice(capsuleIndex, 1);
            a.held = true;
            a.capsulePos = p;
            Sound.clack();
            next('tense');
          } else {
            // 헛잡음: 발끝이 매끈한 곡면을 스치며 끝까지 오므라듦, 구슬은 밀려 굴러감
            a.slipped = true;
            if (best || touched.size) Sound.clack();
            next('graze');
          }
        }
        break;
      }
      case 'graze': {         // 4-b) 헛돌기: 발이 미끄러지며 빈손으로 닫힘
        for (let i = 0; i < 3; i++) crane.po[i] = Math.max(PHYS.openMin, crane.po[i] - PHYS.closeSpeed * 1.2 * dt);
        resolvePronsVsPile(crane.po, 1.0, null);   // 이번엔 발이 이기고 구슬이 밀려남
        linkProngs(crane.po);
        if (a.pt > 0.35) next('tense');
        break;
      }
      case 'tense': {         // 5) 줄이 팽팽해짐 — 무거우면 더 오래 버팀
        const dur = a.held ? 0.28 : 0.12;
        const k = Math.min(1, a.pt / dur);
        crane.hubY = a.landY - (a.held ? 0.03 : 0.008) * Math.sin(k * Math.PI);
        if (a.held) stepHeldBall(a, dt);
        if (k >= 1) next('lift');
        break;
      }
      case 'lift': {          // 6) 들어 올림 — 쥐었으면 천천히 묵직하게(easeInQuad로 시작)
        const dur = a.held ? 1.05 : 0.7;
        const k = Math.min(1, a.pt / dur);
        const e = a.held ? (k < 0.35 ? (k * k) / 0.35 * 0.5 : 0.35 * 0.5 + (k - 0.35) / 0.65 * (1 - 0.175) * (1 - Math.pow(1 - (k - 0.35) / 0.65, 2) * 0.35)) : easeInOut(k);
        crane.hubY = lerp(a.landY, REST_Y, clamp(e, 0, 1));
        if (a.held) {
          // 와이어 흔들림: 구슬이 처지는 만큼 줄이 출렁
          crane.swayV += (a.ball ? (a.ball.x - crane.x) * -6 : 0) * dt + (Math.random() - 0.5) * 0.4 * dt;
          stepHeldBall(a, dt);
          if (k < 0.3) nudgePile(a.cx, a.cz, 0.08);
        }
        if (k >= 1) next(a.held ? 'exit' : 'missHome');
        break;
      }
      case 'exit': {          // 7) 구슬을 쥔 채 위로 계속 올라가 화면 밖으로 사라짐
        const k = Math.min(1, a.pt / 0.95);
        crane.hubY = lerp(REST_Y, BOX.top + 2.8, k * k);   // 점점 빨라지며 위로
        if (a.held) stepHeldBall(a, dt);
        if (!a.held) { next('missHome'); break; }        // 올라가다 미끄러지면 놓침
        if (k >= 1) {
          // 화면 밖으로 사라짐 = 뽑기 성공
          a.held = false; a.ball = null; a.capsulePos = null; a.dropped = true;
          if (!a.droppedSent) {
            if (a.kind === 'gift-box') {
              a.droppedSent = true;
              reportGrabOutcome(a, true);
            } else {
              a.outcomePending = true;
            }
          }
          next('reenter');
        }
        break;
      }
      case 'reenter': {       // 8) 빈 집게가 위에서 다시 내려와 제자리
        allPo(0.55);
        const k = Math.min(1, a.pt / 1.2);
        const e = 1 - Math.pow(1 - k, 3);
        crane.hubY = lerp(BOX.top + 2.4, REST_Y, e) + Math.sin(k * Math.PI * 3) * (1 - k) * 0.05;
        if (k >= 1) {
          crane.hubY = REST_Y;
          if (a.outcomePending && !a.droppedSent) {
            a.droppedSent = true;
            reportGrabOutcome(a, true);
          }
          anim = null; crane.open = 0.55; return;
        }
        break;
      }
      case 'travel': {        // (예전 배출구 이동 — 지금은 쓰지 않음) — 출발·정지 때 구슬이 관성으로 흔들림
        const k = Math.min(1, a.pt / 0.95);
        const e = easeInOut(k);
        crane.x = lerp(a.cx, CHUTE_C[0], e);
        crane.z = lerp(a.cz, CHUTE_C[2] - 0.05, e);
        crane.hubY = REST_Y + Math.sin(k * Math.PI) * 0.03;
        if (a.held) stepHeldBall(a, dt);
        if (!a.held) { next('missHome'); break; }
        if (k >= 1) next('release');
        break;
      }
      case 'release': {       // 8) 배출구 위에서 발을 벌림 → 구슬이 중력으로 떨어짐
        const k = Math.min(1, a.pt / 0.5);
        crane.hubY = lerp(REST_Y, REST_Y - 0.4, easeInOut(Math.min(1, k * 1.6)));
        if (k > 0.45) for (let i = 0; i < 3; i++) crane.po[i] = Math.min(1.1, crane.po[i] + 2.2 * dt);
        if (a.held && a.ball) stepHeldBall(a, dt);
        if (a.held && a.ball) {
          // 발이 벌어져 구슬이 빠져나가면 배출구로 낙하
          const pc = pocketCenter();
          if (!a.dropped && (k > 0.8 || a.ball.y < pc[1] - a.ball.r * 0.6)) {
            a.dropped = true;
            const b = a.ball;
            falling = { x: b.x, y: b.y, z: b.z, vy: Math.min(0, b.vy), prize: a.prize, color: a.color, variant: a.variant, kind: a.kind, life: 1 };
            a.capsulePos = null; a.held = false; a.ball = null;
            Sound.thud();
          }
        }
        if (k >= 1) {
          if (a.dropped && !a.droppedSent) {
            a.droppedSent = true;
            reportGrabOutcome(a, true);
          }
          next(a.dropped ? 'home' : 'missHome');
        }
        break;
      }
      case 'home': {
        const k = Math.min(1, a.pt / 0.7);
        const e = easeInOut(k);
        allPo(lerp(1.1, 0.55, e));
        crane.hubY = lerp(REST_Y - 0.4, REST_Y, e);
        crane.x = lerp(CHUTE_C[0], 0.9, e);
        crane.z = lerp(CHUTE_C[2] - 0.05, 0.25, e);
        if (k >= 1) { anim = null; crane.open = 0.55; return; }
        break;
      }
      case 'missHome': {      // 놓친 뒤: 빈손으로 제자리 높이로, 발을 다시 벌림
        if (!a.missFrom) a.missFrom = { y: crane.hubY, po: crane.po.slice() };
        const k = Math.min(1, a.pt / 0.55);
        crane.hubY = lerp(a.missFrom.y, REST_Y, easeInOut(k));
        for (let i = 0; i < 3; i++) crane.po[i] = lerp(a.missFrom.po[i], 0.55, easeInOut(k));
        if (k >= 1) {
          anim = null;
          crane.open = 0.55;
          if (!a.droppedSent) {
            a.droppedSent = true;
            reportGrabOutcome(a, false);
          }
          return;
        }
        break;
      }
    }

    // 와이어 진자 흔들림 (수평 이동 + 쥔 구슬 무게) — 감쇠 스프링
    const vx = (crane.x - prevX) / Math.max(dt, 1e-3);
    crane.swayV += (-vx * 0.35 - crane.sway) * 18 * dt;
    crane.swayV *= Math.exp(-4 * dt);
    crane.sway += crane.swayV * dt;
    crane.open = (crane.po[0] + crane.po[1] + crane.po[2]) / 3;
  }

  function heldPosition() {
    // 집게 몸통(흔들림 포함) 바로 아래, 손가락 사이
    const hx = crane.x + crane.sway * 0.12 * 0.4;
    return [hx, Math.max(0.5, crane.hubY - HOLD_DY), crane.z];
  }

  function updateFalling(dt) {
    if (!falling) return;
    falling.vy -= 8.5 * dt;
    falling.y += falling.vy * dt;
    if (falling.y < -0.55) {
      falling.life -= dt * 3;
      if (falling.life <= 0) falling = null;
    }
  }

  /* -------------------------------------------------------------- confetti */
  const particles = [];
  let ripples = [];

  function burstConfetti(origin, color) {
    const palette = [color, '#ffffff', '#ffd76a', '#45e9ff', '#ff4fa8', '#a78bfa'];
    for (let i = 0; i < 220; i++) {
      const a = rand(-Math.PI * 0.95, -Math.PI * 0.05);
      const sp = rand(220, 900);
      particles.push({
        x: origin.x + rand(-50, 50),
        y: origin.y + rand(-30, 30),
        vx: Math.cos(a) * sp * rand(0.35, 1),
        vy: Math.sin(a) * sp * rand(0.5, 1),
        w: rand(5, 13),
        h: rand(9, 24),
        rot: rand(0, TAU),
        vr: rand(-9, 9),
        color: palette[(Math.random() * palette.length) | 0],
        life: rand(3.6, 6.2),
        age: 0,
        round: Math.random() < 0.25
      });
    }
    ripples.push({ x: origin.x, y: origin.y, r: 10, life: 1, color });
    Sound.win();
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      p.vy += 620 * dt;
      p.vx *= 1 - 0.7 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.age > p.life || p.y > H + 80) particles.splice(i, 1);
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.life -= dt * 1.5;
      r.r += 900 * dt;
      if (r.life <= 0) ripples.splice(i, 1);
    }
  }

  function drawParticles() {
    fxc.clearRect(0, 0, W, H);
    for (const r of ripples) {
      fxc.beginPath();
      fxc.arc(r.x, r.y, r.r, 0, TAU);
      fxc.strokeStyle = rgba(r.color, Math.max(0, r.life) * 0.5);
      fxc.lineWidth = 6 * Math.max(0.2, r.life);
      fxc.stroke();
    }
    for (const p of particles) {
      const alpha = clamp(1 - (p.age - p.life + 0.9) / 0.9, 0, 1);
      fxc.save();
      fxc.globalAlpha = alpha;
      fxc.translate(p.x, p.y);
      fxc.rotate(p.rot);
      fxc.fillStyle = p.color;
      if (p.round) {
        fxc.beginPath();
        fxc.arc(0, 0, p.w * 0.6, 0, TAU);
        fxc.fill();
      } else {
        fxc.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * (0.5 + Math.abs(Math.cos(p.rot)) * 0.5));
      }
      fxc.restore();
    }
  }

  /* ----------------------------------------------------------------- draw */
  const clock = { t: 0 };

  function poly3(points, fill, stroke, lw) {
    const ps = [];
    for (const p of points) {
      const q = project(p);
      if (!q) return;
      ps.push(q);
    }
    ctx.beginPath();
    ps.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }

  function line3(a, b, color, lw, glowColor, glowSize) {
    const pa = project(a), pb = project(b);
    if (!pa || !pb) return;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.6, lw);
    ctx.lineCap = 'round';
    if (glowColor) { ctx.shadowColor = glowColor; ctx.shadowBlur = glowSize || 12; }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function drawBackdrop() {
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 아케이드 홀 배경 보케(Bokeh) 네온 조명들
    const bk = curTheme().bok;
    const bokehList = [
      { x: 0.14, y: 0.24, r: 0.16, c: `rgba(${bk[0]}, 0.16)` },
      { x: 0.86, y: 0.22, r: 0.18, c: `rgba(${bk[1]}, 0.15)` },
      { x: 0.22, y: 0.58, r: 0.14, c: `rgba(${bk[2]}, 0.12)` },
      { x: 0.78, y: 0.62, r: 0.15, c: `rgba(${bk[0]}, 0.11)` },
      { x: 0.50, y: 0.26, r: 0.36, c: `rgba(${bk[1]}, 0.16)` }
    ];
    const maxDim = Math.max(W, H);
    for (let i = 0; i < bokehList.length; i++) {
      const b = bokehList[i];
      const bx = W * b.x + Math.sin(clock.t * 0.4 + i) * 18;
      const by = H * b.y + Math.cos(clock.t * 0.35 + i) * 12;
      const br = maxDim * b.r;
      const bg = ctx.createRadialGradient(bx, by, 4, bx, by, br);
      bg.addColorStop(0, b.c);
      bg.addColorStop(0.55, b.c.replace(/[\d.]+\)$/, '0.04)'));
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
    }

    // 유광 아케이드 타일 바닥 & 원근 그리드 반사
    const fy = H * 0.82;
    const floorG = ctx.createLinearGradient(0, fy, 0, H);
    floorG.addColorStop(0, 'rgba(20, 12, 44, 0.0)');
    floorG.addColorStop(0.25, 'rgba(24, 15, 52, 0.72)');
    floorG.addColorStop(1, 'rgba(6, 4, 15, 0.96)');
    ctx.fillStyle = floorG;
    ctx.fillRect(0, fy, W, H - fy);

    const fg = ctx.createRadialGradient(W * 0.5, H * 0.88, 10, W * 0.5, H * 0.88, W * 0.48);
    fg.addColorStop(0, 'rgba(255, 79, 168, 0.24)');
    fg.addColorStop(0.42, 'rgba(69, 233, 255, 0.12)');
    fg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, fy - H * 0.15, W, H * 0.45);

    // 별 & 반짝이는 입자
    ctx.save();
    for (let i = 0; i < 46; i++) {
      const seed = i * 97.13;
      const x = ((Math.sin(seed) * 0.5 + 0.5) * W);
      const y = ((Math.cos(seed * 1.7) * 0.5 + 0.5) * H * 0.8);
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock.t * 1.6 + i));
      ctx.globalAlpha = 0.10 + tw * 0.22;
      ctx.fillStyle = i % 5 === 0 ? '#ff9bd4' : '#bcd6ff';
      ctx.beginPath();
      ctx.arc(x, y, (i % 7 === 0 ? 1.8 : 1.0), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawInterior() {
    const { hx, hz, top } = BOX;

    // 1) 뒷면 고급 아케이드 쇼케이스 백월 (네온 아치 + 별빛 미러 패널)
    const pTL = project([-hx, top, -hz]);
    const pBL = project([-hx, 0.02, -hz]);
    const bp = ctx.createLinearGradient(0, pTL ? pTL.y : 0, 0, pBL ? pBL.y : H);
    bp.addColorStop(0, '#271a5e');
    bp.addColorStop(0.45, '#191142');
    bp.addColorStop(0.85, '#100a2b');
    bp.addColorStop(1, '#09061a');
    if (backPhotoImage.complete && backPhotoImage.naturalWidth) {
      drawTexturedQuad([[-hx, 0.02, -hz], [hx, 0.02, -hz], [hx, top, -hz], [-hx, top, -hz]], backPhotoImage, null, true);
    } else {
      poly3([[-hx, 0.02, -hz], [hx, 0.02, -hz], [hx, top, -hz], [-hx, top, -hz]], bp);
    }
    if (wallImage.complete && wallImage.naturalWidth) {
      drawTexturedQuad([[-hx, 0, hz], [-hx, 0, -hz], [-hx, top, -hz], [-hx, top, hz]], wallImage, 'rgba(20,18,16,0.28)');
      drawTexturedQuad([[hx, 0, -hz], [hx, 0, hz], [hx, top, hz], [hx, top, -hz]], wallImage, 'rgba(20,18,16,0.36)');
    }

    // 뒷벽 다이아몬드 퀼팅/그리드 패턴 & 네온 몰딩
    for (let i = 1; i <= 5; i++) {
      const x = -hx + (i / 6) * (hx * 2);
      line3([x, 0.08, -hz + 0.01], [x, top - 0.08, -hz + 0.01], 'rgba(160, 140, 255, 0.07)', 1.1);
    }
    for (let i = 1; i <= 3; i++) {
      const y = 0.2 + i * 1.02;
      line3([-hx + 0.12, y, -hz + 0.02], [hx - 0.12, y, -hz + 0.02], 'rgba(170, 140, 255, 0.12)', 1.3);
    }

    // 뒷벽 중앙 네온 서클 엠블럼
    const backCenter = project([0, 2.25, -hz + 0.03]);
    if (backCenter) {
      ctx.save();
      const r1 = 1.35 * backCenter.s;
      const r2 = 1.05 * backCenter.s;
      const bgGlow = ctx.createRadialGradient(backCenter.x, backCenter.y, r2 * 0.2, backCenter.x, backCenter.y, r1 * 1.25);
      bgGlow.addColorStop(0, 'rgba(255, 90, 190, 0.18)');
      bgGlow.addColorStop(0.5, 'rgba(70, 220, 255, 0.10)');
      bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bgGlow;
      ctx.beginPath();
      ctx.arc(backCenter.x, backCenter.y, r1 * 1.25, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 110, 200, 0.24)';
      ctx.lineWidth = Math.max(1.4, backCenter.s * 0.022);
      ctx.beginPath();
      ctx.arc(backCenter.x, backCenter.y, r1, 0, TAU);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(80, 230, 255, 0.22)';
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = Math.max(1.2, backCenter.s * 0.016);
      ctx.beginPath();
      ctx.arc(backCenter.x, backCenter.y, r2, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // 2) 네 모서리 내부 수직 LED 네온 튜브 (실제 인형뽑기 기계의 화려한 코너 조명)
    const ledCorners = [
      [-hx + 0.07, -hz + 0.07, '#00A3FF', 'rgba(0,163,255,0.75)'],
      [ hx - 0.07, -hz + 0.07, '#00A3FF', 'rgba(0,163,255,0.75)'],
      [-hx + 0.07,  hz - 0.07, '#E10098', 'rgba(225,0,152,0.75)'],
      [ hx - 0.07,  hz - 0.07, '#E10098', 'rgba(225,0,152,0.75)']
    ];
    for (const [lx, lz, lcol, lglow] of ledCorners) {
      line3([lx, 0.06, lz], [lx, top - 0.08, lz], lcol, 3.2, lglow, 18);
      line3([lx, 0.06, lz], [lx, top - 0.08, lz], '#ffffff', 1.1);
    }

    // 천장 LED 라이트 바 (크게 보기에서는 안 보이게 — 벽이 위로 길게 이어지도록)
    if (((S.uiSettings || {}).view === 'machine')) for (const [yy, col, glow] of [
      [3.92, 'rgba(255, 175, 235, 0.85)', 'rgba(255, 79, 168, 0.7)'],
      [3.76, 'rgba(155, 240, 255, 0.75)', 'rgba(69, 233, 255, 0.65)']
    ]) {
      line3([-hx + 0.16, yy, hz - 0.12], [hx - 0.16, yy, hz - 0.12], col, 3.0, glow, 24);
      line3([-hx + 0.16, yy, -hz + 0.12], [hx - 0.16, yy, -hz + 0.12], col, 2.2, glow, 16);
    }

    // 3) 천장에서 내려오는 볼류메트릭 스포트라이트 빔
    const spTop = project([0, top, 0]);
    const spBot = project([0, 0, 0]);
    if (spTop && spBot) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const beamG = ctx.createLinearGradient(0, spTop.y, 0, spBot.y);
      beamG.addColorStop(0, 'rgba(210, 190, 255, 0.11)');
      beamG.addColorStop(0.6, 'rgba(170, 140, 255, 0.04)');
      beamG.addColorStop(1, 'rgba(170, 140, 255, 0)');
      ctx.fillStyle = beamG;
      ctx.beginPath();
      ctx.moveTo(spTop.x - 1.9 * spTop.s, spTop.y);
      ctx.lineTo(spTop.x + 1.9 * spTop.s, spTop.y);
      ctx.lineTo(spBot.x + 3.1 * spBot.s, spBot.y);
      ctx.lineTo(spBot.x - 3.1 * spBot.s, spBot.y);
      ctx.closePath();
      ctx.fill();

      const g2 = ctx.createRadialGradient(spBot.x, spBot.y - 0.7 * spBot.s, 4, spBot.x, spBot.y, 3.5 * spBot.s);
      g2.addColorStop(0, 'rgba(210, 185, 255, 0.16)');
      g2.addColorStop(1, 'rgba(180, 160, 255, 0)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.ellipse(spBot.x, spBot.y, 3.3 * spBot.s, 1.55 * spBot.s, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // 옆면 유리
    poly3([[-hx, 0, -hz], [-hx, 0, hz], [-hx, top, hz], [-hx, top, -hz]], 'rgba(130, 180, 255, 0.06)');
    poly3([[hx, 0, -hz], [hx, 0, hz], [hx, top, hz], [hx, top, -hz]], 'rgba(255, 130, 225, 0.055)');

    // 4) 내부 바닥 (체커보드/스테이지 플로어 + 메탈릭 몰딩)
    const floor = [[-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz]];
    if (wallImage.complete && wallImage.naturalWidth) drawTexturedQuad(floor, wallImage, 'rgba(150, 220, 255, 0.25)');
    else {
      const fc = project([0, 0, 0]);
      if (fc) {
        const g = ctx.createRadialGradient(fc.x, fc.y, 4, fc.x, fc.y, 4.3 * fc.s);
        g.addColorStop(0, '#2e2166');
        g.addColorStop(0.55, '#1a1242');
        g.addColorStop(1, '#0d0926');
        poly3(floor, g, 'rgba(150, 220, 255, 0.25)', 1.5);
      }
    }

  }

  // 경품 배출구 — 구슬 더미보다 앞에 있으므로 구슬을 그린 뒤에 그림
  // part: 'back' = 바닥 구멍 + 안쪽 두 벽(구슬 쪽), 'front' = 앞쪽 두 벽 + 테두리
  const CH_H = 0.78;
  function drawChute(part) {
    const { x0, x1, z0, z1 } = CHUTE;
    const H = CH_H;
    if (part === 'back') {
      const hole = [[x0, 0.008, z0], [x1, 0.008, z0], [x1, 0.008, z1], [x0, 0.008, z1]];
      poly3(hole, 'rgba(6, 4, 18, 0.97)', 'rgba(0, 163, 255, 0.7)', 2);
      const hc = project([CHUTE_C[0], 0.02, CHUTE_C[2]]);
      if (hc) {
        ctx.save();
        const hg = ctx.createRadialGradient(hc.x, hc.y, 0, hc.x, hc.y, 0.5 * hc.s);
        hg.addColorStop(0, 'rgba(255, 214, 0, 0.22)');
        hg.addColorStop(1, 'rgba(255, 214, 0, 0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.ellipse(hc.x, hc.y, 0.5 * hc.s, 0.2 * hc.s, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      // 구슬 쪽 두 벽 — 젖빛 아크릴 (뒤의 구슬이 은은하게 비쳐 보임)
      const wallG = (pts) => {
        const pa = project(pts[0]), pb = project(pts[3]);
        if (!pa || !pb) return 'rgba(200,235,255,0.16)';
        const g = ctx.createLinearGradient(0, pb.y, 0, pa.y);
        g.addColorStop(0, 'rgba(220,240,255,0.30)');
        g.addColorStop(1, 'rgba(160,215,255,0.12)');
        return g;
      };
      const wBack = [[x0, 0, z0], [x1, 0, z0], [x1, H, z0], [x0, H, z0]];
      const wLeft = [[x0, 0, z0], [x0, 0, z1], [x0, H, z1], [x0, H, z0]];
      poly3(wBack, wallG(wBack), 'rgba(160, 225, 255, 0.55)', 1.4);
      poly3(wLeft, wallG(wLeft), 'rgba(160, 225, 255, 0.65)', 1.4);
    } else {
      // 앞쪽 두 벽 — 낮고 투명하게
      const wFront = [[x0, 0, z1], [x1, 0, z1], [x1, H * 0.55, z1], [x0, H * 0.55, z1]];
      const wRight = [[x1, 0, z0], [x1, 0, z1], [x1, H * 0.55, z1], [x1, H * 0.55, z0]];
      poly3(wRight, 'rgba(200, 235, 255, 0.10)', 'rgba(160, 225, 255, 0.45)', 1.2);
      poly3(wFront, 'rgba(200, 235, 255, 0.14)', 'rgba(160, 225, 255, 0.5)', 1.2);
      // 테두리 네온 (똑똑똑 색: 하늘·분홍)
      const cc = (((S.uiSettings || {}).skin) === 'concrete');
      const e1 = cc ? 'rgba(235,235,230,0.8)' : '#7fd3ff', g1 = cc ? null : 'rgba(0,163,255,0.8)';
      const e2 = cc ? 'rgba(215,194,125,0.9)' : '#ff6fc8', g2 = cc ? null : 'rgba(225,0,152,0.8)';
      line3([x0, H, z0], [x1, H, z0], e1, 2.4, g1, 12);
      line3([x0, H, z0], [x0, H, z1], e1, 2.4, g1, 12);
      line3([x1, H, z0], [x1, H * 0.55, z0], 'rgba(160,225,255,0.6)', 1.4);
      line3([x0, H, z1], [x0, H * 0.55, z1], 'rgba(160,225,255,0.6)', 1.4);
      line3([x0, H * 0.55, z1], [x1, H * 0.55, z1], e2, 2.4, g2, 12);
      line3([x1, H * 0.55, z0], [x1, H * 0.55, z1], e2, 2.4, g2, 12);
    }
  }

  function drawFloorShadow() {
    const c = project([0, 0.0, 0]);
    if (!c) return;
    ctx.save();
    ctx.translate(c.x, c.y + 12 * (c.s / 100));
    ctx.scale(1, 0.32);
    const r = 3.7 * c.s;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, 'rgba(0,0,0,0.65)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // part: 'far' = 집게보다 뒤(멀리) 있는 구슬, 'near' = 집게보다 앞 구슬, 없으면 전부
  function drawCapsules(part) {
    const cp = project([crane.x, Math.min(crane.hubY - 0.6, 1.2), crane.z]);
    const clawZ = cp ? cp.z : 0;
    const list = [];
    for (const c of capsules) {
      if (c.delay > 0) continue; // 아직 쏟아지기 전
      const p = project([c.x + c.ox, c.y + c.oy + (c.dy || 0), c.z + c.oz]);
      if (!p) continue;
      if (part === 'far' && p.z < clawZ) continue;
      if (part === 'near' && p.z >= clawZ) continue;
      list.push({ c, p });
    }
    list.sort((a, b) => b.p.z - a.p.z);

    for (const { c, p } of list) {
      const R = c.r * p.s;
      if (R < 0.7) continue;
      const spr = capsuleSprite(c.color, c.variant, c.kind);
      // 접지 그림자
      // 젖빛 유리 아래로 구슬 색이 은은하게 번지는 빛
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.translate(p.x, p.y + R * 0.8);
      ctx.scale(1, 0.38);
      const lg = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.3);
      lg.addColorStop(0, (((S.uiSettings || {}).skin) === 'concrete') ? '#fff4d8' : (c.color || '#ffffff'));
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.3, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.translate(p.x, p.y + R * 0.72);
      ctx.scale(1, 0.42);
      const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.15);
      sg.addColorStop(0, 'rgba(0,0,0,0.85)');
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.15, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.drawImage(spr, p.x - R, p.y - R, R * 2, R * 2);
    }
  }

  function drawHeldCapsule(pos, color, scale, variant, kind) {
    const p = project(pos);
    if (!p) return;
    const R = PILE.r * p.s * (scale || 1);
    const spr = capsuleSprite(color, variant, kind);
    ctx.drawImage(spr, p.x - R, p.y - R, R * 2, R * 2);
  }

  function drawAimRing() {
    const p = project([crane.x, 0.36, crane.z]);
    if (!p) return;
    const rx = 0.34 * p.s;
    const ry = 0.34 * p.s * Math.sin(cam.pitch) * 0.95;
    const active = anim !== null;
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -clock.t * 22;
    ctx.strokeStyle = active ? 'rgba(255,215,106,0.85)' : 'rgba(69,233,255,0.55)';
    ctx.lineWidth = Math.max(1.2, p.s * 0.012);
    ctx.shadowColor = active ? 'rgba(255,215,106,0.9)' : 'rgba(69,233,255,0.8)';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // 조준점
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2, p.s * 0.018), 0, TAU);
    ctx.fillStyle = active ? 'rgba(255,215,106,0.9)' : 'rgba(69,233,255,0.8)';
    ctx.fill();
  }

  function drawHookName(name, position) {
    const p = project(position);
    if (!p || !name) return;
    ctx.save();
    ctx.font = `700 ${clamp(p.s * 0.11, 11, 18)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = String(name).slice(0, 24);
    const width = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(7, 12, 28, 0.82)';
    roundRect(p.x - width / 2, p.y - 28, width, 24, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, p.x, p.y - 11);
    ctx.restore();
  }

  function drawCrane() {
    const railX = BOX.hx - 0.16;
    const railY = 3.96;
    const zNear = BOX.hz - 0.12;
    const fullView = ((S.uiSettings || {}).view !== 'machine');
    const bz = crane.z;
    if (!fullView) {

    // 상단 레일
    line3([-railX, railY, -zNear], [-railX, railY, zNear], 'rgba(180,190,225,0.55)', 3);
    line3([railX, railY, -zNear], [railX, railY, zNear], 'rgba(180,190,225,0.55)', 3);

    // 브리지
    line3([-railX, railY, bz], [railX, railY, bz], 'rgba(205,215,245,0.85)', 5, 'rgba(150,200,255,0.35)', 10);
    line3([-railX, railY + 0.06, bz], [railX, railY + 0.06, bz], 'rgba(255,255,255,0.35)', 1.4);

    // 트롤리
    const tp = project([crane.x, railY, bz]);
    if (tp) {
      const w = 0.30 * tp.s, h = 0.16 * tp.s;
      const g = ctx.createLinearGradient(tp.x - w, tp.y - h, tp.x + w, tp.y + h);
      g.addColorStop(0, '#e8ecff');
      g.addColorStop(0.5, '#8f9ac4');
      g.addColorStop(1, '#4a5273');
      ctx.fillStyle = g;
      roundRect(tp.x - w, tp.y - h * 0.8, w * 2, h * 1.6, h * 0.5);
      ctx.fill();
    }
    }   // 크게 보기: 레일·브리지·트롤리 없이 위에서 내려오는 줄만

    // 케이블 (코일 스프링 + 강철 와이어 질감)
    const swayX = crane.sway * 0.12;
    const cableTop = fullView ? [crane.x, BOX.top + 2.5, bz] : [crane.x, railY - 0.02, bz];
    const cableBot = [crane.x + swayX, crane.hubY + 0.15, crane.z];
    line3(cableTop, cableBot, 'rgba(90, 105, 145, 0.85)', Math.max(2.2, project(cableTop) ? project(cableTop).s * 0.022 : 3.2));
    line3(cableTop, cableBot, 'rgba(240, 248, 255, 0.9)', Math.max(1.0, project(cableTop) ? project(cableTop).s * 0.009 : 1.4));

    // 집게 본체 (실사 크롬 실린더 + 네온 파워 링 + 하단 황동 피벗 캡)
    const hp = project([crane.x + swayX * 0.4, crane.hubY, crane.z]);
    const concreteClaw = (((S.uiSettings || {}).skin) === 'concrete');
    if (hp && concreteClaw) {
      // 하얀 마디 원통 (사진처럼 세로로 긴 몸통) + 금색 띠
      const r = 0.11 * CLAW_S * hp.s;
      const top = project([crane.x + swayX * 0.4, crane.hubY + 0.62 * CLAW_S, crane.z]);
      const yTop = top ? top.y : hp.y - r * 6;
      const n = 9;
      for (let i = 0; i < n; i++) {
        const y0 = lerp(yTop, hp.y, i / n), y1 = lerp(yTop, hp.y, (i + 1) / n);
        const g = ctx.createLinearGradient(hp.x - r, 0, hp.x + r, 0);
        g.addColorStop(0, '#c9c3b6'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(1, '#a9a396');
        ctx.fillStyle = g;
        roundRect(hp.x - r, y0 + 0.6, r * 2, (y1 - y0) - 1.2, r * 0.35);
        ctx.fill();
      }
      // 금색 띠 (위·아래)
      for (const yy of [yTop - r * 0.25, hp.y - r * 0.1]) {
        const gg = ctx.createLinearGradient(hp.x - r * 1.15, 0, hp.x + r * 1.15, 0);
        gg.addColorStop(0, '#8a7334'); gg.addColorStop(0.4, '#f1dc8e'); gg.addColorStop(1, '#7b652a');
        ctx.fillStyle = gg;
        roundRect(hp.x - r * 1.15, yy, r * 2.3, r * 0.5, r * 0.2);
        ctx.fill();
      }
      // 아래 관절 박스 (짙은 금속)
      ctx.fillStyle = '#3b3a38';
      roundRect(hp.x - r * 0.9, hp.y + r * 0.35, r * 1.8, r * 0.9, r * 0.25);
      ctx.fill();
    }
    if (hp && !concreteClaw) {
      const r = 0.23 * CLAW_S * hp.s;
      const g = ctx.createLinearGradient(hp.x - r, hp.y, hp.x + r, hp.y);
      g.addColorStop(0, '#4a5578');
      g.addColorStop(0.22, '#f8fbff');
      g.addColorStop(0.45, '#99a7cf');
      g.addColorStop(0.7, '#2d344d');
      g.addColorStop(0.88, '#cfd8f7');
      g.addColorStop(1, '#3b4361');

      // 상단 캡
      ctx.beginPath();
      ctx.ellipse(hp.x, hp.y - r * 0.34, r * 0.72, r * 0.32, 0, 0, TAU);
      ctx.fillStyle = g;
      ctx.fill();

      // 메인 크롬 하우징 몸통
      ctx.beginPath();
      ctx.moveTo(hp.x - r * 0.88, hp.y - r * 0.25);
      ctx.lineTo(hp.x - r * 0.68, hp.y + r * 0.56);
      ctx.lineTo(hp.x + r * 0.68, hp.y + r * 0.56);
      ctx.lineTo(hp.x + r * 0.88, hp.y - r * 0.25);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = Math.max(1, r * 0.06);
      ctx.stroke();

      // 상단 돔 덮개
      ctx.beginPath();
      ctx.ellipse(hp.x, hp.y - r * 0.25, r * 0.88, r * 0.42, 0, 0, TAU);
      ctx.fillStyle = g;
      ctx.fill();

      // 집게 중앙 LED 파워 코어 링 (작동 중엔 골드/핑크, 평상시 시안)
      const ledCol = anim ? '#ffd76a' : '#45e9ff';
      ctx.save();
      ctx.shadowColor = ledCol;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = ledCol;
      ctx.lineWidth = Math.max(1.8, r * 0.11);
      ctx.beginPath();
      ctx.ellipse(hp.x, hp.y + r * 0.12, r * 0.77, r * 0.24, 0, 0, Math.PI);
      ctx.stroke();
      ctx.restore();
    }

    // 집게 발 3개 — 금속 판 2마디 + 유압 피스톤 + 안쪽으로 굽은 갈고리
    const open = crane.open;
    const cxw = crane.x + swayX * 0.4;
    const angles = PRONG_ANGLES;
    const prongs = angles.map((ang, idx) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const K = CLAW_S;
      const spread = (0.16 + 0.58 * (crane.po ? crane.po[idx] : open)) * K;
      const at = (rad, y) => [cxw + ca * rad, y, crane.z + sa * rad];
      const H0 = crane.hubY;
      return {
        ang,
        b: at(0.16 * K, H0 - 0.06 * K),                 // 어깨 관절
        m: at(spread, H0 - 0.42 * K),                   // 팔꿈치 관절
        t: at(spread * 0.62, H0 - 0.86 * K),            // 손가락 끝
        h: at(spread * 0.62 - 0.13 * K, H0 - 0.95 * K), // 안쪽 갈고리
        pist: at(0.05 * K, H0 - 0.02 * K),              // 피스톤 시작(가운데)
        pmid: at(spread * 0.55 + 0.08 * K, H0 - 0.25 * K)
      };
    });
    prongs.sort((a, b) => {
      const za = project(a.m), zb = project(b.m);
      return (zb ? zb.z : 0) - (za ? za.z : 0);
    });

    // 화면에서 두께 있는 금속 판(사다리꼴) 그리기
    function plate(p1, p2, w1, w2, c1, c2) {
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L, ny = dx / L;
      const g = ctx.createLinearGradient(p1.x + nx * w1, p1.y + ny * w1, p1.x - nx * w1, p1.y - ny * w1);
      g.addColorStop(0, c1);
      g.addColorStop(0.45, '#ffffff');
      g.addColorStop(1, c2);
      ctx.beginPath();
      ctx.moveTo(p1.x + nx * w1, p1.y + ny * w1);
      ctx.lineTo(p2.x + nx * w2, p2.y + ny * w2);
      ctx.lineTo(p2.x - nx * w2, p2.y - ny * w2);
      ctx.lineTo(p1.x - nx * w1, p1.y - ny * w1);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = Math.max(1, w1 * 0.18);
      ctx.strokeStyle = '#1d2236';
      ctx.stroke();
      // 가운데 홈 줄 (기계 판 느낌)
      ctx.beginPath();
      ctx.moveTo(p1.x + dx * 0.12, p1.y + dy * 0.12);
      ctx.lineTo(p1.x + dx * 0.88, p1.y + dy * 0.88);
      ctx.lineWidth = Math.max(0.8, w1 * 0.14);
      ctx.strokeStyle = 'rgba(30,36,60,0.55)';
      ctx.stroke();
    }
    function bolt(p, r) {
      const g = ctx.createRadialGradient(p.x - r * 0.3, p.y - r * 0.3, 0, p.x, p.y, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.6, '#9aa6c8');
      g.addColorStop(1, '#3a4260');
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = Math.max(1, r * 0.25);
      ctx.strokeStyle = '#1d2236';
      ctx.stroke();
      // 십자 나사홈
      ctx.beginPath();
      ctx.moveTo(p.x - r * 0.45, p.y); ctx.lineTo(p.x + r * 0.45, p.y);
      ctx.moveTo(p.x, p.y - r * 0.45); ctx.lineTo(p.x, p.y + r * 0.45);
      ctx.lineWidth = Math.max(0.6, r * 0.18);
      ctx.strokeStyle = 'rgba(30,36,60,0.7)';
      ctx.stroke();
    }

    for (const pr of prongs) {
      const pb = project(pr.b), pm = project(pr.m), pt = project(pr.t), ph = project(pr.h);
      const ps = project(pr.pist), pq = project(pr.pmid);
      if (!pb || !pm || !pt || !ph) continue;
      const w = Math.max(2.4, pb.s * 0.05) * (concreteClaw ? 0.62 : 1);   // 콘크리트 템플릿은 얇은 발

      // 유압 피스톤 (가운데 → 위팔 가운데): 굵은 실린더 + 가는 은색 막대
      if (ps && pq && !concreteClaw) {
        const mx = lerp(ps.x, pq.x, 0.55), my = lerp(ps.y, pq.y, 0.55);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ps.x, ps.y); ctx.lineTo(mx, my);
        ctx.lineWidth = w * 0.9; ctx.strokeStyle = '#2b3150'; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ps.x, ps.y); ctx.lineTo(mx, my);
        ctx.lineWidth = w * 0.5; ctx.strokeStyle = '#E10098'; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(pq.x, pq.y);
        ctx.lineWidth = w * 0.32; ctx.strokeStyle = '#e9eeff'; ctx.stroke();
      }

      // 위팔 판 (두꺼움) → 아래 손가락 판 (가늘어짐) → 갈고리
      const c1 = concreteClaw ? '#5b5850' : '#5a6488', c2 = concreteClaw ? '#1f1e1c' : '#2c334f', c3 = concreteClaw ? '#6a665d' : '#6a75a0';
      plate(pb, pm, w * 0.95, w * 0.8, c1, c2);
      plate(pm, pt, w * 0.8, w * 0.55, c3, c2);
      plate(pt, ph, w * 0.55, w * 0.32, c3, c2);

      // 갈고리 끝 고무 패드 (똑똑똑 노랑)
      ctx.beginPath();
      ctx.arc(ph.x, ph.y, w * 0.42, 0, TAU);
      ctx.fillStyle = concreteClaw ? '#d8c27a' : '#FFD600';
      ctx.fill();
      ctx.lineWidth = Math.max(1, w * 0.14);
      ctx.strokeStyle = '#1d2236';
      ctx.stroke();

      // 관절 볼트
      bolt(pb, w * 0.55);
      bolt(pm, w * 0.6);
      bolt(pt, w * 0.42);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawGlassFront() {
    const { hx, hz, top } = BOX;
    const front = [[-hx, 0, hz], [hx, 0, hz], [hx, top, hz], [-hx, top, hz]];
    const ps = front.map(project).filter(Boolean);
    if (ps.length < 4) return;

    ctx.save();
    ctx.beginPath();
    ps.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.clip();

    // 유리 전체
    const g = ctx.createLinearGradient(ps[3].x, ps[3].y, ps[1].x, ps[1].y);
    g.addColorStop(0, 'rgba(150,205,255,0.16)');
    g.addColorStop(0.35, 'rgba(150,205,255,0.045)');
    g.addColorStop(1, 'rgba(255,140,220,0.07)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 반사 스트릭
    const top1 = project([-hx, top, hz]);
    const bot1 = project([-hx, 0, hz]);
    if (top1 && bot1) {
      for (let i = 0; i < 3; i++) {
        const off = (i * 0.28 + 0.1) * (ps[1].x - ps[0].x);
        ctx.beginPath();
        const sk = (ps[1].x - ps[0].x) * 0.16;
        ctx.moveTo(ps[0].x + off, ps[3].y);
        ctx.lineTo(ps[0].x + off + sk, ps[3].y);
        ctx.lineTo(ps[0].x + off + sk * 0.35, ps[1].y);
        ctx.lineTo(ps[0].x + off - sk * 0.4, ps[1].y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,255,255,' + (0.028 + i * 0.012) + ')';
        ctx.fill();
      }
    }
    ctx.restore();

    // 유리 프레임 (앞면 사각)
    ctx.save();
    ctx.strokeStyle = 'rgba(120,230,255,0.75)';
    ctx.lineWidth = 2.2;
    ctx.shadowColor = 'rgba(69,233,255,0.7)';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ps.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  function drawFrameEdges() {
    const { hx, hz, top } = BOX;
    // 뒤쪽 기둥
    for (const [a, b] of [
      [[-hx, top, -hz], [hx, top, -hz]],
      [[-hx, top, -hz], [-hx, top, hz]],
      [[hx, top, -hz], [hx, top, hz]],
      [[-hx, 0, -hz], [-hx, top, -hz]],
      [[hx, 0, -hz], [hx, top, -hz]]
    ]) {
      line3(a, b, 'rgba(140, 195, 255, 0.35)', 2.4);
    }
    // 앞쪽 양옆 실사 크롬 알루미늄 기둥 (두께감 있는 멀티 레이어 하이라이트)
    for (const sx of [-hx, hx]) {
      line3([sx, 0, hz], [sx, top, hz], '#241c4c', 10);
      line3([sx, 0, hz], [sx, top, hz], '#90b4e8', 5.2);
      line3([sx, 0, hz], [sx, top, hz], '#ffffff', 1.8);
    }
    line3([-hx, top, hz], [hx, top, hz], '#241c4c', 8);
    line3([-hx, top, hz], [hx, top, hz], '#b8d8ff', 3.4);
  }

  function drawBase() {
    const bx = BASE.x, y0 = BASE.y0, z = BASE.z;
    // 1) 하단 캐비닛 앞면 (입체 메탈릭 퍼플·네이비 도장)
    const pTop = project([0, 0, z]);
    const pBot = project([0, y0, z]);
    const g = ctx.createLinearGradient(0, pTop ? pTop.y : H * 0.65, 0, pBot ? pBot.y : H);
    g.addColorStop(0, '#322368');
    g.addColorStop(0.18, '#23184d');
    g.addColorStop(0.75, '#130c2e');
    g.addColorStop(1, '#090518');
    poly3([[-bx, y0, z], [bx, y0, z], [bx, 0, z], [-bx, 0, z]], g, 'rgba(175, 145, 255, 0.45)', 1.8);

    // 옆면
    poly3([[bx, y0, z], [bx, y0, -z], [bx, 0, -z], [bx, 0, z]], 'rgba(12, 8, 28, 0.94)', 'rgba(120, 95, 210, 0.25)', 1);
    poly3([[-bx, y0, z], [-bx, y0, -z], [-bx, 0, -z], [-bx, 0, z]], 'rgba(12, 8, 28, 0.94)', 'rgba(120, 95, 210, 0.25)', 1);

    // 2) 컨트롤 데크(조작부 선반) 상판 — 앞으로 살짝 튀어나온 아케이드 콘솔 데크
    const deckZ = z + 0.34;
    const deckY = -0.08;
    const dg = ctx.createLinearGradient(0, pTop ? pTop.y - 15 : H * 0.64, 0, pTop ? pTop.y + 22 : H * 0.68);
    dg.addColorStop(0, '#3f2e7e');
    dg.addColorStop(0.5, '#291c58');
    dg.addColorStop(1, '#181038');
    poly3([[-bx, 0, z], [bx, 0, z], [bx * 0.96, deckY, deckZ], [-bx * 0.96, deckY, deckZ]], dg, 'rgba(255, 140, 225, 0.6)', 1.6);

    // 컨트롤 데크 앞면 네온 범퍼 몰딩
    poly3([[-bx * 0.96, deckY - 0.11, deckZ], [bx * 0.96, deckY - 0.11, deckZ], [bx * 0.96, deckY, deckZ], [-bx * 0.96, deckY, deckZ]], '#160e36', 'rgba(69, 233, 255, 0.65)', 1.5);
    line3([-bx * 0.93, deckY - 0.05, deckZ + 0.01], [bx * 0.93, deckY - 0.05, deckZ + 0.01], '#ff4fa8', 3.4, 'rgba(255,79,168,0.95)', 22);

    // 3) 데크 위 실사 3D 아케이드 볼탑 조이스틱 & LED 푸시버튼
    const joyBase = project([-0.85, -0.02, z + 0.18]);
    const joyTop = project([-0.85 + (crane.vx * 0.035), 0.22, z + 0.18 + (crane.vz * 0.035)]);
    if (joyBase && joyTop) {
      // 조이스틱 와셔(검은 원판)
      ctx.beginPath();
      ctx.ellipse(joyBase.x, joyBase.y, 0.17 * joyBase.s, 0.075 * joyBase.s, 0, 0, TAU);
      ctx.fillStyle = '#0d0a1c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(140, 220, 255, 0.5)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // 크롬 샤프트 막대
      ctx.beginPath();
      ctx.moveTo(joyBase.x, joyBase.y);
      ctx.lineTo(joyTop.x, joyTop.y);
      ctx.strokeStyle = '#d8e4ff';
      ctx.lineWidth = Math.max(2.5, joyBase.s * 0.042);
      ctx.lineCap = 'round';
      ctx.stroke();

      // 붉은 유광 볼탑(구슬 손잡이)
      const br = 0.125 * joyTop.s;
      const bg = ctx.createRadialGradient(joyTop.x - br * 0.35, joyTop.y - br * 0.35, 1, joyTop.x, joyTop.y, br);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.25, '#ff7eb9');
      bg.addColorStop(0.65, '#ff1f7a');
      bg.addColorStop(1, '#7a0536');
      ctx.fillStyle = bg;
      ctx.shadowColor = 'rgba(255, 50, 140, 0.8)';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(joyTop.x, joyTop.y, br, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // 데크 위 발광 아케이드 버튼 2개 (시안 & 골드)
    for (const [bxPos, bCol, bGlow] of [[0.45, '#45e9ff', 'rgba(69,233,255,0.85)'], [0.95, '#ffd76a', 'rgba(255,215,106,0.85)']]) {
      const bp = project([bxPos, -0.01, z + 0.18]);
      if (bp) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(bp.x, bp.y + 2, 0.15 * bp.s, 0.072 * bp.s, 0, 0, TAU);
        ctx.fillStyle = '#140f2d';
        ctx.fill();

        ctx.shadowColor = bGlow;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.ellipse(bp.x, bp.y - 1.5, 0.115 * bp.s, 0.054 * bp.s, 0, 0, TAU);
        ctx.fillStyle = bCol;
        ctx.fill();
        ctx.restore();
      }
    }

    // 4) 하단 네온 몰딩 & 스피커 그릴 & 코인 메커니즘
    line3([-bx + 0.15, -0.88, z + 0.01], [bx - 0.15, -0.88, z + 0.01], 'rgba(69,233,255,0.55)', 2.2, 'rgba(69,233,255,0.6)', 14);

    // 왼쪽 코인 도어 (금속 패널 + 발광 코인 투입구 + 디지털 크레딧 창)
    poly3([[-2.72, -0.78, z + 0.01], [-1.58, -0.78, z + 0.01], [-1.58, -0.24, z + 0.01], [-2.72, -0.24, z + 0.01]], 'rgba(14, 10, 32, 0.95)', 'rgba(160, 145, 230, 0.45)', 1.5);
    const cp = project([-2.15, -0.51, z + 0.02]);
    if (cp) {
      const s = cp.s;
      // 코인 슬롯
      ctx.fillStyle = 'rgba(255, 215, 106, 0.18)';
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 1.6;
      roundRect(cp.x - 0.36 * s, cp.y - 0.15 * s, 0.30 * s, 0.30 * s, 6);
      ctx.fill();
      ctx.stroke();

      // 동전 투입 구멍
      ctx.fillStyle = '#ff4fa8';
      ctx.shadowColor = '#ff4fa8';
      ctx.shadowBlur = 8;
      ctx.fillRect(cp.x - 0.22 * s, cp.y - 0.07 * s, 0.025 * s, 0.14 * s);
      ctx.shadowBlur = 0;

      // FREE PLAY LED 배지
      ctx.fillStyle = '#071a1e';
      ctx.strokeStyle = 'rgba(69, 233, 255, 0.6)';
      roundRect(cp.x + 0.02 * s, cp.y - 0.12 * s, 0.38 * s, 0.24 * s, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#4dffa8';
      ctx.font = `900 ${Math.max(7, 0.068 * s)}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FREE', cp.x + 0.21 * s, cp.y - 0.03 * s);
      ctx.fillText('PLAY', cp.x + 0.21 * s, cp.y + 0.055 * s);
    }

    // 중앙 스테레오 스피커 그릴
    const spk = project([-0.15, -0.52, z + 0.02]);
    if (spk) {
      ctx.fillStyle = 'rgba(200, 190, 255, 0.18)';
      for (let r = -2; r <= 2; r++) {
        for (let c = -6; c <= 6; c++) {
          ctx.beginPath();
          ctx.arc(spk.x + c * 0.075 * spk.s, spk.y + r * 0.055 * spk.s, Math.max(1, 0.014 * spk.s), 0, TAU);
          ctx.fill();
        }
      }
    }

    // 5) 오른쪽 경품 배출구 도어 (입체 플랩 & 내부 네온 글로우)
    const dx0 = 1.52, dx1 = 2.68, dy0 = -0.80, dy1 = -0.22;
    poly3([[dx0, dy0, z + 0.01], [dx1, dy0, z + 0.01], [dx1, dy1, z + 0.01], [dx0, dy1, z + 0.01]], 'rgba(4, 3, 14, 0.97)', 'rgba(69, 233, 255, 0.72)', 2.0);
    poly3([[dx0 + 0.07, dy0 + 0.06, z + 0.015], [dx1 - 0.07, dy0 + 0.06, z + 0.015], [dx1 - 0.07, dy1 - 0.06, z + 0.015], [dx0 + 0.07, dy1 - 0.06, z + 0.015]], 'rgba(20, 45, 72, 0.35)', 'rgba(150, 240, 255, 0.28)', 1.0);
    const dp = project([(dx0 + dx1) / 2, (dy0 + dy1) / 2, z + 0.02]);
    if (dp) {
      ctx.save();
      ctx.shadowColor = 'rgba(69, 233, 255, 0.8)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = 'rgba(130, 245, 255, 0.75)';
      ctx.font = `900 ${Math.max(8, 0.095 * dp.s)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦ PRIZE OUT ✦', dp.x, dp.y);
      ctx.restore();
    }
  }

  function drawMarquee() {
    const y0 = 4.42, y1 = 5.5, z = 2.03, x = 3.16;

    // 상판
    poly3([[-x, y0, -1.72], [x, y0, -1.72], [x, y0, z], [-x, y0, z]], 'rgba(18,13,40,0.95)');

    // 뒷면 박스
    poly3([[-x, y0, z - 0.28], [x, y0, z - 0.28], [x, y1, z - 0.28], [-x, y1, z - 0.28]], '#120d2c');

    // 앞면
    const grd = ctx.createLinearGradient(0, project([0, y1, z]).y, 0, project([0, y0, z]).y);
    grd.addColorStop(0, '#1f2a6b');
    grd.addColorStop(0.55, '#16205a');
    grd.addColorStop(1, '#0e1640');
    poly3([[-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]], grd, 'rgba(225,0,152,0.8)', 2.4);

    const pBL = project([-x, y0, z]);
    const pBR = project([x, y0, z]);
    const pTL = project([-x, y1, z]);
    const pTR = project([x, y1, z]);
    if (!pBL || !pBR || !pTL || !pTR) return;

    const cx = (pBL.x + pBR.x) / 2;
    const cy = (pTL.y + pBL.y) / 2;
    const panelH = Math.abs(pBL.y - pTL.y);
    const panelW = Math.abs(pBR.x - pBL.x);

    // 전구 테두리
    const bulbN = 14;
    const bulbCols = curTheme().bulbs;
    for (let i = 0; i <= bulbN; i++) {
      const bc = hexToRgb(bulbCols[i % bulbCols.length]);
      const t = i / bulbN;
      for (const edge of [[pBL, pBR], [pTL, pTR]]) {
        const gx = lerp(edge[0].x, edge[1].x, t);
        const gy = lerp(edge[0].y, edge[1].y, t);
        const flick = 0.55 + 0.45 * Math.sin(clock.t * 3.2 + i * 0.9);
        const r = Math.max(1.6, panelH * 0.028);
        const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, r * 3.6);
        gg.addColorStop(0, `rgba(${bc.r},${bc.g},${bc.b},${0.95 * flick})`);
        gg.addColorStop(0.3, `rgba(${bc.r},${bc.g},${bc.b},${0.45 * flick})`);
        gg.addColorStop(1, 'rgba(255,150,90,0)');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(gx, gy, r * 3.6, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(gx, gy, r, 0, TAU);
        ctx.fillStyle = `rgba(${Math.min(255, bc.r + 40)},${Math.min(255, bc.g + 40)},${Math.min(255, bc.b + 40)},${0.75 + 0.25 * flick})`;
        ctx.fill();
      }
    }

    // 똑똑똑 마크 + 타이틀 텍스트
    ctx.save();
    let fontSize = Math.max(12, panelH * 0.42);
    const FONT = '"Noto Sans", system-ui, sans-serif';
    ctx.font = `900 ${fontSize}px ${FONT}`;
    let tw = ctx.measureText('LUCKY GRAB').width;
    const maxW = panelW * 0.9;
    let sc = tw > maxW ? maxW / tw : 1;
    fontSize *= sc;
    ctx.font = `900 ${fontSize}px ${FONT}`;
    tw = ctx.measureText('LUCKY GRAB').width;
    const left = cx - tw / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const tx = left;
    const tg = ctx.createLinearGradient(tx, 0, tx + tw, 0);
    tg.addColorStop(0, '#ff5bc0');
    tg.addColorStop(0.5, '#FFE34D');
    tg.addColorStop(1, '#4cc4ff');
    ctx.shadowColor = 'rgba(225,0,152,0.75)';
    ctx.shadowBlur = panelH * 0.18;
    ctx.fillStyle = tg;
    ctx.fillText('LUCKY GRAB', tx, cy - panelH * 0.06);
    ctx.shadowBlur = 0;
    ctx.font = `700 ${Math.max(7, panelH * 0.12)}px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const th = curTheme();
    ctx.fillText(th.sub || 'Scan the QR code and grab a prize!', tx + 2, cy + fontSize * 0.55);
    // 간판 양옆 계절 장식 (통통 흔들림)
    if (th.deco && th.deco.length) {
      ctx.font = `${Math.round(panelH * 0.55)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textAlign = 'center';
      const bob = Math.sin(clock.t * 2.2) * panelH * 0.05;
      ctx.fillText(th.deco[0], pBL.x + panelW * 0.045, cy - panelH * 0.05 + bob);
      ctx.fillText(th.deco[1] || th.deco[0], pBR.x - panelW * 0.045, cy - panelH * 0.05 - bob);
    }
    ctx.restore();
  }

  function drawTopCap() {
    const { hx, hz, top } = BOX;
    poly3([[-hx, top, -hz], [hx, top, -hz], [hx, top, hz], [-hx, top, hz]], 'rgba(30,22,62,0.65)', 'rgba(150,215,255,0.3)', 1.2);
    // 상단 테두리 박스
    poly3([[-hx - 0.1, top, hz], [hx + 0.1, top, hz], [hx + 0.1, 4.42, hz], [-hx - 0.1, 4.42, hz]], 'rgba(26,18,54,0.95)', 'rgba(150,215,255,0.25)', 1);
  }

  function drawDust() {
    // 유리 안 먼지/반짝임
    ctx.save();
    for (let i = 0; i < 26; i++) {
      const t = clock.t * 0.25 + i * 1.37;
      const x = -2.6 + ((Math.sin(t * 0.7 + i) * 0.5 + 0.5) * 5.2);
      const z = -1.6 + ((Math.cos(t * 0.5 + i * 2.1) * 0.5 + 0.5) * 3.2);
      const y = 0.6 + ((Math.sin(t * 0.33 + i * 0.7) * 0.5 + 0.5) * 3.2);
      const p = project([x, y, z]);
      if (!p) continue;
      const a = 0.10 + 0.22 * (0.5 + 0.5 * Math.sin(clock.t * 1.7 + i));
      ctx.fillStyle = `rgba(200,230,255,${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.6, p.s * 0.012), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawScene() {
    const concrete = (((S.uiSettings || {}).skin) === 'concrete');
    // 크게 보기: 벽을 화면 위로 훨씬 높게 그려서 상자 윗선·뒤끝선이 화면에 안 보이게 (세로로 길게)
    const fullTall = ((S.uiSettings || {}).view !== 'machine');
    const realTop = BOX.top;
    if (fullTall) BOX.top = realTop + 4;
    if (concrete) {
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);
      drawConcreteInterior();
    } else {
      drawBackdrop();
      drawFloorShadow();
      drawInterior();
    }
    const hooks = Array.from(hookStates.values());
    const hookLabels = [];
    if (!hooks.length) {
      drawCapsules('far');
      if (anim && anim.capsulePos) drawHeldCapsule(anim.capsulePos, anim.color, 1, anim.variant, anim.kind);
      drawCrane();
      drawCapsules('near');
      drawAimRing();
    } else {
      drawCapsules();
      hooks.sort((a, b) => a.crane.z - b.crane.z);
      for (const hook of hooks) {
        withHookState(hook, () => {
          if (anim && anim.capsulePos) drawHeldCapsule(anim.capsulePos, anim.color, 1, anim.variant, anim.kind);
          drawCrane();
          drawAimRing();
          hookLabels.push({ name: hook.label, position: [crane.x, crane.hubY + 0.25, crane.z] });
        });
      }
    }
    if (falling) drawHeldCapsule([falling.x, falling.y, falling.z], falling.color, 1, falling.variant, falling.kind);
    if (!concrete) {
      drawDust();
      drawGlassFront();
      drawFrameEdges();
    }
    BOX.top = realTop;
    if (!((S.uiSettings || {}).view !== 'machine')) drawTopCap();
    if (!((S.uiSettings || {}).view !== 'machine')) {   // 크게 보기에서는 받침·간판 없이 안쪽만
      drawBase();
      drawMarquee();
    }
    for (const tag of hookLabels) drawHookName(tag.name, tag.position);
  }

  /* ------------------------------------------------------------- animation */
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    clock.t += dt;

    // 레이아웃 보간
    const k = 1 - Math.exp(-5.5 * dt);
    layout.cur.x = lerp(layout.cur.x, layout.target.x, k);
    layout.cur.y = lerp(layout.cur.y, layout.target.y, k);
    layout.cur.w = lerp(layout.cur.w, layout.target.w, k);
    layout.cur.h = lerp(layout.cur.h, layout.target.h, k);
    fitCamera();

    updateAllCranes(dt);
    updatePile(dt);
    if (falling) updateFalling(dt);
    updateParticles(dt);

    ctx.clearRect(0, 0, W, H);
    drawScene();
    drawSeason(dt);
    drawParticles();

    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ net */
  const net = {
    ws: null,
    retryTimer: null,
    send(obj) {
      if (this.ws && this.ws.readyState === 1) {
        this.ws.send(JSON.stringify(obj));
        return true;
      }
      return false;
    },
    connect() {
      clearTimeout(this.retryTimer);
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws;
      try {
        ws = new WebSocket(proto + '//' + location.host + '/ws');
      } catch (e) {
        this.retryTimer = setTimeout(() => this.connect(), 2000);
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        S.connected = true;
        this.send({ type: 'hello', role: 'display' });
        updateUI();
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        handleMessage(msg);
      };
      ws.onclose = () => {
        S.connected = false;
        updateUI();
        this.retryTimer = setTimeout(() => this.connect(), 1400);
      };
      ws.onerror = () => { try { ws.close(); } catch (e) { /* noop */ } };
    }
  };

  function handleMessage(msg) {
    switch (msg.type) {
      case 'hello':
        S.config = msg.config;
        if (msg.config && msg.config.title && msg.config.subtitle) elBrandSub.textContent = msg.config.subtitle;
        if (msg.config && msg.config.settings) applyUiSettings(msg.config.settings, false);
        setupQR(msg.config);
        if (msg.config && msg.config.prizes) {
          const hadPrizes = S.prizes.length > 0;
          S.prizes = msg.config.prizes;
          renderPrizes();
          // 경품 목록을 받은 뒤 캡슐 더미를 경품 색으로 다시 채웁니다
          if (!hadPrizes || !capsules.length) buildPile();
        }
        break;
      case 'settings':
        if (msg.settings) applyUiSettings(msg.settings, false);
        break;
      case 'state':
        S.phase = msg.phase;
        S.controllerCount = msg.controllerCount;
        S.activeLabel = msg.activeLabel;
        S.queueLength = msg.queueLength;
        S.players = msg.players || [];
        syncHookStates(S.players);
        if (msg.prizes) { S.prizes = msg.prizes; renderPrizes(); }
        updateUI();
        break;
      case 'prizes':
        S.prizes = msg.prizes;
        renderPrizes();
        break;
      case 'input':
        {
          const hook = getHookState(msg.playerId, msg.playerLabel);
          hook.input.x = clamp(msg.x || 0, -1, 1);
          hook.input.z = clamp(msg.z || 0, -1, 1);
        }
        break;
      case 'grab_start':
        {
          const hook = getHookState(msg.playerId, msg.playerLabel);
          hook.input.x = 0; hook.input.z = 0;
          withHookState(hook, () => startGrabAnim(msg.prize, msg.playerLabel, false, msg.playerId));
        }
        break;
      case 'grab_result':
      case 'result':
        if (!msg.won) {
          flashNotice((msg.playerLabel || 'Player') + ': only gift boxes win. Balls are a loss.');
        }
        break;
      case 'round_over':
        S.phase = 'result';
        S.lastPrize = msg.prize || null;
        syncHookStates([]);
        updateUI();
        if (msg.prizes) { S.prizes = msg.prizes; renderPrizes(); }
        if (msg.won && msg.prize) celebrate(msg.prize, msg.playerLabel);
        break;
      case 'round_reset':
        S.phase = 'idle';
        S.lastPrize = null;
        buildPile();
        pourPile();
        updateUI();
        break;
      case 'notice':
        flashNotice(msg.text);
        break;
      default:
        break;
    }
  }

  let noticeTimer = null;
  function flashNotice(text) {
    elStatusText.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(updateUI, 3200);
  }

  function celebrate(prize, playerLabel) {
    const p = project([0, 2.7, 0]);
    const origin = p ? { x: p.x, y: p.y } : { x: W / 2, y: H * 0.5 };
    burstConfetti(origin, prize.color || '#ff4fa8');
    confettiRain();
    showBanner(prize, playerLabel);
    if (navigator.vibrate) { try { navigator.vibrate([20, 40, 20, 40, 60]); } catch (e) {} }
  }

  // 화면 위에서 내려오는 색종이
  function confettiRain() {
    const palette = ['#ffffff', '#ffd76a', '#45e9ff', '#ff4fa8', '#a78bfa', '#7CFFB2'];
    for (let i = 0; i < 90; i++) {
      particles.push({
        x: rand(0, W),
        y: rand(-H * 0.4, -10),
        vx: rand(-70, 70),
        vy: rand(90, 300),
        w: rand(5, 12),
        h: rand(9, 20),
        rot: rand(0, TAU),
        vr: rand(-7, 7),
        color: palette[(Math.random() * palette.length) | 0],
        life: rand(6, 9),
        age: 0,
        round: Math.random() < 0.3
      });
    }
  }

  let bannerTimer = null;
  function showBanner(prize, playerLabel) {
    elBannerPrize.textContent = prize.name;
    elBannerPlayer.textContent = playerLabel ? playerLabel + ' won!' : '';
    elBannerGlow.style.background =
      'radial-gradient(circle, ' + rgba(prize.color || '#ff4fa8', 0.28) + ', rgba(0,0,0,0) 58%)';
    elBanner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => elBanner.classList.remove('show'), 5600);
  }

  /* ------------------------------------------------------------------- UI */
  function updateUI() {
    const online = S.connected || S.standalone;
    const cls = ['status'];
    let text = '';

    if (!online) {
      text = 'Reconnecting to server...';
    } else if (S.phase === 'result' && S.lastPrize) {
      text = '🎉 Won ' + S.lastPrize.name + '!';
      cls.push('win');
    } else if (S.phase === 'grabbing') {
      text = (S.activeLabel || 'Player') + ' is grabbing...';
      cls.push('busy');
    } else if (S.controllerCount === 0) {
      text = S.standalone ? 'Use the touch pad or scan the QR to play' : 'Touch pad · waiting for controller';
      cls.push('online');
    } else {
      text = (S.activeLabel || 'Player') + ' is controlling';
      cls.push('online');
    }

    elStatus.className = cls.join(' ');
    elStatusText.textContent = text;
    elQueue.textContent = S.controllerCount > 1 ? `Waiting: ${S.controllerCount - 1}` : '';

    const tpGrabBtn = $('tpGrab');
    if (tpGrabBtn) tpGrabBtn.disabled = (S.phase === 'grabbing' || anim !== null);

    elKbHint.classList.toggle('hide', true);   // 조작은 QR로 — 안내 숨김
  }

  function setupQR(cfg) {
    let url = '';
    if (cfg && cfg.urls && (cfg.urls.lan || cfg.urls.local)) {
      url = cfg.urls.lan || cfg.urls.local;
    } else {
      const base = location.origin + location.pathname.replace(/[^/]*$/, '');
      url = base + 'controller.html' + (S.room ? '?room=' + S.room : '');
    }
    elQrUrl.textContent = url.replace(/^https?:\/\//, '');
    const roomWrap = $('qrRoomWrap');
    const roomCode = $('roomCode');
    if (roomWrap && roomCode && S.room && !S.connected) {
      roomWrap.hidden = false;
      roomCode.textContent = S.room;
    } else if (roomWrap && S.connected) {
      roomWrap.hidden = true;
    }
    try {
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      elQr.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    } catch (e) {
      elQr.textContent = url;
    }
  }

  function renderPrizes() {
    elPrizeList.innerHTML = '';
    for (const p of S.prizes) {
      const chip = document.createElement('div');
      chip.className = 'prize-chip' + (p.remaining <= 0 ? ' out' : '');
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.setProperty('--c', p.color);
      const nm = document.createElement('span');
      nm.textContent = (p.emoji ? p.emoji + ' ' : '') + p.name;
      const ct = document.createElement('span');
      ct.className = 'count';
      ct.textContent = '×' + p.remaining;
      chip.append(sw, nm, ct);
      elPrizeList.appendChild(chip);
    }
  }

  /* ---------------------------------------------------------------- input */
  const keyMap = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1],
    A: [-1, 0], D: [1, 0], W: [0, -1], S: [0, 1]
  };
  const pressed = new Set();

  function syncKeyboard() {
    let x = 0, z = 0;
    for (const k of pressed) {
      const v = keyMap[k];
      if (!v) continue;
      x += v[0]; z += v[1];
    }
    kb.x = clamp(x, -1, 1);
    kb.z = clamp(z, -1, 1);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) tryLocalGrab();
      return;
    }
    if (keyMap[e.key]) {
      pressed.add(e.key);
      syncKeyboard();
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (keyMap[e.key]) {
      pressed.delete(e.key);
      syncKeyboard();
    }
  });
  window.addEventListener('blur', () => { pressed.clear(); syncKeyboard(); });

  function tryLocalGrab(label) {
    Sound.init();
    if (anim || S.phase === 'grabbing' || intro.state !== 'done') return;
    if (S.connected) {
      net.send({ type: 'grab', label: label || 'Tablet Touch' });
      return;
    }
    startStandaloneGrab(label || 'Tablet Touch');
  }

  /* ---------------------------------------------- 웹(정적 호스팅) 및 터치 모드 */
  function saveStandaloneStock() {
    try {
      const stock = {};
      for (const p of S.prizes) stock[p.id] = p.remaining;
      localStorage.setItem('luckygrab:stock', JSON.stringify(stock));
    } catch (e) { /* noop */ }
  }

  function translateLegacyPrizeNames(list) {
    const translations = {
      '스타벅스 아메리카노': 'Starbucks Americano',
      'CU 모바일 상품권 3천원': '$3 Mobile Gift Card',
      '배스킨라빈스 싱글레귤러': 'Single Regular Ice Cream',
      '치킨 기프티콘': 'Chicken Gift Card',
      '문화상품권 1만원': '$10 Gift Card',
      '에어팟 프로': 'AirPods Pro',
      '크리스마스 선물 상자': 'Christmas Gift Box'
    };
    return list.map((prize) => {
      const name = translations[prize.name];
      return name ? Object.assign({}, prize, { name }) : prize;
    });
  }

  function ensureMinimumGiftStock(prizes) {
    let gifts = prizes.filter((p) => p.kind === 'gift-box');
    if (!gifts.length) {
      let id = 'default-gift-box', suffix = 1;
      while (prizes.some((p) => p.id === id)) id = 'default-gift-box-' + suffix++;
      const gift = {
        id,
        name: 'Christmas Gift Box',
        color: '#dc2626',
        emoji: '🎁',
        kind: 'gift-box',
        weight: 10,
        quantity: MIN_GIFT_STOCK,
        remaining: MIN_GIFT_STOCK
      };
      prizes.push(gift);
      gifts = [gift];
    }

    const capacity = gifts.reduce((total, p) => total + p.quantity, 0);
    if (capacity < MIN_GIFT_STOCK) gifts[0].quantity += MIN_GIFT_STOCK - capacity;
    else if (capacity > MAX_GIFT_STOCK) {
      let excess = capacity - MAX_GIFT_STOCK;
      for (const p of gifts.slice().reverse()) {
        const reduction = Math.min(excess, p.quantity);
        p.quantity -= reduction;
        p.remaining = Math.min(p.remaining, p.quantity);
        excess -= reduction;
        if (!excess) break;
      }
    }

    let stock = gifts.reduce((total, p) => total + p.remaining, 0);
    if (stock > MAX_GIFT_STOCK) {
      let excess = stock - MAX_GIFT_STOCK;
      for (const p of gifts.slice().reverse()) {
        const reduction = Math.min(excess, p.remaining);
        p.remaining -= reduction;
        excess -= reduction;
        if (!excess) break;
      }
      stock = MAX_GIFT_STOCK;
    }
    for (const p of gifts) {
      if (stock >= MIN_GIFT_STOCK) break;
      const refill = Math.min(MIN_GIFT_STOCK - stock, p.quantity - p.remaining);
      if (refill > 0) {
        p.remaining += refill;
        stock += refill;
      }
    }
  }

  function loadStandalonePrizes(list) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('luckygrab:stock') || '{}') || {}; } catch (e) { saved = {}; }
    const prizes = translateLegacyPrizeNames(list).map((p) => {
      const qty = Math.max(0, Number(p.quantity) || 1);
      const rem = typeof saved[p.id] === 'number' ? Math.max(0, Math.min(qty, saved[p.id])) : (typeof p.remaining === 'number' ? p.remaining : qty);
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        emoji: p.emoji || '🎁',
        kind: p.kind || '',
        weight: Math.max(1, Number(p.weight) || 10),
        quantity: qty,
        remaining: rem
      };
    });
    ensureMinimumGiftStock(prizes);
    return prizes;
  }

  function pickStandalonePrize() {
    const avail = S.prizes.filter((p) => p.kind === 'gift-box' && p.remaining > 0 && (p.weight || 1) > 0);
    if (!avail.length) return null;
    const total = avail.reduce((s, p) => s + (p.weight || 1), 0);
    let r = Math.random() * total;
    for (const p of avail) {
      r -= (p.weight || 1);
      if (r <= 0) return p;
    }
    return avail[avail.length - 1];
  }

  function startStandaloneGrab(playerLabel) {
    if (anim || S.phase === 'grabbing' || intro.state !== 'done') return;
    const prize = pickStandalonePrize();
    if (!prize) {
      flashNotice('No gift-box prizes remain. Use 🔄 to restock.');
      return;
    }
    S.phase = 'grabbing';
    S.activeLabel = playerLabel || 'Player';
    input.x = 0; input.z = 0; tp.x = 0; tp.z = 0;
    updateUI();
    publishRelay({ k: 'busy', label: S.activeLabel });
    const hook = getHookState('standalone', S.activeLabel);
    withHookState(hook, () => startGrabAnim(prize, S.activeLabel, true, 'standalone'));
  }

  function finishStandaloneGrab(prize, playerLabel) {
    const target = S.prizes.find((p) => p.id === prize.id);
    if (target && target.remaining > 0) target.remaining -= 1;
    ensureMinimumGiftStock(S.prizes);
    saveStandaloneStock();
    S.phase = 'result';
    S.lastPrize = prize;
    renderPrizes();
    updateUI();
    publishRelay({ k: 'win', prize: { id: prize.id, name: prize.name, emoji: prize.emoji, color: prize.color }, label: playerLabel });
    setTimeout(() => {
      S.phase = 'ready';
      updateUI();
      publishRelay({ k: 'ready' });
    }, 3400);
  }

  // 놓침: 경품 재고는 그대로, 다시 도전할 수 있게
  function missStandaloneGrab(playerLabel) {
    S.phase = 'ready';
    S.activeLabel = null;
    updateUI();
    flashNotice('Missed it! Try again!');
    publishRelay({ k: 'miss', label: playerLabel });
    setTimeout(() => publishRelay({ k: 'ready' }), 300);
  }

  function reportGrabOutcome(a, hasCapsule) {
    const prize = a.grabbed && a.grabbed.prize;
    if (S.connected) {
      net.send({
        type: 'grab_done',
        playerId: a.playerId || 'local',
        kind: hasCapsule ? (a.kind || 'ball') : '',
        prizeId: hasCapsule && prize ? prize.id : ''
      });
    } else if (hasCapsule && a.kind === 'gift-box' && prize) {
      finishStandaloneGrab(prize, a.playerLabel);
      celebrate(prize, a.playerLabel);
    } else {
      missStandaloneGrab(a.playerLabel);
    }
  }

  function resetPrizeStock() {
    if (!window.confirm('Restock all prizes to their original quantities?')) return;
    if (S.connected) {
      net.send({ type: 'reset_stock', resetStock: true });
      buildPile();
    pourPile();
      flashNotice('🎁 All prizes have been restocked!');
      return;
    }
    try { localStorage.removeItem('luckygrab:stock'); } catch (e) {}
    for (const p of S.prizes) {
      p.remaining = p.quantity || 5;
    }
    saveStandaloneStock();
    buildPile();
    pourPile();
    renderPrizes();
    flashNotice('🎁 All prizes have been restocked!');
  }

  /* ---- ntfy.sh 공개 중계 (GitHub Pages 등 정적 웹에서 스마트폰 QR 연동) ---- */
  function ensureRoomCode() {
    const fromUrl = (location.search.match(/[?&]room=([A-Za-z0-9]+)/) || [])[1];
    let saved = '';
    try { saved = localStorage.getItem('luckygrab:room') || ''; } catch (e) {}
    let room = (fromUrl || saved || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (room.length < 4) {
      const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      room = '';
      for (let i = 0; i < 6; i++) room += chars[(Math.random() * chars.length) | 0];
    }
    try { localStorage.setItem('luckygrab:room', room); } catch (e) {}
    S.room = room;
    return room;
  }

  function relayTopic() {
    return 'luckygrab-' + (S.room || 'default').toLowerCase();
  }

  function publishRelay(obj) {
    if (S.connected || !S.room) return;
    fetch('https://ntfy.sh/' + relayTopic(), {
      method: 'POST',
      body: JSON.stringify(obj),
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' }
    }).catch(() => {});
  }

  let relayInputExpire = null;
  let relayWs = null;
  function connectRelay() {
    if (S.connected) return;
    if (relayWs) { try { relayWs.close(); } catch (_) {} relayWs = null; }
    ensureRoomCode();
    setupQR(null);
    let ws;
    try {
      ws = new WebSocket('wss://ntfy.sh/' + relayTopic() + '/ws');
    } catch (e) {
      return;
    }
    relayWs = ws;
    ws.onopen = () => {
      S.relayConnected = true;
    };
    ws.onmessage = (ev) => {
      if (S.connected) return;
      let wrapper, msg;
      try {
        wrapper = JSON.parse(ev.data);
        if (!wrapper || wrapper.event !== 'message' || !wrapper.message) return;
        msg = JSON.parse(wrapper.message);
      } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.k === 'hello') {
        S.controllerCount = Math.max(1, S.controllerCount);
        S.activeLabel = msg.label || 'Smartphone';
        updateUI();
        publishRelay({ k: 'ready' });
      } else if (msg.k === 'in') {
        input.x = clamp(Number(msg.x) || 0, -1, 1);
        input.z = clamp(Number(msg.z) || 0, -1, 1);
        clearTimeout(relayInputExpire);
        if (input.x !== 0 || input.z !== 0) {
          relayInputExpire = setTimeout(() => { input.x = 0; input.z = 0; }, 900);
        }
      } else if (msg.k === 'grab') {
        startStandaloneGrab(msg.label || 'Phone');
      } else if (msg.k === 'settings' && msg.v) {
        applyUiSettings(msg.v, false);
      } else if (msg.k === 'reset_stock') {
        try { localStorage.removeItem('luckygrab:stock'); } catch (_) {}
        for (const p of S.prizes) p.remaining = p.quantity || 5;
        saveStandaloneStock();
        buildPile();
    pourPile();
        renderPrizes();
        flashNotice('🎁 All prizes have been restocked!');
      } else if (msg.k === 'prizes' && Array.isArray(msg.list)) {
        try { localStorage.setItem('luckygrab:prizes', JSON.stringify(msg.list)); } catch (_) {}
        S.prizes = loadStandalonePrizes(msg.list);
        buildPile();
    pourPile();
        renderPrizes();
        flashNotice('🎁 Prize list updated!');
      }
    };
    ws.onclose = () => {
      S.relayConnected = false;
      if (!S.connected && relayWs === ws) setTimeout(connectRelay, 2500);
    };
  }

  function makeNewRoomCode() {
    if (!window.confirm('Create a new room code?\n\nThe QR code will change to a new address.')) return;
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let room = '';
    for (let i = 0; i < 6; i++) room += chars[(Math.random() * chars.length) | 0];
    try { localStorage.setItem('luckygrab:room', room); } catch (_) {}
    S.room = room;
    S.controllerCount = 0;
    connectRelay();
    flashNotice('🔑 New room code: ' + room);
  }

  function enableStandaloneMode() {
    if (S.connected || S.standalone) return;
    S.standalone = true;
    S.phase = 'ready';
    ensureRoomCode();
    let customPrizes = null;
    try {
      const rawCustom = localStorage.getItem('luckygrab:prizes');
      if (rawCustom) customPrizes = JSON.parse(rawCustom);
    } catch (_) {}
    if (Array.isArray(customPrizes) && customPrizes.length) {
      S.prizes = loadStandalonePrizes(customPrizes);
      buildPile();
    pourPile();
      renderPrizes();
      setupQR(null);
      updateUI();
    } else {
      fetch('prizes.json').then((r) => r.json()).then((raw) => {
        if (raw && raw.subtitle) elBrandSub.textContent = raw.subtitle;
        S.prizes = loadStandalonePrizes(Array.isArray(raw.prizes) ? raw.prizes : DEFAULT_PRIZES);
        buildPile();
    pourPile();
        renderPrizes();
        setupQR(null);
        updateUI();
      }).catch(() => {
        S.prizes = loadStandalonePrizes(DEFAULT_PRIZES);
        buildPile();
    pourPile();
        renderPrizes();
        setupQR(null);
        updateUI();
      });
    }
    connectRelay();
  }

  /* ---- 화면 터치 패드 이벤트 ---- */
  function setupTouchPad() {
    const pad = $('touchPad');
    const dpad = $('tpDpad');
    const grabBtn = $('tpGrab');
    if (!pad || !dpad || !grabBtn) return;

    pad.classList.toggle('hidden', !S.padVisible);
    const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    const active = new Set();

    function syncTp() {
      let x = 0, z = 0;
      for (const d of active) {
        const v = DIRS[d];
        if (v) { x += v[0]; z += v[1]; }
      }
      tp.x = clamp(x, -1, 1);
      tp.z = clamp(z, -1, 1);
    }

    for (const btn of dpad.querySelectorAll('.tp-btn')) {
      const dir = btn.dataset.dir;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        Sound.init();
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        active.add(dir);
        btn.classList.add('active');
        if (navigator.vibrate) { try { navigator.vibrate(8); } catch (_) {} }
        syncTp();
      });
      const release = () => {
        if (!active.has(dir)) return;
        active.delete(dir);
        btn.classList.remove('active');
        syncTp();
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
      btn.addEventListener('pointerleave', (e) => { if (e.buttons === 0) release(); });
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    grabBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (grabBtn.disabled) return;
      grabBtn.classList.add('pressed');
      if (navigator.vibrate) { try { navigator.vibrate(18); } catch (_) {} }
      active.clear();
      for (const b of dpad.querySelectorAll('.tp-btn')) b.classList.remove('active');
      syncTp();
      tryLocalGrab('Tablet Touch');
    });
    const unpress = () => grabBtn.classList.remove('pressed');
    grabBtn.addEventListener('pointerup', unpress);
    grabBtn.addEventListener('pointercancel', unpress);
    grabBtn.addEventListener('pointerleave', unpress);
    grabBtn.addEventListener('contextmenu', (e) => e.preventDefault());

    const padToggle = $('padToggleBtn');
    if (padToggle) {
      padToggle.addEventListener('click', () => {
        S.padVisible = !S.padVisible;
        pad.classList.toggle('hidden', !S.padVisible);
        updateUI();
      });
    }
    const qrToggle = $('qrToggleBtn');
    if (qrToggle) {
      qrToggle.addEventListener('click', () => {
        S.qrExpanded = !S.qrExpanded;
        elQrPanel.classList.toggle('compact', !S.qrExpanded);
        layout.target = computeTargetRect();
      });
    }
    const resetBtn = $('resetStockBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', resetPrizeStock);
    }
    const newRoomBtn = $('newRoomBtn');
    if (newRoomBtn) {
      newRoomBtn.addEventListener('click', makeNewRoomCode);
    }

    window.addEventListener('storage', (ev) => {
      if (!ev.key) return;
      if (ev.key === 'luckygrab:uiSettings' && ev.newValue) {
        try { applyUiSettings(JSON.parse(ev.newValue), false); } catch (_) {}
      } else if (ev.key === 'luckygrab:prizes' && ev.newValue) {
        try {
          S.prizes = loadStandalonePrizes(JSON.parse(ev.newValue));
          buildPile();
    pourPile();
          renderPrizes();
        } catch (_) {}
      } else if (ev.key === 'luckygrab:stock') {
        S.prizes = loadStandalonePrizes(S.prizes);
        renderPrizes();
      } else if (ev.key === 'luckygrab:room' && ev.newValue && ev.newValue !== S.room) {
        S.room = ev.newValue;
        connectRelay();
      }
    });

    setupAdminPanel();
  }

  function applyUiSettings(patch, persist) {
    if (patch && typeof patch === 'object') {
      S.uiSettings = Object.assign({}, S.uiSettings, patch);
    }
    const u = S.uiSettings;
    const fs = clamp(Number(u.fontScale) || 100, 10, 200);
    const qs = clamp(Number(u.qrSize) || 100, 70, 140);
    const tpos = u.titlePosition || 'top-center';
    const pos = u.qrPosition || 'right';
    const vis = u.qrVisible !== false;

    document.documentElement.style.setProperty('--font-scale', (fs / 100).toFixed(2));
    document.documentElement.style.setProperty('--qr-scale', (qs / 100).toFixed(2));

    const elBrand = document.querySelector('.brand');
    if (elBrand) {
      elBrand.classList.remove('tpos-top-center', 'tpos-top-left', 'tpos-top-right', 'tpos-bottom-center');
      if (tpos !== 'top-center') elBrand.classList.add('tpos-' + tpos);
    }

    elQrPanel.classList.remove('pos-right', 'pos-bottom-right', 'pos-bottom-left', 'pos-top-right', 'pos-top-left', 'pos-bottom-center');
    if (pos !== 'right') elQrPanel.classList.add('pos-' + pos);
    elQrPanel.classList.toggle('hidden', !vis);

    const fInp = $('admFontScale'), fVal = $('admFontVal');
    const tpSel = $('admTitlePos');
    const pSel = $('admQrPos');
    const sInp = $('admQrSize'), sVal = $('admQrSizeVal');
    const vChk = $('admQrVis');
    if (fInp) fInp.value = fs;
    if (fVal) fVal.textContent = fs + '%';
    if (tpSel) tpSel.value = tpos;
    if (pSel) pSel.value = pos;
    if (sInp) sInp.value = qs;
    if (sVal) sVal.textContent = qs + '%';
    if (vChk) vChk.checked = vis;
    document.body.classList.toggle('view-full', u.view !== 'machine');
    if (fitBoxToScreen() && capsules.length && !anim) { buildPile(); pourPile(); }
    const vwSel = $('admView');
    if (vwSel) vwSel.value = u.view === 'machine' ? 'machine' : 'full';
    const thSel = $('admTheme');
    if (thSel) thSel.value = u.theme || 'auto';

    layout.target = computeTargetRect();

    if (persist !== false) {
      try { localStorage.setItem('luckygrab:uiSettings', JSON.stringify(S.uiSettings)); } catch (_) {}
      if (S.connected) {
        net.send({ type: 'settings', settings: S.uiSettings });
      }
    }
  }

  function setupAdminPanel() {
    const panel = $('adminPanel');
    const toggleBtn = $('adminToggleBtn');
    const closeBtn = $('adminCloseBtn');
    const fInp = $('admFontScale');
    const pSel = $('admQrPos');
    const sInp = $('admQrSize');
    const vChk = $('admQrVis');
    const resetUiBtn = $('admResetUiBtn');
    const resetStockAdm = $('admResetStockBtn');

    applyUiSettings(S.uiSettings, false);

    if (toggleBtn && panel) {
      toggleBtn.addEventListener('click', () => {
        panel.classList.toggle('hidden');
      });
    }
    if (closeBtn && panel) {
      closeBtn.addEventListener('click', () => panel.classList.add('hidden'));
    }
    if (fInp) {
      fInp.addEventListener('input', () => applyUiSettings({ fontScale: Number(fInp.value) }, true));
    }
    const tpSel = $('admTitlePos');
    if (tpSel) {
      tpSel.addEventListener('change', () => applyUiSettings({ titlePosition: tpSel.value }, true));
    }
    if (pSel) {
      pSel.addEventListener('change', () => applyUiSettings({ qrPosition: pSel.value }, true));
    }
    if (sInp) {
      sInp.addEventListener('input', () => applyUiSettings({ qrSize: Number(sInp.value) }, true));
    }
    if (vChk) {
      vChk.addEventListener('change', () => applyUiSettings({ qrVisible: vChk.checked }, true));
    }
    const skSel = $('admSkin');
    if (skSel) {
      skSel.value = S.uiSettings.skin || 'neon';
      skSel.addEventListener('change', () => { applyUiSettings({ skin: skSel.value }, true); spriteCache.clear(); });
    }
    const vwSel = $('admView');
    if (vwSel) vwSel.addEventListener('change', () => applyUiSettings({ view: vwSel.value }, true));
    const thSel = $('admTheme');
    if (thSel) {
      thSel.innerHTML = '<option value="auto">Automatic (Current Month)</option>' +
        Object.keys(THEMES).map((k) => `<option value="${k}">${THEMES[k].name}</option>`).join('');
      thSel.value = S.uiSettings.theme || 'auto';
      thSel.addEventListener('change', () => applyUiSettings({ theme: thSel.value }, true));
    }
    if (resetUiBtn) {
      resetUiBtn.addEventListener('click', () => applyUiSettings(DEFAULT_UI_SETTINGS, true));
    }
    if (resetStockAdm) {
      resetStockAdm.addEventListener('click', resetPrizeStock);
    }
  }

  /* --------------------------------------------------------------- sound */
  const Sound = {
    ctx: null,
    enabled: true,
    init() {
      if (!this.enabled) return;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try { this.ctx = new AC(); } catch (e) { return; }
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone(freq, dur, type, gain, slideTo) {
      if (!this.enabled || !this.ctx) return;
      const t0 = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain || 0.05, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    },
    win() {
      if (!this.enabled) return;
      this.init();
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.42, 'triangle', 0.06), i * 105));
      setTimeout(() => this.tone(1568, 0.7, 'sine', 0.035), 600);
    },
    thud() {
      this.init();
      this.tone(180, 0.16, 'sine', 0.08, 70);
    },
    clack() {
      if (!this.enabled || !this.ctx) return;
      this.tone(1400 + Math.random() * 900, 0.05, 'triangle', 0.025, 700);
    },
    tick() {
      this.init();
      this.tone(880, 0.05, 'square', 0.02);
    }
  };

  document.addEventListener('pointerdown', () => Sound.init(), { once: true });

  $('soundBtn').addEventListener('click', (e) => {
    Sound.enabled = !Sound.enabled;
    e.currentTarget.textContent = Sound.enabled ? '🔈' : '🔇';
    if (Sound.enabled) { Sound.init(); Sound.tick(); }
  });

  $('fullBtn').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (e) { /* noop */ }
  });

  /* ----------------------------------------------------------------- boot */
  // 디버깅/자동 점검용 핸들 (화면 표시에는 영향 없음)
  window.LUCKY = {
    S, crane,
    get capsules() { return capsules; },
    get anim() { return anim; },
    grab: () => tryLocalGrab(),
    startGrabAnim, showBanner, celebrate
  };

  window.addEventListener('resize', resize);
  setupTouchPad();
  resize();
  buildPile();
  renderPrizes();
  updateUI();
  // GitHub Pages 또는 file:// 로 열었을 때는 기다리지 않고 즉시 태블릿 웹 단독+QR중계 모드로 시작!
  if (/\.github\.io$/i.test(location.hostname) || location.protocol === 'file:') {
    enableStandaloneMode();
  } else {
    net.connect();
    setTimeout(() => {
      if (!S.connected) enableStandaloneMode();
    }, 1000);
  }
  requestAnimationFrame(frame);
  // 화면 갱신 (연결 상태 주기 점검)
  setInterval(() => {
    if (!S.connected && !S.standalone) updateUI();
  }, 2000);
})();
