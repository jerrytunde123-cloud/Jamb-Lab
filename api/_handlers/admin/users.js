/**
 * GET /api/admin/users → returns user list from ping tracking
 * Query params: ?limit=1000
 */

const auth = require('../../_utils/auth');
const kv = require('../../_utils/kv');

module.exports = async function handler(req, res) {
  auth.noStore(res);
  if (!auth.requireAuth(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ success: false });

  try {
    const users = (await kv.getJSON('jamb:users')) || {};
    const list = Object.entries(users).map(([uid, info]) => ({ uid, ...info }));

    // Default sort: most recent activity first
    list.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

    const query = req.query || {};
    const parsedLimit = parseInt(query.limit, 10);
    const limit = Math.min(Math.max(isNaN(parsedLimit) ? 200 : parsedLimit, 1), 1000);
    const slice = list.slice(0, limit);

    return res.status(200).json({
      success: true,
      total: list.length,
      showing: slice.length,
      users: slice
    });
  } catch (e) {
    console.error('admin users error:', e && e.message);
    return res.status(500).json({ success: false, message: e.message || 'Server error' });
  }
};
