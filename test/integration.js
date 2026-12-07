'use strict';

const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');
const { neon } = require('@neondatabase/serverless');

dotenv.config({ path: path.resolve(__dirname, '..', '.env.local') });

const handlers = {
  admin: require('../api/admin'),
  join: require('../api/join'),
  command: require('../api/command'),
  health: require('../api/health'),
  state: require('../api/state'),
  wins: require('../api/wins')
};

function redact(message) {
  return String(message || 'Unknown error')
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted connection string]')
    .slice(0, 500);
}

async function call(handler, method, body, query) {
  let result;
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(value) {
      result = {
        status: this.statusCode,
        body: JSON.parse(value || '{}')
      };
    }
  };
  await handler({
    method,
    body,
    query: query || {},
    headers: { host: 'localhost:3000' }
  }, res);
  if (!result) throw new Error('API handler did not return a response.');
  return result;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured in .env.local.');
  const sql = neon(process.env.DATABASE_URL);
  const room = `T${Date.now().toString(36).slice(-4)}${crypto.randomBytes(2).toString('hex')}`.toUpperCase();
  const prizeId = `integration-${room.toLowerCase()}`;
  const playerIds = [];
  let prizeCreated = false;

  try {
    await sql`
      INSERT INTO prizes (title, public_id, color, emoji, kind, weight, quantity, stock, updated_at)
      VALUES ('Integration Test Prize', ${prizeId}, '#34d399', '🎁', 'gift-box', 1, 1, 1, now())
    `;
    prizeCreated = true;

    const joined = await call(handlers.join, 'POST', { room, name: 'Integration Tester' });
    if (joined.status !== 201) throw new Error(`Join API returned ${joined.status}.`);
    const secondJoined = await call(handlers.join, 'POST', { room, name: 'Integration Tester 2' });
    if (secondJoined.status !== 201) throw new Error(`Second join API returned ${secondJoined.status}.`);
    playerIds.push(joined.body.player.id, secondJoined.body.player.id);
    if (playerIds.some((id) => !/^\d+$/.test(String(id)))) {
      throw new Error('Join API did not return valid player IDs.');
    }

    const grabStarted = await call(handlers.command, 'POST', {
      type: 'grab',
      room,
      playerId: playerIds[0]
    });
    if (grabStarted.status !== 202) {
      throw new Error(`Grab API rejected a valid player ID with status ${grabStarted.status}.`);
    }

    await sql`
      UPDATE game_rooms SET phase = 'grabbing', updated_at = now()
      WHERE room_code = ${room}
    `;
    await sql`
      UPDATE players
      SET grabbing = true, grab_prize_id = ${prizeId}, last_seen_at = now()
      WHERE id IN (${playerIds[0]}::bigint, ${playerIds[1]}::bigint) AND room_code = ${room}
    `;

    const requests = playerIds.map((playerId) => call(handlers.command, 'POST', {
        type: 'grab_done',
        room,
        playerId,
        kind: 'gift-box',
        prizeId
      }));
    const responses = await Promise.all(requests);
    const successfulClaims = responses.filter((response) => response.status === 200).length;
    const rejectedClaims = responses.filter((response) => response.status === 409).length;
    if (successfulClaims !== 1 || rejectedClaims !== 1) {
      throw new Error(`Expected one successful and one rejected concurrent claim; got ${successfulClaims} and ${rejectedClaims}.`);
    }

    const inventory = await sql`
      SELECT stock FROM prizes WHERE public_id = ${prizeId}
    `;
    const recordedWins = await sql`
      SELECT player_name, prize_name FROM wins WHERE room_code = ${room}
    `;
    if (Number(inventory[0].stock) !== 0 || recordedWins.length !== 1) {
      throw new Error('Concurrent claim did not leave exactly zero stock and one recorded win.');
    }
    if (recordedWins[0].player_name !== 'Integration Tester' ||
        recordedWins[0].prize_name !== 'Integration Test Prize') {
      throw new Error('The win record contains unexpected player or prize data.');
    }

    const state = await call(handlers.state, 'GET', null, { room });
    const statePrize = state.body.prizes && state.body.prizes.find((prize) => prize.id === prizeId);
    if (state.status !== 200 || !statePrize || Number(statePrize.remaining) !== 0) {
      throw new Error('State API did not return the updated inventory.');
    }
    const admin = await call(handlers.admin, 'GET');
    const adminPrize = admin.body.prizes && admin.body.prizes.find((prize) => prize.id === prizeId);
    if (admin.status !== 200 || !adminPrize || Number(adminPrize.stock) !== 0) {
      throw new Error('Admin API did not return the updated inventory.');
    }
    const wins = await call(handlers.wins, 'GET', null, { room });
    if (wins.status !== 200 || wins.body.wins.length !== 1) {
      throw new Error('Wins API did not return the recorded win.');
    }
    const health = await call(handlers.health, 'GET');
    if (health.status !== 200 || health.body.ok !== true) {
      throw new Error('Health API did not confirm the database connection.');
    }

    console.log('Integration passed: Neon health, inventory reads, win record, and concurrent atomic claim.');
  } finally {
    await sql`DELETE FROM wins WHERE room_code = ${room}`;
    await sql`DELETE FROM game_events WHERE room_code = ${room}`;
    await sql`DELETE FROM players WHERE room_code = ${room}`;
    await sql`DELETE FROM game_rooms WHERE room_code = ${room}`;
    if (prizeCreated) await sql`DELETE FROM prizes WHERE public_id = ${prizeId}`;
  }
}

main().catch((error) => {
  console.error('Integration failed:', redact(error && error.message));
  process.exitCode = 1;
});
