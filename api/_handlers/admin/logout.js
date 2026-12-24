/**
 * POST /api/admin/logout
 * Clears the admin session cookie.
 */

const auth = require('../../_utils/auth');

module.exports = async function handler(req, res) {
  auth.noStore(res);
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });
  auth.clearSessionCookie(res, req);
  return res.status(200).json({ success: true });
};
