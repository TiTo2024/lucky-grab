'use strict';

const {
  body,
  database,
  ensureRoom,
  expireRoom,
  fail,
  json,
  method,
  playerName,
  roomCode,
  snapshot
} = require('../lib/api-utils');

module.exports = async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  try {
    const sql = database();
    const data = body(req);
    const room = roomCode(data.room);
    const name = playerName(data.name);

    await ensureRoom(sql, room);
    await expireRoom(sql, room);
    const current = await sql`SELECT phase FROM game_rooms WHERE room_code = ${room}`;
    if (current[0].phase === 'result' || current[0].phase === 'settling') {
      return json(res, 409, { error: 'This round has ended. Scan the room QR code to join the next round.', code: 'round_closed' });
    }

    let player = null;
    for (let slot = 1; slot <= 3 && !player; slot += 1) {
      const inserted = await sql`
        INSERT INTO players (room_code, name, role, slot, active)
        SELECT ${room}, ${name}, 'controller', ${slot}, true
        WHERE NOT EXISTS (
          SELECT 1 FROM players
          WHERE room_code = ${room} AND role = 'controller' AND active = true AND slot = ${slot}
        )
        ON CONFLICT DO NOTHING
        RETURNING id::text AS id, name
      `;
      if (inserted.length) player = inserted[0];
    }

    if (!player) {
      return json(res, 409, { error: 'This room is full. Maximum 3 players.', code: 'full', maximum: 3 });
    }

    await sql`
      UPDATE game_rooms
      SET phase = CASE WHEN phase = 'idle' THEN 'ready' ELSE phase END, updated_at = now()
      WHERE room_code = ${room}
    `;

    const state = await snapshot(sql, room, player.id, null);
    return json(res, 201, { player: { id: player.id, name: player.name }, state });
  } catch (error) {
    return fail(res, error);
  }
};
