/**
 * POST /api/admin/login
 * Body: { password }
 */

const auth = require('../../_utils/auth');

module.exports = async function handler(req, res) {
  auth.noStore(res);
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  if (!process.env.ADMIN_PASSWORD) {
    return res.status(500).json({
      success: false,
      message: 'Admin panel not configured: ADMIN_PASSWORD is missing (set it in Vercel Environment Variables, then redeploy)'
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  const password = body && body.password != null ? String(body.password) : '';
  if (!password) return res.status(400).json({ success: false, message: 'Password required' });

  if (!auth.safeEqual(password, process.env.ADMIN_PASSWORD)) {
    return res.status(401).json({ success: false, message: 'Invalid password' });
  }

  const token = auth.createSession();
  if (!token) {
    return res.status(500).json({ success: false, message: 'Could not create admin session' });
  }
  auth.setSessionCookie(res, token, req);
  return res.status(200).json({ success: true });
};
