// @vitest-environment node
/**
 * Weekly ranking — API logic and serverless handler behaviour.
 */

import { createRequire } from 'module';
import { vi } from 'vitest';

const require = createRequire(import.meta.url);
const handler = require('../api/leaderboard.js');
const { weekInfo, rankEntries, scoreFromBody, parseHash, sanitizeNickname } = handler._internals;

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader: function(k, v) { res.headers[k.toLowerCase()] = v; },
    status: function(code) { res.statusCode = code; return res; },
    json: function(payload) { res.body = payload; return res; },
    end: function() { return res; }
  };
  return res;
}

async function call(body, res) {
  const r = res || makeRes();
  await handler({ method: 'POST', body: body }, r);
  return r;
}

// Minimal in-memory Upstash REST stand-in.
function makeKv() {
  const strings = new Map();
  const hashes = new Map();

  return vi.fn(function(url, opts) {
    const cmd = JSON.parse(opts.body);
    const op = String(cmd[0]).toUpperCase();
    let result = null;

    if (op === 'HGETALL') {
      const key = cmd[1];
      if (hashes.has(key)) {
        result = [];
        hashes.get(key).forEach(function(v, field) {
          result.push(field, v);
        });
      }
    } else if (op === 'HGET') {
      const map = hashes.get(cmd[1]);
      result = map && map.has(cmd[2]) ? map.get(cmd[2]) : null;
    } else if (op === 'HSET') {
      const key = cmd[1];
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(cmd[2], cmd[3]);
      result = 1;
    } else if (op === 'EXPIRE') {
      result = 1;
    } else if (op === 'SET') {
      if (cmd[3] === 'NX' && strings.has(cmd[1])) {
        result = null;
      } else {
        strings.set(cmd[1], cmd[2]);
        result = 'OK';
      }
    }

    return Promise.resolve({
      json: function() { return Promise.resolve({ result: result }); }
    });
  });
}

describe('weekly ranking API internals', function() {
  it('uses Monday 00:00 WAT to Sunday 23:59 WAT as one week', function() {
    // Monday 2026-01-05 00:00 WAT = Sunday 2026-01-04 23:00 UTC.
    const start = Date.parse('2026-01-04T23:00:00Z');
    const a = weekInfo(start);
    const b = weekInfo(start + 6 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000 - 1);
    expect(a.week).toBe('2026-W02');
    expect(b.week).toBe(a.week);
    expect(b.endsAt).toBe(a.endsAt);

    const next = weekInfo(start + 7 * 24 * 60 * 60 * 1000);
    expect(next.week).toBe('2026-W03');
    expect(next.startsAt).toBe(a.endsAt);
  });

  it('keeps the client and server week math identical', async function() {
    vi.stubGlobal('localStorage', {
      getItem: function() { return null; },
      setItem: function() {},
      removeItem: function() {}
    });
    const client = (await import('../js/leaderboard.js')).default;
    vi.unstubAllGlobals();
    [
      '2026-01-04T22:59:59Z',
      '2026-01-04T23:00:00Z',
      '2026-12-31T12:00:00Z',
      '2027-01-03T23:30:00Z'
    ].forEach(function(iso) {
      const ms = Date.parse(iso);
      expect(client._test.weekInfo(ms)).toEqual(weekInfo(ms));
    });
  });

  it('ranks by average, then quiz count, then who reached the score first', function() {
    const ranked = rankEntries({
      BBB: { avg: 80, quizzes: 2, firstAt: 200 },
      AAA: { avg: 80, quizzes: 2, firstAt: 100 },
      CCC: { avg: 80, quizzes: 3, firstAt: 300 },
      DDD: { avg: 90, quizzes: 1, firstAt: 400 }
    });
    expect(ranked.map(function(e) { return e.id; })).toEqual(['DDD', 'CCC', 'AAA', 'BBB']);
  });

  it('derives percentage from correct/total and rejects bad input', function() {
    expect(scoreFromBody({ correct: 15, total: 20 })).toEqual({ pct: 75, correct: 15, total: 20 });
    expect(scoreFromBody({ score: 120 })).toEqual({ pct: 100, correct: 100, total: 100 });
    expect(scoreFromBody({ correct: 30, total: 20 }).pct).toBe(100);
    expect(scoreFromBody({})).toBeNull();
  });

  it('parses Upstash HGETALL replies', function() {
    const parsed = parseHash(['AAA', JSON.stringify({ avg: 80 }), 'BBB', JSON.stringify(JSON.stringify({ avg: 70 }))]);
    expect(parsed.AAA.avg).toBe(80);
    expect(parsed.BBB.avg).toBe(70);
  });

  it('sanitizes and validates nicknames', function() {
    expect(sanitizeNickname('  Ada   Love  ')).toBe('Ada Love');
    expect(sanitizeNickname('Top_Jambber-1')).toBe('Top_Jambber-1');
    expect(sanitizeNickname('<script>alert(1)</script>')).toBe('scriptalert1script');
    expect(sanitizeNickname('A')).toBe('');
    expect(sanitizeNickname('')).toBe('');
    expect(sanitizeNickname('x'.repeat(40))).toBe('x'.repeat(20));
  });
});

