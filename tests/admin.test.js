/**
 * Merged /admin panel API + auth tests.
 */

import { vi } from 'vitest';

const login = require('../api/_handlers/admin/login.js');
const verify = require('../api/_handlers/admin/verify.js');
const logout = require('../api/_handlers/admin/logout.js');
const stats = require('../api/_handlers/admin/stats.js');
const pins = require('../api/_handlers/admin/pins.js');
const router = require('../api/admin/[...route].js');
const ping = require('../api/ping.js');
const kv = require('../api/_utils/kv.js');

function createRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
  };
  res.setHeader = function(k, v) { res.headers[String(k).toLowerCase()] = v; return res; };
  res.getHeader = function(k) { return res.headers[String(k).toLowerCase()]; };
  res.status = function(code) { res.statusCode = code; return res; };
  res.json = function(body) { res.body = body; return res; };
  res.send = function(body) { res.body = body; return res; };
  res.end = function(body) { if (body !== undefined) res.body = body; res.ended = true; return res; };
  return res;
}

function cookieFrom(res) {
  const raw = res.headers['set-cookie'] || '';
  return raw.split(';')[0];
}

describe('admin auth + merged API', function() {
  beforeEach(function() {
    vi.stubEnv('ADMIN_PASSWORD', 'test-secret-pw');
    vi.stubEnv('SESSION_SECRET', 'test-session-secret');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('JAMBLAB_DEV_API', '1');
  });

  afterEach(function() {
    vi.unstubAllEnvs();
  });

  it('rejects a bad password and signs in with the right one', async function() {
    const bad = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'nope' } }, bad);
    expect(bad.statusCode).toBe(401);
    expect(bad.body.success).toBe(false);
    expect(bad.headers['set-cookie']).toBeUndefined();

    const good = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'test-secret-pw' } }, good);
    expect(good.statusCode).toBe(200);
    expect(good.body.success).toBe(true);
    expect(good.headers['set-cookie']).toContain('jamb_admin_session=');
    expect(good.headers['set-cookie']).toContain('HttpOnly');
    expect(good.headers['set-cookie']).toContain('SameSite=Strict');

    const cookie = cookieFrom(good);

    const okVerify = createRes();
    await verify({ method: 'GET', headers: { cookie } }, okVerify);
    expect(okVerify.statusCode).toBe(200);
    expect(okVerify.body.valid).toBe(true);

    const noCookie = createRes();
    await verify({ method: 'GET', headers: {} }, noCookie);
    expect(noCookie.statusCode).toBe(401);

    const out = createRes();
    await logout({ method: 'POST', headers: {} }, out);
    expect(out.statusCode).toBe(200);
    expect(out.headers['set-cookie']).toContain('jamb_admin_session=');
    expect(out.headers['set-cookie']).toContain('Max-Age=0');
  });

  it('guards admin endpoints and accepts the admin session cookie for PINs', async function() {
    const denied = createRes();
    await stats({ method: 'GET', headers: {} }, denied);
    expect(denied.statusCode).toBe(401);

    const deniedPins = createRes();
    await pins({ method: 'GET', headers: {} }, deniedPins);
    expect(deniedPins.statusCode).toBe(401);

    const session = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'test-secret-pw' } }, session);
    const cookie = cookieFrom(session);

    const statsRes = createRes();
    await stats({ method: 'GET', headers: { cookie } }, statsRes);
    expect(statsRes.statusCode).toBe(200);
    expect(statsRes.body.success).toBe(true);
    expect(statsRes.body.stats.traffic).toBeTruthy();
    expect(statsRes.body.stats.pins.total).toBeGreaterThan(0);

    const listRes = createRes();
    await pins({ method: 'GET', headers: { cookie } }, listRes);
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body.success).toBe(true);
    expect(listRes.body.count).toBeGreaterThan(0);

    const created = createRes();
    await pins({
      method: 'POST',
      headers: { cookie },
      body: { action: 'generate', points: 20, count: 1, prefix: 'TEST' }
    }, created);
    expect(created.statusCode).toBe(200);
    expect(created.body.created).toBe(1);
    expect(created.body.codes[0]).toContain('TEST-');

    const code = created.body.codes[0];
    const removed = createRes();
    await pins({ method: 'POST', headers: { cookie }, body: { action: 'delete', code } }, removed);
    expect(removed.statusCode).toBe(200);
    expect(removed.body.pins[code]).toBeUndefined();
  });

  it('still accepts the legacy PIN_ADMIN_SECRET header', async function() {
    vi.stubEnv('PIN_ADMIN_SECRET', 'legacy-secret');
    const res = createRes();
    await pins({ method: 'GET', headers: { 'x-pin-admin-secret': 'legacy-secret' } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);

    const denied = createRes();
    await pins({ method: 'GET', headers: { 'x-pin-admin-secret': 'wrong' } }, denied);
    expect(denied.statusCode).toBe(401);
  });

  it('works with only ADMIN_PASSWORD and reports a clear error when it is missing', async function() {
    vi.stubEnv('SESSION_SECRET', '');
    const ok = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'test-secret-pw' } }, ok);
    expect(ok.statusCode).toBe(200);
    expect(ok.body.success).toBe(true);
    const cookie = cookieFrom(ok);
    const verified = createRes();
    await verify({ method: 'GET', headers: { cookie } }, verified);
    expect(verified.statusCode).toBe(200);
    expect(verified.body.valid).toBe(true);

    vi.stubEnv('ADMIN_PASSWORD', '');
    const missing = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'anything' } }, missing);
    expect(missing.statusCode).toBe(500);
    expect(missing.body.message).toContain('ADMIN_PASSWORD');
  });

  it('dispatches /api/admin/* through a single catch-all function', async function() {
    const loginRes = createRes();
    await router({
      method: 'POST',
      url: '/api/admin/login',
      headers: {},
      body: { password: 'test-secret-pw' }
    }, loginRes);
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.body.success).toBe(true);

    const cookie = cookieFrom(loginRes);
    const statsRes = createRes();
    await router({
      method: 'GET',
      url: '/api/admin/stats?x=1',
      headers: { cookie }
    }, statsRes);
    expect(statsRes.statusCode).toBe(200);
    expect(statsRes.body.success).toBe(true);

    const missing = createRes();
    await router({ method: 'GET', url: '/api/admin/nope', headers: {} }, missing);
    expect(missing.statusCode).toBe(404);
  });

  it('records /api/ping traffic and surfaces it in stats and users', async function() {
    const session = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'test-secret-pw' } }, session);
    const cookie = cookieFrom(session);

    const before = createRes();
    await stats({ method: 'GET', headers: { cookie } }, before);
    const beforeTraffic = before.body.stats.traffic;
    const beforeToday = beforeTraffic.daily[beforeTraffic.daily.length - 1];

    const p1 = createRes();
    await ping({ method: 'POST', headers: {}, body: { uid: 'TRAFFIC1' } }, p1);
    expect(p1.statusCode).toBe(200);
    expect(p1.body.success).toBe(true);
    const p2 = createRes();
    await ping({ method: 'POST', headers: {}, body: { uid: 'TRAFFIC1' } }, p2);
    expect(p2.statusCode).toBe(200);
    const p3 = createRes();
    await ping({ method: 'POST', headers: {}, body: {} }, p3);
    expect(p3.statusCode).toBe(200);

    const after = createRes();
    await stats({ method: 'GET', headers: { cookie } }, after);
    expect(after.body.stats.traffic.totalPings).toBe(beforeTraffic.totalPings + 3);
    const afterToday = after.body.stats.traffic.daily[after.body.stats.traffic.daily.length - 1];
    expect(afterToday.pings).toBe(beforeToday.pings + 3);
    expect(afterToday.unique).toBe(beforeToday.unique + 2); // TRAFFIC1 + anon
    expect(after.body.stats.users.total).toBeGreaterThanOrEqual(1);
    expect(after.body.stats.users.activeToday).toBeGreaterThanOrEqual(1);

    const usersRes = createRes();
    await router({ method: 'GET', url: '/api/admin/users?limit=1000', headers: { cookie } }, usersRes);
    expect(usersRes.statusCode).toBe(200);
    const tracked = usersRes.body.users.filter(function(u) { return u.uid === 'TRAFFIC1'; })[0];
    expect(tracked).toBeTruthy();
    expect(tracked.pings).toBe(2);
    expect(tracked.firstSeen).toBeGreaterThan(0);
    expect(tracked.lastSeen).toBeGreaterThanOrEqual(tracked.firstSeen);

    // Limit is clamped to a sane range.
    const limited = createRes();
    await router({ method: 'GET', url: '/api/admin/users?limit=0', headers: { cookie } }, limited);
    expect(limited.statusCode).toBe(200);
    expect(limited.body.showing).toBe(1);

    const badMethod = createRes();
    await ping({ method: 'GET', headers: {} }, badMethod);
    expect(badMethod.statusCode).toBe(405);
  });

  it('saves tasks/questions and exports them through the catch-all router', async function() {
    const session = createRes();
    await login({ method: 'POST', headers: {}, body: { password: 'test-secret-pw' } }, session);
    const cookie = cookieFrom(session);
    const headers = { cookie };

    const tasksBody = {
      tasks: [
        { key: 'tg', label: 'Telegram', url: 'https://t.me/x', points: 15, type: 'telegram', active: true },
        { key: 'wa', label: 'WhatsApp', url: 'https://wa.me/x', points: 10, type: 'whatsapp', active: false }
      ]
    };
    const savedTasks = createRes();
    await router({ method: 'POST', url: '/api/admin/tasks', headers, body: tasksBody }, savedTasks);
    expect(savedTasks.statusCode).toBe(200);
    expect(savedTasks.body.count).toBe(2);

    const gotTasks = createRes();
    await router({ method: 'GET', url: '/api/admin/tasks', headers }, gotTasks);
    expect(gotTasks.body.tasks).toEqual(tasksBody.tasks);

    const bank = {
      mathematics: {
        name: 'Mathematics',
        icon: 'fa-calculator',
        questions: [
          { question: '1 + 1 = ?', options: ['1', '2', '3', '4'], correct: 1 },
          { question: '2 + 2 = ?', options: ['2', '3', '4', '5'], correct: 2 }
        ]
      }
    };
    const savedBank = createRes();
    await router({ method: 'POST', url: '/api/admin/questions', headers, body: { bank } }, savedBank);
    expect(savedBank.statusCode).toBe(200);
    expect(savedBank.body.subjects).toBe(1);
    expect(savedBank.body.questions).toBe(2);

    const gotBank = createRes();
    await router({ method: 'GET', url: '/api/admin/questions', headers }, gotBank);
    expect(gotBank.body.bank).toEqual(bank);

    const exportedQuestions = createRes();
    await router({ method: 'GET', url: '/api/admin/export-questions', headers }, exportedQuestions);
    expect(exportedQuestions.statusCode).toBe(200);
    expect(JSON.parse(exportedQuestions.body)).toEqual(bank);

    const exportedPins = createRes();
    await router({ method: 'GET', url: '/api/admin/export-pins', headers }, exportedPins);
    expect(exportedPins.statusCode).toBe(200);
    expect(exportedPins.headers['content-disposition']).toContain('jamb-pins.csv');
    expect(exportedPins.body.split('\n')[0]).toBe('code,points,used,used_by,used_at,created_at');

    const statsRes = createRes();
    await router({ method: 'GET', url: '/api/admin/stats', headers }, statsRes);
    expect(statsRes.body.stats.questions).toEqual({ subjects: 1, total: 2 });
    expect(statsRes.body.stats.tasks).toEqual({ total: 2, active: 1 });
  });

  it('reads KV config from either Vercel KV or Upstash env names', async function() {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://upstash.example.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'upstash-token');
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async function() { return { result: 7 }; }
    });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const value = await kv.incr('test:counter');
      expect(value).toBe(7);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe('https://upstash.example.test');
      expect(fetchSpy.mock.calls[0][1].headers.Authorization).toBe('Bearer upstash-token');
      expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual(['INCR', 'test:counter']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
