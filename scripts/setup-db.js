'use strict';

const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const { neon } = require('@neondatabase/serverless');

dotenv.config({ path: path.resolve(__dirname, '..', '.env.local') });

function redact(message) {
  return String(message || 'Unknown error')
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted connection string]')
    .slice(0, 500);
}

async function setup() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
  const sql = neon(process.env.DATABASE_URL);

  await sql`
    CREATE TABLE IF NOT EXISTS prizes (
      id bigserial PRIMARY KEY,
      title text NOT NULL,
      stock integer NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS game_rooms (
      room_code varchar(10) PRIMARY KEY,
      phase text NOT NULL DEFAULT 'idle'
        CHECK (phase IN ('idle', 'ready', 'grabbing', 'settling', 'result')),
      round_number integer NOT NULL DEFAULT 1 CHECK (round_number > 0),
      settings jsonb NOT NULL DEFAULT '{}'::jsonb,
      last_result jsonb,
      result_until timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    INSERT INTO game_rooms (room_code)
    VALUES ('LEGACY')
    ON CONFLICT (room_code) DO NOTHING
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS players (
      id bigserial PRIMARY KEY,
      name text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS wins (
      id bigserial PRIMARY KEY,
      player_id bigint NOT NULL REFERENCES players(id),
      prize_id bigint NOT NULL REFERENCES prizes(id),
      won_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`ALTER TABLE prizes ADD COLUMN IF NOT EXISTS public_id text`;
  await sql`ALTER TABLE prizes ADD COLUMN IF NOT EXISTS color text`;
  await sql`ALTER TABLE prizes ADD COLUMN IF NOT EXISTS emoji text`;
  await sql`ALTER TABLE prizes ADD COLUMN IF NOT EXISTS kind text`;
  await sql`ALTER TABLE prizes ADD COLUMN IF NOT EXISTS weight integer`;
  await sql`ALTER TABLE prizes ADD COLUMN IF NOT EXISTS quantity integer`;
  await sql`
    UPDATE prizes
    SET public_id = COALESCE(public_id, 'legacy-' || id::text),
        title = COALESCE(title, 'Prize'),
        color = COALESCE(color, '#34d399'),
        emoji = COALESCE(emoji, ''),
        kind = COALESCE(kind, ''),
        weight = COALESCE(weight, 1),
        quantity = COALESCE(quantity, GREATEST(stock, 0)),
        stock = GREATEST(stock, 0)
  `;
  await sql`ALTER TABLE prizes ALTER COLUMN public_id SET NOT NULL`;
  await sql`ALTER TABLE prizes ALTER COLUMN color SET NOT NULL`;
  await sql`ALTER TABLE prizes ALTER COLUMN emoji SET NOT NULL`;
  await sql`ALTER TABLE prizes ALTER COLUMN kind SET NOT NULL`;
  await sql`ALTER TABLE prizes ALTER COLUMN weight SET NOT NULL`;
  await sql`ALTER TABLE prizes ALTER COLUMN quantity SET NOT NULL`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS prizes_public_id_idx ON prizes (public_id)`;

  const prizeConstraints = await sql`
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'prizes'::regclass
      AND conname IN ('prizes_stock_nonnegative', 'prizes_quantity_nonnegative', 'prizes_stock_within_quantity', 'prizes_weight_nonnegative')
  `;
  const constraintNames = new Set(prizeConstraints.map((row) => row.conname));
  if (!constraintNames.has('prizes_stock_nonnegative')) {
    await sql`ALTER TABLE prizes ADD CONSTRAINT prizes_stock_nonnegative CHECK (stock >= 0)`;
  }
  if (!constraintNames.has('prizes_quantity_nonnegative')) {
    await sql`ALTER TABLE prizes ADD CONSTRAINT prizes_quantity_nonnegative CHECK (quantity >= 0)`;
  }
  if (!constraintNames.has('prizes_stock_within_quantity')) {
    await sql`ALTER TABLE prizes ADD CONSTRAINT prizes_stock_within_quantity CHECK (stock <= quantity)`;
  }
  if (!constraintNames.has('prizes_weight_nonnegative')) {
    await sql`ALTER TABLE prizes ADD CONSTRAINT prizes_weight_nonnegative CHECK (weight >= 0)`;
  }

  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS room_code varchar(10) NOT NULL DEFAULT 'LEGACY'`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'controller'`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS slot smallint`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT false`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS input_x smallint NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS input_z smallint NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS grabbing boolean NOT NULL DEFAULT false`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS grab_prize_id text`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now()`;
  await sql`ALTER TABLE players ADD COLUMN IF NOT EXISTS joined_at timestamptz NOT NULL DEFAULT now()`;
  const playerConstraints = await sql`
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'players'::regclass AND conname = 'players_name_valid'
  `;
  if (!playerConstraints.length) {
    await sql`ALTER TABLE players ADD CONSTRAINT players_name_valid CHECK (length(trim(name)) BETWEEN 1 AND 24)`;
  }
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS players_room_slot_active_idx
    ON players (room_code, slot)
    WHERE active = true AND role = 'controller'
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS players_room_active_idx
    ON players (room_code, last_seen_at)
    WHERE active = true
  `;
  await sql`ALTER TABLE wins ADD COLUMN IF NOT EXISTS room_code varchar(10) NOT NULL DEFAULT 'LEGACY'`;
  await sql`ALTER TABLE wins ADD COLUMN IF NOT EXISTS player_name text`;
  await sql`ALTER TABLE wins ADD COLUMN IF NOT EXISTS prize_name text`;
  await sql`
    UPDATE wins AS win
    SET player_name = COALESCE(win.player_name, player.name, 'Player'),
        prize_name = COALESCE(win.prize_name, prize.title, 'Prize')
    FROM players AS player, prizes AS prize
    WHERE player.id = win.player_id AND prize.id = win.prize_id
      AND (win.player_name IS NULL OR win.prize_name IS NULL)
  `;
  await sql`UPDATE wins SET player_name = COALESCE(player_name, 'Player'), prize_name = COALESCE(prize_name, 'Prize')`;
  await sql`ALTER TABLE wins ALTER COLUMN player_name SET NOT NULL`;
  await sql`ALTER TABLE wins ALTER COLUMN prize_name SET NOT NULL`;
  await sql`
    CREATE INDEX IF NOT EXISTS wins_room_won_at_idx
    ON wins (room_code, won_at DESC)
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS game_events (
      id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      room_code varchar(10) NOT NULL REFERENCES game_rooms(room_code) ON DELETE CASCADE,
      event_type text NOT NULL,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS game_events_room_id_idx
    ON game_events (room_code, id)
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS app_migrations (
      migration_id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  const count = await sql`SELECT COUNT(*)::integer AS count FROM prizes`;
  let seeded = 0;
  if (Number(count[0].count) === 0) {
    const configPath = path.resolve(__dirname, '..', 'prizes.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    for (const prize of config.prizes || []) {
      const quantity = Math.max(0, Math.floor(Number(prize.quantity) || 0));
      await sql`
        INSERT INTO prizes (title, public_id, color, emoji, kind, weight, quantity, stock, updated_at)
        VALUES (
          ${String(prize.name)},
          ${String(prize.id)},
          ${String(prize.color || '#34d399')},
          ${String(prize.emoji || '')},
          ${String(prize.kind || '')},
          ${Math.max(0, Math.floor(Number(prize.weight) || 0))},
          ${quantity},
          ${quantity},
          now()
        )
      `;
      seeded += 1;
    }
  }

  const legacyMigration = await sql`
    SELECT migration_id FROM app_migrations
    WHERE migration_id = 'legacy-prize-state-v1'
  `;
  let stockMigrated = 0;
  if (!legacyMigration.length) {
    const statePath = path.resolve(__dirname, '..', 'data', 'prize-state.json');
    if (fs.existsSync(statePath)) {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (!state || !state.prizes || typeof state.prizes !== 'object' || Array.isArray(state.prizes)) {
        throw new Error('Legacy prize state must contain a prizes object.');
      }
      const existingWins = await sql`SELECT COUNT(*)::integer AS count FROM wins`;
      if (Number(existingWins[0].count) === 0) {
        for (const [publicId, legacyPrize] of Object.entries(state.prizes)) {
          const remaining = Number(legacyPrize && legacyPrize.remaining);
          if (!Number.isInteger(remaining) || remaining < 0) {
            throw new Error(`Legacy prize "${publicId}" has an invalid remaining-stock value.`);
          }
          const updated = await sql`
            UPDATE prizes
            SET stock = LEAST(quantity, ${remaining}), updated_at = now()
            WHERE public_id = ${publicId}
            RETURNING public_id
          `;
          stockMigrated += updated.length;
        }
      } else {
        console.warn('Skipped legacy prize-state import because Neon already contains win records.');
      }
    }
    await sql`
      INSERT INTO app_migrations (migration_id)
      VALUES ('legacy-prize-state-v1')
      ON CONFLICT (migration_id) DO NOTHING
    `;
  }

  const result = await sql`SELECT COUNT(*)::integer AS count FROM prizes`;
  console.log(`Neon schema is ready. ${Number(result[0].count)} prizes available; ${seeded} seeded; ${stockMigrated} legacy stock values imported.`);
}

setup().catch((error) => {
  console.error('Neon setup failed:', redact(error && error.message));
  process.exitCode = 1;
});
