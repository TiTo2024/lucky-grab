'use strict';
/**
 * LUCKY GRAB — QR 스마트폰 컨트롤러 럭키드로우(인형뽑기) 서버
 * 외부 패키지 0개. `npm start` 만으로 실행됩니다.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { WebSocketServer } = require('./lib/ws');
const qrcode = require('./public/vendor/qrcode.js');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'prize-state.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BASE_PORT = parseInt(process.env.PORT, 10) || 3000;
const MAX_PORT_TRIES = 12;

const DEFAULT_SETTINGS = {
  fontScale: 100,          // 70 ~ 160 (%)
  titlePosition: 'top-center', // top-center | top-left | top-right | bottom-center
  qrPosition: 'right',     // right | bottom-right | bottom-left | top-right | top-left | bottom-center
  qrSize: 100,             // 70 ~ 140 (%)
  qrVisible: true
};

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return Object.assign({}, DEFAULT_SETTINGS, raw || {});
  } catch (_) {
    return Object.assign({}, DEFAULT_SETTINGS);
  }
}

let uiSettings = loadSettings();

function saveSettings(patch) {
  const next = Object.assign({}, uiSettings);
  if (patch && typeof patch === 'object') {
    if (patch.fontScale != null && isFinite(Number(patch.fontScale))) {
      next.fontScale = Math.min(200, Math.max(10, Math.round(Number(patch.fontScale))));
    }
    if (['top-center', 'top-left', 'top-right', 'bottom-center'].includes(patch.titlePosition)) {
      next.titlePosition = patch.titlePosition;
    }
    if (['right', 'bottom-right', 'bottom-left', 'top-right', 'top-left', 'bottom-center'].includes(patch.qrPosition)) {
      next.qrPosition = patch.qrPosition;
    }
    if (patch.qrSize != null && isFinite(Number(patch.qrSize))) {
      next.qrSize = Math.min(140, Math.max(70, Math.round(Number(patch.qrSize))));
    }
    if (typeof patch.qrVisible === 'boolean') next.qrVisible = patch.qrVisible;
  }
  uiSettings = next;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(uiSettings, null, 2));
  } catch (err) {
    console.warn('⚠️  Could not save settings:', err.message);
  }
  return uiSettings;
}

/* ------------------------------------------------------------------ */
/* 설정 불러오기                                                       */
/* ------------------------------------------------------------------ */

const PALETTE = ['#22d3ee', '#a78bfa', '#f472b6', '#f59e0b', '#34d399', '#60a5fa', '#fb7185', '#facc15'];
const MIN_GIFT_STOCK = 5;
const MAX_GIFT_STOCK = 6;

function loadConfig() {
  const file = path.join(ROOT, 'prizes.json');
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn('⚠️  Could not read prizes.json (' + err.message + '). Starting with default prizes.');
  }
  const list = Array.isArray(raw.prizes) ? raw.prizes : [];
  const prizes = list.map((p, i) => ({
    id: String(p.id || 'prize-' + (i + 1)),
    name: String(p.name || 'Prize ' + (i + 1)),
    color: /^#[0-9a-fA-F]{3,8}$/.test(String(p.color || '')) ? p.color : PALETTE[i % PALETTE.length],
    emoji: typeof p.emoji === 'string' ? p.emoji : '',
    kind: p.kind === 'gift-box' ? 'gift-box' : '',
    weight: Math.max(0, Number(p.weight) || 0),
    quantity: Math.max(0, Math.floor(Number(p.quantity) || 0))
  })).filter((p) => p.weight > 0 || p.quantity > 0);

  if (!prizes.length) {
    prizes.push(
      { id: 'default-1', name: 'Lucky Prize A', color: '#22d3ee', emoji: '🎁', weight: 1, quantity: 10 },
      { id: 'default-2', name: 'Lucky Prize B', color: '#f472b6', emoji: '🎀', weight: 1, quantity: 10 }
    );
  }

  let giftPrizes = prizes.filter((p) => p.kind === 'gift-box');
  if (!giftPrizes.length) {
    prizes.push({
      id: 'default-gift-box',
      name: 'Christmas Gift Box',
      color: '#dc2626',
      emoji: '🎁',
      kind: 'gift-box',
      weight: 10,
      quantity: MIN_GIFT_STOCK
    });
    giftPrizes = [prizes[prizes.length - 1]];
  }
  if (!giftPrizes.some((p) => p.weight > 0)) giftPrizes[0].weight = 1;
  const giftCapacity = giftPrizes.reduce((total, p) => total + p.quantity, 0);
  if (giftCapacity < MIN_GIFT_STOCK) {
    giftPrizes[0].quantity += MIN_GIFT_STOCK - giftCapacity;
  } else if (giftCapacity > MAX_GIFT_STOCK) {
    let excess = giftCapacity - MAX_GIFT_STOCK;
    for (const p of giftPrizes.slice().reverse()) {
      const reduction = Math.min(excess, p.quantity);
      p.quantity -= reduction;
      excess -= reduction;
      if (!excess) break;
    }
  }

  return {
    title: typeof raw.title === 'string' ? raw.title : 'LUCKY GRAB',
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : 'A lucky draw controlled by QR',
    grabDurationMs: Math.max(2000, Number(raw.grabDurationMs) || 6000),
    prizes
  };
}

