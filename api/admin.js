'use strict';

const {
  body,
  database,
  fail,
  json,
  method,
  requireAdmin
} = require('../lib/api-utils');

function normalizePrize(value) {
  const prize = value && typeof value === 'object' ? value : {};
  const id = String(prize.id || '').trim().slice(0, 100);
  const name = String(prize.name || '').trim().slice(0, 100);
  const color = /^#[0-9a-f]{6}$/i.test(String(prize.color || '')) ? String(prize.color) : '#34d399';
  const quantity = Math.max(0, Math.min(999, Math.floor(Number(prize.quantity) || 0)));
  const weight = Math.max(0, Math.min(10000, Math.floor(Number(prize.weight) || 0)));
  if (!id || !name) throw Object.assign(new Error('Every prize needs an ID and a name.'), { status: 400 });
  return {
    id,
    name,
    color,
    emoji: String(prize.emoji || '').slice(0, 12),
    kind: prize.kind === 'gift-box' ? 'gift-box' : '',
    quantity,
    weight
  };
}

module.exports = async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST'])) return;
  try {
    const sql = database();
    if (req.method === 'GET') {
      const prizes = await sql`
        SELECT public_id AS id, title AS name, color, emoji, kind, weight, quantity, stock
        FROM prizes ORDER BY name, id
      `;
      return json(res, 200, { prizes: prizes.map((prize) => ({
        ...prize,
        weight: Number(prize.weight),
        quantity: Number(prize.quantity),
        stock: Number(prize.stock)
      })) });
    }

    requireAdmin(req);
    const data = body(req);
    if (data.action !== 'save-prizes' || !Array.isArray(data.prizes) || !data.prizes.length) {
      return json(res, 400, { error: 'A non-empty prize list is required.' });
    }
    const prizes = data.prizes.map(normalizePrize);
    if (new Set(prizes.map((prize) => prize.id)).size !== prizes.length) {
      return json(res, 400, { error: 'Prize IDs must be unique.' });
    }
    if (!prizes.some((prize) => prize.kind === 'gift-box')) {
      return json(res, 400, { error: 'At least one gift-box prize is required.' });
    }

    for (const prize of prizes) {
      await sql`
        INSERT INTO prizes (title, public_id, color, emoji, kind, weight, quantity, stock, updated_at)
        VALUES (${prize.name}, ${prize.id}, ${prize.color}, ${prize.emoji}, ${prize.kind},
          ${prize.weight}, ${prize.quantity}, ${prize.quantity}, now())
        ON CONFLICT (public_id) DO UPDATE SET
          title = EXCLUDED.title,
          color = EXCLUDED.color,
          emoji = EXCLUDED.emoji,
          kind = EXCLUDED.kind,
          weight = EXCLUDED.weight,
          quantity = EXCLUDED.quantity,
          stock = EXCLUDED.stock,
          updated_at = now()
      `;
    }
    await sql`
      UPDATE prizes AS prize
      SET stock = 0, weight = 0, updated_at = now()
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(${JSON.stringify(prizes.map((prize) => prize.id))}::jsonb) AS keep(id)
        WHERE keep.id = prize.public_id
      )
    `;
    return json(res, 200, { ok: true, saved: prizes.length });
  } catch (error) {
    if (error && error.status) return json(res, error.status, { error: error.message });
    return fail(res, error);
  }
};
