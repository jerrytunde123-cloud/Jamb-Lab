/**
 * Merged /admin panel API + auth tests.
 */

import { vi } from 'vitest';

const login = require('../api/admin/login.js');
const verify = require('../api/admin/verify.js');
const logout = require('../api/admin/logout.js');
const stats = require('../api/admin/stats.js');
const pins = require('../api/admin/pins.js');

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
});
