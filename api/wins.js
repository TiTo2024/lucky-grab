'use strict';

const { database, fail, json, method, roomCode } = require('../lib/api-utils');

module.exports = async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const sql = database();
    const room = roomCode(req.query && req.query.room);
    const wins = await sql`
      SELECT player_name AS "playerName", prize_name AS "prizeName", won_at AS "wonAt"
      FROM wins
      WHERE room_code = ${room}
      ORDER BY won_at DESC
      LIMIT 100
    `;
    return json(res, 200, { wins });
  } catch (error) {
    return fail(res, error);
  }
};
