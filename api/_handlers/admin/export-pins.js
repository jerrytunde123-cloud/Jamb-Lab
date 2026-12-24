/**
 * GET /api/admin/export-pins
 * Downloads all PINs as CSV straight from this project's PIN store.
 */

const auth = require('../../_utils/auth');
const pinsStore = require('../../_utils/pins');

module.exports = async function handler(req, res) {
  auth.noStore(res);
  if (!auth.requireAuth(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ success: false });

  try {
    const pins = await pinsStore.listPins();
    const rows = ['code,points,used,used_by,used_at,created_at'];
    Object.entries(pins || {}).forEach(([code, info]) => {
      rows.push([
        code,
        info.points || 0,
        info.used ? 'yes' : 'no',
        info.usedBy || '',
        info.usedAt || '',
        info.createdAt || ''
      ].map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(','));
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="jamb-pins.csv"');
    return res.status(200).send(rows.join('\n'));
  } catch (e) {
    console.error('export pins error:', e && e.message);
    return res.status(500).json({ success: false, message: e.message || 'Server error' });
  }
};