const config = loadConfig();

/* 재고 상태 저장/복원 (서버를 껐다 켜도 남은 수량 유지) */
function loadState() {
  const map = new Map();
  for (const p of config.prizes) map.set(p.id, p.quantity);
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    for (const p of config.prizes) {
      const s = saved && saved.prizes && saved.prizes[p.id];
      if (s && s.quantity === p.quantity && Number.isFinite(s.remaining)) {
        map.set(p.id, Math.max(0, Math.min(p.quantity, s.remaining)));
      }
    }
  } catch (_) { /* 첫 실행 */ }
  return map;
}

const remaining = loadState();

function saveState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const out = { savedAt: new Date().toISOString(), prizes: {} };
    for (const p of config.prizes) out.prizes[p.id] = { quantity: p.quantity, remaining: remaining.get(p.id) ?? 0 };
    fs.writeFileSync(STATE_FILE, JSON.stringify(out, null, 2));
  } catch (err) {
    console.warn('⚠️  Could not save prize stock:', err.message);
  }
}

function ensureMinimumGiftStock() {
  let giftStock = 0;
  let changed = false;
  const giftPrizes = config.prizes.filter((p) => p.kind === 'gift-box');

  for (const p of giftPrizes) giftStock += remaining.get(p.id) ?? 0;
  for (const p of giftPrizes) {
    if (giftStock >= MIN_GIFT_STOCK) break;
    const current = remaining.get(p.id) ?? 0;
    const refill = Math.min(MIN_GIFT_STOCK - giftStock, p.quantity - current);
    if (refill > 0) {
      remaining.set(p.id, current + refill);
      giftStock += refill;
      changed = true;
    }
  }
  return changed;
}

if (ensureMinimumGiftStock()) saveState();

function publicPrizes() {
  return config.prizes.map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    emoji: p.emoji,
    kind: p.kind,
    remaining: remaining.get(p.id) ?? 0,
    quantity: p.quantity
  }));
}

/* ------------------------------------------------------------------ */
/* 네트워크 주소                                                       */
/* ------------------------------------------------------------------ */

function lanAddress() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [name, addrs] of Object.entries(nets)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      let score = 0;
      if (/^192\.168\./.test(a.address)) score += 30;
      else if (/^10\./.test(a.address)) score += 25;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a.address)) score += 20;
      else score += 5;
      if (/^(en|eth|wl|wlan|wifi|Wi-Fi)/i.test(name)) score += 10;
      if (/^(docker|veth|br-|virbr|vmnet|utun|tun|tap|lo)/i.test(name)) score -= 20;
      candidates.push({ name, address: a.address, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.length ? candidates[0] : null;
}

const LAN = lanAddress();
const localhostUrl = (port) => `http://localhost:${port}`;
const lanUrl = (port) => (LAN ? `http://${LAN.address}:${port}` : null);

/* ------------------------------------------------------------------ */
/* 정적 파일 서버                                                      */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8'
};

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': data.length
    });
    res.end(data);
  });
}

function safeJoin(dir, urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, '');
  const full = path.normalize(path.join(dir, rel));
  if (!full.startsWith(dir)) return null;
  return full;
}

/* ------------------------------------------------------------------ */
/* 게임 상태                                                           */
/* ------------------------------------------------------------------ */

let port = BASE_PORT;

