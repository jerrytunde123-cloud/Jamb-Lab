import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { defineConfig, loadEnv } from 'vite';

const require = createRequire(import.meta.url);

// Mirror Vercel's clean admin URLs in the local dev/preview servers:
// /admin → /admin/index.html, /admin/login → /admin/login.html, etc.
function adminCleanUrls() {
  function rewrite(req, res, next) {
    const url = req.url || '/';
    const match = /^\/admin(?:\/([A-Za-z0-9_-]+))?\/?(\?[^#]*)?$/.exec(url);
    if (match && !/\.html?$/.test(match[1] || '')) {
      const page = match[1] && match[1] !== 'index' ? match[1] : 'index';
      req.url = '/admin/' + page + '.html' + (match[2] || '');
    }
    next();
  }
  return {
    name: 'admin-clean-urls',
    configureServer: function(server) { server.middlewares.use(rewrite); },
    configurePreviewServer: function(server) { server.middlewares.use(rewrite); },
  };
}

function readJsonBody(req) {
  return new Promise(function(resolve) {
    let raw = '';
    req.on('data', function(chunk) { raw += chunk; });
    req.on('end', function() {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { resolve({}); }
    });
    req.on('error', function() { resolve({}); });
  });
}

// Local-only /api/ping + /api/admin/* shim so the merged admin panel can be
// previewed on another device with `npm run dev`. Production on Vercel uses
// the real serverless functions in /api; nothing here is bundled.
function localApiDev() {
  const routes = {
    '/api/ping': 'api/ping.js',
    '/api/admin/login': 'api/admin/login.js',
    '/api/admin/verify': 'api/admin/verify.js',
    '/api/admin/logout': 'api/admin/logout.js',
    '/api/admin/stats': 'api/admin/stats.js',
    '/api/admin/users': 'api/admin/users.js',
    '/api/admin/tasks': 'api/admin/tasks.js',
    '/api/admin/questions': 'api/admin/questions.js',
    '/api/admin/pins': 'api/admin/pins.js',
    '/api/admin/export-pins': 'api/admin/export-pins.js',
    '/api/admin/export-questions': 'api/admin/export-questions.js',
  };

  async function handle(req, res, next) {
    const url = new URL(req.url || '/', 'http://localhost');
    const file = routes[url.pathname];
    if (!file) return next();

    const root = process.cwd();
    const full = path.join(root, file);
    if (!fs.existsSync(full)) return next();

    req.query = Object.fromEntries(url.searchParams.entries());
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      req.body = await readJsonBody(req);
    } else {
      req.body = {};
    }

    res.status = function(code) { res.statusCode = code; return res; };
    res.json = function(payload) {
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(payload));
      return res;
    };
    res.send = function(payload) {
      if (payload && typeof payload === 'object' && !Buffer.isBuffer(payload)) return res.json(payload);
      res.end(payload == null ? '' : String(payload));
      return res;
    };

    try {
      const handler = require(full);
      await handler(req, res);
      if (!res.writableEnded) res.end();
    } catch (e) {
      console.error('local api error:', e && e.message);
      if (!res.writableEnded) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ success: false, message: 'Local API error' }));
      }
    }
  }

  function configure(server) {
    server.middlewares.use(function(req, res, next) {
      handle(req, res, next).catch(next);
    });
  }

  return {
    name: 'local-api-dev',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}

export default defineConfig(function({ mode }) {
  // Load .env.local server-side values (ADMIN_PASSWORD, SESSION_SECRET, KV…)
  // for the local API shim without exposing them to the client bundle.
  const env = loadEnv(mode, process.cwd(), '');
  ['ADMIN_PASSWORD', 'SESSION_SECRET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'PIN_ADMIN_SECRET'].forEach(function(key) {
    if (!process.env[key] && env[key]) process.env[key] = env[key];
  });
  if (!process.env.ADMIN_PASSWORD) process.env.ADMIN_PASSWORD = 'admin';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'jamblab-local-dev-session-secret';
  process.env.JAMBLAB_DEV_API = '1';

  return {
    // Keep the historic :8000 so existing bookmarks and docs keep working.
    // (Vite's own default is 5173.)
    plugins: [adminCleanUrls(), localApiDev()],
    server: { port: 8000 },
    preview: { port: 8000 },
    test: {
      environment: 'jsdom',
      globals: true,
      include: ['tests/**/*.test.js'],
    },
  };
});
