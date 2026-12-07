'use strict';
/* 간단한 자체 점검 스크립트:  node test/verify.js  (서버가 켜져 있어야 합니다) */
const http = require('http');

const PORT = process.env.PORT || process.argv[2] || 3000;
const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0, fail = 0;

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
}

function get(path) {
  return new Promise((resolve, reject) => {
    const req = http.get(BASE + path, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('timeout')));
  });
}

function openSocket(role, label) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const messages = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].type === msg.type && (!waiters[i].pred || waiters[i].pred(msg))) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(msg);
        }
      }
    });
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'hello', role, label }));
      resolve({
        ws,
        messages,
        send: (o) => ws.send(JSON.stringify(o)),
        waitFor(type, ms = 5000, pred = null) {
          for (let i = messages.length - 1; i >= 0; i--) {
            const m = messages[i];
            if (m.type === type && (!pred || pred(m))) return Promise.resolve(m);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(type + ' timeout')), ms);
            waiters.push({ type, pred, resolve: res, timer });
          });
        },
        close: () => ws.close()
      });
    });
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log('\n🔎 LUCKY GRAB 자체 점검 (' + BASE + ')\n');

  /* --- HTTP --- */
  const home = await get('/');
  ok('메인 화면 / 응답', home.status === 200 && home.body.includes('LUCKY'), 'status ' + home.status);

  const ctrl = await get('/controller');
  ok('컨트롤러 /controller 응답', ctrl.status === 200 && ctrl.body.includes('GRAB'), 'status ' + ctrl.status);

  const css = await get('/css/display.css');
  ok('CSS 파일 응답', css.status === 200 && css.body.includes('.qr-panel'));

  const giftImage = await get('/images/christmas-cutouts.png');
  ok('선물 상자 이미지 응답', giftImage.status === 200);

  const wallImage = await get('/images/download%20(4).jfif');
  ok('크리스마스 배경 이미지 응답', wallImage.status === 200);

  const js = await get('/js/display.js');
  ok('디스플레이 스크립트 응답', js.status === 200 && js.body.includes('drawScene'));

  const qrlib = await get('/vendor/qrcode.js');
  ok('QR 라이브러리 응답', qrlib.status === 200);

  const cfgRes = await get('/api/config');
  let cfg = null;
  try { cfg = JSON.parse(cfgRes.body); } catch (e) { /* noop */ }
  ok('/api/config JSON', cfgRes.status === 200 && cfg && Array.isArray(cfg.prizes) && cfg.prizes.length > 0);
  ok('선물 상자가 구슬과 같은 경품 목록에 포함됨', !!(cfg && cfg.prizes.some((p) => p.id === 'christmas-gift' && p.kind === 'gift-box' && p.quantity > 0)));
  ok('컨트롤러 주소 포함', !!(cfg && cfg.urls && (cfg.urls.lan || cfg.urls.local)), JSON.stringify(cfg && cfg.urls));
  ok('QR용 접속 주소 형식', !!(cfg && cfg.urls && cfg.urls.local.endsWith('/controller')));

  const nf = await get('/nope');
  ok('없는 경로 404', nf.status === 404);

  const trav = await get('/../server.js');
  ok('상위 경로 접근 차단', trav.status === 404 || trav.status === 403, 'status ' + trav.status);

  /* --- WebSocket --- */
  const display = await openSocket('display');
  const dHello = await display.waitFor('hello');
  ok('디스플레이 접속 · hello 수신', dHello.role === 'display' && dHello.config.prizes.length > 0);

  const controller = await openSocket('controller', 'Player One');
  const cHello = await controller.waitFor('hello');
  ok('컨트롤러 이름 접속 · hello 수신', cHello.role === 'controller' && cHello.label === 'Player One' && !!cHello.id, cHello.label);

  await sleep(200);
  const cState = await controller.waitFor('state');
  ok('참가자 즉시 제어 가능', cState.isActive === true && cState.ahead === 0);
  ok('연결 수 집계', cState.controllerCount === 1, 'count=' + cState.controllerCount);

  const dState = await display.waitFor('state', 4000, (m) => m.controllerCount === 1);
  ok('디스플레이가 컨트롤러 수를 받음', dState.controllerCount === 1);

  const c2 = await openSocket('controller', 'Player Two');
  const c2Hello = await c2.waitFor('hello');
  const c3 = await openSocket('controller', 'Player Three');
  const c3Hello = await c3.waitFor('hello');
  await sleep(200);
  ok('최대 3명 동시 참여', (await c3.waitFor('state')).controllerCount === 3);
  const joined = await display.waitFor('state', 4000, (m) => m.controllerCount === 3);
  ok('디스플레이가 각 참가자를 받음', joined.players.length === 3 &&
    joined.players.some((p) => p.id === cHello.id && p.label === 'Player One') &&
    joined.players.some((p) => p.id === c2Hello.id && p.label === 'Player Two') &&
    joined.players.some((p) => p.id === c3Hello.id && p.label === 'Player Three'));

  const c4 = await openSocket('controller', 'Player Four');
  const full = await c4.waitFor('full');
  ok('4번째 참가자 거부', full.maximum === 3);
  c4.close();

  /* 입력별 플레이어 독립 */
  controller.send({ type: 'input', x: 1, z: -1 });
  const relay = await display.waitFor('input', 4000, (m) => m.playerId === cHello.id);
  ok('이동 입력이 올바른 hook에 연결됨', relay.x === 1 && relay.z === -1 && relay.playerLabel === 'Player One');

  /* 동시 뽑기 */
  const before = (await get('/healthz'));
  const beforePrizes = JSON.parse(before.body).prizes;
  const beforeTotal = beforePrizes.reduce((s, p) => s + p.remaining, 0);

  controller.send({ type: 'grab' });
  c2.send({ type: 'grab' });
  const grabStart = await display.waitFor('grab_start', 4000, (m) => m.playerId === cHello.id);
  const grabStart2 = await display.waitFor('grab_start', 4000, (m) => m.playerId === c2Hello.id);
  ok('동시 hook마다 경품 추첨', !!grabStart.prize && grabStart.prize.kind === 'gift-box' &&
    !!grabStart2.prize && grabStart2.prize.kind === 'gift-box');
  const grabbingState = await controller.waitFor('state', 4000, (m) => m.phase === 'grabbing');
  ok('플레이어별 뽑기 진행 상태', !!grabbingState && grabbingState.players.some((p) => p.id === cHello.id && p.grabbing));

  display.send({ type: 'grab_done', playerId: cHello.id, kind: 'ball', prizeId: 'americano' });
  const ballResult = await controller.waitFor('grab_result', 4000, (m) => m.playerId === cHello.id);
  ok('ball pickup is a loss', ballResult.won === false && ballResult.prize === null);

  await sleep(300);
  const afterBall = JSON.parse((await get('/healthz')).body).prizes;
  const afterBallTotal = afterBall.reduce((s, p) => s + p.remaining, 0);
  ok('ball loss does not consume stock', afterBallTotal === beforeTotal);

  controller.send({ type: 'grab' });
  const giftGrabStart = await display.waitFor('grab_start', 4000, (m) => m.playerId === cHello.id && m.round > grabStart.round);
  display.send({ type: 'grab_done', playerId: cHello.id, kind: 'gift-box', prizeId: giftGrabStart.prize.id });
  const giftResult = await controller.waitFor('round_over', 5000, (m) => m.round === giftGrabStart.round);
  ok('first gift-box pickup ends the round', giftResult.won === true && giftResult.prize.kind === 'gift-box' && giftResult.playerId === cHello.id);
  const c2Round = await c2.waitFor('round_over', 5000, (m) => m.round === giftGrabStart.round);
  ok('round winner is broadcast to other players', c2Round.playerLabel === 'Player One');

  await sleep(300);
  const afterGift = JSON.parse((await get('/healthz')).body).prizes;
  const afterGiftTotal = afterGift.reduce((s, p) => s + p.remaining, 0);
  ok('gift-box win decrements stock', afterGiftTotal === beforeTotal - 1, `${beforeTotal} → ${afterGiftTotal}`);

  const reset = await display.waitFor('round_reset', 5000);
  ok('다음 라운드가 새 스캔을 위해 초기화됨', reset.round > giftGrabStart.round);
  await sleep(250);
  const c4Next = await openSocket('controller', 'Player Four');
  const c4NextHello = await c4Next.waitFor('hello');
  ok('새 라운드에서 재접속 가능', c4NextHello.label === 'Player Four');

  display.close();
  controller.close();
  c2.close();
  c3.close();
  c4Next.close();

  console.log('\n──────────────────────────────');
  console.log(`  결과: ${pass}개 통과, ${fail}개 실패\n`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error('\n❌ 점검 중 오류:', err.message, '\n');
  process.exit(1);
});
