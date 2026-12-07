/* =====================================================================
   LUCKY GRAB — 스마트폰 컨트롤러
   WebSocket 으로 메인 화면의 집게를 실시간 조작합니다.
   ===================================================================== */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const elPill = $('connPill');
  const elConnText = $('connText');
  const elTurnTitle = $('turnTitle');
  const elTurnSub = $('turnSub');
  const elTurnCard = $('turnCard');
  const elGrab = $('grabBtn');
  const elDpad = $('dpad');
  const elFoot = $('foot');
  const elOverlay = $('overlay');
  const elWinPrize = $('winPrize');
  const elWinSub = $('winSub');
  const elToast = $('toast');
  const elBlocker = $('blocker');
  const elHubText = $('hubText');

  const S = {
    ws: null,
    relayMode: false,
    room: '',
    everConnected: false,
    connected: false,
    identityReady: false,
    joinRejected: false,
    id: '',
    phase: 'idle',
    isActive: false,
    ahead: null,
    queueLength: 0,
    controllerCount: 0,
    myGrab: false,
    label: ''
  };

  let myGrabTimer = null;

  /* ---------------------------------------------------------------- toast */
  let toastTimer = null;
  function toast(text, ms) {
    elToast.textContent = text;
    elToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('show'), ms || 2400);
  }

  function vibrate(pattern) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (e) { /* noop */ }
    }
  }

  /* ------------------------------------------------------------------ net */
  function wsUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + location.host + '/ws';
  }

  function readRoomFromUrl() {
    const m = location.search.match(/[?&]room=([A-Za-z0-9]+)/);
    if (m) return m[1].toUpperCase();
    try { return (localStorage.getItem('luckygrab:room') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); } catch (_) { return ''; }
  }

  function showJoinOverlay() {
    const ov = $('joinOverlay');
    const inp = $('joinInput');
    if (!ov) return;
    elBlocker.classList.add('hide');
    if (inp) inp.value = S.room || '';
    ov.classList.add('show');
    setTimeout(() => { if (inp) inp.focus(); }, 100);
  }

  function joinRoomFromInput() {
    const inp = $('joinInput');
    const ov = $('joinOverlay');
    if (!inp) return;
    const code = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      toast('Room codes must contain at least 4 characters');
      return;
    }
    S.room = code;
    try { localStorage.setItem('luckygrab:room', code); } catch (_) {}
    if (ov) ov.classList.remove('show');
    connectRelayMode();
  }

  const elRoomChip = $('roomChip');
  const elRoomLabel = $('roomLabel');
  if (elRoomChip) elRoomChip.addEventListener('click', showJoinOverlay);
  if ($('joinBtn')) $('joinBtn').addEventListener('click', joinRoomFromInput);
  if ($('joinInput')) $('joinInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoomFromInput(); });

  function relayTopic() {
    return 'luckygrab-' + (S.room || 'default').toLowerCase();
  }

  function publishRelay(obj) {
    if (!S.room) return Promise.resolve();
    return fetch('https://ntfy.sh/' + relayTopic(), {
      method: 'POST',
      body: JSON.stringify(obj),
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' }
    }).catch(() => {});
  }

  function connectRelayMode() {
    if (!S.room) {
      showJoinOverlay();
      return;
    }
    S.relayMode = true;
    S.connected = true;
    S.everConnected = true;
    S.isActive = true;
    S.phase = 'ready';
    S.label = (window.LuckyPoints && LuckyPoints.name()) || 'Phone';
    elBlocker.classList.add('hide');
    if (window.LuckyPoints && !LuckyPoints.ready()) LuckyPoints.ask();
    if (elRoomChip && elRoomLabel) {
      elRoomChip.hidden = false;
      elRoomLabel.textContent = S.room;
    }
    elFoot.textContent = 'Hold a direction to keep the claw moving (Room ' + S.room + ')';
    render();
    publishRelay({ k: 'hello', label: S.label });

    let ws;
    try {
      ws = new WebSocket('wss://ntfy.sh/' + relayTopic() + '/ws');
    } catch (e) {
      return;
    }
    ws.onmessage = (ev) => {
      let wrapper, msg;
      try {
        wrapper = JSON.parse(ev.data);
        if (!wrapper || wrapper.event !== 'message' || !wrapper.message) return;
        msg = JSON.parse(wrapper.message);
      } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.k === 'busy') {
        S.phase = 'grabbing';
        render();
      } else if (msg.k === 'win' && msg.prize) {
        clearTimeout(myGrabTimer);
        S.phase = 'result';
        if (S.myGrab) {
          S.myGrab = false;
          showWin(msg.prize, msg.label);
          if (window.LuckyPoints) LuckyPoints.save(msg.prize, (t) => { elWinSub.textContent = t; });
        } else {
          toast('🎉 You won ' + msg.prize.name + '!', 3200);
        }
        render();
      } else if (msg.k === 'miss') {
        clearTimeout(myGrabTimer);
        if (S.myGrab) { S.myGrab = false; vibrate([60, 40, 60]); toast('Almost! The ball slipped. Try again!', 3200); }
        S.phase = 'ready';
        render();
      } else if (msg.k === 'ready') {
        S.phase = 'ready';
        S.myGrab = false;
        render();
      }
    };
    ws.onclose = () => {
      setTimeout(connectRelayMode, 2500);
    };
  }

  // 학생 확인이 끝나면 화면에 보일 이름을 학생 이름으로
  window.addEventListener('lucky-student', (e) => {
    if (e.detail && e.detail.name) {
      S.label = e.detail.name;
      S.identityReady = true;
      if (S.relayMode) publishRelay({ k: 'hello', label: S.label });
      else if (!S.connected && !S.joinRejected) connect();
    }
  });

  function connect() {
    if (S.joinRejected) return;
    if (window.LuckyPoints && !S.identityReady) {
      elBlocker.classList.add('hide');
      LuckyPoints.ask();
      return;
    }
    elBlocker.classList.remove('hide');
    S.room = readRoomFromUrl();
    S.label = S.label || (window.LuckyPoints && LuckyPoints.name()) || 'Player';
    if (/\.github\.io$/i.test(location.hostname) || location.protocol === 'file:') {
      connectRelayMode();
      return;
    }
    let ws;
    try {
      ws = new WebSocket(wsUrl());
    } catch (e) {
      connectRelayMode();
      return;
    }
    S.ws = ws;
    const fallbackTimer = setTimeout(() => {
      if (!S.connected) {
        try { ws.close(); } catch (_) {}
        connectRelayMode();
      }
    }, 1300);

    ws.onopen = () => {
      clearTimeout(fallbackTimer);
      S.connected = true;
      S.everConnected = true;
      ws.send(JSON.stringify({ type: 'hello', role: 'controller', label: S.label }));
      elBlocker.classList.add('hide');
      render();
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      handle(msg);
    };

    ws.onclose = () => {
      clearTimeout(fallbackTimer);
      if (S.relayMode) return;
      if (S.joinRejected) {
        S.connected = false;
        S.isActive = false;
        releaseAll();
        render();
        return;
      }
      if (!S.everConnected && S.room) {
        connectRelayMode();
        return;
      }
      S.connected = false;
      S.isActive = false;
      releaseAll();
      render();
      if (!S.everConnected) {
        elBlocker.classList.remove('hide');
      } else {
        toast('Connection lost. Reconnecting...', 3000);
      }
      setTimeout(connect, 1500);
    };

    ws.onerror = () => {
      try { ws.close(); } catch (e) { /* noop */ }
    };
  }

  function send(obj) {
    if (S.relayMode) {
      if (obj.type === 'input') publishRelay({ k: 'in', x: obj.x, z: obj.z });
      else if (obj.type === 'grab') publishRelay({ k: 'grab', label: S.label || 'Phone' });
      return true;
    }
    if (S.ws && S.ws.readyState === 1) {
      S.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function handle(msg) {
    switch (msg.type) {
      case 'hello':
        S.id = msg.id || '';
        S.label = msg.label || '';
        elFoot.textContent = 'Hold a direction to keep the claw moving';
        break;

      case 'state': {
        const wasActive = S.isActive;
        S.phase = msg.phase;
        S.isActive = !!msg.isActive;
        S.ahead = msg.ahead;
        S.queueLength = msg.queueLength || 0;
        S.controllerCount = msg.controllerCount || 0;

        if (!wasActive && S.isActive) {
          vibrate([30, 50, 30]);
          toast("It's your turn! Move the claw.", 2600);
        }
        if (msg.phase === 'ready' && S.myGrab) S.myGrab = false;
        render();
        break;
      }

      case 'grab_result':
      case 'result':
        clearTimeout(myGrabTimer);
        if (msg.won && msg.prize && (msg.playerId === S.id || S.myGrab)) {
          S.myGrab = false;
          showWin(msg.prize, msg.playerLabel);
        } else if (msg.won && msg.prize) {
          toast((msg.playerLabel || 'A player') + ' won ' + msg.prize.name + '!', 3200);
        } else if (S.myGrab) {
          S.myGrab = false;
          vibrate([60, 40, 60]);
          toast('Balls are not prizes. Grab a gift box to win!', 3200);
        } else {
          toast((msg.playerLabel || 'A player') + ' grabbed a ball. No prize this time!', 3200);
        }
        break;

      case 'round_over':
        S.joinRejected = true;
        S.phase = 'result';
        S.isActive = false;
        clearTimeout(myGrabTimer);
        S.myGrab = false;
        if (msg.playerId === S.id) {
          showWin(msg.prize, msg.playerLabel);
        } else {
          toast((msg.playerLabel || 'لأحد اللاعبين') + ' فاز! امسح الرمز للانضمام للجولة التالية.', 5000);
        }
        render();
        break;

      case 'full':
        S.joinRejected = true;
        S.isActive = false;
        toast('اكتمل عدد اللاعبين (الحد الأقصى ' + (msg.maximum || 3) + '). امسح الرمز في الجولة التالية.', 5000);
        render();
        break;

      case 'round_closed':
        S.joinRejected = true;
        S.isActive = false;
        toast('انتهت الجولة. امسح الرمز للانضمام للجولة التالية.', 5000);
        render();
        break;

      case 'notice':
        toast(msg.text, 4000);
        break;

      case 'pong':
        break;

      default:
        break;
    }
  }

  /* --------------------------------------------------------------- render */
  function render() {
    const active = S.connected && S.isActive;
    const grabbing = active && S.phase === 'grabbing';

    // 상태 배지
    elPill.className = 'pill';
    if (S.joinRejected) {
      elConnText.textContent = 'Round over · Scan the QR code to join the next round';
    } else if (!S.connected) {
      elConnText.textContent = 'Disconnected · Reconnecting';
    } else if (grabbing) {
      elPill.classList.add('busy');
      elConnText.textContent = 'Grabbing';
    } else if (active) {
      elPill.classList.add('turn');
      elConnText.textContent = 'Your turn';
    } else {
      elPill.classList.add('online');
      elConnText.textContent = 'Connected · Waiting';
    }

    // 안내 문구
    elTurnTitle.classList.toggle('active', active && !grabbing);
    if (S.joinRejected) {
      elTurnTitle.textContent = 'Round Over';
      elTurnSub.textContent = 'Scan the QR code again to join the next round';
    } else if (!S.connected) {
      elTurnTitle.textContent = 'Connecting...';
      elTurnSub.textContent = 'Make sure the main screen is running';
    } else if (grabbing) {
      elTurnTitle.textContent = 'Grabbing...';
      elTurnSub.textContent = 'The claw is picking up a prize';
    } else if (active) {
      elTurnTitle.textContent = 'Your Turn! 🎯';
      elTurnSub.textContent = 'Move the claw with the arrows and tap GRAB';
    } else if (S.ahead && S.ahead > 0) {
      elTurnTitle.textContent = 'Waiting';
      elTurnSub.textContent = S.ahead + ' player(s) ahead · Your turn is coming';
    } else {
      elTurnTitle.textContent = 'Waiting';
      elTurnSub.textContent = S.controllerCount > 1 ? 'Another player is grabbing' : 'Please wait';
    }

    // 버튼 활성화
    const canGrab = active && !grabbing;
    elGrab.disabled = !canGrab;
    elGrab.classList.toggle('ready', canGrab && S.phase !== 'result');
    for (const btn of elDpad.querySelectorAll('.dbtn')) {
      btn.disabled = !canGrab;
    }
    elHubText.textContent = activeDirs.size ? 'Moving' : (active ? 'Control' : 'Waiting');

    if (!canGrab) releaseAll(true);
  }

  /* ---------------------------------------------------------------- input */
  const DIRS = {    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0]
  };
  const activeDirs = new Set();
  let lastSent = { x: 0, z: 0 };
  let sendTimer = null;

  function currentVector() {
    let x = 0, z = 0;
    for (const d of activeDirs) {
      const v = DIRS[d];
      if (!v) continue;
      x += v[0];
      z += v[1];
    }
    return { x: Math.max(-1, Math.min(1, x)), z: Math.max(-1, Math.min(1, z)) };
  }

  function pushInput(force) {
    if (!S.connected || !S.isActive || S.phase === 'grabbing') return;
    const v = currentVector();
    if (!force && v.x === lastSent.x && v.z === lastSent.z) return;
    lastSent = v;
    send({ type: 'input', x: v.x, z: v.z });
  }

  function startLoop() {
    stopLoop();
    sendTimer = setInterval(() => pushInput(false), 70);
  }
  function stopLoop() {
    if (sendTimer) clearInterval(sendTimer);
    sendTimer = null;
  }

  function releaseAll(silent) {
    if (!activeDirs.size && !silent) return;
    activeDirs.clear();
    for (const btn of elDpad.querySelectorAll('.dbtn')) btn.classList.remove('active');
    elHubText.textContent = S.isActive ? 'Control' : 'Waiting';
    lastSent = { x: 0, z: 0 };
    stopLoop();
    if (!silent) pushInput(true);
    else send({ type: 'input', x: 0, z: 0 });
  }

  for (const btn of elDpad.querySelectorAll('.dbtn')) {
    const dir = btn.dataset.dir;

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (btn.disabled) return;
      unlockScreen();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      activeDirs.add(dir);
      btn.classList.add('active');
      elHubText.textContent = 'Moving';
      vibrate(8);
      pushInput(true);
      startLoop();
    });

    const end = (e) => {
      if (!activeDirs.has(dir)) return;
      activeDirs.delete(dir);
      btn.classList.remove('active');
      if (!activeDirs.size) {
        stopLoop();
        elHubText.textContent = S.isActive ? 'Control' : 'Waiting';
      }
      pushInput(true);
    };

    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('pointerleave', (e) => {
      // 포인터 캡처가 안 되는 브라우저 대비
      if (e.buttons === 0) end(e);
    });
    btn.addEventListener('lostpointercapture', end);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /* GRAB */
  elGrab.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (elGrab.disabled) return;
    if (window.LuckyPoints && !LuckyPoints.ready()) { LuckyPoints.ask(); return; }
    unlockScreen();
    elGrab.classList.add('pressed');
    vibrate(18);
    if (S.connected && S.isActive && S.phase !== 'grabbing') {
      S.myGrab = true;
      clearTimeout(myGrabTimer);
      myGrabTimer = setTimeout(() => { S.myGrab = false; }, 20000);
      releaseAll(true);
      send({ type: 'grab' });
    }
  });
  const unpressed = () => elGrab.classList.remove('pressed');
  elGrab.addEventListener('pointerup', unpressed);
  elGrab.addEventListener('pointercancel', unpressed);
  elGrab.addEventListener('pointerleave', unpressed);
  elGrab.addEventListener('contextmenu', (e) => e.preventDefault());

  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

  /* ---------------------------------------------------------------- win UI */
  let winTimer = null;
  function showWin(prize, playerLabel) {
    elWinPrize.textContent = (prize.emoji ? prize.emoji + ' ' : '') + prize.name;
    elWinSub.textContent = (playerLabel ? playerLabel + ' · ' : '') + 'Congratulations!';
    elOverlay.classList.add('show');
    vibrate([40, 60, 40, 60, 120]);
    clearTimeout(winTimer);
    winTimer = setTimeout(hideWin, 9000);
  }
  function hideWin() {
    elOverlay.classList.remove('show');
    clearTimeout(winTimer);
  }
  $('winClose').addEventListener('click', hideWin);

  /* ------------------------------------------------------------ wake lock */
  let wakeLock = null;
  async function unlockScreen() {
    try {
      if (!wakeLock && 'wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (e) { /* noop */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') unlockScreen();
  });

  /* ----------------------------------------------------------------- boot */
  connect();
  setInterval(() => { if (S.connected) send({ type: 'ping', t: Date.now() }); }, 25000);
  window.addEventListener('online', () => { if (!S.connected) connect(); });
})();
