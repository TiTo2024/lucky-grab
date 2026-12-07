'use strict';

const {
  database,
  ensureRoom,
  expireRoom,
  fail,
  json,
  method,
  roomCode,
  snapshot
} = require('../lib/api-utils');

module.exports = async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const sql = database();
    const room = roomCode(req.query && req.query.room);
    const playerId = String(req.query && req.query.playerId || '');
    if (playerId && !/^\d+$/.test(playerId)) {
      return json(res, 400, { error: 'Invalid player ID.' });
    }

    await ensureRoom(sql, room);
    await expireRoom(sql, room);
    if (playerId) {
      await sql`
        UPDATE players SET last_seen_at = now()
        WHERE id = ${playerId}::bigint AND room_code = ${room} AND active = true
      `;
    }

    const result = await snapshot(sql, room, playerId || null, req.query && req.query.after);
    const host = req.headers['x-forwarded-host'] || req.headers.host || process.env.VERCEL_URL || 'localhost:3000';
    const protocol = req.headers['x-forwarded-proto'] || (/^(localhost|127\.0\.0\.1)(:|$)/i.test(host) ? 'http' : 'https');
    const origin = `${protocol}://${host}`;
    result.config.urls = {
      local: `${origin}/controller.html?room=${room}`,
      lan: `${origin}/controller.html?room=${room}`,
      display: `${origin}/?room=${room}`
    };
    return json(res, 200, result);
  } catch (error) {
    return fail(res, error);
  }
};
