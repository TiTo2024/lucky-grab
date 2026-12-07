'use strict';

const { database, fail, json, method } = require('../lib/api-utils');

module.exports = async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const sql = database();
    const result = await sql`
      SELECT
        (SELECT COUNT(*)::integer FROM prizes) AS prizes,
        (SELECT COUNT(*)::integer FROM wins) AS wins
    `;
    return json(res, 200, { ok: true, ...result[0] });
  } catch (error) {
    return fail(res, error);
  }
};
