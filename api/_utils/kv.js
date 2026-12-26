/**
 * Shared Vercel KV helpers (Upstash Redis REST API)
 * Used by Jamb-Lab serverless endpoints.
 *
 * During local `vite dev` the dev middleware sets JAMBLAB_DEV_API=1 and
 * seeds a tiny in-memory fallback so the /admin panel works on a phone
 * preview without cloud credentials. Production (Vercel) always talks to
 * Upstash and never touches the memory store.
 */

// Accept both env names used by Vercel's KV/Redis integrations:
//   - Vercel KV:      KV_REST_API_URL / KV_REST_API_TOKEN
//   - Upstash Redis:  UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
function kvConfig() {
  return {
    url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '',
    token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || ''
  };
}

const memoryStrings = new Map();
const memorySets = new Map();
const memoryHashes = new Map();

function globToRegExp(pattern) {
  const escaped = String(pattern || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + escaped + '$');
}

function memoryCmd(cmd) {
  const name = String(cmd[0] || '').toUpperCase();
  const key = cmd[1];
  switch (name) {
    case 'GET':
      return memoryStrings.has(key) ? memoryStrings.get(key) : null;
    case 'SET': {
      const opts = cmd.slice(3).map(function(v) { return String(v).toUpperCase(); });
      if (opts.indexOf('NX') !== -1 && memoryStrings.has(key)) return null;
      memoryStrings.set(key, String(cmd[2]));
      return 'OK';
    }
    case 'DEL': {
      let count = 0;
      cmd.slice(1).forEach(function(k) {
        if (memoryStrings.delete(k)) count++;
        if (memorySets.delete(k)) count++;
        if (memoryHashes.delete(k)) count++;
      });
      return count;
    }
    case 'KEYS': {
      const re = globToRegExp(key);
      const all = new Set([...memoryStrings.keys(), ...memorySets.keys(), ...memoryHashes.keys()]);
      return Array.from(all).filter(function(k) { return re.test(k); });
    }
    case 'MGET':
      return cmd.slice(1).map(function(k) {
        return memoryStrings.has(k) ? memoryStrings.get(k) : null;
      });
    case 'INCR': {
      const next = (parseInt(memoryStrings.get(key), 10) || 0) + 1;
      memoryStrings.set(key, String(next));
      return next;
    }
    case 'SADD': {
      if (!memorySets.has(key)) memorySets.set(key, new Set());
      const set = memorySets.get(key);
      const before = set.size;
      set.add(String(cmd[2]));
      return set.size - before;
    }
    case 'SCARD':
      return memorySets.has(key) ? memorySets.get(key).size : 0;
    case 'HGET': {
      const hash = memoryHashes.get(key);
      return hash && hash.has(cmd[2]) ? hash.get(cmd[2]) : null;
    }
    case 'HSET': {
      if (!memoryHashes.has(key)) memoryHashes.set(key, new Map());
      const hash = memoryHashes.get(key);
      hash.set(String(cmd[2]), String(cmd[3]));
      return 1;
    }
    case 'HGETALL': {
      const hash = memoryHashes.get(key);
      if (!hash) return [];
      const out = [];
      hash.forEach(function(v, k) { out.push(k, v); });
      return out;
    }
    case 'EXPIRE':
      return 1;
    default:
      throw new Error('Unsupported memory KV command: ' + name);
  }
}

async function kvCmd(cmd) {
  const { url, token } = kvConfig();
  if (!url || !token) {
    if (process.env.JAMBLAB_DEV_API === '1') return memoryCmd(cmd);
    throw new Error('KV not configured (missing KV_REST_API_URL/KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN)');
  }
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(cmd)
  });
  const j = await r.json().catch(function() { return null; });
  if (!r.ok) {
    throw new Error((j && (j.error || j.message)) || ('KV request failed: ' + r.status));
  }
  return (j && 'result' in j) ? j.result : null;
}

async function getJSON(key) {
  const raw = await kvCmd(['GET', key]);
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch (e) { return raw; }
  }
  return raw;
}

async function setJSON(key, value) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  return kvCmd(['SET', key, str]);
}

async function del(key) {
  return kvCmd(['DEL', key]);
}

async function keys(pattern) {
  return kvCmd(['KEYS', pattern]);
}

async function mget(keyList) {
  if (!Array.isArray(keyList) || !keyList.length) return [];
  return kvCmd(['MGET'].concat(keyList));
}

async function incr(key) {
  return kvCmd(['INCR', key]);
}

async function sadd(key, member) {
  return kvCmd(['SADD', key, member]);
}

async function scard(key) {
  return kvCmd(['SCARD', key]);
}

module.exports = { kvCmd, getJSON, setJSON, del, keys, mget, incr, sadd, scard };
