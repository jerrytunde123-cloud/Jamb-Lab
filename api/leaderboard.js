/**
 * Vercel Serverless Function: Weekly Ranking (Leaderboard)
 * POST /api/leaderboard
 *
 * Actions:
 *   { action: 'get',      userId }                       → current week's standings + user's rank
 *   { action: 'submit',   userId, score, correct, total } → record a finished quiz, returns standings
 *   { action: 'claim_reward', userId }                   → credit last week's top-3 prize once
 *
 * Ranking metric: average quiz percentage this week (WAT, Monday–Sunday).
 * Ties: more quizzes played this week wins, then whoever reached the score first.
 * Weekly prizes: 1st = 15 pts, 2nd = 10 pts, 3rd = 5 pts, paid after week end.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const WAT_OFFSET_MS = HOUR_MS; // West Africa Time is UTC+1 all year.
const WEEK_TTL_SECONDS = 14 * 24 * 60 * 60; // keep finished weeks long enough to pay prizes
const NAMES_KEY = 'lb:names';
const NAMES_TTL_SECONDS = 90 * 24 * 60 * 60;
const REWARDS = [15, 10, 5];
const MAX_TOP = 50;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function rankEntries(entries) {
  const list = Object.keys(entries || {}).map(function(userId) {
    const e = entries[userId] || {};
    return {
      id: userId,
      avg: Number(e.avg) || 0,
      quizzes: Number(e.quizzes) || 0,
      best: Number(e.best) || 0,
      firstAt: Number(e.firstAt) || 0,
      updatedAt: Number(e.updatedAt) || 0,
      nickname: String(e.nickname || '')
    };
  });

  list.sort(function(a, b) {
    if (b.avg !== a.avg) return b.avg - a.avg;
    if (b.quizzes !== a.quizzes) return b.quizzes - a.quizzes;
    if (a.firstAt !== b.firstAt) return a.firstAt - b.firstAt;
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  });

  return list;
}

// ISO week in West Africa Time, plus the exact UTC timestamp when it ends.
function weekInfo(nowMs) {
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  const local = new Date(now + WAT_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  const isoDay = local.getUTCDay() || 7; // Monday = 1 … Sunday = 7

  const localDateMs = Date.UTC(y, m, d);
  const mondayMs = localDateMs - (isoDay - 1) * DAY_MS;
  const thursday = new Date(mondayMs + 3 * DAY_MS);
  const isoYear = thursday.getUTCFullYear();

  const jan4Ms = Date.UTC(isoYear, 0, 4);
  const jan4IsoDay = new Date(jan4Ms).getUTCDay() || 7;
  const week1MondayMs = jan4Ms - (jan4IsoDay - 1) * DAY_MS;
  const weekNo = Math.round((mondayMs - week1MondayMs) / (7 * DAY_MS)) + 1;

  return {
    week: isoYear + '-W' + String(weekNo).padStart(2, '0'),
    startsAt: mondayMs - WAT_OFFSET_MS,
    endsAt: mondayMs + 7 * DAY_MS - WAT_OFFSET_MS
  };
}

function maskUser(userId) {
  return 'Player ' + String(userId || '').slice(0, 3).toUpperCase();
}

// Same rules as the client (js/nickname.js): 2-20 chars, letters/numbers
// plus spaces, dot, underscore and hyphen; must start alphanumeric.
function sanitizeNickname(raw) {
  const text = String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20)
    .trim();
  if (text.length < 2 || !/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(text)) return '';
  return text;
}

function publicRow(entry, rank, myId, names) {
  const isYou = entry.id === myId;
  const nick = sanitizeNickname(entry.nickname || (names && names[entry.id]) || '');
  return {
    rank: rank,
    name: nick || (isYou ? 'You' : maskUser(entry.id)),
    isYou: isYou,
    avg: round2(entry.avg),
    quizzes: entry.quizzes,
    best: round2(entry.best)
  };
}

function buildPayload(entries, myId, info, names) {
  const ranked = rankEntries(entries);
  const rows = ranked.map(function(entry, i) {
    return publicRow(entry, i + 1, myId, names);
  });
  const me = rows.filter(function(row) { return row.isYou; })[0] || null;

  return {
    success: true,
    mode: 'live',
    week: info.week,
    startsAt: info.startsAt,
    endsAt: info.endsAt,
    rewards: REWARDS.slice(),
    totalPlayers: rows.length,
    entries: rows.slice(0, MAX_TOP),
    me: me
  };
}

function sanitizeUserId(raw) {
  const id = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9_-]{3,24}$/.test(id) ? id : '';
}

function parseJsonValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'string') {
      try { return JSON.parse(parsed); } catch (e) { return null; }
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

function parseHash(raw) {
  const out = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const value = parseJsonValue(raw[i + 1]);
      if (value) out[String(raw[i])] = value;
    }
    return out;
  }
  if (typeof raw === 'object') {
    Object.keys(raw).forEach(function(field) {
      const value = parseJsonValue(raw[field]);
      if (value) out[field] = value;
    });
  }
  return out;
}

function scoreFromBody(body) {
  const rawScore = Number(body.score);
  const total = Math.round(Number(body.total));
  const correct = Number(body.correct);

  if (body.correct !== undefined && body.total !== undefined &&
      isFinite(total) && total > 0 && isFinite(correct)) {
    const clampedCorrect = Math.max(0, Math.min(total, correct));
    return { pct: round2(clampedCorrect / total * 100), correct: clampedCorrect, total: total };
  }
  if (!isFinite(rawScore)) return null;
  const pct = Math.max(0, Math.min(100, round2(rawScore)));
  return { pct: pct, correct: Math.round(pct), total: 100 };
}

async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!KV_URL || !KV_TOKEN) {
    return res.status(500).json({ success: false, message: 'KV not configured' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  body = body && typeof body === 'object' ? body : {};

  async function kvCmd(cmd) {
    const r = await fetch(KV_URL, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + KV_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cmd)
    });
    const j = await r.json();
    if (j && j.error) throw new Error(j.error);
    return (j && Object.prototype.hasOwnProperty.call(j, 'result')) ? j.result : null;
  }

  function weekKey(week) {
    return 'lb:week:' + week;
  }

  async function loadWeek(week) {
    return parseHash(await kvCmd(['HGETALL', weekKey(week)]));
  }

  async function loadNames() {
    return parseHash(await kvCmd(['HGETALL', NAMES_KEY]));
  }

  try {
    const action = body.action || 'get';
    const userId = sanitizeUserId(body.userId);
    const now = Date.now();
    const info = weekInfo(now);

    if (action === 'get') {
      const entries = await loadWeek(info.week);
      const names = await loadNames();
      return res.status(200).json(buildPayload(entries, userId, info, names));
    }

    if (action === 'set_name') {
      if (!userId) {
        return res.status(400).json({ success: false, message: 'Missing or invalid userId' });
      }
      const nick = sanitizeNickname(body.nickname);
      if (!nick) {
        return res.status(400).json({ success: false, message: 'Invalid nickname' });
      }

      await kvCmd(['HSET', NAMES_KEY, userId, nick]);
      await kvCmd(['EXPIRE', NAMES_KEY, NAMES_TTL_SECONDS]);

      const key = weekKey(info.week);
      const prev = parseJsonValue(await kvCmd(['HGET', key, userId]));
      if (prev && typeof prev === 'object') {
        prev.nickname = nick;
        await kvCmd(['HSET', key, userId, JSON.stringify(prev)]);
        await kvCmd(['EXPIRE', key, WEEK_TTL_SECONDS]);
      }

      const entries = await loadWeek(info.week);
      const names = await loadNames();
      const payload = buildPayload(entries, userId, info, names);
      payload.renamed = true;
      return res.status(200).json(payload);
    }

    if (action === 'submit') {
      if (!userId) {
        return res.status(400).json({ success: false, message: 'Missing or invalid userId' });
      }
      const result = scoreFromBody(body);
      if (!result) {
        return res.status(400).json({ success: false, message: 'Missing or invalid score' });
      }

      const key = weekKey(info.week);
      const prev = parseJsonValue(await kvCmd(['HGET', key, userId])) || {
        quizzes: 0,
        sum: 0,
        avg: 0,
        best: 0,
        firstAt: now,
        updatedAt: now
      };

      const names = await loadNames();
      const submittedNick = sanitizeNickname(body.nickname);
      const nick = submittedNick || sanitizeNickname(prev.nickname) || sanitizeNickname(names[userId]) || '';
      if (submittedNick) {
        await kvCmd(['HSET', NAMES_KEY, userId, submittedNick]);
        await kvCmd(['EXPIRE', NAMES_KEY, NAMES_TTL_SECONDS]);
      }

      const quizzes = (Number(prev.quizzes) || 0) + 1;
      const sum = round2((Number(prev.sum) || 0) + result.pct);
      const next = {
        quizzes: quizzes,
        sum: sum,
        avg: round2(sum / quizzes),
        best: Math.max(Number(prev.best) || 0, result.pct),
        firstAt: Number(prev.firstAt) || now,
        updatedAt: now,
        nickname: nick
      };

      await kvCmd(['HSET', key, userId, JSON.stringify(next)]);
      await kvCmd(['EXPIRE', key, WEEK_TTL_SECONDS]);

      const entries = await loadWeek(info.week);
      const payload = buildPayload(entries, userId, info, names);
      payload.submitted = true;
      return res.status(200).json(payload);
    }

    if (action === 'claim_reward') {
      if (!userId) {
        return res.status(400).json({ success: false, message: 'Missing or invalid userId' });
      }

      // Prizes are settled for the most recently finished week.
      const prevInfo = weekInfo(now - 7 * DAY_MS);
      const entries = await loadWeek(prevInfo.week);
      const ranked = rankEntries(entries);
      const index = ranked.findIndex(function(entry) { return entry.id === userId; });
      const rank = index === -1 ? 0 : index + 1;

      if (rank < 1 || rank > 3) {
        return res.status(200).json({
          success: true, awarded: false, points: 0, rank: rank || null, week: prevInfo.week
        });
      }

      const points = REWARDS[rank - 1];
      const claimKey = 'lb:reward:' + prevInfo.week + ':' + userId;
      const claimed = await kvCmd(['SET', claimKey, String(points), 'NX']);
      const won = claimed === 'OK' || claimed === 'ok' || claimed === true || claimed === 1;

      if (won) {
        await kvCmd(['EXPIRE', claimKey, 60 * 24 * 60 * 60]);
      }

      return res.status(200).json({
        success: true,
        awarded: won,
        points: won ? points : 0,
        rank: rank,
        week: prevInfo.week
      });
    }

    return res.status(400).json({ success: false, message: 'Unknown action' });
  } catch (e) {
    console.error('Leaderboard error:', e.message);
    return res.status(500).json({ success: false, message: 'Server error: ' + e.message });
  }
}

module.exports = handler;
module.exports._internals = {
  weekInfo: weekInfo,
  rankEntries: rankEntries,
  buildPayload: buildPayload,
  maskUser: maskUser,
  sanitizeNickname: sanitizeNickname,
  scoreFromBody: scoreFromBody,
  parseHash: parseHash,
  REWARDS: REWARDS
};