describe('weekly ranking handler', function() {
  beforeEach(function() {
    vi.useFakeTimers();
  });

  afterEach(function() {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('tracks weekly averages, returns ranks and pays top 3 once after the week ends', async function() {
    vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'token');
    vi.stubGlobal('fetch', makeKv());

    // Week 2026-W02, Monday morning in WAT.
    vi.setSystemTime(new Date('2026-01-05T09:00:00Z'));

    const results = [
      ['ALPHA100', 20, 20, 'TopStar'],
      ['BETA3000', 15, 20, 'Ada'],
      ['GAMMA700', 10, 20, ''],
      ['DELTA900', 5, 20, '']
    ];
    for (const [userId, correct, total, nickname] of results) {
      const r = await call({
        action: 'submit', userId: userId, correct: correct, total: total, nickname: nickname
      });
      expect(r.statusCode).toBe(200);
      expect(r.body.success).toBe(true);
    }

    // A second quiz updates the user's average (75 and 60 -> 67.5) and
    // keeps the nickname when the request omits it.
    await call({ action: 'submit', userId: 'BETA3000', correct: 12, total: 20 });

    const board = await call({ action: 'get', userId: 'BETA3000' });
    expect(board.body.entries.map(function(e) { return [e.rank, e.name, e.avg]; })).toEqual([
      [1, 'TopStar', 100],
      [2, 'Ada', 67.5],
      [3, 'Player GAM', 50],
      [4, 'Player DEL', 25]
    ]);
    expect(board.body.me.rank).toBe(2);
    expect(board.body.rewards).toEqual([15, 10, 5]);

    // Changing the nickname updates the current week's row too.
    const renamed = await call({ action: 'set_name', userId: 'BETA3000', nickname: 'Ada L.' });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.body.entries[1].name).toBe('Ada L.');
    const invalidName = await call({ action: 'set_name', userId: 'BETA3000', nickname: '!' });
    expect(invalidName.statusCode).toBe(400);

    // Further submits are ignored for a missing/invalid userId.
    const bad = await call({ action: 'submit', userId: 'x', correct: 1, total: 2 });
    expect(bad.statusCode).toBe(400);

    // Move to next week: prizes are paid for the finished week only.
    vi.setSystemTime(new Date('2026-01-12T09:00:00Z'));

    const fresh = await call({ action: 'get', userId: 'ALPHA100' });
    expect(fresh.body.entries).toEqual([]);
    expect(fresh.body.me).toBeNull();

    const p1 = await call({ action: 'claim_reward', userId: 'ALPHA100' });
    expect(p1.body).toMatchObject({ awarded: true, points: 15, rank: 1, week: '2026-W02' });

    const p2 = await call({ action: 'claim_reward', userId: 'BETA3000' });
    expect(p2.body).toMatchObject({ awarded: true, points: 10, rank: 2 });

    const p3 = await call({ action: 'claim_reward', userId: 'GAMMA700' });
    expect(p3.body).toMatchObject({ awarded: true, points: 5, rank: 3 });

    const p4 = await call({ action: 'claim_reward', userId: 'DELTA900' });
    expect(p4.body).toMatchObject({ awarded: false, points: 0, rank: 4 });

    // Repeating a winning claim never pays twice.
    const again = await call({ action: 'claim_reward', userId: 'ALPHA100' });
    expect(again.body).toMatchObject({ awarded: false, points: 0, rank: 1 });
  });

  it('reports KV as unconfigured instead of throwing', async function() {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    const r = await call({ action: 'get', userId: 'ALPHA100' });
    expect(r.statusCode).toBe(500);
    expect(r.body.message).toContain('KV not configured');
  });
});
