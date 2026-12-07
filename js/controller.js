/* QR-controlled phone controller using Vercel HTTP APIs. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const elPill = $('connPill');
  const elConnText = $('connText');
  const elTurnTitle = $('turnTitle');
  const elTurnSub = $('turnSub');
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
    room: '',
    id: '',
    label: '',
    connected: false,
    connecting: false,
    joinRejected: false,
    isActive: false,
    phase: 'idle',
    controllerCount: 0,
    cursor: null,
    myGrab: false
  };

  let pollTimer = null;
  let toastTimer = null;
  let myGrabTimer = null;
  let winTimer = null;

  function toast(text, ms) {
    elToast.textContent = text;
    elToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('show'), ms || 2400);
  }

  function vibrate(pattern) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }

  function readRoomFromUrl() {
    const match = location.search.match(/[?&]room=([A-Za-z0-9]+)/);
    if (match) return match[1].toUpperCase();
    try {
      return (localStorage.getItem('luckygrab:room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    } catch (_) {
      return '';
    }
  }

  function api(path, options) {
    return fetch(path, Object.assign({
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store'
    }, options || {})).then(async (response) => {
      let payload = {};
      try { payload = await response.json(); } catch (_) {}
      if (!response.ok) {
        const error = new Error(payload.error || 'The request failed.');
        error.status = response.status;
        error.code = payload.code;
        throw error;
      }
      return payload;
    });
  }

  function showJoinOverlay() {
    const overlay = $('joinOverlay');
    const input = $('joinInput');
    if (!overlay) return;
    elBlocker.classList.add('hide');
    if (input) input.value = S.room || '';
    overlay.classList.add('show');
    setTimeout(() => { if (input) input.focus(); }, 100);
  }

  function joinRoomFromInput() {
    const input = $('joinInput');
    const overlay = $('joinOverlay');
    if (!input) return;
    const code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      toast('The room code must contain at least 4 characters');
      return;
    }
    S.room = code;
    try { localStorage.setItem('luckygrab:room', code); } catch (_) {}
    if (overlay) overlay.classList.remove('show');
    connect();
  }

  const elRoomChip = $('roomChip');
  const elRoomLabel = $('roomLabel');
  if (elRoomChip) elRoomChip.addEventListener('click', showJoinOverlay);
  if ($('joinBtn')) $('joinBtn').addEventListener('click', joinRoomFromInput);
  if ($('joinInput')) $('joinInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') joinRoomFromInput();
  });

  function connect() {
    if (S.connecting || S.connected || S.joinRejected) return;
    if (window.LuckyPoints && !LuckyPoints.ready()) {
      elBlocker.classList.add('hide');
      LuckyPoints.ask();
      return;
    }
    S.room = S.room || readRoomFromUrl();
    if (!S.room) {
      showJoinOverlay();
      return;
    }
    S.label = (window.LuckyPoints && LuckyPoints.name()) || S.label || 'Player';
    S.connecting = true;
    elBlocker.classList.remove('hide');

    api('/api/join', {
      method: 'POST',
      body: JSON.stringify({ room: S.room, name: S.label })
    }).then((result) => {
      S.id = result.player.id;
      S.label = result.player.name;
      S.cursor = result.state.cursor;
      S.connected = true;
      S.connecting = false;
      elBlocker.classList.add('hide');
      if (elRoomChip && elRoomLabel) {
        elRoomChip.hidden = false;
        elRoomLabel.textContent = S.room;
      }
      elFoot.textContent = 'Hold a direction to move the claw (Room ' + S.room + ')';
      applyState(result.state);
      poll();
    }).catch((error) => {
      S.connecting = false;
      elBlocker.classList.add('hide');
      if (error.code === 'full' || error.code === 'round_closed') {
        S.joinRejected = true;
        toast(error.message, 5000);
        render();
        return;
      }
      toast(error.message || 'Could not connect. Retrying...', 3500);
      render();
      clearTimeout(pollTimer);
      pollTimer = setTimeout(connect, 2500);
    });
  }

  function applyState(state) {
    S.phase = state.phase || 'idle';
    S.isActive = !!state.isActive && !S.joinRejected;
    S.controllerCount = Number(state.controllerCount) || 0;
    if (state.cursor != null) S.cursor = state.cursor;
    render();
  }

  function handleEvent(event) {
    if (!event || typeof event !== 'object') return;
    if (event.type === 'round_over') {
      S.joinRejected = true;
      S.phase = 'result';
      S.isActive = false;
      S.myGrab = false;
      clearTimeout(myGrabTimer);
      if (event.playerId === S.id) {
        showWin(event.prize, event.playerLabel);
      } else {
        toast((event.playerLabel || 'A player') + ' won! Scan again for the next round.', 5000);
      }
      render();
    } else if (event.type === 'grab_result') {
      clearTimeout(myGrabTimer);
      if (event.playerId === S.id && S.myGrab) {
        S.myGrab = false;
        vibrate([60, 40, 60]);
        toast('Only gift boxes win. Try again!', 3200);
      } else if (event.playerId !== S.id) {
        toast((event.playerLabel || 'Someone') + ' did not win this grab.', 2600);
      }
      render();
    } else if (event.type === 'notice') {
      toast(event.text, 4000);
    }
  }

  function poll() {
    if (!S.connected || !S.id) return;
    const query = new URLSearchParams({ room: S.room, playerId: S.id });
    if (S.cursor != null) query.set('after', S.cursor);
    api('/api/state?' + query.toString()).then((state) => {
      applyState(state);
      for (const event of state.events || []) handleEvent(event);
      if (state.cursor != null) S.cursor = state.cursor;
      pollTimer = setTimeout(poll, S.isActive ? 1200 : 2400);
    }).catch((error) => {
      S.connected = false;
      S.isActive = false;
      render();
      toast(error.message || 'Connection lost. Reconnecting...', 3000);
      pollTimer = setTimeout(() => {
        S.connected = true;
        poll();
      }, 2000);
    });
  }

  function send(command) {
    if (!S.connected || !S.id) return false;
    api('/api/command', {
      method: 'POST',
      body: JSON.stringify(Object.assign({
        room: S.room,
        playerId: S.id
      }, command))
    }).catch((error) => {
      toast(error.message || 'Could not send the command.', 3000);
    });
    return true;
  }

  function render() {
    const active = S.connected && S.isActive && !S.joinRejected;
    const grabbing = active && S.phase === 'grabbing';

    elPill.className = 'pill';
    if (S.joinRejected) {
      elConnText.textContent = 'Round complete · Scan to rejoin';
    } else if (!S.connected) {
      elConnText.textContent = 'Disconnected · Reconnecting';
    } else if (grabbing) {
      elPill.classList.add('busy');
      elConnText.textContent = 'Grabbing';
    } else if (active) {
      elPill.classList.add('turn');
      elConnText.textContent = 'Your Turn';
    } else {
      elPill.classList.add('online');
      elConnText.textContent = 'Connected · Waiting';
    }

    elTurnTitle.classList.toggle('active', active && !grabbing);
    if (S.joinRejected) {
      elTurnTitle.textContent = 'Round Complete';
      elTurnSub.textContent = 'Scan the QR code again to join the next round';
    } else if (!S.connected) {
      elTurnTitle.textContent = 'Connecting...';
      elTurnSub.textContent = 'Checking the game room';
    } else if (grabbing) {
      elTurnTitle.textContent = 'Grabbing...';
      elTurnSub.textContent = 'The claw is picking up a prize';
    } else if (active) {
      elTurnTitle.textContent = 'Your Turn! 🎯';
      elTurnSub.textContent = 'Use the arrow buttons to move the claw and press GRAB';
    } else {
      elTurnTitle.textContent = 'Waiting';
      elTurnSub.textContent = S.controllerCount > 1 ? 'Another player is grabbing' : 'Please wait';
    }

    const canGrab = active && !grabbing;
    elGrab.disabled = !canGrab;
    elGrab.classList.toggle('ready', canGrab);
    for (const button of elDpad.querySelectorAll('.dbtn')) button.disabled = !canGrab;
    elHubText.textContent = activeDirs.size ? 'Moving' : (active ? 'Control' : 'Waiting');
    if (!canGrab) releaseAll(true);
  }

  const DIRS = {
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0]
  };
  const activeDirs = new Set();
  let lastSent = { x: 0, z: 0 };
  let sendTimer = null;

  function currentVector() {
    let x = 0, z = 0;
    for (const direction of activeDirs) {
      const vector = DIRS[direction];
      if (!vector) continue;
      x += vector[0];
      z += vector[1];
    }
    return { x: Math.max(-1, Math.min(1, x)), z: Math.max(-1, Math.min(1, z)) };
  }

  function pushInput(force) {
    if (!S.connected || !S.isActive || S.phase === 'grabbing') return;
    const vector = currentVector();
    if (!force && vector.x === lastSent.x && vector.z === lastSent.z) return;
    lastSent = vector;
    send({ type: 'input', x: vector.x, z: vector.z });
  }

  function stopLoop() {
    if (sendTimer) clearInterval(sendTimer);
    sendTimer = null;
  }

  function releaseAll(silent) {
    if (!activeDirs.size && !silent) return;
    activeDirs.clear();
    for (const button of elDpad.querySelectorAll('.dbtn')) button.classList.remove('active');
    elHubText.textContent = S.isActive ? 'Control' : 'Waiting';
    lastSent = { x: 0, z: 0 };
    stopLoop();
    if (!silent) pushInput(true);
    else if (S.connected) send({ type: 'input', x: 0, z: 0 });
  }

  for (const button of elDpad.querySelectorAll('.dbtn')) {
    const direction = button.dataset.dir;
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (button.disabled) return;
      unlockScreen();
      try { button.setPointerCapture(event.pointerId); } catch (_) {}
      activeDirs.add(direction);
      button.classList.add('active');
      elHubText.textContent = 'Moving';
      vibrate(8);
      pushInput(true);
    });

    const end = (event) => {
      if (!activeDirs.has(direction)) return;
      activeDirs.delete(direction);
      button.classList.remove('active');
      pushInput(true);
    };
    button.addEventListener('pointerup', end);
    button.addEventListener('pointercancel', end);
    button.addEventListener('pointerleave', (event) => { if (event.buttons === 0) end(event); });
    button.addEventListener('lostpointercapture', end);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  elGrab.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (elGrab.disabled) return;
    if (window.LuckyPoints && !LuckyPoints.ready()) {
      LuckyPoints.ask();
      return;
    }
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
  elGrab.addEventListener('contextmenu', (event) => event.preventDefault());

  function showWin(prize, playerLabel) {
    if (!prize) return;
    elWinPrize.textContent = (prize.emoji ? prize.emoji + ' ' : '') + prize.name;
    elWinSub.textContent = (playerLabel ? playerLabel + ' · ' : '') + 'Congratulations!';
    elOverlay.classList.add('show');
    vibrate([40, 60, 40, 60, 120]);
    if (window.LuckyPoints) LuckyPoints.save(prize, (text) => { elWinSub.textContent = text; });
    clearTimeout(winTimer);
    winTimer = setTimeout(() => elOverlay.classList.remove('show'), 9000);
  }
  $('winClose').addEventListener('click', () => elOverlay.classList.remove('show'));

  let wakeLock = null;
  async function unlockScreen() {
    try {
      if (!wakeLock && 'wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') unlockScreen();
  });

  window.addEventListener('lucky-student', (event) => {
    if (!event.detail || !event.detail.name) return;
    S.label = event.detail.name;
    connect();
  });

  document.addEventListener('gesturestart', (event) => event.preventDefault());
  document.addEventListener('dblclick', (event) => event.preventDefault(), { passive: false });
  connect();
  window.addEventListener('online', () => {
    if (!S.connected && !S.connecting && !S.joinRejected) connect();
  });
})();
