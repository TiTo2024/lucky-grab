'use strict';

const { neon } = require('@neondatabase/serverless');

let sql;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function database() {
  if (!process.env.DATABASE_URL) {
    throw new HttpError(503, 'DATABASE_URL is not configured.');
  }
  if (!sql) sql = neon(process.env.DATABASE_URL);
  return sql;
}

function json(res, status, value) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = status;
  res.end(JSON.stringify(value));
}

function method(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader('Allow', allowed.join(', '));
  json(res, 405, { error: 'Method not allowed.' });
  return false;
}

function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch (_) {
      throw new HttpError(400, 'Request body must be valid JSON.');
    }
  }
  return {};
}

function roomCode(value) {
  const room = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (room.length < 4 || room.length > 10) {
    throw new HttpError(400, 'A room code between 4 and 10 characters is required.');
  }
  return room;
}

function playerName(value) {
  const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!name) throw new HttpError(400, 'Player name is required.');
  return name;
}

function safeErrorMessage(error) {
  return String(error && error.message || 'Unknown error')
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted connection string]')
    .slice(0, 500);
}

function fail(res, error) {
  if (error instanceof HttpError) {
    return json(res, error.status, { error: error.message });
  }
  console.error('API request failed:', safeErrorMessage(error));
  return json(res, 500, { error: 'The request could not be completed.' });
}

function requireAdmin(req) {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) throw new HttpError(503, 'ADMIN_TOKEN is not configured.');
  const authorization = req.headers.authorization || '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!supplied || supplied !== expected) throw new HttpError(401, 'Admin authorization is required.');
}

async function ensureRoom(sql, room) {
  await sql`
    INSERT INTO game_rooms (room_code)
    VALUES (${room})
    ON CONFLICT (room_code) DO NOTHING
  `;
}

async function expireRoom(sql, room) {
  await sql`
    UPDATE players
    SET active = false, slot = NULL, input_x = 0, input_z = 0, grabbing = false, grab_prize_id = NULL
    WHERE room_code = ${room}
      AND active = true
      AND last_seen_at < now() - interval '30 seconds'
  `;
  await sql`
    WITH reset AS (
      UPDATE game_rooms
      SET phase = 'idle', round_number = round_number + 1, last_result = NULL, result_until = NULL,
          updated_at = now()
      WHERE room_code = ${room}
        AND phase = 'result'
        AND result_until <= now()
      RETURNING room_code, round_number
    )
    INSERT INTO game_events (room_code, event_type, payload)
    SELECT room_code, 'round_reset',
      jsonb_build_object('type', 'round_reset', 'round', round_number)
    FROM reset
  `;
}

async function snapshot(sql, room, playerId, after) {
  const rooms = await sql`
    SELECT room_code, phase, round_number, settings, last_result
    FROM game_rooms
    WHERE room_code = ${room}
    LIMIT 1
  `;
  if (!rooms.length) throw new HttpError(404, 'Room not found.');
  const roomState = rooms[0];
  const players = await sql`
    SELECT id::text AS id, name, role, input_x, input_z, grabbing, active
    FROM players
    WHERE room_code = ${room} AND active = true
      AND last_seen_at > now() - interval '30 seconds'
    ORDER BY joined_at, id
  `;
  const prizes = await sql`
    SELECT public_id AS id, title AS name, color, emoji, kind, weight, quantity, stock
    FROM prizes
    ORDER BY name, id
  `;
  const wins = await sql`
    SELECT player_name, prize_name, won_at
    FROM wins
    WHERE room_code = ${room}
    ORDER BY won_at DESC
    LIMIT 20
  `;
  const cursors = await sql`SELECT COALESCE(MAX(id), 0)::text AS cursor FROM game_events WHERE room_code = ${room}`;
  const currentCursor = cursors[0].cursor;
  let events = [];
  if (after !== null && after !== undefined) {
    const parsedAfter = String(after);
    if (!/^\d+$/.test(parsedAfter)) throw new HttpError(400, 'Invalid event cursor.');
    events = await sql`
      SELECT id::text AS id, event_type, payload
      FROM game_events
      WHERE room_code = ${room} AND id > ${parsedAfter}::bigint
      ORDER BY id
      LIMIT 100
    `;
  }
  const activePlayers = players.map((player) => ({
    id: String(player.id),
    label: player.name,
    role: player.role,
    grabbing: player.grabbing,
    input: {
      x: Number(player.input_x) || 0,
      z: Number(player.input_z) || 0
    }
  }));
  const controllers = activePlayers.filter((player) => player.role === 'controller');
  const ownPlayer = playerId ? controllers.find((player) => String(player.id) === String(playerId)) : null;
  const availablePrizes = prizes.map((prize) => ({
    id: prize.id,
    name: prize.name,
    color: prize.color,
    emoji: prize.emoji,
    kind: prize.kind,
    weight: Number(prize.weight),
    quantity: Number(prize.quantity),
    remaining: Number(prize.stock)
  }));
  const url = `https://${process.env.VERCEL_URL || 'localhost'}/controller.html?room=${room}`;

  return {
    type: 'state',
    room,
    phase: roomState.phase,
    round: Number(roomState.round_number),
    controllerCount: controllers.length,
    activeLabel: controllers.find((player) => player.grabbing)?.label || null,
    isActive: !!ownPlayer && roomState.phase !== 'result',
    ahead: ownPlayer ? 0 : null,
    queueLength: controllers.length,
    maxUsers: 3,
    players: activePlayers,
    prizes: availablePrizes,
    recentWins: wins.map((win) => ({
      playerName: win.player_name,
      prizeName: win.prize_name,
      wonAt: win.won_at
    })),
    lastResult: roomState.last_result,
    settings: roomState.settings || {},
    config: {
      title: 'LUCKY GRAB',
      subtitle: 'A lucky draw controlled by QR',
      grabDurationMs: 6000,
      maxUsers: 3,
      prizes: availablePrizes,
      settings: roomState.settings || {},
      urls: { local: url, lan: url, display: `https://${process.env.VERCEL_URL || 'localhost'}/?room=${room}` }
    },
    events: events.map((event) => ({
      id: event.id,
      ...(event.payload || {}),
      type: event.payload && event.payload.type || event.event_type
    })),
    cursor: events.length ? events[events.length - 1].id : (after == null ? currentCursor : String(after))
  };
}

module.exports = {
  HttpError,
  body,
  database,
  ensureRoom,
  expireRoom,
  fail,
  json,
  method,
  playerName,
  requireAdmin,
  roomCode,
  snapshot
};