const game = {
  phase: 'idle',        // idle | ready | grabbing | result
  queue: [],            // connected participants in the current round
  activeId: null,
  activeGrabs: new Map(),
  resultTimer: null,
  lastResult: null,
  round: 0
};

const clients = new Map(); // id -> client
let controllerSeq = 0;
const MAX_USERS = 3;

function activeClient() {
  return game.activeId ? clients.get(game.activeId) : null;
}

function activeLabel() {
  const c = activeClient();
  return c ? c.label : null;
}

function queuePositionOf(id) {
  const idx = game.queue.indexOf(id);
  return idx < 0 ? null : idx; // 0 = 내 차례
}

function stateFor(client) {
  const isController = client.role === 'controller';
  const joined = isController && client.joined && game.queue.includes(client.id);
  return {
    type: 'state',
    phase: isController && game.phase !== 'result'
      ? (game.activeGrabs.has(client.id) ? 'grabbing' : 'ready')
      : game.phase,
    controllerCount: controllerCount(),
    activeLabel: activeLabel(),
    isActive: joined && game.phase !== 'result',
    ahead: joined ? 0 : null,
    queueLength: game.queue.length,
    maxUsers: MAX_USERS,
    players: game.queue.map((id) => clients.get(id)).filter((c) => c && c.joined).map((c) => ({
      id: c.id,
      label: c.label,
      grabbing: game.activeGrabs.has(c.id)
    })),
    prizes: publicPrizes(),
    lastResult: game.lastResult,
    round: game.round
  };
}

function controllerCount() {
  let n = 0;
  for (const c of clients.values()) if (c.role === 'controller' && c.joined) n++;
  return n;
}

function send(client, msg) {
  if (client && client.ws && client.ws.open) client.ws.sendJSON(msg);
}

function broadcast(msg, filter) {
  for (const c of clients.values()) {
    if (filter && !filter(c)) continue;
    send(c, msg);
  }
}

function broadcastState() {
  for (const c of clients.values()) {
    if (!c.ready) continue;
    send(c, stateFor(c));
  }
}

function broadcastPrizes() {
  broadcast({ type: 'prizes', prizes: publicPrizes() });
}

/* --- 경품 추첨: 남은 수량이 있는 경품 중 weight 비율로 --- */
function pickGiftPrize() {
  const available = config.prizes
    .map((p) => ({ p, left: remaining.get(p.id) ?? 0 }))
    .filter((x) => x.left > 0 && x.p.weight > 0 && x.p.kind === 'gift-box');
  if (!available.length) return null;
  const total = available.reduce((s, x) => s + x.p.weight, 0);
  let r = Math.random() * total;
  for (const x of available) {
    r -= x.p.weight;
    if (r <= 0) return x.p;
  }
  return available[available.length - 1].p;
}

function prizePayload(p) {
  return { id: p.id, name: p.name, color: p.color, emoji: p.emoji, kind: p.kind };
}

function startGrab(playerId, requestedLabel) {
  const isLocalGrab = playerId === 'local';
  if (isLocalGrab) {
    if (controllerCount() > 0 || !['idle', 'ready', 'grabbing'].includes(game.phase)) return;
  } else if (game.phase !== 'ready' && game.phase !== 'grabbing') {
    return;
  }
  if (game.activeGrabs.has(playerId)) return;
  if (ensureMinimumGiftStock()) saveState();
  const prize = pickGiftPrize();
  if (!prize) {
    broadcast({ type: 'notice', text: 'No gift-box prizes remain. Restock the gift boxes to continue.' });
    return;
  }
  game.round += 1;
  game.phase = 'grabbing';
  game.lastResult = null;
  const player = playerId === 'local' ? null : clients.get(playerId);
  const playerLabel = player ? player.label :
    (playerId === 'local' && typeof requestedLabel === 'string' && requestedLabel.trim()
      ? requestedLabel.trim().replace(/\s+/g, ' ').slice(0, 24)
      : 'PC Test');
  const attempt = { prize, round: game.round, timer: null, playerLabel };
  attempt.timer = setTimeout(
    () => resolveGrab(playerId, null, 'timeout'),
    config.grabDurationMs * 2
  );
  game.activeGrabs.set(playerId, attempt);

  broadcast({
    type: 'grab_start',
    playerId,
    playerLabel,
    prize: prizePayload(prize),
    round: attempt.round,
    durationMs: config.grabDurationMs,
    players: stateFor({ role: 'display' }).players
  });
  broadcastState();
}

