/**
 * Catch-all admin API router.
 *
 * Vercel Hobby allows at most 12 serverless functions per deployment, so all
 * /api/admin/* endpoints share this single function and dispatch to the
 * handlers in api/_handlers/admin/ (underscore folders are not deployed as
 * separate functions).
 */

const handlers = {
  login: require('../_handlers/admin/login'),
  verify: require('../_handlers/admin/verify'),
  logout: require('../_handlers/admin/logout'),
  stats: require('../_handlers/admin/stats'),
  users: require('../_handlers/admin/users'),
  tasks: require('../_handlers/admin/tasks'),
  questions: require('../_handlers/admin/questions'),
  pins: require('../_handlers/admin/pins'),
  'export-questions': require('../_handlers/admin/export-questions'),
  'export-pins': require('../_handlers/admin/export-pins')
};

function getRoute(req) {
  let route = '';
  if (req && req.query && req.query.route) {
    route = Array.isArray(req.query.route) ? req.query.route.join('/') : String(req.query.route);
  }
  if (!route) {
    try {
      const pathname = new URL(req.url || '', 'http://localhost').pathname;
      route = pathname.replace(/^\/api\/admin\/?/, '');
    } catch (e) {
      route = '';
    }
  }
  route = String(route || '').replace(/^\/+|\/+$/g, '');
  try { route = decodeURIComponent(route); } catch (e) { /* keep raw */ }
  return route.split('/')[0];
}

module.exports = async function handler(req, res) {
  const route = getRoute(req);
  const fn = handlers[route];
  if (!fn) {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  return fn(req, res);
};
