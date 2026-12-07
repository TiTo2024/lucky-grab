'use strict';

const {
  body,
  database,
  ensureRoom,
  fail,
  json,
  method,
  playerName,
  requireAdmin,
  roomCode
} = require('../lib/api-utils');

function boundedAxis(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(-1, Math.min(1, Math.round(number)));
}

function chooseWeighted(prizes) {
  const available = prizes.filter((prize) => Number(prize.stock) > 0 && Number(prize.weight) > 0);
  if (!available.length) return null;
  const total = available.reduce((sum, prize) => sum + Number(prize.weight), 0);
  let choice = Math.random() * total;
  for (const prize of available) {
    choice -= Number(prize.weight);
    if (choice <= 0) return prize;
  }
  return available[available.length - 1];
}

async function insertEvent(sql, room, type, payload) {
  await sql`
    INSERT INTO game_events (room_code, event_type, payload)
    VALUES (${room}, ${type}, ${JSON.stringify(payload)}::jsonb)
  `;
}

module.exports = async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  try {
    const sql = database();
    const data = body(req);
    const room = roomCode(data.room);
    const type = String(data.type || '');
    const playerId = String(data.playerId || '');

    await ensureRoom(sql, room);

    if (type === 'input') {
      if (!/^\d+$/.test(playerId)) {
        return json(res, 400, { error: 'A valid player ID is required.' });
      }
      const updated = await sql`
        UPDATE players
        SET input_x = ${boundedAxis(data.x)}, input_z = ${boundedAxis(data.z)}, last_seen_at = now()
        WHERE id = ${playerId}::bigint AND room_code = ${room}
          AND role = 'controller' AND active = true AND grabbing = false
        RETURNING id
      `;
      if (!updated.length) return json(res, 409, { error: 'Player is not active.' });
      return json(res, 200, { ok: true });
    }

    if (type === 'settings') {
      const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
      const clean = {
        fontScale: Math.max(70, Math.min(160, Math.round(Number(settings.fontScale) || 100))),
        titlePosition: ['top-center', 'top-left', 'top-right', 'bottom-center'].includes(settings.titlePosition) ? settings.titlePosition : 'top-center',
        qrPosition: ['right', 'bottom-right', 'bottom-left', 'top-right', 'top-left', 'bottom-center'].includes(settings.qrPosition) ? settings.qrPosition : 'right',
        qrSize: Math.max(70, Math.min(140, Math.round(Number(settings.qrSize) || 100))),
        qrVisible: settings.qrVisible !== false,
        theme: typeof settings.theme === 'string' ? settings.theme.slice(0, 40) : 'auto',
        view: settings.view === 'machine' ? 'machine' : 'full',
        skin: settings.skin === 'concrete' ? 'concrete' : 'neon'
      };
      await sql`
        UPDATE game_rooms
        SET settings = ${JSON.stringify(clean)}::jsonb, updated_at = now()
        WHERE room_code = ${room}
      `;
      await insertEvent(sql, room, 'settings', { type: 'settings', settings: clean });
      return json(res, 200, { ok: true });
    }

    if (type === 'reset_stock') {
      requireAdmin(req);
      await sql`UPDATE prizes SET stock = quantity, updated_at = now()`;
      await insertEvent(sql, room, 'prizes', { type: 'prizes' });
      return json(res, 200, { ok: true });
    }

    if (type === 'grab') {
      const rooms = await sql`
        SELECT phase, round_number FROM game_rooms WHERE room_code = ${room}
      `;
      if (!rooms.length || ['result', 'settling'].includes(rooms[0].phase)) {
        return json(res, 409, { error: 'The round is closed.', code: 'round_closed' });
      }

      let id = playerId;
      if (id) {
        if (!/^\d+$/.test(id)) {
          return json(res, 400, { error: 'Invalid player ID.' });
        }
      } else {
        const label = playerName(data.label || 'Tablet Touch');
        const local = await sql`
          INSERT INTO players (room_code, name, role, slot, active)
          VALUES (${room}, ${label}, 'local', NULL, true)
          RETURNING id::text AS id
        `;
        id = local[0].id;
      }

      const actors = await sql`
        SELECT name FROM players
        WHERE id = ${id}::bigint AND room_code = ${room} AND active = true AND grabbing = false
      `;
      if (!actors.length) return json(res, 409, { error: 'Player is not active or is already grabbing.' });
      const available = await sql`
        SELECT public_id AS id, title AS name, color, emoji, kind, weight, stock
        FROM prizes
        WHERE kind = 'gift-box' AND stock > 0 AND weight > 0
      `;
      const prize = chooseWeighted(available);
      if (!prize) {
        await insertEvent(sql, room, 'notice', { type: 'notice', text: 'No gift-box prizes remain. Restock the prizes to continue.' });
        return json(res, 409, { error: 'No gift-box prizes remain.', code: 'sold_out' });
      }

      const eventPayload = {
        type: 'grab_start',
        playerId: id,
        playerLabel: actors[0].name,
        prize: {
          id: prize.id,
          name: prize.name,
          color: prize.color,
          emoji: prize.emoji,
          kind: prize.kind
        },
        round: Number(rooms[0].round_number),
        durationMs: 6000
      };
      const started = await sql`
        WITH room_lock AS (
          SELECT room_code, round_number
          FROM game_rooms
          WHERE room_code = ${room} AND phase IN ('idle', 'ready', 'grabbing')
          FOR UPDATE
        ),
        updated_player AS (
          UPDATE players
          SET grabbing = true, grab_prize_id = ${prize.id}, input_x = 0, input_z = 0, last_seen_at = now()
          WHERE id = ${id}::bigint AND room_code = ${room} AND active = true AND grabbing = false
            AND EXISTS (SELECT 1 FROM room_lock)
          RETURNING id
        ),
        updated_room AS (
          UPDATE game_rooms SET phase = 'grabbing', updated_at = now()
          WHERE room_code = ${room} AND EXISTS (SELECT 1 FROM updated_player)
          RETURNING room_code
        ),
        added_event AS (
          INSERT INTO game_events (room_code, event_type, payload)
          SELECT ${room}, 'grab_start', ${JSON.stringify(eventPayload)}::jsonb
          FROM updated_player, updated_room
          RETURNING id
        )
        SELECT id FROM added_event
      `;
      if (!started.length) return json(res, 409, { error: 'Player is not active or is already grabbing.' });
      return json(res, 202, { ok: true, playerId: id });
    }

    if (type === 'grab_done') {
      if (!/^\d+$/.test(playerId)) {
        return json(res, 400, { error: 'A valid player ID is required.' });
      }
      const kind = String(data.kind || '').slice(0, 20);
      const prizeId = String(data.prizeId || '').slice(0, 100);
      const outcome = await sql`
        WITH room_lock AS (
          SELECT room_code
          FROM game_rooms
          WHERE room_code = ${room} AND phase IN ('grabbing', 'ready')
          FOR UPDATE
        ),
        eligible_player AS (
          SELECT id, name, grab_prize_id
          FROM players
          WHERE id = ${playerId}::bigint AND room_code = ${room} AND grabbing = true
        ),
        claimed AS (
          UPDATE prizes AS prize
          SET stock = prize.stock - 1, updated_at = now()
          WHERE prize.public_id = ${prizeId} AND prize.kind = 'gift-box' AND prize.stock > 0
            AND ${kind} = 'gift-box'
            AND EXISTS (SELECT 1 FROM room_lock)
            AND EXISTS (
              SELECT 1 FROM eligible_player
              WHERE grab_prize_id = prize.public_id
            )
          RETURNING prize.id, prize.public_id, prize.title AS name, prize.color, prize.emoji, prize.kind
        ),
        recorded_win AS (
          INSERT INTO wins (room_code, player_id, player_name, prize_id, prize_name)
          SELECT ${room}, player.id, player.name, claimed.id, claimed.name
          FROM claimed JOIN eligible_player AS player ON true
          RETURNING player_id, player_name, prize_id, prize_name, won_at
        ),
        updated_players AS (
          UPDATE players AS player
          SET grabbing = false, grab_prize_id = NULL, input_x = 0, input_z = 0,
              active = CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN false ELSE player.active END,
              slot = CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN NULL ELSE player.slot END
          WHERE player.room_code = ${room}
            AND (player.id = ${playerId}::bigint OR (EXISTS (SELECT 1 FROM recorded_win) AND player.active = true))
          RETURNING player.id
        ),
        updated_room AS (
          UPDATE game_rooms AS room_row
          SET phase = CASE
                WHEN EXISTS (SELECT 1 FROM recorded_win) THEN 'result'
                WHEN EXISTS (
                  SELECT 1 FROM players AS other
                  WHERE other.room_code = ${room} AND other.active = true
                    AND other.grabbing = true AND other.id <> ${playerId}::bigint
                ) THEN 'grabbing'
                ELSE 'ready'
              END,
              last_result = CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN
                (SELECT jsonb_build_object(
                  'won', true, 'prize', jsonb_build_object('id', claimed.public_id, 'name', claimed.name,
                  'color', claimed.color, 'emoji', claimed.emoji, 'kind', claimed.kind),
                  'playerId', ${playerId}::text, 'playerLabel', eligible_player.name
                ) FROM claimed, eligible_player)
                ELSE NULL END,
              result_until = CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN now() + interval '3400 milliseconds' ELSE NULL END,
              round_number = CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN room_row.round_number + 1 ELSE room_row.round_number END,
              updated_at = now()
          WHERE room_row.room_code = ${room} AND EXISTS (SELECT 1 FROM room_lock)
          RETURNING room_row.phase
        ),
        added_event AS (
          INSERT INTO game_events (room_code, event_type, payload)
          SELECT ${room},
            CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN 'round_over' ELSE 'grab_result' END,
            CASE WHEN EXISTS (SELECT 1 FROM recorded_win) THEN
              (SELECT jsonb_build_object(
                'type', 'round_over', 'won', true,
                'prize', jsonb_build_object('id', claimed.public_id, 'name', claimed.name,
                  'color', claimed.color, 'emoji', claimed.emoji, 'kind', claimed.kind),
                'playerId', ${playerId}::text, 'playerLabel', eligible_player.name,
                'round', room_row.round_number
              ) FROM claimed, eligible_player, game_rooms AS room_row WHERE room_row.room_code = ${room})
            ELSE
              (SELECT jsonb_build_object(
                'type', 'grab_result', 'won', false, 'prize', NULL,
                'playerId', eligible_player.id, 'playerLabel', eligible_player.name
              ) FROM eligible_player)
            END
          FROM updated_room
          WHERE EXISTS (SELECT 1 FROM eligible_player)
          RETURNING payload
        )
        SELECT payload FROM added_event
      `;

      if (!outcome.length) return json(res, 409, { error: 'No active grab was found for this player.' });
      return json(res, 200, { ok: true, event: outcome[0].payload });
    }

    return json(res, 400, { error: 'Unsupported command.' });
  } catch (error) {
    return fail(res, error);
  }
};