function resolveGrab(playerId, outcome, reason) {
  const attempt = game.activeGrabs.get(playerId);
  if (!attempt) return;
  clearTimeout(attempt.timer);
  game.activeGrabs.delete(playerId);
  const pickedPrize = outcome && outcome.kind === 'gift-box'
    ? config.prizes.find((p) => p.id === outcome.prizeId && p.kind === 'gift-box')
    : null;
  const prize = pickedPrize && (remaining.get(pickedPrize.id) ?? 0) > 0 ? pickedPrize : null;
  const won = !!prize;
  const kind = outcome && typeof outcome.kind === 'string' ? outcome.kind : '';
  const player = playerId === 'local' ? null : clients.get(playerId);
  const playerLabel = player ? player.label : (attempt.playerLabel || 'PC Test');

  if (!won) {
    game.phase = game.activeGrabs.size ? 'grabbing' : (game.queue.length ? 'ready' : 'idle');
    game.lastResult = {
      won: false,
      prize: null,
      kind,
      playerId,
      playerLabel,
      at: Date.now(),
      round: attempt.round
    };
    broadcast({
      type: 'grab_result',
      won: false,
      prize: null,
      kind,
      playerId,
      playerLabel,
      round: attempt.round
    }, (c) => c.role === 'display' || c.id === playerId);
    broadcastState();
    if (reason === 'timeout') console.log('ℹ️  Display did not respond; this grab was a loss.');
    return;
  }

  remaining.set(prize.id, remaining.get(prize.id) - 1);
  ensureMinimumGiftStock();
  saveState();

  game.phase = 'result';
  game.lastResult = {
    won: true,
    prize: prizePayload(prize),
    kind,
    playerId,
    playerLabel,
    at: Date.now(),
    round: attempt.round
  };

  for (const active of game.activeGrabs.values()) clearTimeout(active.timer);
  game.activeGrabs.clear();
  const participants = new Set(game.queue);
  broadcast({
    type: 'round_over',
    won: true,
    prize: game.lastResult.prize,
    kind,
    playerId,
    playerLabel,
    prizes: publicPrizes(),
    round: attempt.round
  }, (c) => c.role === 'display' || participants.has(c.id));
  for (const id of game.queue) {
    const c = clients.get(id);
    if (c) c.joined = false;
  }
  game.queue = [];
  game.activeId = null;
  broadcastState();
  broadcastPrizes();

  clearTimeout(game.resultTimer);
  game.resultTimer = setTimeout(() => {
    game.phase = 'idle';
    game.lastResult = null;
    game.round += 1;
    broadcast({ type: 'round_reset', round: game.round }, (c) => c.role === 'display');
    broadcastState();
  }, 3400);
  setTimeout(() => {
    for (const id of participants) {
      const c = clients.get(id);
      if (c && c.ws && c.ws.open) c.ws.close(1000, 'round ended');
    }
  }, 250);
}

/* ------------------------------------------------------------------ */
/* WebSocket                                                           */
/* ------------------------------------------------------------------ */

const wss = new WebSocketServer({ heartbeatMs: 25000 });

wss.on('connection', (ws) => {
  const id = 'c-' + crypto.randomBytes(4).toString('hex');
  const client = { id, ws, role: null, ready: false, joined: false, label: 'Player' };
  clients.set(id, client);
  ws.isAlive = true;

  const helloTimer = setTimeout(() => {
    if (!client.ready) ws.close(1008, 'hello timeout');
  }, 8000);

  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString('utf8')); } catch (_) { return; }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'hello') {
      const requestedRole = msg.role === 'controller' ? 'controller' : 'display';
      if (requestedRole === 'controller' && game.phase === 'result') {
        client.role = 'controller';
        client.ready = true;
        clearTimeout(helloTimer);
        send(client, { type: 'round_closed' });
        setTimeout(() => ws.close(1013, 'round resetting'), 100);
        return;
      }
      if (requestedRole === 'controller' && controllerCount() >= MAX_USERS) {
        client.role = 'controller';
        client.ready = true;
        clearTimeout(helloTimer);
        send(client, { type: 'full', maximum: MAX_USERS });
        setTimeout(() => ws.close(1013, 'room full'), 100);
        return;
      }
      client.role = requestedRole;

      if (client.role === 'controller') {
        const label = typeof msg.label === 'string' ? msg.label.trim().replace(/\s+/g, ' ').slice(0, 24) : '';
        client.label = label || 'Player ' + (++controllerSeq);
        client.joined = true;
        game.queue.push(id);
        if (!game.activeId) {
          game.activeId = id;
          if (game.phase === 'idle') game.phase = 'ready';
        }
      }
      client.ready = true;
      clearTimeout(helloTimer);

      send(client, {
        type: 'hello',
        id,
        role: client.role,
        label: client.label,
        config: {
          title: config.title,
          subtitle: config.subtitle,
          grabDurationMs: config.grabDurationMs,
          maxUsers: MAX_USERS,
          prizes: publicPrizes(),
          settings: uiSettings,
          urls: {
            local: `http://localhost:${port}/controller`,
            lan: LAN ? `http://${LAN.address}:${port}/controller` : null,
            display: `http://localhost:${port}/`
          }
        }
      });
      send(client, stateFor(client));
      broadcastState();
      console.log(`🔌 ${client.role === 'controller' ? '📱 Controller' : '🖥️  Display'} connected (${client.label}) · ${controllerCount()} controller(s) online`);
      return;
    }

    if (msg.type === 'input') {
      if (client.role !== 'controller' || !client.joined || !game.queue.includes(id)) return;
      if ((game.phase !== 'ready' && game.phase !== 'grabbing') || game.activeGrabs.has(id)) return;
      const x = Math.max(-1, Math.min(1, Number(msg.x) || 0));
      const z = Math.max(-1, Math.min(1, Number(msg.z) || 0));
      broadcast({ type: 'input', x, z, playerId: id, playerLabel: client.label }, (c) => c.role === 'display');
      return;
    }

      if (client.role === 'display' && msg.type === 'settings') {
        const updated = saveSettings(msg.settings || msg);
        broadcast({ type: 'settings', settings: updated }, (c) => c.role === 'display');
        return;
      }

      if (client.role === 'display' && msg.resetStock === true) {
        for (const p of config.prizes) remaining.set(p.id, p.quantity);
        saveState();
        broadcastPrizes();
        broadcastState();
        return;
      }

      if (msg.type === 'grab') {
        if (client.role === 'controller') {
          if (!client.joined || !game.queue.includes(id)) return;
          startGrab(id);
        } else if (client.role === 'display' && controllerCount() === 0) {
          startGrab('local', msg.label);
        }
        return;
      }

    if (msg.type === 'grab_done') {
      if (client.role === 'display') {
        const playerId = typeof msg.playerId === 'string' ? msg.playerId : 'local';
        resolveGrab(playerId, {
          kind: typeof msg.kind === 'string' ? msg.kind : '',
          prizeId: typeof msg.prizeId === 'string' ? msg.prizeId : ''
        }, 'display');
      }
      return;
    }

    if (msg.type === 'ping') {
      send(client, { type: 'pong', t: msg.t || Date.now() });
    }
  });

  ws.on('close', () => {
    clearTimeout(helloTimer);
    clients.delete(id);
    const wasActive = game.activeId === id;
    client.joined = false;
    const activeGrab = game.activeGrabs.get(id);
    if (activeGrab) {
      clearTimeout(activeGrab.timer);
      game.activeGrabs.delete(id);
    }
    game.queue = game.queue.filter((q) => q !== id);

    if (wasActive) {
      game.activeId = game.queue[0] || null;
    }
    if (game.phase !== 'result') {
      game.phase = game.activeGrabs.size ? 'grabbing' : (game.queue.length ? 'ready' : 'idle');
    }
    broadcastState();
    if (client.role) console.log(`🔌 Disconnected (${client.label}) · ${controllerCount()} controller(s) remaining`);
  });
});

/* ------------------------------------------------------------------ */
/* HTTP 서버                                                           */
/* ------------------------------------------------------------------ */

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  if (pathname === '/api/config') {
    const body = JSON.stringify({
      title: config.title,
      subtitle: config.subtitle,
      grabDurationMs: config.grabDurationMs,
      prizes: publicPrizes(),
      settings: uiSettings,
      lanUrl: lanUrl(port),
      localUrl: localhostUrl(port),
      controllerPath: '/controller',
      urls: {
        local: localhostUrl(port) + '/controller',
        lan: lanUrl(port) ? lanUrl(port) + '/controller' : null,
        display: localhostUrl(port) + '/'
      },
      serverTime: new Date().toISOString()
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
    return;
  }

  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, phase: game.phase, controllers: controllerCount(), prizes: publicPrizes() }));
    return;
  }

  if (pathname === '/' || pathname === '/index.html' || pathname === '/display' || pathname === '/display/') {
    sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }
  if (pathname === '/controller' || pathname === '/controller/' || pathname === '/controller.html') {
    sendFile(res, path.join(PUBLIC_DIR, 'controller.html'));
    return;
  }
  if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
    sendFile(res, path.join(PUBLIC_DIR, 'admin.html'));
    return;
  }
  if (pathname === '/favicon.ico') {
    sendFile(res, path.join(PUBLIC_DIR, 'favicon.svg'));
    return;
  }
  if (pathname === '/prizes.json') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(config));
    return;
  }

  const file = safeJoin(PUBLIC_DIR, pathname);
  if (!file) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    sendFile(res, file);
  });
});

server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    tryNextPort();
    return;
  }
  console.error('Server error:', err);
});

/* ------------------------------------------------------------------ */
/* 실행                                                                */
/* ------------------------------------------------------------------ */

let portTries = 0;
function listen(p) {
  port = p;
  server.listen(p, '0.0.0.0');
}

function tryNextPort() {
  portTries += 1;
  if (portTries > MAX_PORT_TRIES) {
    console.error(`❌ Ports ${BASE_PORT}–${BASE_PORT + MAX_PORT_TRIES} are all in use. Set the PORT environment variable to use another port.`);
    process.exit(1);
  }
  console.log(`ℹ️  Port ${port} is in use. Trying port ${port + 1}...`);
  setTimeout(() => listen(port + 1), 120);
}

server.on('listening', () => {
  const lan = lanUrl(port);
  const controllerUrl = lan ? lan + '/controller' : localhostUrl(port) + '/controller';

  const line = '─'.repeat(58);
  console.log('\n' + line);
  console.log('  🕹️  ' + config.title + '  —  Lucky Grab server is running');
  console.log(line);
  console.log('  🖥️  Main display: ' + localhostUrl(port));
  console.log('  📱 Phone controller: ' + controllerUrl);
  if (LAN) console.log('      (Open this address on a phone connected to the same Wi-Fi)');
  else console.log('      ⚠️  Could not find a LAN IP. Check that the PC and phone are on the same Wi-Fi.');
  console.log(line);
  console.log('  📷 Scan the QR code below with your phone camera:\n');
  printQR(controllerUrl);
  console.log('\n  ■ Press Ctrl + C in this window to stop the server.\n');

  openBrowser(localhostUrl(port));
});

function openBrowser(url) {
  if (process.env.NO_OPEN === '1') return;
  try {
    const { spawn } = require('child_process');
    const platform = process.platform;
    let cmd, args;
    if (platform === 'win32') { cmd = 'cmd'; args = ['/c', 'start', '""', url]; }
    else if (platform === 'darwin') { cmd = 'open'; args = [url]; }
    else { cmd = 'xdg-open'; args = [url]; }
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch (_) { /* 브라우저 자동 실행은 실패해도 무시 */ }
}

function printQR(text) {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const pad = 2;
    // 검은 칸은 ■, 흰 칸은 공백 — Windows/Mac/Linux 콘솔 어디서나 똑같이 보입니다.
    const dark = '██';
    const light = '  ';
    let out = '';
    for (let r = -pad; r < n + pad; r++) {
      let line = '   ';
      for (let c = -pad; c < n + pad; c++) {
        const inside = r >= 0 && r < n && c >= 0 && c < n;
        line += inside && qr.isDark(r, c) ? dark : light;
      }
      out += line + '\n';
    }
    console.log(out);
  } catch (err) {
    console.log('   (Could not display the QR code in the console: ' + err.message + ')');
  }
}

let closing = false;
function shutdown(sig) {
  if (closing) return;
  closing = true;
  console.log(`\n👋 Stopping the server (${sig}).`);
  for (const active of game.activeGrabs.values()) clearTimeout(active.timer);
  game.activeGrabs.clear();
  clearTimeout(game.resultTimer);
  try { wss.close(); } catch (_) { /* ignore */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

listen(BASE_PORT);

module.exports = { serverApp: server };
